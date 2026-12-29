import Dexie, { type IndexableType } from 'dexie';
import { fillKind } from '../inquiry-kind';
import { db, fillMarked } from '../db';
import { api, internalPrefix, preference, request, selected } from './api';
import { binaryField, digest, download, upload } from './binary';
import { localCache, mute, pending, queueKey, watch, type Entry } from './outbox';
import { indexSegments } from '../translation-paragraphs';
import type { BilingualSegment, DataBackendStatus, MigrationReport } from '../types';
import type { MigrateOptions } from '../data-backend';

type Counts = Record<string,number>;
type Row = Record<string,unknown>;
type Change = { id:string; changedAt:number; record?:Row; removed?:boolean };
type Page = { rows:Change[]; more:boolean; cursor:number };
type Write = { record:Row; changedAt:number };
type Publish = (status:Partial<DataBackendStatus>) => void;
const size = 100;
const cursorKey = (name:string) => internalPrefix+'cursor:'+name;
const epochKey = internalPrefix+'sync:epoch';
const endpoint = (name:string) => '/tables/'+name;
async function readSyncState(signal?:AbortSignal):Promise<{ epoch:string|null; changes:Counts }> {
  try {
    const res = await request('/sync/state',{signal});
    const body = await res.json() as { epoch?:unknown; tables?:Counts };
    if (body && body.tables && typeof body.tables === 'object') {
      return { epoch: typeof body.epoch === 'string' ? body.epoch : null, changes: body.tables };
    }
  } catch {
    // Fall back to legacy /changes on older services or mocked responses.
  }
  const changes = await api<Counts>('/changes',{signal});
  return { epoch:null, changes };
}
async function resetPullCursors() {
  const keys = await db.metadata.where('key').startsWith(cursorKey('')).primaryKeys();
  if (keys.length) await db.metadata.bulkDelete(keys);
}
const rowId = (key:unknown) => Array.isArray(key) ? JSON.stringify(key) : String(key);
function primaryKey(name:string,id:string) {
  if (db.table(name).schema.primKey.compound) return JSON.parse(id);
  return name === 'exerciseAttempts' ? Number(id) : id;
}
const localOnly = (name:string,id:unknown) => name === 'metadata' && String(id).startsWith(internalPrefix);
const time = (row:Row,fallback:number) => Number(row.updatedAt ?? row.deletedAt ?? row.lastUsed ?? fallback);
function page(name:string,since:number,signal?:AbortSignal) {
  return api<Page>(endpoint(name)+'?since='+since+'&limit='+(name === 'backups' ? 1 : size),{signal});
}
async function put(name:string,rows:Write[],signal?:AbortSignal):Promise<number> {
  if (!rows.length) return 0;
  const body = JSON.stringify({ rows });
  if (rows.length > 1 && new Blob([body]).size > 60*1024*1024) {
    const mid = Math.floor(rows.length/2);
    const left = await put(name,rows.slice(0,mid),signal);
    return left + await put(name,rows.slice(mid),signal);
  }
  return (await api<{written:number}>(endpoint(name),{method:'PUT',body,signal})).written;
}

async function flush() {
  const entries = await db.metadata.where('key').startsWith(pending).toArray();
  const groups = new Map<string, typeof entries>();
  for (const item of entries) {
    const {table}:Entry = JSON.parse(item.value!);
    if (!groups.has(table)) groups.set(table,[]);
    groups.get(table)!.push(item);
  }
  for (const [name,items] of groups) {
    const table = db.table(name);
    const count = binaryField(name) || name === 'backups' ? 1 : size;
    for (let i=0;i<items.length;i+=count) {
      const batch = items.slice(i,i+count);
      const changes:Entry[] = batch.map(item => JSON.parse(item.value!));
      const rows = await table.bulkGet(changes.map(c => c.key));
      const writes:Write[] = [];
      let refresh = false;
      for (const [j,change] of changes.entries()) {
        const row = rows[j];
        if (row) writes.push({ record:await upload(name,row),changedAt:time(row,change.time) });
        else {
          const path = endpoint(name)+'/'+encodeURIComponent(rowId(change.key))+'?changedAt='+change.time;
          if (!(await api<{deleted:boolean}>(path,{method:'DELETE'})).deleted) refresh = true;
        }
      }
      if (await put(name,writes) < writes.length) refresh = true;
      await db.transaction('rw',db.metadata,async () => {
        // A stale write may have lost to a remote row already behind the local cursor.
        if (refresh) await db.metadata.delete(cursorKey(name));
        // An edit made during upload must survive acknowledgement of the older version.
        const current = await db.metadata.bulkGet(batch.map(item => item.key));
        await db.metadata.bulkDelete(batch.filter((item,j) => current[j]?.value === item.value).map(item => item.key));
      });
    }
  }
}

async function apply(name:string,data:Page) {
  const table = db.table(name);
  let dirty = false;
  const bilingual = name === 'bilingualTranslations';
  const tables = bilingual ? [table, db.metadata, db.translationParagraphs] : [table, db.metadata];
  await db.transaction('rw', tables, async tx => {
    mute(tx);
    const keys = data.rows.map(change => primaryKey(name,change.id));
    const queued = await db.metadata.bulkGet(keys.map(k => queueKey(name,k)));
    const current = await table.bulkGet(keys);
    const writes:Row[] = [], deletes:IndexableType[] = [];
    for (const [i,change] of data.rows.entries()) {
      const key = keys[i], local = current[i], row = change.record;
      if (localOnly(name,key) || queued[i]) continue;
      if (local && time(local,0) > change.changedAt) {
        // Local row is newer than the incoming remote version: keep it and re-queue for upload
        // so the newer edit converges on the server instead of silently diverging.
        const entry: Entry = { table:name, key, time:Date.now(), nonce:crypto.randomUUID() };
        await db.metadata.put({ key:queueKey(name,key), value:JSON.stringify(entry) });
        continue;
      }
      if (change.removed) {
        if (local) deletes.push(key);
      } else if (row) {
        if (name === 'inquiries') fillKind(row as unknown as import('../types').Inquiry);
        if (name === 'words') fillMarked(row as unknown as import('../db').StoredWord);
        const field = binaryField(name);
        if (field && (local?.[field] instanceof ArrayBuffer || local?.[field] instanceof Blob)) {
          // Keep a cached binary only when its content address is known to match.
          const ref = row[field] as { $blob:string };
          if (name === 'objects' && ref.$blob === local.sha256) row[field] = local[field];
          else if (name === 'materialBlobs' && local.updatedAt === row.updatedAt &&
            await Dexie.waitFor(digest(local[field])) === ref.$blob) row[field] = local[field];
        }
        if (!local || JSON.stringify(local) !== JSON.stringify(row)) writes.push(row);
      }
    }
    if (deletes.length) await table.bulkDelete(deletes);
    if (writes.length) await table.bulkPut(writes);
    if (bilingual) {
      await indexSegments(db.translationParagraphs, writes as unknown as BilingualSegment[], deletes as string[]);
    }
    dirty = !!(writes.length || deletes.length);
    const key = cursorKey(name);
    const previous = Number((await db.metadata.get(key))?.value ?? 0);
    if (data.cursor > previous) await db.metadata.put({key,value:String(data.cursor)});
  });
  return dirty;
}

let hydration: DataBackendStatus['hydration'];
async function pull(publish:Publish) {
  const state = await readSyncState();
  const storedEpoch = (await db.metadata.get(epochKey))?.value;
  if (state.epoch && storedEpoch && state.epoch !== storedEpoch) {
    // Server dataset was recreated/restored: re-pull everything from revision 0.
    await resetPullCursors();
  }
  if (state.epoch) await db.metadata.put({ key:epochKey, value:state.epoch });
  const changes = state.changes;
  let dirty = false;
  for (const table of db.tables) {
    const name = table.name;
    if (localCache(name) || !changes[name]) continue;
    let since = Number((await db.metadata.get(cursorKey(name)))?.value ?? 0);
    if (changes[name] < since) {
      since = 0;
      await db.metadata.delete(cursorKey(name));
    }
    while (since < changes[name]) {
      const data = await page(name,since);
      dirty = (await apply(name,data)) || dirty;
      if (hydration) {
        hydration = { ...hydration,done:Math.min(hydration.total,hydration.done+data.rows.filter(r=>!r.removed).length) };
        publish({hydration});
      }
      since = data.cursor;
      if (!data.more) break;
    }
  }
  if (dirty) (await import('../backup')).emitAllDataSignals();
  if (hydration) {
    hydration = undefined;
    publish({hydration:undefined});
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(job:()=>Promise<T>) {
  const promise = tail.then(job,job);
  tail = promise.catch(() => {});
  return promise;
}
let observer:Publish = () => {};
function schedule(ms = 120) {
  clearTimeout(timer);
  timer = setTimeout(() => { void synchronize().catch(() => {}); },ms);
}
export function stop() {
  generation++;
  clearTimeout(timer);
  watch();
  hydration = undefined;
}
export function synchronize() {
  const current = generation;
  return serial(async () => {
    if (selected() !== 'local-service' || current !== generation) return;
    try {
      await flush();
      if (current !== generation) return;
      await pull(observer);
      observer({serviceAvailable:true});
    } catch (error) {
      observer({serviceAvailable:false});
      throw error;
    } finally {
      if (selected() === 'local-service' && current === generation) schedule(10000);
    }
  });
}

async function emptyDatabase() {
  for (const table of db.tables) {
    if (localCache(table.name) || ['metadata','pageViews','dictEnCache','timelineEvents','notifications'].includes(table.name)) continue;
    if (await table.count()) return false;
  }
  return true;
}
function resume(publish:Publish) {
  observer = publish;
  watch(schedule);
  schedule(10000);
}

export async function connect(publish:Publish,force=false) {
  observer = publish;
  const active = selected() === 'local-service';
  if (active) resume(publish);
  const counts = await api<Counts>('/counts');
  const total = Object.values(counts).reduce((n,v)=>n+v,0);
  const fresh = total > 0 && (await db.metadata.where('key').startsWith(cursorKey('')).count()) === 0
    && await emptyDatabase();
  if (!force && !active && !fresh) return;
  localStorage.setItem(preference,'local-service');
  watch(schedule);
  if (fresh && !hydration) hydration = {done:0,total};
  publish({kind:'local-service',counts,hydration});
  try {
    await synchronize();
  } catch (error) {
    if (force && !active && !fresh) {
      stop();
      localStorage.setItem(preference,'indexeddb');
      publish({ kind:'indexeddb', hydration:undefined });
    }
    throw error;
  }
}

async function fingerprint(row:Row) {
  return digest(new TextEncoder().encode(JSON.stringify(row)).buffer);
}
export function migrate(opts:MigrateOptions,report:MigrationReport,publish:Publish) {
  return serial(async () => {
    const { signal,onProgress } = opts;
    const previous = selected();
    const migrateStartedAt = Date.now();
    const hashes = new Set<string>();
    const expected = new Map<string,Map<string,{ hash:string; changedAt:number }>>();
    const tables = [...db.tables].sort((a,b) => Number(a.name==='knowledgeNotes')-Number(b.name==='knowledgeNotes'));
    observer = publish;
    watch(schedule);
    try {
      for (const [i,table] of tables.entries()) {
        signal?.throwIfAborted();
        const name = table.name;
        onProgress?.({phase:'export',table:name,done:i,total:tables.length});
        // Report all tables, counting only transferable rows (as for internal metadata).
        const keys = localCache(name) ? [] : (await table.toCollection().primaryKeys()).filter(key=>!localOnly(name,key));
        const signatures = new Map<string,{ hash:string; changedAt:number }>();
        expected.set(name,signatures);
        report.tables[name] = {source:keys.length,target:0};
        const count = binaryField(name) || name === 'backups' ? 1 : size;
        for (let j=0;j<keys.length;j+=count) {
          const part = keys.slice(j,j+count);
          const source = await table.bulkGet(part);
          const rows:Write[] = [];
          for (const [k,row] of source.entries()) {
            if (!row) throw new Error('迁移期间数据有变化，请重试。');
            const record = await upload(name,row,signal,report.objects,hashes);
            // Tables without updatedAt/createdAt (e.g. readingRecords, readingDays, metadata)
            // must not send changedAt=0 or an existing server record from a paired device blocks them.
            const fallbackTime = Number(row.createdAt ?? migrateStartedAt);
            const changedAt = time(row, Number.isFinite(fallbackTime) && fallbackTime > 0 ? fallbackTime : migrateStartedAt);
            signatures.set(rowId(part[k]), { hash: await fingerprint(record), changedAt });
            rows.push({ record, changedAt });
          }
          await put(name,rows,signal);
          onProgress?.({phase:'upload',table:name,done:j+part.length,total:keys.length});
        }
      }
      const counts = await api<Counts>('/counts',{signal});
      for (const [name,result] of Object.entries(report.tables)) result.target = counts[name] ?? 0;
      const mergedTables = new Set(['words', 'readingDays', 'readingRecords']);
      for (const [i,[name,signatures]] of [...expected].entries()) {
        signal?.throwIfAborted();
        onProgress?.({phase:'verify',table:name,done:i,total:tables.length});
        // Target may already hold additional rows synced from another paired device,
        // so require target >= source and verify every source record is present.
        if (report.tables[name].target < signatures.size) throw new Error(name+' 表行数不一致，请检查目标数据目录。');
        let since = 0;
        while (signatures.size) {
          const data = await page(name,since,signal);
          for (const change of data.rows) {
            if (!change.record) continue;
            const expectedEntry = signatures.get(change.id);
            if (!expectedEntry) continue;
            // Allow server-merged tables (words FSRS, max reading counts) or newer records already
            // pushed by another paired device (change.changedAt > uploaded changedAt).
            const allowServerNewer = mergedTables.has(name) || change.changedAt > expectedEntry.changedAt;
            if (!allowServerNewer && await fingerprint(change.record) !== expectedEntry.hash) {
              throw new Error(name+' 表内容不一致，请检查目标数据目录。');
            }
            signatures.delete(change.id);
          }
          if (!data.more) break;
          since = data.cursor;
        }
        if (signatures.size) throw new Error(name+' 表有记录未写入。');
      }
      for (const sha of hashes) await download(sha,signal);
      const { migratedAt } = await api<{migratedAt:number}>('/migration',{method:'POST',signal});
      localStorage.setItem(preference,'local-service');
      report.ok = true;
      publish({kind:'local-service',serviceAvailable:true,migratedAt,counts});
      schedule();
      onProgress?.({phase:'done',done:tables.length,total:tables.length});
    } catch (e) {
      if (previous !== 'local-service') stop();
      throw e;
    }
  });
}

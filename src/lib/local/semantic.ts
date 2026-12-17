import type { Transaction } from 'dexie';
import { db } from '../db';
import type { SemanticIndexStatus } from '../types';
import { indexChanged } from './signals';
import { list,service } from './packs';
import { embed,speechBusy } from './runner';
import { groupOf,groups,passages,tables,type Passage } from './documents';
import { readVectors,writeVectors } from './vectors';

let status:SemanticIndexStatus = {available:false,indexed:0,pending:0,running:false};
const docs=new Map<string,Passage>();
let vectors=new Map<string,Float32Array>();
const pending=new Set<string>();
let installed=false, scheduled=false, generation=0;
let active:Promise<void>|undefined;
let writes=Promise.resolve();
const idle=()=>new Promise<void>(resolve=>{
  if (typeof requestIdleCallback==='function') requestIdleCallback(()=>resolve(),{timeout:1500});
  else setTimeout(resolve,25);
});

function publish(patch:Partial<SemanticIndexStatus>={}) {
  status={...status,indexed:installed?docs.size-pending.size:0,pending:pending.size,...patch};
  indexChanged.emit();
}
function failed() {
  publish({available:false,error:'语义索引暂不可用，已回到原有检索。请检查功能包后重建索引。'});
}
function serialize(fn:()=>Promise<void>) {
  const result=writes.then(fn);
  writes=result.catch(failed);
  return result;
}

async function sync(changed?:Set<string>) {
  if (!installed) return;
  const ids=changed ?? new Set(await groups());
  const stale=new Set<string>();
  if (!changed) {
    for (const id of vectors.keys()) stale.add(id);
    docs.clear();
    pending.clear();
  } else {
    for (const [id,p] of docs) if (ids.has(p.group)) stale.add(id);
  }
  for (const group of ids) {
    for (const p of await passages(group)) {
      stale.delete(p.id);
      docs.set(p.id,p);
      if (!vectors.has(p.id)) pending.add(p.id);
    }
  }
  for (const id of stale) {
    docs.delete(id);
    pending.delete(id);
    vectors.delete(id);
  }
  if (stale.size) await writeVectors([],Array.from(stale));
  publish();
}

// A committed edit invalidates the old content immediately, even while a worker batch runs.
// Rollbacks never reach this queue. Only embedding computation waits for idle time.
const transactions=new WeakMap<IDBTransaction,Set<string>>();
for (const name of tables) {
  const table=db.table(name);
  function changed(key:unknown,row:object,tx:Transaction,removing=false) {
    if (!installed) return;
    const raw=tx.idbtrans;
    let set=transactions.get(raw);
    if (!set) {
      set=new Set();
      transactions.set(raw,set);
      raw.addEventListener('complete',()=>{
        void serialize(()=>sync(set)).then(schedule,()=>{});
      },{once:true});
    }
    const group=groupOf(name,key,row);
    set.add(group);
    // Browser deletions commit in the same IDB transaction as the source. The normal
    // post-commit reconciliation also covers remote storage and page/block edits.
    if (removing && raw.objectStoreNames.contains('semanticVectors') &&
        !['articles','materialPages'].includes(name)) {
      const store=raw.objectStore('semanticVectors');
      for (const [id,p] of docs) {
        if (p.group===group && (name!=='lessonAssets' || p.doc==='a:'+key)) store.delete(id);
      }
    }
  }
  table.hook('creating',(key,row,tx)=>{changed(key,row,tx);});
  table.hook('updating',(mods,key,row,tx)=>{
    if (Object.keys(mods).some(field=>/^(deletedAt|notesMarkdown|recognizedMarkdown|markdown|title|text|blocks|kind|lessonId)(\.|$)/.test(field))) {
      changed(key,row,tx,'deletedAt' in mods && mods.deletedAt!==undefined);
      if ('lessonId' in mods) changed(key,mods,tx);
    }
  });
  table.hook('deleting',(key,row,tx)=>{changed(key,row,tx,true);});
}

function schedule() {
  if (scheduled || active || !status.available || !pending.size) return;
  scheduled=true;
  void idle().then(()=>{
    scheduled=false;
    if (!active && status.available && pending.size) void processQueue().catch(()=>{});
  });
}

async function processQueue(signal?:AbortSignal) {
  const epoch=generation;
  const consume=async ()=>{
    publish({running:true,error:undefined});
    while (epoch===generation && pending.size) {
      signal?.throwIfAborted();
      const batch:string[]=[];
      for (const id of pending) { batch.push(id); if (batch.length===4) break; }
      const values=await embed(batch.map(id=>docs.get(id)!.text),false,signal);
      await serialize(async()=>{
        if (generation!==epoch) return;
        signal?.throwIfAborted();
        const rows=batch.map((id,i)=>({id,value:values[i]})).filter(row=>pending.has(row.id));
        if (rows.length) await writeVectors(rows);
        for (const {id,value} of rows) { vectors.set(id,value); pending.delete(id); }
        publish({lastRunAt:Date.now()});
      });
      if (pending.size) await idle();
    }
  };
  active=consume();
  try { await active; }
  catch (e) {
    if (epoch===generation && !signal?.aborted) failed();
    throw e;
  } finally {
    active=undefined;
    publish({running:false});
    if (!signal?.aborted) schedule();
  }
}

let ready:Promise<void>|undefined;
export function refresh() {
  ready=serialize(async()=>{
    const pack=(await list()).find(p=>p.pack==='embedding');
    generation++;
    installed=pack?.state==='installed';
    db.vectorSources=installed && !service() ? new Set(tables) : undefined;
    if (installed && service()) {
      // Never discard service vectors just because a fresh origin has not hydrated yet.
      const backend=await import('../data-backend');
      let state=await backend.getDataBackendStatus();
      while (state.hydration && state.serviceAvailable) {
        await new Promise(resolve=>setTimeout(resolve,100));
        state=await backend.getDataBackendStatus();
      }
      if (!state.serviceAvailable || state.hydration) throw new Error('本地数据尚未恢复');
    }
    docs.clear();
    pending.clear();
    vectors=installed ? await readVectors() : new Map();
    if (installed) await sync();
    publish({available:installed,error:undefined});
  }).then(schedule).catch(failed);
  return ready;
}
export async function getStatus() {
  await (ready ?? refresh());
  await writes;
  return {...status};
}
export async function rebuild(signal?:AbortSignal) {
  signal?.throwIfAborted();
  await getStatus();
  if (!installed) return {...status};
  generation++;
  await active?.catch(()=>{});
  await serialize(async()=>{
    signal?.throwIfAborted();
    await sync();
    for (const id of docs.keys()) pending.add(id);
    publish({available:true,error:undefined});
  });
  await processQueue(signal);
  return getStatus();
}

export async function rank(query:string) {
  const state=await getStatus();
  if (!query.trim() || !state.available || !vectors.size || speechBusy()) return;
  try {
    const [q]=await embed([query],true);
    await writes;
    if (!installed || !vectors.size) return;
    const scores=new Map<string,number>();
    const chunks=new Map<string,number>();
    const snippets=new Map<string,string>();
    for (const [id,v] of vectors) {
      const p=docs.get(id);
      if (!p || q.length!==v.length) continue;
      let score=0;
      for (let i=0;i<q.length;i++) score+=q[i]*v[i];
      // E5 similarities are concentrated in a narrow band even for unrelated text.
      if (!Number.isFinite(score) || score<0.8) continue;
      if (p.doc) chunks.set(p.doc+'\0'+p.text,score);
      const targets=[p.target];
      if (p.page!==undefined) targets.push('page:'+p.group.slice(8)+':'+p.page);
      for (const target of targets) if (score>(scores.get(target)??0)) {
        scores.set(target,score);
        snippets.set(target,p.text);
      }
    }
    return {scores,chunks,snippets};
  } catch { failed(); return; }
}

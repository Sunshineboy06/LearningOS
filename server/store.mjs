import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { inside, requireValid } from './files.mjs';
import { notePath, scanNotes } from './knowledge.mjs';
import { isExcludedAndroidArticle, isSyncableMetadataKey, mergeReadingCountRecords, mergeWordRecords } from './companion.mjs';

const primary = new Map(Object.entries({
  metadata:'key', words:'word', readingDays:'date', deviceReadingDays:['date','deviceId'],
  translations:['source','engine'], wordTombstones:'word', readingRecords:['date','articleId'],
  syncCheckpoints:'key', syncAcknowledgements:['owner','kind','key'], materialBlobs:'articleId',
  materialPages:['articleId','page'], bilingualTranslations:'key', dictEnCache:'word',
  objects:'sha256', listeningProgress:'articleId', skillEvidence:'term'
}));
function rowId(tbl, row) {
  const key = primary.get(tbl) ?? 'id';
  const parts = (Array.isArray(key) ? key : [key]).map(k => row[k]);
  requireValid(parts.every(v => typeof v === 'string' || Number.isSafeInteger(v)), '记录缺少主键');
  return Array.isArray(key) ? JSON.stringify(parts) : String(parts[0]);
}
const indexed = {
  articles:r => [r.title, (r.blocks ?? []).map(b => b.text).join('\n')],
  knowledgeNotes:r => [r.title, r.markdown], inquiries:r => [r.text, r.tags?.join(' ')],
  lessons:r => [r.title, [r.notesMarkdown,r.draftMarkdown].join('\n')],
  chatMessages:r => [r.content?.slice(0,60),r.content],
  lessonAssets:r => [r.name,[r.text,r.recognizedMarkdown].join('\n')]
};
const schema = `
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS records(tbl TEXT,id TEXT,json TEXT,updated_at INTEGER,deleted_at INTEGER,
  changed_at INTEGER, PRIMARY KEY(tbl,id));
CREATE INDEX IF NOT EXISTS revisions ON records(tbl,updated_at);
CREATE TABLE IF NOT EXISTS removals(tbl TEXT,id TEXT,updated_at INTEGER,changed_at INTEGER,PRIMARY KEY(tbl,id));
CREATE INDEX IF NOT EXISTS removed ON removals(tbl,updated_at);
CREATE TABLE IF NOT EXISTS blobs(sha256 TEXT PRIMARY KEY,kind TEXT,mime TEXT,size INTEGER,path TEXT,
  ref_count INTEGER,created_at INTEGER,unused_at INTEGER);
CREATE TABLE IF NOT EXISTS paired_devices(
  device_id TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at INTEGER,
  last_sync_at INTEGER,
  last_pull_at INTEGER,
  last_push_at INTEGER,
  last_pushed_rows INTEGER,
  last_pulled_rows INTEGER,
  last_conflicts INTEGER,
  last_sync_ms INTEGER
);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT);
INSERT OR IGNORE INTO meta VALUES ('schema','1');
`;

export class Store {
  constructor(root) {
    this.root = root;
    this.db = new DatabaseSync(inside(root,'database/learning.db'));
    try {
      this.db.exec(schema);
      this.ensurePairedDeviceColumns();
      this.db.prepare('ATTACH DATABASE ? AS search').run(inside(root,'database/search.db'));
      const rebuild = !this.db.prepare("SELECT 1 FROM search.sqlite_master WHERE name='docs'").get();
      this.db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS search.docs USING fts5(tbl UNINDEXED,id UNINDEXED,title,body,tokenize='trigram')");
      if (rebuild) this.transaction(() => {
        for (const tbl of Object.keys(indexed)) {
          for (const r of this.db.prepare('SELECT id,json FROM records WHERE tbl=? AND deleted_at IS NULL').all(tbl))
            this.index(tbl,r.id,JSON.parse(r.json));
        }
      });
    } catch (e) { this.db.close(); throw e; }
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  ensurePairedDeviceColumns() {
    const existing = new Set(this.db.prepare('PRAGMA table_info(paired_devices)').all().map(c => c.name));
    const columns = [
      ['last_sync_at', 'INTEGER'], ['last_pull_at', 'INTEGER'], ['last_push_at', 'INTEGER'],
      ['last_pushed_rows', 'INTEGER'], ['last_pulled_rows', 'INTEGER'],
      ['last_conflicts', 'INTEGER'], ['last_sync_ms', 'INTEGER']
    ];
    for (const [name, type] of columns) {
      if (!existing.has(name)) this.db.exec(`ALTER TABLE paired_devices ADD COLUMN ${name} ${type}`);
    }
  }
  meta(key) { return this.db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value; }
  setMeta(key,value) { this.db.prepare('INSERT OR REPLACE INTO meta VALUES (?,?)').run(key,String(value)); }
  /** Dataset generation id: changes whenever the database is recreated/restored. */
  dataEpoch() {
    let epoch = this.meta('dataEpoch');
    if (!epoch) {
      epoch = 'lo_ep_' + randomBytes(8).toString('hex');
      this.setMeta('dataEpoch', epoch);
    }
    return epoch;
  }
  revision() { return Number(this.meta('revision') ?? 0); }
  row(tbl,id) {
    if (!id) return;
    const r = this.db.prepare('SELECT json FROM records WHERE tbl=? AND id=?').get(tbl,id);
    if (r) return JSON.parse(r.json);
  }
  revisions() {
    const rows = this.db.prepare(`SELECT tbl,max(updated_at) AS cursor FROM
      (SELECT tbl,updated_at FROM records UNION ALL SELECT tbl,updated_at FROM removals) GROUP BY tbl`).all();
    return Object.fromEntries(rows.map(r => [r.tbl,r.cursor]));
  }
  counts() {
    const rows = this.db.prepare('SELECT tbl,count(*) AS n FROM records GROUP BY tbl').all();
    return Object.fromEntries(rows.map(({tbl,n}) => [tbl,n]));
  }
  index(tbl,id,row) {
    if (tbl === 'articleSummaries') return this.index('articles',id,this.row('articles',id));
    if (!Object.hasOwn(indexed,tbl)) return;
    if (tbl === 'articles' && row) row = { ...row, ...this.row('articleSummaries',id) };
    this.db.prepare('DELETE FROM search.docs WHERE tbl=? AND id=?').run(tbl,id);
    if (!row || row.deletedAt != null) return;
    const [title,body] = indexed[tbl](row);
    this.db.prepare('INSERT INTO search.docs VALUES (?,?,?,?)').run(tbl,id,title ?? '',body ?? '');
  }
  search(query,tbl,limit) {
    const q = query.trim();
    if (!q) return [];
    requireValid(q.length <= 1000 && !q.includes('\0'),'搜索词过长或无效');
    const long = [...q].length >= 3;
    const predicate = long ? 'docs MATCH ?' : '(instr(lower(title),lower(?)) OR instr(lower(body),lower(?)))';
    const args = long ? ['"' + q.replaceAll('"','""') + '"'] : [q,q];
    const rows = this.db.prepare(`SELECT tbl,id,title,body,${long ? '-rank' : '1'} AS score
      FROM search.docs WHERE ${predicate} AND (? IS NULL OR tbl=?) ORDER BY score DESC LIMIT ?`)
      .all(...args,tbl,tbl,limit);
    return rows.map(({body,...result}) => {
      const start = Math.max(0,body.toLowerCase().indexOf(q.toLowerCase())-40);
      return { ...result, snippet:body.slice(start,start+150) || result.title };
    });
  }
  // Only typed binary fields represent object references. Imported JSON is otherwise opaque.
  reference(tbl,row,delta) {
    const ref = tbl === 'objects' ? row?.blob : tbl === 'materialBlobs' ? row?.data : undefined;
    if (!ref) return;
    requireValid(typeof ref.$blob === 'string' && (tbl !== 'objects' || ref.$blob === row.sha256),'附件引用无效');
    const result = this.db.prepare(`UPDATE blobs SET ref_count=ref_count+?,
      unused_at=CASE WHEN ref_count+?=0 THEN ? ELSE NULL END WHERE sha256=?`).run(delta,delta,Date.now(),ref.$blob);
    requireValid(result.changes,'请先上传附件',409,'MISSING_BLOB');
  }
  upsertPairedDevice({ deviceId, deviceName, platform, tokenHash, scopes, now = Date.now() }) {
    this.db.prepare(`INSERT INTO paired_devices(device_id, device_name, platform, token_hash, scopes, created_at, last_seen_at, revoked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(device_id) DO UPDATE SET
        device_name=excluded.device_name,
        platform=excluded.platform,
        token_hash=excluded.token_hash,
        scopes=excluded.scopes,
        last_seen_at=excluded.last_seen_at,
        revoked_at=NULL`)
      .run(deviceId, deviceName, platform, tokenHash, JSON.stringify(scopes), now, now);
  }
  findPairedDeviceByHash(tokenHash) {
    const row = this.db.prepare('SELECT * FROM paired_devices WHERE token_hash=?').get(tokenHash);
    return row ? this.pairedDeviceView(row) : null;
  }
  touchPairedDevice(deviceId, sync = null) {
    const now = Date.now();
    if (!sync) {
      this.db.prepare('UPDATE paired_devices SET last_seen_at=? WHERE device_id=?').run(now, deviceId);
      return;
    }
    if (sync.kind === 'pull') {
      this.db.prepare(`UPDATE paired_devices SET last_seen_at=?, last_sync_at=?, last_pull_at=?,
        last_pulled_rows=COALESCE(?, last_pulled_rows) WHERE device_id=?`)
        .run(now, now, now, Number.isSafeInteger(sync.rows) ? sync.rows : null, deviceId);
    } else if (sync.kind === 'push') {
      this.db.prepare(`UPDATE paired_devices SET last_seen_at=?, last_sync_at=?, last_push_at=?,
        last_pushed_rows=COALESCE(?, last_pushed_rows) WHERE device_id=?`)
        .run(now, now, now, Number.isSafeInteger(sync.rows) ? sync.rows : null, deviceId);
    } else if (sync.kind === 'report') {
      const report = sync.report ?? {};
      const int = (v, fallback = null) => Number.isSafeInteger(v) && v >= 0 ? v : fallback;
      this.db.prepare(`UPDATE paired_devices SET last_seen_at=?, last_sync_at=?,
        last_pulled_rows=COALESCE(?, last_pulled_rows),
        last_pushed_rows=COALESCE(?, last_pushed_rows),
        last_conflicts=COALESCE(?, last_conflicts),
        last_sync_ms=COALESCE(?, last_sync_ms) WHERE device_id=?`)
        .run(now, now, int(report.pulledRows), int(report.pushedRows), int(report.conflicts), int(report.durationMs), deviceId);
    }
  }
  pairedDeviceView(row) {
    return {
      deviceId: row.device_id,
      deviceName: row.device_name,
      platform: row.platform,
      scopes: JSON.parse(row.scopes),
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      revokedAt: row.revoked_at,
      lastSyncAt: row.last_sync_at ?? null,
      lastPullAt: row.last_pull_at ?? null,
      lastPushAt: row.last_push_at ?? null,
      lastPushedRows: row.last_pushed_rows ?? null,
      lastPulledRows: row.last_pulled_rows ?? null,
      lastConflicts: row.last_conflicts ?? null,
      lastSyncMs: row.last_sync_ms ?? null
    };
  }
  listPairedDevices() {
    return this.db.prepare(`SELECT device_id, device_name, platform, scopes, created_at, last_seen_at, revoked_at,
      last_sync_at, last_pull_at, last_push_at, last_pushed_rows, last_pulled_rows, last_conflicts, last_sync_ms
      FROM paired_devices ORDER BY created_at DESC`).all().map(row => this.pairedDeviceView(row));
  }
  revokePairedDevice(deviceId) {
    const res = this.db.prepare('UPDATE paired_devices SET revoked_at=? WHERE device_id=? AND revoked_at IS NULL').run(Date.now(), deviceId);
    return res.changes > 0;
  }
  write(tbl,id,row,time) {
    return this.writeStatus(tbl,id,row,time) === 'written';
  }
  /** Returns 'written' | 'unchanged' | 'stale' (stale = existing record is newer and won LWW). */
  writeStatus(tbl,id,row,time) {
    const prev = this.db.prepare('SELECT * FROM records WHERE tbl=? AND id=?').get(tbl,id);
    const last = prev ?? this.db.prepare('SELECT changed_at FROM removals WHERE tbl=? AND id=?').get(tbl,id);
    requireValid(Number.isSafeInteger(time) && time >= 0,'更新时间无效');
    let nextRow = row;
    let effectiveTime = time;
    let merged = false;
    if (tbl === 'words' && prev && nextRow) {
      const prevRow = JSON.parse(prev.json);
      nextRow = mergeWordRecords(prevRow, nextRow);
      effectiveTime = Math.max(time, prev.changed_at);
      merged = true;
    } else if ((tbl === 'readingDays' || tbl === 'readingRecords') && prev && nextRow) {
      const prevRow = JSON.parse(prev.json);
      nextRow = mergeReadingCountRecords(prevRow, nextRow);
      effectiveTime = Math.max(time, prev.changed_at);
      merged = true;
    }
    const json = nextRow && JSON.stringify(nextRow);
    if (last && !merged && (effectiveTime < last.changed_at || (effectiveTime === last.changed_at && !prev && nextRow))) return 'stale';
    if (prev && json === prev.json && effectiveTime === prev.changed_at) return 'unchanged';
    if (tbl === 'objects' && nextRow) requireValid(nextRow.blob?.$blob === nextRow.sha256,'附件引用无效');
    if (tbl === 'materialBlobs' && nextRow) requireValid(nextRow.data?.$blob,'附件引用无效');
    if (nextRow && tbl === 'knowledgeNotes' && nextRow.layer !== 'raw' && nextRow.deletedAt == null) {
      requireValid(Number.isFinite(new Date(nextRow.createdAt ?? 0).getTime()) &&
        Number.isFinite(new Date(nextRow.updatedAt ?? 0).getTime()) && (!nextRow.links || Array.isArray(nextRow.links)),
        '笔记时间或链接格式无效');
      notePath(this.root,nextRow);
      requireValid(!this.db.prepare(`SELECT 1 FROM records WHERE tbl=? AND id<>? AND
        lower(json_extract(json,'$.path'))=lower(?)`).get(tbl,id,nextRow.path),'笔记路径已占用',409,'PATH_CONFLICT');
    }
    const revision = Math.max(Date.now(),Number(this.meta('revision') ?? 0)+1);
    this.setMeta('revision',revision);
    if (prev) this.reference(tbl,JSON.parse(prev.json),-1);
    this.reference(tbl,nextRow,1);
    if (nextRow) {
      this.db.prepare('DELETE FROM removals WHERE tbl=? AND id=?').run(tbl,id);
      this.db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?,?,?)').run(tbl,id,json,revision,nextRow.deletedAt ?? null,effectiveTime);
    } else {
      this.db.prepare('DELETE FROM records WHERE tbl=? AND id=?').run(tbl,id);
      this.db.prepare('INSERT OR REPLACE INTO removals VALUES (?,?,?,?)').run(tbl,id,revision,effectiveTime);
    }
    this.index(tbl,id,nextRow);
    return 'written';
  }
  upsert(tbl,rows,mirror = true) {
    requireValid(Array.isArray(rows),'需要记录数组');
    const result = this.transaction(() => {
      let written = 0;
      let unchanged = 0;
      let stale = 0;
      for (const item of rows) {
        const wrapped = item?.record !== undefined;
        const r = wrapped ? item.record : item;
        requireValid(r && typeof r === 'object' && !Array.isArray(r));
        const id = rowId(tbl,r);
        const time = (wrapped ? item.changedAt : undefined) ?? r.updatedAt ?? r.deletedAt ?? r.createdAt ?? Date.now();
        const status = this.writeStatus(tbl,id,r,time);
        if (status === 'written') written++;
        else if (status === 'unchanged') unchanged++;
        else stale++;
      }
      return { written, unchanged, stale, skipped: unchanged + stale };
    });
    if (mirror && tbl === 'knowledgeNotes') scanNotes(this,true);
    return result;
  }
  page(tbl,since,limit,{ scope } = {}) {
    const data = this.db.prepare(`SELECT id,json,updated_at,changed_at FROM records WHERE tbl=? AND updated_at>?
      UNION ALL SELECT id,NULL,updated_at,changed_at FROM removals WHERE tbl=? AND updated_at>?
      ORDER BY updated_at LIMIT ?`).all(tbl,since,tbl,since,limit+1);
    const slice = data.slice(0,limit);
    const cursor = slice.at(-1)?.updated_at ?? since;
    const rows = [];
    for (const r of slice) {
      if (r.json === null) {
        if (scope === 'android' && tbl === 'metadata' && !isSyncableMetadataKey(r.id)) {
          continue;
        }
        rows.push({ id:r.id, updatedAt:r.updated_at, changedAt:r.changed_at, removed:true });
        continue;
      }
      if (scope === 'android' && tbl === 'metadata' && !isSyncableMetadataKey(r.id)) {
        continue;
      }
      const record = JSON.parse(r.json);
      if (scope === 'android' && (tbl === 'articles' || tbl === 'articleSummaries') && isExcludedAndroidArticle(record)) {
        continue;
      }
      rows.push({ id:r.id, updatedAt:r.updated_at, changedAt:r.changed_at, record });
    }
    return { rows, cursor, more:data.length > limit };
  }
}

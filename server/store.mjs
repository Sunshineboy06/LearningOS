import { DatabaseSync } from 'node:sqlite';
import { inside, requireValid } from './files.mjs';
import { notePath, scanNotes } from './knowledge.mjs';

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
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT);
INSERT OR IGNORE INTO meta VALUES ('schema','1');
`;

export class Store {
  constructor(root) {
    this.root = root;
    this.db = new DatabaseSync(inside(root,'database/learning.db'));
    try {
      this.db.exec(schema);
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
  meta(key) { return this.db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value; }
  setMeta(key,value) { this.db.prepare('INSERT OR REPLACE INTO meta VALUES (?,?)').run(key,String(value)); }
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
  write(tbl,id,row,time) {
    const prev = this.db.prepare('SELECT * FROM records WHERE tbl=? AND id=?').get(tbl,id);
    const last = prev ?? this.db.prepare('SELECT changed_at FROM removals WHERE tbl=? AND id=?').get(tbl,id);
    requireValid(Number.isSafeInteger(time) && time >= 0,'更新时间无效');
    const json = row && JSON.stringify(row);
    if (last && (time < last.changed_at || (time === last.changed_at && !prev && row))) return false;
    if (prev && json === prev.json && time === prev.changed_at) return false;
    if (tbl === 'objects' && row) requireValid(row.blob?.$blob === row.sha256,'附件引用无效');
    if (tbl === 'materialBlobs' && row) requireValid(row.data?.$blob,'附件引用无效');
    if (row && tbl === 'knowledgeNotes' && row.layer !== 'raw' && row.deletedAt == null) {
      requireValid(Number.isFinite(new Date(row.createdAt ?? 0).getTime()) &&
        Number.isFinite(new Date(row.updatedAt ?? 0).getTime()) && (!row.links || Array.isArray(row.links)),
        '笔记时间或链接格式无效');
      notePath(this.root,row);
      requireValid(!this.db.prepare(`SELECT 1 FROM records WHERE tbl=? AND id<>? AND
        lower(json_extract(json,'$.path'))=lower(?)`).get(tbl,id,row.path),'笔记路径已占用',409,'PATH_CONFLICT');
    }
    const revision = Math.max(Date.now(),Number(this.meta('revision') ?? 0)+1);
    this.setMeta('revision',revision);
    if (prev) this.reference(tbl,JSON.parse(prev.json),-1);
    this.reference(tbl,row,1);
    if (row) {
      this.db.prepare('DELETE FROM removals WHERE tbl=? AND id=?').run(tbl,id);
      this.db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?,?,?)').run(tbl,id,json,revision,row.deletedAt ?? null,time);
    } else {
      this.db.prepare('DELETE FROM records WHERE tbl=? AND id=?').run(tbl,id);
      this.db.prepare('INSERT OR REPLACE INTO removals VALUES (?,?,?,?)').run(tbl,id,revision,time);
    }
    this.index(tbl,id,row);
    return true;
  }
  upsert(tbl,rows,mirror = true) {
    requireValid(Array.isArray(rows),'需要记录数组');
    const written = this.transaction(() => {
      let n = 0;
      for (const item of rows) {
        const wrapped = item?.record !== undefined;
        const r = wrapped ? item.record : item;
        requireValid(r && typeof r === 'object' && !Array.isArray(r));
        const id = rowId(tbl,r);
        const time = (wrapped ? item.changedAt : undefined) ?? r.updatedAt ?? r.deletedAt ?? r.createdAt ?? Date.now();
        if (this.write(tbl,id,r,time)) n++;
      }
      return n;
    });
    if (mirror && tbl === 'knowledgeNotes') scanNotes(this,true);
    return { written };
  }
  page(tbl,since,limit) {
    const data = this.db.prepare(`SELECT id,json,updated_at,changed_at FROM records WHERE tbl=? AND updated_at>?
      UNION ALL SELECT id,NULL,updated_at,changed_at FROM removals WHERE tbl=? AND updated_at>?
      ORDER BY updated_at LIMIT ?`).all(tbl,since,tbl,since,limit+1);
    const rows = data.slice(0,limit).map(r => ({ id:r.id, updatedAt:r.updated_at, changedAt:r.changed_at,
      ...(r.json === null ? { removed:true } : { record:JSON.parse(r.json) }) }));
    return { rows, cursor:rows.at(-1)?.updatedAt ?? since, more:data.length > limit };
  }
}

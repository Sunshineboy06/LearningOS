import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function requireValid(condition, message = '请求格式不正确', status = 400, code = 'INVALID') {
  if (!condition) throw Object.assign(new Error(message), { status, apiCode: code });
}

// Reject junctions as well as traversal and Windows aliases / alternate streams.
export function inside(root, name, create = false) {
  const parts = name.split('/');
  let current = root;
  for (const part of parts) {
    requireValid(part && !/[. ]$|[<>:"\\|?*\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part), '路径无效');
    current = path.join(current, part);
    if (create && current !== path.join(root, ...parts) && !fs.existsSync(current)) fs.mkdirSync(current);
    requireValid(!fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink(), '不支持链接路径');
  }
  return current;
}

export function setup(root) {
  for (const dir of ['database','objects/documents','objects/images','objects/audio','knowledge/courses',
    'knowledge/reflections','knowledge/english','cache/thumbnails','cache/previews','cache/temporary',
    'models/tts','models/asr','models/ocr','models/embedding','backups/snapshots','backups/manifests']) {
    inside(root, dir + '/placeholder', true);
  }
  const readme = inside(root, 'README.txt');
  if (!fs.existsSync(readme)) fs.writeFileSync(readme, `Learning OS 本地数据目录
database 保存学习记录和全文索引，objects 保存原始资料。请勿单独删除或移动文件。
knowledge 保存可编辑的 Markdown 笔记，同步时会保留冲突副本。
backups 是数据库快照与清单，不包含原件。请停止服务后另行备份整个目录。
cache 是可清空的缓存，models 为可选本地模型预留。
.token 是本机访问凭据，请勿分享。`, { flag: 'wx' });
  const file = inside(root, '.token');
  if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  const token = fs.readFileSync(file, 'utf8').trim();
  requireValid(/^[a-f0-9]{64}$/.test(token), '数据目录令牌损坏');
  return token;
}

const extensions = { 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif',
  'audio/mpeg':'mp3','audio/mp4':'m4a','audio/wav':'wav','audio/ogg':'ogg','application/pdf':'pdf' };
// Allow a little headroom above the 200 MiB import limit only for original uploads.
const maxObjectBytes = 210 * 1024 * 1024;
function checkSize(size) {
  requireValid(size <= maxObjectBytes, '原件不能超过 210 MB', 413, 'TOO_LARGE');
}

async function matchesFile(file, sha) {
  const digest = createHash('sha256');
  for await (const part of fs.createReadStream(file)) digest.update(part);
  return digest.digest('hex') === sha;
}

export async function putObject({ root, db }, sha, kind, mime, req) {
  requireValid(['images','audio','documents'].includes(kind) && /^[\w.+-]+\/[\w.+-]+$/.test(mime), '对象类型无效');
  checkSize(Number(req.headers['content-length'] ?? 0));
  const tmp = inside(root, 'cache/temporary/' + randomUUID());
  const digest = createHash('sha256');
  let size = 0;
  const handle = await fs.promises.open(tmp, 'wx');
  try {
    try {
      // Keep the socket alive on overflow so the caller receives the 413 response.
      for await (const part of req.iterator({ destroyOnReturn: false })) {
        size += part.length;
        checkSize(size);
        digest.update(part);
        await handle.writeFile(part);
      }
    } finally {
      await handle.close();
    }
    requireValid(digest.digest('hex') === sha, '文件校验失败', 422, 'SHA_MISMATCH');
    const old = db.prepare('SELECT * FROM blobs WHERE sha256=?').get(sha);
    const relative = old?.path ?? `objects/${kind}/${sha.slice(0,2)}/${sha}.${extensions[mime] ?? 'bin'}`;
    const file = inside(root, relative, true);
    const exists = fs.existsSync(file) && await matchesFile(file, sha) && fs.existsSync(file);
    if (!exists) fs.renameSync(tmp, file);
    const now = Date.now();
    db.prepare('INSERT OR IGNORE INTO blobs VALUES (?,?,?,?,?,0,?,?)').run(sha, kind, mime, size, relative, now, now);
    db.prepare('UPDATE blobs SET unused_at=? WHERE sha256=? AND ref_count=0').run(now, sha);
    return { sha256: sha, deduplicated: exists };
  } finally { fs.rmSync(tmp, { force: true }); }
}

export function collectObjects({ root, db }, now = Date.now()) {
  for (const blob of db.prepare('SELECT * FROM blobs WHERE ref_count=0 AND unused_at<=?').all(now - 7*86400000)) {
    fs.rmSync(inside(root, blob.path), { force: true });
    db.prepare('DELETE FROM blobs WHERE sha256=?').run(blob.sha256);
  }
}

export function backup(store, date = new Date(), manual = false) {
  const { root, db } = store;
  const localDate = new Date(date.getTime() - date.getTimezoneOffset()*60000);
  const day = localDate.toISOString().slice(0,10);
  const manifest = key => inside(root, 'backups/manifests/' + key + '.json');
  const snapshot = key => inside(root, 'backups/snapshots/' + key + '.db');
  if (!manual && fs.existsSync(manifest(day)) && fs.existsSync(snapshot(day))) return;
  const temp = snapshot(randomUUID());
  db.prepare('VACUUM main INTO ?').run(temp);
  const result = { time: date.toISOString(), counts: store.counts(),
    objects: db.prepare('SELECT count(*) AS files, coalesce(sum(size),0) AS bytes FROM blobs').get() };
  const save = key => {
    fs.renameSync(temp, snapshot(key));
    fs.writeFileSync(manifest(key), JSON.stringify(result, null, 2));
  };
  // Keep a separate manual copy without replacing the first snapshot of the day.
  if (manual) { save('manual-' + date.getTime() + '-' + randomUUID()); return result; }
  save(day);
  const monday = new Date(localDate);
  monday.setUTCDate(localDate.getUTCDate() - (localDate.getUTCDay()+6)%7);
  const weekly = 'week-' + monday.toISOString().slice(0,10);
  if (!fs.existsSync(snapshot(weekly))) {
    fs.copyFileSync(snapshot(day), temp);
    save(weekly);
  }
  const names = fs.readdirSync(inside(root,'backups/manifests')).sort().reverse();
  for (const [prefix, keep] of [['',14],['week-',8]]) {
    const pattern = new RegExp('^' + prefix + '\\d{4}-\\d\\d-\\d\\d\\.json$');
    for (const name of names.filter(n => pattern.test(n)).slice(keep)) {
      const key = name.slice(0,-5);
      fs.rmSync(snapshot(key), { force:true });
      fs.unlinkSync(manifest(key));
    }
  }
  return result;
}

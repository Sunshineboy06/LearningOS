import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { hash, inside, requireValid } from './files.mjs';

export function notePath(root, note) {
  requireValid(typeof note.path === 'string' && /\.md$/i.test(note.path) && note.path.length <= 1000, '笔记需要 Markdown 路径');
  return inside(root,'knowledge/' + note.path,true);
}
export function listFiles(root) {
  const files = [];
  function walk(relative) {
    for (const entry of fs.readdirSync(inside(root,relative), { withFileTypes:true })) {
      const name = relative + '/' + entry.name;
      if (entry.isDirectory()) walk(name);
      if (entry.isFile() && /\.md$/i.test(entry.name)) {
        const file = inside(root,name);
        files.push({ path:name.slice(10), absolutePath:file, mtime:fs.statSync(file).mtimeMs });
      }
    }
  }
  walk('knowledge');
  return files;
}

function render(store, n, all) {
  const meta = { title:n.title, layer:n.layer, course:store.row('spaces',n.spaceId)?.name ?? null,
    lesson:store.row('lessons',n.lessonId)?.title ?? null, sources:n.sources ?? [],
    created:new Date(n.createdAt ?? 0).toISOString(), updated:new Date(n.updatedAt ?? 0).toISOString() };
  const yaml = Object.entries(meta).map(([k,v]) => k + ': ' + JSON.stringify(v));
  const links = [];
  for (const id of n.links ?? []) {
    const note = all.get(id);
    if (!note) continue;
    const name = path.basename(note.path);
    const plain = name === note.title + '.md' &&
      ![...all.values()].some(o => o.id !== id && path.basename(o.path).toLowerCase() === name.toLowerCase());
    links.push('- [[' + (plain ? note.title : note.path.slice(0,-3) + '|' + note.title) + ']]');
  }
  const suffix = links.length ? ['', '', '## 相关', '', ...links].join('\n') : '';
  return { content:['---', ...yaml, '---', '', n.markdown].join('\n') + suffix + '\n', suffix };
}

function preserve(store, file, note) {
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g,'-');
  const target = file.slice(0,-3) + '（外部修改 ' + stamp + '）.md';
  fs.copyFileSync(file,target,fs.constants.COPYFILE_EXCL);
  store.upsert('notifications', [{ id:randomUUID(), type:'system', level:'warning',
    title:'已保留外部笔记修改', message:note.title + ' 的外部版本已另存为 ' + path.basename(target),
    read:false, createdAt:now.getTime() }]);
}

export function scanNotes(store, force = false) {
  const all = new Map();
  for (const {json} of store.db.prepare("SELECT json FROM records WHERE tbl='knowledgeNotes' AND deleted_at IS NULL").all()) {
    const note = JSON.parse(json);
    if (note.layer !== 'raw') all.set(note.id,note);
  }
  for (let note of all.values()) {
    const key = 'mirror:' + note.id;
    const base = JSON.parse(store.meta(key) ?? 'null');
    const file = notePath(store.root,note);
    const stat = fs.statSync(file,{ throwIfNoEntry:false });
    const same = base?.path === note.path;
    const changed = !same || base.row !== hash(JSON.stringify(note));
    if (!force && !changed && stat && stat.mtimeMs === base.mtime) continue;
    const disk = stat && fs.readFileSync(file);
    if (!changed && disk && hash(disk) === base.hash) {
      if (stat.mtimeMs !== base.mtime) store.setMeta(key,JSON.stringify({...base,mtime:stat.mtimeMs}));
      continue;
    }
    let rendered = render(store,note,all);
    if (disk && (!same || hash(disk) !== base.hash) && hash(disk) !== hash(rendered.content)) {
      if (changed) preserve(store,file,note);
      else {
        const text = disk.toString('utf8').replace(/\r\n/g,'\n');
        let markdown = text.replace(/^\uFEFF?---\n[\s\S]*?\n---\n\n?/,'').replace(/\n$/,'');
        if (base.suffix && markdown.endsWith(base.suffix)) markdown = markdown.slice(0,-base.suffix.length);
        const title = text.match(/^---\n(?:.*\n)*?title: (.+)$/m)?.[1];
        let name = note.title;
        if (title) {
          try { const value = JSON.parse(title); if (typeof value === 'string') name = value; }
          catch { name = title.trim(); }
        }
        note = { ...note, title:name, markdown, userEdited:true, updatedAt:Math.max(Date.now(),(note.updatedAt ?? 0)+1) };
        store.upsert('knowledgeNotes',[note],false);
        // Keep external front matter and formatting on disk.
        rendered = { content:disk, suffix:base.suffix };
      }
    }
    if (!disk || hash(disk) !== hash(rendered.content)) {
      const tmp = file + '.' + randomUUID() + '.tmp';
      fs.writeFileSync(tmp,rendered.content,{ flag:'wx' });
      try {
        if (disk && hash(fs.readFileSync(file)) !== hash(disk)) preserve(store,file,note);
        if (!disk) fs.copyFileSync(tmp,file,fs.constants.COPYFILE_EXCL);
        else fs.renameSync(tmp,file);
      } finally { fs.rmSync(tmp,{ force:true }); }
    }
    store.setMeta(key,JSON.stringify({ path:note.path, mtime:fs.statSync(file).mtimeMs, hash:hash(rendered.content),
      suffix:rendered.suffix, row:hash(JSON.stringify(note)) }));
  }
}

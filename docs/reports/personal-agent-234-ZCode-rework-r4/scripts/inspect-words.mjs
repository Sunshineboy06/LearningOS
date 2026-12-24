// Inspect specific dictionary entries (base + ext) from public/dict.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dictDir = path.join(root, 'public/dict');
const extDir = path.join(dictDir, 'ext');
const words = process.argv.slice(2);

const entries = new Map();
const folded = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dictDir, `${ch}.json`), 'utf8'));
  const map = obj.e && typeof obj.e === 'object' ? obj.e : obj;
  for (const [k, v] of Object.entries(map)) {
    entries.set(k, v);
    const lower = k.toLowerCase();
    if (!folded.has(lower) || k === lower) folded.set(lower, k);
  }
}
const get = (w) => entries.get(w) ?? entries.get(folded.get(w.toLowerCase()));
const extMap = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(extDir, `${ch}.json`), 'utf8'));
  for (const [k, v] of Object.entries(obj)) extMap.set(k, v);
}
const extFolded = new Map();
for (const k of extMap.keys()) {
  const lower = k.toLowerCase();
  if (!extFolded.has(lower) || k === lower) extFolded.set(lower, k);
}
const extGet = (w) => extMap.get(w) ?? extMap.get(extFolded.get(w.toLowerCase()));

const out = {};
for (const w of words) {
  const packed = get(w);
  out[w] = {
    key: entries.has(w) ? w : (folded.get(w.toLowerCase()) ?? null),
    ipa: packed?.[0] ?? null,
    senses: packed?.[1] ?? null,
    tags: packed?.[2] ?? null,
    flags: packed?.[3] ?? null,
    forms: packed?.[4] ?? null,
    enSenses: packed?.[5] ?? null,
    ext: extGet(w) ?? null
  };
}
console.log(JSON.stringify(out, null, 2));

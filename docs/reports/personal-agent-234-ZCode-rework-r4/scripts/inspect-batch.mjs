// Dump raw ECDICT + current base/ext entries + membership/review status for a batch of words.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv } from '../../../../scripts/build-dict.mjs';

const root = process.cwd();
const words = process.argv.slice(2);
const want = new Set(words);

const dictDir = path.join(root, 'public/dict');
const extDir = path.join(dictDir, 'ext');
const entries = new Map();
const folded = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dictDir, `${ch}.json`), 'utf8'));
  const map = obj.e && typeof obj.e === 'object' ? obj.e : obj;
  for (const [k, v] of Object.entries(map)) {
    entries.set(k, v);
    const l = k.toLowerCase();
    if (!folded.has(l) || k === l) folded.set(l, k);
  }
}
const getKey = (w) => (entries.has(w) ? w : folded.get(w.toLowerCase()));
const ext = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(extDir, `${ch}.json`), 'utf8'));
  for (const [k, v] of Object.entries(obj)) ext.set(k, v);
}
const extFolded = new Map();
for (const k of ext.keys()) {
  const l = k.toLowerCase();
  if (!extFolded.has(l) || k === l) extFolded.set(l, k);
}
const extGet = (w) => ext.get(w) ?? ext.get(extFolded.get(w.toLowerCase()));

const mod = await import(pathToFileURL(path.join(root, 'scripts/dict-learner/content-review.mjs')).href);
const reviewedLower = new Map(Object.keys(mod.reviewedWords).map((k) => [k.toLowerCase(), k]));
const isReviewed = (w) => Boolean(mod.reviewedWords[w] || reviewedLower.has(w.toLowerCase()));

const booksDir = path.join(root, 'src/lib/wordbooks/data');
const readBook = (id) => {
  const raw = JSON.parse(fs.readFileSync(path.join(booksDir, `${id}.json`), 'utf8'));
  return (raw.words ?? []).map((x) => (typeof x === 'string' ? x : x.word));
};
const hf = new Set([...readBook('cet4-frequency'), ...readBook('cet6-frequency')].map((w) => w.toLowerCase()));
const bookMembership = new Map();
for (const f of fs.readdirSync(booksDir).filter((f) => f.endsWith('.json'))) {
  const id = f.replace(/\.json$/, '');
  for (const w of readBook(id)) {
    const l = w.toLowerCase();
    if (!bookMembership.has(l)) bookMembership.set(l, []);
    bookMembership.get(l).push(id);
  }
}

const csv = fs.readFileSync(path.join(root, 'scripts/.cache/ecdict.csv'), 'utf8');
const rows = parseCsv(csv);
const header = rows.next().value;
const idx = Object.fromEntries(header.map((h, i) => [h, i]));
const raw = {};
for (const row of rows) {
  const w = row[idx.word];
  const l = w.toLowerCase();
  if (want.has(w) || want.has(l)) {
    raw[w] = { phonetic: row[idx.phonetic], definition: row[idx.definition], translation: row[idx.translation], tag: row[idx.tag] };
  }
}

const out = {};
for (const w of words) {
  const key = getKey(w);
  const packed = key ? entries.get(key) : null;
  out[w] = {
    key,
    hf: hf.has(w.toLowerCase()),
    books: bookMembership.get(w.toLowerCase()) ?? [],
    reviewed: isReviewed(w),
    raw: raw[w] ?? raw[Object.keys(raw).find((k) => k.toLowerCase() === w.toLowerCase())] ?? null,
    ipa: packed?.[0] ?? null,
    senses: packed?.[1] ?? null,
    tags: packed?.[2] ?? null,
    enSenses: packed?.[5] ?? null,
    ext: extGet(w) ?? null
  };
}
console.log(JSON.stringify(out, null, 2));

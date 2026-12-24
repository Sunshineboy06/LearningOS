// Scans all reviewedWords entries for POS coverage gaps and structural oddities.
// Prints headwords + POS/count summaries only.
import fs from 'node:fs';
import path from 'node:path';

const { reviewedWords } = await import('../../../../scripts/dict-learner/content-review.mjs');
const dir = path.join(process.cwd(), 'public/dict');
const map = new Map(); const folded = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dir, `${ch}.json`), 'utf8'));
  const e = obj.e && typeof obj.e === 'object' ? obj.e : obj;
  for (const [k, v] of Object.entries(e)) {
    map.set(k, v);
    const l = k.toLowerCase();
    if (!folded.has(l) || k === l) folded.set(l, k);
  }
}
const get = (w) => map.get(w) ?? map.get(folded.get(w.toLowerCase()));
const unpack = (raw) => (raw ?? []).map((s) => (Array.isArray(s) ? [String(s[0] ?? ''), String(s[1] ?? '')] : ['', String(s ?? '')]));
const normPos = (p) => {
  const x = p.trim().toLowerCase();
  if (['vt.', 'vi.', 'v.'].includes(x)) return 'v';
  if (['n.'].includes(x)) return 'n';
  if (['adj.'].includes(x)) return 'adj';
  if (['adv.'].includes(x)) return 'adv';
  if (['pron.'].includes(x)) return 'pron';
  if (['conj.'].includes(x)) return 'conj';
  if (['prep.'].includes(x)) return 'prep';
  if (['abbr.'].includes(x)) return 'abbr';
  if (['num.'].includes(x)) return 'num';
  if (['art.'].includes(x)) return 'art';
  if (['int.', 'interj.'].includes(x)) return 'interj';
  return x;
};

const gaps = [];
const noEn = [];
const noZh = [];
for (const word of Object.keys(reviewedWords)) {
  const e = get(word);
  if (!e) { gaps.push({ word, issue: 'missing_entry' }); continue; }
  const zh = unpack(e[1]);
  const en = unpack(e[5]);
  if (!en.length) noEn.push(word);
  if (!zh.length) noZh.push(word);
  const zhPos = new Set(zh.filter(([, m]) => !/^\[/.test(m.trim())).map(([p]) => normPos(p)).filter(Boolean));
  const enPos = new Set(en.map(([p]) => normPos(p)).filter(Boolean));
  const missingEn = [...zhPos].filter((p) => !enPos.has(p));
  if (missingEn.length) gaps.push({ word, missingEn, zhPos: [...zhPos], enPos: [...enPos], enCount: en.length, enPosNoMarker: en.filter(([p]) => !p).length });
}
console.log(JSON.stringify({
  reviewed: Object.keys(reviewedWords).length,
  noEnCount: noEn.length, noEn: noEn.slice(0, 60),
  noZhCount: noZh.length,
  gapCount: gaps.length,
  gaps
}, null, 2));
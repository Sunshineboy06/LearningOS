// Whole-dictionary quality scan (counts/headwords only, no definition dumps).
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.cwd(), 'public/dict');
const map = new Map();
const folded = new Map();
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
const unpack = (raw) => (raw ?? []).map((s) => (Array.isArray(s) ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') } : { pos: '', meaning: String(s ?? '') }));
const domainTag = (m) => { const mm = m.trim().match(/^\[([^\]]+)\]/); return mm ? mm[1] : ''; };

const flags = {
  longZh: [], garbledZh: [], emptyEnPos: 0, domainZhCount: 0, cyrillicZh: [], weirdEn: [],
  domainTagCounts: {}
};
for (const [word, packed] of map) {
  const zh = unpack(packed[1]);
  const en = unpack(packed[5]);
  for (const s of zh) {
    if (s.meaning.length > 180) flags.longZh.push(word);
    if (/[\u0400-\u04FF]/.test(s.meaning)) flags.cyrillicZh.push(word);
    const tag = domainTag(s.meaning);
    if (tag) {
      flags.domainZhCount++;
      flags.domainTagCounts[tag] = (flags.domainTagCounts[tag] ?? 0) + 1;
    }
  }
  for (const s of en) {
    if (!s.pos) flags.emptyEnPos++;
    if (/[\u0400-\u04FF\ufffd]/.test(s.meaning)) flags.weirdEn.push(word);
  }
}
console.log(JSON.stringify({
  entries: map.size,
  longZhCount: flags.longZh.length, longZh: flags.longZh.slice(0, 30),
  garbledZh: flags.garbledZh.length,
  cyrillicZhCount: flags.cyrillicZh.length, cyrillicZh: flags.cyrillicZh.slice(0, 30),
  weirdEnCount: flags.weirdEn.length, weirdEn: flags.weirdEn.slice(0, 30),
  emptyEnPos: flags.emptyEnPos,
  domainZhCount: flags.domainZhCount,
  domainTagCounts: flags.domainTagCounts
}, null, 2));

if (process.argv.includes('--reviewed')) {
  const { reviewedWords } = await import('../../../../scripts/dict-learner/content-review.mjs');
  const reviewedKeys = Object.keys(reviewedWords);
  const withDomain = [];
  const cyr = [];
  for (const w of reviewedKeys) {
    const e = get(w);
    if (!e) { console.log('MISSING_REVIEWED', w); continue; }
    const zh = unpack(e[1]);
    const domains = zh.filter((s) => domainTag(s.meaning));
    if (domains.length) withDomain.push([w, domains.map((s) => domainTag(s.meaning))]);
    if (zh.some((s) => /[\u0400-\u04FF\ufffd]/.test(s.meaning))) cyr.push(w);
  }
  console.log(JSON.stringify({ reviewedCount: reviewedKeys.length, reviewedWithDomainCount: withDomain.length, reviewedWithDomain: withDomain.slice(0, 60), reviewedCyrillic: cyr }));
}
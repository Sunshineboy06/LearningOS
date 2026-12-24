// R4 dictionary risk scan over pending/retained high-frequency and wordbook words.
// Read-only: loads public/dict, wordbook data, and the reviewed ledger from source maps.
// Writes a structured report for manual word-by-word review (not a substitute for it).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const dictDir = path.join(root, 'public/dict');
const extDir = path.join(dictDir, 'ext');
const booksDir = path.join(root, 'src/lib/wordbooks/data');
const outFile = process.argv[2] || path.join(root, 'docs/reports/personal-agent-234-ZCode-rework-r4/dict/risk-scan.json');

const mod = await import(pathToFileURL(path.join(root, 'scripts/dict-learner/content-review.mjs')).href);
const reviewedLower = new Map(Object.keys(mod.reviewedWords).map((k) => [k.toLowerCase(), k]));
const isReviewed = (w) => Boolean(mod.reviewedWords[w] || reviewedLower.has(w.toLowerCase()));

const entries = new Map();
const folded = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const raw = JSON.parse(fs.readFileSync(path.join(dictDir, `${ch}.json`), 'utf8'));
  const obj = raw.e && typeof raw.e === 'object' ? raw.e : raw;
  for (const [k, v] of Object.entries(obj)) {
    entries.set(k, v);
    const lower = k.toLowerCase();
    if (!folded.has(lower) || k === lower) folded.set(lower, k);
  }
}
const getKey = (w) => (entries.has(w) ? w : folded.get(String(w).toLowerCase()));
const get = (w) => entries.get(getKey(w));

const ext = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(extDir, `${ch}.json`), 'utf8'));
  for (const [k, v] of Object.entries(obj)) ext.set(k, v);
}
const extFolded = new Map();
for (const k of ext.keys()) {
  const lower = k.toLowerCase();
  if (!extFolded.has(lower) || k === lower) extFolded.set(lower, k);
}
const extGet = (w) => ext.get(w) ?? ext.get(extFolded.get(String(w).toLowerCase()));

const readBook = (id) => {
  const raw = JSON.parse(fs.readFileSync(path.join(booksDir, `${id}.json`), 'utf8'));
  return (raw.words ?? []).map((x) => (typeof x === 'string' ? x : x.word)).filter(Boolean);
};
const hfWords = [...new Set([...readBook('cet4-frequency'), ...readBook('cet6-frequency')].map((w) => w.toLowerCase()))];
const hfSet = new Set(hfWords);
const allBookWords = new Map();
for (const f of fs.readdirSync(booksDir).filter((f) => f.endsWith('.json'))) {
  const id = f.replace(/\.json$/, '');
  for (const w of readBook(id)) {
    const l = w.toLowerCase();
    if (!allBookWords.has(l)) allBookWords.set(l, w);
  }
}
const bookWords = [...allBookWords.values()];

const unpack = (raw) => (Array.isArray(raw) ? raw : []).map((s) => Array.isArray(s)
  ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
  : { pos: '', meaning: String(s ?? '') });

const POS_PAT = /^(n|v|vt|vi|adj|adv|prep|conj|pron|int|interj|aux|num|art|abbr)\.$/;
function posSetFromZh(senses) {
  const set = new Set();
  for (const s of senses) {
    if (/^\[/.test(s.meaning.trim())) continue;
    if (POS_PAT.test(s.pos)) set.add(s.pos.replace(/^vt\.$|^vi\.$/, 'v.'));
  }
  return set;
}
const enPosNorm = (p) => p.replace(/^vt\.$|^vi\.$/, 'v.');

function duplicateTerms(senses) {
  const seen = new Map();
  const dups = [];
  for (const s of senses) {
    if (/^\[/.test(s.meaning.trim())) continue;
    for (const part of s.meaning.split(/[；;，,、]/)) {
      const term = part.trim().replace(/[（(].*?[）)]/g, '').trim();
      if (!term || term.length < 2) continue;
      const key = term;
      if (seen.has(key)) dups.push(key);
      else seen.set(key, true);
    }
  }
  return [...new Set(dups)];
}

const typoPatterns = [/欧州/, /美州/, /亚州/, /非州/, /澳州/];
const strictTypo = /欧州/;

const results = { generatedAt: new Date().toISOString(), hfTotal: hfSet.size, bookTotal: bookWords.length, pendingHf: 0, pendingBooks: 0, typoHits: [], candidates: [] };

// Full dictionary typo/odd-character scan (all entries).
const allWords = [...entries.keys()];
for (const w of allWords) {
  const packed = entries.get(w);
  const zh = unpack(packed[1]);
  for (const s of zh) {
    if (strictTypo.test(s.meaning)) {
      results.typoHits.push({ word: w, scope: hfSet.has(w.toLowerCase()) ? 'hf' : (allBookWords.has(w.toLowerCase()) ? 'book' : 'full'), reviewed: isReviewed(w), sense: `${s.pos} ${s.meaning}` });
    }
  }
}

const seenLower = new Set();
for (const w of [...hfWords, ...bookWords.map((x) => x.toLowerCase())]) {
  if (seenLower.has(w)) continue;
  seenLower.add(w);
  const key = getKey(w);
  if (!key) continue;
  const packed = get(key);
  const zh = unpack(packed[1]);
  const en = unpack(packed[5]);
  const reviewed = isReviewed(key) || isReviewed(w);
  const hf = hfSet.has(w);
  if (!reviewed) {
    if (hf) results.pendingHf++;
    results.pendingBooks++;
  }
  const zhPos = posSetFromZh(zh);
  const enPos = new Set(en.map((s) => enPosNorm(s.pos)).filter(Boolean));
  const missingEnPos = [...zhPos].filter((p) => !enPos.has(p));
  const firstZhPos = zh.find((s) => !/^\[/.test(s.meaning.trim()))?.pos;
  const firstEnPos = en[0]?.pos;
  const firstPosMismatch = firstZhPos && firstEnPos && enPosNorm(firstZhPos) !== enPosNorm(firstEnPos);
  const domainLines = zh.filter((s) => /^\[/.test(s.meaning.trim())).map((s) => s.meaning);
  const dups = duplicateTerms(zh);
  const extra = extGet(key);
  const issues = [];
  if (missingEnPos.length) issues.push('missing_en_pos:' + missingEnPos.join('/'));
  if (firstPosMismatch) issues.push(`first_pos_mismatch:${firstZhPos}->${firstEnPos}`);
  if (domainLines.length) issues.push('has_domain');
  if (dups.length) issues.push('dup_terms:' + dups.join('|'));
  if (!en.length) issues.push('no_en_senses');
  if (en.length === 1) issues.push('single_en_sense');
  if (issues.length) {
    results.candidates.push({
      word: key,
      hf,
      books: allBookWords.has(w) ? true : false,
      reviewed,
      score: (hf ? 10 : 0) + (extra ? 1 : 0) + (missingEnPos.length ? 5 : 0) + (dups.length ? 4 : 0) + (domainLines.length ? 2 : 0) + (en.length === 1 ? 2 : 0),
      issues,
      zh,
      en,
      extFields: extra ? Object.keys(extra).filter((k) => k !== 'word') : []
    });
  }
}
results.candidates.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));
fs.writeFileSync(outFile, JSON.stringify(results, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  hfTotal: results.hfTotal,
  bookTotal: results.bookTotal,
  pendingHf: results.pendingHf,
  pendingBooks: results.pendingBooks,
  typoHits: results.typoHits,
  candidates: results.candidates.length,
  top: results.candidates.slice(0, 60).map((c) => ({ word: c.word, hf: c.hf, score: c.score, issues: c.issues, zh: c.zh.map((s) => `${s.pos} ${s.meaning}`), en: c.en.map((s) => `${s.pos} ${s.meaning}`) }))
}, null, 2));

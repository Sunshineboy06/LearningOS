// R3 dictionary inspection helper. Prints compact summaries (headwords, labels, counts,
// sanitized short glosses) and never dumps raw JSON or known-garbage characters.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2] ?? process.cwd();
const mode = process.argv[3] ?? 'stats';
const args = process.argv.slice(4);
const dictDir = path.join(root, 'public/dict');
const extDir = path.join(dictDir, 'ext');
const booksDir = path.join(root, 'src/lib/wordbooks/data');

function loadDict(dir, isExt = false) {
  const map = new Map();
  const folded = new Map();
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    const file = path.join(dir, `${ch}.json`);
    if (!fs.existsSync(file)) continue;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const obj = isExt ? raw : (raw.e && typeof raw.e === 'object' ? raw.e : raw);
    for (const [k, v] of Object.entries(obj)) {
      map.set(k, v);
      const lower = k.toLowerCase();
      if (!folded.has(lower) || k === lower) folded.set(lower, k);
    }
  }
  return { map, folded };
}
function get(dict, word) {
  if (dict.map.has(word)) return [word, dict.map.get(word)];
  const k = dict.folded.get(String(word).toLowerCase());
  return k ? [k, dict.map.get(k)] : [word, null];
}
const unpack = (arr) => (arr || []).map((s) => Array.isArray(s)
  ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
  : { pos: '', meaning: String(s ?? '') });

const SAN_RE = /[^\u4e00-\u9fffA-Za-z0-9 .,;:!?'"()\[\]\-–—…·/&+%$#@*=<>\u3001\u3002\uff0c\uff1b\uff1a\uff08\uff09\u3010\u3011\u201c\u201d\u2018\u2019\uff01\uff1f]/g;
const san = (s) => String(s).replace(SAN_RE, ' ').replace(/\s+/g, ' ').trim();

const base = loadDict(dictDir);
const ext = loadDict(extDir, true);

if (mode === 'summary' || mode === 'tags') {
  for (const w of args) {
    const [key, packed] = get(base, w);
    if (!packed) { console.log(`${w}: MISSING`); continue; }
    const zh = unpack(packed[1]);
    const en = unpack(packed[5]);
    const [ekey, e] = get(ext, key);
    const domains = zh.filter((s) => /^\[[^\]]+\]/.test(s.meaning)).map((s) => (/^\[([^\]]+)\]/.exec(s.meaning) || [])[1]);
    if (mode === 'tags') {
      console.log(`${key}: ipa=${packed[0] ? 'y' : 'n'} zh=${zh.length} en=${en.length} domains=${domains.join(',') || '-'} ext=${e ? Object.keys(e).filter((k) => Array.isArray(e[k]) ? e[k].length : e[k]).join(',') : '-'}`);
      continue;
    }
    console.log(`\n## ${key} ipa=${san(packed[0] || '-')}`);
    console.log('ZH: ' + zh.map((s) => `${s.pos} ${san(s.meaning)}`.trim()).join(' | ').slice(0, 420));
    console.log('EN: ' + en.map((s) => `${s.pos} ${san(s.meaning)}`.trim()).join(' | ').slice(0, 420));
    if (e) {
      const collocs = (e.collocations || []).map((c) => `${c.phrase} (${c.pos}) = ${san(c.meaning)}`).join(' ; ');
      const examples = (e.examples || []).map((x) => `${san(x.en)} => ${san(x.zh)}`).join(' ; ');
      console.log('COLLOC: ' + collocs.slice(0, 360));
      console.log('EX: ' + examples.slice(0, 360));
    }
  }
} else if (mode === 'stats') {
  const reviewed = (await import(pathToFileURL(path.join(root, 'scripts/dict-learner/content-review.mjs')).href)).reviewedWords;
  const rev = new Set(Object.keys(reviewed).map((k) => k.toLowerCase()));
  const lists = {};
  for (const f of fs.readdirSync(booksDir).filter((x) => x.endsWith('.json'))) {
    const d = JSON.parse(fs.readFileSync(path.join(booksDir, f), 'utf8'));
    lists[f.replace('.json', '')] = (d.words || []).map((x) => typeof x === 'string' ? x : x.word).filter(Boolean);
  }
  const hf = [...new Set([...(lists['cet4-frequency'] || []), ...(lists['cet6-frequency'] || [])])];
  const all = [...new Set(Object.values(lists).flat())];
  console.log(JSON.stringify({
    highFreq: { total: hf.length, reviewed: hf.filter((w) => rev.has(w.toLowerCase())).length, pending: hf.filter((w) => !rev.has(w.toLowerCase())).length },
    books: { total: all.length, reviewed: all.filter((w) => rev.has(w.toLowerCase())).length, pending: all.filter((w) => !rev.has(w.toLowerCase())).length },
    reviewedKeys: Object.keys(reviewed).length
  }));
} else if (mode === 'heuristics') {
  // List unreviewed candidates (keys + risk reasons only) in high-freq / books scopes.
  const scope = args[0] === 'bookonly' ? 'bookonly' : 'hf';
  const reviewed = (await import(pathToFileURL(path.join(root, 'scripts/dict-learner/content-review.mjs')).href)).reviewedWords;
  const rev = new Set(Object.keys(reviewed).map((k) => k.toLowerCase()));
  const lists = {};
  for (const f of fs.readdirSync(booksDir).filter((x) => x.endsWith('.json'))) {
    const d = JSON.parse(fs.readFileSync(path.join(booksDir, f), 'utf8'));
    lists[f.replace('.json', '')] = (d.words || []).map((x) => typeof x === 'string' ? x : x.word).filter(Boolean);
  }
  const hf = [...new Set([...(lists['cet4-frequency'] || []), ...(lists['cet6-frequency'] || [])])];
  const all = [...new Set(Object.values(lists).flat())];
  const hfSet = new Set(hf.map((w) => w.toLowerCase()));
  const pool = scope === 'hf' ? hf.filter((w) => !rev.has(w.toLowerCase())) : all.filter((w) => !rev.has(w.toLowerCase()) && !hfSet.has(w.toLowerCase()));
  const rows = [];
  for (const w of pool) {
    const [key, packed] = get(base, w);
    if (!packed) continue;
    const zh = unpack(packed[1]);
    const en = unpack(packed[5]);
    const [ekey, e] = get(ext, key);
    const domains = zh.filter((s) => /^\[[^\]]+\]/.test(s.meaning)).length;
    const noEn = en.length === 0;
    const enPosless = en.some((s) => !s.pos);
    const hasExt = Boolean(e && ['collocations', 'examples', 'confusable', 'secondarySenses', 'pronunciations'].some((k) => (e[k] || []).length));
    const risk = [];
    if (domains) risk.push('domain');
    if (noEn) risk.push('noEn');
    if (enPosless) risk.push('enPosless');
    if (!hasExt) risk.push('noExt');
    if (zh.length < 2) risk.push('zh1');
    rows.push(`${key}\t${risk.join(',')}`);
  }
  console.log(`count=${rows.length}`);
  console.log(rows.slice(0, Number(args[1] || 120)).join('\n'));
} else {
  console.log('unknown mode');
}

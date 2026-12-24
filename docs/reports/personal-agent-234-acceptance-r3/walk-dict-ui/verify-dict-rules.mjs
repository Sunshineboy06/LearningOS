// Rework verification: hashes, budgets, F5a format checks and A6 derivation rules.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '../../../..');
const EVIDENCE = path.resolve(__dirname, '..');
const DICT = path.join(REPO, 'public/dict');
const EXT = path.join(DICT, 'ext');
const L = 'abcdefghijklmnopqrstuvwxyz';
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const baseMeta = readJson(path.join(DICT, 'meta.json'));
const extMeta = readJson(path.join(EXT, 'meta.json'));
const baseMap = new Map();
const extMap = new Map();
let baseShardBytes = 0;
let maxBaseShard = { file: '', bytes: 0 };
let baseHashMismatches = [];
for (const [file, expected] of Object.entries(baseMeta.shardHashes)) {
  const buf = fs.readFileSync(path.join(DICT, file));
  const actual = sha256(buf);
  if (actual !== expected) baseHashMismatches.push({ file, expected, actual });
  baseShardBytes += buf.length;
  if (buf.length > maxBaseShard.bytes) maxBaseShard = { file, bytes: buf.length };
  for (const [k, v] of Object.entries(JSON.parse(buf.toString('utf8')).e)) baseMap.set(k, v);
}
let extShardBytes = 0;
let maxExtShard = { file: '', bytes: 0 };
let extHashMismatches = [];
for (const ch of L) {
  const file = `${ch}.json`;
  const filePath = path.join(EXT, file);
  const buf = fs.readFileSync(filePath);
  const actual = sha256(buf);
  if (actual !== extMeta.shardHashes[ch]) extHashMismatches.push({ file, expected: extMeta.shardHashes[ch], actual });
  extShardBytes += buf.length;
  if (buf.length > maxExtShard.bytes) maxExtShard = { file, bytes: buf.length };
  for (const [k, v] of Object.entries(JSON.parse(buf.toString('utf8')))) extMap.set(k, v);
}
const metaBytes = fs.statSync(path.join(DICT, 'meta.json')).size;
const licenseBytes = fs.statSync(path.join(DICT, 'LICENSE-ECDICT.txt')).size;
const rankedBytes = fs.statSync(path.join(DICT, 'ranked.txt')).size;
const baseTotalBytes = baseShardBytes + metaBytes + licenseBytes;

const unpack = (arr) => (arr ?? []).map((s) => Array.isArray(s)
  ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
  : { pos: '', meaning: String(s) });
let enTrailing = 0, enOddQuote = 0, duplicatePosRows = 0;
const formatProblems = [];
for (const [word, packed] of baseMap) {
  for (const s of unpack(packed[5])) {
    if (/[;:：；]$/u.test(s.meaning.trim())) { enTrailing++; if (formatProblems.length < 20) formatProblems.push(`${word}:en_trailing`); }
    if (((s.meaning.match(/"/g) ?? []).length % 2) === 1) { enOddQuote++; if (formatProblems.length < 20) formatProblems.push(`${word}:en_quote`); }
  }
  const seenPos = new Set();
  for (const s of unpack(packed[1])) {
    if (!s.pos || /^\[[^\]]+\]/.test(s.meaning.trim())) continue;
    if (seenPos.has(s.pos)) { duplicatePosRows++; if (formatProblems.length < 20) formatProblems.push(`${word}:dup_pos`); }
    seenPos.add(s.pos);
  }
}
const BASE_VERBS_ENDING = new Set([
  'spring', 'bring', 'sing', 'ring', 'sting', 'swing', 'cling', 'fling', 'sling', 'wring',
  'string', 'ping', 'ting', 'zing', 'breed', 'feed', 'need', 'seed', 'weed', 'bleed',
  'speed', 'proceed', 'succeed', 'exceed', 'precede', 'concede', 'accede', 'recede',
  'embed', 'shed', 'shred', 'wed', 'red'
]);
const NON_ADV = new Set(['apply', 'comply', 'imply', 'reply', 'supply', 'rely', 'multiply', 'fly', 'only', 'early', 'likely']);
function suspiciousCollPos(c) {
  if (c.pos !== 'v.') return false;
  const toks = String(c.phrase ?? '').toLowerCase().replace(/^(?:a|an|the)\s+/u, '').split(/\s+/).filter(Boolean);
  const part = (t) => t && !BASE_VERBS_ENDING.has(t) && /(?:ing|ed)$/.test(t);
  const adv = (t) => t && /ly$/.test(t) && !NON_ADV.has(t);
  if (toks[0] === 'be') return Boolean(adv(toks[1]) && part(toks[2]));
  return Boolean(part(toks[0]) || (adv(toks[0]) && part(toks[1])));
}
let collVProblems = 0;
let collAdjFixed = 0;
for (const [word, ext] of extMap) {
  for (const c of ext.collocations ?? []) {
    if (suspiciousCollPos(c)) { collVProblems++; formatProblems.push(`${word}:coll_v:${c.phrase}`); }
    if (c.pos === 'adj.' && /(?:overwhelming majority|highly organized desk|culturally enriching experience)/.test(c.phrase)) collAdjFixed++;
  }
}

// A6 derivation checks
const hasDeriv = (src, dst) => (extMap.get(src)?.derivations ?? []).some((d) => d.word.toLowerCase() === dst.toLowerCase());
const negativePairs = [
  ['career', 'care'], ['display', 'play'], ['floor', 'flo'], ['tense', 'intense'],
  ['record', 'cord'], ['present', 'represent'], ['discover', 'cover'], ['income', 'come'],
  ['mistake', 'take'], ['return', 'turn'], ['understand', 'stand'], ['career', 'careerism']
];
const negativeResults = negativePairs.map(([a, b]) => {
  const aToB = hasDeriv(a, b);
  const bToA = hasDeriv(b, a);
  return { pair: `${a} <-> ${b}`, aToB, bToA, clean: !aToB && !bToA };
});
const positivePairs = [
  ['care', 'careful'], ['care', 'careless'], ['produce', 'product'], ['decide', 'decision'],
  ['judge', 'judgment'], ['intense', 'intensity'], ['intense', 'intensify']
];
const positiveResults = positivePairs.map(([a, b]) => ({ pair: `${a} -> ${b}`, present: hasDeriv(a, b) }));
const lowerBase = new Set([...baseMap.keys()].map((k) => k.toLowerCase()));
let derivLinks = 0, nonCuratedRelations = 0, danglingTargets = 0;
for (const [word, ext] of extMap) {
  for (const d of ext.derivations ?? []) {
    derivLinks++;
    if (!/^同根派生/.test(d.relation)) nonCuratedRelations++;
    if (!baseMap.has(d.word) && !lowerBase.has(d.word.toLowerCase())) danglingTargets++;
  }
}

// Optional: compare collocation POS against the pre-rework snapshot to report how many
// participial adjectives were re-tagged from v. to adj.
const baselineExtDir = path.join(os.tmpdir(), 'lo-dict-c-rework', 'before-dict', 'ext');
const collocationPosChanges = [];
if (fs.existsSync(baselineExtDir)) {
  for (const ch of L) {
    const before = readJson(path.join(baselineExtDir, `${ch}.json`));
    const after = readJson(path.join(EXT, `${ch}.json`));
    for (const [word, ext] of Object.entries(after)) {
      const old = before[word];
      if (!old) continue;
      const oldPos = new Map((old.collocations ?? []).map((c) => [c.phrase, c.pos]));
      for (const c of ext.collocations ?? []) {
        if (oldPos.has(c.phrase) && oldPos.get(c.phrase) !== c.pos) {
          collocationPosChanges.push(`${word}: ${c.phrase} (${oldPos.get(c.phrase)} -> ${c.pos})`);
        }
      }
    }
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  base: {
    version: baseMeta.buildDate,
    entryCount: baseMeta.entryCount,
    metaSha256: sha256(fs.readFileSync(path.join(DICT, 'meta.json'))),
    rankedSha256: sha256(fs.readFileSync(path.join(DICT, 'ranked.txt'))),
    rankedBytes,
    shardBytes: baseShardBytes,
    metaBytes,
    licenseBytes,
    totalBytes: baseTotalBytes,
    budgetBytes: 12_000_000,
    budgetOk: baseTotalBytes <= 12_000_000,
    maxShard: maxBaseShard,
    maxShardLimit: 1_500_000,
    maxShardOk: maxBaseShard.bytes <= 1_500_000,
    hashMismatches: baseHashMismatches
  },
  ext: {
    version: extMeta.version,
    entryCount: extMeta.entryCount,
    metaSha256: sha256(fs.readFileSync(path.join(EXT, 'meta.json'))),
    totalBytes: extMeta.totalBytes,
    shardBytes: extShardBytes,
    maxShard: maxExtShard,
    hashMismatches: extHashMismatches
  },
  f5a: {
    enTrailingPunctuation: enTrailing,
    enOddQuote: enOddQuote,
    duplicatePosRows,
    collVAdjectiveMislabeled: collVProblems,
    collAdjFixed,
    collocationPosChangeCount: collocationPosChanges.length,
    collocationPosChanges,
    problems: formatProblems
  },
  a6: {
    totalDerivLinks: derivLinks,
    nonCuratedRelations,
    danglingTargets,
    negativeResults,
    allNegativeClean: negativeResults.every((r) => r.clean),
    positiveResults,
    allPositivePresent: positiveResults.every((r) => r.present)
  }
};
fs.writeFileSync(path.join(EVIDENCE, 'dict-rules-report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));

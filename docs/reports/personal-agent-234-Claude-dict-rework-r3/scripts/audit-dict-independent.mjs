import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const BASE_DIR = path.join(ROOT, 'public/dict');
const EXT_DIR = path.join(BASE_DIR, 'ext');
const OUT_DIR = path.join(ROOT, 'docs/reports/personal-agent-234-Claude-dict-rework-r3/dict');
const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];

const BLIND_SEED = process.env.LO_R3_BLIND_SEED || 'accept-r3-549a9dbb2afc';
const J05_SEED = process.env.LO_R3_J05_SEED || 'accept-r3-j05-95e7e8d27d9e';
const LEDGER_DIR = process.env.LO_R3_LEDGER_DIR
  ? path.resolve(process.env.LO_R3_LEDGER_DIR)
  : path.join(ROOT, 'docs/reports/personal-agent-234-Claude-dict-rework-r3/dict/ledger');

const LOGICAL_BOOKS = {
  'cet4-frequency': ['cet4-frequency'],
  'cet4-syllabus': ['cet4-syllabus-1', 'cet4-syllabus-2'],
  'cet6-frequency': ['cet6-frequency'],
  'cet6-new': ['cet6-new'],
  'cet6-full': ['cet6-full-1', 'cet6-full-2', 'cet6-full-3'],
  'kaoyan-frequency': ['kaoyan-frequency'],
  'kaoyan-syllabus': ['kaoyan-syllabus-1', 'kaoyan-syllabus-2'],
  'ielts-awl': ['ielts-awl'],
  'ielts-core': ['ielts-core'],
  'toefl-core': ['toefl-core'],
  'toefl-syllabus': ['toefl-syllabus-1', 'toefl-syllabus-2', 'toefl-syllabus-3']
};

const CONTROLS = [
  'judgment', 'enrich', 'turnover', 'career', 'display', 'floor', 'tense', 'address',
  'approach', 'record', 'present', 'can', 'will', 'mean', 'issue', 'download',
  'laptop', 'funding', 'affordable', 'APP', 'China', 'polish', 'Polish', 'wil',
  'mis', 'com', 'cal', 'pre', 'reservior'
];
const CONTROLS_LOWER = new Set(CONTROLS.map((w) => w.toLowerCase()));

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function unpackSenses(raw) {
  return (Array.isArray(raw) ? raw : []).map((s) =>
    Array.isArray(s) ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') } : { pos: '', meaning: String(s ?? '') }
  );
}

function parseEntry(packed) {
  if (!Array.isArray(packed)) return null;
  return {
    ipa: String(packed[0] ?? ''),
    senses: unpackSenses(packed[1]),
    tags: packed[2] ?? [],
    flags: packed[3] ?? 0,
    forms: packed[4] ?? [],
    enSenses: unpackSenses(packed[5] ?? [])
  };
}

function readBookWords(ids) {
  const words = [];
  for (const id of ids) {
    const data = readJson(path.join(ROOT, 'src/lib/wordbooks/data', `${id}.json`));
    for (const item of data.words ?? []) {
      words.push(typeof item === 'string' ? item : item.word);
    }
  }
  return words;
}

fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. Q08: Base & extension shard hashes and size budgets
const baseMeta = readJson(path.join(BASE_DIR, 'meta.json'));
const extMeta = readJson(path.join(EXT_DIR, 'meta.json'));
const rankedBuf = fs.readFileSync(path.join(BASE_DIR, 'ranked.txt'));
const rankedLines = rankedBuf.toString('utf8').trim().split(/\r?\n/);

let baseShardBytes = 0;
let baseMaxShardBytes = 0;
const baseHashMismatches = [];
const baseMap = new Map();
const baseFolded = new Map();

for (const ch of LETTERS) {
  const file = path.join(BASE_DIR, `${ch}.json`);
  const buf = fs.readFileSync(file);
  baseShardBytes += buf.length;
  if (buf.length > baseMaxShardBytes) baseMaxShardBytes = buf.length;
  const actualHash = sha256(buf);
  const expectedHash = baseMeta.shardHashes?.[`${ch}.json`];
  if (actualHash !== expectedHash) baseHashMismatches.push({ file: `dict/${ch}.json`, actualHash, expectedHash });
  const parsed = JSON.parse(buf.toString('utf8'));
  const exact = parsed.e && typeof parsed.e === 'object' ? parsed.e : parsed;
  for (const [k, v] of Object.entries(exact)) {
    baseMap.set(k, v);
    const lower = k.toLowerCase();
    if (!baseFolded.has(lower) || k === lower) baseFolded.set(lower, k);
  }
}

const metaBytes = fs.statSync(path.join(BASE_DIR, 'meta.json')).size;
const licensePath = path.join(BASE_DIR, 'LICENSE-ECDICT.txt');
const licenseBytes = fs.existsSync(licensePath) ? fs.statSync(licensePath).size : 0;
const baseTotalBudgetBytes = baseShardBytes + metaBytes + licenseBytes;

let extShardBytes = 0;
let extMaxShardBytes = 0;
const extHashMismatches = [];
const extMap = new Map();
const extFolded = new Map();

for (const ch of LETTERS) {
  const file = path.join(EXT_DIR, `${ch}.json`);
  const buf = fs.readFileSync(file);
  extShardBytes += buf.length;
  if (buf.length > extMaxShardBytes) extMaxShardBytes = buf.length;
  const actualHash = sha256(buf);
  const expectedHash = extMeta.shardHashes?.[ch] ?? extMeta.shardHashes?.[`${ch}.json`];
  if (actualHash !== expectedHash) extHashMismatches.push({ file: `dict/ext/${ch}.json`, actualHash, expectedHash });
  const parsed = JSON.parse(buf.toString('utf8'));
  for (const [k, v] of Object.entries(parsed)) {
    extMap.set(k, v);
    const lower = k.toLowerCase();
    if (!extFolded.has(lower) || k === lower) extFolded.set(lower, k);
  }
}

const resolveBaseKey = (w) => (baseMap.has(w) ? w : baseFolded.get(w.toLowerCase()) ?? null);
const resolveExtKey = (w) => (extMap.has(w) ? w : extFolded.get(w.toLowerCase()) ?? null);

// 2. A6: Full derivation scan
let totalDerivLinks = 0;
const nonCuratedRelations = [];
const danglingTargets = [];
for (const [word, ext] of extMap) {
  for (const d of ext.derivations ?? []) {
    totalDerivLinks++;
    if (!String(d.relation ?? '').startsWith('同根派生')) {
      nonCuratedRelations.push({ word, target: d.word, relation: d.relation });
    }
    if (!resolveBaseKey(d.word)) {
      danglingTargets.push({ word, target: d.word });
    }
  }
}

function hasDeriv(a, b) {
  const ka = resolveExtKey(a);
  if (!ka) return false;
  return (extMap.get(ka)?.derivations ?? []).some((d) => d.word.toLowerCase() === b.toLowerCase());
}

const negativePairs = [
  ['career', 'care'], ['display', 'play'], ['floor', 'flo'], ['tense', 'intense'],
  ['record', 'cord'], ['present', 'represent'], ['discover', 'cover'], ['income', 'come'],
  ['mistake', 'take'], ['return', 'turn'], ['understand', 'stand'], ['career', 'careerism']
];
const positivePairs = [
  ['care', 'careful'], ['care', 'careless'], ['produce', 'product'],
  ['decide', 'decision'], ['judge', 'judgment'], ['intense', 'intensity'], ['intense', 'intensify']
];

const negativeResults = negativePairs.map(([a, b]) => ({
  pair: `${a} <-> ${b}`,
  aToB: hasDeriv(a, b),
  bToA: hasDeriv(b, a),
  clean: !hasDeriv(a, b) && !hasDeriv(b, a)
}));
const positiveResults = positivePairs.map(([a, b]) => ({
  pair: `${a} -> ${b}`,
  present: hasDeriv(a, b)
}));

// 3. Q01 / Q02 / Q04: Independent counts over 889 / 10,180 / 58,226
const hfRaw = [...readBookWords(LOGICAL_BOOKS['cet4-frequency']), ...readBookWords(LOGICAL_BOOKS['cet6-frequency'])];
const hfDedup = [...new Map(hfRaw.map((w) => [w.toLowerCase(), w])).values()];

const allBookRaw = Object.values(LOGICAL_BOOKS).flatMap((ids) => readBookWords(ids));
const allBookDedup = [...new Map(allBookRaw.map((w) => [w.toLowerCase(), w])).values()];

function computeCoverage(words) {
  const c = { total: words.length, anyExt: 0, collocations: 0, examples: 0, secondarySenses: 0, confusables: 0, derivations: 0, pronunciations: 0, anomaly: 0, missingIpa: 0 };
  for (const w of words) {
    const bk = resolveBaseKey(w);
    const bp = bk ? parseEntry(baseMap.get(bk)) : null;
    if (!bp || !bp.ipa.trim()) c.missingIpa++;
    const ek = resolveExtKey(w);
    if (!ek) continue;
    const e = extMap.get(ek);
    c.anyExt++;
    if (e.collocations?.length) c.collocations++;
    if (e.examples?.length) c.examples++;
    if (e.secondarySenses?.length) c.secondarySenses++;
    if (e.confusables?.length) c.confusables++;
    if (e.derivations?.length) c.derivations++;
    if (e.pronunciations?.length) c.pronunciations++;
    if (e.anomaly) c.anomaly++;
  }
  return c;
}

const hfCoverage = computeCoverage(hfDedup);
const bookCoverage = computeCoverage(allBookDedup);

const cSummary = readJson(path.join(LEDGER_DIR, 'audit-summary.json'));
const cSummaryText = JSON.stringify(cSummary);
const hasRetainedVerified = cSummaryText.includes('retained_verified');

const cHfLedger = readJson(path.join(LEDGER_DIR, 'high-freq-889-ledger.json'));
const ledgerMap = new Map(cHfLedger.records.map((r) => [String(r.word).toLowerCase(), r]));

// Export control words full entries
const controlEntries = {};
for (const w of ['judgment', 'enrich', 'turnover', 'address', 'approach', 'career', 'display', 'floor', 'tense', 'wil', 'reservior', 'longer', 'cafe', 'celebrity', 'oven', 'invalid', 'odd']) {
  const bk = resolveBaseKey(w);
  const ek = resolveExtKey(w);
  controlEntries[w] = {
    headword: bk,
    base: bk ? parseEntry(baseMap.get(bk)) : null,
    ext: ek ? extMap.get(ek) : null,
    ledgerStatus: ledgerMap.get(w.toLowerCase())?.semanticReview ?? null
  };
}

// 4. Q03: Brand new blind sample (60 words from 889 using BLIND_SEED)
const eligible = cHfLedger.records.filter((r) => !CONTROLS_LOWER.has(String(r.word).toLowerCase()));
const revisedPool = eligible.filter((r) => r.changedThisRound || r.inheritedChangedFromEcdict || String(r.semanticReview?.reviewConclusion || '').startsWith('修订'));
const retainedPool = eligible.filter((r) => !r.changedThisRound && !r.inheritedChangedFromEcdict && !r.anomaly);
const riskPool = eligible.filter((r) => r.anomaly || (r.structure?.issues || []).includes('domain_only') || (r.after?.senses || []).some((s) => /^\[[^\]]+\]/.test(String(s.meaning || ''))));

const used = new Set();
function pickGroup(pool, count, groupName) {
  const sorted = pool
    .filter((r) => !used.has(r.word))
    .map((r) => ({ r, h: sha256(`${BLIND_SEED}|${r.word}`) }))
    .sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0))
    .slice(0, count);
  for (const s of sorted) used.add(s.r.word);
  return sorted.map(({ r, h }) => {
    const bk = resolveBaseKey(r.word);
    const ek = resolveExtKey(r.word);
    return {
      group: groupName,
      word: r.word,
      sampleHash: h,
      cLedgerStatus: r.semanticReview?.status ?? null,
      cLedgerConclusion: r.semanticReview?.conclusion ?? r.semanticReview?.reviewConclusion ?? null,
      changedThisRound: Boolean(r.changedThisRound),
      inheritedChanged: Boolean(r.inheritedChangedFromEcdict),
      base: bk ? parseEntry(baseMap.get(bk)) : null,
      ext: ek ? extMap.get(ek) : null
    };
  });
}

const blind60 = [
  ...pickGroup(revisedPool, 30, 'revised'),
  ...pickGroup(retainedPool, 20, 'retained'),
  ...pickGroup(riskPool, 10, 'risk')
];

// 5. J05: Brand new stratified sample from remaining 9 logical books (4 each = 36 unique words)
const hfLower = new Set(hfDedup.map((w) => w.toLowerCase()));
const j05Used = new Set();
const j05_36 = [];
for (const [bookName, ids] of Object.entries(LOGICAL_BOOKS)) {
  if (bookName === 'cet4-frequency' || bookName === 'cet6-frequency') continue;
  const bookWords = [...new Map(readBookWords(ids).map((w) => [w.toLowerCase(), w])).values()]
    .filter((w) => !hfLower.has(w.toLowerCase()) && !CONTROLS_LOWER.has(w.toLowerCase()) && !j05Used.has(w.toLowerCase()));
  const picked = bookWords
    .map((w) => ({ w, h: sha256(`${J05_SEED}|${bookName}|${w}`) }))
    .sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0))
    .slice(0, 4);
  for (const item of picked) {
    j05Used.add(item.w.toLowerCase());
    const bk = resolveBaseKey(item.w);
    const ek = resolveExtKey(item.w);
    j05_36.push({
      book: bookName,
      word: item.w,
      sampleHash: item.h,
      base: bk ? parseEntry(baseMap.get(bk)) : null,
      ext: ek ? extMap.get(ek) : null
    });
  }
}

const summary = {
  generatedAt: new Date().toISOString(),
  base: {
    entryCount: baseMap.size,
    metaEntryCount: baseMeta.entryCount,
    buildDate: baseMeta.buildDate,
    shardBytes: baseShardBytes,
    totalBudgetBytes: baseTotalBudgetBytes,
    budgetOk: baseTotalBudgetBytes <= 12_000_000,
    maxShardBytes: baseMaxShardBytes,
    maxShardOk: baseMaxShardBytes <= 1_500_000,
    hashMismatches: baseHashMismatches,
    rankedRows: rankedLines.length - 1,
    rankedBytes: rankedBuf.length,
    rankedSha256: sha256(rankedBuf)
  },
  ext: {
    version: extMeta.version,
    entryCount: extMap.size,
    metaEntryCount: extMeta.entryCount,
    buildDate: extMeta.buildDate,
    totalBytes: extShardBytes,
    metaTotalBytes: extMeta.totalBytes,
    maxShardBytes: extMaxShardBytes,
    hashMismatches: extHashMismatches
  },
  a6: {
    totalDerivLinks,
    nonCuratedRelationsCount: nonCuratedRelations.length,
    nonCuratedRelations: nonCuratedRelations.slice(0, 20),
    danglingTargetsCount: danglingTargets.length,
    danglingTargets: danglingTargets.slice(0, 20),
    negativeResults,
    allNegativeClean: negativeResults.every((r) => r.clean),
    positiveResults,
    allPositivePresent: positiveResults.every((r) => r.present)
  },
  q01: {
    hfCoverage,
    bookCoverage,
    hasRetainedVerified,
    cMetaHf: cSummary.scopes?.highFreq889?.semantics ?? null,
    cMetaBooks: cSummary.scopes?.wordbooks10180?.semantics ?? null,
    cMetaFull: cSummary.scopes?.fullDict58226?.semantics ?? null
  },
  blindSampleMeta: {
    seed: BLIND_SEED,
    total: blind60.length,
    groups: {
      revised: blind60.filter((x) => x.group === 'revised').length,
      retained: blind60.filter((x) => x.group === 'retained').length,
      risk: blind60.filter((x) => x.group === 'risk').length
    }
  },
  j05SampleMeta: {
    seed: J05_SEED,
    total: j05_36.length,
    books: [...new Set(j05_36.map((x) => x.book))].length
  },
  controlEntries
};

fs.writeFileSync(path.join(OUT_DIR, 'independent-blind-60.json'), JSON.stringify({ seed: BLIND_SEED, sample: blind60 }, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'independent-j05-36.json'), JSON.stringify({ seed: J05_SEED, sample: j05_36 }, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'independent-dict-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({
  baseEntries: summary.base.entryCount,
  baseBudgetOk: summary.base.budgetOk,
  baseMaxShardOk: summary.base.maxShardOk,
  baseHashMismatches: summary.base.hashMismatches.length,
  extVersion: summary.ext.version,
  extEntries: summary.ext.entryCount,
  extHashMismatches: summary.ext.hashMismatches.length,
  totalDerivLinks: summary.a6.totalDerivLinks,
  nonCurated: summary.a6.nonCuratedRelationsCount,
  dangling: summary.a6.danglingTargetsCount,
  allNegativeClean: summary.a6.allNegativeClean,
  allPositivePresent: summary.a6.allPositivePresent,
  hasRetainedVerified: summary.q01.hasRetainedVerified,
  hfTotal: hfCoverage.total,
  hfExt: hfCoverage.anyExt,
  bookTotal: bookCoverage.total,
  bookExt: bookCoverage.anyExt,
  blind60: summary.blindSampleMeta.total,
  j05_36: summary.j05SampleMeta.total
}, null, 2));

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const SEED = 'learningos-r2-2026-12-21';
const CONTROLS = [
  'judgment', 'enrich', 'turnover', 'career', 'display', 'floor', 'tense', 'address', 'approach',
  'record', 'present', 'can', 'will', 'mean', 'issue', 'download', 'laptop', 'funding', 'affordable',
  'APP', 'China', 'polish', 'Polish', 'wil', 'mis', 'com', 'cal', 'pre', 'reservior'
];
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function readJson(path) {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
}

const wb4 = readJson('src/lib/wordbooks/data/cet4-frequency.json');
const wb6 = readJson('src/lib/wordbooks/data/cet6-frequency.json');
const domainWords = [...new Set([...(wb4.words || []), ...(wb6.words || [])].map((w) => (typeof w === 'string' ? w : w.word)))];
const domainSet = new Set(domainWords);
const domainLower = new Map(domainWords.map((w) => [w.toLowerCase(), w]));

const ledger = readJson('docs/reports/personal-agent-234-DeepSeek-C/high-freq-889-ledger.json');
const sampleFile = readJson('docs/reports/personal-agent-234-DeepSeek-C/blind-sample.json');
const ledgerMap = new Map(ledger.records.map((r) => [String(r.word).toLowerCase(), r]));

// Load final base dictionary shards.
const baseDict = new Map();
for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
  const shard = readJson(`public/dict/${letter}.json`);
  const exact = shard.e && typeof shard.e === 'object' ? shard.e : shard;
  for (const [word, entry] of Object.entries(exact)) baseDict.set(word.toLowerCase(), { word, entry });
}
function parseBaseEntry(raw) {
  const [ipa, sensesRaw, tags, freq, forms, enSensesRaw] = raw;
  const senses = Array.isArray(sensesRaw)
    ? sensesRaw.map((s) => Array.isArray(s) ? { pos: String(s[0] || ''), meaning: String(s[1] || '') } : { pos: '', meaning: String(s) })
    : [];
  const enSenses = Array.isArray(enSensesRaw)
    ? enSensesRaw.map((s) => Array.isArray(s) ? { pos: String(s[0] || ''), meaning: String(s[1] || '') } : { pos: '', meaning: String(s) })
    : [];
  return { ipa: String(ipa ?? ''), senses, enSenses, tags: tags || [], freq: freq ?? null, forms: forms || [] };
}

// Load final extension shards.
const extDict = new Map();
let extRawCount = 0;
for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
  const shard = readJson(`public/dict/ext/${letter}.json`);
  for (const [word, ext] of Object.entries(shard)) {
    extRawCount += 1;
    extDict.set(word.toLowerCase(), { word, ext });
  }
}
const extMeta = readJson('public/dict/ext/meta.json');

// Independently recompute the deterministic blind sample from the ledger pools.
const controlsLower = new Set(CONTROLS.map((w) => w.toLowerCase()));
const eligible = ledger.records.filter((r) => !CONTROLS.includes(r.word) && !controlsLower.has(r.word.toLowerCase()));
const revisedPool = eligible.filter((r) => r.changedThisRound || r.inheritedChangedFromEcdict || String(r.semanticReview?.reviewConclusion || '').startsWith('修订'));
const riskPool = eligible.filter((r) => r.anomaly || (r.structure?.issues || []).includes('domain_only') || (r.after?.senses || []).some((s) => /^\[[^\]]+\]/.test(String(s.meaning || ''))));
const retainedPool = eligible.filter((r) => !r.changedThisRound && !r.inheritedChangedFromEcdict && !r.anomaly);
const used = new Set();
function take(pool, count) {
  const picked = pool
    .filter((r) => !used.has(r.word))
    .map((r) => ({ r, h: sha256(`${SEED}|${r.word}`) }))
    .sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0))
    .slice(0, count);
  for (const item of picked) used.add(item.r.word);
  return picked.map((x) => x.r.word);
}
const recomputed = [
  ...take(revisedPool, 30).map((w) => ({ word: w, group: 'revised' })),
  ...take(retainedPool, 20).map((w) => ({ word: w, group: 'retained' })),
  ...take(riskPool, 10).map((w) => ({ word: w, group: 'risk' }))
];
const sampleWords = sampleFile.sample.map((s) => s.word);
const recomputedMatches = recomputed.length === sampleWords.length &&
  recomputed.every((x, i) => x.word === sampleWords[i] && x.group === sampleFile.sample[i].group);

// Sample file hash/order checks.
const groupSorted = ['revised', 'retained', 'risk'].every((group) => {
  const rows = sampleFile.sample.filter((s) => s.group === group);
  const hs = rows.map((s) => sha256(`${SEED}|${s.word}`));
  return hs.every((h, i) => i === 0 || hs[i - 1] <= h);
});
const hashMatches = sampleFile.sample.every((s) => sha256(`${SEED}|${s.word}`) === s.sampleHash);

// Audit each sample word against the delivered dictionary.
const sampleAudit = [];
for (const item of sampleFile.sample) {
  const key = item.word.toLowerCase();
  const found = baseDict.get(key);
  const parsed = found ? parseBaseEntry(found.entry) : null;
  const extFound = extDict.get(key)?.ext || null;
  const issues = [];
  if (!domainSet.has(item.word) && !domainLower.has(key)) issues.push('not-in-889-domain');
  if (!parsed) {
    issues.push('missing-base-entry');
  } else {
    if (!parsed.ipa.trim()) issues.push('empty-ipa');
    if (/[·•.\s]{1,}/.test(parsed.ipa) || /[<>{}]/.test(parsed.ipa)) issues.push('suspicious-ipa');
    if (!parsed.senses.length) issues.push('no-senses');
    if (parsed.senses[0] && !parsed.senses[0].pos) issues.push('first-sense-missing-pos');
    const meanings = parsed.senses.map((s) => s.meaning.trim()).filter(Boolean);
    if (new Set(meanings).size !== meanings.length) issues.push('duplicate-sense');
    if (item.after) {
      const afterSenses = item.after.senses || [];
      const actualSenses = parsed.senses.map((s) => ({ pos: s.pos, meaning: s.meaning }));
      if (String(item.after.ipa ?? '') !== parsed.ipa) issues.push('sample-ipa-mismatch');
      if (JSON.stringify(afterSenses) !== JSON.stringify(actualSenses)) issues.push('sample-senses-mismatch');
    }
  }
  if (extFound) {
    const examples = extFound.examples || [];
    const collocations = extFound.collocations || [];
    for (const ex of examples) {
      if (!ex.en || !ex.zh) issues.push('example-missing-en-zh');
      if (ex.source && ex.source !== 'original' && ex.source !== 'ecdic' && ex.source !== 'dict') {
        // Only flag unknown provenance if not documented.
      }
      const stem = key.slice(0, Math.max(3, key.length - 2));
      if (ex.en && !ex.en.toLowerCase().includes(stem)) issues.push(`example-maybe-unrelated:${ex.en.slice(0, 40)}`);
    }
    for (const c of collocations) {
      if (!c.phrase || !c.meaning) issues.push('collocation-incomplete');
    }
    for (const d of extFound.derivations || []) {
      const dkey = String(d.word || '').toLowerCase();
      if (dkey && !baseDict.has(dkey) && !extDict.has(dkey)) issues.push(`derivation-target-missing:${d.word}`);
    }
  } else if ((item.extensionFields || []).length > 0) {
    issues.push('extension-claimed-but-missing');
  }
  const semantic = item.semanticReview || {};
  if (semantic.status === 'reviewed' && !String(semantic.reviewConclusion || '').trim()) issues.push('reviewed-without-conclusion');
  if (semantic.status === 'reviewed' && !semantic.basis) issues.push('reviewed-without-basis');
  sampleAudit.push({
    word: item.word,
    group: item.group,
    sampleHash: item.sampleHash,
    semanticStatus: semantic.status || 'unknown',
    conclusion: semantic.conclusion || '',
    ipa: parsed?.ipa || '',
    senses: parsed?.senses?.slice(0, 3) || [],
    extensionFields: extFound ? Object.keys(extFound).filter((k) => !['word','anomaly'].includes(k)) : [],
    examples: (extFound?.examples || []).map((e) => ({ en: e.en, zh: e.zh })),
    collocations: (extFound?.collocations || []).map((c) => `${c.phrase}（${c.meaning}）`),
    derivations: (extFound?.derivations || []).map((d) => `${d.word}(${d.relation})`),
    issues,
    matchSampleAfter: !issues.includes('sample-ipa-mismatch') && !issues.includes('sample-senses-mismatch')
  });
}

// Control words / A6 derivation checks across all delivered extension shards.
const controlWords = ['judgment', 'enrich', 'turnover', 'career', 'display', 'floor', 'tense', 'address', 'approach', 'record', 'present'];
const controlAudit = controlWords.map((word) => {
  const key = word.toLowerCase();
  const found = baseDict.get(key);
  const parsed = found ? parseBaseEntry(found.entry) : null;
  const ext = extDict.get(key)?.ext || null;
  return {
    word,
    ipa: parsed?.ipa || '',
    firstSenses: parsed?.senses?.slice(0, 3) || [],
    firstPos: parsed?.senses?.[0]?.pos || '',
    derivations: (ext?.derivations || []).map((d) => `${d.word}(${d.relation})`),
    examples: (ext?.examples || []).slice(0, 2).map((e) => ({ en: e.en, zh: e.zh }))
  };
});
const forbiddenPairs = [
  ['career', 'care'], ['career', 'careerism'], ['display', 'play'], ['floor', 'flo'],
  ['tense', 'intense'], ['record', 'cord'], ['present', 'represent']
];
function hasLink(src, dst, both = false) {
  const s = extDict.get(src.toLowerCase())?.ext;
  const hit = (s?.derivations || []).some((d) => String(d.word).toLowerCase() === dst.toLowerCase());
  if (hit) return true;
  if (both) {
    const t = extDict.get(dst.toLowerCase())?.ext;
    return (t?.derivations || []).some((d) => String(d.word).toLowerCase() === src.toLowerCase());
  }
  return false;
}
const forbiddenResults = forbiddenPairs.flatMap(([a, b]) => [
  { pair: `${a}->${b}`, present: hasLink(a, b) },
  { pair: `${b}->${a}`, present: hasLink(b, a) }
]);
const positivePairs = [['care', 'careful'], ['care', 'careless'], ['produce', 'product'], ['decide', 'decision'], ['judge', 'judgment'], ['intense', 'intensity'], ['intense', 'intensify']];
const positiveResults = positivePairs.map(([a, b]) => ({ pair: `${a}->${b}`, present: hasLink(a, b) }));
let derivationCount = 0;
let algorithmicLike = 0;
const relationCounts = {};
for (const { ext } of extDict.values()) {
  for (const d of ext.derivations || []) {
    derivationCount += 1;
    const rel = String(d.relation || '');
    relationCounts[rel] = (relationCounts[rel] || 0) + 1;
    if (!rel.startsWith('同根派生')) algorithmicLike += 1;
  }
}

// Independently recompute extension coverage over the 889 domain.
const coverage = { total: domainWords.length, covered: 0, collocations: 0, examples: 0, secondarySenses: 0, confusables: 0, derivations: 0, pronunciations: 0, anomaly: 0 };
for (const word of domainWords) {
  const ext = extDict.get(word.toLowerCase())?.ext;
  if (!ext) continue;
  coverage.covered += 1;
  if ((ext.collocations || []).length) coverage.collocations += 1;
  if ((ext.examples || []).length) coverage.examples += 1;
  if ((ext.secondarySenses || []).length) coverage.secondarySenses += 1;
  if ((ext.confusables || []).length) coverage.confusables += 1;
  if ((ext.derivations || []).length) coverage.derivations += 1;
  if ((ext.pronunciations || []).length) coverage.pronunciations += 1;
  if (ext.anomaly) coverage.anomaly += 1;
}
const sampleSemanticStatuses = sampleAudit.reduce((acc, x) => ({ ...acc, [x.semanticStatus]: (acc[x.semanticStatus] || 0) + 1 }), {});

// Recompute each group hash ordering check against C's claim of deterministic selection.
const summary = {
  generatedAt: new Date().toISOString(),
  seed: SEED,
  domain: { cet4: (wb4.words || []).length, cet6: (wb6.words || []).length, unique: domainWords.length },
  sample: {
    total: sampleFile.sample.length,
    groups: sampleFile.sample.reduce((acc, s) => ({ ...acc, [s.group]: (acc[s.group] || 0) + 1 }), {}),
    allInDomain: sampleFile.sample.every((s) => domainSet.has(s.word) || domainLower.has(s.word.toLowerCase())),
    noExcluded: sampleFile.sample.every((s) => !CONTROLS.includes(s.word) && !controlsLower.has(s.word.toLowerCase())),
    unique: new Set(sampleFile.sample.map((s) => s.word)).size,
    hashMatches,
    groupSorted,
    recomputedMatches,
    recomputedWords: recomputed,
    cWords: sampleFile.sample.map((s) => ({ word: s.word, group: s.group }))
  },
  ledger: {
    totalWords: ledger.records.length,
    revisedPool: revisedPool.length,
    retainedPool: retainedPool.length,
    riskPool: riskPool.length,
    semanticSummary: ledger.summary?.semantics || null
  },
  ext: {
    version: extMeta.version,
    entryCount: extMeta.entryCount,
    shards: 26,
    finalExtEntries: extRawCount,
    finalExtUniqueLower: extDict.size,
    derivations: derivationCount,
    algorithmicLike,
    relationCounts
  },
  sampleAudit,
  sampleSemanticStatuses,
  sampleIssueCount: sampleAudit.filter((x) => x.issues.length > 0).length,
  coverageRecomputed: coverage,
  coverageMeta: extMeta.coverage,
  controlAudit,
  forbiddenResults,
  positiveResults,
  allForbiddenAbsent: forbiddenResults.every((x) => !x.present),
  allPositivePresent: positiveResults.every((x) => x.present)
};

writeFileSync(join(OUT_DIR, 'independent-dict-audit.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({
  domain: summary.domain,
  sample: {
    total: summary.sample.total,
    groups: summary.sample.groups,
    allInDomain: summary.sample.allInDomain,
    noExcluded: summary.sample.noExcluded,
    unique: summary.sample.unique,
    hashMatches: summary.sample.hashMatches,
    groupSorted: summary.sample.groupSorted,
    recomputedMatches: summary.sample.recomputedMatches
  },
  ledger: summary.ledger,
  ext: summary.ext,
  sampleIssueCount: summary.sampleIssueCount,
  sampleIssues: sampleAudit.filter((x) => x.issues.length > 0).map((x) => ({ word: x.word, issues: x.issues })),
  forbiddenPresent: forbiddenResults.filter((x) => x.present),
  positiveMissing: positiveResults.filter((x) => !x.present),
  controlAudit
}, null, 2));

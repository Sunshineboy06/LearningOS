import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildShards, readEntries } from '../build-dict.mjs';
import { ANOMALIES_META } from './extensions-data/anomalies-meta.mjs';
import { reviewedWords, rework2Words, rework3Words, rework4Words } from './content-review.mjs';

const manualReviewWords = new Set([...rework2Words, ...rework3Words, ...rework4Words]);

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const REPO_ROOT = resolve(__dirname, '../..');
const BASE_DICT_DIR = resolve(REPO_ROOT, 'public/dict');
const EXT_DICT_DIR = resolve(BASE_DICT_DIR, 'ext');
const WORDBOOKS_DIR = resolve(REPO_ROOT, 'src/lib/wordbooks/data');
const ECDICT_CSV = resolve(REPO_ROOT, 'scripts/.cache/ecdict.csv');
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const SAMPLE_SEED = 'learningos-r2-2026-12-21';
const J05_SAMPLE_SEED = 'learningos-j05-r2-2026-12-21';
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
const CONTROLS = new Set([
  'judgment', 'enrich', 'turnover', 'career', 'display', 'floor', 'tense', 'address',
  'approach', 'record', 'present', 'can', 'will', 'mean', 'issue', 'download',
  'laptop', 'funding', 'affordable', 'APP', 'China', 'polish', 'Polish', 'wil',
  'mis', 'com', 'cal', 'pre', 'reservior'
]);

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const OUT_DIR = resolve(argValue('--out') ?? 'docs/reports/personal-agent-234-DeepSeek-C');
const BEFORE_DIR = argValue('--before') ? resolve(argValue('--before')) : null;

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function loadDictShards(dir, isExt = false) {
  const map = new Map();
  const folded = new Map();
  for (const ch of LETTERS) {
    const file = resolve(dir, `${ch}.json`);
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

function resolveIn(dict, word) {
  if (dict.map.has(word)) return word;
  return dict.folded.get(word.toLowerCase()) ?? null;
}

function unpackSenses(rawSenses) {
  return (Array.isArray(rawSenses) ? rawSenses : []).map((sense) =>
    Array.isArray(sense)
      ? { pos: String(sense[0] ?? ''), meaning: String(sense[1] ?? '') }
      : { pos: '', meaning: String(sense ?? '') }
  );
}

function summarizePacked(packed) {
  if (!Array.isArray(packed)) return null;
  return {
    ipa: packed[0] ?? '',
    senses: unpackSenses(packed[1]),
    enSenses: unpackSenses(packed[5] ?? [])
  };
}

function compareBaseFields(a, b) {
  if (!a || !b) return ['entry'];
  const fields = [];
  if ((a[0] ?? '') !== (b[0] ?? '')) fields.push('ipa');
  if (JSON.stringify(a[1] ?? []) !== JSON.stringify(b[1] ?? [])) fields.push('senses');
  if (JSON.stringify(a[2] ?? []) !== JSON.stringify(b[2] ?? [])) fields.push('tags');
  if ((a[3] ?? 0) !== (b[3] ?? 0)) fields.push('flags');
  if (JSON.stringify(a[4] ?? []) !== JSON.stringify(b[4] ?? [])) fields.push('forms');
  if (JSON.stringify(a[5] ?? []) !== JSON.stringify(b[5] ?? [])) fields.push('enSenses');
  return fields;
}

function listedExtensionFields(ext) {
  if (!ext) return [];
  const fields = [];
  if (ext.pronunciations?.length) fields.push('pronunciations');
  if (ext.collocations?.length) fields.push('collocations');
  if (ext.examples?.length) fields.push('examples');
  if (ext.secondarySenses?.length) fields.push('secondarySenses');
  if (ext.confusables?.length) fields.push('confusables');
  if (ext.derivations?.length) fields.push('derivations');
  if (ext.anomaly) fields.push('anomaly');
  return fields;
}

function structureCheck(word, key, packed, anomaly) {
  const issues = [];
  if (!packed) {
    issues.push('missing_entry');
    return { pass: false, issues, counts: {} };
  }
  const ipa = String(packed[0] ?? '');
  const senses = unpackSenses(packed[1]);
  const ordinary = senses.filter((s) => !/^\[[^\]]+\]/.test(s.meaning.trim()));
  const domainOnly = ordinary.length === 0 && senses.length > 0;
  const noPos = senses.length > 0 && senses.every((s) => !s.pos.trim());
  const missingIpa = !ipa;
  const missingIpaAllowed = Boolean(anomaly) || ['wil', 'reservior'].includes((key ?? word).toLowerCase());
  const abnormalIpa = Boolean(ipa) && (/[?@=\\/\r\n]/.test(ipa) || /^\s|\s$/.test(ipa));
  const markupOrEscape = senses.some((s) => /<[^>]+>|\\r|\\n|<<|>>/.test(s.meaning));
  const seen = new Set();
  let duplicateMeaning = false;
  for (const s of senses) {
    const normalized = s.meaning.replace(/^\[[^\]]+\]\s*/u, '').replace(/[\s\p{P}]+/gu, '').toLowerCase();
    if (!normalized) continue;
    if (seen.has(normalized)) duplicateMeaning = true;
    seen.add(normalized);
  }
  if (missingIpa && !missingIpaAllowed) issues.push('missing_ipa');
  if (abnormalIpa) issues.push('abnormal_ipa');
  if (domainOnly) issues.push('domain_only');
  if (noPos) issues.push('no_pos');
  if (markupOrEscape) issues.push('markup_or_escape');
  if (senses.length === 0) issues.push('no_senses');
  if (duplicateMeaning) issues.push('duplicate_meaning');
  return {
    pass: !issues.some((issue) => !['missing_ipa', 'duplicate_meaning'].includes(issue)) && (!missingIpa || missingIpaAllowed),
    issues,
    counts: { senses: senses.length, ordinarySenses: ordinary.length, missingIpa, abnormalIpa, domainOnly, noPos, duplicateMeaning }
  };
}

function seedHash(word) {
  return sha256Hex(`${SAMPLE_SEED}|${word}`);
}

function deterministicTake(pool, count, used) {
  return pool
    .filter((r) => !used.has(r.word))
    .map((r) => ({ r, h: seedHash(r.word) }))
    .sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0))
    .slice(0, count)
    .map(({ r }) => r);
}

async function main() {
  const baseMeta = JSON.parse(fs.readFileSync(resolve(BASE_DICT_DIR, 'meta.json'), 'utf8'));
  const extMeta = JSON.parse(fs.readFileSync(resolve(EXT_DICT_DIR, 'meta.json'), 'utf8'));
  const currentBase = loadDictShards(BASE_DICT_DIR, false);
  const currentExt = loadDictShards(EXT_DICT_DIR, true);
  const beforeBase = BEFORE_DIR ? loadDictShards(BEFORE_DIR, false) : null;
  const beforeExt = BEFORE_DIR ? loadDictShards(resolve(BEFORE_DIR, 'ext'), true) : null;

  let rawBase = null;
  if (fs.existsSync(ECDICT_CSV)) {
    const csv = fs.readFileSync(ECDICT_CSV, 'utf8');
    const rawEntries = readEntries(csv);
    const { shards } = buildShards(rawEntries, baseMeta.rankLimit);
    rawBase = { map: new Map(), folded: new Map() };
    for (const ch of LETTERS) {
      for (const [k, v] of Object.entries(shards[ch].e)) {
        rawBase.map.set(k, v);
        const lower = k.toLowerCase();
        if (!rawBase.folded.has(lower) || k === lower) rawBase.folded.set(lower, k);
      }
    }
  }

  const wordbookFiles = fs.readdirSync(WORDBOOKS_DIR).filter((f) => f.endsWith('.json')).sort();
  const wordMembership = new Map();
  const perBookLists = {};
  for (const file of wordbookFiles) {
    const bookId = file.replace(/\.json$/, '');
    const data = JSON.parse(fs.readFileSync(resolve(WORDBOOKS_DIR, file), 'utf8'));
    const list = (Array.isArray(data.words) ? data.words : [])
      .map((item) => (typeof item === 'string' ? item : item?.word))
      .filter(Boolean);
    perBookLists[bookId] = list;
    for (const w of list) {
      if (!wordMembership.has(w)) wordMembership.set(w, new Set());
      wordMembership.get(w).add(bookId);
    }
  }
  const highFreqWords = [...new Set([
    ...(perBookLists['cet4-frequency'] ?? []),
    ...(perBookLists['cet6-frequency'] ?? [])
  ])].sort();
  const allBookWords = [...wordMembership.keys()].sort();
  const allCurrentKeys = [...currentBase.map.keys()].sort();

  const reviewedLower = new Map(Object.entries(reviewedWords).map(([k, v]) => [k.toLowerCase(), v]));
  function reviewFor(word, key) {
    return reviewedWords[word] ?? reviewedWords[key] ?? reviewedLower.get(String(word).toLowerCase()) ?? null;
  }

  function inspectWord(word) {
    const key = resolveIn(currentBase, word) ?? word;
    const beforeKey = beforeBase ? (resolveIn(beforeBase, word) ?? key) : key;
    const rawKey = rawBase ? (resolveIn(rawBase, word) ?? key) : null;
    const afterPacked = currentBase.map.get(key);
    const beforePacked = beforeBase ? beforeBase.map.get(beforeKey) : afterPacked;
    const rawPacked = rawBase && rawKey ? rawBase.map.get(rawKey) : null;
    const ext = currentExt.map.get(key) ?? currentExt.map.get(word) ?? null;
    const beforeExtEntry = beforeExt ? (beforeExt.map.get(beforeKey) ?? beforeExt.map.get(word) ?? null) : ext;
    const anomaly = ANOMALIES_META[word] ?? ANOMALIES_META[key] ?? ext?.anomaly ?? null;
    const changeFields = compareBaseFields(beforePacked, afterPacked);
    const manualThisRound = manualReviewWords.has(word) || manualReviewWords.has(key);
    const editorialChange = changeFields.some((f) => ['senses', 'tags', 'flags', 'forms'].includes(f));
    // Deterministic IPA-notation unification and enSenses format cleanup touch many
    // entries; only hand-revised words count as editorial changes in this round.
    const changedThisRound = Boolean(BEFORE_DIR) && (manualThisRound || editorialChange);
    const ruleNormalizedFields = manualThisRound ? [] : changeFields.filter((f) => f === 'ipa' || f === 'enSenses');
    const inheritedChanged = Boolean(rawPacked && beforePacked) && JSON.stringify([rawPacked[0], rawPacked[1]]) !== JSON.stringify([beforePacked[0], beforePacked[1]]);
    const extChangedThisRound = Boolean(BEFORE_DIR) && JSON.stringify(beforeExtEntry ?? null) !== JSON.stringify(ext ?? null);
    const review = reviewFor(word, key);
    const structure = structureCheck(word, key, afterPacked, anomaly);
    const extensionFields = listedExtensionFields(ext);
    const semanticStatus = review ? 'reviewed' : 'pending';
    let conclusion;
    if (anomaly) conclusion = '异常标记（保留词书主键并说明）';
    else if (changedThisRound) conclusion = review ? '本轮修订并审校' : '本轮修订（尚待语义复核）';
    else if (inheritedChanged) conclusion = '既有修订（接手工作树继承，不计本轮新增；语义复核状态单列）';
    else if (review) conclusion = '本轮复核保留';
    else conclusion = '待逐词语义核实（结构通过，保留原词典）';
    return {
      word,
      key,
      books: [...(wordMembership.get(word) ?? [])].sort(),
      before: BEFORE_DIR ? summarizePacked(beforePacked) : null,
      after: summarizePacked(afterPacked),
      changedThisRound,
      changedFields: changeFields,
      ruleNormalizedFields,
      manualRevision: manualThisRound,
      inheritedChangedFromEcdict: inheritedChanged,
      extChangedThisRound,
      extensionFields,
      extension: ext ?? null,
      anomaly: anomaly ?? null,
      structure,
      semanticReview: {
        status: semanticStatus,
        conclusion,
        reviewConclusion: review?.conclusion ?? '',
        basis: review?.basis ?? ''
      }
    };
  }

  const highFreqRecords = highFreqWords.map(inspectWord);
  const bookRecords = allBookWords.map(inspectWord);
  let ipaNormalizedEntries = 0;
  let enSensesNormalizedEntries = 0;
  const fullRecordsForChanges = [];
  for (const word of allCurrentKeys) {
    const key = resolveIn(currentBase, word) ?? word;
    const afterPacked = currentBase.map.get(key);
    const beforeKey = beforeBase ? (resolveIn(beforeBase, word) ?? key) : key;
    const beforePacked = beforeBase ? beforeBase.map.get(beforeKey) : afterPacked;
    const changeFields = compareBaseFields(beforePacked, afterPacked);
    if (changeFields.includes('ipa')) ipaNormalizedEntries++;
    if (changeFields.includes('enSenses')) enSensesNormalizedEntries++;
    if (wordMembership.has(word)) continue;
    const manualThisRound = manualReviewWords.has(word) || manualReviewWords.has(key);
    const editorialChange = changeFields.some((f) => ['senses', 'tags', 'flags', 'forms'].includes(f));
    if (manualThisRound || editorialChange) {
      fullRecordsForChanges.push({ word, key, changedThisRound: Boolean(BEFORE_DIR) && (manualThisRound || editorialChange), fields: changeFields, before: summarizePacked(beforePacked), after: summarizePacked(afterPacked) });
    }
  }

  function summarizeScope(records, scopeName, includeFullStructure = false) {
    const summary = {
      scope: scopeName,
      total: records.length,
      structure: {
        passed: 0,
        failed: 0,
        missingIpa: 0,
        abnormalIpa: 0,
        domainOnly: 0,
        noPos: 0,
        duplicateMeaning: 0,
        issues: {}
      },
      semantics: {
        reviewed: 0,
        pending: 0,
        conclusions: {}
      },
      coverage: {
        anyExtension: 0,
        collocations: 0,
        examples: 0,
        secondarySenses: 0,
        confusables: 0,
        derivations: 0,
        pronunciations: 0,
        anomaly: 0
      },
      changes: {
        thisRound: 0,
        inheritedFromEcdict: 0
      }
    };
    for (const r of records) {
      if (r.structure.pass) summary.structure.passed++; else summary.structure.failed++;
      if (r.structure.counts?.missingIpa) summary.structure.missingIpa++;
      if (r.structure.issues.includes('abnormal_ipa')) summary.structure.abnormalIpa++;
      if (r.structure.issues.includes('domain_only')) summary.structure.domainOnly++;
      if (r.structure.issues.includes('no_pos')) summary.structure.noPos++;
      if (r.structure.issues.includes('duplicate_meaning')) summary.structure.duplicateMeaning++;
      for (const issue of r.structure.issues) summary.structure.issues[issue] = (summary.structure.issues[issue] ?? 0) + 1;
      summary.semantics[r.semanticReview.status]++;
      summary.semantics.conclusions[r.semanticReview.conclusion] = (summary.semantics.conclusions[r.semanticReview.conclusion] ?? 0) + 1;
      const fields = r.extensionFields;
      if (fields.length) summary.coverage.anyExtension++;
      for (const field of ['collocations', 'examples', 'secondarySenses', 'confusables', 'derivations', 'pronunciations', 'anomaly']) {
        if (fields.includes(field)) summary.coverage[field]++;
      }
      if (r.changedThisRound) summary.changes.thisRound++;
      if (r.inheritedChangedFromEcdict) summary.changes.inheritedFromEcdict++;
    }
    return summary;
  }

  const highFreqSummary = summarizeScope(highFreqRecords, '高频 889（cet4-frequency ∪ cet6-frequency 去重）');
  const booksSummary = summarizeScope(bookRecords, '11 本词书去重 10,180');
  // Full dictionary summary is computed compactly without keeping all 58k records.
  const fullSummary = summarizeScope(
    allCurrentKeys.map((word) => {
      const key = resolveIn(currentBase, word) ?? word;
      const packed = currentBase.map.get(key);
      const ext = currentExt.map.get(key) ?? null;
      const anomaly = ANOMALIES_META[word] ?? ANOMALIES_META[key] ?? ext?.anomaly ?? null;
      const beforeKey = beforeBase ? (resolveIn(beforeBase, word) ?? key) : key;
      const beforePacked = beforeBase ? beforeBase.map.get(beforeKey) : packed;
      const rawKey = rawBase ? (resolveIn(rawBase, word) ?? key) : null;
      const rawPacked = rawBase && rawKey ? rawBase.map.get(rawKey) : null;
      const changeFields = beforeBase ? compareBaseFields(beforePacked, packed) : [];
      const manualThisRound = manualReviewWords.has(word) || manualReviewWords.has(key);
      const editorialChange = changeFields.some((f) => ['senses', 'tags', 'flags', 'forms'].includes(f));
      return {
        word,
        key,
        extensionFields: listedExtensionFields(ext),
        structure: structureCheck(word, key, packed, anomaly),
        semanticReview: { status: 'pending', conclusion: '全库仅做结构与回归统计，不申报逐词语义审校' },
        changedThisRound: Boolean(BEFORE_DIR) && (manualThisRound || editorialChange),
        inheritedChangedFromEcdict: Boolean(rawPacked && beforePacked) && JSON.stringify([rawPacked[0], rawPacked[1]]) !== JSON.stringify([beforePacked[0], beforePacked[1]])
      };
    }),
    '全库 58,226'
  );
  // Full scope semantics are not claimed; override counts with an explicit "not reviewed" bucket.
  fullSummary.semantics = { reviewed: 0, pending: allCurrentKeys.length, conclusions: { '全库仅做结构与回归统计，不申报逐词语义审校': allCurrentKeys.length } };

  const baseChanges = [...fullRecordsForChanges, ...bookRecords.filter((r) => r.changedThisRound), ...highFreqRecords.filter((r) => r.changedThisRound)]
    .filter((r, i, arr) => arr.findIndex((x) => x.word === r.word) === i);
  const allCurrentWordSet = new Set(allCurrentKeys);
  const allBookWordSet = new Set(allBookWords);
  const otherChangedWords = [...fullRecordsForChanges];
  const baseChangedList = [
    ...bookRecords.filter((r) => r.changedThisRound || r.extChangedThisRound).map((rec) => ({
      word: rec.word,
      key: rec.key,
      changedThisRound: rec.changedThisRound,
      extChangedThisRound: rec.extChangedThisRound,
      fields: rec.changedFields,
      before: rec.before,
      after: rec.after
    })),
    ...otherChangedWords
  ].sort((a, b) => a.word.localeCompare(b.word));

  // Extension changes and derivation diff (before vs after).
  const extChanged = [];
  const extAdded = [];
  const extRemoved = [];
  if (BEFORE_DIR) {
    for (const [word, value] of currentExt.map) {
      const old = beforeExt.map.get(word);
      if (!old) extAdded.push({ word, fields: listedExtensionFields(value) });
      else if (JSON.stringify(old) !== JSON.stringify(value)) extChanged.push({ word, fields: listedExtensionFields(value) });
    }
    for (const word of beforeExt.map.keys()) {
      if (!currentExt.map.has(word)) extRemoved.push(word);
    }
  }
  const deriveLinks = (map) => {
    const links = [];
    for (const [src, ext] of map) {
      for (const d of ext.derivations ?? []) links.push({ src, dst: d.word, relation: d.relation });
    }
    return links;
  };
  const oldLinks = beforeExt ? deriveLinks(beforeExt.map) : [];
  const newLinks = deriveLinks(currentExt.map);
  const linkKey = (l) => `${l.src}->${l.dst}::${l.relation}`;
  const oldLinkSet = new Set(oldLinks.map(linkKey));
  const newLinkSet = new Set(newLinks.map(linkKey));
  const removedLinks = oldLinks.filter((l) => !newLinkSet.has(linkKey(l)));
  const addedLinks = newLinks.filter((l) => !oldLinkSet.has(linkKey(l)));
  const byRelation = {};
  for (const l of newLinks) byRelation[l.relation] = (byRelation[l.relation] ?? 0) + 1;
  const controlCheck = {};
  for (const [a, b] of [
    ['career', 'care'], ['display', 'play'], ['floor', 'flo'], ['tense', 'intense'],
    ['career', 'careerism'], ['record', 'cord'], ['present', 'represent']
  ]) {
    const has = (src, dst) => (currentExt.map.get(src)?.derivations ?? []).some((d) => d.word.toLowerCase() === dst.toLowerCase());
    controlCheck[`${a}->${b}`] = has(a, b);
    controlCheck[`${b}->${a}`] = has(b, a);
  }

  // Deterministic blind sample from 889 only.
  const controlsLower = new Set([...CONTROLS].map((w) => w.toLowerCase()));
  const eligible = highFreqRecords.filter((r) => !CONTROLS.has(r.word) && !controlsLower.has(r.word.toLowerCase()));
  const revisedPool = eligible.filter((r) => r.changedThisRound || r.inheritedChangedFromEcdict || r.semanticReview.reviewConclusion.startsWith('修订'));
  const riskPool = eligible.filter((r) => r.anomaly || r.structure.issues.includes('domain_only') || (r.after?.senses ?? []).some((s) => /^\[[^\]]+\]/.test(s.meaning)));
  const retainedPool = eligible.filter((r) => !r.changedThisRound && !r.inheritedChangedFromEcdict && !r.anomaly);
  const used = new Set();
  const sample = [];
  function addFromPool(pool, count, group) {
    const picked = deterministicTake(pool, count, used);
    for (const r of picked) {
      used.add(r.word);
      sample.push({
        word: r.word,
        group,
        sampleHash: seedHash(r.word),
        books: r.books,
        after: r.after,
        extensionFields: r.extensionFields,
        anomaly: r.anomaly,
        semanticReview: r.semanticReview
      });
    }
    return picked.length;
  }
  const pickedRevised = addFromPool(revisedPool, 30, 'revised');
  const pickedRetained = addFromPool(retainedPool, 20, 'retained');
  const pickedRisk = addFromPool(riskPool, 10, 'risk');
  // Top up any shortfall deterministically from the remaining eligible 889 words.
  let remainingNeed = 60 - sample.length;
  if (remainingNeed > 0) {
    const fallback = deterministicTake(eligible, remainingNeed, used);
    for (const r of fallback) {
      used.add(r.word);
      sample.push({ word: r.word, group: 'top-up', sampleHash: seedHash(r.word), books: r.books, after: r.after, extensionFields: r.extensionFields, anomaly: r.anomaly, semanticReview: r.semanticReview });
    }
  }

  await mkdir(OUT_DIR, { recursive: true });
  const writeJson = (file, data) => writeFile(resolve(OUT_DIR, file), `${JSON.stringify(data, null, 2)}\n`);

  const generatedAt = new Date().toISOString().slice(0, 10);
  await writeJson('audit-summary.json', {
    generatedAt,
    dictionary: {
      base: { ...baseMeta, shardCount: Object.keys(baseMeta.shardHashes ?? {}).length },
      ext: extMeta
    },
    beforeBaseline: BEFORE_DIR ? true : false,
    scopes: {
      highFreq889: highFreqSummary,
      wordbooks10180: booksSummary,
      fullDict58226: fullSummary
    },
    changesThisRound: {
      baseChangedWords: baseChangedList.length,
      baseChangedList,
      ruleNormalized: {
        ipaEntries: ipaNormalizedEntries,
        enSensesEntries: enSensesNormalizedEntries,
        note: 'Deterministic IPA notation unification and enSenses format cleanup across the corpus are counted here, not as editorial revisions.'
      },
      extAddedCount: extAdded.length,
      extChangedCount: extChanged.length,
      extRemovedCount: extRemoved.length
    },
    notes: [
      '结构通过（structure.passed）只表示词头、音标格式、词性/普通义与转义等检查通过，不代表逐词语义审校完成。',
      'semanticReview.pending 表示尚未逐词人工审校，不得计为已审；本轮只把 content-review.mjs 中明确复核过的词标为 reviewed。',
      'extension coverage 与 structure/semantics 分列；移除未经核验的拼写派生后扩展覆盖下降是预期结果。',
      'inheritedChangedFromEcdict 为接手工作树已有修订，不计入本轮新增。',
      '规则化的音标体系统一与 enSenses 格式清理计入 changesThisRound.ruleNormalized，不计入 changedThisRound / manualRevision。'
    ]
  });
  await writeJson('high-freq-889-ledger.json', {
    generatedAt,
    seed: SAMPLE_SEED,
    totalWords: highFreqRecords.length,
    summary: highFreqSummary,
    records: highFreqRecords
  });
  await writeJson('wordbooks-10180-ledger.json', {
    generatedAt,
    totalUniqueWords: bookRecords.length,
    summary: booksSummary,
    perBookCounts: Object.fromEntries(Object.entries(perBookLists).map(([id, list]) => [id, list.length])),
    records: bookRecords
  });
  await writeJson('changes-this-round.json', {
    generatedAt,
    baseChangedCount: baseChangedList.length,
    baseChanged: baseChangedList,
    extAdded,
    extChanged,
    extRemoved
  });
  await writeJson('derivations-diff.json', {
    generatedAt,
    oldLinks: oldLinks.length,
    newLinks: newLinks.length,
    removedLinks: removedLinks.length,
    addedLinks: addedLinks.length,
    oldAlgorithmicLikeLinks: oldLinks.filter((l) => !l.relation.startsWith('同根派生')).length,
    newAlgorithmicLikeLinks: newLinks.filter((l) => !l.relation.startsWith('同根派生')).length,
    byRelation,
    controlCheck,
    removedExamples: removedLinks.slice(0, 50),
    addedExamples: addedLinks.slice(0, 50),
    removed: removedLinks
  });
  await writeJson('blind-sample.json', {
    generatedAt,
    seed: SAMPLE_SEED,
    scope: 'cet4-frequency ∪ cet6-frequency deduplicated (889)',
    samplingMethod: 'sha256(seed + "|" + word) ascending; groups revised/retained/risk; no duplicates; shortfall topped up deterministically',
    requested: { revised: 30, retained: 20, risk: 10 },
    picked: { revised: pickedRevised, retained: pickedRetained, risk: pickedRisk },
    total: sample.length,
    sample
  });

  // J05 additional stratified sample: 8 words from each of the other 9 logical books,
  // excluding the 889 high-frequency set, deterministic and globally deduplicated.
  const hfSetAll = new Set(highFreqWords);
  const bookRecordMap = new Map(bookRecords.map((r) => [r.word, r]));
  const usedBooks = new Set();
  const j05Sample = [];
  for (const [logicalBook, files] of Object.entries(LOGICAL_BOOKS)) {
    if (logicalBook === 'cet4-frequency' || logicalBook === 'cet6-frequency') continue;
    const unique = [...new Set(files.flatMap((file) => perBookLists[file] ?? []))]
      .filter((w) => !hfSetAll.has(w))
      .map((w) => ({ w, h: sha256Hex(`${J05_SAMPLE_SEED}|${logicalBook}|${w}`) }))
      .sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : 0));
    const picked = [];
    for (const item of unique) {
      if (picked.length >= 8) break;
      if (usedBooks.has(item.w)) continue;
      usedBooks.add(item.w);
      picked.push(item.w);
      const rec = bookRecordMap.get(item.w) ?? inspectWord(item.w);
      j05Sample.push({
        book: logicalBook,
        word: item.w,
        sampleHash: item.h,
        books: rec.books,
        after: rec.after,
        structure: rec.structure,
        semanticReview: rec.semanticReview,
        extensionFields: rec.extensionFields,
        extension: rec.extension
      });
    }
  }
  await writeJson('j05-book-sample.json', {
    generatedAt,
    seed: J05_SAMPLE_SEED,
    scope: 'remaining 9 logical wordbooks excluding cet4-frequency/cet6-frequency union, 8 per book, globally unique',
    samplingMethod: 'sha256(seed + "|" + logicalBook + "|" + word) ascending; exclude high-frequency 889; 8 per logical book; globally deduplicated',
    total: j05Sample.length,
    sample: j05Sample
  });
  console.log(JSON.stringify({
    outDir: OUT_DIR,
    highFreq: highFreqSummary,
    wordbooks: booksSummary,
    fullDict: fullSummary,
    changedBase: baseChangedList.length,
    extAdded: extAdded.length,
    extChanged: extChanged.length,
    extRemoved: extRemoved.length,
    derivations: { old: oldLinks.length, now: newLinks.length, removed: removedLinks.length, added: addedLinks.length, controls: controlCheck },
    sample: { revised: pickedRevised, retained: pickedRetained, risk: pickedRisk, total: sample.length }
  }, null, 2));
}

await main();

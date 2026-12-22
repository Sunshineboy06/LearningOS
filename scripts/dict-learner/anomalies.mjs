// Trace anomaly entries (wil, mis, com, cal, pre, reservior, plus all CET-6 example
// suspects and case-collision entries) back to upstream CSVs & ECDICT without modifying
// wordbook primary keys or user learning progress.
//
// Usage:
//   node scripts/dict-learner/anomalies.mjs [--out docs/reports/english-joint-Antigravity/anomalies-trace.json]
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../build-dict.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CACHE_WORDBOOKS = resolve(ROOT, 'scripts/.cache/wordbooks');
const ECDICT_CSV = resolve(ROOT, 'scripts/.cache/ecdict.csv');
const DICT_DIR = resolve(ROOT, 'public/dict');
const BOOKS_DIR = resolve(ROOT, 'src/lib/wordbooks/data');

const TARGET_ANOMALIES = ['wil', 'mis', 'com', 'cal', 'pre', 'reservior'];

export async function traceAnomalies() {
  // Load published dict
  const meta = JSON.parse(await readFile(resolve(DICT_DIR, 'meta.json'), 'utf8'));
  const dict = new Map();
  const folded = new Map();
  for (const file of Object.keys(meta.shardHashes)) {
    const shard = JSON.parse(await readFile(resolve(DICT_DIR, file), 'utf8'));
    for (const [k, v] of Object.entries(shard.e)) {
      dict.set(k, v);
      const l = k.toLowerCase();
      if (!folded.has(l)) folded.set(l, k);
    }
  }

  // Load wordbook occurrences
  const occurrences = new Map();
  const cet6BookRows = new Map();
  for (const f of (await readdir(BOOKS_DIR)).filter((x) => x.endsWith('.json')).sort()) {
    const data = JSON.parse(await readFile(resolve(BOOKS_DIR, f), 'utf8'));
    for (const w of data.words) {
      if (!occurrences.has(w.word)) occurrences.set(w.word, []);
      occurrences.get(w.word).push({
        bookId: data.id,
        order: w.order,
        examFrequency: w.examFrequency ?? null,
        example: w.example ?? null
      });
      if (data.id === 'cet6-frequency') cet6BookRows.set(w.word, w);
    }
  }

  // Inspect CET-6 source CSV
  const cet6Raw = [...parseCsv(await readFile(resolve(CACHE_WORDBOOKS, 'cet6-high.csv'), 'utf8'))];
  const c6Cols = Object.fromEntries(cet6Raw[0].map((c, i) => [c, i]));
  const cet6CsvByLemma = new Map();
  for (const row of cet6Raw.slice(1)) {
    const lemma = (row[c6Cols.lemma] ?? '').trim();
    if (!lemma) continue;
    const lower = lemma.toLowerCase();
    if (!cet6CsvByLemma.has(lower)) cet6CsvByLemma.set(lower, []);
    cet6CsvByLemma.get(lower).push({
      lemma,
      total_frequency: row[c6Cols.total_frequency],
      importance_score: row[c6Cols.importance_score],
      example_sentence_from_exam: row[c6Cols.example_sentence_from_exam] ?? ''
    });
  }

  // Inspect CET-4 official syllabus & CET-4 frequency CSV
  const official = JSON.parse(await readFile(resolve(CACHE_WORDBOOKS, 'cet-official.json'), 'utf8'));
  const cet4Csv = [...parseCsv(await readFile(resolve(CACHE_WORDBOOKS, 'cet4-sense.csv'), 'utf8'))];
  const c4Cols = Object.fromEntries(cet4Csv[0].map((c, i) => [c, i]));
  const cet4CsvByLemma = new Map();
  for (const row of cet4Csv.slice(1)) {
    const lemma = (row[c4Cols.lemma] ?? '').trim().toLowerCase();
    if (!lemma) continue;
    if (!cet4CsvByLemma.has(lemma)) cet4CsvByLemma.set(lemma, 0);
    cet4CsvByLemma.set(lemma, cet4CsvByLemma.get(lemma) + (Number(row[c4Cols.freq]) || 0));
  }

  // Inspect ECDICT raw entries for targets + case-variants
  const probeKeys = new Set([
    ...TARGET_ANOMALIES,
    'willing', 'miss', 'call', 'come', 'pre-', 'reservoir',
    'MIS', 'COM', 'CAL', 'PRE', 'WIL'
  ]);
  const ecdictRawHits = new Map();
  for (const row of parseCsv(await readFile(ECDICT_CSV, 'utf8'))) {
    const word = row[0];
    if (probeKeys.has(word) || probeKeys.has(word?.toLowerCase())) {
      ecdictRawHits.set(word, {
        word,
        phonetic: row[1],
        definition: row[2],
        translation: row[3],
        tag: row[7],
        bnc: row[8],
        frq: row[9],
        exchange: row[10]
      });
    }
  }

  const targetReports = [];
  const rootCauses = {
    wil: {
      kind: 'fragment',
      cause: '上游 cet6-high.csv 第 433 附近条目 lemma="wil"（总频次 5），真题例句实为 "...less willing to pay..."，系上游词形切分/lemmatization 将 willing 误截断为 wil；ECDICT 中 wil 恰为汽车安全缩写 Whiplash Injury Lessening（无音标）。',
      suggestedHeadword: 'willing',
      recommendation: '保留词书主键 wil 以防破坏用户学习进度与词书总数契约；在词典数据与扩展提示中明确标注「疑似上游词形切分片段（例句对应 willing）」，不编造音标，并引导用户查看 willing。'
    },
    mis: {
      kind: 'fragment',
      cause: '上游 cet6-high.csv lemma="mis"（总频次 7），真题例句实为 "I missed having unique..."，系上游将 missed 误切分为 mis；词书小写键 mis 按大小写回退命中 ECDICT 的全大写缩写 MIS（管理信息系统）。',
      suggestedHeadword: 'miss',
      recommendation: '保留词书键；保留 MIS 缩写词条本身，同时在扩展异常注释中向六级词书学习者提示该条目在六级高频例句中对应 miss/missed，避免误学为 MIS 缩写。'
    },
    com: {
      kind: 'fragment',
      cause: '上游 cet6-high.csv lemma="com"（总频次 7），真题例句实为 "Digital humans are coming to a screen..."，系上游将 coming 误切分为 com；词书小写键 com 回退命中 ECDICT 的 COM（域名后缀 .com）。',
      suggestedHeadword: 'come',
      recommendation: '保留词书键与 COM 词条，并在扩展注释中说明六级高频表中的 com 源自例句 coming（词根 come）。'
    },
    cal: {
      kind: 'fragment',
      cause: '上游 cet6-high.csv lemma="cal"（总频次 21，重要度 59.0），真题例句实为 "...calling for participating doctors..."，系上游将 calling 误切分为 cal；词书小写键 cal 回退命中 ECDICT 的 CAL（计算机辅助学习）。',
      suggestedHeadword: 'call',
      recommendation: '保留词书键与 CAL 词条，在扩展注释中明确标出六级高频源数据将 calling 误归并为 cal（应参考 call），严禁将错切词频强行合并。'
    },
    pre: {
      kind: 'prefix',
      cause: '上游 cet6-high.csv lemma="pre"（总频次 6，无例句），对应英文构词前缀 pre-（在……之前），而非独立常用实词。',
      suggestedHeadword: 'pre',
      recommendation: '保留并作为构词前缀词条清晰标注（prefix：在……之前，预先），提醒学习者结合常见派生词（preview / prepare / prevent）理解。'
    },
    reservior: {
      kind: 'misspelling',
      cause: 'ECDICT 原库收有拼写错误词条 reservior（缺音标，带 cet4 标签但不在 2016 四级官方大纲与 11 本内置词书中）；正确拼写为 reservoir（ˈrezəvwɑː）。',
      suggestedHeadword: 'reservoir',
      recommendation: '不给误拼词 reservior 编造音标，也不擅自删库破坏 ECDICT 58,226 词结构；在释义说明与扩展异常提示中明确指向正确拼写 reservoir。'
    }
  };

  for (const w of TARGET_ANOMALIES) {
    const exactKey = dict.has(w) ? w : folded.get(w.toLowerCase()) ?? null;
    const dictEntry = exactKey ? dict.get(exactKey) : null;
    targetReports.push({
      word: w,
      resolvedDictKey: exactKey,
      dictPhonetic: dictEntry?.[0] ?? null,
      dictSenses: dictEntry?.[1] ?? null,
      dictTags: dictEntry?.[2] ?? null,
      wordbookOccurrences: occurrences.get(w) ?? [],
      inOfficialCet4: Object.hasOwn(official.CET4 ?? {}, w),
      inOfficialCet6: Object.hasOwn(official.CET6 ?? {}, w),
      cet4CsvTotalFreq: cet4CsvByLemma.get(w) ?? 0,
      cet6CsvRows: cet6CsvByLemma.get(w) ?? [],
      ecdictRaw: ecdictRawHits.get(w) ?? ecdictRawHits.get(w.toUpperCase()) ?? null,
      analysis: rootCauses[w]
    });
  }

  // Also scan ALL 500 cet6-frequency entries for example anomalies / mismatches / garbled encoding
  const allCet6Suspects = [];
  for (const [word, row] of cet6BookRows) {
    if (!row.example) continue;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wholeWord = new RegExp(`\\b${escaped}(?:s|es|ed|ing|d|er|est|ly|n't)?\\b`, 'i');
    const garbled = /\uFFFD/.test(row.example);
    const matchesWhole = wholeWord.test(row.example);
    if (garbled || !matchesWhole) {
      allCet6Suspects.push({
        word,
        order: row.order,
        examFrequency: row.examFrequency,
        garbled,
        missingWholeWord: !matchesWhole,
        example: row.example
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    targets: targetReports,
    cet6ExampleSuspectsCount: allCet6Suspects.length,
    cet6ExampleSuspects: allCet6Suspects
  };
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 && args[outIdx + 1] ? resolve(ROOT, args[outIdx + 1]) : null;
  const report = await traceAnomalies();
  if (outPath) {
    await mkdir(resolve(outPath, '..'), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`Anomalies trace written to ${outPath}`);
  }
  console.log(JSON.stringify({
    targets: report.targets.map((t) => ({
      word: t.word,
      resolvedDictKey: t.resolvedDictKey,
      kind: t.analysis.kind,
      suggestedHeadword: t.analysis.suggestedHeadword,
      books: t.wordbookOccurrences.map((o) => o.bookId)
    })),
    cet6ExampleSuspectsCount: report.cet6ExampleSuspectsCount
  }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}

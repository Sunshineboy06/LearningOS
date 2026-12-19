// Build the vocabulary book catalogue and its ordered word lists.
// Run: node scripts/build-wordbooks.mjs
//
// Sources (see src/lib/wordbooks/SOURCES.md for full attribution and licences):
//   1. 2016 CET-4/CET-6 official syllabus word list (via imfiiish/wordlists, MIT)
//   2. CET-4 sense-level exam frequency over 76 past papers (cet4-sense-freq, data CC BY 4.0)
//   3. CET-6 high-frequency words over 35 past papers (cet6-vocabulary, MIT)
//   4. ECDICT (MIT) for exam tags, general frequency rank (min of bnc/frq) and local dictionary entries
//   5. AWL academic word list, expanded to 612 words (luoriwanqiu/dsh-awl-vocab, MIT)
//   6. CEFR-J reference levels (via fastknow-labs/wordlists, CC BY 4.0; CEFR-J Wordlist 1.5)
//
// Every generated row is filtered to words that the local dictionary (public/dict) can resolve:
// readEntries() from build-dict.mjs applies exactly the same filter as the published shards.
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, readEntries } from './build-dict.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE_DIR = resolve(ROOT, 'scripts/.cache/wordbooks');
const ECDICT_PATH = resolve(ROOT, 'scripts/.cache/ecdict.csv');
const OUTPUT_DIR = resolve(ROOT, 'src/lib/wordbooks');
const DATA_DIR = resolve(OUTPUT_DIR, 'data');
const TEMP_DIR = tmpdir();

const SOURCES = {
  official: {
    file: 'cet-official.json',
    legacy: 'cet-official.json',
    url: 'https://raw.githubusercontent.com/imfiiish/wordlists/main/data/en/archive/CET.json'
  },
  cet4: {
    file: 'cet4-sense.csv',
    legacy: 'cet4-sense.csv',
    url: 'https://raw.githubusercontent.com/cv588888888888888888888ju/cet4-sense-freq/main/data/%E7%9C%9F%E9%A2%98%E4%B9%89%E9%A1%B9%E8%AF%8D%E9%A2%91-%E9%A2%84%E8%A7%88.csv'
  },
  cet6: {
    file: 'cet6-high.csv',
    legacy: 'cet6-high.csv',
    url: 'https://raw.githubusercontent.com/wangjiuyi543-ui/cet6-vocabulary/main/cet6_high_frequency_words.csv'
  },
  awl: {
    file: 'awl-words.json',
    legacy: 'awl-words.json',
    url: 'https://raw.githubusercontent.com/luoriwanqiu/dsh-awl-vocab/main/words.json'
  },
  cefr: {
    file: 'cefr-manifest.tsv',
    legacy: 'cefr-manifest.tsv',
    url: 'https://raw.githubusercontent.com/fastknow-labs/wordlists/main/lexicon/manifest.tsv'
  }
};

const GOALS = ['cet4', 'cet6', 'kaoyan', 'ielts', 'toefl'];
// Keep each lazy JSON chunk well below Vite's 400 kB warning limit.
const SHARD_SIZE = 2500;
const DIFFICULTY_LABELS = { basic: '基础', core: '核心', advanced: '进阶', hard: '高阶' };
const DIFFICULTY_ORDER = ['basic', 'core', 'advanced', 'hard'];

async function loadSource(key, { optional = false } = {}) {
  const { file, legacy, url } = SOURCES[key];
  const cached = resolve(CACHE_DIR, file);
  if (existsSync(cached)) return readFile(cached);
  const legacyPath = resolve(TEMP_DIR, legacy);
  if (existsSync(legacyPath)) {
    const bytes = await readFile(legacyPath);
    await writeFileAtomic(cached, bytes);
    console.log(`Cached ${file} from temporary folder`);
    return bytes;
  }
  console.log(`Downloading ${file}…`);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    await writeFileAtomic(cached, bytes);
    return bytes;
  } catch (error) {
    if (optional) {
      console.warn(`Could not load optional source ${file}: ${error instanceof Error ? error.message : error}`);
      return null;
    }
    throw new Error(`Could not load source ${file}: ${error instanceof Error ? error.message : error}`);
  }
}

async function loadEcdict() {
  if (existsSync(ECDICT_PATH)) return readFile(ECDICT_PATH, 'utf8');
  const url = 'https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/ecdict.csv';
  console.log('Downloading ECDICT ecdict.csv…');
  const response = await fetch(url, { signal: AbortSignal.timeout(240_000) });
  if (!response.ok) throw new Error(`ECDICT download failed (HTTP ${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFileAtomic(ECDICT_PATH, bytes);
  return bytes.toString('utf8');
}

async function writeFileAtomic(path, bytes) {
  await mkdir(resolve(path, '..'), { recursive: true });
  const temporary = `${path}.${process.pid}.part`;
  await writeFile(temporary, bytes);
  await rename(temporary, path);
}

function rankOf(entry) {
  return Number.isFinite(entry.rank) && entry.rank > 0 ? entry.rank : undefined;
}

// Difficulty uses the easier of the CEFR reference band and the ECDICT general-frequency band:
//   basic    CEFR A1/A2 or rank <= 2,000
//   core     CEFR B1    or rank <= 5,000
//   advanced CEFR B2    or rank <= 10,000
//   hard     otherwise (CEFR C1/C2 with high rank, rank > 10,000, or long unranked words)
// When both signals exist the easier band wins, so a very frequent word is never "hard".
// Words with neither signal fall back to spelling length.
function difficultyFor(word, cefr, rank) {
  const cefrTier = cefr === 'A1' || cefr === 'A2' ? 0
    : cefr === 'B1' ? 1
    : cefr === 'B2' ? 2
    : cefr ? 3 : undefined;
  const rankTier = rank === undefined ? undefined
    : rank <= 2000 ? 0
    : rank <= 5000 ? 1
    : rank <= 10000 ? 2 : 3;
  let tier;
  if (cefrTier !== undefined || rankTier !== undefined) {
    tier = Math.min(cefrTier ?? 3, rankTier ?? 3);
  } else {
    tier = word.length >= 10 ? 3 : word.length >= 8 ? 2 : word.length >= 6 ? 1 : 0;
  }
  return DIFFICULTY_ORDER[tier];
}

function difficultyLabel(rows) {
  return DIFFICULTY_ORDER.filter((tier) => rows.some((row) => row.difficulty === tier))
    .map((tier) => DIFFICULTY_LABELS[tier]).join(' / ');
}

function byRank(a, b) {
  const ra = a.rank ?? Infinity;
  const rb = b.rank ?? Infinity;
  return ra - rb || a.word.localeCompare(b.word);
}

function cleanExamExample(raw) {
  if (!raw) return undefined;
  let text = String(raw)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*·\s*/g, ' ')
    .trim();
  if (!text) return undefined;
  const MAX = 240;
  if (text.length > MAX) {
    const cut = text.slice(0, MAX);
    const boundary = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    text = (boundary >= 80 ? cut.slice(0, boundary + 1) : cut.trimEnd()) + '…';
  }
  return text;
}

function buildRows(rawEntries, map) {
  const seen = new Set();
  const rows = [];
  for (const raw of rawEntries) {
    const word = String(raw.word ?? '').trim().toLowerCase();
    if (!word || seen.has(word)) continue;
    const entry = map.get(word);
    if (!entry) continue;
    seen.add(word);
    const rank = rankOf(entry);
    const cefr = raw.cefr ?? undefined;
    rows.push({
      word,
      order: 0,
      ...(raw.examFrequency !== undefined ? { examFrequency: raw.examFrequency } : {}),
      ...(raw.example ? { example: raw.example } : {}),
      ...(rank !== undefined ? { rank } : {}),
      ...(cefr ? { cefr } : {}),
      difficulty: difficultyFor(word, cefr, rank)
    });
  }
  rows.forEach((row, index) => { row.order = index + 1; });
  return rows;
}

async function main() {
  await mkdir(CACHE_DIR, { recursive: true });
  await mkdir(DATA_DIR, { recursive: true });

  const ecdictText = await loadEcdict();
  const entries = readEntries(ecdictText);
  const byLower = new Map(entries.map((entry) => [entry.word.toLowerCase(), entry]));

  const [officialBytes, cet4Bytes, cet6Bytes, awlBytes, cefrBytes] = await Promise.all([
    loadSource('official'),
    loadSource('cet4'),
    loadSource('cet6'),
    loadSource('awl'),
    loadSource('cefr', { optional: true })
  ]);

  // CEFR reference levels (lower-case lemma → A1..C2); never treat them as official exam levels.
  const cefrMap = new Map();
  if (cefrBytes) {
    const lines = cefrBytes.toString('utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const header = lines.shift()?.split('\t') ?? [];
    const lemmaIndex = header.indexOf('lemma');
    const levelIndex = header.indexOf('cefr');
    if (lemmaIndex < 0 || levelIndex < 0) throw new Error('CEFR manifest is missing lemma/cefr columns');
    for (const line of lines) {
      const cols = line.split('\t');
      const lemma = cols[lemmaIndex]?.trim().toLowerCase();
      const level = cols[levelIndex]?.trim().toUpperCase();
      if (lemma && /^(A1|A2|B1|B2|C1|C2)$/.test(level) && !cefrMap.has(lemma)) cefrMap.set(lemma, level);
    }
  }
  const withCefr = (word) => cefrMap.get(word);

  const official = JSON.parse(officialBytes.toString('utf8'));
  const cet4Keys = Object.keys(official.CET4 ?? {});
  const cet6Keys = Object.keys(official.CET6 ?? {});
  const cet4Lower = new Set(cet4Keys.map((word) => word.trim().toLowerCase()));
  const overlap = cet4Keys.filter((word) => Object.hasOwn(official.CET6 ?? {}, word));

  const filterResolvable = (keys) => {
    const rows = [];
    const missing = [];
    const duplicates = [];
    const seen = new Set();
    for (const rawWord of keys) {
      const word = rawWord.trim().toLowerCase();
      if (!byLower.has(word)) {
        missing.push(rawWord);
        continue;
      }
      if (seen.has(word)) {
        duplicates.push(rawWord);
        continue;
      }
      seen.add(word);
      rows.push({ word, rank: rankOf(byLower.get(word)), cefr: withCefr(word) });
    }
    return { rows, missing, duplicates };
  };

  // 1. Official 2016 syllabus books. Order by ECDICT general frequency so learners meet common words first.
  const cet4Filtered = filterResolvable(cet4Keys);
  const cet6Filtered = filterResolvable(cet6Keys);
  const cet6UnionKeys = [...new Set([...cet4Keys, ...cet6Keys])];
  const cet6FullFiltered = filterResolvable(cet6UnionKeys);

  // 2. CET-4 exam frequency: aggregate sense frequencies by lemma over 76 past papers.
  const cet4Header = [...parseCsv(cet4Bytes.toString('utf8'))];
  const c4Cols = Object.fromEntries((cet4Header[0] ?? []).map((name, index) => [name, index]));
  for (const required of ['lemma', 'freq']) {
    if (c4Cols[required] === undefined) throw new Error(`CET-4 sense CSV is missing column: ${required}`);
  }
  const cet4Freq = new Map();
  for (const row of cet4Header.slice(1)) {
    const lemma = (row[c4Cols.lemma] ?? '').trim().toLowerCase();
    const freq = Number(row[c4Cols.freq]);
    if (!lemma || !Number.isFinite(freq) || freq <= 0) continue;
    cet4Freq.set(lemma, (cet4Freq.get(lemma) ?? 0) + freq);
  }
  const cet4FreqFiltered = { basic: 0, outsideSyllabus: 0, unresolved: 0 };
  const cet4FreqCandidates = [];
  for (const [word, freq] of cet4Freq) {
    if (freq < 2) continue;
    if (!cet4Lower.has(word)) { cet4FreqFiltered.outsideSyllabus++; continue; }
    const entry = byLower.get(word);
    if (!entry) { cet4FreqFiltered.unresolved++; continue; }
    if (entry.tags.includes('zk') || entry.tags.includes('gk')) { cet4FreqFiltered.basic++; continue; }
    cet4FreqCandidates.push({ word, examFrequency: Math.round(freq), cefr: withCefr(word) });
  }
  cet4FreqCandidates.sort((a, b) => b.examFrequency - a.examFrequency || a.word.localeCompare(b.word));

  // 3. CET-6 exam frequency: top 500 non-basic, resolvable lemmas from 35 past papers.
  const cet6RowsRaw = [...parseCsv(cet6Bytes.toString('utf8'))];
  const c6Cols = Object.fromEntries((cet6RowsRaw[0] ?? []).map((name, index) => [name, index]));
  for (const required of ['lemma', 'total_frequency', 'importance_score']) {
    if (c6Cols[required] === undefined) throw new Error(`CET-6 CSV is missing column: ${required}`);
  }
  const cet6Freq = new Map();
  const cet6FreqFiltered = { basic: 0, unresolved: 0 };
  for (const row of cet6RowsRaw.slice(1)) {
    const word = (row[c6Cols.lemma] ?? '').trim().toLowerCase();
    if (!word) continue;
    const entry = byLower.get(word);
    if (!entry) { cet6FreqFiltered.unresolved++; continue; }
    if (entry.tags.includes('zk') || entry.tags.includes('gk')) { cet6FreqFiltered.basic++; continue; }
    const totalFrequency = Number(row[c6Cols.total_frequency]) || 0;
    const importance = Number(row[c6Cols.importance_score]) || 0;
    const example = cleanExamExample(row[c6Cols.example_sentence_from_exam]);
    const current = cet6Freq.get(word);
    if (!current || totalFrequency > current.totalFrequency || (totalFrequency === current.totalFrequency && importance > current.importance)) {
      cet6Freq.set(word, { word, totalFrequency, importance, example, cefr: withCefr(word) });
    }
  }
  const cet6FreqCandidates = [...cet6Freq.values()]
    .sort((a, b) => b.totalFrequency - a.totalFrequency || b.importance - a.importance || a.word.localeCompare(b.word));
  const cet6FrequencyRowsRaw = cet6FreqCandidates.slice(0, 500).map((row) => ({
    word: row.word,
    examFrequency: row.totalFrequency,
    example: row.example,
    cefr: row.cefr
  }));

  // 4. ECDICT tag books.
  const tagList = (tag, { excludeBasic = false, limit } = {}) => {
    let list = entries.filter((entry) => entry.tags.includes(tag));
    if (excludeBasic) list = list.filter((entry) => !entry.tags.includes('zk') && !entry.tags.includes('gk'));
    list = list.map((entry) => ({ word: entry.word.toLowerCase(), rank: rankOf(entry), cefr: withCefr(entry.word.toLowerCase()) }));
    list.sort(byRank);
    return limit ? list.slice(0, limit) : list;
  };

  // 5. AWL academic list (612 words), original order.
  const awl = JSON.parse(awlBytes.toString('utf8'));
  const awlWords = (awl.words ?? []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const awlRaw = [];
  let awlUnresolved = 0;
  for (const item of awlWords) {
    const word = String(item.word ?? '').trim().toLowerCase();
    if (!word) continue;
    if (!byLower.has(word)) { awlUnresolved++; continue; }
    awlRaw.push({ word, cefr: withCefr(word) });
  }

  // Build normalised rows (difficulty, rank, CEFR) for every book.
  const make = (rawRows) => buildRows(rawRows, byLower);

  const cet4FreqRows = make(cet4FreqCandidates);
  const cet6FreqRows = make(cet6FrequencyRowsRaw);
  const cet4SyllabusRows = make(cet4Filtered.rows.slice().sort(byRank));
  const cet6NewRows = make(cet6Filtered.rows.slice().sort(byRank));
  const cet6FullRows = make(cet6FullFiltered.rows.slice().sort(byRank));
  const kaoyanFreqRows = make(tagList('ky', { excludeBasic: true, limit: 1200 }));
  const kaoyanSyllabusRows = make(tagList('ky'));
  const ieltsCoreRows = make(tagList('ielts', { excludeBasic: true, limit: 2000 }));
  const ieltsAwlRows = make(awlRaw);
  const toeflCoreRows = make(tagList('toefl', { excludeBasic: true, limit: 2000 }));
  const toeflSyllabusRows = make(tagList('toefl'));

  // Sort the two frequency books and the AWL book in their intended order.
  cet4FreqRows.sort((a, b) => (b.examFrequency ?? 0) - (a.examFrequency ?? 0) || a.word.localeCompare(b.word));
  cet4FreqRows.forEach((row, index) => { row.order = index + 1; });
  // cet6FreqRows already come from the sorted top-500 candidate list; keep that order.
  cet6FreqRows.forEach((row, index) => { row.order = index + 1; });
  // AWL keeps source order.

  const GRAMMAR = {
    cet4Freq: '数据来源：cet4-sense-freq（数据 CC BY 4.0）整理的 76 套四级真题（2015-06 至 2023-12）义项词频，按 lemma 汇总 freq 作为真题考频；仅保留 2016 官方四级大纲词、剔除 ECDICT 中考/高考基础词及本地词典无法解析项，取 freq ≥ 2。词频为第三方模型逐句标注的义项汇总，仅覆盖至 2023 年，非官方数据。',
    cet4Syllabus: `数据来源：imfiiish/wordlists（MIT）整理的《全国大学英语四、六级考试大纲（2016 年修订版）》四级词表（${cet4Keys.length} 词）；过滤本地词典无法解析的 ${cet4Filtered.missing.length} 个短语/未收录词并合并 ${cet4Filtered.duplicates.length} 个仅大小写不同的重复词（${cet4Filtered.duplicates.join('、')}）后收录 ${cet4SyllabusRows.length} 词，按 ECDICT 通用词频排序。官方大纲词表，非真题考频。`,
    cet6New: `数据来源：imfiiish/wordlists（MIT）整理的《全国大学英语四、六级考试大纲（2016 年修订版）》六级词表（${cet6Keys.length} 词，源表含 ${overlap.length} 个与四级重叠词）；过滤本地词典无法解析的 ${cet6Filtered.missing.length} 个词后收录 ${cet6NewRows.length} 词，按 ECDICT 通用词频排序。官方大纲词表，非真题考频。`,
    cet6Full: `数据来源：imfiiish/wordlists（MIT）整理的《全国大学英语四、六级考试大纲（2016 年修订版）》四级 + 六级词表并集（${cet6UnionKeys.length} 词，含 ${overlap.length} 个跨级重复词）；过滤本地词典无法解析的 ${cet6FullFiltered.missing.length} 个短语/未收录词并合并 ${cet6FullFiltered.duplicates.length} 个仅大小写不同的重复词（${cet6FullFiltered.duplicates.join('、')}）后收录 ${cet6FullRows.length} 词，含四级基础词，按 ECDICT 通用词频排序。官方大纲词表，非真题考频。`,
    cet6Freq: '数据来源：cet6-vocabulary（MIT）整理的 2020–2025 年 35 套六级真题词频（非官方大纲；听力原文缺失）；剔除 ECDICT 中考/高考基础词及本地词典无法解析词后，按总频次降序、重要性分数降序取前 500，附第三方抽取的真题例句（已截断至 240 字符内）。',
    kaoyanFreq: '数据来源：ECDICT（MIT）ky 标签词，剔除 ECDICT 中考/高考基础词（zk/gk）后按通用词频（BNC/COCA，min(bnc, frq)）升序取前 1200 词。非官方大纲、非真题考频。',
    kaoyanSyllabus: `数据来源：ECDICT（MIT）ky 标签全部词（${kaoyanSyllabusRows.length} 词，含中学基础词），按通用词频升序排列。非官方大纲、非真题考频。`,
    ieltsCore: '数据来源：ECDICT（MIT）ielts 标签词，剔除 ECDICT 中考/高考基础词后按通用词频升序取前 2000 词。非官方大纲、非真题考频。',
    ieltsAwl: `数据来源：luoriwanqiu/dsh-awl-vocab（MIT）整理的 AWL 学术词族扩展 ${awlWords.length} 词（源自 AWL570.docx；原文英文资料权利归原作者）；过滤本地词典无法解析词后收录 ${ieltsAwlRows.length} 词，按 AWL 原序排列。词典释义使用本地 ECDICT。`,
    toeflCore: '数据来源：ECDICT（MIT）toefl 标签词，剔除 ECDICT 中考/高考基础词后按通用词频升序取前 2000 词。非官方大纲、非真题考频。',
    toeflSyllabus: `数据来源：ECDICT（MIT）toefl 标签全部词（${toeflSyllabusRows.length} 词，含中学基础词），按通用词频升序排列。非官方大纲、非真题考频。`
  };

  const definitions = [
    {
      id: 'cet4-frequency',
      goal: 'cet4',
      title: '四级真题高频词',
      subtitle: `76 套真题 · 非基础高频 ${cet4FreqRows.length} 词`,
      description: '按 76 套四级真题（2015–2023）中的实际出现频次排序，滤掉中学基础词与大纲外词，适合四级考前优先攻克高频词。',
      rows: cet4FreqRows,
      frequencyLabel: '真题考频（76 套四级真题）',
      sourceNote: GRAMMAR.cet4Freq,
      recommendedOrder: 1
    },
    {
      id: 'cet4-syllabus',
      goal: 'cet4',
      title: '四级大纲词',
      subtitle: `2016 官方大纲 · ${cet4SyllabusRows.length} 词`,
      description: '《全国大学英语四、六级考试大纲（2016 年修订版）》四级完整词表，按通用词频排序，适合系统打牢四级基础。',
      rows: cet4SyllabusRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.cet4Syllabus,
      recommendedOrder: 2
    },
    {
      id: 'cet6-frequency',
      goal: 'cet6',
      title: '六级真题高频词',
      subtitle: `35 套真题 · 核心高频 ${cet6FreqRows.length} 词`,
      description: '基于 2020–2025 年 35 套六级真题词频，剔除基础词后取前 500，附真题例句；非官方大纲，听力原文缺失。',
      rows: cet6FreqRows,
      frequencyLabel: '真题考频（35 套六级真题）',
      sourceNote: GRAMMAR.cet6Freq,
      recommendedOrder: 3
    },
    {
      id: 'cet6-new',
      goal: 'cet6',
      title: '六级大纲新增词',
      subtitle: `2016 官方大纲 · 六级新增 ${cet6NewRows.length} 词`,
      description: '2016 年修订版大纲的六级新增词表（源表含 4 个与四级重叠词），按通用词频排序，适合四级之后进阶。',
      rows: cet6NewRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.cet6New,
      recommendedOrder: 4
    },
    {
      id: 'cet6-full',
      goal: 'cet6',
      title: '六级大纲全量（含四级基础）',
      subtitle: `2016 官方大纲 · 四六级并集 ${cet6FullRows.length} 词`,
      description: '四级与六级大纲词汇的完整并集（含四级基础），按通用词频排序，适合从零系统过一遍六级词汇。',
      rows: cet6FullRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.cet6Full,
      recommendedOrder: 5
    },
    {
      id: 'kaoyan-frequency',
      goal: 'kaoyan',
      title: '考研高频词',
      subtitle: `通用词频 · 前 ${kaoyanFreqRows.length} 词`,
      description: 'ECDICT 考研标签中剔除中学基础词后，按通用词频挑出的前 1200 常考词，适合先抓高频。',
      rows: kaoyanFreqRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.kaoyanFreq,
      recommendedOrder: 6
    },
    {
      id: 'kaoyan-syllabus',
      goal: 'kaoyan',
      title: '考研大纲词',
      subtitle: `ECDICT 考研标签 · ${kaoyanSyllabusRows.length} 词`,
      description: 'ECDICT 考研标签全部词汇（含中学基础词），按通用词频排序，适合完整过一遍考研词汇。',
      rows: kaoyanSyllabusRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.kaoyanSyllabus,
      recommendedOrder: 7
    },
    {
      id: 'ielts-awl',
      goal: 'ielts',
      title: '雅思学术核心词 AWL',
      subtitle: `AWL 学术词族扩展 · ${ieltsAwlRows.length} 词`,
      description: '雅思学术写作与阅读常用的 AWL 学术词族扩展词表（612 词），按 AWL 原序排列，适合系统补齐学术词汇。',
      rows: ieltsAwlRows,
      frequencyLabel: 'AWL 学术词表顺序',
      sourceNote: GRAMMAR.ieltsAwl,
      recommendedOrder: 8
    },
    {
      id: 'ielts-core',
      goal: 'ielts',
      title: '雅思核心高频词',
      subtitle: `通用词频 · 前 ${ieltsCoreRows.length} 词`,
      description: 'ECDICT 雅思标签中剔除中学基础词后，按通用词频排序的前 2000 词，适合雅思高频核心词入门。',
      rows: ieltsCoreRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.ieltsCore,
      recommendedOrder: 9
    },
    {
      id: 'toefl-core',
      goal: 'toefl',
      title: '托福核心高频词',
      subtitle: `通用词频 · 前 ${toeflCoreRows.length} 词`,
      description: 'ECDICT 托福标签中剔除中学基础词后，按通用词频排序的前 2000 词，适合托福核心高频词入门。',
      rows: toeflCoreRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.toeflCore,
      recommendedOrder: 10
    },
    {
      id: 'toefl-syllabus',
      goal: 'toefl',
      title: '托福大纲词',
      subtitle: `ECDICT 托福标签 · ${toeflSyllabusRows.length} 词`,
      description: 'ECDICT 托福标签全部词汇（含中学基础词），按通用词频排序，适合托福词汇系统复习。',
      rows: toeflSyllabusRows,
      frequencyLabel: '通用词频排序（BNC/COCA）',
      sourceNote: GRAMMAR.toeflSyllabus,
      recommendedOrder: 11
    }
  ];

  const builtAt = new Date().toISOString().slice(0, 10);
  const wordIndex = {};
  const catalog = [];
  const files = {};

  // Remove stale data files from earlier builds (the directory is fully generated).
  if (existsSync(DATA_DIR)) {
    for (const name of await readdir(DATA_DIR)) {
      if (name.endsWith('.json')) await unlink(resolve(DATA_DIR, name));
    }
  }

  for (const book of definitions) {
    const info = {
      id: book.id,
      goal: book.goal,
      title: book.title,
      subtitle: book.subtitle,
      description: book.description,
      wordCount: book.rows.length,
      frequencyLabel: book.frequencyLabel,
      difficultyLabel: difficultyLabel(book.rows),
      sourceNote: book.sourceNote,
      recommendedOrder: book.recommendedOrder
    };
    catalog.push(info);
    wordIndex[book.id] = book.rows.map((row) => row.word);
    const chunks = [];
    for (let start = 0; start < book.rows.length; start += SHARD_SIZE) {
      chunks.push(book.rows.slice(start, start + SHARD_SIZE));
    }
    const partFiles = [];
    for (const [index, chunk] of chunks.entries()) {
      const fileName = chunks.length === 1 ? `${book.id}.json` : `${book.id}-${index + 1}.json`;
      const payload = {
        id: book.id,
        builtAt,
        source: book.frequencyLabel,
        sourceNote: book.sourceNote,
        part: index + 1,
        parts: chunks.length,
        words: chunk
      };
      await writeFileAtomic(resolve(DATA_DIR, fileName), JSON.stringify(payload));
      partFiles.push(`./data/${fileName}`);
    }
    files[book.id] = partFiles;
    const difficultyCounts = Object.fromEntries(DIFFICULTY_ORDER.map((tier) => [tier, book.rows.filter((row) => row.difficulty === tier).length]));
    console.log(`${book.id}: ${book.rows.length} words · ${chunks.length} shard${chunks.length > 1 ? 's' : ''} · ${info.difficultyLabel} · ${JSON.stringify(difficultyCounts)}`);
  }

  await writeFileAtomic(resolve(OUTPUT_DIR, 'word-index.json'), JSON.stringify(wordIndex));
  await writeFileAtomic(resolve(OUTPUT_DIR, 'files.ts'), renderFiles(files));
  await writeFileAtomic(resolve(OUTPUT_DIR, 'catalog.ts'), renderCatalog(catalog));
  await writeFileAtomic(resolve(OUTPUT_DIR, 'SOURCES.md'), renderSources({
    builtAt, catalog, cet4Keys, cet6Keys, cet6UnionKeys, overlap,
    cet4Filtered, cet6Filtered, cet6FullFiltered, awlWords, awlUnresolved,
    cet4FreqFiltered, cet6FreqFiltered, cefrCount: cefrMap.size
  }));

  console.log('\nFiltering summary:');
  console.log(`  Official CET4: ${cet4Keys.length} → ${cet4SyllabusRows.length} (filtered ${cet4Filtered.missing.length}: ${cet4Filtered.missing.join(', ')}; merged lowercase duplicates ${cet4Filtered.duplicates.join(', ')})`);
  console.log(`  Official CET6: ${cet6Keys.length} → ${cet6NewRows.length} (filtered ${cet6Filtered.missing.length}: ${cet6Filtered.missing.join(', ')})`);
  console.log(`  Official union: ${cet6UnionKeys.length} → ${cet6FullRows.length} (filtered ${cet6FullFiltered.missing.length}; merged lowercase duplicates ${cet6FullFiltered.duplicates.join(', ')})`);
  console.log(`  CET4 exam frequency: freq>=2 candidates ${cet4FreqCandidates.length} (basic filtered ${cet4FreqFiltered.basic}, outside syllabus ${cet4FreqFiltered.outsideSyllabus}, unresolved ${cet4FreqFiltered.unresolved})`);
  console.log(`  CET6 exam frequency: rows kept ${cet6FreqCandidates.length}, top ${cet6FreqRows.length} (basic filtered ${cet6FreqFiltered.basic}, unresolved ${cet6FreqFiltered.unresolved})`);
  console.log(`  AWL: ${awlWords.length} → ${ieltsAwlRows.length} (unresolved ${awlUnresolved})`);
  console.log(`  CEFR reference entries: ${cefrMap.size}`);
  console.log(`Generated ${catalog.length} books in ${OUTPUT_DIR}`);
}

function renderFiles(files) {
  const rows = Object.entries(files).map(([id, paths]) => `  ${JSON.stringify(id)}: [
${paths.map((path) => `    () => import(${JSON.stringify(path)})`).join(',\n')}
  ]`).join(',\n');
  return `// Generated by scripts/build-wordbooks.mjs. Do not edit by hand.
// Static dynamic-import map so Vite splits every shard into its own lazy chunk.
export const WORD_BOOK_FILES: Record<string, (() => Promise<{ default: unknown }>)[]> = {
${rows}
};
`;
}

function renderCatalog(catalog) {
  const rows = catalog.map((book) => `  {
    id: ${JSON.stringify(book.id)},
    goal: ${JSON.stringify(book.goal)},
    title: ${JSON.stringify(book.title)},
    subtitle: ${JSON.stringify(book.subtitle)},
    description: ${JSON.stringify(book.description)},
    wordCount: ${book.wordCount},
    frequencyLabel: ${JSON.stringify(book.frequencyLabel)},
    difficultyLabel: ${JSON.stringify(book.difficultyLabel)},
    sourceNote: ${JSON.stringify(book.sourceNote)},
    recommendedOrder: ${book.recommendedOrder}
  }`).join(',\n');
  return `// Generated by scripts/build-wordbooks.mjs. Do not edit by hand.
// Book catalogue only; word lists live in ./data/*.json and load lazily one book at a time.
import type { VocabBookInfo, VocabGoal } from '../types';

export const VOCAB_GOALS: readonly VocabGoal[] = ${JSON.stringify(GOALS)};

export const WORD_BOOKS: readonly VocabBookInfo[] = [
${rows}
];
`;
}

function renderSources(data) {
  const { builtAt, catalog, cet4Keys, cet6Keys, cet6UnionKeys, overlap, cet4Filtered, cet6Filtered, cet6FullFiltered, awlWords, awlUnresolved, cet4FreqFiltered, cet6FreqFiltered, cefrCount } = data;
  return `# 词书数据来源与许可（SOURCES）

本目录下的 \`catalog.ts\`、\`files.ts\`、\`word-index.json\` 与 \`data/*.json\` 由 \`scripts/build-wordbooks.mjs\` 生成（生成日期：${builtAt}）。
词书数据只保存词条顺序、考试标签/词频、ECDICT 通用词频排名（rank）、CEFR 参考等级、本地四档难度与少量真题例句；
音标、中文释义、英文释义等词典内容在运行时通过本地 ECDICT 词典（\`public/dict/\`）解析，不复制进词书数据。
超过 2500 词的词书按 2500 词分片为 \`data/<id>-<n>.json\`，由 \`files.ts\` 中的静态动态导入映射按需懒加载，保证 Vite 分包且不进入首屏主包。

## 各书统计

| 词书 id | 标题 | 用途 | 实收词数 | 频率口径 |
|---|---|---|---:|---|
${catalog.map((book) => `| \`${book.id}\` | ${book.title} | ${book.goal} | ${book.wordCount} | ${book.frequencyLabel} |`).join('\n')}

## 数据源与许可

### 1. 2016 年四六级官方大纲词表（\`cet4-syllabus\`、\`cet6-new\`、\`cet6-full\`）

- 来源：<https://github.com/imfiiish/wordlists> → \`data/en/archive/CET.json\`（\`data/en/archive/CET.json\` 原始下载：<https://raw.githubusercontent.com/imfiiish/wordlists/main/data/en/archive/CET.json>）
- 内容：《全国大学英语四、六级考试大纲（2016 年修订版）》词表；源文件含 \`CET4\` ${cet4Keys.length} 词、\`CET6\` ${cet6Keys.length} 词，并集 ${cet6UnionKeys.length} 词（有 ${overlap.length} 个词同时出现在两级：${overlap.join('、')}）。
- 许可：仓库以 MIT License 分发整理结果（Copyright (c) 2026 imfiiish）；原大纲文本的权利归原发布方。
- 过滤：本地词典（ECDICT 发布分片）无法解析的词被排除：四级过滤 ${cet4Filtered.missing.length} 个（${cet4Filtered.missing.join('、')}）；六级过滤 ${cet6Filtered.missing.length} 个（${cet6Filtered.missing.join('、')}）；并集过滤 ${cet6FullFiltered.missing.length} 个。
- 小写归一化：词书词条统一使用小写主键，源表中仅大小写不同的重复词被合并（四级 ${cet4Filtered.duplicates.join('、') || '无'}；并集 ${cet6FullFiltered.duplicates.join('、') || '无'}）。
- 排序：按 ECDICT 通用词频（\`min(bnc, frq)\`）升序排列，便于先学高频词；**不是真题考频**。
- 说明：\`cet6-new\` 使用源文件的 \`CET6\` 分节（含上述 ${overlap.length} 个与四级重叠词），不额外删除。

### 2. 四级真题义项词频（\`cet4-frequency\`）

- 来源：<https://github.com/cv588888888888888888888ju/cet4-sense-freq> → \`data/真题义项词频-预览.csv\`
- 内容：第三方整理的 76 套四级真题（2015-06 至 2023-12）义项级词频；本构建按 \`lemma\` 汇总 \`freq\` 作为 \`examFrequency\`，只保留 2016 官方四级大纲内、ECDICT 标签不含 \`zk\`/\`gk\`、本地词典可解析且 \`freq ≥ 2\` 的词，按频次降序排列。
- 许可：**数据表 CC BY 4.0**（代码为 MIT）。数据表来自第三方模型逐句标注与整理，不是官方数据；真题原文受版权保护，未随本仓库分发；覆盖范围仅到 2023 年。
- 过滤统计：freq ≥ 2 的候选词中，因 \`zk\`/\`gk\` 基础词过滤 ${cet4FreqFiltered.basic} 个、因不在四级大纲过滤 ${cet4FreqFiltered.outsideSyllabus} 个、因本地词典不可解析过滤 ${cet4FreqFiltered.unresolved} 个。

### 3. 六级真题高频词（\`cet6-frequency\`）

- 来源：<https://github.com/wangjiuyi543-ui/cet6-vocabulary> → \`cet6_high_frequency_words.csv\`
- 内容：基于 2020–2025 年 35 套六级真题的第三方词频统计（原仓库说明其真题文本来自 AndrewYuZhenYu/cet6_exam_questions_txt_collection）；本构建剔除 ECDICT 标签含 \`zk\`/\`gk\` 的基础词与本地词典不可解析词后，按 \`total_frequency\` 降序（并列 \`importance_score\` 降序）取前 500 词；\`examFrequency = total_frequency\`；真题例句取自 \`example_sentence_from_exam\`，清理换行并截断至 240 字符以内（未提供时省略）。未使用该仓库的 AI 中文释义。
- 许可：**MIT**（Copyright (c) 2026 wangjiuyi543-ui）。
- 过滤统计：剔除 \`zk\`/\`gk\` 基础词 ${cet6FreqFiltered.basic} 行、本地词典不可解析 ${cet6FreqFiltered.unresolved} 行。
- 说明：非官方六级大纲；听力原文缺失，听力场景词覆盖可能不足；基础词过滤同时使用 ECDICT 的 \`zk\`/\`gk\` 标签。

### 4. ECDICT（通用词频、考试标签、词典释义）

- 来源：<https://github.com/skywind3000/ECDICT>，本仓库 \`scripts/build-dict.mjs\` 构建词典时锁定 commit \`39cfb9672c0906b63569e0453c2e6abfb9ab182a\`。
- 许可：**MIT**（Copyright (c) 2025 Linwei）；见 \`public/dict/LICENSE-ECDICT.txt\`。
- 用途：考试标签（\`zk gk cet4 cet6 ky toefl ielts gre\`）用于筛选 \`kaoyan-*\`、\`toefl-*\`、\`ielts-core\` 及基础词过滤；通用词频排名 \`rank = min(bnc, frq)\`（仅取正数，越小越高频）；运行时词典释义/音标/词形也来自 ECDICT 生成的本地分片。
- 说明：基于 ECDICT 标签的列表按通用词频（BNC/COCA）排序，**不是官方大纲，也不是真题考频**。\`kaoyan-syllabus\` 收录全部 \`ky\` 标签词（含基础词），\`kaoyan-frequency\` 过滤 \`zk\`/\`gk\` 后取前 1200；\`toefl-syllabus\` 收录全部 \`toefl\` 标签词，\`toefl-core\` 过滤基础词后取前 2000；\`ielts-core\` 过滤基础词后取前 2000。

### 5. 雅思 AWL 学术词表（\`ielts-awl\`）

- 来源：<https://github.com/luoriwanqiu/dsh-awl-vocab> → \`words.json\`（612 条 AWL 学术词，含词序）。
- 许可：**MIT**（Copyright (c) 2026 luoriwanqiu）；仓库说明其词表根据 \`AWL570.docx\` 整理，原文英文资料的权利归原作者，\`AWL570.docx\` 本身不随该仓库分发。
- 用途：本构建只取词表与顺序（\`word\`、\`order\`），按原序排列并过滤本地词典不可解析词（共 ${awlUnresolved} 个）；中文释义使用本地 ECDICT 词典，不使用原仓库的中文释义。

### 6. CEFR 参考等级（\`cefr\` 字段）

- 来源：<https://github.com/fastknow-labs/wordlists> → \`lexicon/manifest.tsv\`（只取 \`lemma\` 与 \`cefr\` 两列，共映射 ${cefrCount} 个词条）。
- 许可与署名：**CC BY 4.0** — *fastknow wordlists, <https://github.com/fastknow-labs/wordlists>, CC BY 4.0*。
- fastknow 说明：其 CEFR 等级派生自 **CEFR-J Wordlist 1.5**（Tono Laboratory, Tokyo University of Foreign Studies；<https://github.com/openlanguageprofiles/olp-en-cefrj>，commit \`d4e45b75b38f27b30dfc5c44d8c571aec7e7092f\`）；引用格式：*The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo University of Foreign Studies. Retrieved from <http://www.cefr-j.org/download.html> on 1/20/2020.*
- 说明：CEFR 等级只是参考，不是欧洲委员会官方等级，也不是考试官方标准；表中没有的词不写 \`cefr\` 字段。

## 难度分级规则

每条词必有本地四档 \`difficulty\`（\`basic\` / \`core\` / \`advanced\` / \`hard\`，界面显示为 基础 / 核心 / 进阶 / 高阶）。
构建脚本综合 CEFR 参考等级与 ECDICT 通用词频排名（取较容易的一档，因此极高频词不会被标为 hard）：

- \`basic\`：CEFR A1/A2 或 rank ≤ 2,000
- \`core\`：CEFR B1 或 rank ≤ 5,000
- \`advanced\`：CEFR B2 或 rank ≤ 10,000
- \`hard\`：其余（CEFR C1/C2 且排名靠后、rank > 10,000，或无排名长难词）

既无 CEFR 又无排名的词按词长回退（≥10 字母 hard，≥8 字母 advanced，≥6 字母 core，其余 basic）。
CEFR 下载失败或词不在表中时不写 \`cefr\`，仍按排名/词长给出 \`difficulty\`。

## 可复现性

运行 \`node scripts/build-wordbooks.mjs\` 重新生成。脚本优先读取 \`scripts/.cache/wordbooks/\` 与 \`scripts/.cache/ecdict.csv\`（本机临时目录已有的下载会被复制到缓存），缺失时按上述 URL 下载；测试只读取已生成的数据文件，不依赖网络或缓存。
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}

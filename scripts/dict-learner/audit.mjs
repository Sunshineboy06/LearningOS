// Re-runnable read-only audit across three scopes:
//   1. 889 deduplicated CET-4 + CET-6 high-frequency words
//   2. ~10,180 deduplicated words across all 11 built-in vocabulary books
//   3. 58,226 full offline dictionary entries
//
// Usage:
//   node scripts/dict-learner/audit.mjs [--out docs/reports/english-joint-Antigravity/audit-baseline.json]
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DICT_DIR = resolve(ROOT, 'public/dict');
const BOOKS_DIR = resolve(ROOT, 'src/lib/wordbooks/data');

const ABBR_OR_PROPER_ALLOWLIST = new Set([
  'APP', 'BBC', 'CAL', 'CGI', 'COM', 'CORE', 'DNA', 'Dr', 'FAO', 'IBM', 'MIS', 'MP', 'NHS',
  'PC', 'PM', 'ST', 'UNIX', 'USA', 'ceo', 'eg', 'etc', 'mm', 'phd', 'vs',
  'China', 'Edinburgh', 'France', 'Greenberg', 'Pryor', 'Tocqueville', 'Webber',
  'California', 'April', 'August', 'December', 'February', 'Friday', 'January', 'July',
  'June', 'Monday', 'November', 'October', 'Saturday', 'September', 'Sunday', 'Thursday',
  'Tuesday', 'Wednesday', 'God', 'Internet'
]);

const INFLECTION_ONLY_RE =
  /^[a-zA-Z'-]+\s*的(?:过去式|过去分词|现在分词|过去式和过去分词|复数|第三人称单数|比较级|最高级)/;

function isInflectionOnlyMeaning(meaning) {
  const clean = meaning.replace(/^\[[^\]]+\]\s*/, '').trim();
  if (INFLECTION_ONLY_RE.test(clean)) return true;
  // Also catch glosses whose entire non-parenthetical content is empty or just "x的..."
  const stripped = clean.replace(/[（(][^（）()]*[）)]/g, '').replace(/[\s，。；、,.]/g, '');
  return stripped.length === 0 || INFLECTION_ONLY_RE.test(stripped);
}

const HIGH_RISK_POLYSEMES = [
  'can', 'will', 'mean', 'approach', 'address', 'issue', 'record', 'present',
  'download', 'laptop', 'funding', 'affordable', 'book', 'charge', 'bear', 'fine',
  'set', 'run', 'like', 'may', 'must', 'might', 'should', 'would', 'could',
  'gender', 'current', 'device', 'boost', 'image', 'engage', 'impact',
  'recording', 'global', 'negative', 'emission', 'employee', 'career',
  'identify', 'factor', 'behavior', 'environmental', 'claim', 'accord', 'cite',
  'polish', 'Polish', 'China', 'APP', 'CORE', 'FAO', 'AI'
];

function unpackSense(s) {
  return typeof s === 'string' ? { pos: '', meaning: s } : { pos: s[0], meaning: s[1] };
}

function isDomainSense(sense) {
  return /^\[[^\]]+\]/.test(sense.meaning.trim());
}

export async function runAudit() {
  const meta = JSON.parse(await readFile(resolve(DICT_DIR, 'meta.json'), 'utf8'));
  const entries = new Map();
  const folded = new Map();
  const shardSizes = {};
  let totalShardBytes = 0;
  let largestShard = { file: '', bytes: 0 };

  for (const file of Object.keys(meta.shardHashes)) {
    const filePath = resolve(DICT_DIR, file);
    const bytes = (await stat(filePath)).size;
    shardSizes[file] = bytes;
    totalShardBytes += bytes;
    if (bytes > largestShard.bytes) largestShard = { file, bytes };
    const shard = JSON.parse(await readFile(filePath, 'utf8'));
    for (const [key, val] of Object.entries(shard.e)) {
      entries.set(key, val);
      const lower = key.toLowerCase();
      if (!folded.has(lower)) folded.set(lower, key);
    }
  }

  // Collect per-book and union word lists
  const bookFiles = (await readdir(BOOKS_DIR)).filter((name) => name.endsWith('.json')).sort();
  const booksStats = [];
  const allBookWords = new Map();
  const cet4Words = new Set();
  const cet6Words = new Set();
  const cet6Examples = new Map();

  for (const file of bookFiles) {
    const data = JSON.parse(await readFile(resolve(BOOKS_DIR, file), 'utf8'));
    const bookId = data.id;
    let totalSlots = 0;
    let missing = 0;
    let noIpa = 0;
    let domainOnly = 0;
    for (const row of data.words) {
      totalSlots++;
      const w = row.word;
      if (bookId === 'cet4-frequency') cet4Words.add(w);
      if (bookId === 'cet6-frequency') {
        cet6Words.add(w);
        if (row.example) cet6Examples.set(w, row.example);
      }
      if (!allBookWords.has(w)) allBookWords.set(w, new Set());
      allBookWords.get(w).add(bookId);

      const resolved = entries.has(w) ? w : folded.get(w.toLowerCase());
      if (!resolved) {
        missing++;
        continue;
      }
      const [ipa, rawSenses] = entries.get(resolved);
      const senses = rawSenses.map(unpackSense);
      if (!ipa) noIpa++;
      if (senses.every(isDomainSense)) domainOnly++;
    }
    booksStats.push({
      id: bookId,
      title: data.title,
      wordCount: totalSlots,
      missing,
      noIpa,
      domainOnly
    });
  }

  const highFreqUnion = [...new Set([...cet4Words, ...cet6Words])].sort();
  const allBooksUnion = [...allBookWords.keys()].sort();
  const fullDictKeys = [...entries.keys()];

  function scanScope(keys, { isFullDict = false } = {}) {
    const counts = {
      total: keys.length,
      missing: 0,
      noIpa: 0,
      abnormalIpa: 0,
      firstIsDomain: 0,
      domainOnly: 0,
      firstIsAbbr: 0,
      firstIsProperName: 0,
      firstIsInflectionOnly: 0,
      noPosAtAll: 0,
      duplicateMeaning: 0,
      unexpectedMarkupOrEscape: 0,
      obsoleteOrWebTag: 0,
      caseFoldedHit: 0
    };
    const issues = {
      missing: [],
      noIpa: [],
      abnormalIpa: [],
      firstIsDomain: [],
      domainOnly: [],
      firstIsAbbr: [],
      firstIsProperName: [],
      firstIsInflectionOnly: [],
      noPosAtAll: [],
      duplicateMeaning: [],
      unexpectedMarkupOrEscape: [],
      obsoleteOrWebTag: [],
      caseFoldedHit: []
    };

    for (const rawWord of keys) {
      const exact = entries.has(rawWord);
      const key = exact ? rawWord : folded.get(rawWord.toLowerCase());
      if (!key) {
        counts.missing++;
        issues.missing.push(rawWord);
        continue;
      }
      if (!exact) {
        counts.caseFoldedHit++;
        if (!isFullDict || issues.caseFoldedHit.length < 100) {
          issues.caseFoldedHit.push(`${rawWord}->${key}`);
        }
      }
      const [ipa, rawSenses] = entries.get(key);
      const senses = rawSenses.map(unpackSense);

      if (!ipa) {
        counts.noIpa++;
        if (!isFullDict || issues.noIpa.length < 100) issues.noIpa.push(key);
      } else if (/[?@='/\\]|\s{2,}|\.(?=[a-zæɑɒɔəɛɪʊʌɜ])/.test(ipa)) {
        counts.abnormalIpa++;
        if (!isFullDict || issues.abnormalIpa.length < 100) issues.abnormalIpa.push(`${key}:${ipa}`);
      }

      const first = senses[0];
      if (first) {
        if (isDomainSense(first)) {
          counts.firstIsDomain++;
          if (!isFullDict || issues.firstIsDomain.length < 100) {
            issues.firstIsDomain.push(`${key}:${first.meaning.slice(0, 40)}`);
          }
        }
        if (first.pos === 'abbr.') {
          counts.firstIsAbbr++;
          if (!isFullDict || issues.firstIsAbbr.length < 100) {
            issues.firstIsAbbr.push(`${key}:${first.meaning.slice(0, 40)}`);
          }
        }
        if (/^(?:\([^)]*\))?[^（(]*?(?:人名|地名)/.test(first.meaning) && !/磨坊|擦亮|极点/.test(first.meaning)) {
          counts.firstIsProperName++;
          if (!isFullDict || issues.firstIsProperName.length < 100) {
            issues.firstIsProperName.push(`${key}:${first.meaning.slice(0, 40)}`);
          }
        }
        if (isInflectionOnlyMeaning(first.meaning)) {
          counts.firstIsInflectionOnly++;
          if (!isFullDict || issues.firstIsInflectionOnly.length < 100) {
            issues.firstIsInflectionOnly.push(`${key}:${first.meaning.slice(0, 45)}`);
          }
        }
      }

      if (senses.every(isDomainSense)) {
        counts.domainOnly++;
        if (!isFullDict || issues.domainOnly.length < 100) issues.domainOnly.push(key);
      }
      if (senses.every((s) => !s.pos)) {
        counts.noPosAtAll++;
        if (!isFullDict || issues.noPosAtAll.length < 100) issues.noPosAtAll.push(key);
      }

      const seen = new Set();
      let hasDup = false;
      for (const s of senses) {
        const norm = s.meaning.replace(/^\[[^\]]+\]\s*/, '').trim();
        if (norm && seen.has(norm)) {
          hasDup = true;
          break;
        }
        if (norm) seen.add(norm);
      }
      if (hasDup) {
        counts.duplicateMeaning++;
        if (!isFullDict || issues.duplicateMeaning.length < 100) issues.duplicateMeaning.push(key);
      }

      if (senses.some((s) => /\\r|\\n|<[^>]+>|<<|>>|&\w+;/.test(s.meaning))) {
        counts.unexpectedMarkupOrEscape++;
        if (!isFullDict || issues.unexpectedMarkupOrEscape.length < 100) {
          issues.unexpectedMarkupOrEscape.push(`${key}:${senses.map((s) => s.meaning).join(' | ').slice(0, 60)}`);
        }
      }
      if (senses.some((s) => /^\[(?:网络|古|废)\]/.test(s.meaning) || /DOS内部命令/.test(s.meaning))) {
        counts.obsoleteOrWebTag++;
        if (!isFullDict || issues.obsoleteOrWebTag.length < 100) {
          issues.obsoleteOrWebTag.push(`${key}:${senses.map((s) => s.meaning).join(' | ').slice(0, 60)}`);
        }
      }
    }

    return { counts, issues };
  }

  // Example mismatch scan on cet6-frequency
  const exampleSuspects = [];
  for (const [word, ex] of cet6Examples) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wholeWord = new RegExp(`\\b${escaped}(?:s|es|ed|ing|d|er|est|ly|n't)?\\b`, 'i');
    const garbled = /\uFFFD/.test(ex);
    if (!wholeWord.test(ex) || garbled) {
      exampleSuspects.push({
        word,
        garbled,
        missingWholeWord: !wholeWord.test(ex),
        example: ex
      });
    }
  }

  const spotlight = {};
  for (const w of HIGH_RISK_POLYSEMES) {
    const key = entries.has(w) ? w : folded.get(w.toLowerCase());
    if (!key) {
      spotlight[w] = null;
      continue;
    }
    const [ipa, senses, tags] = entries.get(key);
    spotlight[w] = { resolvedKey: key, ipa, senses, tags };
  }

  return {
    generatedAt: new Date().toISOString(),
    meta: {
      buildDate: meta.buildDate,
      entryCount: meta.entryCount,
      totalShardBytes,
      largestShard,
      budgetOk: totalShardBytes <= 12_000_000 && largestShard.bytes <= 1_500_000
    },
    booksStats,
    scopes: {
      highFreq889: scanScope(highFreqUnion),
      allBooks10180: scanScope(allBooksUnion),
      fullDict58226: scanScope(fullDictKeys, { isFullDict: true })
    },
    cet6ExampleSuspects: exampleSuspects,
    spotlight
  };
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 && args[outIdx + 1] ? resolve(ROOT, args[outIdx + 1]) : null;
  const report = await runAudit();
  if (outPath) {
    await mkdir(resolve(outPath, '..'), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`Audit written to ${outPath}`);
  }
  console.log(JSON.stringify({
    meta: report.meta,
    highFreq889: report.scopes.highFreq889.counts,
    allBooks10180: report.scopes.allBooks10180.counts,
    fullDict58226: report.scopes.fullDict58226.counts,
    cet6ExampleSuspectsCount: report.cet6ExampleSuspects.length
  }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}

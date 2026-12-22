import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ANOMALIES_META } from './extensions-data/anomalies-meta.mjs';
import { COLLOCATIONS_MAP } from './extensions-data/collocations.mjs';
import { CONFUSABLES_MAP } from './extensions-data/confusables.mjs';
import { EXAMPLES_MAP } from './extensions-data/examples.mjs';
import { HETERONYMS } from './extensions-data/heteronyms.mjs';
import { SECONDARY_SENSES } from './extensions-data/secondary-senses.mjs';
import { buildWordFamilies } from './extensions-data/word-families.mjs';
import { normalizeCollocation } from './structural-rules.mjs';

function repoRoot() {
  try {
    return resolve(fileURLToPath(import.meta.url), '../../..');
  } catch {
    return process.cwd();
  }
}
function isCli() {
  try {
    return Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function sha256Hex(bufOrStr) {
  return createHash('sha256').update(bufOrStr).digest('hex');
}

export function parseExtensionArgs(argv = process.argv.slice(2)) {
  let dictDir = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dict-dir' || arg === '--out-dir') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a path`);
      dictDir = resolve(value);
      i++;
    } else if (arg.startsWith('--dict-dir=') || arg.startsWith('--out-dir=')) {
      const value = arg.slice(arg.indexOf('=') + 1);
      if (!value) throw new Error(`${arg} requires a path`);
      dictDir = resolve(value);
    } else {
      throw new Error(`Unknown build-extensions option: ${arg}`);
    }
  }
  return { dictDir };
}

function loadBaseDictionary(baseDictDir) {
  const dictMap = new Map();
  const foldedMap = new Map();
  for (const ch of LETTERS) {
    const file = resolve(baseDictDir, `${ch}.json`);
    const rawShard = JSON.parse(fs.readFileSync(file, 'utf8'));
    const entriesObj = rawShard.e && typeof rawShard.e === 'object' ? rawShard.e : rawShard;
    for (const [key, val] of Object.entries(entriesObj)) {
      dictMap.set(key, val);
      const lower = key.toLowerCase();
      // Prefer exact lowercase headword as default folded resolution when both cases exist
      if (!foldedMap.has(lower) || key === lower) {
        foldedMap.set(lower, key);
      }
    }
  }
  return { dictMap, foldedMap };
}

function loadWordbooks() {
  const wordbooksDir = resolve(repoRoot(), 'src/lib/wordbooks/data');
  const highFreq889 = new Set();
  const allBooks10180 = new Set();
  const files = fs.readdirSync(wordbooksDir)
    .filter((f) => f.endsWith('.json'))
    .sort();

  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(resolve(wordbooksDir, file), 'utf8'));
    const words = Array.isArray(raw.words) ? raw.words : [];
    const isHighFreq = file === 'cet4-frequency.json' || file === 'cet6-frequency.json';
    for (const item of words) {
      const w = typeof item === 'string' ? item : item?.word;
      if (!w) continue;
      allBooks10180.add(w);
      if (isHighFreq) highFreq889.add(w);
    }
  }
  return { highFreq889: [...highFreq889].sort(), allBooks10180: [...allBooks10180].sort() };
}

function cleanEntry(ext) {
  const out = { word: ext.word };
  if (ext.pronunciations?.length) out.pronunciations = ext.pronunciations;
  if (ext.collocations?.length) out.collocations = ext.collocations;
  if (ext.examples?.length) out.examples = ext.examples;
  if (ext.secondarySenses?.length) out.secondarySenses = ext.secondarySenses;
  if (ext.confusables?.length) out.confusables = ext.confusables;
  if (ext.derivations?.length) out.derivations = ext.derivations;
  if (ext.anomaly) out.anomaly = ext.anomaly;
  return out;
}

function hasAnyPayload(ext) {
  return Boolean(
    ext.pronunciations?.length ||
    ext.collocations?.length ||
    ext.examples?.length ||
    ext.secondarySenses?.length ||
    ext.confusables?.length ||
    ext.derivations?.length ||
    ext.anomaly
  );
}

export async function buildExtensions({ dictDir } = {}) {
  const baseDictDir = resolve(dictDir ?? resolve(repoRoot(), 'public/dict'));
  const extDictDir = resolve(baseDictDir, 'ext');
  const { dictMap, foldedMap } = loadBaseDictionary(baseDictDir);
  const { highFreq889, allBooks10180 } = loadWordbooks();
  const wordFamilies = buildWordFamilies(allBooks10180, dictMap, foldedMap);

  const byWord = new Map();

  const resolveKeyForSource = (rawKey, { preserveExactCase = false } = {}) => {
    if (preserveExactCase) {
      if (dictMap.has(rawKey)) return rawKey;
      return rawKey;
    }
    if (dictMap.has(rawKey)) return rawKey;
    return foldedMap.get(rawKey.toLowerCase()) ?? rawKey;
  };

  const ensure = (word) => {
    if (!byWord.has(word)) byWord.set(word, { word });
    return byWord.get(word);
  };

  for (const [k, list] of Object.entries(HETERONYMS)) {
    const target = resolveKeyForSource(k, { preserveExactCase: /^[A-Z]/.test(k) });
    if (Array.isArray(list) && list.length) ensure(target).pronunciations = list;
  }

  for (const [k, list] of Object.entries(COLLOCATIONS_MAP)) {
    const target = resolveKeyForSource(k, { preserveExactCase: /^[A-Z]/.test(k) });
    if (Array.isArray(list) && list.length) ensure(target).collocations = list.map(normalizeCollocation);
  }

  for (const [k, list] of Object.entries(EXAMPLES_MAP)) {
    const target = resolveKeyForSource(k, { preserveExactCase: /^[A-Z]/.test(k) });
    if (Array.isArray(list) && list.length) ensure(target).examples = list;
  }

  for (const [k, list] of Object.entries(SECONDARY_SENSES)) {
    const target = resolveKeyForSource(k, { preserveExactCase: /^[A-Z]/.test(k) });
    if (Array.isArray(list) && list.length) ensure(target).secondarySenses = list;
  }

  for (const [k, list] of Object.entries(CONFUSABLES_MAP)) {
    const target = resolveKeyForSource(k, { preserveExactCase: /^[A-Z]/.test(k) });
    if (Array.isArray(list) && list.length) ensure(target).confusables = list;
  }

  for (const [k, list] of Object.entries(wordFamilies)) {
    const target = resolveKeyForSource(k, { preserveExactCase: /^[A-Z]/.test(k) });
    if (Array.isArray(list) && list.length) ensure(target).derivations = list;
  }

  for (const [k, info] of Object.entries(ANOMALIES_META)) {
    const target = resolveKeyForSource(k, { preserveExactCase: true });
    if (info) ensure(target).anomaly = info;
  }

  // Group into deterministic a-z shards sorted alphabetically by key
  const buckets = new Map([...LETTERS].map((ch) => [ch, []]));
  for (const [word, ext] of byWord.entries()) {
    if (!hasAnyPayload(ext)) continue;
    const ch = word[0]?.toLowerCase();
    if (!ch || !buckets.has(ch)) continue;
    buckets.get(ch).push([word, cleanEntry(ext)]);
  }

  await mkdir(extDictDir, { recursive: true });
  const shardHashes = {};
  let entryCount = 0;
  let totalBytes = 0;
  let largestShardBytes = 0;

  for (const ch of LETTERS) {
    const pairs = buckets.get(ch).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const shardObj = {};
    for (const [k, v] of pairs) {
      shardObj[k] = v;
    }
    entryCount += pairs.length;
    const json = `${JSON.stringify(shardObj)}\n`;
    const buf = Buffer.from(json, 'utf8');
    shardHashes[ch] = sha256Hex(buf);
    totalBytes += buf.length;
    if (buf.length > largestShardBytes) largestShardBytes = buf.length;

    const target = resolve(extDictDir, `${ch}.json`);
    const tmp = `${target}.${process.pid}.part`;
    await writeFile(tmp, buf);
    await rename(tmp, target);
  }

  // Lookup helper mimicking runtime resolve order (exact -> lowercase -> folded)
  const lookupExt = (rawWord) => {
    if (byWord.has(rawWord)) return byWord.get(rawWord);
    const lower = rawWord.toLowerCase();
    if (byWord.has(lower)) return byWord.get(lower);
    const resolved = foldedMap.get(lower);
    if (resolved && byWord.has(resolved)) return byWord.get(resolved);
    for (const [k, v] of byWord.entries()) {
      if (k.toLowerCase() === lower) return v;
    }
    return undefined;
  };

  const countScope = (scopeWords) => {
    const c = {
      total: scopeWords.length,
      anyExtension: 0,
      collocations: 0,
      examples: 0,
      secondarySenses: 0,
      confusables: 0,
      derivations: 0,
      pronunciations: 0,
      anomaly: 0
    };
    for (const w of scopeWords) {
      const ext = lookupExt(w);
      if (!ext || !hasAnyPayload(ext)) continue;
      c.anyExtension++;
      if (ext.collocations?.length) c.collocations++;
      if (ext.examples?.length) c.examples++;
      if (ext.secondarySenses?.length) c.secondarySenses++;
      if (ext.confusables?.length) c.confusables++;
      if (ext.derivations?.length) c.derivations++;
      if (ext.pronunciations?.length) c.pronunciations++;
      if (ext.anomaly) c.anomaly++;
    }
    return c;
  };

  const hfStats = countScope(highFreq889);
  const allStats = countScope(allBooks10180);

  const coverage = {
    highFreq889Total: hfStats.total,
    highFreq889Covered: hfStats.anyExtension,
    highFreq889Collocations: hfStats.collocations,
    highFreq889Examples: hfStats.examples,
    highFreq889SecondarySenses: hfStats.secondarySenses,
    highFreq889Confusables: hfStats.confusables,
    highFreq889Derivations: hfStats.derivations,
    highFreq889Pronunciations: hfStats.pronunciations,
    highFreq889Anomaly: hfStats.anomaly,
    allBooks10180Total: allStats.total,
    allBooks10180Covered: allStats.anyExtension,
    allBooks10180Collocations: allStats.collocations,
    allBooks10180Examples: allStats.examples,
    allBooks10180SecondarySenses: allStats.secondarySenses,
    allBooks10180Confusables: allStats.confusables,
    allBooks10180Derivations: allStats.derivations,
    allBooks10180Pronunciations: allStats.pronunciations,
    allBooks10180Anomaly: allStats.anomaly
  };

  const combinedHash = sha256Hex(
    LETTERS.split('').map((ch) => `${ch}:${shardHashes[ch]}`).join('\n')
  );
  const meta = {
    version: `ext-${combinedHash.slice(0, 12)}`,
    buildDate: new Date().toISOString().slice(0, 10),
    entryCount,
    totalBytes,
    largestShardBytes,
    shardHashes,
    coverage
  };

  const metaTarget = resolve(extDictDir, 'meta.json');
  const metaTmp = `${metaTarget}.${process.pid}.part`;
  await writeFile(metaTmp, `${JSON.stringify(meta, null, 2)}\n`);
  await rename(metaTmp, metaTarget);

  return meta;
}

if (isCli()) {
  const { dictDir } = parseExtensionArgs();
  const meta = await buildExtensions({ dictDir });
  console.log(JSON.stringify(meta, null, 2));
}

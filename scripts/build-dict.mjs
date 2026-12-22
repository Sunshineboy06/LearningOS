import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyLearnerCorrections } from './dict-learner.mjs';
import { cleanEnglishSenseText } from './dict-learner/structural-rules.mjs';
import { buildWordIndex } from './build-word-index.mjs';
import { buildExtensions } from './dict-learner/build-extensions.mjs';

const SOURCE = 'https://github.com/skywind3000/ECDICT';
const SOURCE_COMMIT = '39cfb9672c0906b63569e0453c2e6abfb9ab182a';
const SOURCE_BLOB = '0e527e22e0e0d22f012b0ed251a8dddd5891773b';
const DOWNLOAD_URL = `https://api.github.com/repos/skywind3000/ECDICT/git/blobs/${SOURCE_BLOB}`;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const HEADWORD = /^[A-Za-z][A-Za-z'-]*$/;
// Match a complete label so a compound label like vt.vi. stays intact in the gloss.
const PART_OF_SPEECH = /^(?:n|v|vt|vi|adj|a|adv|ad|prep|conj|pron|int|num|art|abbr)\.(?![a-z]+\.)/i;
const EN_DOTTED_POS = /^(?:n|v|vt|vi|adj|a|s|adv|ad|r|prep|conj|pron|int|interj|aux|num|art|abbr)\.(?=\s)/i;
const EN_BARE_POS = /^(?:n|v|s|r)(?=\s)/;
const EN_BARE_ADJ = /^a(?=\s+(?:of|relating|having|lacking|characterized|pertaining|being|resembling|marked|capable|involving|opposite|belonging|tending|not|without|free|good|able|worth|bound|due|apt|shy|content|present|absent|\())/;
// WordNet rows occasionally keep only the bare adjective marker before a
// single-line definition ("a actually being performed...", "a incapable of...").
// Require lowercase article "a" and a clearly adjective/adverb-shaped second word so
// genuine article-led noun glosses such as "a diphthong..." or "A contraction..." stay intact.
// The lookahead keeps the match itself to "a" so the adjective marker is normalized
// instead of swallowing the first word into the part-of-speech field.
const EN_BARE_A_SUFFIX = /^a(?=\s+[a-z][a-z'-]*(?:able|ible|ly|ed|ing|ous|ful|less|ive|al|ic|ant|ent|ary|ory|y)\b)/;
// Words ending in -ing/-ed that are nouns, not participial adjectives after article "a".
const ARTICLE_NOUN_ENDINGS = new Set([
  'string', 'thing', 'ring', 'king', 'wing', 'spring', 'bring', 'sing', 'ping', 'ting', 'zing',
  'sting', 'swing', 'cling', 'fling', 'sling', 'wring', 'breed', 'feed', 'need', 'seed', 'weed',
  'bleed', 'speed', 'deed', 'reed', 'shed', 'shred', 'wed'
]);
const NORMALIZED_POS = { 'a.': 'adj.', 'ad.': 'adv.' };
const NORMALIZED_EN_POS = {
  'n': 'n.', 'n.': 'n.',
  'v': 'v.', 'v.': 'v.',
  'vt.': 'vt.', 'vi.': 'vi.',
  'a': 'adj.', 'a.': 'adj.', 's': 'adj.', 's.': 'adj.', 'adj.': 'adj.',
  'r': 'adv.', 'r.': 'adv.', 'ad.': 'adv.', 'adv.': 'adv.'
};
// Any other marker-looking token is not a valid displayed part of speech; treat it as
// absent so a malformed bare-a line can never leak into enSenses as its own POS.
const VALID_EN_POS = /^(?:n|v|vt|vi|adj|adv|prep|conj|pron|int|interj|aux|num|art|abbr)\.$/;
const MAX_EN_SENSES = 2;
const IPA_SYMBOLS = { 'ә': 'ə', 'є': 'ɛ', 'ε': 'ɛ', g: 'ɡ', '^': 'ɡ', ':': 'ː' };
// Keep explicit alternative delimiters, including compact forms like `,'...`, `,,...`
// and `,di-`. In other contexts ECDICT uses the same comma for secondary stress.
const PRONUNCIATION_SEPARATOR = /([;；，]\s*|\.\s+|(?<=[\]/]),\s*|(?<=[^\s,;；，]),(?:\s+|(?=[,'ˈˊ/\[-])|(?=[^,\s]*-(?:,|$))))/u;
const CHINESE_END = /(?:\p{Script=Han}(?:\s*(?:\([^()]*\)|（[^（）]*）|\[[^\[\]]*\]))?|\p{Script=Han}\s*[)）\]])[》”」.…]*$/u;
const CHINESE_START = /^(?:(?:\([^()]*\)|（[^（）]*）|\[[^\[\]]*\]|<[^<>]*>)\s*)*[《“「.…(（]*\p{Script=Han}/u;
const TAGS = new Set(['zk', 'gk', 'cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre']);
const MAX_RANK = 60_000;
const TOTAL_LIMIT = 12_000_000;
const SHARD_LIMIT = 1_500_000;

/** Read comma-delimited rows, including escaped quotes, embedded CRLF, and a UTF-8 BOM. */
export function* parseCsv(csv) {
  let row = [];
  let field = '';
  let inQuotes = false;
  const start = csv.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let i = start; i < csv.length; i++) {
    const char = csv[i];
    if (inQuotes) {
      if (char === '"' && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && csv[i + 1] === '\n') i++;
      row.push(field);
      if (row.length > 1 || row[0] !== '') yield row;
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (inQuotes) throw new Error('Unterminated quoted CSV field');
  if (row.length || field) yield [...row, field];
}

function comparableMeaning(meaning) {
  return meaning.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '').replace(/\s+/g, ' ');
}

function normalizePronunciation(value) {
  const pronunciation = value.trim()
    .replace(/^(?:\(\?@\)|意大利语)\s*/u, '')
    .replace(/^[\s/\[［]+|[\s/\]］]+$/gu, '')
    .replaceAll('（', '(').replaceAll('）', ')')
    .replace(/^\(([^()]*)\)$/u, '$1')
    .trim()
    // ECDICT has a trailing source marker and a stray quote after an abbreviated variant.
    .replace(/=+$|(?<=-)'+$/gu, '')
    // The legacy NURSE vowel is encoded as four backslashes before its length mark.
    .replace(/\\{4}\s*(?=:)/g, 'ɜ')
    .replace(/[әєεg^:]/g, (symbol) => IPA_SYMBOLS[symbol])
    .replace(/['ˊ]+\s*(?=ˈ)/gu, '')
    .replace(/['ˊ]+\s*(?=[\p{L}(-])/gu, 'ˈ')
    .replace(/^\.+(?=\p{L})/u, 'ˌ')
    .replace(/^,\s*(?=[\p{L}(])/u, 'ˌ');

  return pronunciation.replace(/,(?=[\p{L}(])/gu, (comma, offset) => {
    // Compact alternatives occur both with primary stress on each side and with
    // neither side marked (for example, the three variants of Ile).
    const leftHasPrimary = pronunciation.slice(0, offset).includes('ˈ');
    const rightHasPrimary = pronunciation.slice(offset + 1).split(',', 1)[0].includes('ˈ');
    return leftHasPrimary === rightHasPrimary ? comma : 'ˌ';
  });
}

function normalizePhonetic(phonetic) {
  const normalized = phonetic.trim().split(PRONUNCIATION_SEPARATOR)
    .map((part, index) => index % 2 ? part : normalizePronunciation(part)).join('').trim();
  // An embedded placeholder has no reliable IPA equivalent, and may affect abbreviated variants.
  return /[?@='\p{Script=Han}]/u.test(normalized) ? '' : normalized;
}

function normalizeMeaning(meaning) {
  return meaning.replace(/\s*([,;])\s*/g, (match, separator, offset) => {
    const left = meaning.slice(0, offset);
    const right = meaning.slice(offset + match.length);
    if (!CHINESE_END.test(left) || !CHINESE_START.test(right)) return match;
    return separator === ',' ? '，' : '；';
  });
}

const SENSE_BREAK = /\\r\\n|\\n|\\r|\r\n|\n|\r/;

export function splitSenses(translation) {
  const lines = translation.split(SENSE_BREAK).map((line) => line.trim()).filter(Boolean);
  const parsed = lines.map((line) => {
    const label = line.match(PART_OF_SPEECH)?.[0].toLowerCase() ?? '';
    return { pos: NORMALIZED_POS[label] ?? label, meaning: normalizeMeaning(line.slice(label.length).trim()) };
  }).filter(({ meaning }) => Boolean(meaning));

  const ordinaryMeanings = new Set(parsed.filter(({ meaning }) => !/^\[[^\]]+\]/.test(meaning))
    .map(({ meaning }) => comparableMeaning(meaning)));
  return parsed.filter(({ meaning }) => {
    // Domain labels carry context even when their gloss duplicates an ordinary sense.
    const annotation = meaning.match(/^\[网络\]\s*(.*)$/u);
    return !annotation || !ordinaryMeanings.has(comparableMeaning(annotation[1]));
  });
}

// ECDICT wraps long definitions with a line break plus indentation; those wrapped
// fragments are continuations of the previous sense, not new senses.
const WRAPPED_SENSE_LINE = /(?:\\r\\n|\\n|\\r|\r\n|\n|\r)[ \t]+/g;
const SEE_ONLY_DEFINITION = /^See\s+\S/;

export function splitEnSenses(definition, { adjectiveHint = false } = {}) {
  if (!definition?.trim()) return [];
  const lines = definition.replace(WRAPPED_SENSE_LINE, ' ')
    .split(SENSE_BREAK).map((line) => line.trim()).filter(Boolean);
  // WordNet rows may use a bare "a " adjective marker ("a free from danger..."). Only
  // treat "a " as a marker when the row set already uses WordNet's bare n/v/s/r markers
  // or the source translation is an adjective headword, so definitions that genuinely
  // start with the article "a" remain intact.
  const usesBarePosMarkers = lines.some((line) => /^(?:n|v|s|r)\s/.test(line)) || adjectiveHint;
  const candidates = [];
  const seen = new Set();
  for (const line of lines) {
    const match = line.match(EN_DOTTED_POS) ?? line.match(EN_BARE_POS) ?? line.match(EN_BARE_ADJ)
      ?? line.match(EN_BARE_A_SUFFIX)
      ?? (usesBarePosMarkers && /^a\s/.test(line) ? ['a'] : null);
    let rawPos = match?.[0] ?? '';
    let remainder = line.slice(rawPos.length).trim();
    if (!rawPos) {
      // ECDICT bare adjective lines can be "a <participle> ..." (e.g. "a resisting weight...").
      const bare = line.match(/^a\s+([A-Za-z][A-Za-z'-]*)\b/);
      const second = bare?.[1]?.toLowerCase();
      if (second && /(?:ing|ed)$/.test(second) && !ARTICLE_NOUN_ENDINGS.has(second)) {
        rawPos = 'a';
        remainder = line.replace(/^a\s+/i, '').trim();
      }
    }
    const lowerPos = rawPos.toLowerCase();
    const normalizedPos = rawPos ? (NORMALIZED_EN_POS[lowerPos] ?? lowerPos) : '';
    const pos = normalizedPos && VALID_EN_POS.test(normalizedPos) ? normalizedPos : '';
    const meaning = cleanEnglishSenseText(
      remainder.replace(/`([^`']+)'/g, "'$1'")
    );
    if (!meaning) continue;
    const key = `${pos}|${comparableMeaning(meaning).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ pos, meaning });
  }
  // Prefer actual definitions over bare cross-references ("See X.") when the entry has
  // one; if it only points elsewhere, keep the explicit reference.
  const substantive = candidates.filter(({ meaning }) => !SEE_ONLY_DEFINITION.test(meaning));
  return (substantive.length ? substantive : candidates).slice(0, MAX_EN_SENSES);
}

function exchangeForms(exchange, headword) {
  const forms = new Set();
  const inflections = new Set();
  for (const part of exchange.split('/')) {
    const match = part.match(/^([pdi3rts0f]):(.+)$/);
    if (!match) continue;
    for (const surface of match[2].split(',')) {
      const form = surface.trim().toLowerCase();
      if (!form || form === headword) continue;
      forms.add(form);
      // 0 is a reverse lemma link; f is an additional variant. Both belong in forms,
      // but neither should make the variant row the target of a forward inflection.
      if (/[pdi3rts]/.test(match[1])) inflections.add(form);
    }
  }
  return { forms: [...forms], inflections: [...inflections] };
}

function positiveRank(rank) {
  const n = Number(rank);
  return Number.isInteger(n) && n > 0 ? n : Infinity;
}

export function readEntries(csv) {
  const rows = parseCsv(csv);
  const header = rows.next().value ?? [];
  const indexes = Object.fromEntries(header.map((column, index) => [column, index]));
  for (const field of ['word', 'phonetic', 'definition', 'translation', 'tag', 'bnc', 'frq', 'collins', 'oxford', 'exchange']) {
    if (!Object.hasOwn(indexes, field)) throw new Error(`ECDICT CSV is missing column: ${field}`);
  }

  const entries = [];
  for (const row of rows) {
    const word = row[indexes.word];
    const translation = row[indexes.translation];
    if (!word || !HEADWORD.test(word) || !translation?.trim()) continue;
    const rank = Math.min(positiveRank(row[indexes.bnc]), positiveRank(row[indexes.frq]));
    const sourceTags = (row[indexes.tag] ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const collins = Math.min(5, Math.max(0, Number(row[indexes.collins]) || 0));
    const oxford = row[indexes.oxford] === '1';
    const alwaysKeep = sourceTags.length > 0 || collins > 0 || oxford;
    if (!alwaysKeep && rank > MAX_RANK) continue;
    const senses = splitSenses(translation);
    if (!senses.length) continue;
    const adjectiveHint = /^(?:a\.|adj\.)/im.test(translation);
    const enSenses = splitEnSenses(row[indexes.definition] ?? '', { adjectiveHint });
    const phonetic = normalizePhonetic(row[indexes.phonetic] ?? '');
    const tags = [...new Set(sourceTags.filter((tag) => TAGS.has(tag)))];
    const { forms, inflections } = exchangeForms(row[indexes.exchange] ?? '', word.toLowerCase());
    entries.push({ word, rank, alwaysKeep, phonetic, senses, enSenses, tags, collins, oxford, forms, inflections });
  }
  return entries;
}

/**
 * Shards contain entries keyed by original headword and a surface → headword index.
 * An entry tuple is [IPA, senses, tags, Collins/Oxford flags, extra forms?, English senses?].
 * A sense with no part of speech is stored as a string.
 */
export function buildShards(entries, rankLimit = MAX_RANK) {
  const shards = Object.fromEntries([...LETTERS].map((letter) => [
    letter, { e: Object.create(null), f: Object.create(null) }
  ]));
  const ranked = entries.filter(({ alwaysKeep, rank }) => alwaysKeep || rank <= rankLimit)
    .sort((a, b) => a.rank - b.rank);

  for (const { word, phonetic, senses, enSenses, tags, collins, oxford, forms, inflections } of ranked) {
    const shard = shards[word[0].toLowerCase()];
    if (Object.hasOwn(shard.e, word)) throw new Error(`Duplicate ECDICT headword: ${word}`);
    const packed = [phonetic, senses.map(({ pos, meaning }) => pos ? [pos, meaning] : meaning), tags,
      collins + (oxford ? 8 : 0)];
    if (enSenses?.length) {
      packed.push(forms, enSenses.map(({ pos, meaning }) => pos ? [pos, meaning] : meaning));
    } else if (forms.length) {
      packed.push(forms);
    }
    shard.e[word] = packed;
    for (const form of inflections) {
      const formIndex = shards[form[0]]?.f;
      // If multiple headwords generate the same spelling, use the highest-ranked headword.
      if (formIndex && !Object.hasOwn(formIndex, form)) formIndex[form] = word;
    }
  }
  return { shards, entryCount: ranked.length };
}

function gitBlobHash(csv) {
  return createHash('sha1').update(`blob ${csv.length}\0`).update(csv).digest('hex');
}

async function readSource(cacheDir) {
  const cachePath = resolve(cacheDir, 'ecdict.csv');
  try {
    return await readFile(cachePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  // The GitHub API serves only this CSV, avoids the raw.githubusercontent.com host,
  // and requires no Git writes when downloading into a clean workspace.
  console.log('Downloading ECDICT ecdict.csv from GitHub…');
  const response = await fetch(DOWNLOAD_URL, {
    headers: { Accept: 'application/vnd.github.raw+json' },
    signal: AbortSignal.timeout(240_000)
  });
  if (!response.ok) throw new Error(`ECDICT download failed (HTTP ${response.status})`);
  const csv = Buffer.from(await response.arrayBuffer());
  if (gitBlobHash(csv) !== SOURCE_BLOB) throw new Error('ECDICT download did not match its upstream Git blob hash');
  await mkdir(cacheDir, { recursive: true });
  const temporaryPath = `${cachePath}.${process.pid}.part`;
  await writeFile(temporaryPath, csv);
  await rename(temporaryPath, cachePath);
  return csv;
}

export function encodeDictionary(entries, rankLimit, date, sourceBlob, license) {
  const { shards, entryCount } = buildShards(entries, rankLimit);
  applyLearnerCorrections(shards);
  const files = new Map(Object.entries(shards).map(([letter, shard]) => [
    `${letter}.json`, Buffer.from(JSON.stringify(shard))
  ]));
  const [largestShard, largestBytes] = [...files].reduce(
    (largest, [file, body]) => body.length > largest[1] ? [file, body.length] : largest, ['', 0]
  );
  const metadata = {
    source: SOURCE,
    sourceCommit: sourceBlob === SOURCE_BLOB ? SOURCE_COMMIT : undefined,
    sourceBlob,
    licence: 'MIT',
    licenceFile: 'LICENSE-ECDICT.txt',
    entryCount,
    buildDate: date,
    rankLimit
  };
  metadata.shardHashes = Object.fromEntries([...files].map(([file, body]) => [
    file, createHash('sha256').update(body).digest('hex')
  ]));
  files.set('LICENSE-ECDICT.txt', license);
  files.set('meta.json', Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`));
  const totalBytes = [...files.values()].reduce((sum, file) => sum + file.length, 0);
  return { files, entryCount, largestShard, largestBytes, totalBytes, rankLimit };
}

export function parseBuildArgs(argv = process.argv.slice(2)) {
  let outDir = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out-dir') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error('--out-dir requires a path');
      outDir = resolve(value);
      i++;
    } else if (arg.startsWith('--out-dir=')) {
      const value = arg.slice('--out-dir='.length);
      if (!value) throw new Error('--out-dir requires a path');
      outDir = resolve(value);
    } else {
      throw new Error(`Unknown build option: ${arg}`);
    }
  }
  return { outDir };
}

async function main() {
  const { outDir } = parseBuildArgs();
  const cacheDir = fileURLToPath(new URL('.cache/', import.meta.url));
  const outputDir = outDir ?? fileURLToPath(new URL('../public/dict/', import.meta.url));
  const [csv, license] = await Promise.all([
    readSource(cacheDir),
    readFile(new URL('ecdict-license.txt', import.meta.url))
  ]);
  const sourceBlob = gitBlobHash(csv);
  const entries = readEntries(csv.toString('utf8'));
  const date = new Date().toISOString().slice(0, 10);
  const encode = (rankLimit) => encodeDictionary(entries, rankLimit, date, sourceBlob, license);
  const withinBudget = (dict) => dict.totalBytes <= TOTAL_LIMIT && dict.largestBytes <= SHARD_LIMIT;
  const baseline = encode(MAX_RANK);
  let dictionary = baseline;

  if (!withinBudget(baseline)) {
    dictionary = encode(0);
    if (!withinBudget(dictionary)) throw new Error('ECDICT tagged, Collins, and Oxford entries exceed the size limits');
    let high = MAX_RANK - 1;
    while (dictionary.rankLimit < high) {
      const candidate = encode(Math.ceil((dictionary.rankLimit + high) / 2));
      if (withinBudget(candidate)) dictionary = candidate;
      else high = candidate.rankLimit - 1;
    }
  }

  await mkdir(outputDir, { recursive: true });
  for (const [file, body] of dictionary.files) {
    const target = resolve(outputDir, file);
    const temporary = `${target}.${process.pid}.part`;
    await writeFile(temporary, body);
    await rename(temporary, target);
  }
  // --out-dir covers the complete dictionary build (base shards + ranked index + extension
  // shards/metadata) so a staged build can be verified before public/dict is updated.
  const index = await buildWordIndex({ dictDir: outputDir, cachePath: resolve(cacheDir, 'ecdict.csv') });
  const ext = await buildExtensions({ dictDir: outputDir });
  console.log(`Rank 1–${MAX_RANK}: ${baseline.entryCount} entries, ${baseline.totalBytes} bytes, largest ${baseline.largestShard} ${baseline.largestBytes} bytes`);
  console.log(`Published rank 1–${dictionary.rankLimit}: ${dictionary.entryCount} entries, ${dictionary.totalBytes} bytes, largest ${dictionary.largestShard} ${dictionary.largestBytes} bytes`);
  console.log(`Ranked index: ${index.rows} headwords, ${index.bytes} bytes`);
  console.log(`Extensions: ${ext.entryCount} entries, ${ext.totalBytes} bytes, version ${ext.version}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}

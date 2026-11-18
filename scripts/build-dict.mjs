import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = 'https://github.com/skywind3000/ECDICT';
const SOURCE_COMMIT = '39cfb9672c0906b63569e0453c2e6abfb9ab182a';
const SOURCE_BLOB = '0e527e22e0e0d22f012b0ed251a8dddd5891773b';
const DOWNLOAD_URL = `https://api.github.com/repos/skywind3000/ECDICT/git/blobs/${SOURCE_BLOB}`;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const HEADWORD = /^[A-Za-z][A-Za-z'-]*$/;
const PART_OF_SPEECH = /^(n|v|vt|vi|adj|a|adv|prep|conj|pron|int|num|art|abbr)\./i;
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

export function splitSenses(translation) {
  const lines = translation.split(/\\n|\r\n|\n|\r/).map((line) => line.trim()).filter(Boolean);
  const parsed = lines.map((line) => {
    const pos = line.match(PART_OF_SPEECH)?.[0].toLowerCase() ?? '';
    return { pos, meaning: line.slice(pos.length).trim() };
  }).filter(({ meaning }) => Boolean(meaning));

  const ordinaryMeanings = new Set(parsed.filter(({ meaning }) => !/^\[[^\]]+\]/.test(meaning))
    .map(({ meaning }) => comparableMeaning(meaning)));
  return parsed.filter(({ meaning }) => {
    const annotation = meaning.match(/^\[[^\]]+\]\s*(.*)$/u);
    return !annotation || !ordinaryMeanings.has(comparableMeaning(annotation[1]));
  });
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
  for (const field of ['word', 'phonetic', 'translation', 'tag', 'bnc', 'frq', 'collins', 'oxford', 'exchange']) {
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
    const phonetic = (row[indexes.phonetic] ?? '').trim().replace(/^\/(.*)\/$/, '$1');
    const tags = [...new Set(sourceTags.filter((tag) => TAGS.has(tag)))];
    const { forms, inflections } = exchangeForms(row[indexes.exchange] ?? '', word.toLowerCase());
    entries.push({ word, rank, alwaysKeep, phonetic, senses, tags, collins, oxford, forms, inflections });
  }
  return entries;
}

/**
 * Shards contain entries keyed by original headword and a surface → headword index.
 * An entry tuple is [IPA, senses, tags, Collins/Oxford flags, extra forms?].
 * A sense with no part of speech is stored as a string.
 */
export function buildShards(entries, rankLimit = MAX_RANK) {
  const shards = Object.fromEntries([...LETTERS].map((letter) => [
    letter, { e: Object.create(null), f: Object.create(null) }
  ]));
  const ranked = entries.filter(({ alwaysKeep, rank }) => alwaysKeep || rank <= rankLimit)
    .sort((a, b) => a.rank - b.rank);

  for (const { word, phonetic, senses, tags, collins, oxford, forms, inflections } of ranked) {
    const shard = shards[word[0].toLowerCase()];
    if (Object.hasOwn(shard.e, word)) throw new Error(`Duplicate ECDICT headword: ${word}`);
    const packed = [phonetic, senses.map(({ pos, meaning }) => pos ? [pos, meaning] : meaning), tags,
      collins + (oxford ? 8 : 0)];
    if (forms.length) packed.push(forms);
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

function encodeDictionary(entries, rankLimit, date, sourceBlob, license) {
  const { shards, entryCount } = buildShards(entries, rankLimit);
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
  files.set('LICENSE-ECDICT.txt', license);
  files.set('meta.json', Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`));
  const totalBytes = [...files.values()].reduce((sum, file) => sum + file.length, 0);
  return { files, entryCount, largestShard, largestBytes, totalBytes, rankLimit };
}

async function main() {
  const cacheDir = fileURLToPath(new URL('.cache/', import.meta.url));
  const outputDir = fileURLToPath(new URL('../public/dict/', import.meta.url));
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
  console.log(`Rank 1–${MAX_RANK}: ${baseline.entryCount} entries, ${baseline.totalBytes} bytes, largest ${baseline.largestShard} ${baseline.largestBytes} bytes`);
  console.log(`Published rank 1–${dictionary.rankLimit}: ${dictionary.entryCount} entries, ${dictionary.totalBytes} bytes, largest ${dictionary.largestShard} ${dictionary.largestBytes} bytes`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}

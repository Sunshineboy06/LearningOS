// Run after build-dict.mjs. Only uses its local source and the published shards.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEntries } from './build-dict.mjs';

function repoRoot() {
  try {
    return fileURLToPath(new URL('..', import.meta.url));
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
const TAGS = ['zk', 'gk', 'cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre'];

export function parseWordIndexArgs(argv = process.argv.slice(2)) {
  let dictDir = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out-dir' || arg === '--dict-dir') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a path`);
      dictDir = resolve(value);
      i++;
    } else if (arg.startsWith('--out-dir=') || arg.startsWith('--dict-dir=')) {
      const value = arg.slice(arg.indexOf('=') + 1);
      if (!value) throw new Error(`${arg} requires a path`);
      dictDir = resolve(value);
    } else {
      throw new Error(`Unknown build-word-index option: ${arg}`);
    }
  }
  return { dictDir };
}

export async function buildWordIndex({
  dictDir,
  cachePath = resolve(repoRoot(), 'scripts/.cache/ecdict.csv')
} = {}) {
  const targetDir = resolve(dictDir ?? resolve(repoRoot(), 'public/dict'));
  const ranked = new Map(readEntries(await readFile(cachePath, 'utf8'))
    .map((entry) => [entry.word, entry.rank]));
  const rows = [];
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    const { e } = JSON.parse(await readFile(resolve(targetDir, `${letter}.json`), 'utf8'));
    for (const [word, [, , exams, flags]] of Object.entries(e)) {
      if (!ranked.has(word)) throw new Error('Missing ECDICT source for ' + word);
      const mask = TAGS.reduce((n, tag, i) => (exams.includes(tag) ? n | (1 << i) : n), 0);
      rows.push({ word, mask, rank: ranked.get(word), stars: flags & 7 });
    }
  }
  rows.sort((a, b) => a.rank - b.rank || b.stars - a.stars || (a.word < b.word ? -1 : 1));
  const index = [TAGS.join(','), ...rows.map((r) => r.word + ' ' + r.mask)].join('\n');
  await writeFile(resolve(targetDir, 'ranked.txt'), index);
  return { rows: rows.length, bytes: Buffer.byteLength(index) };
}

if (isCli()) {
  const { dictDir } = parseWordIndexArgs();
  const info = await buildWordIndex({ dictDir });
  console.log(info.rows, 'headwords,', info.bytes, 'bytes');
}

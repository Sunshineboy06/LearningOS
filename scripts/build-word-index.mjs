// Run after build-dict.mjs. Only uses its local source and the published shards.
import { readFile, writeFile } from 'node:fs/promises';
import { readEntries } from './build-dict.mjs';
const root = new URL('../public/dict/', import.meta.url);
const tags = ['zk','gk','cet4','cet6','ky','toefl','ielts','gre'];
const ranked = new Map(readEntries(await readFile(new URL('.cache/ecdict.csv', import.meta.url), 'utf8'))
  .map(entry => [entry.word, entry.rank]));
const rows = [];
for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
  const {e} = JSON.parse(await readFile(new URL(letter + '.json', root), 'utf8'));
  for (const [word, [, , exams, flags]] of Object.entries(e)) {
    if (!ranked.has(word)) throw new Error('Missing ECDICT source for ' + word);
    const mask = tags.reduce((n, tag, i) => exams.includes(tag) ? n | (1 << i) : n, 0);
    rows.push({ word, mask, rank: ranked.get(word), stars: flags & 7 });
  }
}
rows.sort((a,b) => a.rank - b.rank || b.stars - a.stars || (a.word < b.word ? -1 : 1));
const index = [tags.join(','), ...rows.map(r => r.word + ' ' + r.mask)].join('\n');
await writeFile(new URL('ranked.txt', root), index);
console.log(rows.length, 'headwords,', Buffer.byteLength(index), 'bytes');

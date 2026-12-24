// Dump raw ECDICT CSV rows for given words plus current generated entries (base+ext).
import fs from 'node:fs';
import path from 'node:path';
import { parseCsv } from '../../../../scripts/build-dict.mjs';

const root = process.cwd();
const words = new Set(process.argv.slice(2));
const csv = fs.readFileSync(path.join(root, 'scripts/.cache/ecdict.csv'), 'utf8');
const rows = parseCsv(csv);
const header = rows.next().value;
const idx = Object.fromEntries(header.map((h, i) => [h, i]));
const raw = {};
for (const row of rows) {
  const w = row[idx.word];
  if (words.has(w) || words.has(w.toLowerCase())) {
    raw[w] = {
      word: w,
      phonetic: row[idx.phonetic],
      definition: row[idx.definition],
      translation: row[idx.translation],
      tag: row[idx.tag],
      bnc: row[idx.bnc],
      frq: row[idx.frq],
      collins: row[idx.collins],
      oxford: row[idx.oxford],
      exchange: row[idx.exchange]
    };
  }
}
console.log(JSON.stringify(raw, null, 2));

import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.cwd(), 'public/dict');
let entries = 0;
let stringSenseEntries = 0;
let danglingEn = 0;
let oddQuotes = 0;
let emptyEnPos = 0;
let emptyPos = 0;
let badCollocPos = 0;
const examples = { stringSense: [], danglingEn: [], oddQuotes: [], emptyPos: [], badCollocPos: [] };
const add = (bucket, value) => { if (examples[bucket].length < 15) examples[bucket].push(value); };

for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dir, `${ch}.json`), 'utf8'));
  const map = obj.e && typeof obj.e === 'object' ? obj.e : obj;
  for (const [word, packed] of Object.entries(map)) {
    entries++;
    const senses = packed[1] ?? [];
    const en = packed[5] ?? [];
    if (senses.some((s) => typeof s === 'string')) {
      stringSenseEntries++;
      add('stringSense', { word, senses });
    }
    if (senses.some((s) => Array.isArray(s) && s[0] === '' && !String(s[1] ?? '').startsWith('['))) {
      emptyPos++;
      add('emptyPos', { word, senses });
    }
    for (const s of en) {
      const pos = Array.isArray(s) ? String(s[0] ?? '') : '';
      const meaning = Array.isArray(s) ? String(s[1] ?? '') : String(s ?? '');
      if (!pos) emptyEnPos++;
      if (/[;:,]\s*$/.test(meaning.trim())) { danglingEn++; add('danglingEn', { word, s }); }
      const quotes = (meaning.match(/"/g) ?? []).length;
      if (quotes % 2 === 1) { oddQuotes++; add('oddQuotes', { word, s }); }
    }
  }
}
const extDir = path.join(dir, 'ext');
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const map = JSON.parse(fs.readFileSync(path.join(extDir, `${ch}.json`), 'utf8'));
  for (const [word, ext] of Object.entries(map)) {
    for (const c of ext.collocations ?? []) {
      if (c.pos === 'v.' && /(?:overwhelming|organized|enriching|interesting|exciting|surprising|shocking|convincing|disappointing|frightening|encouraging|inspiring|confusing|amazing|boring|tiring|worrying|satisfying)\b/i.test(c.phrase)) {
        badCollocPos++;
        add('badCollocPos', { word, c });
      }
    }
  }
}
const summary = { entries, stringSenseEntries, danglingEn, oddQuotes, emptyEnPos, emptyPos, badCollocPos, examples };
fs.writeFileSync(path.join(process.cwd(), 'docs/reports/personal-agent-234-acceptance-r5/dict/structure-scan-r4.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ entries, stringSenseEntries, danglingEn, oddQuotes, emptyEnPos, emptyPos, badCollocPos }));
for (const [k, v] of Object.entries(examples)) if (v.length) console.log(k, JSON.stringify(v.slice(0, 5)));

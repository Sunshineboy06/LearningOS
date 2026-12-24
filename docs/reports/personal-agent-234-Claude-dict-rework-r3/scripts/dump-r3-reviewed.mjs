import fs from 'node:fs';
import path from 'node:path';
const mod = await import('../../../../scripts/dict-learner/r3-rework.mjs');
const { r3ReviewedWords, r3Definitions, r3EnSenses } = mod;
const dir = path.join(process.cwd(), 'public/dict');
const map = new Map(); const folded = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dir, `${ch}.json`), 'utf8'));
  const e = obj.e && typeof obj.e === 'object' ? obj.e : obj;
  for (const [k, v] of Object.entries(e)) {
    map.set(k, v);
    const l = k.toLowerCase();
    if (!folded.has(l) || k === l) folded.set(l, k);
  }
}
const get = (w) => map.get(w) ?? map.get(folded.get(w.toLowerCase()));
const unpack = (raw) => (raw ?? []).map((s) => (Array.isArray(s) ? [String(s[0] ?? ''), String(s[1] ?? '')] : ['', String(s ?? '')]));
const out = [];
let idx = 0;
for (const [word, info] of Object.entries(r3ReviewedWords)) {
  idx++;
  const e = get(word);
  const zh = unpack(e?.[1]).map(([p, m]) => `${p} ${m}`).join(' | ');
  const en = unpack(e?.[5]).map(([p, m]) => `${p} ${m}`).join(' | ');
  const tag = r3Definitions[word] || r3Definitions[word.toUpperCase()] ? 'DEF' : '';
  const tag2 = r3EnSenses[word] || r3EnSenses[word.toUpperCase()] ? 'EN' : '';
  out.push(`${idx}. ${word} [${tag}${tag2 ? '+' + tag2 : ''}] ${info.conclusion.slice(0, 70)}`);
  out.push(`   ZH: ${zh.slice(0, 150)}`);
  out.push(`   EN: ${en.slice(0, 170)}`);
}
fs.writeFileSync(path.join(process.cwd(), 'docs/reports/personal-agent-234-Claude-dict-rework-r3/logs/r3-reviewed-150.txt'), out.join('\n') + '\n');
console.log('written', idx);
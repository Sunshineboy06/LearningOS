import fs from 'node:fs';
import path from 'node:path';

const baseDir = path.join(process.cwd(), 'public/dict');
const base = new Map();
const ext = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const b = JSON.parse(fs.readFileSync(path.join(baseDir, `${ch}.json`), 'utf8'));
  const be = b.e && typeof b.e === 'object' ? b.e : b;
  for (const [k, v] of Object.entries(be)) base.set(k, v);
  const e = JSON.parse(fs.readFileSync(path.join(baseDir, 'ext', `${ch}.json`), 'utf8'));
  for (const [k, v] of Object.entries(e)) ext.set(k, v);
}
const words = ['harder', 'deck', 'execute', 'fatal', 'incidence', 'essential', 'manifest', 'next', 'normally', 'enclose', 'identical', 'corps', 'grim', 'organize', 'prospect', 'don', 'overtake', 'boast', 'floor'];
const lines = [];
for (const w of words) {
  const key = [...base.keys()].find((k) => k.toLowerCase() === w.toLowerCase());
  const b = key ? base.get(key) : null;
  lines.push(`\n=== ${w} (${key ?? 'MISSING'}) ===`);
  if (b) {
    lines.push('senses: ' + JSON.stringify(b[1]));
    lines.push('enSenses: ' + JSON.stringify(b[5]));
  }
}
lines.push('\n=== collocation pos audit ===');
for (const [k, v] of ext) {
  for (const c of v.collocations ?? []) {
    if (/organized|enriching|overwhelming/i.test(c.phrase)) lines.push(`${k}: ${JSON.stringify(c)}`);
  }
}
fs.writeFileSync(path.join(process.cwd(), 'docs/reports/personal-agent-234-acceptance-r3/dict/fixed-words.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
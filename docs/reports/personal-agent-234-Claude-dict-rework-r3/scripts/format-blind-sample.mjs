// Formats a blind sample into a compact human-reviewable text file (kept inside the
// evidence folder; does not touch acceptance-r3 evidence).
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.cwd(), 'docs/reports/personal-agent-234-Claude-dict-rework-r3/dict');
const blind = JSON.parse(fs.readFileSync(path.join(dir, 'independent-blind-60.json'), 'utf8'));
const j05 = JSON.parse(fs.readFileSync(path.join(dir, 'independent-j05-36.json'), 'utf8'));
const out = [];
const fmtSenses = (list) => (list ?? []).map((s) => `${s.pos} ${s.meaning}`).join(' || ');
const fmtExt = (ext) => {
  if (!ext) return '';
  const parts = [];
  if (ext.collocations?.length) parts.push('colloc: ' + ext.collocations.map((c) => `${c.phrase}[${c.pos}]=${c.meaning}`).join('; '));
  if (ext.examples?.length) parts.push('ex: ' + ext.examples.map((e) => `${e.en} / ${e.zh} [${e.sensePos}]`).join('; '));
  if (ext.secondarySenses?.length) parts.push('sec: ' + ext.secondarySenses.map((s) => `${s.pos} ${s.meaning}`).join('; '));
  if (ext.anomaly) parts.push('anomaly: ' + JSON.stringify(ext.anomaly));
  return parts.join('\n    ');
};
out.push(`=== BLIND-60 seed=${blind.seed} ===`);
for (const [i, s] of blind.sample.entries()) {
  out.push(`[${i + 1}] ${s.word} (${s.group}) ledger=${s.cLedgerStatus} changed=${s.changedThisRound} inherited=${s.inheritedChanged}`);
  out.push(`  ZH: ${fmtSenses(s.base?.senses)}`);
  out.push(`  EN: ${fmtSenses(s.base?.enSenses)}`);
  const ex = fmtExt(s.ext);
  if (ex) out.push(`  EXT: ${ex}`);
  if (s.cLedgerConclusion) out.push(`  NOTE: ${s.cLedgerConclusion}`);
}
out.push(`\n=== J05-36 seed=${j05.seed} ===`);
for (const [i, s] of j05.sample.entries()) {
  out.push(`[${i + 1}] ${s.book} :: ${s.word}`);
  out.push(`  ZH: ${fmtSenses(s.base?.senses)}`);
  out.push(`  EN: ${fmtSenses(s.base?.enSenses)}`);
  const ex = fmtExt(s.ext);
  if (ex) out.push(`  EXT: ${ex}`);
  if (s.ext?.anomaly) out.push(`  ANOMALY: ${JSON.stringify(s.ext.anomaly)}`);
}
fs.writeFileSync(path.join(process.cwd(), 'docs/reports/personal-agent-234-Claude-dict-rework-r3/logs/blind-review-claude.txt'), out.join('\n') + '\n');
console.log('written', blind.sample.length + j05.sample.length, 'samples');
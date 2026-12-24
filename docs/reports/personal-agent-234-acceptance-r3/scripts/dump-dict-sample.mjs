import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'docs/reports/personal-agent-234-acceptance-r3/dict');
const blind = JSON.parse(fs.readFileSync(path.join(outDir, 'independent-blind-60.json'), 'utf8'));
const j05 = JSON.parse(fs.readFileSync(path.join(outDir, 'independent-j05-36.json'), 'utf8'));
const summary = JSON.parse(fs.readFileSync(path.join(outDir, 'independent-dict-summary.json'), 'utf8'));

const lines = [];
function fmt(x) {
  return JSON.stringify(x);
}
function dumpEntry(label, item) {
  lines.push(`=== ${label} :: ${item.word}${item.book ? ' [' + item.book + ']' : ''}${item.group ? ' [' + item.group + ']' : ''} ===`);
  lines.push(`ledger: status=${item.cLedgerStatus ?? 'n/a'} conclusion=${item.cLedgerConclusion ?? 'n/a'} changedThisRound=${item.changedThisRound ?? 'n/a'}`);
  lines.push(`base: ${fmt(item.base)}`);
  if (item.ext) {
    const e = item.ext;
    lines.push(`ext: collocations=${fmt(e.collocations ?? [])}`);
    lines.push(`examples=${fmt(e.examples ?? [])}`);
    lines.push(`secondarySenses=${fmt(e.secondarySenses ?? [])}`);
    lines.push(`confusables=${fmt(e.confusables ?? [])}`);
    lines.push(`derivations=${fmt(e.derivations ?? [])}`);
    lines.push(`anomaly=${fmt(e.anomaly ?? null)}`);
  } else {
    lines.push('ext: null');
  }
  lines.push('');
}
lines.push('##### FRESH 60-WORD SAMPLE (seed=' + blind.seed + ') #####\n');
for (const item of blind.sample) dumpEntry('BLIND60', item);
lines.push('\n##### FRESH J05 36-WORD SAMPLE (seed=' + j05.seed + ') #####\n');
for (const item of j05.sample) dumpEntry('J05', item);

lines.push('\n##### FIXED / CONTROL WORDS #####\n');
const fixed = ['harder', 'deck', 'execute', 'fatal', 'incidence', 'essential', 'manifest', 'next', 'normally', 'enclose', 'identical', 'corps', 'grim', 'organize', 'prospect', 'don', 'overtake', 'boast', 'floor', 'overwhelming majority', 'highly organized desk', 'culturally enriching experience', 'apprentice', 'tired'];
for (const w of fixed) {
  const c = summary.controlEntries?.[w];
  if (c) {
    lines.push(`=== ${w} (controlEntries) ledger=${c.ledgerStatus ?? 'n/a'} ===`);
    lines.push('base: ' + fmt(c.base));
    lines.push('ext: ' + fmt(c.ext));
    lines.push('');
  }
}
lines.push('##### Q01 COVERAGE #####');
lines.push(fmt(summary.q01));
lines.push('');
lines.push('##### A6 #####');
lines.push(fmt(summary.a6));

fs.writeFileSync(path.join(outDir, 'fresh-sample-review.txt'), lines.join('\n') + '\n', 'utf8');
console.log('wrote', lines.length, 'lines');
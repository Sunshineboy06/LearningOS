import fs from 'node:fs';
import path from 'node:path';

const logsDir = 'docs/reports/personal-agent-234-acceptance-r5/logs';
console.log('=== Phase 1 Regression Logs ===');
let total = 0;
for (const f of [
  'phase1-probe.log',
  'phase1-intent.log',
  'phase1-context.log',
  'phase1-scope.log',
  'phase1-scope2.log',
  'phase1-scope3.log',
  'phase1-pdf.log',
]) {
  const txt = fs.readFileSync(path.join(logsDir, f), 'utf8').replace(/\x1b\[[0-9;]*m/g, '');
  const tf = txt.match(/Test Files\s+[^\r\n]+/g) || [];
  const ts = txt.match(/^\s*Tests\s+[^\r\n]+/gm) || [];
  const tail = txt.trim().split(/\r?\n/).slice(-6).join(' || ');
  console.log(f, '=> TF:', tf.at(-1), '| T:', ts.at(-1));
  if (!ts.length) console.log('  TAIL:', tail);
  const m = (ts.at(-1) || '').match(/(\d+)\s+passed/);
  if (m) total += Number(m[1]);
}
console.log('SUM passed:', total);

console.log('\n=== Build Secret Scan Check (dist-beta) ===');
const scanLog = fs.readFileSync(path.join(logsDir, 'build-secret-scan.log'), 'utf8');
console.log(scanLog.trim());

const betaAssets = path.join(process.env.TEMP, 'lo-accept-234-r5', 'dist-beta', 'assets');
const idxFile = fs.readdirSync(betaAssets).find((x) => x.startsWith('index-') && x.endsWith('.js'));
const code = fs.readFileSync(path.join(betaAssets, idxFile), 'utf8');
const patterns = [
  ['sk_dash_20', /\bsk-[A-Za-z0-9_-]{20,}/g],
  ['sk_ci_12', /\bsk[-_][A-Za-z0-9_-]{12,}/gi],
  ['sk_any', /sk-[A-Za-z0-9_-]{8,}/gi],
];
for (const [label, re] of patterns) {
  let m;
  let count = 0;
  while ((m = re.exec(code)) !== null) {
    count++;
    const masked = m[0].slice(0, 6) + '***(' + m[0].length + ')';
    const ctx = code
      .slice(Math.max(0, m.index - 80), Math.min(code.length, m.index + m[0].length + 80))
      .replace(m[0], masked);
    console.log(`[${label}] #${count} ${masked} CTX: ${ctx}`);
    if (count >= 10) break;
  }
  if (!count) console.log(`[${label}] 0 matches`);
}

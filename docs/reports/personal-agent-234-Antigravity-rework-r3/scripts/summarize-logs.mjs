import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const logDir = resolve(process.cwd(), 'docs/reports/personal-agent-234-Antigravity-rework-r3/logs');
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

const files = readdirSync(logDir)
  .filter((f) => /^(phase1-|r3-fresh|r2-audit-confirm|r2-extra|independent-adversarial|agent-tests|check|build|test)/.test(f))
  .sort();

for (const f of files) {
  const txt = stripAnsi(readFileSync(join(logDir, f), 'utf8'));
  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const picks = lines.filter((l) =>
    /^(Test Files|Tests|Errors|Duration|svelte-check found|✓ built in|✓ \d+ modules transformed|FAIL\s+)/.test(l)
  );
  console.log(`=== ${f} ===`);
  for (const p of picks) console.log('  ' + p);
}

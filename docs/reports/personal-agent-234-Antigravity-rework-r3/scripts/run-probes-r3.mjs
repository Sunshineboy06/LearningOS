import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = process.cwd();
const base = resolve(root, 'docs/reports/personal-agent-234-Antigravity-rework-r3');
const logDir = join(base, 'logs');
mkdirSync(logDir, { recursive: true });

const vitestBin = resolve(root, 'node_modules/vitest/vitest.mjs');

const runs = [
  ['r3-fresh', join(base, 'scripts/r3-fresh.config.mjs'), 'r3-fresh.log'],
  ['r2-audit-confirm', join(base, 'scripts/r2-audit-confirm.config.mjs'), 'r2-audit-confirm.log'],
  ['r2-extra', join(base, 'scripts/r2-extra.config.mjs'), 'r2-extra.log'],
  ['independent-adversarial', join(base, 'scripts/independent.config.mjs'), 'independent-adversarial.log'],
  ['phase1-probe', resolve(root, 'docs/reports/personal-agent-Codex/probe.config.mjs'), 'phase1-probe.log'],
  ['phase1-intent', resolve(root, 'docs/reports/personal-agent-retest-Codex/intent.config.mjs'), 'phase1-intent.log'],
  ['phase1-context', resolve(root, 'docs/reports/personal-agent-retest2-Codex/context.config.mjs'), 'phase1-context.log'],
  ['phase1-scope', resolve(root, 'docs/reports/personal-agent-retest3-Codex/scope.config.mjs'), 'phase1-scope.log'],
  ['phase1-scope2', resolve(root, 'docs/reports/personal-agent-retest4-Codex/scope2.config.mjs'), 'phase1-scope2.log'],
  ['phase1-scope3', resolve(root, 'docs/reports/personal-agent-retest5-Codex/scope3.config.mjs'), 'phase1-scope3.log'],
  ['phase1-pdf', resolve(root, 'docs/reports/personal-agent-Codex/pdf.config.mjs'), 'phase1-pdf.log']
];

const summary = [];
for (const [name, configPath, logFile] of runs) {
  const res = spawnSync(process.execPath, [vitestBin, 'run', '--config', configPath], {
    cwd: root,
    encoding: 'utf8'
  });
  const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
  writeFileSync(join(logDir, logFile), out, 'utf8');
  const testsLine = out.split(/\r?\n/).find((l) => /^\s*Tests\s+/.test(l))?.trim() ?? '';
  summary.push({ name, exitCode: res.status ?? 1, testsLine });
  console.log(`${res.status === 0 ? 'PASS' : 'FAIL'} ${name} (exit=${res.status}) ${testsLine}`);
}

writeFileSync(join(base, 'probes-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
const failed = summary.filter((s) => s.exitCode !== 0);
if (failed.length > 0) {
  console.error(`FAILED SUITES: ${failed.map((f) => f.name).join(', ')}`);
  process.exit(1);
}

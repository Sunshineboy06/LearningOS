import { execSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const run = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();
const outPath = resolve('docs/reports/personal-agent-234-Antigravity-rework-r2/baseline-git.txt');
const owned = [
  ...readdirSync('src/lib/agent').sort().map((f) => `src/lib/agent/${f}`),
  'src/lib/chat-store.ts',
  'src/lib/evidence.ts',
  'src/lib/ai.ts',
  'scripts/agent-eval.mjs'
];
const content = [
  '=== HEAD ===',
  run('git rev-parse HEAD'),
  '',
  '=== STATUS ===',
  run('git status --short'),
  '',
  '=== DIFF STAT ===',
  run('git diff --stat'),
  '',
  '=== OWNED FILES ===',
  ...owned
].join('\n') + '\n';
writeFileSync(outPath, content, 'utf8');
console.log('WROTE', outPath, content.length, 'bytes');

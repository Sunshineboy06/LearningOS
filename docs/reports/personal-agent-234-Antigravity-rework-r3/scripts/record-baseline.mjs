import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = process.cwd();
const outPath = resolve(root, 'docs/reports/personal-agent-234-Antigravity-rework-r3/baseline-git.txt');
mkdirSync(dirname(outPath), { recursive: true });
mkdirSync(resolve(root, 'docs/reports/personal-agent-234-Antigravity-rework-r3/logs'), { recursive: true });

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd();
}

const ownedFiles = [
  'src/lib/agent/authz.ts',
  'src/lib/agent/policy.ts',
  'src/lib/agent/registry.ts',
  'src/lib/agent/runner.ts',
  'src/lib/agent/tools.ts',
  'src/lib/agent/idempotency.ts',
  'src/lib/agent/capabilities.ts',
  'src/lib/agent/eval.ts',
  'src/lib/agent/eval-runner.ts',
  'src/lib/agent/agent.test.ts',
  'src/lib/agent/agent-phase234.test.ts',
  'src/lib/agent/rework-r2.test.ts',
  'src/lib/chat-store.ts',
  'src/lib/evidence.ts',
  'src/lib/ai.ts',
  'scripts/agent-eval.mjs'
];

const fileLines = ownedFiles.map((rel) => {
  try {
    const st = statSync(resolve(root, rel));
    return `${rel}\tsize=${st.size}\tmtime=${st.mtime.toISOString()}`;
  } catch {
    return `${rel}\tMISSING`;
  }
});

const content = [
  `# Antigravity R3 Rework Baseline`,
  `recordedAt=${new Date().toISOString()}`,
  ``,
  `## git rev-parse HEAD`,
  git(['rev-parse', 'HEAD']),
  ``,
  `## git status --short`,
  git(['status', '--short']),
  ``,
  `## git diff --stat`,
  git(['diff', '--stat']),
  ``,
  `## Owned files snapshot`,
  ...fileLines,
  ``
].join('\n');

writeFileSync(outPath, content, 'utf8');
console.log(`Baseline written to ${outPath}`);
console.log(`HEAD=${git(['rev-parse', 'HEAD'])}`);

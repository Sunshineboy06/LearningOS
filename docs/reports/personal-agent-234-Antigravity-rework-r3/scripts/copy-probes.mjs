import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = process.cwd();
const src = resolve(root, 'docs/reports/personal-agent-234-acceptance-r3/scripts');
const dst = resolve(root, 'docs/reports/personal-agent-234-Antigravity-rework-r3/scripts');
mkdirSync(dst, { recursive: true });

const files = [
  'r3-fresh-adversarial.test.ts',
  'r3-fresh.config.mjs',
  'r2-audit-confirm.test.ts',
  'r2-audit-confirm.config.mjs',
  'r2-extra-adversarial.test.ts',
  'r2-extra.config.mjs',
  'independent-adversarial.test.ts',
  'independent.config.mjs'
];

for (const f of files) {
  let content = readFileSync(join(src, f), 'utf8');
  content = content.replaceAll('personal-agent-234-acceptance-r3', 'personal-agent-234-Antigravity-rework-r3');
  writeFileSync(join(dst, f), content, 'utf8');
}
console.log(`COPIED ${files.length} files to ${dst}`);

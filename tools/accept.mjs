// Coordinator acceptance checks for learningosNext. Run: node accept.mjs <repoDir>
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const repo = process.argv[2];
const results = [];
const ok = (name, pass, detail = '') => results.push({ name, pass, detail });
const sh = (cmd) => {
  try {
    return { code: 0, out: execSync(cmd, { cwd: repo, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 << 20 }) };
  } catch (e) {
    return { code: e.status ?? 1, out: (e.stdout ?? '') + (e.stderr ?? '') };
  }
};
const walk = (dir, acc = []) => {
  if (!existsSync(dir)) return acc;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
};
const tail = (s, n = 6) => s.trim().split('\n').slice(-n).join('\n');

// 1. Contract and coordinator-owned files untouched since baseline.
const protectedFiles = ['src/lib/types.ts', 'src/lib/index.ts', 'src/lib/contract.test.ts', 'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'svelte.config.js', 'AGENTS.md', 'docs/BRIEF.md', 'docs/tasks/core-M1.md', 'docs/tasks/ui-M1.md'];
const changed = sh('git diff --name-only HEAD').out.split('\n').filter(Boolean);
const violated = protectedFiles.filter((f) => changed.includes(f));
ok('protected files unchanged', violated.length === 0, violated.join(', '));
ok('git history untouched by agents', sh('git rev-list --count HEAD').out.trim() === process.env.EXPECT_COMMITS, `commits=${sh('git rev-list --count HEAD').out.trim()}`);

// 2. The three gates.
const check = sh('npx svelte-check --tsconfig ./tsconfig.json --fail-on-warnings');
ok('npm run check (0 err, 0 warn)', check.code === 0, tail(check.out, 3));
const test = sh('npx vitest run');
const testCount = test.out.match(/Tests\s+(\d+) passed/);
ok('npm test', test.code === 0, testCount ? `${testCount[1]} tests passed` : tail(test.out, 8));
const build = sh('npx vite build');
ok('npm run build', build.code === 0, build.code ? tail(build.out, 8) : '');

// 3. First-load JS budget: the entry chunk referenced by dist/index.html.
if (build.code === 0) {
  const html = readFileSync(join(repo, 'dist/index.html'), 'utf8');
  const entries = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  const gz = entries.reduce((n, f) => n + gzipSync(readFileSync(join(repo, 'dist', f))).length, 0);
  ok('first-load JS <= 120 kB gzip', gz <= 120 * 1024, `${(gz / 1024).toFixed(1)} kB (${entries.join(', ')})`);
  const lazy = walk(join(repo, 'dist/assets')).filter((f) => f.endsWith('.js') && !entries.some((e) => f.endsWith(e.split('/').pop())));
  ok('pdf.js is a lazy chunk', !entries.some((e) => /pdf/i.test(e)), `lazy chunks: ${lazy.length}`);
}

// 4. Static scans of UI and core source.
const src = walk(join(repo, 'src')).filter((f) => /\.(ts|svelte)$/.test(f) && !f.endsWith('.test.ts'));
const grep = (re) => src.filter((f) => re.test(readFileSync(f, 'utf8'))).map((f) => relative(repo, f));
ok('no {@html} / innerHTML in app code', grep(/\{@html|\.innerHTML\s*=/).length === 0, grep(/\{@html|\.innerHTML\s*=/).join(', '));
ok('no external font/CDN URLs', grep(/fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs/).length === 0, grep(/fonts\.googleapis|cdn\./).join(', '));
const uiFiles = src.filter((f) => !relative(repo, f).startsWith('src' + (process.platform === 'win32' ? '\\' : '/') + 'lib'));
const deep = uiFiles.filter((f) => /from\s+['"][./]*lib\/(?!index)[\w/]+['"]/.test(readFileSync(f, 'utf8'))).map((f) => relative(repo, f));
ok('UI imports core only via src/lib/index.ts', deep.length === 0, deep.join(', '));
ok('UI files exist (views/components)', existsSync(join(repo, 'src/views')) && existsSync(join(repo, 'src/components')));
ok('reduced-motion handled', walk(join(repo, 'src')).some((f) => /prefers-reduced-motion/.test(readFileSync(f, 'utf8'))));
ok('CSS Custom Highlight API used', grep(/CSS\.highlights|new Highlight\(/).length > 0);

// 5. Dictionary output.
const dict = walk(join(repo, 'public/dict')).filter((f) => f.endsWith('.json'));
const sizes = dict.map((f) => statSync(f).size);
const total = sizes.reduce((a, b) => a + b, 0);
ok('dict shards a..z + meta present', dict.length >= 27, `${dict.length} files`);
ok('dict total <= 12 MB, shard <= 1.5 MB', total <= 12 << 20 && Math.max(0, ...sizes) <= 1.5 * (1 << 20), `total ${(total / 1048576).toFixed(2)} MB, max ${(Math.max(0, ...sizes) / 1048576).toFixed(2)} MB`);
if (existsSync(join(repo, 'public/dict/meta.json'))) ok('dict meta', true, readFileSync(join(repo, 'public/dict/meta.json'), 'utf8').slice(0, 200));

// 6. Reports.
for (const r of ['core-M1', 'ui-M1']) ok(`report ${r}`, existsSync(join(repo, `docs/reports/${r}.md`)));

for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  — ${r.detail.replace(/\n/g, ' | ')}` : ''}`);
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed`);

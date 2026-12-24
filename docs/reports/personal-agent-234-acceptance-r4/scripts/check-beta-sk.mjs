import fs from 'node:fs';
import path from 'node:path';
const betaAssets = path.join(process.env.TEMP, 'lo-accept-234-r4', 'dist-beta', 'assets');
const files = fs.readdirSync(betaAssets).filter((x) => x.endsWith('.js'));
console.log('beta js files:', files.filter((x) => x.includes('index')));
for (const f of files) {
  const s = fs.readFileSync(path.join(betaAssets, f), 'utf8');
  if (/sk-[A-Za-z0-9_-]{20,}/.test(s) || /SK-[A-Za-z0-9_-]{20,}/.test(s) || /sk[-_][A-Za-z0-9]{16,}/i.test(s)) {
    console.log('HIT IN:', f, 'len=', s.length);
    for (const m of s.matchAll(/sk[-_][A-Za-z0-9_-]{12,}/gi)) {
      const masked = m[0].slice(0, 6) + '***(' + m[0].length + ')';
      const ctx = s.slice(Math.max(0, m.index - 50), Math.min(s.length, m.index + m[0].length + 50)).replace(m[0], masked);
      console.log('  ', masked, 'CTX:', JSON.stringify(ctx));
    }
  }
}
// Also check what the exact pattern in secret scan was: maybe /sk-[a-zA-Z0-9_-]{20,}/i matching "task-..."?
const target = path.join(betaAssets, 'index-CBpsk0iC.js');
if (fs.existsSync(target)) {
  const s = fs.readFileSync(target, 'utf8');
  console.log('index-CBpsk0iC.js len=', s.length);
  const m = [...s.matchAll(/[a-z0-9]sk-[A-Za-z0-9_-]{12,}/gi)];
  console.log('suffix *sk- matches:', m.length, m.slice(0, 10).map((x) => x[0].slice(0, 24) + '(len=' + x[0].length + ')'));
  const m2 = [...s.matchAll(/sk[-_][A-Za-z0-9_-]{8,}/gi)];
  console.log('any sk[-_]8+ matches:', m2.length, m2.slice(0, 10).map((x) => x[0].slice(0, 8) + '***(' + x[0].length + ')'));
}

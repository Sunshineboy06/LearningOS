import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
let outPath = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out' && args[i + 1]) outPath = args[++i];
  else if (args[i].startsWith('--out=')) outPath = args[i].slice(6);
}
if (!outPath) {
  console.error('Usage: node snapshot.mjs --out <path>');
  process.exit(2);
}

const repo = process.cwd();
const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const roots = [
  'src',
  'src-tauri/src',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
  'src-tauri/tauri.conf.json',
  'src-tauri/tauri.beta.conf.json',
  'src-tauri/capabilities',
  'server',
  'scripts',
  'public/dict',
  'public/sw.js',
  'package.json',
  'package-lock.json',
  'vite.config.ts',
  'tsconfig.json',
  'svelte.config.js',
  'index.html'
];

function walk(entry, files) {
  const full = path.join(repo, entry);
  if (!fs.existsSync(full)) return;
  const st = fs.statSync(full);
  if (st.isFile()) {
    files.push(entry.replaceAll('\\', '/'));
    return;
  }
  if (!st.isDirectory()) return;
  for (const dirent of fs.readdirSync(full, { withFileTypes: true })) {
    const name = dirent.name;
    if (name === 'node_modules' || name === 'target' || name.startsWith('dist')) continue;
    if (/^\.env/i.test(name)) continue;
    if (/\.(key|pem|pfx|p12)$/i.test(name)) continue;
    walk(path.join(entry, name), files);
  }
}

const relFiles = [];
for (const r of roots) walk(r, relFiles);
const uniqueSorted = [...new Set(relFiles)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

const entries = [];
const combinedHash = createHash('sha256');
for (const rel of uniqueSorted) {
  const full = path.join(repo, rel);
  const st = fs.statSync(full);
  const hash = sha256File(full);
  entries.push({ path: rel, bytes: st.size, sha256: hash });
  combinedHash.update(`${rel}\t${st.size}\t${hash}\n`);
}

let head = '';
let gitStatus = '';
let gitDiffStat = '';
try {
  head = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  gitStatus = execSync('git status --short', { encoding: 'utf8' });
  gitDiffStat = execSync('git diff --stat', { encoding: 'utf8' });
} catch (err) {
  console.warn('git command failed:', err.message);
}

const snapshot = {
  generatedAt: new Date().toISOString(),
  head,
  fileCount: entries.length,
  totalBytes: entries.reduce((s, e) => s + e.bytes, 0),
  combinedSha256: combinedHash.digest('hex'),
  gitStatus,
  gitDiffStat,
  files: entries
};

fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  outPath,
  head,
  fileCount: snapshot.fileCount,
  totalBytes: snapshot.totalBytes,
  combinedSha256: snapshot.combinedSha256
}, null, 2));

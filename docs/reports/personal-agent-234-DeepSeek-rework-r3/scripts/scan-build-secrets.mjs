// Scan isolated build outputs for key-shaped strings. Never prints a full match.
import fs from 'node:fs';
import path from 'node:path';

const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  console.error('usage: node scan-build-secrets.mjs <dir> [dir...]');
  process.exit(2);
}
const EV = path.join(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r3');
const patterns = [
  ['sk_key_30plus', /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{27,}/g],
  ['sk_short', /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{12,26}(?![A-Za-z0-9_-])/g],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/gi]
];
const TEXT_RE = /\.(js|mjs|cjs|html|htm|json|css|txt|map|webmanifest|svg|xml)$/i;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
function mask(value) {
  return `${value.slice(0, 3)}***（已脱敏，长度 ${value.length}）`;
}

const report = { generatedAt: new Date().toISOString(), dirs: {} };
let strictHits = 0;
for (const dir of dirs) {
  const root = path.resolve(dir);
  const files = walk(root);
  const scanned = files.filter((f) => TEXT_RE.test(f));
  const hits = [];
  for (const file of scanned) {
    const text = fs.readFileSync(file, 'utf8');
    for (const [label, re] of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        const line = text.slice(0, m.index).split('\n').length;
        hits.push({
          file: path.relative(root, file).replace(/\\/g, '/'),
          line,
          pattern: label,
          masked: mask(m[0])
        });
      }
    }
  }
  const realHits = hits.filter((h) => h.pattern === 'sk_key_30plus');
  strictHits += realHits.length;
  report.dirs[dir] = { exists: fs.existsSync(root), totalFiles: files.length, textFilesScanned: scanned.length, realKeyHits: realHits.length, hits };
  console.log(`${dir}: totalFiles=${files.length} scanned=${scanned.length} realKeyHits=${realHits.length} allPatternHits=${hits.length}`);
  for (const h of hits.slice(0, 30)) console.log(`  ${h.file}:${h.line} [${h.pattern}] ${h.masked}`);
}
fs.mkdirSync(path.join(EV, 'logs'), { recursive: true });
fs.writeFileSync(path.join(EV, 'logs', 'build-secret-scan.json'), `${JSON.stringify(report, null, 2)}\n`);
process.exit(strictHits > 0 ? 1 : 0);
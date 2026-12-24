import fs from 'node:fs';
import path from 'node:path';

const root = path.join(process.env.TEMP, 'lo-r4-rework-deepseek-build');
const patterns = [
  ['sk_dash', /\bsk-[A-Za-z0-9_-]{12,}/g],
  ['sk_any', /sk[-_][A-Za-z0-9_-]{12,}/gi],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi]
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const report = {};
for (const name of ['dist-prod', 'dist-beta']) {
  const dir = path.join(root, name);
  const files = walk(dir);
  const hits = [];
  for (const file of files) {
    if (!/\.(js|mjs|html|json|css|txt|map)$/i.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const [label, re] of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        const masked = m[0].slice(0, 3) + '***(' + m[0].length + ')';
        const rel = path.relative(dir, file).replaceAll('\\', '/');
        const ctx = text
          .slice(Math.max(0, m.index - 40), Math.min(text.length, m.index + m[0].length + 40))
          .replaceAll(m[0], '[REDACTED]');
        hits.push({ file: rel, pattern: label, masked, context: ctx });
        if (hits.length > 50) break;
      }
    }
  }
  report[name] = { scanned: files.length, hits };
  console.log(`${name}: scanned=${files.length} files, hits=${hits.length}`);
  for (const h of hits) console.log(`  ${h.file} [${h.pattern}] ${h.masked} CTX=${JSON.stringify(h.context)}`);
}
fs.writeFileSync(path.join(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r4/logs/build-secret-scan.json'), JSON.stringify(report, null, 2) + '\n');
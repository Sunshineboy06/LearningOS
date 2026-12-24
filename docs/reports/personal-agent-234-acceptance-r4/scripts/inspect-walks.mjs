import fs from 'node:fs';
import path from 'node:path';

const base = 'docs/reports/personal-agent-234-acceptance-r4';
for (const dir of ['walk', 'walk-p234', 'walk-coach', 'walk-dict-ui']) {
  const full = path.join(base, dir);
  const files = fs.readdirSync(full).filter((f) => f.endsWith('.mjs')).sort();
  console.log(`\n=== ${dir} (${files.length} mjs) ===`);
  for (const f of files) {
    const txt = fs.readFileSync(path.join(full, f), 'utf8');
    const ports = [...new Set((txt.match(/127\.0\.0\.1:\d+|localhost:\d+|\b5[0-9]{3}\b|\b4173\b/g) || []))];
    const hasLog = txt.includes('LO_FAKE_AI_LOG') || txt.includes('fake-ai');
    const hasEv = txt.includes('EVIDENCE') || txt.includes('personal-agent-234-DeepSeek');
    if (ports.length || hasLog || hasEv) {
      const evLines = txt.split(/\r?\n/).filter((l) => /EVIDENCE|LO_FAKE_AI_LOG|personal-agent-234-DeepSeek|results-/.test(l)).slice(0, 4);
      console.log(`  ${f}: ports=[${ports.join(',')}]`, evLines.length ? evLines : '');
    }
  }
}

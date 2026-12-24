// Controlled inspection helper: prints only the requested headwords' parts of speech,
// Chinese/English lengths and short prefix checks (no full-shard dump).
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.cwd(), 'public/dict');
const map = new Map();
const folded = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dir, `${ch}.json`), 'utf8'));
  const e = obj.e && typeof obj.e === 'object' ? obj.e : obj;
  for (const [k, v] of Object.entries(e)) {
    map.set(k, v);
    const l = k.toLowerCase();
    if (!folded.has(l) || k === l) folded.set(l, k);
  }
}
const get = (w) => map.get(w) ?? map.get(folded.get(w.toLowerCase()));
const unpack = (raw) => (raw ?? []).map((s) => (Array.isArray(s) ? [String(s[0] ?? ''), String(s[1] ?? '')] : ['', String(s ?? '')]));

const mode = process.argv[2] ?? 'summary';
const words = process.argv.slice(3);
if (mode === 'full') {
  for (const w of words) {
    const e = get(w);
    console.log(w, JSON.stringify({ ipa: e?.[0] ?? null, zh: unpack(e?.[1]), en: unpack(e?.[5]) }));
  }
} else if (mode === 'domains') {
  for (const w of words) {
    const e = get(w);
    const zh = unpack(e?.[1]);
    const domains = zh.filter(([, m]) => /^\[/.test(m));
    console.log(w, JSON.stringify({ hasDomain: domains.length > 0, domainTags: domains.map(([p, m]) => (p || '') + ':' + m.slice(0, 12)) }));
  }
} else if (mode === 'brief') {
  for (const w of words) {
    const e = get(w);
    const en = unpack(e?.[5]);
    const zh = unpack(e?.[1]);
    console.log(w, JSON.stringify({
      zhPos: zh.map(([p]) => p || '(domain)'),
      zhLen: zh.map(([, m]) => m.length),
      enPos: en.map(([p]) => p),
      enStartsLowerA: en.map(([, m]) => /^a\s+[a-z]/.test(m)),
      hasDomainZh: zh.some(([, m]) => /^\[/.test(m)),
      zhTextSample: zh.map(([p, m]) => `${p} ${m}`).join(' | ').slice(0, 120),
      enTextSample: en.map(([p, m]) => `${p} ${m}`).join(' | ').slice(0, 140)
    }));
  }
}
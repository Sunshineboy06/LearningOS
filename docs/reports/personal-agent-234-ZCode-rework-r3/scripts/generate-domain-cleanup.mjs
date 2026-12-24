// One-off generator: builds scripts/dict-learner/r3-domain-cleanup.mjs from the
// already-published ordinary senses of reviewed words that still carry a domain row.
// Only headword keys, counts and generated file are produced (no raw entry dump to stdout).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2] ?? process.cwd();
const dictDir = path.join(root, 'public/dict');
const entries = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dictDir, `${ch}.json`), 'utf8'));
  for (const [k, v] of Object.entries(obj.e)) entries.set(k, v);
}
const { reviewedWords } = await import(pathToFileURL(path.join(root, 'scripts/dict-learner/content-review.mjs')).href);
const reviewedLower = new Set(Object.keys(reviewedWords).map((k) => k.toLowerCase()));

const KEEP_TERMS = {
  colony: '菌落，菌丛',
  pesticide: '农药',
  consumption: '消耗量',
  critical: '危急的，危象的',
  cord: '索，带',
  monster: '畸胎',
  onset: '发作，起始',
  tribe: '（生物分类）族',
  transformation: '转化',
  prototype: '样机',
  prompt: '提示符',
  record: '录制',
  release: '版本，发布',
  trigger: '触发器，触发',
  margin: '页边距',
  compatible: '兼容的',
  equivalent: '等价的',
  expansion: '扩展',
  address: '寻址',
  dump: '转储',
  odd: '奇校验',
  facilitate: '使便利',
  intervention: '干预',
  irreparable: '不可挽回的',
  legacy: '遗产',
  comprehensive: '全面的',
  objection: '抗议',
  idea: '观念',
  imply: '隐含',
  flaw: '划痕',
  keen: ''
};

const out = {};
for (const [word, packed] of entries) {
  if (!reviewedLower.has(word.toLowerCase())) continue;
  const senses = packed[1] ?? [];
  const ordinary = senses.filter((s) => !/^\[[^\]]+\]/.test(typeof s === 'string' ? s : s[1]));
  const hasDomain = ordinary.length !== senses.length;
  if (!hasDomain || ordinary.length === 0) continue;
  const copied = ordinary.map((s) => (Array.isArray(s) ? [s[0], s[1]] : String(s)));
  const extra = KEEP_TERMS[word];
  if (extra && !copied.some((s) => (Array.isArray(s) ? s[1] : s).includes(extra))) {
    const target = copied.find((s) => Array.isArray(s));
    if (target) target[1] = `${target[1]}；${extra}`;
    else copied[0] = `${copied[0]}；${extra}`;
  }
  out[word] = copied;
}
const keys = Object.keys(out);
const body = [
  '// R3 domain-row cleanup: ordinary learner senses for previously reviewed words whose',
  '// ECDICT domain tags were misattached or redundant. Generated from the reviewed entries;',
  '// no domain-only sense is removed without its ordinary meaning remaining.',
  `export const r3DomainCleanupDefinitions = ${JSON.stringify(out, null, 2)};`,
  ''
].join('\n');
fs.writeFileSync(path.join(root, 'scripts/dict-learner/r3-domain-cleanup.mjs'), body, 'utf8');
console.log(JSON.stringify({ words: keys.length, firstKeysSample: keys.slice(0, 10) }));

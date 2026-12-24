import fs from 'node:fs';
import path from 'node:path';

const mod = await import('../../../../scripts/dict-learner/r3-rework.mjs');
const { r3ReviewedWords, r3Definitions, r3EnSenses } = mod;
const dir = path.join(process.cwd(), 'public/dict');
const map = new Map(); const folded = new Map();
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
const plannedEn = new Set(Object.keys(r3EnSenses));
const plannedZh = new Set(Object.keys(r3Definitions));

const rows = [];
for (const [word, info] of Object.entries(r3ReviewedWords)) {
  const c = info.conclusion ?? '';
  if (c.startsWith('复核通过')) continue;
  const e = get(word);
  const zhText = unpack(e?.[1]).map(([p, m]) => `${p} ${m}`).join(' | ');
  const enText = unpack(e?.[5]).map(([p, m]) => `${p} ${m}`).join(' | ');
  const r3HasZh = plannedZh.has(word) || plannedZh.has(word.toUpperCase());
  const r3HasEn = plannedEn.has(word) || plannedEn.has(word.toUpperCase());
  const actsEn = /(?:英文(?:释义)?(?:补齐|改为|按|去掉|删除|补充|修正|重写|保留|与|中)|补齐.*英文|英文按)/.test(c) && !/英文释义保持一致/.test(c);
  const actsZh = /(?:中文(?:义项|补充|改为)|改为“|整理为|删除误挂|删除错误义项|词性由|保留.*及|中文保留|中文统一|中文对应|补齐全|中文整理)/.test(c);
  const flags = [];
  if (actsEn && !r3HasEn) flags.push('EN_CLAIM_NO_OVERRIDE');
  if (actsZh && !r3HasZh) flags.push('ZH_CLAIM_NO_OVERRIDE');
  if (actsEn && r3HasEn) flags.push('EN_OK');
  if (actsZh && r3HasZh) flags.push('ZH_OK');
  rows.push({ word, flags, conclusion: c.slice(0, 110), zhNow: zhText.slice(0, 100), enNow: enText.slice(0, 110) });
}
console.log(JSON.stringify({
  reviewedKeys: Object.keys(r3ReviewedWords).length,
  checked: rows.length,
  gaps: rows.filter((r) => r.flags.some((f) => f.endsWith('NO_OVERRIDE'))),
  bothOk: rows.filter((r) => r.flags.length && r.flags.every((f) => f.endsWith('OK'))).length
}, null, 2));
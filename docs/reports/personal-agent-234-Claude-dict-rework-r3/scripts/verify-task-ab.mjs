// Independent Task A/B verification (booleans and headwords only; no definition dumps).
import fs from 'node:fs';
import path from 'node:path';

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
const extMap = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dir, 'ext', `${ch}.json`), 'utf8'));
  for (const [k, v] of Object.entries(obj)) extMap.set(k, v);
}
const extFolded = new Map();
for (const k of extMap.keys()) { const l = k.toLowerCase(); if (!extFolded.has(l) || k === l) extFolded.set(l, k); }
const get = (w) => map.get(w) ?? map.get(folded.get(w.toLowerCase()));
const getExt = (w) => extMap.get(w) ?? extMap.get(extFolded.get(w.toLowerCase()));
const unpack = (raw) => (raw ?? []).map((s) => (Array.isArray(s) ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') } : { pos: '', meaning: String(s ?? '') }));
const zh = (w) => unpack(get(w)?.[1]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
const en = (w) => unpack(get(w)?.[5]);
const enText = (w) => en(w).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
const extText = (w, k) => JSON.stringify(getExt(w)?.[k] ?? []);

const ALLOW = ["ain't", 'buzzsaw', "can't", "I'd", "I'm", 'litho', 'OE', "won't"];
let poslessLowerACount = 0;
const poslessLowerAWords = [];
let emptyEnPos = 0;
for (const [word, packed] of map) {
  for (const s of unpack(packed[5])) {
    if (!s.pos) {
      emptyEnPos++;
      if (/^a\s+[a-z]/.test(s.meaning.trim())) {
        poslessLowerACount++;
        poslessLowerAWords.push(word);
      }
    }
  }
}
const bareALeakCount = poslessLowerAWords.filter((w) => !ALLOW.includes(w)).length;

const checks = {
  unrecordedFixed: en('unrecorded').length > 0 && en('unrecorded').every((s) => s.pos === 'adj.' && !/^a\s+[a-z]/.test(s.meaning)),
  unalienableFixed: en('unalienable').length > 0 && en('unalienable').every((s) => s.pos === 'adj.' && !/^a\s+[a-z]/.test(s.meaning)),
  unsaleableFixed: en('unsaleable').length > 0 && en('unsaleable').every((s) => s.pos === 'adj.' && !/^a\s+[a-z]/.test(s.meaning)),
  unseeableFixed: en('unseeable').length > 0 && en('unseeable').every((s) => s.pos === 'adj.' && !/^a\s+[a-z]/.test(s.meaning)),
  legalEightPreserved: ALLOW.every((w) => {
    const list = en(w);
    return list.length > 0 && list[0].pos === '' && /^[Aa]\s/.test(list[0].meaning);
  }),
  ethical: !/民族|\[医\]/.test(zh('ethical')) && /伦理|道德/.test(zh('ethical')),
  ounce: !/雪豹|Г|\[医\]/.test(zh('ounce')) && /盎司/.test(zh('ounce')),
  append: !/DOS|程序执行时/.test(zh('append')) && /附加|增补/.test(zh('append')),
  donkey: /domesticated|animal|ass|equine|donkey/i.test(enText('donkey')) && /驴/.test(zh('donkey')),
  charm: /attract|charm|allure|pleas/i.test(enText('charm')) && /吸引力|魅力/.test(zh('charm')),
  overall: en('overall').some((s) => s.pos === 'adj.') && en('overall').some((s) => s.pos === 'adv.') && /总体|全面/.test(zh('overall')),
  lump: en('lump').some((s) => s.pos === 'n.') && en('lump').some((s) => s.pos === 'v.'),
  stir: en('stir').some((s) => s.pos === 'v.') && en('stir').some((s) => s.pos === 'n.'),
  curb: enText('curb').includes('restrain or check') && /控制|抑制/.test(zh('curb')),
  damp: en('damp').some((s) => s.pos === 'adj.') && /潮湿/.test(zh('damp')),
  everybody: en('everybody')[0]?.pos === 'pron.' && /^pron\./.test(zh('everybody')),
  corruption: !/论误|\[计\]/.test(zh('corruption')) && /腐败|贪污/.test(zh('corruption')),
  decent: /像样|得体|正派|体面/.test(zh('decent')),
  canvas: !/\[化\]/.test(zh('canvas')),
  illustration: !/\[化\]/.test(zh('illustration')),
  vehicle: !/\[化\]|漆料/.test(zh('vehicle')),
  container: !/\[化\]/.test(zh('container')),
  // R2 regressions
  justify: !/难辞其咎/.test(extText('justify', 'collocations')) && /证明其合理|说不过去/.test(extText('justify', 'collocations')),
  instance: !/^n\. 建议/.test(zh('instance')) && /例子|实例/.test(zh('instance')) && !/第一时间/.test(extText('instance', 'collocations')),
  bother: !/迷惑/.test(zh('bother')) && /费心/.test(zh('bother')),
  safer: en('safer')[0]?.pos === 'adj.' && !/^a /.test(en('safer')[0]?.meaning ?? '') && /safer option/.test(extText('safer', 'collocations')),
  prospect: !/vi\. [^|]*有前途/.test(zh('prospect')),
  boast: /possess|have/.test(enText('boast')) && en('boast').length >= 2,
  awful: /糟糕|极坏/.test(zh('awful')) && !/^adj\. 可怕的，庄严/.test(zh('awful')),
  coincide: /同时发生/.test(zh('coincide')),
  devastate: /震惊|崩溃/.test(zh('devastate')),
  juncture: /关头|时刻/.test(zh('juncture')),
  somehow: /某种方式/.test(zh('somehow')),
  circular: /传单|通告|广告页/.test(zh('circular')),
  marital: !/丈夫/.test(zh('marital')),
  whistle: !/啸啸/.test(zh('whistle')),
  // Claude follow-up
  accordEnVerb: en('accord').some((s) => s.pos === 'v.') && /give or grant/i.test(enText('accord')),
  imageEnVisual: /visual representation/i.test(enText('image')),
  priorEnAdj: en('prior').some((s) => s.pos === 'adj.') && /earlier/i.test(enText('prior')),
  virtualEnComputer: /computer/i.test(enText('virtual')),
  palmEnTree: /palm tree/i.test(enText('palm')),
  novelEnAdj: en('novel').some((s) => s.pos === 'adj.') && /new and unusual/i.test(enText('novel')),
  trickEnFixed: !/period of work or duty/i.test(enText('trick')) && /deceive|knack|feat|skill/i.test(enText('trick')),
  underlyingFixed: /潜在/.test(zh('underlying')) && /fundamental/i.test(enText('underlying')),
  attachNoGarbage: !/挂接服务器命令/.test(zh('attach'))
};

const out = {
  generatedAt: new Date().toISOString(),
  emptyEnPos,
  poslessLowerACount,
  bareALeakCount,
  bareALeakRegex: 'posless EN sense matching /^a\\s+[a-z]/ outside the 8-item allowlist',
  poslessLowerAWords,
  checks,
  checksAllPass: Object.values(checks).every(Boolean),
  failedChecks: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k)
};
const outFile = path.join(process.cwd(), 'docs/reports/personal-agent-234-Claude-dict-rework-r3/dict/task-ab-checks.json');
fs.writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ emptyEnPos, poslessLowerACount, bareALeakCount, checksAllPass: out.checksAllPass, failedChecks: out.failedChecks, checkCount: Object.keys(checks).length }, null, 2));
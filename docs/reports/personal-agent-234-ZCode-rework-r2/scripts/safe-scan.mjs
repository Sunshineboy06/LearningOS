// Safe dictionary verifier: outputs ONLY counts, hashes and pass/fail booleans.
// Never prints definitions, senses, examples or headwords from the dictionary.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.argv[2];
const outFile = process.argv[3];
const dictDir = path.join(root, 'public/dict');
const extDir = path.join(dictDir, 'ext');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const hashId = (s) => sha256(String(s)).slice(0, 10);

const entries = new Map();
const folded = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(dictDir, `${ch}.json`), 'utf8'));
  const map = obj.e && typeof obj.e === 'object' ? obj.e : obj;
  for (const [k, v] of Object.entries(map)) {
    entries.set(k, v);
    const lower = k.toLowerCase();
    if (!folded.has(lower) || k === lower) folded.set(lower, k);
  }
}
const get = (w) => entries.get(w) ?? entries.get(folded.get(w.toLowerCase()));
const extMap = new Map();
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const obj = JSON.parse(fs.readFileSync(path.join(extDir, `${ch}.json`), 'utf8'));
  for (const [k, v] of Object.entries(obj)) extMap.set(k, v);
}
const extGet = (w) => extMap.get(w) ?? extMap.get([...extMap.keys()].find((k) => k.toLowerCase() === w.toLowerCase()));

let danglingEn = 0, oddQuotes = 0, parenIssues = 0, emptyEnPos = 0, seeOnly = 0, seeOnlyEntries = 0;
let bareALeakTotal = 0;
const bareAIds = [];
for (const [word, packed] of entries) {
  let hasSeeOnly = false;
  for (const s of packed[5] ?? []) {
    const pos = Array.isArray(s) ? String(s[0] ?? '') : '';
    const meaning = Array.isArray(s) ? String(s[1] ?? '') : String(s ?? '');
    if (/[,;:]\s*$/.test(meaning.trim())) danglingEn++;
    if ((meaning.match(/"/g) ?? []).length % 2 === 1) oddQuotes++;
    if ((meaning.match(/\(/g) ?? []).length !== (meaning.match(/\)/g) ?? []).length) parenIssues++;
    if (!pos) {
      emptyEnPos++;
      if (/^a\s+(?:free|on|relatively|sad|oblivious|at|worthy|greater|devoid|unable|good|closely|acceptable|given|beyond|morally|in good|bad|having|easy|physically|tastelessly|of very)\b/.test(meaning.trim())) {
        bareALeakTotal++;
        if (bareAIds.length < 30) bareAIds.push(hashId(word));
      }
    }
    if (/^See\s+\S/.test(meaning.trim())) { seeOnly++; hasSeeOnly = true; }
  }
  if (hasSeeOnly) seeOnlyEntries++;
}

// Legacy IPA notation counts (full dictionary).
const ipaPatterns = {
  schwaLong: /əː/, lotLong: /ɒː/, ei: /ei/, ai: /ai/, au: /au/, schwaU: /əu/, ou: /ou/,
  choiceOi: /ɔi/, choiceLotI: /ɒi/, wh: /hw/
};
const ipaLegacy = Object.fromEntries(Object.keys(ipaPatterns).map((k) => [k, 0]));
let modernIpaEntries = 0;
for (const [, packed] of entries) {
  const ipa = String(packed[0] ?? '');
  if (!ipa) continue;
  let legacy = false;
  for (const [k, re] of Object.entries(ipaPatterns)) if (re.test(ipa)) { ipaLegacy[k]++; legacy = true; }
  if (!legacy && /[ɪʊɜ]/.test(ipa)) modernIpaEntries++;
}

// R2-named word checks (booleans only).
const unpack = (raw) => (raw ?? []).map((s) => Array.isArray(s)
  ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
  : { pos: '', meaning: String(s ?? '') });
const sensesText = (w) => unpack(get(w)?.[1]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
const enText = (w) => unpack(get(w)?.[5]).map((s) => s.meaning).join(' | ');
const extText = (w, kind) => JSON.stringify(extGet(w)?.[kind] ?? []);
const checks = {
  justifyNoBadColloc: !/难辞其咎/.test(extText('justify', 'collocations')),
  justifyCollocFixed: /证明其合理|说不过去/.test(extText('justify', 'collocations')),
  instanceFirstNotAdvice: !/^n\. 建议/.test(sensesText('instance')) && /例子|实例/.test(sensesText('instance')),
  instanceCollocFixed: !/第一时间/.test(extText('instance', 'collocations')) && /起初|首先/.test(extText('instance', 'collocations')),
  botherNoConfuse: !/迷惑/.test(sensesText('bother')),
  botherHasTrouble: /费心/.test(sensesText('bother')) && /打扰|麻烦/.test(sensesText('bother')),
  saferEnPos: unpack(get('safer')?.[5])[0]?.pos === 'adj.',
  saferEnNoBareA: !/^a /.test(unpack(get('safer')?.[5])[0]?.meaning ?? ''),
  saferCollocFixed: /safer option/.test(extText('safer', 'collocations')),
  prospectViNoFuture: !/v[i]\. [^|]*有前途/.test(sensesText('prospect')),
  boastEnHasPossess: /possess|have/.test(enText('boast')) && unpack(get('boast')?.[5]).length >= 2,
  awfulCommon: /糟糕|极坏/.test(sensesText('awful')) && !/^adj\. 可怕的，庄严/.test(sensesText('awful')),
  coincideSameTime: /同时发生/.test(sensesText('coincide')),
  devastateShock: /震惊|崩溃/.test(sensesText('devastate')),
  junctureCritical: /关头|时刻/.test(sensesText('juncture')),
  somehowWay: /某种方式/.test(sensesText('somehow')),
  circularNoun: /传单|通告|广告页/.test(sensesText('circular')),
  maritalNoHusband: !/丈夫/.test(sensesText('marital')),
  whistleNoTypo: !/啸啸/.test(sensesText('whistle')),
  lunarNoSilver: !/银的/.test(sensesText('lunar')) && !/\[医\]/.test(sensesText('lunar')),
  productiveNoDomain: !/\[医\]/.test(sensesText('productive')),
  employmentNoAwkward: !/职工招请/.test(sensesText('employment')) && !/\[经\]/.test(sensesText('employment')),
  hijackNoDomain: !/\[法\]/.test(sensesText('hijack')) && !/挡路抢劫/.test(sensesText('hijack')),
  onlineNoDomain: !/\[计\]/.test(sensesText('online')),
  codeNoDomain: !/\[计\]/.test(sensesText('code')),
  currentNoDomain: !/\[计\]/.test(sensesText('current')),
  deviceNoDomain: !/\[计\]/.test(sensesText('device')),
  modeNoDomain: !/\[计\]/.test(sensesText('mode')),
  negativeNoDomain: !/\[计\]/.test(sensesText('negative'))
};

// Hashes / budgets / A6.
const baseMeta = JSON.parse(fs.readFileSync(path.join(dictDir, 'meta.json'), 'utf8'));
const extMeta = JSON.parse(fs.readFileSync(path.join(extDir, 'meta.json'), 'utf8'));
let baseShardBytes = 0, baseMax = 0, baseHashBad = 0;
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const file = `${ch}.json`;
  const buf = fs.readFileSync(path.join(dictDir, file));
  baseShardBytes += buf.length;
  baseMax = Math.max(baseMax, buf.length);
  if (sha256(buf) !== baseMeta.shardHashes?.[file]) baseHashBad++;
}
let extShardBytes = 0, extMax = 0, extHashBad = 0;
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const file = `${ch}.json`;
  const buf = fs.readFileSync(path.join(extDir, file));
  extShardBytes += buf.length;
  extMax = Math.max(extMax, buf.length);
  if (sha256(buf) !== (extMeta.shardHashes?.[ch] ?? extMeta.shardHashes?.[file])) extHashBad++;
}
const metaBytes = fs.statSync(path.join(dictDir, 'meta.json')).size;
const licenseBytes = fs.statSync(path.join(dictDir, 'LICENSE-ECDICT.txt')).size;
const rankedBuf = fs.readFileSync(path.join(dictDir, 'ranked.txt'));
const rankedLines = rankedBuf.toString('utf8').trim().split(/\r?\n/).length - 1;
let totalDerivLinks = 0, nonCurated = 0, danglingTargets = 0;
const hasDeriv = (a, b) => (extGet(a)?.derivations ?? []).some((d) => d.word.toLowerCase() === b.toLowerCase());
for (const [word, ext] of extMap) {
  for (const d of ext.derivations ?? []) {
    totalDerivLinks++;
    if (!String(d.relation ?? '').startsWith('同根派生')) nonCurated++;
    if (!get(d.word)) danglingTargets++;
  }
}
const negativePairs = [['career','care'],['display','play'],['floor','flo'],['tense','intense'],['record','cord'],['present','represent'],['discover','cover'],['income','come'],['mistake','take'],['return','turn'],['understand','stand'],['career','careerism']];
const positivePairs = [['care','careful'],['care','careless'],['produce','product'],['decide','decision'],['judge','judgment'],['intense','intensity'],['intense','intensify']];
const negativeClean = negativePairs.every(([a, b]) => !hasDeriv(a, b) && !hasDeriv(b, a));
const positivePresent = positivePairs.every(([a, b]) => hasDeriv(a, b));
const collocationPos = { bad: 0 };
const wordFamilies = [['overwhelm','overwhelming majority'],['organize','highly organized desk'],['enrich','culturally enriching experience']];
const collocPosOk = wordFamilies.every(([w, p]) => (extGet(w)?.collocations ?? []).some((c) => c.phrase === p && c.pos === 'adj.'));

const report = {
  entries: entries.size,
  structure: { danglingEn, oddQuotes, parenIssues, emptyEnPos, seeOnly, seeOnlyEntries, bareALeakCount: bareALeakTotal, bareALeakCandidates: bareAIds.length, bareALeakSampleHashes: bareAIds.slice(0, 10) },
  ipa: { legacyPatternCounts: ipaLegacy, modernIpaEntries, legacyWordSampleHashes: [] },
  checks,
  checksAllPass: Object.values(checks).every(Boolean),
  meta: {
    buildDate: baseMeta.buildDate,
    rankLimit: baseMeta.rankLimit,
    entryCount: baseMeta.entryCount,
    baseShardBytes,
    baseTotalBytes: baseShardBytes + metaBytes + licenseBytes,
    baseMaxShardBytes: baseMax,
    baseHashBad,
    baseMetaSha256: sha256(fs.readFileSync(path.join(dictDir, 'meta.json'))),
    extVersion: extMeta.version,
    extBuildDate: extMeta.buildDate,
    extEntryCount: extMeta.entryCount,
    extShardBytes,
    extMaxShardBytes: extMax,
    extHashBad,
    rankedLines,
    rankedSha256: sha256(rankedBuf),
    budgetOk: baseShardBytes + metaBytes + licenseBytes <= 12_000_000 && baseMax <= 1_500_000
  },
  a6: { totalDerivLinks, nonCurated, danglingTargets, negativeClean, positivePresent },
  collocPos: { collocPosOk }
};
fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify({
  entries: report.entries,
  danglingEn, oddQuotes, parenIssues, emptyEnPos, seeOnly, seeOnlyEntries,
  bareALeakCandidates: report.structure.bareALeakCandidates,
  ipaLegacy,
  checksAllPass: report.checksAllPass,
  failedChecks: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
  meta: report.meta,
  a6: report.a6,
  collocPosOk
}, null, 2));

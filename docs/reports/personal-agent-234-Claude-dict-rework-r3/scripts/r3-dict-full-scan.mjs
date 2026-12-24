// Independent full-dictionary structural scan for R3 acceptance.
// Emits counts / hashes / booleans only; never prints dictionary definitions.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.cwd();
const dictDir = path.join(root, 'public/dict');
const extDir = path.join(dictDir, 'ext');
const outFile = path.join(root, 'docs/reports/personal-agent-234-Claude-dict-rework-r3/dict/full-scan-claude.json');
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
const extFolded = new Map();
for (const k of extMap.keys()) {
  const lower = k.toLowerCase();
  if (!extFolded.has(lower) || k === lower) extFolded.set(lower, k);
}
const extGet = (w) => extMap.get(w) ?? extMap.get(extFolded.get(w.toLowerCase()));

let danglingEn = 0, oddQuotes = 0, parenIssues = 0, emptyEnPos = 0;
let seeOnlyOccurrences = 0, seeOnlyEntries = 0, pureSeeOnlyEntries = 0;
let poslessArticleStarts = 0;
const articleStartSamples = [];
let emptyEnMeaning = 0, emptyZhMeaning = 0, emptyPosSenses = 0;

let asideStartPosless = 0, asideStartPoslessLower = 0;
const poslessArticleLowerSamples = [];
for (const [word, packed] of entries) {
  const zh = packed[1] ?? [];
  if (Array.isArray(zh)) {
    for (const s of zh) {
      if (Array.isArray(s)) {
        if (!String(s[0] ?? '').trim()) emptyPosSenses++;
        if (!String(s[1] ?? '').trim()) emptyZhMeaning++;
      } else if (!String(s ?? '').trim()) emptyZhMeaning++;
    }
  }
  const en = packed[5] ?? [];
  let hasSee = false;
  let hasSubstantive = false;
  for (const s of en) {
    const pos = Array.isArray(s) ? String(s[0] ?? '') : '';
    const meaning = Array.isArray(s) ? String(s[1] ?? '') : String(s ?? '');
    const trim = meaning.trim();
    if (/[,;:]\s*$/.test(trim)) danglingEn++;
    if ((trim.match(/"/g) ?? []).length % 2 === 1) oddQuotes++;
    if ((trim.match(/\(/g) ?? []).length !== (trim.match(/\)/g) ?? []).length) parenIssues++;
    if (!pos) {
      emptyEnPos++;
      if (/^a\s+[a-z]/i.test(trim)) {
        poslessArticleStarts++;
        if (articleStartSamples.length < 20) articleStartSamples.push(hashId(word));
      }
      if (/^a\s+[a-z]/.test(trim)) {
        asideStartPoslessLower++;
        if (poslessArticleLowerSamples.length < 20) poslessArticleLowerSamples.push(hashId(word));
      }
    }
    if (!pos) {
      asideStartPosless++;
    }
    if (!trim) emptyEnMeaning++;
    if (/^See\s+\S/i.test(trim)) { seeOnlyOccurrences++; hasSee = true; }
    else if (trim) hasSubstantive = true;
  }
  if (hasSee) seeOnlyEntries++;
  if (hasSee && !hasSubstantive) pureSeeOnlyEntries++;
}

const ipaPatterns = {
  schwaLong: /əː/, lotLong: /ɒː/, ei: /ei/, ai: /ai/, au: /au/, schwaU: /əu/,
  ou: /ou/, choiceOi: /ɔi/, choiceLotI: /ɒi/, wh: /hw/
};
const legacy = Object.fromEntries(Object.keys(ipaPatterns).map((k) => [k, 0]));
let withIpa = 0, modernEntries = 0;
for (const [, packed] of entries) {
  const ipa = String(packed[0] ?? '');
  if (!ipa) continue;
  withIpa++;
  let hit = false;
  for (const [k, re] of Object.entries(ipaPatterns)) {
    if (re.test(ipa)) { legacy[k]++; hit = true; }
  }
  if (!hit && /[ɪʊɜ]/.test(ipa)) modernEntries++;
}

// Targeted previously-identified defects (booleans only, no raw strings in output).
const unpack = (raw) => (raw ?? []).map((s) => Array.isArray(s)
  ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
  : { pos: '', meaning: String(s ?? '') });
const zhText = (w) => unpack(get(w)?.[1]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
const enText = (w) => unpack(get(w)?.[5]).map((s) => s.meaning).join(' | ');
const extText = (w, kind) => JSON.stringify(extGet(w)?.[kind] ?? []);
const checks = {
  justifyNoBadColloc: !/难辞其咎/.test(extText('justify', 'collocations')),
  justifyCollocFixed: /证明其合理|说不过去/.test(extText('justify', 'collocations')),
  instanceFirstNotAdvice: !/^n\. 建议/.test(zhText('instance')) && /例子|实例/.test(zhText('instance')),
  instanceCollocFixed: !/第一时间/.test(extText('instance', 'collocations')) && /起初|首先/.test(extText('instance', 'collocations')),
  botherNoConfuse: !/迷惑/.test(zhText('bother')),
  botherHasTrouble: /费心/.test(zhText('bother')) && /打扰|麻烦/.test(zhText('bother')),
  saferEnPos: unpack(get('safer')?.[5])[0]?.pos === 'adj.',
  saferEnNoBareA: !/^a /.test(unpack(get('safer')?.[5])[0]?.meaning ?? ''),
  saferCollocFixed: /safer option/.test(extText('safer', 'collocations')),
  prospectViNoFuture: !/vi\. [^|]*有前途/.test(zhText('prospect')),
  boastEnHasPossess: /possess|have/.test(enText('boast')) && unpack(get('boast')?.[5]).length >= 2,
  awfulCommon: /糟糕|极坏/.test(zhText('awful')) && !/^adj\. 可怕的，庄严/.test(zhText('awful')),
  coincideSameTime: /同时发生/.test(zhText('coincide')),
  devastateShock: /震惊|崩溃/.test(zhText('devastate')),
  junctureCritical: /关头|时刻/.test(zhText('juncture')),
  somehowWay: /某种方式/.test(zhText('somehow')),
  circularNoun: /传单|通告|广告页/.test(zhText('circular')),
  maritalNoHusband: !/丈夫/.test(zhText('marital')),
  whistleNoTypo: !/啸啸/.test(zhText('whistle')),
  lunarNoSilver: !/银的/.test(zhText('lunar')) && !/\[医\]/.test(zhText('lunar')),
  productiveNoDomain: !/\[医\]/.test(zhText('productive')),
  employmentNoAwkward: !/职工招请/.test(zhText('employment')) && !/\[经\]/.test(zhText('employment')),
  hijackNoDomain: !/\[法\]/.test(zhText('hijack')) && !/挡路抢劫/.test(zhText('hijack')),
  onlineNoDomain: !/\[计\]/.test(zhText('online')),
  codeNoDomain: !/\[计\]/.test(zhText('code')),
  currentNoDomain: !/\[计\]/.test(zhText('current')),
  deviceNoDomain: !/\[计\]/.test(zhText('device')),
  modeNoDomain: !/\[计\]/.test(zhText('mode')),
  negativeNoDomain: !/\[计\]/.test(zhText('negative')),
  collocPosOk: [['overwhelm', 'overwhelming majority'], ['organize', 'highly organized desk'], ['enrich', 'culturally enriching experience']]
    .every(([w, p]) => (extGet(w)?.collocations ?? []).some((c) => c.phrase === p && c.pos === 'adj.'))
};

const baseMeta = JSON.parse(fs.readFileSync(path.join(dictDir, 'meta.json'), 'utf8'));
const extMeta = JSON.parse(fs.readFileSync(path.join(extDir, 'meta.json'), 'utf8'));
let baseShardBytes = 0, baseMax = 0, baseHashBad = 0;
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const buf = fs.readFileSync(path.join(dictDir, `${ch}.json`));
  baseShardBytes += buf.length;
  baseMax = Math.max(baseMax, buf.length);
  if (sha256(buf) !== baseMeta.shardHashes?.[`${ch}.json`]) baseHashBad++;
}
let extShardBytes = 0, extMax = 0, extHashBad = 0;
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  const buf = fs.readFileSync(path.join(extDir, `${ch}.json`));
  extShardBytes += buf.length;
  extMax = Math.max(extMax, buf.length);
  if (sha256(buf) !== (extMeta.shardHashes?.[ch] ?? extMeta.shardHashes?.[`${ch}.json`])) extHashBad++;
}
const metaBytes = fs.statSync(path.join(dictDir, 'meta.json')).size;
const licenseBytes = fs.statSync(path.join(dictDir, 'LICENSE-ECDICT.txt')).size;
const rankedBuf = fs.readFileSync(path.join(dictDir, 'ranked.txt'));
const rankedLines = rankedBuf.toString('utf8').trim().split(/\r?\n/).length - 1;

let totalDerivLinks = 0, nonCurated = 0, danglingTargets = 0;
for (const [word, ext] of extMap) {
  for (const d of ext.derivations ?? []) {
    totalDerivLinks++;
    if (!String(d.relation ?? '').startsWith('同根派生')) nonCurated++;
    if (!get(d.word)) danglingTargets++;
  }
}
const negativePairs = [['career','care'],['display','play'],['floor','flo'],['tense','intense'],['record','cord'],['present','represent'],['discover','cover'],['income','come'],['mistake','take'],['return','turn'],['understand','stand'],['career','careerism']];
const positivePairs = [['care','careful'],['care','careless'],['produce','product'],['decide','decision'],['judge','judgment'],['intense','intensity'],['intense','intensify']];
const hasDeriv = (a, b) => (extGet(a)?.derivations ?? []).some((d) => d.word.toLowerCase() === b.toLowerCase());
const negativeClean = negativePairs.every(([a, b]) => !hasDeriv(a, b) && !hasDeriv(b, a));
const positivePresent = positivePairs.every(([a, b]) => hasDeriv(a, b));

const report = {
  generatedAt: new Date().toISOString(),
  entries: entries.size,
  structure: {
    danglingEn, oddQuotes, parenIssues, emptyEnPos, emptyEnMeaning, emptyZhMeaning, emptyPosSenses,
    seeOnlyOccurrences, seeOnlyEntries, pureSeeOnlyEntries,
    poslessArticleStarts, articleStartSampleHashes: articleStartSamples,
    poslessArticleStartsCaseInsensitive: asideStartPosless,
    poslessArticleStartsLowercase: asideStartPoslessLower,
    poslessArticleLowerSamples
  },
  ipa: { legacyCounts: legacy, withIpa, modernEntries },
  targetedChecks: checks,
  checksAllPass: Object.values(checks).every(Boolean),
  meta: {
    buildDate: baseMeta.buildDate, rankLimit: baseMeta.rankLimit, entryCount: baseMeta.entryCount,
    baseShardBytes, baseTotalBytes: baseShardBytes + metaBytes + licenseBytes,
    baseMaxShardBytes: baseMax, baseHashBad,
    baseMetaSha256: sha256(fs.readFileSync(path.join(dictDir, 'meta.json'))),
    extVersion: extMeta.version, extBuildDate: extMeta.buildDate, extEntryCount: extMeta.entryCount,
    extShardBytes, extMetaTotalBytes: extMeta.totalBytes, extMaxShardBytes: extMax, extHashBad,
    rankedLines, rankedSha256: sha256(rankedBuf),
    budgetOk: baseShardBytes + metaBytes + licenseBytes <= 12_000_000 && baseMax <= 1_500_000
  },
  a6: { totalDerivLinks, nonCurated, danglingTargets, negativeClean, positivePresent }
};
fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({
  entries: report.entries,
  structure: report.structure,
  legacy: report.ipa.legacyCounts,
  checksAllPass: report.checksAllPass,
  failedChecks: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
  meta: report.meta,
  a6: report.a6
}, null, 2));
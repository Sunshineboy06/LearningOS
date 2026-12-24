// R3 dictionary verifier for ZCode evidence. Emits counts / booleans / hashes only.
// Never prints dictionary definitions, senses, examples or headwords from entries.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.argv[2] ?? process.cwd();
const outFile = process.argv[3];
if (!outFile) throw new Error('usage: node r3-dict-safe-scan.mjs <repo-root> <out-json>');
const dictDir = path.join(root, 'public/dict');
const extDir = path.join(dictDir, 'ext');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const hashId = (s) => sha256(String(s)).slice(0, 10);

const LEGIT_ARTICLE_WORDS = new Set(["ain't", 'buzzsaw', "can't", "I'd", "I'm", 'litho', 'OE', "won't"]);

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
let emptyEnMeaning = 0, emptyZhMeaning = 0, emptyPosSenses = 0;
let seeOnlyOccurrences = 0, seeOnlyEntries = 0, pureSeeOnlyEntries = 0;
let seeOnlyCiOccurrences = 0, seeOnlyCiEntries = 0, pureSeeOnlyCiEntries = 0;
let noPosMeaningCount = 0, poslessArticleStarts = 0;
let legitPoslessArticleStarts = 0, illegalPoslessArticleStarts = 0;
const illegalArticleHashes = [];
const legitArticleHashes = [];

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
  let hasSee = false, hasSubstantive = false;
  let hasSeeCi = false, hasSubstantiveCi = false;
  for (const s of en) {
    const pos = Array.isArray(s) ? String(s[0] ?? '') : '';
    const meaning = Array.isArray(s) ? String(s[1] ?? '') : String(s ?? '');
    const trim = meaning.trim();
    if (/[,;:]\s*$/.test(trim)) danglingEn++;
    if ((trim.match(/"/g) ?? []).length % 2 === 1) oddQuotes++;
    if ((trim.match(/\(/g) ?? []).length !== (trim.match(/\)/g) ?? []).length) parenIssues++;
    if (!pos) {
      emptyEnPos++;
      if (/^a\s+[a-z]/.test(trim)) {
        poslessArticleStarts++;
        if (LEGIT_ARTICLE_WORDS.has(word)) {
          legitPoslessArticleStarts++;
          if (legitArticleHashes.length < 20) legitArticleHashes.push(hashId(word));
        } else {
          illegalPoslessArticleStarts++;
          if (illegalArticleHashes.length < 40) illegalArticleHashes.push(hashId(word));
        }
      }
    }
    if (!trim) emptyEnMeaning++;
    if (/^See\s+\S/.test(trim)) { seeOnlyOccurrences++; hasSee = true; }
    else if (trim) hasSubstantive = true;
    if (/^See\s+\S/i.test(trim)) { seeOnlyCiOccurrences++; hasSeeCi = true; }
    else if (trim) hasSubstantiveCi = true;
  }
  if (!en.length) noPosMeaningCount++;
  if (hasSee) seeOnlyEntries++;
  if (hasSee && !hasSubstantive) pureSeeOnlyEntries++;
  if (hasSeeCi) seeOnlyCiEntries++;
  if (hasSeeCi && !hasSubstantiveCi) pureSeeOnlyCiEntries++;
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

const unpack = (raw) => (raw ?? []).map((s) => Array.isArray(s)
  ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
  : { pos: '', meaning: String(s ?? '') });
const zhSenses = (w) => unpack(get(w)?.[1]);
const enSenses = (w) => unpack(get(w)?.[5]);
const zhText = (w) => zhSenses(w).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
const enText = (w) => enSenses(w).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
const extText = (w, kind) => JSON.stringify(extGet(w)?.[kind] ?? []);
const hasEnPos = (w, pos) => enSenses(w).some((s) => s.pos === pos);

const checks = {
  // R2 regression checks (29 + collocPosOk)
  justifyNoBadColloc: !/难辞其咎/.test(extText('justify', 'collocations')),
  justifyCollocFixed: /证明其合理|说不过去/.test(extText('justify', 'collocations')),
  instanceFirstNotAdvice: !/^n\. 建议/.test(zhText('instance')) && /例子|实例/.test(zhText('instance')),
  instanceCollocFixed: !/第一时间/.test(extText('instance', 'collocations')) && /起初|首先/.test(extText('instance', 'collocations')),
  botherNoConfuse: !/迷惑/.test(zhText('bother')),
  botherHasTrouble: /费心/.test(zhText('bother')) && /打扰|麻烦/.test(zhText('bother')),
  saferEnPos: enSenses('safer')[0]?.pos === 'adj.',
  saferEnNoBareA: !/^a /.test(enSenses('safer')[0]?.meaning ?? ''),
  saferCollocFixed: /safer option/.test(extText('safer', 'collocations')),
  prospectViNoFuture: !/vi\. [^|]*有前途/.test(zhText('prospect')),
  boastEnHasPossess: /possess|have/.test(enText('boast')) && enSenses('boast').length >= 2,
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
    .every(([w, p]) => (extGet(w)?.collocations ?? []).some((c) => c.phrase === p && c.pos === 'adj.')),

  // R3 P1 item 1: four bare-a English senses fixed, eight legal article starts preserved.
  unrecordedNoBareA: enSenses('unrecorded').length > 0 && enSenses('unrecorded').every((s) => s.pos && !/^a\s+[a-z]/.test(s.meaning)),
  unalienableNoBareA: enSenses('unalienable').length > 0 && enSenses('unalienable').every((s) => s.pos && !/^a\s+[a-z]/.test(s.meaning)),
  unsaleableNoBareA: enSenses('unsaleable').length > 0 && enSenses('unsaleable').every((s) => s.pos && !/^a\s+[a-z]/.test(s.meaning)),
  unseeableNoBareA: enSenses('unseeable').length > 0 && enSenses('unseeable').every((s) => s.pos && !/^a\s+[a-z]/.test(s.meaning)),
  legalArticleStartsPreserved: [...LEGIT_ARTICLE_WORDS].every((w) => {
    const list = enSenses(w);
    return list.length > 0 && list[0].pos === '' && /^[Aa]\s/.test(list[0].meaning);
  }),

  // R3 P1 item 2: blind-96 confirmed semantic fixes.
  ethicalNoEthnicOrMed: !/民族/.test(zhText('ethical')) && !/\[医\]/.test(zhText('ethical')) && /伦理|道德/.test(zhText('ethical')),
  ounceNoLeopardOrGarbage: !/雪豹/.test(zhText('ounce')) && !/Г/.test(zhText('ounce')) && !/\[医\]/.test(zhText('ounce')) && /盎司/.test(zhText('ounce')),
  appendNoDos: !/DOS|程序执行时/.test(zhText('append')) && /附加|增补/.test(zhText('append')),
  donkeyEnAnimal: /domesticated|animal|ass|equine|donkey/i.test(enText('donkey')) && /驴/.test(zhText('donkey')),
  charmEnAttraction: /attract|charm|allure|pleas/i.test(enText('charm')) && /吸引力|魅力/.test(zhText('charm')),
  overallEnCommon: hasEnPos('overall', 'adj.') && hasEnPos('overall', 'adv.'),
  lumpEnMain: hasEnPos('lump', 'n.') && hasEnPos('lump', 'v.'),
  stirEnMain: hasEnPos('stir', 'v.') && hasEnPos('stir', 'n.'),
  curbEnVerb: hasEnPos('curb', 'v.') && /restrain|check|control|limit/i.test(enText('curb')),
  dampEnAdj: hasEnPos('damp', 'adj.'),
  everybodyEnPron: enSenses('everybody')[0]?.pos === 'pron.',
  corruptionNoLunwu: !/论误/.test(zhText('corruption')) && !/\[计\]/.test(zhText('corruption')),
  decentCommon: /像样|体面|得体/.test(zhText('decent')),
  canvasNoChem: !/\[化\]/.test(zhText('canvas')),
  illustrationNoChem: !/\[化\]/.test(zhText('illustration')),
  vehicleNoBadChem: !/漆料/.test(zhText('vehicle')),
  containerNoChem: !/\[化\]/.test(zhText('container'))
};

// Hash / budget / A6 / ranked checks.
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

const report = {
  generatedAt: new Date().toISOString(),
  entries: entries.size,
  structure: {
    danglingEn, oddQuotes, parenIssues, emptyEnPos, emptyEnMeaning, emptyZhMeaning, emptyPosSenses,
    noPosMeaningCount,
    seeOnlyOccurrences, seeOnlyEntries, pureSeeOnlyEntries,
    seeOnlyCiOccurrences, seeOnlyCiEntries, pureSeeOnlyCiEntries,
    poslessArticleStarts,
    legitPoslessArticleStarts,
    illegalPoslessArticleStarts,
    // Corrected R3 regex (/^a\s+[a-z]/ on posless senses, excluding the 8 legal article
    // starts); the previous report's zero missed the four adjective fragments.
    bareALeakCount: illegalPoslessArticleStarts,
    bareALeakRegex: 'posless EN sense matching /^a\\s+[a-z]/ outside allowlist',
    illegalArticleHashes,
    legitArticleHashes
  },
  ipa: { legacyCounts: legacy, withIpa, modernEntries },
  checks,
  checksAllPass: Object.values(checks).every(Boolean),
  failedChecks: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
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
    extMetaTotalBytes: extMeta.totalBytes,
    extMaxShardBytes: extMax,
    extHashBad,
    rankedLines,
    rankedSha256: sha256(rankedBuf),
    budgetOk: baseShardBytes + metaBytes + licenseBytes <= 12_000_000 && baseMax <= 1_500_000
  },
  a6: { totalDerivLinks, nonCurated, danglingTargets, negativeClean, positivePresent }
};
fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  entries: report.entries,
  structure: report.structure,
  legacy: report.ipa.legacyCounts,
  checksAllPass: report.checksAllPass,
  failedChecks: report.failedChecks,
  meta: report.meta,
  a6: report.a6
}, null, 2));

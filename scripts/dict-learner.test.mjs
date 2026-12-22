import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { applyLearnerCorrections, definitions, phonetics } from './dict-learner.mjs';
import { POSLESS_ARTICLE_START_ALLOWLIST, collocationPosIssue, englishSenseFormatIssues, poslessArticleStartIssue } from './dict-learner/structural-rules.mjs';

const dict = resolve('public/dict');
const extDir = resolve(dict, 'ext');
const books = resolve('src/lib/wordbooks/data');
const read = url => JSON.parse(readFileSync(url, 'utf8'));
const meta = read(resolve(dict, 'meta.json'));
const extMeta = read(resolve(extDir, 'meta.json'));
const entries = {};
const extEntries = {};
const folded = new Map();
for (const file of Object.keys(meta.shardHashes)) {
  const { e } = read(resolve(dict, file));
  Object.assign(entries, e);
  for (const key of Object.keys(e)) {
    if (!folded.has(key.toLowerCase())) folded.set(key.toLowerCase(), key);
  }
}
for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
  Object.assign(extEntries, read(resolve(extDir, `${ch}.json`)));
}

it('publishes the corrected entries with valid offline hashes', () => {
  for (const [file, hash] of Object.entries(meta.shardHashes)) {
    expect(createHash('sha256').update(readFileSync(resolve(dict, file))).digest('hex')).toBe(hash);
  }
  for (const [word, ipa] of Object.entries(phonetics)) {
    expect(entries[word][0], word).toBe(ipa);
    expect(ipa).not.toMatch(/[\s/]/);
  }
  for (const [word, senses] of Object.entries(definitions)) {
    expect(entries[word][1].slice(0, senses.length), word).toEqual(senses);
  }
  expect(entries.can[1][0][1]).toContain('能');
  expect(entries.download[1][0][1]).toBe('下载');
  expect(entries.funding[1][0][1]).toContain('经费');
  expect(entries.funding[1].at(-1)).toContain('[经]');
});

it('checks coverage on resolved book headwords, including capitalized entries', () => {
  const missing = new Set();
  const domainOnly = new Set();
  for (const file of readdirSync(books).filter(name => name.endsWith('.json'))) {
    for (const { word } of read(resolve(books, file)).words) {
      const key = Object.hasOwn(entries, word) ? word : folded.get(word.toLowerCase());
      if (!key) throw new Error('Missing headword ' + word);
      const [ipa, senses] = entries[key];
      // The frequency list contains a fragment of "willing", not a known reading.
      if (!ipa && key !== 'wil') missing.add(key);
      if (!senses.some(s =>
        !/^\[/.test(typeof s === 'string' ? s : s[1]))) domainOnly.add(key);
    }
  }
  expect([...missing]).toEqual([]);
  expect([...domainOnly]).toEqual([]);
});

it('preserves upstream pronunciations, metadata and case distinctions', () => {
  const can = ['kæn', ['old', '[计] 作废字符'], ['cet4'], 3];
  const app = ['existing', ['app meaning'], [], 0];
  const shards = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map(c => [c, { e: {} }]));
  shards.c.e.can = can;
  shards.a.e.app = app;
  shards.a.e.APP = ['existing', [], [], 0];
  applyLearnerCorrections(shards);
  expect(shards.a.e.APP[0]).toBe('existing');
  expect(app[1]).toEqual(['app meaning']);
  expect(can.slice(2)).toEqual([['cet4'], 3]);
  expect(can[1].at(-1)).toBe('[计] 作废字符');
});

it('meets base dictionary budgets, spotlight definitions, and anomaly protections', () => {
  const shardFiles = Object.keys(meta.shardHashes);
  expect(shardFiles).toHaveLength(26);
  let baseTotalBytes = 0;
  for (const file of shardFiles) {
    const size = statSync(resolve(dict, file)).size;
    expect(size, file).toBeLessThanOrEqual(1_500_000);
    baseTotalBytes += size;
  }
  baseTotalBytes += statSync(resolve(dict, 'meta.json')).size;
  baseTotalBytes += statSync(resolve(dict, 'LICENSE-ECDICT.txt')).size;
  expect(baseTotalBytes).toBeLessThanOrEqual(12_000_000);

  // Spotlight polysemes and case-merged entries
  for (const word of [
    'can', 'will', 'mean', 'approach', 'address', 'issue',
    'download', 'laptop', 'funding', 'affordable', 'record', 'present',
    'China', 'Polish'
  ]) {
    const hit = entries[word];
    expect(hit, word).toBeTruthy();
    expect(hit[0], `${word} ipa`).toBeTruthy();
    expect(hit[1]?.length, `${word} senses`).toBeGreaterThan(0);
  }
  expect(entries.APP?.[1]?.length).toBeGreaterThan(0);
  expect(entries.Polish[1][0][1]).toContain('擦亮');
  expect(entries.Polish[1].some((s) => (Array.isArray(s) ? s[1] : s).includes('波兰'))).toBe(true);

  // Anomaly integrity: never fabricate IPA for 'wil' or 'reservior'
  expect(entries.wil[0]).toBe('');
  if (entries.reservior) {
    expect(entries.reservior[0]).toBe('');
  }
});

it('publishes deterministic learner extension shards with valid hashes and real coverage', () => {
  expect(extMeta.version).toMatch(/^ext-[0-9a-f]{12}$/);
  expect(extMeta.buildDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(Object.keys(extMeta.shardHashes)).toHaveLength(26);
  // Coverage counts extensions only; removing unverified spelling-derived relations
  // intentionally lowers extension coverage while keeping verified examples/collocations.
  expect(extMeta.entryCount).toBeGreaterThan(2000);
  expect(extMeta.coverage.highFreq889Covered).toBeGreaterThanOrEqual(870);
  expect(extMeta.coverage.highFreq889Collocations).toBeGreaterThanOrEqual(860);
  expect(extMeta.coverage.highFreq889Examples).toBeGreaterThanOrEqual(860);
  expect(extMeta.coverage.allBooks10180Covered).toBeGreaterThanOrEqual(1900);
  expect(extMeta.coverage.allBooks10180Collocations).toBeGreaterThanOrEqual(900);
  expect(extMeta.coverage.allBooks10180Examples).toBeGreaterThanOrEqual(900);
  expect(extMeta.coverage.allBooks10180Derivations).toBeGreaterThanOrEqual(900);

  for (const [ch, expectedHash] of Object.entries(extMeta.shardHashes)) {
    const fileBuf = readFileSync(resolve(extDir, `${ch}.json`));
    expect(createHash('sha256').update(fileBuf).digest('hex')).toBe(expectedHash);
    const shard = JSON.parse(fileBuf.toString('utf8'));
    for (const [word, ext] of Object.entries(shard)) {
      expect(ext.word, word).toBe(word);
      expect(
        Boolean(
          ext.pronunciations?.length ||
          ext.collocations?.length ||
          ext.examples?.length ||
          ext.secondarySenses?.length ||
          ext.confusables?.length ||
          ext.derivations?.length ||
          ext.anomaly
        ),
        `${word} must not be empty`
      ).toBe(true);
    }
  }

  // Spot check anomaly metadata in extension shards
  const wExt = read(resolve(extDir, 'w.json'));
  expect(wExt.wil?.anomaly?.suggestedHeadword).toBe('willing');
  const pExt = read(resolve(extDir, 'p.json'));
  expect(pExt.pre?.anomaly?.kind).toBe('prefix');
  expect(pExt.Polish?.anomaly?.kind).toBe('case-collision');
  expect(pExt.present?.pronunciations?.length).toBeGreaterThanOrEqual(2);
  expect(pExt.present?.derivations?.some((d) => d.word === 'represent')).toBe(false);
  const rExt = read(resolve(extDir, 'r.json'));
  expect(rExt.reservior?.anomaly?.suggestedHeadword).toBe('reservoir');
  expect(rExt.record?.pronunciations?.length).toBeGreaterThanOrEqual(2);
  expect(rExt.record?.derivations?.some((d) => d.word === 'cord') ?? false).toBe(false);
});

it('publishes only curated derivation links and drops spelling-only false families (A6)', () => {
  const derivationsOf = (word) => extEntries[word]?.derivations ?? [];
  const has = (src, dst) => derivationsOf(src).some((d) => d.word.toLowerCase() === dst.toLowerCase());

  // Removed false relations reported in acceptance (both directions).
  expect(has('career', 'care')).toBe(false);
  expect(has('care', 'career')).toBe(false);
  expect(has('display', 'play')).toBe(false);
  expect(has('play', 'display')).toBe(false);
  expect(has('floor', 'flo')).toBe(false);
  expect(has('flo', 'floor')).toBe(false);
  expect(has('tense', 'intense')).toBe(false);
  expect(has('intense', 'tense')).toBe(false);
  // Same class of prefix/suffix spelling collisions.
  expect(has('record', 'cord')).toBe(false);
  expect(has('present', 'represent')).toBe(false);
  expect(has('discover', 'cover')).toBe(false);
  expect(has('discuss', 'cuss')).toBe(false);
  expect(has('disease', 'ease')).toBe(false);
  expect(has('mistake', 'take')).toBe(false);

  // Retained evidence-based curated families (positive examples).
  expect(has('care', 'careful')).toBe(true);
  expect(has('care', 'careless')).toBe(true);
  expect(has('produce', 'product')).toBe(true);
  expect(has('decide', 'decision')).toBe(true);
  expect(has('apply', 'application')).toBe(true);
  expect(has('judgment', 'judge')).toBe(true);
  expect(has('intense', 'intensity')).toBe(true);
  expect(has('intense', 'intensify')).toBe(true);
  expect(has('extinction', 'extinct')).toBe(true);

  for (const [word, ext] of Object.entries(extEntries)) {
    for (const d of ext.derivations ?? []) {
      expect(d.relation, `${word}->${d.word}`).toMatch(/^同根派生/);
      expect(d.word.toLowerCase(), `${word}->${d.word}`).not.toBe(word.toLowerCase());
      const targetKey = entries[d.word] ? d.word : folded.get(d.word.toLowerCase());
      expect(targetKey, `${word}->${d.word} must be a real headword`).toBeTruthy();
    }
  }
});

it('publishes reviewed A7 corrections and keeps audit statuses separate from structure', () => {
  const senses = (word) => entries[word][1].map((s) => (Array.isArray(s) ? `${s[0]} ${s[1]}` : String(s)));
  const first = (word) => senses(word)[0];
  expect(first('judgment')).toContain('判断');
  expect(senses('judgment').join(' ')).not.toContain('[医]');
  expect(first('enrich')).toContain('丰富');
  expect(first('turnover')).toContain('营业额');
  expect(first('disable')).toContain('禁用');
  expect(first('extinction')).toContain('灭绝');
  expect(first('invalid')).toContain('无效');
  expect(entries.invalid[0]).toBe('ɪnˈvælɪd');
  expect(first('odd')).toContain('奇怪');
  expect(first('exhaustive')).toContain('详尽');
  expect(first('cope')).toContain('应付');
  expect(first('longer')).toContain('更长');
  expect(entries.longer[0]).toBe('ˈlɒŋɡə(r)');
  expect(first('oven')).toBe('n. 烤箱，炉灶');
  expect(senses('oven').join(' ')).not.toContain('子宫');
  expect(first('expertise')).toContain('专业知识');
  expect(extEntries.turnover?.examples?.length).toBeGreaterThanOrEqual(1);
  expect(extEntries.turnover.examples.every((e) => e.sensePos === 'n.')).toBe(true);
  expect(extEntries.turnover.collocations.some((c) => c.meaning.includes('营业额'))).toBe(true);
  expect(extEntries.judgment.examples[0].en).toContain('judgment');
  expect(extEntries.enrich.examples[0].en).toContain('enrich');

  // The audit ledger distinguishes structural pass from semantic review: never label all
  // structurally valid words as semantically verified.
  const audit = read(resolve('docs/reports/personal-agent-234-DeepSeek-C/audit-summary.json'));
  expect(audit.scopes.highFreq889.structure.passed).toBe(889);
  expect(audit.scopes.highFreq889.semantics.reviewed).toBeGreaterThan(0);
  expect(audit.scopes.highFreq889.semantics.pending).toBeGreaterThan(0);
  expect(audit.scopes.highFreq889.semantics.reviewed + audit.scopes.highFreq889.semantics.pending).toBe(889);
  expect(JSON.stringify(audit)).not.toContain('retained_verified');
});

it('passes F5a full-dictionary format quality checks (enSenses, duplicate POS rows, harder)', () => {
  const unpack = (arr) => (arr ?? []).map((s) => Array.isArray(s)
    ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
    : { pos: '', meaning: String(s) });
  const problems = [];
  for (const [word, packed] of Object.entries(entries)) {
    for (const s of unpack(packed[5])) {
      const issues = englishSenseFormatIssues(s.meaning, { word, pos: s.pos });
      if (issues.length) problems.push(`${word}: enSenses ${issues.join(',')} (${s.meaning.slice(0, 60)})`);
    }
    const seenPos = new Set();
    for (const s of unpack(packed[1])) {
      const isDomain = /^\[[^\]]+\]/.test(s.meaning.trim());
      if (!s.pos || isDomain) continue;
      if (seenPos.has(s.pos)) problems.push(`${word}: duplicate ${s.pos} row`);
      seenPos.add(s.pos);
    }
  }
  expect(problems).toEqual([]);

  // Reworked examples from the independent blind review + reported pollution.
  expect(entries.harder[5]).toEqual([
    ['adj.', 'not easy; requiring great physical or mental effort to accomplish or comprehend or endure'],
    ['adj.', 'resisting weight or pressure']
  ]);
  expect(entries.enclose[5][0][1]).toBe('close in; darkness enclosed him');
  expect(entries.enclose[5][0][1].endsWith(';')).toBe(false);
  expect(entries.identical[5][1][1]).toBe('being the exact same one; not any other');
  const floorPos = unpack(entries.floor[1]).filter((s) => s.pos === 'n.');
  expect(floorPos).toHaveLength(1);
  expect(floorPos[0].meaning).toContain('基底');
});

it('passes F5a collocation part-of-speech checks (participial adjectives tagged adj.)', () => {
  const problems = [];
  for (const [word, ext] of Object.entries(extEntries)) {
    for (const c of ext.collocations ?? []) {
      if (collocationPosIssue(c)) problems.push(`${word}: ${c.phrase} (${c.pos})`);
    }
  }
  expect(problems).toEqual([]);
  const collPos = (word, phrase) => extEntries[word].collocations.find((c) => c.phrase === phrase)?.pos;
  expect(collPos('overwhelm', 'overwhelming majority')).toBe('adj.');
  expect(collPos('organize', 'highly organized desk')).toBe('adj.');
  expect(collPos('enrich', 'culturally enriching experience')).toBe('adj.');
  // Genuine verb phrases must not be re-tagged.
  expect(collPos('fluctuate', 'prices fluctuate widely')).toBe('v.');
  expect(collPos('spring', 'spring into action / spring up')).toBe('v.');
  expect(collPos('breed', 'breed distrust / resentment')).toBe('v.');
});

it('publishes F5b targeted headword fixes from the independent blind review', () => {
  const senses = (word) => entries[word][1].map((s) => (Array.isArray(s) ? `${s[0]} ${s[1]}` : String(s)));
  const first = (word) => senses(word)[0];
  const joined = (word) => senses(word).join(' ');

  expect(joined('deck')).toContain('一副（纸牌）');
  expect(joined('deck')).toContain('演示文稿');
  expect(entries.deck[5]).toHaveLength(2);
  expect(entries.deck[5][1][1]).toContain('playing cards');

  expect(entries.execute[5][0][1]).toBe('carry out or put into effect (a plan, order, or command)');
  expect(first('execute')).toContain('执行，实施');

  expect(joined('fatal')).not.toContain('粗心');
  expect(first('fatal')).toContain('致命');
  expect(joined('incidence')).not.toContain('负担者');
  expect(first('incidence')).toContain('发生率');
  expect(joined('essential')).not.toContain('本质冒险');
  expect(first('essential')).toContain('必不可少');

  expect(first('manifest')).toContain('明显');
  expect(senses('manifest')[1]).toContain('表明');
  expect(entries.manifest[5][0][1]).toContain('obvious');

  expect(joined('next')).not.toContain('近邻干扰');
  expect(first('next')).toContain('下一个');
  expect(first('normally')).toContain('通常，一般，正常地');
  expect(joined('normally')).not.toContain('合规则');
  expect(joined('corps')).not.toContain('物体');
  expect(first('grim')).toContain('严峻的，黯淡的，令人沮丧的');
  expect(joined('organize')).toContain('整理');
  expect(joined('prospect')).toContain('前景');
  expect(joined('don')).toContain('导师');
  expect(joined('overtake')).toContain('超越');
  expect(joined('boast')).toContain('以拥有');
});

it('applies the R2 editorial corrections and removes duplicate domain rows on reviewed words', () => {
  const senses = (word) => entries[word][1].map((s) => (Array.isArray(s) ? `${s[0]} ${s[1]}` : String(s)));
  const first = (word) => senses(word)[0];
  const joined = (word) => senses(word).join(' ');
  const colloc = (word, phrase) => extEntries[word]?.collocations?.find((c) => c.phrase === phrase)?.meaning ?? '';
  const collocAll = (word) => (extEntries[word]?.collocations ?? []).map((c) => c.phrase + ' ' + c.meaning).join(' | ');
  const unpackEn = (word) => (entries[word][5] ?? []).map((s) => Array.isArray(s)
    ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
    : { pos: '', meaning: String(s ?? '') });

  expect(colloc('justify', 'hard to justify')).not.toContain('难辞其咎');
  expect(colloc('justify', 'hard to justify')).toMatch(/难以证明其合理|说不过去/);
  expect(first('instance')).not.toContain('建议');
  expect(first('instance')).toMatch(/例子|实例/);
  expect(colloc('instance', 'in the first instance')).not.toContain('第一时间');
  expect(colloc('instance', 'in the first instance')).toMatch(/首先|起初/);

  expect(joined('bother')).not.toContain('迷惑');
  expect(joined('bother')).toContain('费心');
  expect(joined('bother')).toContain('打扰');
  expect(unpackEn('bother')[0].meaning).toMatch(/annoyance|annoy/i);

  const saferEn = unpackEn('safer');
  expect(saferEn[0].pos).toBe('adj.');
  expect(saferEn[0].meaning).not.toMatch(/^a /);
  expect(saferEn[0].meaning).toContain('free from danger');
  expect(collocAll('safer')).not.toContain('err on the safer side');
  expect(collocAll('safer')).toMatch(/safer option|safer bet/);

  expect(senses('prospect').filter((s) => s.startsWith('vi.'))).toEqual(['vi. 勘探，勘察']);
  expect(joined('prospect')).not.toContain('有前途');
  expect(unpackEn('boast').some((s) => /possess|have/i.test(s.meaning))).toBe(true);

  expect(joined('awful')).toMatch(/糟糕|极坏/);
  expect(first('awful')).not.toMatch(/^adj\. 可怕的，庄严/);
  expect(joined('coincide')).toContain('同时发生');
  expect(joined('devastate')).toMatch(/震惊|崩溃/);
  expect(joined('juncture')).toMatch(/关头|时刻/);
  expect(joined('somehow')).toContain('某种方式');
  expect(joined('circular')).toMatch(/传单|通告|广告页/);
  expect(senses('circular').some((s) => s.startsWith('n.'))).toBe(true);
  expect(joined('marital')).not.toContain('丈夫');
  expect(joined('whistle')).not.toContain('啸啸');

  expect(joined('lunar')).not.toContain('银的');
  expect(joined('lunar')).not.toContain('[医]');
  expect(joined('productive')).not.toContain('[医]');
  expect(joined('employment')).not.toContain('职工招请');
  expect(joined('hijack')).not.toContain('挡路抢劫');
  for (const word of ['online', 'code', 'current', 'device', 'mode', 'negative']) {
    expect(joined(word), word).not.toContain('[计]');
  }
});

it('unifies IPA notation across the dictionary and keeps curated phonetics intact', () => {
  const legacy = /əː|ɒː|ei|ai|au|əu|ou|ɔi|ɒi|hw/;
  const offending = [];
  for (const [word, packed] of Object.entries(entries)) {
    if (legacy.test(String(packed[0] ?? ''))) offending.push(word);
  }
  expect(offending).toEqual([]);
  expect(entries.convert[0]).toBe('kənˈvɜːt');
  expect(entries.survey[0]).toBe('səˈveɪ');
  expect(entries.fake[0]).toBe('feɪk');
  expect(entries.frame[0]).toBe('freɪm');
  expect(entries.awful[0]).toBe('ˈɔːfəl');
  expect(entries.circular[0]).toBe('ˈsɜːkjələ');
  expect(entries.whistle[0]).toBe('ˈwɪsəl');
});

it('R3: detects and clears posless bare-a English fragments while preserving legal article starts', () => {
  const unpack = (arr) => (arr ?? []).map((s) => Array.isArray(s)
    ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
    : { pos: '', meaning: String(s) });
  const broken = {
    unrecorded: 'a actually being performed at the time of hearing or viewing',
    unalienable: 'a incapable of being repudiated or transferred to another',
    unsaleable: 'a impossible to sell',
    unseeable: 'a impossible or nearly impossible to see; imperceptible by the eye'
  };
  for (const [word, meaning] of Object.entries(broken)) {
    expect(poslessArticleStartIssue(word, '', meaning), word).toBe(true);
    expect(englishSenseFormatIssues(meaning, { word, pos: '' }), word).toContain('posless_article_start');
    const senses = unpack(entries[word][5]);
    expect(senses.length, word).toBeGreaterThan(0);
    expect(senses.every((s) => s.pos === 'adj.' && !/^a\s+[a-z]/.test(s.meaning)), word).toBe(true);
  }
  expect(entries.unrecorded[0]).toBeTruthy();
  expect(entries.unseeable[0]).toBeTruthy();
  const legal = ["ain't", 'buzzsaw', "can't", "I'd", "I'm", 'litho', 'OE', "won't"];
  for (const word of legal) {
    expect(POSLESS_ARTICLE_START_ALLOWLIST.has(word), word).toBe(true);
    const first = unpack(entries[word][5])[0];
    expect(first.pos, word).toBe('');
    expect(/^[Aa]\s/.test(first.meaning), word).toBe(true);
  }
  // Any other posless "a <lowercase>" sense is a structural defect.
  const leaks = [];
  for (const [word, packed] of Object.entries(entries)) {
    for (const s of unpack(packed[5])) {
      if (poslessArticleStartIssue(word, s.pos, s.meaning)) leaks.push(word);
    }
  }
  expect(leaks).toEqual([]);
});

it('R3: fixes blind-sample semantic defects, domains and English main senses', () => {
  const unpack = (arr) => (arr ?? []).map((s) => Array.isArray(s)
    ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
    : { pos: '', meaning: String(s) });
  const zh = (word) => unpack(entries[word][1]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
  const en = (word) => unpack(entries[word][5]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
  const hasEnPos = (word, pos) => unpack(entries[word][5]).some((s) => s.pos === pos);

  expect(zh('ethical')).not.toMatch(/民族|\[医\]/);
  expect(zh('ethical')).toMatch(/伦理|道德/);
  expect(zh('ounce')).not.toMatch(/雪豹|Г|\[医\]/);
  expect(zh('ounce')).toMatch(/盎司/);
  expect(zh('append')).not.toMatch(/DOS|程序执行时/);
  expect(zh('append')).toMatch(/附加|增补/);
  expect(en('donkey')).toMatch(/domesticated|animal|ass|equine|donkey/i);
  expect(zh('donkey')).toMatch(/驴/);
  expect(en('charm')).toMatch(/attract|charm|allure|pleas/i);
  expect(zh('charm')).toMatch(/吸引力|魅力/);
  expect(hasEnPos('overall', 'adj.')).toBe(true);
  expect(hasEnPos('overall', 'adv.')).toBe(true);
  expect(hasEnPos('lump', 'n.')).toBe(true);
  expect(hasEnPos('lump', 'v.')).toBe(true);
  expect(hasEnPos('stir', 'v.')).toBe(true);
  expect(hasEnPos('stir', 'n.')).toBe(true);
  expect(hasEnPos('curb', 'v.')).toBe(true);
  expect(en('curb')).toMatch(/restrain|check|control|limit/i);
  expect(hasEnPos('damp', 'adj.')).toBe(true);
  expect(unpack(entries.everybody[5])[0]?.pos).toBe('pron.');
  expect(zh('corruption')).not.toMatch(/论误|\[计\]/);
  expect(zh('decent')).toMatch(/像样|体面|得体/);
  expect(zh('canvas')).not.toMatch(/\[化\]/);
  expect(zh('illustration')).not.toMatch(/\[化\]/);
  expect(zh('vehicle')).not.toMatch(/漆料/);
  expect(zh('container')).not.toMatch(/\[化\]/);
  for (const word of ['controversy', 'badge', 'exclusive', 'scale', 'coverage']) {
    expect(zh(word), word).not.toMatch(/\[(?:法|计|化)\]/);
  }
  // R2 fixed targets must not regress.
  expect(zh('justify')).not.toMatch(/难辞其咎/);
  expect(zh('instance')).toMatch(/例子|实例/);
  expect(zh('bother')).not.toMatch(/迷惑/);
  expect(zh('marital')).not.toMatch(/丈夫/);
  expect(zh('whistle')).not.toMatch(/啸啸/);
  expect(zh('online')).not.toMatch(/\[计\]/);
});

it('R3 follow-up: Claude fixes ledger/entry gaps and fresh-seed blind-sample defects', () => {
  const unpack = (arr) => (arr ?? []).map((s) => Array.isArray(s)
    ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
    : { pos: '', meaning: String(s) });
  const zhText = (word) => unpack(entries[word][1]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
  const enText = (word) => unpack(entries[word][5]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
  const hasEnPos = (word, pos) => unpack(entries[word][5]).some((s) => s.pos === pos);

  expect(hasEnPos('accord', 'v.')).toBe(true);
  expect(enText('accord')).toMatch(/give or grant/i);
  expect(enText('image')).toMatch(/visual representation/i);
  expect(enText('prior')).toMatch(/earlier/i);
  expect(enText('virtual')).toMatch(/computer/i);
  expect(enText('palm')).toMatch(/palm tree/i);
  expect(hasEnPos('novel', 'adj.')).toBe(true);
  expect(enText('novel')).toMatch(/new and unusual/i);
  expect(hasEnPos('quote', 'n.')).toBe(true);
  expect(enText('quote')).toMatch(/quotation/i);
  expect(hasEnPos('fleet', 'adj.')).toBe(true);
  expect(hasEnPos('factor', 'v.')).toBe(true);
  expect(enText('factor')).toMatch(/relevant factor/i);
  expect(enText('inequality')).toMatch(/mathematical/i);
  expect(enText('CORE')).toMatch(/most important/i);

  expect(enText('priority')).toMatch(/more important/i);
  expect(zhText('priority')).not.toMatch(/\[计\]/);
  expect(enText('criticize')).toMatch(/disapproval|faults/i);
  expect(enText('enormous')).not.toMatch(/Lippman/);
  expect(enText('increasing')).not.toMatch(/music/i);
  expect(hasEnPos('cease', 'v.')).toBe(true);
  expect(enText('cease')).toMatch(/come to an end/i);
  expect(enText('index')).toMatch(/alphabetical list/i);
  expect(enText('interaction')).toMatch(/communication/i);

  expect(zhText('jargon')).not.toMatch(/\[计\]/);
  expect(zhText('confusion')).not.toMatch(/\[计\]/);
  expect(zhText('feedback')).not.toMatch(/\[计\]/);
  expect(zhText('spectrum')).not.toMatch(/\[化\]/);
  expect(zhText('lag')).not.toMatch(/\[计\]/);
  expect(zhText('formula')).not.toMatch(/\[计\]/);
  expect(zhText('efficiency')).not.toMatch(/\[医\]/);
  expect(zhText('occasional')).not.toMatch(/\[法\]/);
  expect(zhText('nutritional')).not.toMatch(/\[医\]/);
  expect(zhText('personality')).not.toMatch(/\[医\]/);
  expect(zhText('insufficient')).not.toMatch(/\[法\]/);
  expect(zhText('inherent')).not.toMatch(/\[医\]/);
  expect(zhText('prosperity')).not.toMatch(/\[经\]/);
  expect(zhText('organism')).not.toMatch(/\[医\]/);
  expect(zhText('aisle')).not.toMatch(/\[机\]/);
  expect(zhText('similarity')).not.toMatch(/\[法\]/);

  expect(zhText('underlying')).toMatch(/潜在的/);
  expect(enText('underlying')).toMatch(/fundamental/i);
  expect(zhText('scout')).toMatch(/侦察员/);
  expect(enText('scout')).toMatch(/gather information/i);
  expect(enText('trick')).not.toMatch(/period of work or duty/i);
  expect(enText('trick')).toMatch(/knack|feat|skill|deceive/i);
  expect(zhText('attach')).not.toMatch(/挂接服务器命令/);
  expect(zhText('accident')).not.toMatch(/\[化\]/);
  expect(zhText('technique')).not.toMatch(/\[化\]/);
  expect(zhText('democratic')).not.toMatch(/\[法\]/);
  expect(zhText('series')).not.toMatch(/\[计\]/);
  expect(zhText('summon')).not.toMatch(/\[经\]/);
  expect(zhText('vicious')).not.toMatch(/\[医\]/);
  expect(zhText('psyche')).not.toMatch(/\[医\]/);
  expect(zhText('factual')).not.toMatch(/\[法\]/);
  expect(zhText('parity')).not.toMatch(/\[计\]/);
  expect(zhText('endanger')).not.toMatch(/\[法\]/);
  expect(zhText('cholesterol')).not.toMatch(/\[化\]/);
  expect(hasEnPos('subsidiary', 'adj.')).toBe(true);
});

it('R4: fixes blind-sample residual defects and protects main English senses', () => {
  const unpack = (arr) => (arr ?? []).map((s) => Array.isArray(s)
    ? { pos: String(s[0] ?? ''), meaning: String(s[1] ?? '') }
    : { pos: '', meaning: String(s ?? '') });
  const zh = (word) => unpack(entries[word][1]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
  const en = (word) => unpack(entries[word][5]).map((s) => `${s.pos} ${s.meaning}`).join(' | ');
  const enSenses = (word) => unpack(entries[word][5]);
  const hasEnPos = (word, pos) => enSenses(word).some((s) => s.pos === pos);

  const r4Named = [
    'collaboration', 'vegetarian', 'race', 'devise', 'grant', 'crawl', 'lobby',
    'sour', 'plus', 'evolve', 'sensible', 'trash', 'critical'
  ];
  for (const word of r4Named) {
    const senses = enSenses(word);
    expect(senses.length, `${word} enSenses completeness`).toBeGreaterThanOrEqual(2);
    expect(senses.every((s) => s.pos && s.meaning), `${word} enSenses pos+meaning`).toBe(true);
  }

  expect(zh('collaboration')).toMatch(/合作/);
  expect(zh('collaboration')).toMatch(/通敌/);
  expect(zh('collaboration')).not.toMatch(/通敌卖国者|奸细/);
  expect(en('collaboration')).toMatch(/working together|working jointly/i);
  expect(en('collaboration')).toMatch(/traitorous|enemy/i);

  expect(zh('vegetarian')).toMatch(/素食者/);
  expect(zh('vegetarian')).toMatch(/素食的/);
  expect(zh('vegetarian')).not.toMatch(/食草动物/);
  expect(hasEnPos('vegetarian', 'n.')).toBe(true);
  expect(hasEnPos('vegetarian', 'adj.')).toBe(true);

  expect(zh('race')).toContain('欧洲高级通信研究开发计划');
  expect(zh('race')).not.toContain('欧州');
  expect(zh('earn')).toContain('欧洲学术研究网');
  expect(zh('earn')).not.toContain('欧州');
  expect(zh('CERN')).not.toContain('欧州');
  expect(en('race')).toMatch(/contest of speed|competition/i);
  expect(hasEnPos('race', 'v.')).toBe(true);

  expect(zh('devise')).toMatch(/设计|发明|想出/);
  expect(zh('devise')).toMatch(/遗赠/);
  expect(hasEnPos('devise', 'v.')).toBe(true);
  expect(hasEnPos('devise', 'n.')).toBe(true);
  expect(en('devise')).toMatch(/invent|design|plan|work out/i);
  expect(en('devise')).toMatch(/will|real property/i);

  expect(zh('grant')).toMatch(/授予|准予/);
  expect(hasEnPos('grant', 'v.')).toBe(true);
  expect(hasEnPos('grant', 'n.')).toBe(true);
  expect(en('grant')).toMatch(/give|allow|bestow|confer/i);
  expect(en('grant')).toMatch(/money|subsidy|funding|purpose/i);

  expect(zh('crawl')).toMatch(/爬行/);
  expect(hasEnPos('crawl', 'v.')).toBe(true);
  expect(hasEnPos('crawl', 'n.')).toBe(true);
  expect(en('crawl')).toMatch(/hands and knees|ground|move very slowly|crawl/i);
  expect(en('crawl')).toMatch(/swimming stroke|stroke|slow pace/i);

  expect(zh('lobby')).toMatch(/大厅/);
  expect(zh('lobby')).toMatch(/游说/);
  expect(en('lobby')).toMatch(/room|hall|entrance/i);
  expect(en('lobby')).toMatch(/influence|legislation|lobby/i);

  expect(zh('sour')).toMatch(/酸的/);
  expect(hasEnPos('sour', 'adj.')).toBe(true);
  expect(hasEnPos('sour', 'n.')).toBe(true);
  expect(en('sour')).toMatch(/acid|vinegar|lemon|spoiled/i);
  expect(en('sour')).toMatch(/cocktail|taste/i);

  expect(zh('plus')).toMatch(/加上/);
  expect(zh('plus')).toMatch(/正号/);
  expect(hasEnPos('plus', 'prep.')).toBe(true);
  expect(hasEnPos('plus', 'n.')).toBe(true);
  expect(en('plus')).toMatch(/addition|together with/i);
  expect(en('plus')).toMatch(/positive|advantage|benefit/i);

  expect(zh('evolve')).toMatch(/演变|进化/);
  expect(enSenses('evolve')[0].meaning).not.toBe('work out');
  expect(en('evolve')).toMatch(/develop|gradual|evolution/i);

  expect(zh('sensible')).toMatch(/明智|合情理/);
  expect(zh('sensible')).toMatch(/可感觉/);
  expect(en('sensible')).toMatch(/wise|reasonable|good sense/i);
  expect(en('sensible')).toMatch(/feel|perceive|senses/i);

  expect(zh('trash')).toMatch(/垃圾|废物/);
  expect(enSenses('trash')[0].pos).toBe('n.');
  expect(enSenses('trash')[0].meaning).toMatch(/garbage|refuse|discarded|worthless/i);
  expect(en('trash')).toMatch(/discard|dispose/i);

  expect(zh('critical').match(/危急的/g)?.length ?? 0).toBeLessThanOrEqual(1);
  expect(zh('critical')).toMatch(/危象的/);
  expect(zh('critical')).toMatch(/至关重要的|关键的/);

  // R3 fixed targets must not regress.
  expect(zh('ethical')).not.toMatch(/民族|\[医\]/);
  expect(zh('ounce')).not.toMatch(/雪豹|Г|\[医\]/);
  expect(zh('append')).not.toMatch(/DOS|程序执行时/);
  expect(zh('canvas')).not.toMatch(/\[化\]/);
  expect(zh('illustration')).not.toMatch(/\[化\]/);
  expect(zh('vehicle')).not.toMatch(/漆料/);
  expect(zh('container')).not.toMatch(/\[化\]/);
  expect(zh('corruption')).not.toMatch(/论误|\[计\]/);
  expect(zh('decent')).toMatch(/像样|体面|得体/);
  expect(hasEnPos('overall', 'adj.')).toBe(true);
  expect(hasEnPos('overall', 'adv.')).toBe(true);
  expect(hasEnPos('curb', 'v.')).toBe(true);
  expect(hasEnPos('damp', 'adj.')).toBe(true);
  expect(enSenses('everybody')[0]?.pos).toBe('pron.');
});

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildShards, encodeDictionary, parseBuildArgs, parseCsv, readEntries, splitEnSenses, splitSenses } from './build-dict.mjs';

const fixture = await readFile('scripts/fixtures/ecdict-small.csv', 'utf8');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const hasEcdictCache = existsSync(resolve('scripts/.cache/ecdict.csv'));
if (!hasEcdictCache) {
  console.warn('[build-dict.test] skipping full --out-dir rebuild: scripts/.cache/ecdict.csv is missing (git-ignored upstream cache)');
}
const listFiles = (dir, prefix = '') => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const relative = prefix + entry.name;
  return entry.isDirectory() ? listFiles(join(dir, entry.name), `${relative}/`) : [relative];
});
const publicDictSnapshot = () => {
  const dir = resolve('public/dict');
  const files = listFiles(dir)
    .filter((f) => /^(?:[a-z]\.json|meta\.json|LICENSE-ECDICT\.txt|ranked\.txt)$/.test(f) || /^ext\/(?:[a-z]\.json|meta\.json)$/.test(f))
    .sort();
  return Object.fromEntries(files.map((f) => [f, sha256(readFileSync(join(dir, f)))]));
};

describe('ECDICT build', () => {
  it('reads quoted commas, doubled quotes, embedded line breaks and a UTF-8 BOM', () => {
    const [, gadget] = [...parseCsv(fixture)];
    expect(gadget[2]).toBe('a small "useful" device, usually portable');
    expect(gadget[3]).toContain('缩写, 简称');
    expect([...parseCsv('\uFEFFkey,value\r\nword,"one\r\ntwo"\r\nlast,')]).toEqual([
      ['key', 'value'], ['word', 'one\r\ntwo'], ['last', '']
    ]);
  });

  it.each(['\\r\\n', '\\n', '\\r', '\r\n', '\n', '\r'])('splits literal and actual line breaks %j in both languages', (separator) => {
    expect(splitSenses('第一的' + separator + 'art. [计] 累加器')).toEqual([
      { pos: '', meaning: '第一的' }, { pos: 'art.', meaning: '[计] 累加器' }
    ]);
    expect(splitEnSenses('n. a letter' + separator + 'n. a symbol')).toEqual([
      { pos: 'n.', meaning: 'a letter' }, { pos: 'n.', meaning: 'a symbol' }
    ]);
  });

  it('separates leading parts of speech and drops duplicate web glosses', () => {
    const [, gadget] = [...parseCsv(fixture)];
    expect(splitSenses(gadget[3])).toEqual([
      { pos: 'n.', meaning: '小工具' },
      { pos: '', meaning: '[计] 桌面小组件' },
      { pos: 'abbr.', meaning: '缩写，简称' }
    ]);
    expect(splitSenses('adj. 高的\n\npron. 你\ninterj. 喂\nvt.vi. 敲打, 撞击\n未注明词性')).toEqual([
      { pos: 'adj.', meaning: '高的' },
      { pos: 'pron.', meaning: '你' },
      { pos: '', meaning: 'interj. 喂' },
      { pos: '', meaning: 'vt.vi. 敲打，撞击' },
      { pos: '', meaning: '未注明词性' }
    ]);
  });

  it('packs IPA with stress and length marks and preserves pronunciation separators', () => {
    const { shards } = buildShards(readEntries(fixture));
    expect(shards.c.e.consolidate[0]).toBe('kənˈsɒlideit');
    expect(shards.g.e.glance[0]).toBe('ˈɡlɑːns');
    expect(shards.h.e.heterogeneity[0]).toBe('ˌhetərəudʒiˈniːiti');
    expect(shards.s.e.stochastic[0]).toBe('stəuˈkæstik');
    expect(shards.a.e.alternately[0]).toBe('ˈɛl,ˈɛl');
    expect(shards.o.e.OxfordOnly[0]).toBe('');
  });

  it('handles legacy symbols and distinguishes secondary stress from variant commas', () => {
    const { shards } = buildShards(readEntries(fixture));
    expect(shards.a.e.abarognosis[0]).toBe('əˌbærɔɡˈnəusis');
    expect(shards.a.e.abdication[0]).toBe('ˌæbdiˈkeiʃən');
    expect(shards.a.e.afterworld[0]).toBe('ˈɑːftəwɜːld');
    expect(shards.a.e.anaesthetise[0]).toBe('æˈniːsθətaiz,əˈnes-');
    expect(shards.i.e.Ile[0]).toBe('ail,il,əl');
  });

  it('cleans source annotations and repeated stress without guessing missing sounds', () => {
    const { shards } = buildShards(readEntries(fixture));
    expect(shards.b.e.bonhomie[0]).toBe('bɔnɔˈmiː; bɔnəˈmiː');
    expect(shards.u.e.ungraded[0]).toBe('ʌnˈɡredɪd');
    expect(shards.s.e.showbiz[0]).toBe('ˌʃəubiz');
    expect(shards.l.e.Lewisham[0]).toBe('ˈlu(ː)iʃəm');
    expect(shards.p.e.pernod[0]).toBe('');
  });

  it('normalizes adjective and adverb labels in fixture meanings', () => {
    const { shards } = buildShards(readEntries(fixture));
    expect(shards.s.e.stochastic[1][0][0]).toBe('adj.');
    expect(shards.a.e.alternately[1][0][0]).toBe('adv.');
  });

  it('localizes Chinese separators while preserving English and domain labels', () => {
    const { shards } = buildShards(readEntries(fixture));
    expect(shards.c.e.consolidate[1]).toEqual([
      ['vt.', '巩固，使联合，统一'], ['vi.', '巩固'], '[计] 合并计算'
    ]);
    expect(shards.h.e.heterogeneity[1]).toEqual([
      ['n.', '异种，异质'], '[经] 不均匀性；多相性'
    ]);
    expect(shards.s.e.stochastic[1]).toEqual([['adj.', '随机的'], '[计] 随机的']);
    expect(shards.a.e.alternately[1]).toEqual([
      ['adv.', '交替地，轮流地；依次地'], '[经] 轮替(或交替)；轮班', '[计] RAM, ROM', 'see alternate, alternative'
    ]);
  });

  it('retains valid exam, frequency, Collins and Oxford entries and shards forms by first letter', () => {
    const entries = readEntries(fixture);
    const { entryCount, shards } = buildShards(entries);
    expect(entryCount).toBe(21);
    expect(Object.keys(shards)).toHaveLength(26);
    expect(shards.g.e.gadget).toEqual([
      'ˈɡædʒɪt', [['n.', '小工具'], '[计] 桌面小组件', ['abbr.', '缩写，简称']],
      ['cet4', 'ky'], 10, ['gadgets'], ['a small "useful" device, usually portable']
    ]);
    expect(shards.w.f.went).toBe('go');
    expect(shards.g.f).not.toHaveProperty('went');
    expect(shards.r.e.runner[4]).toEqual(['run', 'runners']);
    expect(shards.r.f).not.toHaveProperty('run');
    expect(shards.f.e.fresco[4]).toEqual(['frescoes', 'frescos']);
    expect(shards.f.f).not.toHaveProperty('frescos');
    expect(shards.b.e).toHaveProperty('boundary');
    expect(shards.o.e).toHaveProperty('OxfordOnly');

    const tuned = buildShards(entries, 0);
    expect(tuned.entryCount).toBe(4);
    expect(tuned.shards.r.e).toHaveProperty('runner');
    expect(tuned.shards.w.f).not.toHaveProperty('went');
  });

  it('parses and normalizes English definitions without stripping article "a"', () => {
    expect(splitEnSenses('a small "useful" device, usually portable')).toEqual([
      { pos: '', meaning: 'a small "useful" device, usually portable' }
    ]);
    expect(splitEnSenses("s being present everywhere at once\\nv unite into one\\nr. quickly")).toEqual([
      { pos: 'adj.', meaning: 'being present everywhere at once' },
      { pos: 'v.', meaning: 'unite into one' }
    ]);
    expect(splitEnSenses("a. (usually followed by `to') having the needed skill\\na having power")).toEqual([
      { pos: 'adj.', meaning: "(usually followed by 'to') having the needed skill" },
      { pos: 'adj.', meaning: 'having power' }
    ]);
  });

  it('cleans dangling English-definition punctuation, quotes and truncated fragments', () => {
    expect(splitEnSenses('v close in; darkness enclosed him"\\nv surround completely')).toEqual([
      { pos: 'v.', meaning: 'close in; darkness enclosed him' },
      { pos: 'v.', meaning: 'surround completely' }
    ]);
    expect(splitEnSenses('s being the exact same one; not any other:\\ns. a matching item')).toEqual([
      { pos: 'adj.', meaning: 'being the exact same one; not any other' },
      { pos: 'adj.', meaning: 'a matching item' }
    ]);
    expect(splitEnSenses('a not easy; requiring effort\\na dispassionate; \\na resisting weight or pressure')).toEqual([
      { pos: 'adj.', meaning: 'not easy; requiring effort' },
      { pos: 'adj.', meaning: 'resisting weight or pressure' }
    ]);
  });

  it('joins wrapped definition lines and normalizes bare-a markers, references and trailing commas', () => {
    // Wrapped lines (break + indentation) belong to the same sense and keep parentheses balanced.
    expect(splitEnSenses('interj. An exclamation, expressive of surprise,\\n   pity, complaint.\\ninterj. Another sense.')).toEqual([
      { pos: 'interj.', meaning: 'An exclamation, expressive of surprise, pity, complaint.' },
      { pos: 'interj.', meaning: 'Another sense.' }
    ]);
    expect(splitEnSenses('n. A grass (Ammophila\\n   arundinacea). See Beach.\\ns. A trailing comma,')).toEqual([
      { pos: 'n.', meaning: 'A grass (Ammophila arundinacea). See Beach.' },
      { pos: 'adj.', meaning: 'A trailing comma' }
    ]);
    // WordNet bare "a " is an adjective marker when the row set also uses bare s/n/v/r.
    expect(splitEnSenses('a free from danger or the risk of harm\\ns financially sound')).toEqual([
      { pos: 'adj.', meaning: 'free from danger or the risk of harm' },
      { pos: 'adj.', meaning: 'financially sound' }
    ]);
    // An article-led definition without POS markers must keep its leading "a".
    expect(splitEnSenses('a small "useful" device, usually portable')).toEqual([
      { pos: '', meaning: 'a small "useful" device, usually portable' }
    ]);
    // A single-line WordNet bare-a row is recognized when the source entry is an adjective.
    expect(splitEnSenses('a good at remembering', { adjectiveHint: true })).toEqual([
      { pos: 'adj.', meaning: 'good at remembering' }
    ]);
    // Prefer a substantive definition over a bare "See X." cross-reference.
    expect(splitEnSenses('prep. See Amidst.\\nprep. In the midst of; among.')).toEqual([
      { pos: 'prep.', meaning: 'In the midst of; among.' }
    ]);
    expect(splitEnSenses('n. See Annals.')).toEqual([
      { pos: 'n.', meaning: 'See Annals.' }
    ]);
    // R3: single-line WordNet bare-a adjective rows must normalize the marker to adj.
    // without swallowing the first adjective into the POS field.
    expect(splitEnSenses('a actually being performed at the time of hearing or viewing')).toEqual([
      { pos: 'adj.', meaning: 'actually being performed at the time of hearing or viewing' }
    ]);
    expect(splitEnSenses('a impossible to sell')).toEqual([
      { pos: 'adj.', meaning: 'impossible to sell' }
    ]);
    expect(splitEnSenses('a incapable of being repudiated or transferred to another')).toEqual([
      { pos: 'adj.', meaning: 'incapable of being repudiated or transferred to another' }
    ]);
  });

  it('builds shard hashes and metadata self-contained from the fixture', () => {
    const entries = readEntries(fixture);
    const dict = encodeDictionary(entries, 60000, '2026-12-21', 'fixture-blob', Buffer.from('MIT fixture license'));
    const meta = JSON.parse(dict.files.get('meta.json').toString('utf8'));
    expect(meta.sourceBlob).toBe('fixture-blob');
    expect(meta.sourceCommit).toBeUndefined();
    expect(meta.entryCount).toBe(dict.entryCount);
    expect(meta.buildDate).toBe('2026-12-21');
    expect(Object.keys(meta.shardHashes)).toHaveLength(26);
    for (const [file, hash] of Object.entries(meta.shardHashes)) {
      expect(sha256(dict.files.get(file)), file).toBe(hash);
    }
    expect(dict.files.get('LICENSE-ECDICT.txt').toString('utf8')).toBe('MIT fixture license');
  });

  it('parses --out-dir arguments', () => {
    const target = resolve('tmp-dict-out');
    expect(parseBuildArgs([])).toEqual({ outDir: null });
    expect(parseBuildArgs(['--out-dir', 'tmp-dict-out'])).toEqual({ outDir: target });
    expect(parseBuildArgs(['--out-dir=tmp-dict-out'])).toEqual({ outDir: target });
    expect(() => parseBuildArgs(['--out-dir'])).toThrow();
    expect(() => parseBuildArgs(['--unknown'])).toThrow();
  });

  it.skipIf(!hasEcdictCache)('rebuilds base shards, ranked index and extensions into --out-dir without touching public/dict', { timeout: 120_000 }, () => {
    const before = publicDictSnapshot();
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(56);
    expect(before['ranked.txt']).toBeTruthy();
    expect(before['ext/meta.json']).toBeTruthy();
    const outDir = mkdtempSync(join(tmpdir(), 'lo-dict-out-'));
    try {
      execFileSync(process.execPath, ['scripts/build-dict.mjs', '--out-dir', outDir], {
        cwd: process.cwd(),
        stdio: 'pipe'
      });
      const meta = JSON.parse(readFileSync(join(outDir, 'meta.json'), 'utf8'));
      expect(Object.keys(meta.shardHashes)).toHaveLength(26);
      for (const [file, hash] of Object.entries(meta.shardHashes)) {
        expect(sha256(readFileSync(join(outDir, file))), file).toBe(hash);
      }
      expect(existsSync(join(outDir, 'LICENSE-ECDICT.txt'))).toBe(true);
      expect(readFileSync(join(outDir, 'ranked.txt'), 'utf8')).toMatch(/^zk,gk,cet4,cet6,ky,toefl,ielts,gre\r?\n/);
      const extMeta = JSON.parse(readFileSync(join(outDir, 'ext', 'meta.json'), 'utf8'));
      expect(extMeta.version).toMatch(/^ext-[0-9a-f]{12}$/);
      expect(Object.keys(extMeta.shardHashes)).toHaveLength(26);
      for (const [file, hash] of Object.entries(extMeta.shardHashes)) {
        expect(sha256(readFileSync(join(outDir, 'ext', `${file}.json`))), `ext/${file}.json`).toBe(hash);
      }
      expect(publicDictSnapshot()).toEqual(before);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});

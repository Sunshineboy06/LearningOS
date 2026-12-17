import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { buildShards, parseCsv, readEntries, splitEnSenses, splitSenses } from './build-dict.mjs';

const fixture = await readFile('scripts/fixtures/ecdict-small.csv', 'utf8');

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
});

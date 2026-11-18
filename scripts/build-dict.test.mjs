import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { buildShards, parseCsv, readEntries, splitSenses } from './build-dict.mjs';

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

  it('separates leading parts of speech and keeps non-duplicated annotations', () => {
    const [, gadget] = [...parseCsv(fixture)];
    expect(splitSenses(gadget[3])).toEqual([
      { pos: 'n.', meaning: '小工具' },
      { pos: '', meaning: '[计] 桌面小组件' },
      { pos: 'abbr.', meaning: '缩写, 简称' }
    ]);
    expect(splitSenses('adj. 高的\n\npron. 你\n未注明词性')).toEqual([
      { pos: 'adj.', meaning: '高的' },
      { pos: 'pron.', meaning: '你' },
      { pos: '', meaning: '未注明词性' }
    ]);
  });

  it('retains valid exam, frequency, Collins and Oxford entries and shards forms by first letter', () => {
    const entries = readEntries(fixture);
    const { entryCount, shards } = buildShards(entries);
    expect(entryCount).toBe(6);
    expect(Object.keys(shards)).toHaveLength(26);
    expect(shards.g.e.gadget).toEqual([
      'ˈɡædʒɪt', [['n.', '小工具'], '[计] 桌面小组件', ['abbr.', '缩写, 简称']],
      ['cet4', 'ky'], 10, ['gadgets']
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
});

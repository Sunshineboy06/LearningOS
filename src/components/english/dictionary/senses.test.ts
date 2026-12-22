import { describe, expect, it } from 'vitest';
import type { DictEntry } from '../../../lib';
import {
  blindZhPrompt,
  cleanMeaning,
  exampleMatchesEntry,
  phoneticText,
  primaryMeaningText,
  shapeEntry,
  summaryItems,
  totalSenseCount
} from './senses';

function entry(partial: Partial<DictEntry> & { senses: DictEntry['senses'] }): DictEntry {
  return {
    word: 'test',
    tags: [],
    collins: 0,
    oxford: false,
    forms: ['test'],
    ...partial
  };
}

describe('dictionary sense presentation rules', () => {
  it('cleans stray escapes and blank text without reordering senses', () => {
    expect(cleanMeaning(' 第一的\\r ')).toBe('第一的');
    expect(cleanMeaning('a\n\tb\u00a0\u00a0c')).toBe('a b c');
  });

  it('separates bracketed specialist senses and groups common senses by part of speech in data order', () => {
    const shape = shapeEntry(
      entry({
        word: 'address',
        senses: [
          { pos: 'n.', meaning: '地址；演说' },
          { pos: 'v.', meaning: '处理，应对；向……讲话' },
          { pos: '', meaning: '[计] 地址，寻址' },
          { pos: 'n.', meaning: '称呼' }
        ],
        enSenses: [{ pos: 'n.', meaning: 'the place where someone lives' }]
      })
    );

    expect(shape.common).toEqual([
      { pos: 'n.', meanings: ['地址；演说', '称呼'] },
      { pos: 'v.', meanings: ['处理，应对；向……讲话'] }
    ]);
    expect(shape.domain).toEqual([{ label: '计', pos: '', meaning: '地址，寻址' }]);
    expect(shape.english).toEqual([{ pos: 'n.', meanings: ['the place where someone lives'] }]);
    expect(shape.hasChinese).toBe(true);
    expect(totalSenseCount(entry({ senses: [{ pos: 'n.', meaning: 'a' }, { pos: '', meaning: '[计] b' }] }))).toBe(2);
  });

  it('summarises the first two common groups with at most two clauses each', () => {
    const approach = entry({
      word: 'approach',
      senses: [
        { pos: 'n.', meaning: '方法，途径；接近' },
        { pos: 'v.', meaning: '靠近；着手处理；与……接洽' }
      ]
    });
    expect(summaryItems(approach)).toEqual([
      { pos: 'n.', meaning: '方法，途径；接近' },
      { pos: 'v.', meaning: '靠近；着手处理' }
    ]);
    expect(primaryMeaningText(approach)).toBe('n. 方法，途径；接近');
  });

  it('falls back to specialist senses with their label when there is no ordinary sense', () => {
    const onlyDomain = entry({
      word: 'addr',
      senses: [{ pos: 'n.', meaning: '[计] 地址，寻址' }]
    });
    expect(summaryItems(onlyDomain)).toEqual([{ pos: 'n.', label: '计', meaning: '地址，寻址' }]);
    expect(summaryItems(entry({ senses: [] }))).toEqual([]);
  });

  it('keeps missing phonetics blank and never doubles slashes', () => {
    expect(phoneticText('')).toBe('');
    expect(phoneticText(undefined)).toBe('');
    expect(phoneticText('əˈbændən')).toBe('/əˈbændən/');
    expect(phoneticText('/əˈbændən/')).toBe('/əˈbændən/');
    expect(phoneticText(' /əˈbændən/ ')).toBe('/əˈbændən/');
  });

  it('hides headword hints on the Chinese side of blind study', () => {
    const app = entry({
      word: 'APP',
      forms: ['app', 'apps'],
      senses: [{ pos: 'n.', meaning: '应用程序（app），手机软件' }]
    });
    expect(blindZhPrompt(app)).toBe('应用程序，手机软件');
    expect(blindZhPrompt(app).toLowerCase()).not.toContain('app');
    const noun = entry({
      word: 'can',
      forms: ['can', 'cans'],
      senses: [{ pos: 'aux.', meaning: '能，会；可以' }]
    });
    expect(blindZhPrompt(noun)).toBe('能，会；可以');
    expect(blindZhPrompt(entry({ senses: [] }))).toBe('（暂无释义）');
  });

  it('only treats an example as matching when a real word form occurs', () => {
    const abandon = entry({ word: 'abandon', forms: ['abandon', 'abandoned'], senses: [] });
    expect(exampleMatchesEntry('They abandoned the plan.', abandon)).toBe(true);
    expect(exampleMatchesEntry('A totally different sentence.', abandon)).toBe(false);
    expect(exampleMatchesEntry('', abandon)).toBe(false);
  });
});

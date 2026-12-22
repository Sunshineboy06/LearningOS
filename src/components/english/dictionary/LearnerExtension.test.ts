import { afterEach, describe, expect, it } from 'vitest';
import { mount, unmount } from 'svelte';
import type { DictContextMatch, DictLearnerExtension } from '../../../lib';
import LearnerExtension from './LearnerExtension.svelte';

const extension: DictLearnerExtension = {
  word: 'address',
  pronunciations: [
    { pos: 'n.', ipa: 'əˈdres', note: '英式' },
    { pos: 'v.', ipa: 'əˈdres' }
  ],
  collocations: [
    { phrase: 'address an issue', meaning: '处理一个问题', pos: 'v.' },
    { phrase: 'email address', meaning: '电子邮箱地址', pos: 'n.' }
  ],
  examples: [
    { en: 'We need to address this urgent issue.', zh: '我们需要处理这个紧迫的问题。', source: 'exam', sensePos: 'v.' },
    { en: 'Please write your address clearly.', zh: '请把地址写清楚。', source: 'original' }
  ],
  secondarySenses: [
    { pos: 'v.', meaning: '向……讲话', cue: '正式场合', example: { en: 'She addressed the meeting.', zh: '她在会上讲了话。' } }
  ],
  confusables: [{ word: 'adress', diff: 'adress 是常见拼写错误，正确拼写是 address。' }],
  derivations: [{ word: 'addressable', pos: 'adj.', relation: '派生', meaning: '可寻址的' }],
  anomaly: { kind: 'abbreviation', note: '注意区分缩写与完整词。' }
};

const match: DictContextMatch = {
  senseIndex: 1,
  sense: { pos: 'v.', meaning: '处理，应对；向……讲话' },
  matchedCollocation: { phrase: 'address an issue', meaning: '处理一个问题' },
  reason: '句中 address 后接 issue，作“处理”解。',
  confidence: 'high'
};

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('LearnerExtension', () => {
  it('renders context match, collocations, bilingual examples, secondary senses, confusables, derivations and anomaly notes as plain text', () => {
    app = mount(LearnerExtension, {
      target: document.body,
      props: { extension, contextMatch: match }
    });
    const text = document.body.textContent ?? '';
    expect(text).toContain('在当前语境中');
    expect(text).toContain('处理，应对');
    expect(text).toContain('address an issue');
    expect(text).toContain('匹配度 高');
    expect(text).toContain('常见搭配');
    expect(text).toContain('email address');
    expect(text).toContain('双语例句');
    expect(text).toContain('We need to address this urgent issue.');
    expect(text).toContain('我们需要处理这个紧迫的问题。');
    expect(text).toContain('真题例句');
    expect(text).toContain('熟词僻义');
    expect(text).toContain('向……讲话');
    expect(text).toContain('易混词辨析');
    expect(text).toContain('adress 是常见拼写错误');
    expect(text).toContain('派生词');
    expect(text).toContain('addressable');
    expect(text).toContain('词条提示');
    expect(text).toContain('注意区分缩写与完整词。');
    expect(text).toContain('/əˈdres/');
    expect(document.querySelector('.context-match')).not.toBeNull();
  });

  it('renders nothing for an empty extension, and shows a quiet loading line while fetching', () => {
    app = mount(LearnerExtension, {
      target: document.body,
      props: { extension: null, contextMatch: null }
    });
    expect(document.body.textContent?.trim()).toBe('');

    unmount(app);
    app = mount(LearnerExtension, {
      target: document.body,
      props: { extension: null, contextMatch: null, loading: true }
    });
    expect(document.body.textContent).toContain('正在补充搭配、双语例句与辨析');
  });

  it('hides the low-confidence default fallback card while keeping the extension content', () => {
    app = mount(LearnerExtension, {
      target: document.body,
      props: {
        extension,
        contextMatch: {
          senseIndex: 0,
          sense: { pos: 'adj.', meaning: '深思熟虑的，故意的，从容的' },
          reason: '未触发特定搭配或词性线索，优先展示核心常用义',
          confidence: 'low'
        }
      }
    });
    expect(document.querySelector('.context-match')).toBeNull();
    expect(document.body.textContent).not.toContain('匹配度 低');
    expect(document.body.textContent).toContain('常见搭配');
    expect(document.body.textContent).toContain('双语例句');
  });

  it('does not render unsafe HTML from extension text', () => {
    app = mount(LearnerExtension, {
      target: document.body,
      props: {
        extension: {
          word: 'x',
          examples: [{ en: '<img src=x onerror=alert(1)>', zh: '<b>中文</b>', source: 'original' }]
        }
      }
    });
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('b')).toBeNull();
    expect(document.body.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { DictEntry } from '../lib';

const mocks = vi.hoisted(() => ({ speakWord: vi.fn(), stopSpeaking: vi.fn() }));

vi.mock('../lib', () => ({
  speakWord: mocks.speakWord,
  stopSpeaking: mocks.stopSpeaking,
  ttsSupported: () => true,
  lookupLearnerExtension: vi.fn(async () => null)
}));

import VocabListStudy from './VocabListStudy.svelte';

const abandon: DictEntry = {
  word: 'abandon',
  phonetic: 'əˈbændən',
  senses: [{ pos: 'v.', meaning: '放弃；抛弃' }],
  tags: ['cet4'],
  collins: 3,
  oxford: true,
  forms: ['abandon']
};

const brisk: DictEntry = {
  word: 'brisk',
  phonetic: 'brɪsk',
  senses: [{ pos: 'adj.', meaning: '轻快的；兴旺的' }],
  tags: ['cet6'],
  collins: 2,
  oxford: false,
  forms: ['brisk']
};

const words = [
  { word: 'abandon', entry: abandon },
  { word: 'brisk', entry: brisk }
];

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

function render(props: Record<string, unknown> = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(VocabListStudy, { target: document.body, props: { words, ...props } });
  flushSync();
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

describe('VocabListStudy', () => {
  it('shows only English first, reveals Chinese per word, then exposes the speaker', () => {
    render();
    expect(document.body.textContent).toContain('abandon');
    expect(document.body.textContent).toContain('brisk');
    expect(document.body.textContent).not.toContain('放弃');
    expect(document.body.textContent).not.toContain('轻快的');
    expect(document.querySelector('.speak-btn')).toBeNull();

    const rows = document.querySelectorAll('.word-row');
    expect(rows).toHaveLength(2);
    click(rows[0].querySelector('.reveal')!);
    expect(document.body.textContent).toContain('放弃');
    expect(document.body.textContent).not.toContain('轻快的');
    expect(document.querySelectorAll('.speak-btn')).toHaveLength(1);

    click(document.querySelector('.speak-btn')!);
    expect(mocks.speakWord).toHaveBeenCalledWith('abandon');
  });

  it('shows only Chinese in Chinese mode and reveals the English word with a speaker', () => {
    render();
    const zhButton = [...document.querySelectorAll<HTMLButtonElement>('.seg-btn')].find((b) => b.textContent?.includes('只显示中文'));
    click(zhButton!);
    expect(mocks.stopSpeaking).toHaveBeenCalled();
    expect(document.body.textContent).toContain('放弃');
    expect(document.body.textContent).toContain('轻快的');
    expect(document.body.textContent).not.toContain('abandon');
    expect(document.body.textContent).not.toContain('brisk');
    expect(document.querySelector('.speak-btn')).toBeNull();

    const rows = document.querySelectorAll('.word-row');
    click(rows[1].querySelector('.reveal')!);
    expect(document.body.textContent).toContain('brisk');
    expect(document.body.textContent).toContain('轻快的');
    expect(document.querySelectorAll('.speak-btn')).toHaveLength(1);
    click(document.querySelector('.speak-btn')!);
    expect(mocks.speakWord).toHaveBeenCalledWith('brisk');
  });

  it('collapses the revealed word again and stops playback', () => {
    render();
    const reveal = document.querySelector<HTMLButtonElement>('.reveal')!;
    click(reveal);
    expect(document.body.textContent).toContain('放弃');
    click(reveal);
    expect(document.body.textContent).not.toContain('放弃');
    expect(document.querySelector('.speak-btn')).toBeNull();
    expect(mocks.stopSpeaking).toHaveBeenCalled();
  });

  it('rates a revealed word and clears its reveal after success', async () => {
    const onRate = vi.fn(async () => {});
    render({ onRate });
    click(document.querySelector('.reveal')!);
    const good = [...document.querySelectorAll<HTMLButtonElement>('.rate-btn')].find((b) => b.textContent?.trim() === '良好');
    expect(good).not.toBeNull();
    click(good!);
    expect(onRate).toHaveBeenCalledWith('abandon', 3);
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect(document.body.textContent).not.toContain('放弃');
    expect(document.querySelector('.speak-btn')).toBeNull();
  });

  it('does not leak the English answer in Chinese-first blind mode', () => {
    const appEntry: DictEntry = {
      word: 'APP',
      phonetic: 'æp',
      senses: [{ pos: 'n.', meaning: '应用程序（app），手机软件' }],
      tags: [],
      collins: 0,
      oxford: false,
      forms: ['app', 'apps']
    };
    render({ words: [{ word: 'APP', entry: appEntry }] });
    const zhButton = [...document.querySelectorAll<HTMLButtonElement>('.seg-btn')].find((b) =>
      b.textContent?.includes('只显示中文')
    )!;
    click(zhButton);

    const visible = document.body.textContent ?? '';
    expect(visible).toContain('应用程序');
    expect(visible.toLowerCase()).not.toContain('app');
    expect(document.querySelector('.ipa')).toBeNull();
    expect(document.querySelector('.speak-btn')).toBeNull();
    const reveal = document.querySelector<HTMLButtonElement>('.reveal')!;
    expect(reveal.getAttribute('aria-label')?.toLowerCase()).not.toContain('app');

    click(reveal);
    expect(document.body.textContent).toContain('APP');
    expect(document.querySelector('.speak-btn')).not.toBeNull();
  });

  it('shows the empty state when there are no words', () => {
    render({ words: [], emptyText: '今天没有剩余新词了。' });
    expect(document.body.textContent).toContain('今天没有剩余新词了。');
    expect(document.querySelector('.word-list')).toBeNull();
  });

  it('shows optional meta badges and the example as plain text after reveal', () => {
    const withMeta = [
      {
        word: 'abandon',
        entry: abandon,
        meta: {
          word: 'abandon',
          rank: 812,
          cefr: 'B2',
          difficulty: 'core' as const,
          examFrequency: 12
        },
        example: 'They had to abandon the plan.'
      }
    ];
    render({ words: withMeta });
    expect(document.body.textContent).not.toContain('放弃');
    expect(document.body.textContent).not.toContain('真题 12 次');
    expect(document.body.textContent).not.toContain('They had to abandon the plan.');

    click(document.querySelector('.reveal')!);
    expect(document.body.textContent).toContain('放弃');
    expect(document.body.textContent).toContain('真题 12 次');
    expect(document.body.textContent).toContain('核心');
    expect(document.body.textContent).toContain('CEFR B2');
    expect(document.body.textContent).toContain('词频 #812');
    const example = document.querySelector('.study-example');
    expect(example?.textContent).toBe('They had to abandon the plan.');
    expect(example?.querySelector('*')).toBeNull();
  });
});

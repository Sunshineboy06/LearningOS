import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { PronunciationResult } from '../../../lib/light';
import MobileVocabDeck, { type VocabDeckCard } from './MobileVocabDeck.svelte';
import MobileBilingualStream, {
  splitBilingualPairs,
  type BilingualPair
} from './MobileBilingualStream.svelte';
import MobileAudioThumbBar from './MobileAudioThumbBar.svelte';
import MobileSpeakingEvalCard, {
  summarizePronunciation,
  type SpeakingEvalMode
} from './MobileSpeakingEvalCard.svelte';

let app: ReturnType<typeof mount> | null = null;
let hapticSpy: ReturnType<typeof vi.fn>;

function mountComponent(component: Parameters<typeof mount>[0], props: Record<string, unknown>) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(component, { target: document.body, props });
  flushSync();
}

function cleanup() {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
}

function bodyText(): string {
  return document.body.textContent ?? '';
}

function findButton(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function click(element: Element) {
  (element as HTMLElement).click();
  flushSync();
}

function hapticPatterns(): string[] {
  return hapticSpy.mock.calls.map((call) => call[0] as string);
}

beforeEach(() => {
  hapticSpy = vi.fn();
  (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__ = { haptic: hapticSpy };
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
  vi.restoreAllMocks();
});

describe('splitBilingualPairs', () => {
  const enLong = [
    'First sentence explains the background clearly.',
    'Second sentence adds key detail about habits.',
    'Third sentence shows a practical example.',
    'Fourth sentence moves the argument forward.',
    'Fifth sentence introduces a counterpoint.',
    'Sixth sentence brings evidence from the survey.',
    'Seventh sentence concludes the paragraph.'
  ].join(' ');
  const zhLong = [
    '第一句清楚交代背景。',
    '第二句补充关于习惯的关键细节。',
    '第三句给出实际例子。',
    '第四句推动论证向前。',
    '第五句引入反方观点。',
    '第六句带来调查证据。',
    '第七句总结整段。'
  ].join('');

  it('splits an overlong paragraph into sentence groups with both languages in every pair', () => {
    const pairs = splitBilingualPairs(enLong, zhLong);
    expect(pairs.length).toBeGreaterThan(1);
    for (const pair of pairs) {
      expect(pair.en.trim().length).toBeGreaterThan(0);
      expect(pair.zh.trim().length).toBeGreaterThan(0);
      expect(pair.en.length).toBeLessThanOrEqual(220);
      expect(pair.zh.length).toBeLessThanOrEqual(140);
    }
    expect(pairs.map((pair) => pair.en).join(' ')).toBe(enLong);
    expect(pairs.map((pair) => pair.zh).join('')).toBe(zhLong);
  });

  it('aligns unequal sentence counts without leaving one side empty', () => {
    const en = 'One sentence here. Two sentence here. Three sentence here. Four sentence here. Five sentence here.';
    const zh = '第一句。第二句。第三句。';
    const pairs = splitBilingualPairs(en, zh);
    expect(pairs.length).toBeGreaterThan(1);
    for (const pair of pairs) {
      expect(pair.en.trim().length).toBeGreaterThan(0);
      expect(pair.zh.trim().length).toBeGreaterThan(0);
    }
    expect(pairs.map((pair) => pair.en).join(' ')).toBe(en);
    expect(pairs.map((pair) => pair.zh).join('')).toBe(zh);
  });

  it('splits a single very long sentence by clauses and keeps short passages as one pair', () => {
    const enLongSentence =
      'This single sentence keeps running, with clause after clause, adding detail and more detail, until it finally reaches the end of the thought.';
    const zhLongSentence =
      '这是一个很长的单句，包含一个又一个分句，不断补充细节和更多细节，直到最终把这个意思讲完。';
    const longPairs = splitBilingualPairs(enLongSentence, zhLongSentence, {
      maxEnChars: 70,
      maxZhChars: 30
    });
    expect(longPairs.length).toBeGreaterThan(1);
    for (const pair of longPairs) {
      expect(pair.en.trim().length).toBeGreaterThan(0);
      expect(pair.zh.trim().length).toBeGreaterThan(0);
    }

    const shortPairs = splitBilingualPairs('Hello world.', '你好，世界。');
    expect(shortPairs).toEqual([{ en: 'Hello world.', zh: '你好，世界。' }]);
  });
});

describe('MobileBilingualStream', () => {
  it('renders each pair as stacked English plus Chinese and reports selection', () => {
    const pairs: BilingualPair[] = [
      { en: 'First English paragraph.', zh: '第一段中文。' },
      { en: 'Second English paragraph.', zh: '第二段中文。' }
    ];
    const onSelectPair = vi.fn();
    mountComponent(MobileBilingualStream, { pairs, onSelectPair });

    const nodes = [...document.querySelectorAll<HTMLElement>('.m-bilingual-pair')];
    expect(nodes).toHaveLength(2);
    for (const node of nodes) {
      const en = node.querySelector('.m-bilingual-en');
      const zh = node.querySelector('.m-bilingual-zh');
      expect(en?.textContent).toBeTruthy();
      expect(zh?.textContent).toBeTruthy();
      expect(en!.compareDocumentPosition(zh!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    click(nodes[1]);
    expect(onSelectPair).toHaveBeenCalledWith(1, pairs[1]);
    expect(nodes[1].classList.contains('is-active')).toBe(true);
    expect(hapticPatterns()).toContain('selection');
  });

  it('auto-splits long en/zh props into multiple pairs', () => {
    const en = 'Alpha sentence one. Beta sentence two. Gamma sentence three. Delta sentence four. Epsilon sentence five.';
    const zh = '甲句一。乙句二。丙句三。丁句四。戊句五。';
    mountComponent(MobileBilingualStream, { en, zh });
    const nodes = [...document.querySelectorAll<HTMLElement>('.m-bilingual-pair')];
    expect(nodes.length).toBe(splitBilingualPairs(en, zh).length);
    expect(nodes.length).toBeGreaterThan(1);
  });
});

describe('MobileVocabDeck', () => {
  const cards: VocabDeckCard[] = [
    {
      id: 'apple',
      word: 'apple',
      phonetic: '/ˈæpl/',
      definition: '苹果',
      example: 'An apple a day.',
      exampleZh: '一天一苹果。'
    },
    {
      id: 'book',
      word: 'book',
      phonetic: '/bʊk/',
      definition: '书'
    }
  ];

  it('flips on tap and shows exactly the four thumb rating buttons', () => {
    mountComponent(MobileVocabDeck, { cards, bookTitle: 'CET-4 核心词' });
    expect(bodyText()).toContain('apple');
    expect(bodyText()).toContain('/ˈæpl/');
    expect(bodyText()).toContain('1 / 2');
    expect(bodyText()).not.toContain('苹果');

    const ratingButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-rating]')];
    expect(ratingButtons).toHaveLength(4);
    expect(ratingButtons.map((node) => node.dataset.rating)).toEqual([
      'forgot',
      'fuzzy',
      'remembered',
      'easy'
    ]);
    expect(ratingButtons.map((node) => node.textContent ?? '').join(' ')).toMatch(
      /忘了[\s\S]*模糊[\s\S]*记得[\s\S]*简单/
    );

    click(document.querySelector('.m-vocab-card')!);
    expect(bodyText()).toContain('苹果');
    expect(bodyText()).toContain('An apple a day.');
    expect(bodyText()).toContain('一天一苹果。');
  });

  it('advances optimistically at 0ms on rating, fires callbacks and completes at the end', () => {
    const onRate = vi.fn((_payload: unknown) => new Promise<void>(() => {}));
    const onIndexChange = vi.fn();
    const onComplete = vi.fn();
    mountComponent(MobileVocabDeck, { cards, onRate, onIndexChange, onComplete });

    click(document.querySelector('[data-rating="remembered"]')!);
    expect(onRate).toHaveBeenCalledTimes(1);
    expect(onRate.mock.calls[0][0]).toEqual({
      card: cards[0],
      rating: 'remembered',
      index: 0
    });
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
    expect(bodyText()).toContain('book');
    expect(bodyText()).toContain('2 / 2');
    expect(document.querySelector('[data-rating="easy"]')).not.toBeNull();
    expect(hapticPatterns()).toContain('tap');

    click(document.querySelector('[data-rating="easy"]')!);
    expect(onRate).toHaveBeenCalledTimes(2);
    expect(onRate.mock.calls[1][0]).toEqual({
      card: cards[1],
      rating: 'easy',
      index: 1
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(bodyText()).toContain('本轮背词完成');
    expect(document.querySelectorAll('[data-rating]')).toHaveLength(0);
  });

  it('纵向拖动或 pointercancel 不误翻面，只有横向轻扫才翻面', () => {
    mountComponent(MobileVocabDeck, { cards });
    const card = document.querySelector<HTMLElement>('.m-vocab-card')!;
    card.setPointerCapture = vi.fn();
    const fire = (type: string, x: number, y: number) => {
      const ev = new Event(type, { bubbles: true });
      Object.assign(ev, { pointerId: 3, clientX: x, clientY: y });
      card.dispatchEvent(ev);
      flushSync();
    };

    fire('pointerdown', 100, 100);
    fire('pointermove', 100, 190);
    fire('pointerup', 100, 190);
    expect(bodyText()).not.toContain('苹果');

    fire('pointerdown', 100, 100);
    fire('pointermove', 184, 100);
    fire('pointerup', 184, 100);
    expect(bodyText()).toContain('苹果');

    fire('pointerdown', 100, 100);
    fire('pointermove', 184, 100);
    fire('pointercancel', 184, 100);
    expect(bodyText()).toContain('苹果');
  });
});

describe('MobileAudioThumbBar', () => {
  it('toggles playback, speed, sentence loop and voice with haptics', () => {
    const onToggle = vi.fn();
    const onRateChange = vi.fn();
    const onLoopChange = vi.fn();
    const onVoiceChange = vi.fn();
    mountComponent(MobileAudioThumbBar, {
      joeAvailable: true,
      onToggle,
      onRateChange,
      onLoopChange,
      onVoiceChange
    });

    const play = document.querySelector<HTMLButtonElement>('.m-audio-play')!;
    expect(play.getAttribute('aria-label')).toBe('播放朗读');
    click(play);
    expect(play.getAttribute('aria-label')).toBe('暂停朗读');
    expect(play.classList.contains('is-playing')).toBe(true);
    expect(play.querySelector('.m-audio-ring')).not.toBeNull();
    expect(onToggle).toHaveBeenCalledWith(true);

    for (const rate of ['0.75x', '1.0x', '1.25x']) {
      expect(findButton(rate)).toBeTruthy();
    }
    click(findButton('1.25x'));
    expect(onRateChange).toHaveBeenCalledWith(1.25);
    expect(findButton('1.25x').classList.contains('is-active')).toBe(true);

    click(findButton('单句循环'));
    expect(onLoopChange).toHaveBeenCalledWith(true);
    expect(findButton('单句循环').getAttribute('aria-pressed')).toBe('true');

    click(findButton('Joe'));
    expect(onVoiceChange).toHaveBeenCalledWith('joe');
    expect(findButton('Joe').classList.contains('is-active')).toBe(true);
    expect(findButton('LJSpeech').classList.contains('is-active')).toBe(false);

    const patterns = hapticPatterns();
    expect(patterns).toContain('tap');
    expect(patterns).toContain('selection');
    expect(patterns).toContain('toggle');
    expect(bodyText()).toContain('单句循环');
  });

  it('keeps LJSpeech active and explains when Joe pack is not installed', () => {
    const onVoiceChange = vi.fn();
    const onVoiceUnavailable = vi.fn();
    mountComponent(MobileAudioThumbBar, {
      joeAvailable: false,
      onVoiceChange,
      onVoiceUnavailable
    });

    const joe = document.querySelector<HTMLButtonElement>('[data-voice="joe"]')!;
    expect(joe.textContent).toContain('未安装');
    click(joe);
    expect(onVoiceChange).not.toHaveBeenCalled();
    expect(onVoiceUnavailable).toHaveBeenCalledWith('joe');
    expect(joe.classList.contains('is-active')).toBe(false);
    expect(document.querySelector('[data-voice="ljspeech"]')?.classList.contains('is-active')).toBe(true);
    expect(bodyText()).toContain('未安装扩展男声 Joe');
    expect(hapticPatterns()).toContain('error');
  });
});

describe('MobileSpeakingEvalCard', () => {
  const realResult: PronunciationResult = {
    prob: 0.82,
    completeness: 0.9,
    warnings: ['audio is silent'],
    scores: { total: 78, accuracy: 80, fluency: 74, prosodic: 68 },
    words: [
      {
        text: 'Second',
        prob: 0.9,
        phones: [
          { ipa: 's', prob: 0.95 },
          { ipa: 'ˈsek', prob: 0.72 }
        ]
      },
      {
        text: 'omitted',
        prob: 0.1,
        omitted: true,
        phones: [{ ipa: 'oʊ', prob: 0.2, omitted: true }]
      },
      {
        text: 'plain',
        prob: 0.6,
        phones: [
          { ipa: 'p', prob: 0.9 },
          { ipa: 'ɪ', prob: 0.5 }
        ]
      }
    ]
  };

  it('never renders scores without a real PronunciationResult (J03)', () => {
    mountComponent(MobileSpeakingEvalCard, { result: null, mode: 'local' });
    expect(bodyText()).toContain('本机离线 pronunciation-en');
    expect(bodyText()).toContain('电脑伴侣 0 MB 代评');
    expect(bodyText()).toContain('未安装兜底');
    expect(document.querySelector('.m-eval-mode-chip.is-active')?.textContent?.trim()).toBe(
      '本机离线 pronunciation-en'
    );
    expect(document.querySelector('.m-eval-score')).toBeNull();
    expect(document.querySelectorAll('.m-eval-metric')).toHaveLength(0);
    expect(document.querySelectorAll('.m-eval-word')).toHaveLength(0);
    expect(bodyText()).toContain('尚未收到真实评分结果');
    expect(bodyText()).not.toContain('综合评分');
    expect(summarizePronunciation(null)).toBeNull();
    expect(
      summarizePronunciation({ prob: Number.NaN, warnings: [], words: [] } as PronunciationResult)
    ).toBeNull();
  });

  it('renders real companion 0 MB scores, metrics, warnings, per-word tones and weak IPA', () => {
    mountComponent(MobileSpeakingEvalCard, {
      result: realResult,
      mode: 'companion',
      targetText: 'Second omitted plain'
    });

    expect(document.querySelector('.m-eval-mode-chip.is-active')?.textContent?.trim()).toBe(
      '电脑伴侣 0 MB 代评'
    );
    expect(document.querySelector('.m-eval-score')?.getAttribute('aria-label')).toBe(
      '综合评分 78'
    );
    const metrics = [...document.querySelectorAll<HTMLElement>('.m-eval-metric')].map(
      (node) => node.textContent ?? ''
    );
    expect(metrics.join(' ')).toMatch(/准确度\s*80%/);
    expect(metrics.join(' ')).toMatch(/流利度\s*74%/);
    expect(metrics.join(' ')).toMatch(/韵律\s*68%/);
    expect(metrics.join(' ')).toMatch(/完整度\s*90%/);
    expect(bodyText()).toContain('没有听到清晰语音，请靠近麦克风重录。');
    expect(bodyText()).toContain('弱音定位');

    const words = [...document.querySelectorAll<HTMLElement>('.m-eval-word')];
    expect(words).toHaveLength(3);
    expect(words[0].classList.contains('tone-good')).toBe(true);
    expect(words[0].textContent).toContain('Second');
    expect(words[0].textContent).toContain('90%');
    expect(words[1].classList.contains('is-omitted')).toBe(true);
    expect(words[1].textContent).toContain('漏读');
    expect(words[1].querySelector('.m-eval-phone.is-omitted')?.textContent).toContain('oʊ');
    expect(words[2].classList.contains('tone-mid')).toBe(true);
    expect(words[2].textContent).toContain('plain');
    expect(words[2].textContent).toContain('60%');
    expect(words[2].querySelector('.m-eval-phone.is-weak')?.textContent).toContain('ɪ');

    const weakBlock = document.querySelector('.m-eval-weak')?.textContent ?? '';
    expect(weakBlock).toContain('plain');
    expect(weakBlock).toContain('60%');
    expect(weakBlock).toContain('/ɪ/');
  });

  it('shows the install/companion fallback and never fabricates a score when unavailable', () => {
    const onInstall = vi.fn();
    const onConnectCompanion = vi.fn();
    mountComponent(MobileSpeakingEvalCard, {
      result: realResult,
      mode: 'unavailable',
      onInstall,
      onConnectCompanion
    });

    expect(document.querySelector('.m-eval-mode-chip.is-active')?.textContent?.trim()).toBe(
      '未安装兜底'
    );
    expect(document.querySelector('.m-eval-score')).toBeNull();
    expect(document.querySelectorAll('.m-eval-metric')).toHaveLength(0);
    expect(bodyText()).toContain('不估算、不编造分数');
    expect(bodyText()).toContain('pronunciation-en');

    click(findButton('安装 pronunciation-en'));
    expect(onInstall).toHaveBeenCalledTimes(1);
    click(findButton('连接电脑伴侣 0 MB 代评'));
    expect(onConnectCompanion).toHaveBeenCalledTimes(1);
    expect(hapticPatterns().filter((pattern) => pattern === 'tap').length).toBeGreaterThanOrEqual(2);
  });

  it('shows waiting state without any score when companion mode has no result yet', () => {
    const mode: SpeakingEvalMode = 'companion';
    mountComponent(MobileSpeakingEvalCard, { result: null, mode });
    expect(document.querySelector('.m-eval-score')).toBeNull();
    expect(document.querySelector('.m-eval-pending')).not.toBeNull();
    expect(bodyText()).not.toContain('综合评分');
  });
});

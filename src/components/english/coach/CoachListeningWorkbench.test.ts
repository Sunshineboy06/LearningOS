import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { EnglishCoachMaterial, LocalModelStatus, ReadAloudController } from '../../../lib';

const api = vi.hoisted(() => ({
  readAloud: vi.fn(),
  prewarmReadAloud: vi.fn(),
  stopSpeaking: vi.fn(),
  BUNDLED_PIPER_VOICE_AVAILABLE: false,
  BUNDLED_PIPER_FEMALE_VOICE_AVAILABLE: true,
  PIPER_FEMALE_VOICE_ID: 'piper:female',
  PIPER_MALE_VOICE_ID: 'piper:male',
  KOKORO_US_FEMALE_VOICE_ID: 'kokoro:af-heart',
  KOKORO_GB_FEMALE_VOICE_ID: 'kokoro:bf-emma',
  KOKORO_GB_MALE_VOICE_ID: 'kokoro:bm-fable',
  getVoiceId: vi.fn<() => string | null>(() => null),
  isDesktopShell: vi.fn(() => true),
  listLocalModels: vi.fn(),
  LISTENING_STAGES: ['blind', 'en_sub', 'bilingual', 'intensive', 'shadow'] as const,
  getListeningProgress: vi.fn(),
  setListeningStage: vi.fn(),
  toggleHardSentence: vi.fn(),
  splitSentences: (text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    return clean.split(/(?<=[.!?。！？])\s*/).map((item) => item.trim()).filter(Boolean);
  },
  translateText: vi.fn(),
  listSavedWords: vi.fn(),
  recordSkillEvidence: vi.fn()
}));
vi.mock('../../../lib', () => api);

import CoachListeningWorkbench from './CoachListeningWorkbench.svelte';

const material: EnglishCoachMaterial = {
  id: 'material-1',
  sessionId: 'session-1',
  title: 'A Study Habit',
  sourceType: 'text',
  blocks: [
    { type: 'p', text: 'First paragraph for listening.' },
    { type: 'p', text: 'Second paragraph for listening.' }
  ],
  createdAt: 1
};

function packs(installed: string[] = []): LocalModelStatus[] {
  return ['tts-std-female', 'tts-std-male', 'tts-natural'].map((pack) => ({
    pack,
    state: installed.includes(pack) ? 'installed' : 'not-installed',
    modelId: `learningos-release/${pack}`,
    sizeBytes: 63e6
  })) as LocalModelStatus[];
}

let app: ReturnType<typeof mount> | null = null;

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function text(): string {
  return document.body.textContent ?? '';
}

function mountView() {
  document.body.innerHTML = '';
  app = mount(CoachListeningWorkbench, { target: document.body, props: { material } });
  flushSync();
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.BUNDLED_PIPER_VOICE_AVAILABLE = false;
  api.isDesktopShell.mockReturnValue(true);
  api.getVoiceId.mockReturnValue(null);
  api.listLocalModels.mockResolvedValue(packs());
  api.getListeningProgress.mockImplementation(async (articleId: string) => ({
    articleId, stage: 'blind', completed: [], hardSentences: [], updatedAt: 0
  }));
  api.setListeningStage.mockImplementation(async (articleId: string, stage: string) => ({
    articleId,
    stage,
    completed: api.LISTENING_STAGES.slice(0, (api.LISTENING_STAGES as readonly string[]).indexOf(stage)),
    hardSentences: [],
    updatedAt: 1
  }));
  api.toggleHardSentence.mockImplementation(async (articleId: string, blockIndex: number) => ({
    articleId, stage: 'intensive', completed: ['blind', 'en_sub', 'bilingual'], hardSentences: [blockIndex], updatedAt: 1
  }));
  api.translateText.mockResolvedValue({ text: '第一段中文译文' });
  api.listSavedWords.mockResolvedValue([]);
  api.recordSkillEvidence.mockResolvedValue(undefined);
  api.readAloud.mockImplementation(
    (_blocks, _start, callbacks) => {
      callbacks?.onStart?.();
      return {
        stop: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        get playing() {
          return true;
        }
      } as unknown as ReadAloudController;
    }
  );
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('CoachListeningWorkbench voice-pack hint', () => {
  it('starts playback immediately and keeps the voice-pack hint hidden because LJSpeech is bundled', async () => {
    mountView();
    button('播放整段').click();
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(1);
    expect(text()).toContain('正在播放第 1 段第 1 / 1 句…');

    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(text()).not.toContain('当前使用系统语音，下载离线英语语音包后发音更清晰');
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });

  it('hides subtitles in blind mode, reveals them on demand and replays a clicked sentence', () => {
    mountView();
    expect(document.querySelector('.sentence-btn')).toBeNull();
    expect(text()).toContain('盲听模式 · 字幕已隐藏');

    button('显示文字对照').click();
    flushSync();
    const sentence = [...document.querySelectorAll<HTMLButtonElement>('.sentence-btn')].find((node) =>
      node.textContent?.includes('First paragraph for listening.')
    )!;
    expect(sentence).toBeTruthy();
    sentence.click();
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(1);
    const [source] = api.readAloud.mock.calls[0] as unknown[];
    expect(source).toEqual([{ type: 'p', text: 'First paragraph for listening.' }]);

    button('重播当前句').click();
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(2);
  });

  it('never shows the hint across remounts and never blocks playback', async () => {
    mountView();
    button('播放整段').click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();

    if (app) unmount(app);
    api.readAloud.mockClear();
    mountView();
    button('播放整段').click();
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });

  it('stays quiet once an offline voice pack is installed or a system voice is chosen', async () => {
    api.listLocalModels.mockResolvedValue(packs(['tts-natural']));
    mountView();
    button('播放整段').click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();

    if (app) unmount(app);
    api.listLocalModels.mockResolvedValue(packs());
    api.getVoiceId.mockReturnValue('sys-en-us');
    mountView();
    button('播放整段').click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });

  it('tracks the actual range played, keeps it across a single-sentence replay and offers quiz on that scope', () => {
    const threeBlocks: EnglishCoachMaterial = {
      ...material,
      id: 'material-3',
      blocks: [
        { type: 'p', text: 'PRIVATE FIRST block for listening.' },
        { type: 'p', text: 'Second paragraph for listening.' },
        { type: 'p', text: 'Third paragraph for listening.' }
      ]
    };
    const captured: Array<{ onEnd?: () => void }> = [];
    api.readAloud.mockImplementation((_blocks: unknown, _start: number, callbacks: { onEnd?: () => void }) => {
      captured.push(callbacks);
      return {
        stop: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        get playing() {
          return true;
        }
      } as unknown as ReadAloudController;
    });
    const rangeCalls: Array<Record<string, unknown>> = [];
    const onGenerateQuiz = vi.fn();
    document.body.innerHTML = '';
    app = mount(CoachListeningWorkbench, {
      target: document.body,
      props: {
        material: threeBlocks,
        onPlaybackRange: (range) => rangeCalls.push(range),
        onGenerateQuiz,
        onHint: async () => {},
        onSubmit: async () => {}
      }
    });
    const handle = app as unknown as {
      playRange: (start?: number, end?: number, sentenceIndex?: number) => void;
      playSentence: (blockIndex: number, sentenceIndex: number) => void;
      getState: () => { listenedRange: { startBlock: number; endBlock: number } | null; finishedScope: boolean };
    };
    flushSync();

    // Single-sentence playback before any whole/range playback must not establish a listening scope.
    handle.playSentence(0, 0);
    flushSync();
    expect(rangeCalls).toHaveLength(0);
    if (app) unmount(app);
    app = null;
    api.readAloud.mockClear();
    captured.length = 0;
    document.body.innerHTML = '';
    app = mount(CoachListeningWorkbench, {
      target: document.body,
      props: {
        material: threeBlocks,
        onPlaybackRange: (range) => rangeCalls.push(range),
        onGenerateQuiz,
        onHint: async () => {},
        onSubmit: async () => {}
      }
    });
    const scoped = app as unknown as typeof handle;
    flushSync();

    scoped.playRange(1, 2);
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(1);
    expect((api.readAloud.mock.calls[0] as unknown[])[0]).toEqual([
      { type: 'p', text: 'Second paragraph for listening.' },
      { type: 'p', text: 'Third paragraph for listening.' }
    ]);
    expect(rangeCalls[0]).toEqual(
      expect.objectContaining({ startBlock: 1, endBlock: 2, isSentenceReplay: false })
    );
    expect(scoped.getState().listenedRange).toEqual({ startBlock: 1, endBlock: 2 });

    captured[0]?.onEnd?.();
    flushSync();
    expect(scoped.getState().finishedScope).toBe(true);
    expect(text()).toContain('听完了，要做几道题检验一下吗');
    expect(text()).toContain('第 2–3 段');

    scoped.playSentence(2, 0);
    flushSync();
    expect(rangeCalls[1]).toEqual(
      expect.objectContaining({
        startBlock: 2,
        endBlock: 2,
        sentenceIndex: 0,
        isSentenceReplay: true
      })
    );
    expect(scoped.getState().listenedRange).toEqual({ startBlock: 1, endBlock: 2 });
    expect(text()).toContain('听完了，要做几道题检验一下吗');

    button('六级风格').click();
    flushSync();
    expect(onGenerateQuiz).toHaveBeenCalledWith('cet6');
  });

  it('connects the stage ladder, progress, speed, bilingual translation and hard-sentence review', async () => {
    api.getListeningProgress.mockResolvedValueOnce({
      articleId: 'material-1', stage: 'bilingual', completed: ['blind', 'en_sub'], hardSentences: [1], updatedAt: 1
    });
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.sentence-btn')).not.toBeNull());
    expect(document.querySelector('.listen-rung.is-current')?.textContent).toContain('双语对照');

    button('看中文').click();
    await vi.waitFor(() => expect(text()).toContain('第一段中文译文'));
    expect(api.translateText).toHaveBeenCalledWith('First paragraph for listening.');
    button('收起中文').click();
    flushSync();
    expect(text()).not.toContain('第一段中文译文');

    const speed = document.querySelector<HTMLSelectElement>('select[aria-label="播放语速"]')!;
    speed.selectedIndex = 4;
    speed.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    button('播放整段').click();
    flushSync();
    expect((api.readAloud.mock.calls.at(-1) as unknown[])[3]).toBe(1.25);

    api.setListeningStage.mockResolvedValueOnce({
      articleId: 'material-1', stage: 'intensive', completed: ['blind', 'en_sub', 'bilingual'], hardSentences: [1], updatedAt: 2
    });
    button('逐句精听').click();
    await vi.waitFor(() => expect(api.setListeningStage).toHaveBeenCalledWith('material-1', 'intensive'));
    flushSync();
    expect(text()).toContain('取消难句');
    expect(text()).toContain('只看难句（1）');

    api.toggleHardSentence.mockResolvedValueOnce({
      articleId: 'material-1', stage: 'intensive', completed: ['blind', 'en_sub', 'bilingual'], hardSentences: [0, 1], updatedAt: 3
    });
    button('标为难句').click();
    await vi.waitFor(() => expect(api.toggleHardSentence).toHaveBeenCalledWith('material-1', 0));
    await vi.waitFor(() => expect(text()).toContain('只看难句（2）'));
    button('只看难句（2）').click();
    flushSync();
    expect(document.querySelectorAll('.listen-row')).toHaveLength(2);
  });

  it('plays shadow paragraphs with pauses and switches to speaking with the current paragraph', async () => {
    vi.useFakeTimers();
    try {
      const captured: Array<{ onEnd?: () => void }> = [];
      api.readAloud.mockImplementation((_blocks: unknown, _start: number, callbacks: { onEnd?: () => void }) => {
        captured.push(callbacks);
        return {
          stop: vi.fn(), pause: vi.fn(), resume: vi.fn(),
          get playing() { return true; }
        } as unknown as ReadAloudController;
      });
      let switched = -1;
      document.body.innerHTML = '';
      app = mount(CoachListeningWorkbench, {
        target: document.body,
        props: { material, onSwitchToSpeaking: (index: number) => { switched = index; } }
      });
      flushSync();
      button('跟读复述').click();
      flushSync();
      button('逐段跟读').click();
      flushSync();
      expect(api.readAloud).toHaveBeenCalledTimes(1);
      captured[0]?.onEnd?.();
      flushSync();
      await vi.advanceTimersByTimeAsync(1500);
      expect(api.readAloud).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1600);
      flushSync();
      expect(api.readAloud).toHaveBeenCalledTimes(2);
      captured[1]?.onEnd?.();
      flushSync();
      button('去跟读评分').click();
      flushSync();
      expect(switched).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('records saved-word listening evidence and supports optional dictation', async () => {
    api.listSavedWords.mockResolvedValue([
      { word: 'paragraph', entry: { forms: ['paragraphs'] } }
    ]);
    api.readAloud.mockImplementation((_blocks: unknown, _start: number, callbacks: { onBlock?: (index: number) => void }) => {
      callbacks.onBlock?.(0);
      return {
        stop: vi.fn(), pause: vi.fn(), resume: vi.fn(),
        get playing() { return true; }
      } as unknown as ReadAloudController;
    });
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.listen-row')).not.toBeNull());
    button('显示文字对照').click();
    flushSync();
    button('播放本段').click();
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('这段里的收藏词，刚才听出来了吗？'));
    button('听出了').click();
    await vi.waitFor(() => expect(api.recordSkillEvidence).toHaveBeenCalledWith('paragraph', 'listen', true));

    api.setListeningStage.mockResolvedValueOnce({
      articleId: 'material-1', stage: 'intensive', completed: ['blind', 'en_sub', 'bilingual'], hardSentences: [], updatedAt: 2
    });
    button('逐句精听').click();
    flushSync();
    button('听写本段').click();
    flushSync();
    const input = document.querySelector<HTMLTextAreaElement>('.dictation-input')!;
    input.value = 'First paragraph for listening.';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    button('核对').click();
    flushSync();
    expect(text()).toContain('正确 4 / 4 词');
  });

  it('offers transfer to speaking after finishing the listened range', () => {
    const captured: Array<{ onEnd?: () => void }> = [];
    api.readAloud.mockImplementation((_blocks: unknown, _start: number, callbacks: { onEnd?: () => void }) => {
      captured.push(callbacks);
      return {
        stop: vi.fn(), pause: vi.fn(), resume: vi.fn(),
        get playing() { return true; }
      } as unknown as ReadAloudController;
    });
    const onSwitchToSpeaking = vi.fn();
    document.body.innerHTML = '';
    app = mount(CoachListeningWorkbench, {
      target: document.body,
      props: { material, onSwitchToSpeaking }
    });
    const handle = app as unknown as { playRange: (start?: number, end?: number) => void };
    flushSync();
    handle.playRange(0, 0);
    flushSync();
    captured[0]?.onEnd?.();
    flushSync();
    expect(text()).toContain('转跟读');
    button('转跟读').click();
    flushSync();
    expect(onSwitchToSpeaking).toHaveBeenCalledWith(0);
  });
});

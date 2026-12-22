import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { EnglishCoachMaterial, LocalModelStatus, ReadAloudController } from '../../../lib';

const api = vi.hoisted(() => ({
  readAloud: vi.fn(),
  stopSpeaking: vi.fn(),
  BUNDLED_PIPER_VOICE_AVAILABLE: false,
  PIPER_FEMALE_VOICE_ID: 'piper:female',
  PIPER_MALE_VOICE_ID: 'piper:male',
  PIPER_GB_FEMALE_VOICE_ID: 'piper:gb-female',
  getVoiceId: vi.fn<() => string | null>(() => null),
  isDesktopShell: vi.fn(() => true),
  listLocalModels: vi.fn()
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
  return ['tts-std-female', 'tts-std-male', 'tts-std-gb-female'].map((pack) => ({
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
  api.readAloud.mockImplementation(
    () =>
      ({
        stop: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        get playing() {
          return true;
        }
      }) as unknown as ReadAloudController
  );
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('CoachListeningWorkbench voice-pack hint', () => {
  it('starts playback immediately and shows the gentle hint with a settings link', async () => {
    mountView();
    button('播放整段').click();
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(1);
    expect(text()).toContain('正在播放第 1 段第 1 / 1 句…');

    await vi.waitFor(() =>
      expect(text()).toContain('当前使用系统语音，下载离线英语语音包后发音更清晰')
    );
    const prompt = document.querySelector<HTMLElement>('.tts-pack-prompt');
    expect(prompt).not.toBeNull();
    expect(prompt!.querySelector<HTMLAnchorElement>('.tts-prompt-link')?.getAttribute('href')).toBe(
      '#/settings?tab=reading'
    );
    expect(prompt!.querySelector<HTMLButtonElement>('.tts-prompt-close')).not.toBeNull();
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

  it('remembers dismissal across remounts and never blocks playback', async () => {
    mountView();
    button('播放整段').click();
    await vi.waitFor(() => expect(document.querySelector('.tts-pack-prompt')).not.toBeNull());
    document.querySelector<HTMLButtonElement>('.tts-prompt-close')!.click();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
    expect(localStorage.getItem('lo.tts.packPromptDismissed')).toBe('1');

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
    api.listLocalModels.mockResolvedValue(packs(['tts-std-gb-female']));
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
});

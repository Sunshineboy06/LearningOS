import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type {
  EnglishCoachMaterial,
  LocalModelStatus,
  PronunciationProgress,
  PronunciationResult,
  ReadAloudController
} from '../../../lib';

const mocks = vi.hoisted(() => ({
  readAloud: vi.fn(),
  stopSpeaking: vi.fn(),
  listLocalModels: vi.fn(),
  onLocalModelsChanged: vi.fn(),
  scorePronunciation: vi.fn(),
  releasePronunciation: vi.fn(),
  isDesktopShell: vi.fn(() => true),
  getVoiceId: vi.fn<() => string | null>(() => null),
  BUNDLED_PIPER_VOICE_AVAILABLE: false
}));

vi.mock('../../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib')>();
  return { ...actual, ...mocks };
});

import CoachShadowWorkbench from './CoachShadowWorkbench.svelte';

const material: EnglishCoachMaterial = {
  id: 'material-1',
  sessionId: 'session-1',
  title: 'A Study Habit',
  sourceType: 'text',
  blocks: [
    { type: 'p', text: 'First paragraph for shadowing.' },
    { type: 'p', text: 'Second paragraph for shadowing.' }
  ],
  createdAt: 1
};

function packList(state: 'installed' | 'not-installed'): LocalModelStatus[] {
  return [
    {
      pack: 'pronunciation-en',
      state,
      modelId: 'learningos-release/pronunciation-en-v1',
      sizeBytes: 76e6
    }
  ];
}

let controllers: Array<{
  stop: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
}> = [];

let app: ReturnType<typeof mount> | null = null;

function mountView(extra: Record<string, unknown> = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(CoachShadowWorkbench, {
    target: document.body,
    props: { material, ...extra }
  });
  flushSync();
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function hasButton(label: string): boolean {
  return [...document.querySelectorAll<HTMLButtonElement>('button')].some((node) =>
    node.textContent?.includes(label)
  );
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function text(): string {
  return document.body.textContent ?? '';
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(public stream: MediaStream) {
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['fake-audio'], { type: 'audio/webm' }) } as BlobEvent);
    this.onstop?.();
  }
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

function setMediaDevices(getUserMedia: ReturnType<typeof vi.fn> | undefined) {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: getUserMedia ? { getUserMedia } : undefined
  });
}

function setupRecording() {
  const stopTrack = vi.fn();
  const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
  const getUserMedia = vi.fn(async () => fakeStream);
  setMediaDevices(getUserMedia);
  return { getUserMedia, stopTrack };
}

async function recordClip() {
  click(button('开始录音'));
  await vi.waitFor(() => expect(text()).toContain('正在录音…'));
  click(button('停止录音'));
  await vi.waitFor(() =>
    expect(document.querySelector('audio')?.getAttribute('src')).toBe('blob:fake-recording')
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  controllers = [];
  FakeMediaRecorder.instances = [];
  document.body.innerHTML = '';
  mocks.readAloud.mockImplementation(() => {
    const controller = { stop: vi.fn(), pause: vi.fn(), resume: vi.fn() };
    controllers.push(controller);
    return {
      ...controller,
      get playing() {
        return false;
      }
    } as unknown as ReadAloudController;
  });
  mocks.stopSpeaking.mockImplementation(() => {});
  mocks.listLocalModels.mockResolvedValue([]);
  mocks.onLocalModelsChanged.mockImplementation(() => () => {});
  localStorage.clear();
  mocks.scorePronunciation.mockImplementation(async () => {
    throw new Error('scorePronunciation mock not configured');
  });
  mocks.releasePronunciation.mockImplementation(() => {});
  setMediaDevices(vi.fn());
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:fake-recording')
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn()
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: originalCreateObjectURL
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: originalRevokeObjectURL
  });
});

describe('CoachShadowWorkbench', () => {
  it('shows no auto playback or microphone until clicked, then reads, pauses and stops demo audio', async () => {
    mountView();
    await vi.waitFor(() =>
      expect(text()).toContain('安装英语发音评分功能包后可评测发音（约 76 MB）')
    );
    expect(text()).toContain('录音只在本页回放，不会上传或保存原始录音');
    expect(text()).toContain('First paragraph for shadowing.');
    expect(text()).toContain('当前评分文本：第 1 段');
    expect(mocks.readAloud).not.toHaveBeenCalled();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(hasButton('评测发音')).toBe(false);

    click(button('读整段'));
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    expect(mocks.readAloud.mock.calls[0][0]).toEqual(material.blocks);
    expect(mocks.readAloud.mock.calls[0][1]).toBe(0);
    expect(text()).toContain('正在播放示范朗读…');

    click(button('暂停'));
    expect(controllers[0].pause).toHaveBeenCalled();
    expect(text()).toContain('示范朗读已暂停');
    click(button('继续'));
    expect(controllers[0].resume).toHaveBeenCalled();

    click(button('停止'));
    expect(controllers[0].stop).toHaveBeenCalled();
    expect(mocks.stopSpeaking).toHaveBeenCalled();
    expect(text()).not.toContain('正在播放示范朗读…');

    // Per-paragraph playback sends just that block and selects it as the scoring target.
    const paragraphButtons = [...document.querySelectorAll<HTMLButtonElement>('.passage-play')];
    expect(paragraphButtons).toHaveLength(2);
    click(paragraphButtons[1]);
    expect(mocks.readAloud).toHaveBeenCalledTimes(2);
    expect(mocks.readAloud.mock.calls[1][0]).toEqual([material.blocks[1]]);
    expect(text()).toContain('当前评分文本：第 2 段');
    expect(document.querySelectorAll('.passage-row.is-target')).toHaveLength(1);
  });

  it('records, plays back a blob URL and releases the microphone tracks', async () => {
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const getUserMedia = vi.fn(async () => fakeStream);
    setMediaDevices(getUserMedia);
    mountView();

    click(button('开始录音'));
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledWith({ audio: true }));
    await vi.waitFor(() => expect(text()).toContain('正在录音…'));

    click(button('停止录音'));
    await vi.waitFor(() =>
      expect(document.querySelector('audio')?.getAttribute('src')).toBe('blob:fake-recording')
    );
    expect(stopTrack).toHaveBeenCalled();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(text()).toContain('回放刚才的录音');
    expect(mocks.scorePronunciation).not.toHaveBeenCalled();

    // A second recording is stopped and its track/URL released when the workbench unmounts.
    const secondStopTrack = vi.fn();
    const secondStream = { getTracks: () => [{ stop: secondStopTrack }] } as unknown as MediaStream;
    getUserMedia.mockResolvedValueOnce(secondStream);
    click(button('开始录音'));
    await vi.waitFor(() => expect(text()).toContain('正在录音…'));
    if (app) unmount(app);
    app = null;
    expect(secondStopTrack).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-recording');
    expect(FakeMediaRecorder.instances.length).toBe(2);
    expect(mocks.releasePronunciation).toHaveBeenCalled();
  });

  it('shows a Chinese error when microphone permission is denied', async () => {
    const getUserMedia = vi.fn(async () => {
      throw { name: 'NotAllowedError' };
    });
    setMediaDevices(getUserMedia);
    mountView();

    click(button('开始录音'));
    await vi.waitFor(() => expect(text()).toContain('没有麦克风权限'));
    expect(text()).not.toContain('正在录音…');
  });

  it('shows the install hint for a missing scoring pack and never calls scoring', async () => {
    const onGoSettings = vi.fn();
    setupRecording();
    mountView({ onGoSettings });

    await vi.waitFor(() =>
      expect(text()).toContain('安装英语发音评分功能包后可评测发音（约 76 MB）')
    );
    const install = button('去设置安装');
    expect(install.disabled).toBe(false);
    click(install);
    expect(onGoSettings).toHaveBeenCalledTimes(1);

    await recordClip();
    expect(text()).toContain('回放刚才的录音');
    expect(hasButton('评测发音')).toBe(false);
    expect(mocks.scorePronunciation).not.toHaveBeenCalled();
    expect(text()).toContain('安装英语发音评分功能包后可评测发音（约 76 MB）');
  });

  it('scores a recording with the installed pack and renders score, metrics, warnings, words and phones', async () => {
    mocks.listLocalModels.mockResolvedValue(packList('installed'));
    setupRecording();
    mountView();
    await vi.waitFor(() => expect(text()).toContain('评分功能包已安装'));

    const selects = [...document.querySelectorAll<HTMLButtonElement>('.passage-select')];
    expect(selects).toHaveLength(2);
    click(selects[1]);
    expect(text()).toContain('当前评分文本：第 2 段');
    expect(document.querySelectorAll('.passage-row.is-target')).toHaveLength(1);

    await recordClip();
    const scoreButton = button('评测发音');
    expect(scoreButton).toBeTruthy();

    let captured:
      | { signal?: AbortSignal; onProgress?: (progress: PronunciationProgress) => void }
      | undefined;
    let resolveScore!: (result: PronunciationResult) => void;
    mocks.scorePronunciation.mockImplementation(
      (
        _blob: Blob,
        _text: string,
        options?: { signal?: AbortSignal; onProgress?: (progress: PronunciationProgress) => void }
      ) => {
        captured = options;
        return new Promise<PronunciationResult>((resolve) => {
          resolveScore = resolve;
        });
      }
    );

    click(scoreButton);
    await vi.waitFor(() => expect(mocks.scorePronunciation).toHaveBeenCalledTimes(1));
    expect(mocks.scorePronunciation.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(mocks.scorePronunciation.mock.calls[0][1]).toBe('Second paragraph for shadowing.');
    expect(captured?.signal).toBeInstanceOf(AbortSignal);
    await vi.waitFor(() => expect(text()).toContain('正在加载评分模型…'));

    captured?.onProgress?.({ stage: 'decoding' });
    flushSync();
    expect(text()).toContain('正在解码录音…');
    captured?.onProgress?.({ stage: 'scoring' });
    flushSync();
    expect(text()).toContain('正在评分…');

    resolveScore({
      prob: 0.82,
      completeness: 0.9,
      warnings: ['audio is silent'],
      scores: { total: 0.78, accuracy: 0.8, fluency: 0.7, prosodic: 0.6 },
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
        { text: 'plain', prob: 0.6, phones: [] }
      ]
    });

    await vi.waitFor(() => expect(text()).toContain('综合评分 78'));
    expect(text()).toContain('没有听到清晰语音，请靠近麦克风重录。');

    const metrics = [...document.querySelectorAll<HTMLElement>('.score-metric')].map(
      (node) => node.textContent ?? ''
    );
    expect(metrics.join(' ')).toMatch(/准确度\s*80%/);
    expect(metrics.join(' ')).toMatch(/流利度\s*70%/);
    expect(metrics.join(' ')).toMatch(/韵律\s*60%/);
    expect(metrics.join(' ')).toMatch(/完整度\s*90%/);

    const words = [...document.querySelectorAll<HTMLElement>('.score-word')];
    expect(words).toHaveLength(3);
    expect(words[0].textContent).toContain('Second');
    expect(words[0].textContent).toContain('90%');
    expect(words[0].className).toContain('tone-good');
    expect(words[1].textContent).toContain('omitted');
    expect(words[1].textContent).toContain('漏读');
    expect(words[1].textContent).toContain('10%');
    expect(words[1].className).toContain('tone-low');
    expect(words[2].textContent).toContain('plain');
    expect(words[2].textContent).toContain('60%');
    expect(words[2].className).toContain('tone-mid');
    expect(document.querySelectorAll('details.score-word')).toHaveLength(2);

    const phones = [...document.querySelectorAll<HTMLElement>('.phone-item')].map(
      (node) => node.textContent ?? ''
    );
    expect(phones).toHaveLength(3);
    expect(phones[0]).toContain('s');
    expect(phones[0]).toContain('95%');
    expect(phones[1]).toContain('ˈsek');
    expect(phones[1]).toContain('72%');
    expect(phones[2]).toContain('oʊ');
    expect(phones[2]).toContain('20%');
    expect(phones[2]).toContain('漏读');

    if (app) unmount(app);
    app = null;
    expect(mocks.releasePronunciation).toHaveBeenCalledTimes(1);
  });

  it('shows the voice-pack hint after playing the demo, links to voice settings and remembers dismissal', async () => {
    mountView();
    click(button('读整段'));
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(document.querySelector('.tts-pack-prompt')).not.toBeNull()
    );
    const prompt = document.querySelector<HTMLElement>('.tts-pack-prompt')!;
    expect(prompt.textContent).toContain('当前使用系统语音，下载离线英语语音包后发音更清晰');
    expect(prompt.querySelector<HTMLAnchorElement>('.tts-prompt-link')?.getAttribute('href')).toBe(
      '#/settings?tab=reading'
    );
    click(prompt.querySelector<HTMLButtonElement>('.tts-prompt-close')!);
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
    expect(localStorage.getItem('lo.tts.packPromptDismissed')).toBe('1');

    mountView();
    mocks.readAloud.mockClear();
    click(button('读整段'));
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });

  it('hides the voice-pack hint when an offline voice pack is installed', async () => {
    mocks.listLocalModels.mockResolvedValue([
      ...packList('installed'),
      {
        pack: 'tts-std-gb-female',
        state: 'installed',
        modelId: 'learningos-release/tts-en-cori-medium-v1',
        sizeBytes: 63.4e6
      }
    ]);
    mountView();
    click(button('读整段'));
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });

  it('aborts scoring on cancel or error and releases the worker', async () => {
    mocks.listLocalModels.mockResolvedValue(packList('installed'));
    setupRecording();
    mountView();
    await vi.waitFor(() => expect(text()).toContain('评分功能包已安装'));
    await recordClip();

    let capturedSignal: AbortSignal | undefined;
    mocks.scorePronunciation.mockImplementationOnce(
      (_blob: Blob, _text: string, options?: { signal?: AbortSignal }) => {
        capturedSignal = options?.signal;
        return new Promise<PronunciationResult>(() => {});
      }
    );
    click(button('评测发音'));
    await vi.waitFor(() => expect(mocks.scorePronunciation).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(text()).toContain('正在加载评分模型…'));

    click(button('取消'));
    expect(capturedSignal?.aborted).toBe(true);
    expect(mocks.releasePronunciation).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('正在加载评分模型…');
    expect(hasButton('评测发音')).toBe(true);

    mocks.scorePronunciation.mockRejectedValueOnce(
      new Error('发音评分功能包尚未安装，请先到设置安装。')
    );
    click(button('评测发音'));
    await vi.waitFor(() => expect(text()).toContain('发音评分功能包尚未安装'));
    expect(mocks.releasePronunciation).toHaveBeenCalledTimes(2);
    expect(text()).toContain('回放刚才的录音');
  });

  it('shows Coach pronunciation analysis and re-practices the weak sentence with a re-score comparison', async () => {
    mocks.listLocalModels.mockResolvedValue(packList('installed'));
    setupRecording();
    const resultOne = {
      prob: 0.78,
      completeness: 0.9,
      warnings: [],
      scores: { total: 78, accuracy: 80, fluency: 74, prosodic: 68 },
      words: [{ text: 'First', prob: 0.65, phones: [] }]
    } as PronunciationResult;
    const resultTwo = {
      prob: 0.84,
      completeness: 0.95,
      warnings: [],
      scores: { total: 84, accuracy: 86, fluency: 82, prosodic: 76 },
      words: [{ text: 'First', prob: 0.86, phones: [] }]
    } as PronunciationResult;
    const analysisOne = {
      summary: {
        blockIndex: 0,
        targetText: 'First paragraph for shadowing.',
        totalScore: 78,
        omittedWords: [],
        weakWords: [{ word: 'First', score: 65, weakPhones: ['ɜː'] }],
        createdAt: 1
      },
      guidance: '本次跟读评分：总分 78。建议先慢速跟读弱项句。',
      practiceTarget: {
        kind: 'pronunciation' as const,
        title: '针对性跟读强化（重点词：First）',
        targetText: 'First paragraph for shadowing.',
        focusWords: ['First'],
        blockIndex: 0
      }
    };
    const analysisTwo = {
      ...analysisOne,
      summary: {
        ...analysisOne.summary,
        totalScore: 84,
        weakWords: [],
        deltaTotal: 6,
        improvedWords: ['First'],
        createdAt: 2
      },
      guidance: '本次跟读评分：总分 84。较上次总分变化：+6 分（已改善：First）。',
      practiceTarget: {
        kind: 'pronunciation' as const,
        title: '整句流畅度巩固跟读',
        targetText: 'First paragraph for shadowing.',
        blockIndex: 0
      }
    };
    const onScoreResult = vi
      .fn()
      .mockResolvedValueOnce(analysisOne)
      .mockResolvedValueOnce(analysisTwo);
    mountView({ onScoreResult });
    await vi.waitFor(() => expect(text()).toContain('评分功能包已安装'));
    await recordClip();

    mocks.scorePronunciation.mockResolvedValueOnce(resultOne);
    click(button('评测发音'));
    await vi.waitFor(() => expect(onScoreResult).toHaveBeenCalledTimes(1));
    expect(onScoreResult).toHaveBeenCalledWith(
      expect.objectContaining({
        blockIndex: 0,
        targetText: 'First paragraph for shadowing.',
        result: resultOne
      })
    );
    await vi.waitFor(() => expect(text()).toContain('评分分析'));
    expect(text()).toContain('本次跟读评分：总分 78');
    expect(text()).toContain('建议先慢速跟读弱项句');

    click(button('用弱项句再练'));
    expect(text()).toContain('弱项再练');
    expect(text()).toContain('当前评分文本：弱项练习');
    expect(document.querySelector('.practice-banner')?.textContent).toContain('First');

    await recordClip();
    mocks.scorePronunciation.mockResolvedValueOnce(resultTwo);
    click(button('评测发音'));
    await vi.waitFor(() => expect(mocks.scorePronunciation).toHaveBeenCalledTimes(2));
    expect(mocks.scorePronunciation.mock.calls[1][1]).toBe('First paragraph for shadowing.');
    await vi.waitFor(() => expect(onScoreResult).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(text()).toContain('较上次 +6 分'));
    await vi.waitFor(() => expect(text()).toContain('已改善：First'));

    click(button('恢复整段评分'));
    expect(text()).toContain('当前评分文本：第 1 段');
    expect(document.querySelector('.practice-banner')).toBeNull();
  });
});

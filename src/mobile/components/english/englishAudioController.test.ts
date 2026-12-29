import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ExternalPackStatus } from '../../bridge';
import type { PronunciationResult } from '../../../lib/light';
import MobileEnglishView from '../../views/MobileEnglishView.svelte';
import {
  EnglishAudioController,
  JOE_UNAVAILABLE_NOTICE,
  SPEAKING_EVAL_GUIDANCE,
  createEnglishAudioController,
  isValidPronunciationResult,
  type CompanionConfigLike,
  type EnglishAudioDeps
} from './englishAudioController';

const libApi = vi.hoisted(() => ({
  dueCount: vi.fn(),
  getVocabBookToday: vi.fn(),
  listEnglishCoachSessions: vi.fn(),
  getCompanionConfig: vi.fn(),
  refreshCompanionConnection: vi.fn(),
  dueWords: vi.fn(),
  scorePronunciation: vi.fn(),
  releasePronunciation: vi.fn()
}));

vi.mock('../../../lib', () => libApi);

const realResult: PronunciationResult = {
  prob: 0.82,
  completeness: 0.9,
  warnings: [],
  scores: { total: 78, accuracy: 80, fluency: 74, prosodic: 68 },
  words: [
    {
      text: 'Hello',
      prob: 0.9,
      phones: [{ ipa: 'h', prob: 0.95 }]
    }
  ]
};

const pairedConfig: CompanionConfigLike = {
  deviceId: 'dev-1',
  deviceToken: 'lo_dev_token',
  activeEndpoint: { kind: 'lan', url: 'http://192.168.1.8:5202' },
  endpoints: [{ kind: 'lan', url: 'http://192.168.1.8:5202' }]
};

const PACK_PRON: ExternalPackStatus = {
  id: 'pronunciation-en',
  installed: true,
  bytes: 73 * 1024 * 1024
};
const PACK_JOE: ExternalPackStatus = {
  id: 'tts-joe',
  installed: true,
  bytes: 60 * 1024 * 1024
};

function makeDeps(overrides: Partial<EnglishAudioDeps> = {}): EnglishAudioDeps {
  return {
    speak: vi.fn(async () => ({ ok: true })),
    stopSpeaking: vi.fn(),
    listPacks: vi.fn(async () => [] as ExternalPackStatus[]),
    getCompanionConfig: vi.fn(async () => null),
    probeCompanionOnline: vi.fn(async () => false),
    scoreLocal: vi.fn(async () => realResult),
    releaseLocal: vi.fn(),
    fetchImpl: vi.fn(async () => new Response('{}', { status: 200 })),
    isNativeShell: vi.fn(() => true),
    setTimer: vi.fn((fn: () => void, ms: number) => setTimeout(fn, ms)),
    clearTimer: vi.fn((handle: ReturnType<typeof setTimeout>) => clearTimeout(handle)),
    ...overrides
  };
}

describe('EnglishAudioController TTS', () => {
  it('speaks words and sentences with built-in ljspeech by default', async () => {
    const deps = makeDeps();
    const ctrl = createEnglishAudioController({ deps });

    const word = await ctrl.speakWord('  apple  ');
    expect(word).toMatchObject({ ok: true, voiceId: 'ljspeech', rate: 1 });
    expect(deps.speak).toHaveBeenLastCalledWith('apple', { voiceId: 'ljspeech', rate: 1 });
    expect(ctrl.snapshot().playing).toBe(false);

    const sentence = await ctrl.speakSentence('Good listening starts with rhythm.');
    expect(sentence).toMatchObject({ ok: true, voiceId: 'ljspeech', rate: 1 });
    expect(deps.speak).toHaveBeenLastCalledWith('Good listening starts with rhythm.', {
      voiceId: 'ljspeech',
      rate: 1
    });
    // speak 在整句播完后才 resolve，播完即回到未播放状态
    expect(ctrl.snapshot().playing).toBe(false);
  });

  it('keeps playing until native speech finishes, then resets to idle', async () => {
    const resolvers: Array<(value: { ok: boolean }) => void> = [];
    const speak = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolvers.push(resolve);
        })
    );
    const ctrl = createEnglishAudioController({
      deps: makeDeps({ speak, listPacks: vi.fn(async () => [PACK_JOE]) })
    });

    const pending = ctrl.playSentence('Wait for the audio.');
    await Promise.resolve();
    expect(ctrl.snapshot()).toMatchObject({ playing: true, notice: '' });

    resolvers[0]({ ok: true });
    await expect(pending).resolves.toMatchObject({ ok: true, cancelled: false });
    expect(ctrl.snapshot()).toMatchObject({ playing: false, notice: '' });

    ctrl.setRate(1.25);
    await ctrl.selectVoice('joe');
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('rejects empty text with a clear notice and never calls native TTS', async () => {
    const deps = makeDeps();
    const ctrl = createEnglishAudioController({ deps });

    const emptyWord = await ctrl.speakWord('   ');
    expect(emptyWord.ok).toBe(false);
    expect(ctrl.snapshot().notice).toBeTruthy();

    const emptySentence = await ctrl.playSentence('');
    expect(emptySentence).toMatchObject({
      ok: false,
      error: '当前段落暂无可朗读英文'
    });
    expect(deps.speak).not.toHaveBeenCalled();
  });

  it('switches to joe only after the tts-joe pack is installed', async () => {
    let packs: ExternalPackStatus[] = [];
    const speak = vi.fn(async () => ({ ok: true }));
    const listPacks = vi.fn(async () => packs);
    const ctrl = createEnglishAudioController({
      deps: makeDeps({ speak, listPacks })
    });

    const denied = await ctrl.selectVoice('joe');
    expect(denied).toMatchObject({ ok: false, voiceId: 'ljspeech' });
    expect(denied.notice).toBe(JOE_UNAVAILABLE_NOTICE);
    expect(ctrl.snapshot()).toMatchObject({
      voiceId: 'ljspeech',
      joeAvailable: false,
      notice: JOE_UNAVAILABLE_NOTICE
    });

    packs = [PACK_JOE];
    const accepted = await ctrl.selectVoice('joe');
    expect(accepted).toEqual({ ok: true, voiceId: 'joe' });
    expect(ctrl.snapshot()).toMatchObject({ voiceId: 'joe', joeAvailable: true, notice: '' });

    await ctrl.speakWord('hello');
    expect(speak).toHaveBeenLastCalledWith('hello', { voiceId: 'joe', rate: 1 });
  });

  it('updates rate and voice while playing and restarts the current sentence', async () => {
    const resolvers: Array<(value: { ok: boolean; error?: string }) => void> = [];
    const speak = vi.fn(
      () =>
        new Promise<{ ok: boolean; error?: string }>((resolve) => {
          resolvers.push(resolve);
        })
    );
    const ctrl = createEnglishAudioController({
      deps: makeDeps({ speak, listPacks: vi.fn(async () => [PACK_JOE]) })
    });

    const first = ctrl.playSentence('Restart me.');
    await Promise.resolve();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(ctrl.snapshot().playing).toBe(true);

    ctrl.setRate(1.25);
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(2));
    expect(speak).toHaveBeenLastCalledWith('Restart me.', { voiceId: 'ljspeech', rate: 1.25 });
    resolvers[0]({ ok: false, error: '已停止' });
    await expect(first).resolves.toMatchObject({ ok: false, cancelled: true });

    const changingVoice = ctrl.selectVoice('joe');
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(3));
    expect(speak).toHaveBeenLastCalledWith('Restart me.', { voiceId: 'joe', rate: 1.25 });
    resolvers[1]({ ok: false, error: '已停止' });
    resolvers[2]({ ok: true });
    await changingVoice;
    expect(ctrl.snapshot()).toMatchObject({ playing: false, voiceId: 'joe', notice: '' });
  });

  it('loops the sentence with a 220ms gap only on the native shell and clears the timer on stop', async () => {
    const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
    const setTimer = vi.fn((fn: () => void, ms: number) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer as unknown as ReturnType<typeof setTimeout>;
    });
    const clearTimer = vi.fn((handle: ReturnType<typeof setTimeout>) => {
      (handle as unknown as { cleared: boolean }).cleared = true;
    });
    const speak = vi.fn(async () => ({ ok: true }));
    const ctrl = createEnglishAudioController({
      deps: makeDeps({ speak, setTimer, clearTimer, isNativeShell: () => true })
    });

    ctrl.setLoop(true);
    await ctrl.playSentence('Loop this line.');
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(220);

    timers[0].fn();
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(2));
    expect(speak).toHaveBeenLastCalledWith('Loop this line.', { voiceId: 'ljspeech', rate: 1 });

    ctrl.stop();
    expect(ctrl.snapshot()).toMatchObject({ playing: false, notice: '' });
  });

  it('does not loop when running outside the native shell', async () => {
    const setTimer = vi.fn((fn: () => void, ms: number) => setTimeout(fn, ms));
    const ctrl = createEnglishAudioController({
      deps: makeDeps({ setTimer, isNativeShell: () => false })
    });
    ctrl.setLoop(true);
    await ctrl.playSentence('Loop quietly.');
    expect(setTimer).not.toHaveBeenCalled();
    ctrl.stop();
  });

  it('drops stale in-flight speech after stop and stops native TTS on dispose', async () => {
    let resolveSpeak!: (value: { ok: boolean }) => void;
    const speak = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveSpeak = resolve;
        })
    );
    const stopSpeaking = vi.fn();
    const releaseLocal = vi.fn();
    const ctrl = new EnglishAudioController({
      deps: makeDeps({ speak, stopSpeaking, releaseLocal })
    });

    const pending = ctrl.playSentence('Pending line.');
    ctrl.stop();
    resolveSpeak({ ok: true });
    await expect(pending).resolves.toMatchObject({ ok: false, cancelled: true });
    expect(ctrl.snapshot().playing).toBe(false);
    expect(stopSpeaking).toHaveBeenCalledTimes(1);

    ctrl.dispose();
    expect(stopSpeaking).toHaveBeenCalledTimes(2);
    expect(releaseLocal).toHaveBeenCalledTimes(1);
  });

  it('reports native TTS errors as a notice and stops playback', async () => {
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        speak: vi.fn(async () => ({ ok: false, error: '缺少离线引擎' }))
      })
    });
    const res = await ctrl.playSentence('Say something.');
    expect(res).toMatchObject({ ok: false, error: '缺少离线引擎' });
    expect(ctrl.snapshot()).toMatchObject({ playing: false, notice: '缺少离线引擎' });
  });
});

describe('EnglishAudioController speaking eval scheduling (J03)', () => {
  it('prefers the local pronunciation-en pack and skips companion probing', async () => {
    const probeCompanionOnline = vi.fn(async () => true);
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        listPacks: vi.fn(async () => [PACK_PRON, PACK_JOE]),
        getCompanionConfig: vi.fn(async () => pairedConfig),
        probeCompanionOnline
      })
    });

    const availability = await ctrl.resolveAvailability();
    expect(availability).toMatchObject({
      mode: 'local',
      joeAvailable: true,
      localPackInstalled: true,
      companionConfigured: true,
      companionOnline: false
    });
    expect(probeCompanionOnline).not.toHaveBeenCalled();
  });

  it('uses the paired online companion as 0 MB scorer when local pack is missing', async () => {
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        listPacks: vi.fn(async () => [PACK_JOE]),
        getCompanionConfig: vi.fn(async () => pairedConfig),
        probeCompanionOnline: vi.fn(async () => true)
      })
    });
    const availability = await ctrl.resolveAvailability();
    expect(availability).toMatchObject({
      mode: 'companion',
      joeAvailable: true,
      localPackInstalled: false,
      companionConfigured: true,
      companionOnline: true
    });
  });

  it('returns explicit guidance and calls no scorer when offline and unpaired', async () => {
    const scoreLocal = vi.fn(async () => realResult);
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        scoreLocal,
        fetchImpl,
        getCompanionConfig: vi.fn(async () => null)
      })
    });
    const outcome = await ctrl.scoreSpeaking(
      new Blob(['abc'], { type: 'audio/webm' }),
      'Hello world.'
    );
    expect(outcome).toMatchObject({
      status: 'guided',
      mode: 'unavailable',
      reason: 'companion-not-paired',
      guidance: SPEAKING_EVAL_GUIDANCE
    });
    expect(outcome).not.toHaveProperty('result');
    expect(SPEAKING_EVAL_GUIDANCE).toContain('待连接电脑伴侣或下载离线评分包');
    expect(scoreLocal).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reports companion offline as guidance when paired but unreachable', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        getCompanionConfig: vi.fn(async () => pairedConfig),
        probeCompanionOnline: vi.fn(async () => false),
        fetchImpl
      })
    });
    const outcome = await ctrl.scoreSpeaking(
      new Blob(['abc'], { type: 'audio/webm' }),
      'Hello world.'
    );
    expect(outcome).toMatchObject({
      status: 'guided',
      mode: 'unavailable',
      reason: 'companion-offline',
      guidance: SPEAKING_EVAL_GUIDANCE
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('scores locally with real PronunciationResult and never touches the network', async () => {
    const scoreLocal = vi.fn(async () => realResult);
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        listPacks: vi.fn(async () => [PACK_PRON]),
        scoreLocal,
        fetchImpl
      })
    });
    const audio = new Blob(['abc'], { type: 'audio/webm' });
    const outcome = await ctrl.scoreSpeaking(audio, 'Hello world.');
    expect(outcome).toEqual({ status: 'scored', mode: 'local', result: realResult });
    expect(scoreLocal).toHaveBeenCalledWith(
      audio,
      'Hello world.',
      expect.objectContaining({ signal: undefined })
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects malformed local results instead of inventing a score (J03)', async () => {
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        listPacks: vi.fn(async () => [PACK_PRON]),
        scoreLocal: vi.fn(
          async () => ({ prob: Number.NaN, warnings: [], words: [] }) as PronunciationResult
        )
      })
    });
    const outcome = await ctrl.scoreSpeaking(
      new Blob(['abc'], { type: 'audio/webm' }),
      'Hello world.'
    );
    expect(outcome.status).toBe('error');
    expect(outcome).not.toHaveProperty('result');
    expect(isValidPronunciationResult({ prob: Number.NaN, words: [] })).toBe(false);
    expect(isValidPronunciationResult(realResult)).toBe(true);
  });

  it('sends the recording to companion POST /pronunciation/score with device auth', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true, result: realResult }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    );
    const scoreLocal = vi.fn(async () => realResult);
    const ctrl = createEnglishAudioController({
      deps: makeDeps({
        getCompanionConfig: vi.fn(async () => pairedConfig),
        probeCompanionOnline: vi.fn(async () => true),
        scoreLocal,
        fetchImpl
      })
    });
    const audio = new Blob(['abc'], { type: 'audio/webm' });
    const outcome = await ctrl.scoreSpeaking(audio, '  Hello world.  ');

    expect(outcome).toMatchObject({ status: 'scored', mode: 'companion' });
    if (outcome.status === 'scored') {
      expect(outcome.result.prob).toBe(realResult.prob);
      expect(outcome.result.scores?.total).toBe(78);
      expect(outcome.result.words).toHaveLength(1);
    }
    expect(scoreLocal).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://192.168.1.8:5202/api/v1/companion/pronunciation/score');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer lo_dev_token',
      'X-LO-Device-Id': 'dev-1',
      'Content-Type': 'application/json'
    });
    const body = JSON.parse(String(init.body)) as {
      text: string;
      audioBase64: string;
      mimeType: string;
    };
    expect(body).toEqual({
      text: 'Hello world.',
      audioBase64: btoa('abc'),
      mimeType: 'audio/webm'
    });
  });

  it('accepts a raw PronunciationResult from companion and prefers local when both exist', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify(realResult), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    );
    const companionOnly = createEnglishAudioController({
      deps: makeDeps({
        getCompanionConfig: vi.fn(async () => pairedConfig),
        probeCompanionOnline: vi.fn(async () => true),
        fetchImpl
      })
    });
    const rawOutcome = await companionOnly.scoreSpeaking(
      new Blob(['abc'], { type: 'audio/webm' }),
      'Hello world.'
    );
    expect(rawOutcome).toMatchObject({ status: 'scored', mode: 'companion' });

    const localScore = vi.fn(async () => realResult);
    const both = createEnglishAudioController({
      deps: makeDeps({
        listPacks: vi.fn(async () => [PACK_PRON]),
        getCompanionConfig: vi.fn(async () => pairedConfig),
        probeCompanionOnline: vi.fn(async () => true),
        scoreLocal: localScore,
        fetchImpl: vi.fn(async () => new Response('{}', { status: 200 }))
      })
    });
    const localOutcome = await both.scoreSpeaking(
      new Blob(['abc'], { type: 'audio/webm' }),
      'Hello world.'
    );
    expect(localOutcome).toMatchObject({ status: 'scored', mode: 'local' });
    expect(localScore).toHaveBeenCalledTimes(1);
  });

  it('never fabricates a score from invalid companion payloads or maps failures to guidance', async () => {
    const companionWith = (fetchImpl: EnglishAudioDeps['fetchImpl']) =>
      createEnglishAudioController({
        deps: makeDeps({
          getCompanionConfig: vi.fn(async () => pairedConfig),
          probeCompanionOnline: vi.fn(async () => true),
          fetchImpl
        })
      });

    const invalid = await companionWith(
      vi.fn(
        async () =>
          new Response(JSON.stringify({ result: { sounds: 'great' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
      )
    ).scoreSpeaking(new Blob(['abc'], { type: 'audio/webm' }), 'Hello world.');
    expect(invalid).toMatchObject({ status: 'error', mode: 'companion' });
    expect(invalid).not.toHaveProperty('result');

    const unauthorized = await companionWith(
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'TOKEN_REVOKED', message: '设备连接已吊销' } }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' }
          })
      )
    ).scoreSpeaking(new Blob(['abc'], { type: 'audio/webm' }), 'Hello world.');
    expect(unauthorized).toEqual({
      status: 'error',
      mode: 'companion',
      error: '设备连接已吊销'
    });

    const unsupported = await companionWith(
      vi.fn(async () => new Response('not found', { status: 404 }))
    ).scoreSpeaking(new Blob(['abc'], { type: 'audio/webm' }), 'Hello world.');
    expect(unsupported).toMatchObject({
      status: 'guided',
      mode: 'unavailable',
      reason: 'companion-unsupported',
      guidance: SPEAKING_EVAL_GUIDANCE
    });

    const offline = await companionWith(
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    ).scoreSpeaking(new Blob(['abc'], { type: 'audio/webm' }), 'Hello world.');
    expect(offline).toMatchObject({
      status: 'guided',
      mode: 'unavailable',
      reason: 'companion-offline',
      guidance: SPEAKING_EVAL_GUIDANCE
    });
  });
});

describe('MobileEnglishView wiring', () => {
  let app: ReturnType<typeof mount> | null = null;
  let speakCalls: Array<{ text: string; opts: Record<string, unknown> }>;
  let pendingIds: string[];
  let stopSpeaking: ReturnType<typeof vi.fn>;
  let warmEnglishTts: ReturnType<typeof vi.fn>;
  let packs: ExternalPackStatus[];

  function settleNative(ok = true, extra: Record<string, unknown> = {}) {
    const id = pendingIds.pop();
    if (!id) throw new Error('no pending native TTS request');
    window.__LO_ANDROID_RESOLVE__?.(id, true, JSON.stringify({ ok, ...extra }));
  }

  function installBridge() {
    speakCalls = [];
    pendingIds = [];
    warmEnglishTts = vi.fn();
    stopSpeaking = vi.fn(() => {
      while (pendingIds.length) {
        const id = pendingIds.pop()!;
        window.__LO_ANDROID_RESOLVE__?.(id, true, JSON.stringify({ ok: false, error: '已停止' }));
      }
    });
    window.__LO_ANDROID__ = {
      haptic: vi.fn(),
      warmEnglishTts,
      speakEnglishAsync: (requestId: string, text: string, optsJson: string) => {
        speakCalls.push({ text, opts: JSON.parse(optsJson) as Record<string, unknown> });
        pendingIds.push(requestId);
      },
      stopSpeaking,
      listExternalPacksJson: () => JSON.stringify(packs)
    } as unknown as NonNullable<Window['__LO_ANDROID__']>;
  }

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
  }

  function click(selector: string) {
    const node = document.querySelector<HTMLElement>(selector);
    if (!node) throw new Error(`missing ${selector}`);
    node.click();
    flushSync();
  }

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    packs = [PACK_JOE];
    libApi.dueCount.mockResolvedValue(0);
    libApi.getVocabBookToday.mockResolvedValue({
      book: {
        id: 'book-cet4',
        title: '四级核心词',
        subtitle: '真题考频排序',
        progress: 0.3
      },
      newWords: [],
      learnedToday: 0,
      dailyNew: 20,
      dueCount: 0,
      otherBooks: []
    });
    libApi.listEnglishCoachSessions.mockResolvedValue([]);
    libApi.getCompanionConfig.mockReturnValue(null);
    libApi.refreshCompanionConnection.mockResolvedValue(null);
    libApi.dueWords.mockResolvedValue([]);
    installBridge();
  });

  afterEach(async () => {
    if (app) {
      await unmount(app);
      app = null;
    }
    document.body.innerHTML = '';
    delete window.__LO_ANDROID__;
    delete window.__LO_ANDROID_RESOLVE__;
    vi.restoreAllMocks();
  });

  it('routes listen playback through speakEnglish with ljspeech/joe, rate changes and page stop', async () => {
    app = mount(MobileEnglishView, {
      target: document.body,
      props: { formFactor: 'phone', onNavigate: vi.fn(), onOpenIce: vi.fn() }
    });
    await settle();

    click('[data-english-segment="listen"]');
    await settle();
    expect(warmEnglishTts).toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-voice="joe"]')?.textContent).toContain('扩展')
    );
    click('.m-audio-play');
    await settle();
    expect(speakCalls).toHaveLength(1);
    expect(speakCalls[0].text).toContain('Good listening starts');
    expect(speakCalls[0].opts).toEqual({ voiceId: 'ljspeech', rate: 1 });
    expect(document.querySelector('.m-audio-play')?.getAttribute('aria-pressed')).toBe('true');

    const rate125 = [...document.querySelectorAll<HTMLButtonElement>('.m-audio-pill')].find(
      (node) => node.textContent?.trim() === '1.25x'
    )!;
    rate125.click();
    flushSync();
    await settle();
    expect(speakCalls[speakCalls.length - 1].opts).toEqual({ voiceId: 'ljspeech', rate: 1.25 });

    click('[data-voice="joe"]');
    await settle();
    expect(speakCalls[speakCalls.length - 1].opts).toEqual({ voiceId: 'joe', rate: 1.25 });

    settleNative();
    await settle();
    expect(document.querySelector('.m-audio-play')?.getAttribute('aria-pressed')).toBe('false');

    click('[data-english-segment="vocab"]');
    await settle();
    expect(stopSpeaking).toHaveBeenCalled();
    expect(pendingIds).toHaveLength(0);
  });
});

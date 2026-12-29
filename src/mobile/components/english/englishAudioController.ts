/**
 * Mobile English audio & speaking-eval controller.
 *
 * - TTS: routes every read-aloud through `androidBridge.speakEnglish(text, { voiceId, rate })`.
 *   Built-in `ljspeech` is the default; `joe` is selectable only after the `tts-joe` pack is installed.
 * - Speaking evaluation (J03): local `pronunciation-en` pack first, then paired online companion
 *   `POST /api/v1/companion/pronunciation/score` (0 MB on phone), otherwise explicit guidance state.
 *   Never fabricates or estimates a score without a real PronunciationResult.
 */
import {
  androidBridge,
  isNativeAndroidShell,
  type ExternalPackStatus
} from '../../bridge';
import type { PronunciationProgress, PronunciationResult } from '../../../lib/light';

export type EnglishVoiceId = 'ljspeech' | 'joe';

export type EnglishRate = 0.75 | 1 | 1.25;

export type SpeakingEvalMode = 'local' | 'companion' | 'unavailable';

export type SpeakingEvalUnavailableReason =
  | 'local-pack-missing'
  | 'companion-not-paired'
  | 'companion-offline'
  | 'companion-unsupported';

export interface EnglishAudioSnapshot {
  voiceId: EnglishVoiceId;
  rate: number;
  playing: boolean;
  loop: boolean;
  joeAvailable: boolean;
  pronPackInstalled: boolean;
  notice: string;
}

export interface SpeakOutcome {
  ok: boolean;
  cancelled?: boolean;
  voiceId?: EnglishVoiceId;
  rate?: number;
  error?: string;
}

export interface VoiceSelectOutcome {
  ok: boolean;
  voiceId: EnglishVoiceId;
  notice?: string;
}

export interface SpeakingEvalAvailability {
  mode: SpeakingEvalMode;
  joeAvailable: boolean;
  localPackInstalled: boolean;
  companionConfigured: boolean;
  companionOnline: boolean;
  guidance: string;
}

export interface SpeakingScoreOptions {
  signal?: AbortSignal;
  onProgress?: (progress: PronunciationProgress) => void;
}

export type SpeakingScoreOutcome =
  | { status: 'scored'; mode: 'local' | 'companion'; result: PronunciationResult }
  | {
      status: 'guided';
      mode: 'unavailable';
      reason: SpeakingEvalUnavailableReason;
      guidance: string;
    }
  | { status: 'error'; mode: 'local' | 'companion'; error: string };

export interface CompanionEndpointLike {
  kind?: string;
  url: string;
}

export interface CompanionConfigLike {
  deviceId?: string;
  deviceToken?: string;
  activeEndpoint?: CompanionEndpointLike | null;
  endpoints?: CompanionEndpointLike[];
}

export interface EnglishAudioDeps {
  speak: (
    text: string,
    opts: { voiceId: EnglishVoiceId; rate: number }
  ) => Promise<{ ok: boolean; error?: string }>;
  stopSpeaking: () => void;
  listPacks: () => Promise<ExternalPackStatus[]>;
  getCompanionConfig: () => Promise<CompanionConfigLike | null>;
  probeCompanionOnline: () => Promise<boolean>;
  scoreLocal: (
    audio: Blob,
    text: string,
    opts?: { signal?: AbortSignal; onProgress?: (progress: PronunciationProgress) => void }
  ) => Promise<PronunciationResult>;
  releaseLocal: () => Promise<void> | void;
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  isNativeShell: () => boolean;
  setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer: (handle: ReturnType<typeof setTimeout>) => void;
}

export interface EnglishAudioControllerOptions {
  deps?: Partial<EnglishAudioDeps>;
  onChange?: (snapshot: EnglishAudioSnapshot) => void;
}

export const JOE_UNAVAILABLE_NOTICE =
  '未安装扩展男声 Joe，可先在设置里下载扩展包再切换';

export const SPEAKING_EVAL_GUIDANCE =
  '待连接电脑伴侣或下载离线评分包（pronunciation-en，约 73 MB）后即可获得真实评分，未评分前不显示任何估算分数。';

const LOOP_RESTART_DELAY_MS = 220;
const COMPANION_SCORE_TIMEOUT_MS = 45000;
const PRONUNCIATION_PACK_ID = 'pronunciation-en';
const JOE_PACK_ID = 'tts-joe';

type TimerHandle = ReturnType<typeof setTimeout>;

interface LibHelpers {
  getCompanionConfig?: () => CompanionConfigLike | null;
  refreshCompanionConnection?: (opts?: {
    force?: boolean;
    allowRestart?: boolean;
  }) => Promise<unknown>;
  scorePronunciation?: (
    audio: Blob,
    text: string,
    opts?: { signal?: AbortSignal; onProgress?: (progress: PronunciationProgress) => void }
  ) => Promise<PronunciationResult>;
  releasePronunciation?: () => void;
}

let libPromise: Promise<LibHelpers | null> | undefined;

function loadLib(): Promise<LibHelpers | null> {
  libPromise ??= import('../../../lib')
    .then((mod) => mod as unknown as LibHelpers)
    .catch(() => null);
  return libPromise;
}

function defaultDeps(): EnglishAudioDeps {
  return {
    speak: (text, opts) => androidBridge.speakEnglish(text, opts),
    stopSpeaking: () => androidBridge.stopSpeaking(),
    listPacks: () => androidBridge.listExternalPacks(),
    getCompanionConfig: async () => {
      const lib = await loadLib();
      if (typeof lib?.getCompanionConfig !== 'function') return null;
      try {
        return lib.getCompanionConfig();
      } catch {
        return null;
      }
    },
    probeCompanionOnline: async () => {
      const lib = await loadLib();
      if (typeof lib?.refreshCompanionConnection !== 'function') return false;
      try {
        return Boolean(await lib.refreshCompanionConnection({ allowRestart: false }));
      } catch {
        return false;
      }
    },
    scoreLocal: async (audio, text, opts) => {
      const lib = await loadLib();
      if (typeof lib?.scorePronunciation !== 'function') {
        throw new Error('本地离线评分暂不可用');
      }
      return lib.scorePronunciation(audio, text, opts);
    },
    releaseLocal: async () => {
      const lib = await loadLib();
      if (typeof lib?.releasePronunciation === 'function') lib.releasePronunciation();
    },
    fetchImpl: (input, init) => fetch(input, init),
    isNativeShell: () => isNativeAndroidShell(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle)
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * A real PronunciationResult must carry at least one finite score and a words array.
 * Anything else is rejected so the UI can never render an estimated or fabricated score (J03).
 */
export function isValidPronunciationResult(value: unknown): value is PronunciationResult {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const scores =
    record.scores && typeof record.scores === 'object'
      ? (record.scores as Record<string, unknown>)
      : {};
  if (!isFiniteNumber(record.prob) && !isFiniteNumber(scores.total)) return false;
  return Array.isArray(record.words);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function errorMessageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export class EnglishAudioController {
  private readonly deps: EnglishAudioDeps;
  private readonly onChange?: (snapshot: EnglishAudioSnapshot) => void;

  private voiceId: EnglishVoiceId = 'ljspeech';
  private rate: number = 1;
  private playing = false;
  private loop = false;
  private joeAvailable = false;
  private pronPackInstalled = false;
  private notice = '';
  private seq = 0;
  private loopTimer: TimerHandle | null = null;
  private loopText = '';
  private disposed = false;

  constructor(options: EnglishAudioControllerOptions = {}) {
    this.deps = { ...defaultDeps(), ...options.deps };
    this.onChange = options.onChange;
  }

  snapshot(): EnglishAudioSnapshot {
    return {
      voiceId: this.voiceId,
      rate: this.rate,
      playing: this.playing,
      loop: this.loop,
      joeAvailable: this.joeAvailable,
      pronPackInstalled: this.pronPackInstalled,
      notice: this.notice
    };
  }

  private emit(): void {
    if (!this.onChange) return;
    try {
      this.onChange(this.snapshot());
    } catch {
      // UI callbacks must never break audio scheduling.
    }
  }

  private clearLoopTimer(): void {
    if (this.loopTimer !== null) {
      this.deps.clearTimer(this.loopTimer);
      this.loopTimer = null;
    }
  }

  private async safeListPacks(): Promise<ExternalPackStatus[]> {
    try {
      const list = await this.deps.listPacks();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  async refreshPacks(): Promise<{ joeAvailable: boolean; pronPackInstalled: boolean }> {
    const packs = await this.safeListPacks();
    const joeAvailable = packs.some((pack) => pack.id === JOE_PACK_ID && pack.installed);
    const pronPackInstalled = packs.some(
      (pack) => pack.id === PRONUNCIATION_PACK_ID && pack.installed
    );
    const changed = joeAvailable !== this.joeAvailable || pronPackInstalled !== this.pronPackInstalled;
    this.joeAvailable = joeAvailable;
    this.pronPackInstalled = pronPackInstalled;
    if (this.voiceId === 'joe' && !joeAvailable) {
      this.voiceId = 'ljspeech';
      this.notice = JOE_UNAVAILABLE_NOTICE;
    }
    if (changed) this.emit();
    return { joeAvailable, pronPackInstalled };
  }

  async selectVoice(voiceId: EnglishVoiceId): Promise<VoiceSelectOutcome> {
    if (voiceId === this.voiceId) {
      return { ok: true, voiceId: this.voiceId };
    }
    if (voiceId === 'joe') {
      if (!this.joeAvailable) await this.refreshPacks();
      if (!this.joeAvailable) {
        this.notice = JOE_UNAVAILABLE_NOTICE;
        this.emit();
        return { ok: false, voiceId: this.voiceId, notice: this.notice };
      }
    }
    this.voiceId = voiceId;
    this.notice = '';
    this.emit();
    if (this.playing && this.loopText.trim()) {
      await this.playSentence(this.loopText);
    }
    return { ok: true, voiceId: this.voiceId };
  }

  setRate(rate: number): void {
    if (!isFiniteNumber(rate) || rate <= 0 || rate === this.rate) return;
    this.rate = rate;
    this.emit();
    if (this.playing && this.loopText.trim()) {
      void this.playSentence(this.loopText);
    }
  }

  setLoop(next: boolean): void {
    if (next === this.loop) return;
    this.loop = next;
    if (!next) this.clearLoopTimer();
    this.emit();
    if (next && this.playing && this.loopText.trim()) {
      void this.playSentence(this.loopText);
    }
  }

  private async speakInternal(text: string): Promise<SpeakOutcome> {
    const voiceId = this.voiceId;
    const rate = this.rate;
    this.clearLoopTimer();
    const seq = ++this.seq;
    let response: { ok: boolean; error?: string };
    try {
      response = await this.deps.speak(text, { voiceId, rate });
    } catch (err) {
      response = { ok: false, error: errorMessageOf(err, '朗读失败') };
    }
    if (seq !== this.seq) {
      return { ok: false, cancelled: true };
    }
    if (!response?.ok) {
      const error = response?.error || '当前环境暂不支持离线语音合成';
      this.playing = false;
      this.loopText = '';
      this.notice = error;
      this.emit();
      return { ok: false, cancelled: false, error };
    }
    if (this.notice) {
      this.notice = '';
      this.emit();
    }
    if (
      this.loop &&
      this.playing &&
      this.loopText === text &&
      seq === this.seq &&
      this.deps.isNativeShell()
    ) {
      this.loopTimer = this.deps.setTimer(() => {
        this.loopTimer = null;
        if (this.playing && this.loop && seq === this.seq && this.loopText === text) {
          void this.speakInternal(text);
        }
      }, LOOP_RESTART_DELAY_MS);
      return { ok: true, cancelled: false, voiceId, rate };
    }
    if (this.playing && seq === this.seq) {
      this.playing = false;
      this.loopText = '';
      this.emit();
    }
    return { ok: true, cancelled: false, voiceId, rate };
  }

  async speakWord(text: string): Promise<SpeakOutcome> {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) {
      this.notice = '暂无可朗读英文';
      this.emit();
      return { ok: false, cancelled: false, error: this.notice };
    }
    this.clearLoopTimer();
    this.playing = false;
    this.loopText = '';
    this.emit();
    return this.speakInternal(clean);
  }

  async playSentence(text: string): Promise<SpeakOutcome> {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) {
      this.clearLoopTimer();
      this.seq++;
      this.playing = false;
      this.loopText = '';
      this.notice = '当前段落暂无可朗读英文';
      this.emit();
      return { ok: false, cancelled: false, error: this.notice };
    }
    this.playing = true;
    this.loopText = clean;
    this.notice = '';
    this.emit();
    return this.speakInternal(clean);
  }

  speakSentence(text: string): Promise<SpeakOutcome> {
    return this.playSentence(text);
  }

  stop(): void {
    this.clearLoopTimer();
    this.seq++;
    const hadState = this.playing || this.notice !== '';
    this.playing = false;
    this.loopText = '';
    this.notice = '';
    try {
      this.deps.stopSpeaking();
    } catch {
      // Stopping an idle native TTS engine is harmless.
    }
    if (hadState) this.emit();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    try {
      void Promise.resolve(this.deps.releaseLocal()).catch(() => {});
    } catch {
      // Releasing an unloaded pronunciation worker is harmless.
    }
  }

  async resolveAvailability(): Promise<SpeakingEvalAvailability> {
    const packs = await this.safeListPacks();
    const joeAvailable = packs.some((pack) => pack.id === JOE_PACK_ID && pack.installed);
    const localPackInstalled = packs.some(
      (pack) => pack.id === PRONUNCIATION_PACK_ID && pack.installed
    );
    let changed = joeAvailable !== this.joeAvailable || localPackInstalled !== this.pronPackInstalled;
    this.joeAvailable = joeAvailable;
    this.pronPackInstalled = localPackInstalled;
    if (this.voiceId === 'joe' && !joeAvailable) {
      this.voiceId = 'ljspeech';
      this.notice = JOE_UNAVAILABLE_NOTICE;
      changed = true;
    }

    let config: CompanionConfigLike | null = null;
    try {
      config = await this.deps.getCompanionConfig();
    } catch {
      config = null;
    }
    const companionConfigured = Boolean(config);
    let companionOnline = false;
    if (!localPackInstalled && companionConfigured) {
      try {
        companionOnline = await this.deps.probeCompanionOnline();
      } catch {
        companionOnline = false;
      }
    }

    const mode: SpeakingEvalMode = localPackInstalled
      ? 'local'
      : companionConfigured && companionOnline
        ? 'companion'
        : 'unavailable';
    if (changed) this.emit();
    return {
      mode,
      joeAvailable,
      localPackInstalled,
      companionConfigured,
      companionOnline,
      guidance: SPEAKING_EVAL_GUIDANCE
    };
  }

  async scoreSpeaking(
    audio: Blob,
    text: string,
    opts: SpeakingScoreOptions = {}
  ): Promise<SpeakingScoreOutcome> {
    const availability = await this.resolveAvailability();
    if (availability.mode === 'unavailable') {
      const reason: SpeakingEvalUnavailableReason = availability.companionConfigured
        ? 'companion-offline'
        : 'companion-not-paired';
      return {
        status: 'guided',
        mode: 'unavailable',
        reason,
        guidance: availability.guidance
      };
    }
    if (opts.signal?.aborted) {
      return { status: 'error', mode: availability.mode, error: '已取消' };
    }
    const cleanText = typeof text === 'string' ? text.trim() : '';
    if (!cleanText) {
      return { status: 'error', mode: availability.mode, error: '请先选择要评分的英文文本' };
    }
    if (!audio || !(audio.size > 0)) {
      return { status: 'error', mode: availability.mode, error: '没有录到声音，请重试' };
    }
    if (availability.mode === 'local') {
      return this.scoreWithLocal(audio, cleanText, opts);
    }
    return this.scoreWithCompanion(audio, cleanText, opts);
  }

  private async scoreWithLocal(
    audio: Blob,
    text: string,
    opts: SpeakingScoreOptions
  ): Promise<SpeakingScoreOutcome> {
    try {
      const result = await this.deps.scoreLocal(audio, text, {
        signal: opts.signal,
        onProgress: opts.onProgress
      });
      if (!isValidPronunciationResult(result)) {
        return { status: 'error', mode: 'local', error: '评分结果缺少有效分数，未生成分数' };
      }
      return { status: 'scored', mode: 'local', result };
    } catch (err) {
      return {
        status: 'error',
        mode: 'local',
        error: errorMessageOf(err, '离线评分失败，请稍后重试')
      };
    }
  }

  private async scoreWithCompanion(
    audio: Blob,
    text: string,
    opts: SpeakingScoreOptions
  ): Promise<SpeakingScoreOutcome> {
    let config: CompanionConfigLike | null = null;
    try {
      config = await this.deps.getCompanionConfig();
    } catch {
      config = null;
    }
    const baseUrl = (
      config?.activeEndpoint?.url ??
      config?.endpoints?.[0]?.url ??
      ''
    ).replace(/\/+$/, '');
    if (!config || !config.deviceToken || !baseUrl) {
      return {
        status: 'guided',
        mode: 'unavailable',
        reason: 'companion-not-paired',
        guidance: SPEAKING_EVAL_GUIDANCE
      };
    }

    let audioBase64: string;
    try {
      const bytes = new Uint8Array(await audio.arrayBuffer());
      audioBase64 = bytesToBase64(bytes);
    } catch {
      return { status: 'error', mode: 'companion', error: '无法读取录音数据，请重录后再评分' };
    }

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (opts.signal) {
      if (opts.signal.aborted) {
        return { status: 'error', mode: 'companion', error: '已取消' };
      }
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }
    const timeout = this.deps.setTimer(() => {
      controller.abort();
    }, COMPANION_SCORE_TIMEOUT_MS);

    let response: Response;
    try {
      response = await this.deps.fetchImpl(`${baseUrl}/api/v1/companion/pronunciation/score`, {
        method: 'POST',
        credentials: 'omit',
        headers: {
          Authorization: `Bearer ${config.deviceToken}`,
          'X-LO-Device-Id': config.deviceId ?? '',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          text,
          audioBase64,
          mimeType: audio.type || 'application/octet-stream'
        }),
        signal: controller.signal
      });
    } catch {
      if (opts.signal?.aborted) {
        return { status: 'error', mode: 'companion', error: '已取消' };
      }
      return {
        status: 'guided',
        mode: 'unavailable',
        reason: 'companion-offline',
        guidance: SPEAKING_EVAL_GUIDANCE
      };
    } finally {
      this.deps.clearTimer(timeout);
      opts.signal?.removeEventListener('abort', onAbort);
    }

    if (response.status === 401 || response.status === 403) {
      const message = await this.readCompanionError(response);
      return {
        status: 'error',
        mode: 'companion',
        error: message || '电脑伴侣设备令牌无效或已失效，请重新配对'
      };
    }
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      return {
        status: 'guided',
        mode: 'unavailable',
        reason: 'companion-unsupported',
        guidance: SPEAKING_EVAL_GUIDANCE
      };
    }
    if (!response.ok) {
      const message = await this.readCompanionError(response);
      return {
        status: 'error',
        mode: 'companion',
        error: message || `电脑伴侣代评失败（HTTP ${response.status}）`
      };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { status: 'error', mode: 'companion', error: '电脑伴侣返回的评分结果无法解析' };
    }
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    if (record.ok === false) {
      const errObj =
        record.error && typeof record.error === 'object'
          ? (record.error as { message?: string })
          : null;
      return {
        status: 'error',
        mode: 'companion',
        error: errObj?.message || '电脑伴侣未能完成评分'
      };
    }
    const candidate = record.result ?? record.pronunciation ?? record.data ?? payload;
    if (!isValidPronunciationResult(candidate)) {
      return {
        status: 'error',
        mode: 'companion',
        error: '电脑伴侣未返回有效评分结果，未生成分数'
      };
    }
    return {
      status: 'scored',
      mode: 'companion',
      result: {
        ...candidate,
        warnings: Array.isArray(candidate.warnings) ? candidate.warnings : [],
        words: candidate.words
      }
    };
  }

  private async readCompanionError(response: Response): Promise<string> {
    try {
      const body = (await response.json()) as { error?: { message?: string } | string };
      if (typeof body?.error === 'string') return body.error;
      if (body?.error && typeof body.error === 'object' && body.error.message) {
        return String(body.error.message);
      }
    } catch {
      // Non-JSON error body.
    }
    return '';
  }
}

export function createEnglishAudioController(
  options: EnglishAudioControllerOptions = {}
): EnglishAudioController {
  return new EnglishAudioController(options);
}

import type { Block, ReadAloudCallbacks, ReadAloudController, VoiceInfo } from './types';
import { sentenceRanges } from './text';
import { isBetaBuild } from './beta-env';
import { piperUsable, resetPiper, synthesizePiper, type PiperVoice } from './piper';

const VOICE_KEY = 'lo.voice';
/** Saved in `lo.voice` to select the standard female Piper voice. */
export const PIPER_FEMALE_VOICE_ID = 'piper:female';
/** Saved in `lo.voice` to select the standard male Piper voice pack. */
export const PIPER_MALE_VOICE_ID = 'piper:male';
export const PIPER_GB_FEMALE_VOICE_ID = 'piper:gb-female';
/** Beta/dev builds bundle both standard voices; release builds strip them and download on demand. */
export const BUNDLED_PIPER_VOICE_AVAILABLE = isBetaBuild() || Boolean(import.meta.env.DEV);

const PIPER_VOICE_BY_ID: Record<string, PiperVoice> = {
  [PIPER_FEMALE_VOICE_ID]: 'tts-std-female',
  [PIPER_MALE_VOICE_ID]: 'tts-std-male',
  [PIPER_GB_FEMALE_VOICE_ID]: 'tts-std-gb-female'
};
const VOICE_WAIT_MS = 1_000;
const WORD_CACHE_LIMIT = 160;
let playbackVersion = 0;
let stopCurrentAudio: (() => void) | null = null;
let currentAudioEl: HTMLAudioElement | null = null;
const wordAudioCache = new Map<string, ArrayBuffer>();

export function clearWordAudioCache(): void {
  wordAudioCache.clear();
}

function getCachedWordAudio(key: string): ArrayBuffer | undefined {
  const wav = wordAudioCache.get(key);
  if (!wav) return undefined;
  wordAudioCache.delete(key);
  wordAudioCache.set(key, wav);
  return wav;
}

function cacheWordAudio(key: string, wav: ArrayBuffer): void {
  if (wav.byteLength > 512 * 1024) return;
  wordAudioCache.delete(key);
  wordAudioCache.set(key, wav);
  while (wordAudioCache.size > WORD_CACHE_LIMIT) {
    const oldest = wordAudioCache.keys().next();
    if (oldest.done) break;
    wordAudioCache.delete(oldest.value);
  }
}

export const ttsSupported = (): boolean => typeof window !== 'undefined'
  && Boolean(window.speechSynthesis)
  && typeof window.SpeechSynthesisUtterance === 'function';

function localVoices(synth: SpeechSynthesis): SpeechSynthesisVoice[] {
  return synth.getVoices().filter((voice) => voice.localService);
}

function localEnglishVoices(synth: SpeechSynthesis): SpeechSynthesisVoice[] {
  return localVoices(synth).filter((voice) => /^en(?:[-_]|$)/i.test(voice.lang));
}

// Prefer local English voices. If the OS has no English pack, fall back to any local voice
// instead of refusing to read aloud: the engine still voices English text (with an accent)
// without sending article content to a remote TTS service.
function availableLocalVoices(synth: SpeechSynthesis): SpeechSynthesisVoice[] {
  const english = localEnglishVoices(synth);
  return english.length > 0 ? english : localVoices(synth);
}

function waitForVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const finish = (voices: SpeechSynthesisVoice[]) => {
      clearTimeout(timer);
      synth.removeEventListener('voiceschanged', changed);
      resolve(voices);
    };
    const changed = () => {
      const voices = availableLocalVoices(synth);
      if (voices.length) finish(voices);
    };
    const timer = setTimeout(() => finish(availableLocalVoices(synth)), VOICE_WAIT_MS);
    synth.addEventListener('voiceschanged', changed);
    changed();
  });
}

const isNatural = (voice: SpeechSynthesisVoice) => /natural|neural/i.test(voice.name);
const isEnglish = (voice: SpeechSynthesisVoice) => /^en(?:[-_]|$)/i.test(voice.lang);

export async function listVoices(): Promise<VoiceInfo[]> {
  if (!ttsSupported()) return [];
  const voices = await waitForVoices(window.speechSynthesis);
  return voices
    .map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, natural: isNatural(v) }))
    .sort((a, b) => Number(b.natural) - Number(a.natural));
}

export const getVoiceId = (): string | null => localStorage.getItem(VOICE_KEY);
export const setVoiceId = (id: string | null): void => {
  const previous = getVoiceId();
  if (id) localStorage.setItem(VOICE_KEY, id);
  else localStorage.removeItem(VOICE_KEY);
  if (id !== previous) {
    wordAudioCache.clear();
    resetPiper();
  }
};

function chooseVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const id = getVoiceId();
  return (
    voices.find((v) => v.voiceURI === id) ??
    voices.find((v) => isEnglish(v) && isNatural(v)) ??
    voices.find(isEnglish) ??
    voices.find(isNatural) ??
    voices[0]
  );
}

function utterance(text: string, rate: number, voice: SpeechSynthesisVoice): SpeechSynthesisUtterance {
  const u = new window.SpeechSynthesisUtterance(text);
  // A non-English fallback voice still reads English text; keep the requested language English
  // so the engine applies English pronunciation rules instead of reading letters as Chinese.
  u.lang = isEnglish(voice) ? voice.lang : 'en-US';
  u.rate = rate;
  u.voice = voice;
  return u;
}

function whenVoicesReady(synth: SpeechSynthesis, run: (voices: SpeechSynthesisVoice[]) => void): void {
  const voices = availableLocalVoices(synth);
  if (voices.length) run(voices);
  else void waitForVoices(synth).then(run);
}

function stopAudio(): void {
  const stop = stopCurrentAudio;
  stopCurrentAudio = null;
  stop?.();
}

function nextPlaybackVersion(): number {
  const version = ++playbackVersion;
  stopAudio();
  if (ttsSupported()) {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (synth.paused) synth.resume();
  }
  return version;
}

function canUsePiper(): boolean {
  const id = getVoiceId();
  return piperUsable() && (!id || Object.prototype.hasOwnProperty.call(PIPER_VOICE_BY_ID, id));
}

function piperVoice(): PiperVoice {
  const id = getVoiceId();
  return (id && PIPER_VOICE_BY_ID[id]) || 'tts-std-female';
}

const previewFiles = new Map([
  [PIPER_FEMALE_VOICE_ID, 'us-female.mp3'],
  [PIPER_MALE_VOICE_ID, 'us-male.mp3'],
  [PIPER_GB_FEMALE_VOICE_ID, 'gb-female.mp3']
]);

export function playVoicePreview(voiceId: string): Promise<'ended' | 'stopped' | 'error'> {
  const file = previewFiles.get(voiceId);
  if (!file) return Promise.resolve('error');
  nextPlaybackVersion();
  return playSingleAudio(file);
}

function playSingleAudio(source: ArrayBuffer | string): Promise<'ended' | 'stopped' | 'error'> {
  return new Promise((resolve) => {
    let settled = false;
    let url = '';
    let audio: HTMLAudioElement | null = null;
    const finish = (result: 'ended' | 'stopped' | 'error') => {
      if (settled) return;
      settled = true;
      if (audio) {
        audio.onended = null;
        audio.onerror = null;
        try {
          audio.pause();
        } catch {
          // ignore
        }
      }
      if (currentAudioEl === audio) currentAudioEl = null;
      if (url && typeof source !== 'string') URL.revokeObjectURL(url);
      if (stopCurrentAudio === stop) stopCurrentAudio = null;
      resolve(result);
    };
    const stop = () => finish('stopped');
    stopCurrentAudio = stop;
    try {
      url = typeof source === 'string'
        ? new URL(`tts/previews/${source}`, document.baseURI).href
        : URL.createObjectURL(new Blob([source], { type: 'audio/wav' }));
      audio = new Audio(url);
      currentAudioEl = audio;
      audio.onended = () => finish('ended');
      audio.onerror = () => finish('error');
      void audio.play().catch(() => finish('error'));
    } catch {
      finish('error');
    }
  });
}

function playChunkAudio(
  wav: ArrayBuffer,
  fallbackDuration: number,
  onProgress: (progress: number) => void
): Promise<'ended' | 'stopped' | 'error'> {
  return new Promise((resolve) => {
    let settled = false;
    let url = '';
    let audio: HTMLAudioElement | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const finish = (result: 'ended' | 'stopped' | 'error') => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (audio) {
        audio.onended = null;
        audio.onerror = null;
        try {
          audio.pause();
        } catch {
          // ignore
        }
      }
      if (currentAudioEl === audio) currentAudioEl = null;
      if (url) URL.revokeObjectURL(url);
      if (stopCurrentAudio === stop) stopCurrentAudio = null;
      resolve(result);
    };
    const stop = () => finish('stopped');
    stopCurrentAudio = stop;
    try {
      url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      audio = new Audio(url);
      currentAudioEl = audio;
      const tick = () => {
        if (!audio) return;
        const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallbackDuration;
        onProgress(d > 0 ? Math.min(1, audio.currentTime / d) : 0);
      };
      audio.onended = () => finish('ended');
      audio.onerror = () => finish('error');
      onProgress(0);
      timer = setInterval(tick, 60);
      void audio.play().catch(() => finish('error'));
    } catch {
      finish('error');
    }
  });
}

function speakWordWithBrowser(word: string, version: number): void {
  if (!ttsSupported()) return;
  const synth = window.speechSynthesis;
  whenVoicesReady(synth, (voices) => {
    if (version !== playbackVersion) return;
    const voice = chooseVoice(voices);
    if (voice) synth.speak(utterance(word, 0.9, voice));
  });
}

export function speakWord(word: string): void {
  const version = nextPlaybackVersion();
  if (!ttsSupported() && !piperUsable()) return;
  if (canUsePiper()) {
    const voice = piperVoice();
    const key = `${voice}|${word.trim().toLowerCase()}`;
    const cached = getCachedWordAudio(key);
    if (cached) {
      void playSingleAudio(cached).then((result) => {
        if (result === 'error' && version === playbackVersion) speakWordWithBrowser(word, version);
      });
      return;
    }
    void synthesizePiper(word, 0.9, voice)
      .then(({ wav }) => {
        cacheWordAudio(key, wav);
        if (version !== playbackVersion) return;
        return playSingleAudio(wav).then((result) => {
          if (result === 'error' && version === playbackVersion) speakWordWithBrowser(word, version);
        });
      })
      .catch(() => {
        if (version !== playbackVersion) return;
        speakWordWithBrowser(word, version);
      });
    return;
  }
  speakWordWithBrowser(word, version);
}

/** Stop any word/narration playback and discard pending synthesis results. */
export function stopSpeaking(): void {
  nextPlaybackVersion();
}

// Piper synthesizes a whole chunk with one prosody curve, so keep consecutive sentences
// together up to the chunk limit instead of synthesizing every sentence separately.
function* splitLongSentence(
  text: string,
  start: number,
  end: number,
  limit: number
): IterableIterator<{ start: number; end: number }> {
  let cursor = start;
  while (cursor < end) {
    while (cursor < end && /\s/.test(text[cursor])) cursor += 1;
    if (cursor >= end) return;
    if (end - cursor <= limit) {
      yield { start: cursor, end };
      return;
    }
    let bound = cursor + limit;
    // Keep UTF-16 surrogate pairs together when a long token has no spaces.
    if (/[\uDC00-\uDFFF]/.test(text[bound])) bound -= 1;
    let split = -1;
    const min = cursor + Math.max(24, Math.floor(limit * 0.5));
    const newline = text.lastIndexOf('\n', bound - 1);
    if (newline >= min) split = newline;
    if (split < 0) {
      for (const match of text.slice(min, bound).matchAll(/[;,:\u2013\u2014]/g)) {
        const at = min + match.index;
        if (/\s/.test(text[at + 1] ?? ' ')) split = at + 1;
      }
    }
    if (split > cursor) {
      yield { start: cursor, end: split };
      cursor = split;
      continue;
    }
    const space = text.slice(cursor, bound + 1).search(/\s+\S*$/);
    const next = space > 0 ? cursor + space : bound;
    yield { start: cursor, end: next > cursor ? next : bound };
    cursor = next > cursor ? next : bound;
  }
}

function* speechChunks(text: string, limit: number): IterableIterator<{ start: number; end: number }> {
  const first = text.search(/\S/);
  if (first < 0) return;
  const last = text.trimEnd().length;
  if (last - first <= limit) {
    yield { start: first, end: last };
    return;
  }

  let pending: { start: number; end: number } | null = null;
  for (const sentence of sentenceRanges(text)) {
    if (sentence.end - sentence.start > limit) {
      if (pending) {
        yield pending;
        pending = null;
      }
      yield* splitLongSentence(text, sentence.start, sentence.end, limit);
      continue;
    }
    if (pending && sentence.end - pending.start <= limit) {
      pending.end = sentence.end;
      continue;
    }
    if (pending) yield pending;
    pending = { start: sentence.start, end: sentence.end };
  }
  if (pending) yield pending;
}

// Normalize typography that espeak-ng reads poorly while leaving the displayed article untouched.
function speechText(text: string): string {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, ', ')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

interface WordRange {
  start: number;
  end: number;
}

function englishWordRanges(text: string, start: number, end: number): WordRange[] {
  const slice = text.slice(start, end);
  const ranges: WordRange[] = [];
  const re = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(slice))) {
    ranges.push({ start: start + match.index, end: start + match.index + match[0].length });
  }
  return ranges;
}

interface NarrationJob {
  index: number;
  text: string;
  start: number;
  end: number;
  speech: string;
}

interface NarrationSynth {
  job: NarrationJob;
  promise: Promise<
    | { ok: true; result: { wav: ArrayBuffer; duration: number } }
    | { ok: false; error: unknown }
  >;
}

function startPiperReadAloud(
  blocks: Block[],
  startIndex: number,
  cb: ReadAloudCallbacks,
  rate: number
): ReadAloudController {
  const version = nextPlaybackVersion();
  let stopped = false;
  let paused = false;
  let finished = false;
  let fallback: ReadAloudController | null = null;
  let resumeWaiters: Array<() => void> = [];
  let currentBlock = Math.max(0, Math.min(blocks.length, Math.trunc(startIndex)));

  const active = () => !stopped && !finished && version === playbackVersion && !fallback;
  const wake = () => {
    const waiters = resumeWaiters;
    resumeWaiters = [];
    for (const wakeUp of waiters) wakeUp();
  };
  const waitIfPaused = () =>
    paused ? new Promise<void>((resolve) => resumeWaiters.push(resolve)) : Promise.resolve();

  const beginFallback = () => {
    if (stopped || version !== playbackVersion) return;
    const target = Math.max(0, Math.min(blocks.length - 1, currentBlock));
    fallback = startBrowserReadAloud(blocks, target, cb, rate);
    if (paused) fallback.pause();
  };

  const run = async () => {
    try {
      const limit = Math.max(120, Math.min(280, Math.floor(220 * rate)));
      const jobs = function* (): IterableIterator<NarrationJob> {
        for (let index = currentBlock; index < blocks.length; index++) {
          const text = blocks[index].text;
          for (const chunk of speechChunks(text, limit)) {
            const speech = speechText(text.slice(chunk.start, chunk.end));
            if (!speech) continue;
            yield { index, text, start: chunk.start, end: chunk.end, speech };
          }
        }
      };
      const startSynth = (job: NarrationJob): NarrationSynth => ({
        job,
        promise: synthesizePiper(job.speech, rate, piperVoice()).then(
          (result) => ({ ok: true as const, result }),
          (error) => ({ ok: false as const, error })
        )
      });
      const iterator = jobs();
      const first = iterator.next();
      let current: NarrationSynth | null = first.done ? null : startSynth(first.value);
      let announcedBlock = -1;
      while (current) {
        if (!active()) return;
        await waitIfPaused();
        if (!active()) return;
        const job = current.job;
        currentBlock = job.index;
        if (job.index !== announcedBlock) {
          cb.onBlock?.(job.index);
          announcedBlock = job.index;
        }
        const outcome = await current.promise;
        if (!active()) return;
        if (!outcome.ok) throw outcome.error;
        await waitIfPaused();
        if (!active()) return;
        // Synthesize the next chunk while the current one is playing; the worker serializes
        // requests, so this hides sentence gaps without keeping more than one extra WAV.
        const nextJob = iterator.next();
        const next = nextJob.done ? null : startSynth(nextJob.value);
        const words = englishWordRanges(job.text, job.start, job.end);
        let lastWordKey = -1;
        const onProgress = (progress: number) => {
          if (!words.length || !active()) return;
          const pos = job.start + progress * (job.end - job.start);
          let pick = words[0];
          for (const word of words) {
            if (word.start <= pos) pick = word;
            else break;
          }
          const key = pick.start * 1_000_000 + pick.end;
          if (key === lastWordKey) return;
          lastWordKey = key;
          cb.onWord?.(job.index, pick.start, pick.end);
        };
        const played = await playChunkAudio(outcome.result.wav, outcome.result.duration, onProgress);
        if (played === 'stopped') return;
        if (played === 'error') throw new Error('audio playback failed');
        current = next;
      }
      if (!active()) return;
      finished = true;
      cb.onEnd?.();
    } catch {
      if (stopped || version !== playbackVersion) return;
      beginFallback();
    }
  };

  void run();

  return {
    pause() {
      if (fallback) {
        fallback.pause();
        return;
      }
      if (paused || stopped) return;
      paused = true;
      currentAudioEl?.pause();
    },
    resume() {
      if (fallback) {
        fallback.resume();
        return;
      }
      if (!paused || stopped) return;
      paused = false;
      if (currentAudioEl) void currentAudioEl.play().catch(() => {});
      wake();
    },
    stop() {
      stopped = true;
      wake();
      if (fallback) {
        fallback.stop();
        fallback = null;
      } else {
        stopAudio();
      }
    },
    get playing() {
      if (fallback) return fallback.playing;
      return active() && !paused;
    }
  };
}

function startBrowserReadAloud(
  blocks: Block[],
  startIndex: number,
  cb: ReadAloudCallbacks,
  rate = 1
): ReadAloudController {
  if (!ttsSupported()) {
    stopAudio();
    cb.onError?.('这个浏览器不支持朗读');
    return { pause() {}, resume() {}, stop() {}, playing: false };
  }

  const synth = window.speechSynthesis;
  const version = nextPlaybackVersion();
  const limit = Math.max(30, Math.min(200, Math.floor(160 * rate)));
  let voice: SpeechSynthesisVoice | undefined;
  let paused = false;
  let finished = false;
  let index = Math.max(0, Math.trunc(startIndex));
  let chunks: ReturnType<typeof speechChunks> | undefined;
  let speaking: SpeechSynthesisUtterance | undefined;
  const active = () => !finished && version === playbackVersion;

  function next(): void {
    if (!active() || paused || !voice || speaking) return;
    while (index < blocks.length) {
      const text = blocks[index].text;
      if (!chunks) {
        chunks = speechChunks(text, limit);
        cb.onBlock?.(index);
        if (!active() || paused || speaking) return;
      }
      const chunk = chunks.next();
      if (chunk.done) {
        index += 1;
        chunks = undefined;
        continue;
      }

      const { start, end } = chunk.value;
      const blockIndex = index;
      const u = utterance(text.slice(start, end), rate, voice);
      speaking = u;
      u.onboundary = (event) => {
        if (event.name !== 'word' || !active() || speaking !== u || event.charIndex >= u.text.length) return;
        const offset = start + event.charIndex;
        const length = event.charLength || (/^[^\s.,!?;:]+/.exec(text.slice(offset, end))?.[0].length ?? 0);
        cb.onWord?.(blockIndex, offset, Math.min(end, offset + length));
      };
      u.onend = () => {
        if (!active() || speaking !== u) return;
        speaking = undefined;
        next();
      };
      u.onerror = (event) => {
        if (!active() || speaking !== u) return;
        speaking = undefined;
        finished = true;
        if (event.error !== 'interrupted' && event.error !== 'canceled') {
          cb.onError?.(event.error === 'not-allowed' ? '请点击朗读按钮后重试' : '朗读失败，请检查语音设置');
        }
      };
      synth.speak(u);
      return;
    }
    finished = true;
    cb.onEnd?.();
  }

  whenVoicesReady(synth, (voices) => {
    if (!active()) return;
    voice = chooseVoice(voices);
    if (!voice) {
      finished = true;
      cb.onError?.('没有可用的本机语音，请在系统设置中添加语音包后重试');
      return;
    }
    next();
  });

  return {
    pause() {
      if (!active() || paused) return;
      paused = true;
      if (speaking) synth.pause();
    },
    resume() {
      if (!active() || !paused) return;
      paused = false;
      if (synth.paused) synth.resume();
      next();
    },
    stop() {
      if (!active()) return;
      finished = true;
      synth.cancel();
    },
    get playing() {
      return active() && !paused;
    }
  };
}

export function readAloud(blocks: Block[], startIndex: number, cb: ReadAloudCallbacks, rate = 1): ReadAloudController {
  if (canUsePiper()) return startPiperReadAloud(blocks, startIndex, cb, rate);
  return startBrowserReadAloud(blocks, startIndex, cb, rate);
}

// Local voice models are loaded on demand (first speak/read action), not on app startup or on
// unrelated clicks: keeping a 63 MB model + WASM runtime warm while idle adds ~200-300 MB.
// `piper.ts` releases the worker again after a period without TTS requests.

import type { Block, ReadAloudCallbacks, ReadAloudController, VoiceInfo } from './types';
import { sentenceRanges } from './text';

const VOICE_KEY = 'lo.voice';
const VOICE_WAIT_MS = 1_000;
let playbackVersion = 0;

export const ttsSupported = (): boolean => typeof window !== 'undefined'
  && Boolean(window.speechSynthesis)
  && typeof window.SpeechSynthesisUtterance === 'function';

function waitForVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      synth.removeEventListener('voiceschanged', changed);
      resolve(synth.getVoices());
    };
    const changed = () => {
      if (synth.getVoices().length) finish();
    };
    const timer = setTimeout(finish, VOICE_WAIT_MS);
    synth.addEventListener('voiceschanged', changed);
    changed();
  });
}

const isEnglish = (voice: SpeechSynthesisVoice) => /^en(?:[-_]|$)/i.test(voice.lang);
const isNatural = (voice: SpeechSynthesisVoice) => /natural|neural/i.test(voice.name);

export async function listVoices(): Promise<VoiceInfo[]> {
  if (!ttsSupported()) return [];
  const voices = await waitForVoices(window.speechSynthesis);
  return voices
    .filter(isEnglish)
    .map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, natural: isNatural(v) }))
    .sort((a, b) => Number(b.natural) - Number(a.natural));
}

export const getVoiceId = (): string | null => localStorage.getItem(VOICE_KEY);
export const setVoiceId = (id: string | null): void => {
  if (id) localStorage.setItem(VOICE_KEY, id);
  else localStorage.removeItem(VOICE_KEY);
};

function chooseVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const id = getVoiceId();
  return voices.find((v) => v.voiceURI === id && isEnglish(v))
    ?? voices.find((v) => isEnglish(v) && isNatural(v))
    ?? voices.find(isEnglish);
}

function utterance(text: string, rate: number, voice?: SpeechSynthesisVoice): SpeechSynthesisUtterance {
  const u = new window.SpeechSynthesisUtterance(text);
  u.lang = voice?.lang ?? 'en-US';
  u.rate = rate;
  if (voice) u.voice = voice;
  return u;
}

function whenVoicesReady(synth: SpeechSynthesis, run: (voices: SpeechSynthesisVoice[]) => void): void {
  const voices = synth.getVoices();
  if (voices.length) run(voices);
  else void waitForVoices(synth).then(run);
}

function restartSynthesis(synth: SpeechSynthesis): number {
  const version = ++playbackVersion;
  synth.cancel();
  if (synth.paused) synth.resume();
  return version;
}

export function speakWord(word: string): void {
  if (!ttsSupported()) return;
  const synth = window.speechSynthesis;
  const version = restartSynthesis(synth);
  whenVoicesReady(synth, (voices) => {
    if (version === playbackVersion) synth.speak(utterance(word, 0.9, chooseVoice(voices)));
  });
}

function* speechChunks(text: string, limit: number): IterableIterator<{ start: number; end: number }> {
  const first = text.search(/\S/);
  if (first < 0) return;
  const last = text.trimEnd().length;
  if (last - first <= limit) {
    yield { start: first, end: last };
    return;
  }

  for (const sentence of sentenceRanges(text)) {
    let start = sentence.start;
    while (sentence.end - start > limit) {
      let end = start + limit;
      const space = text.slice(start, end + 1).search(/\s+\S*$/);
      if (space > 0) end = start + space;
      // Keep UTF-16 surrogate pairs together when a long token has no spaces.
      if (/[\uDC00-\uDFFF]/.test(text[end])) end -= 1;
      yield { start, end };
      start = end;
      while (start < sentence.end && /\s/.test(text[start])) start += 1;
    }
    if (start < sentence.end) yield { start, end: sentence.end };
  }
}

export function readAloud(blocks: Block[], startIndex: number, cb: ReadAloudCallbacks, rate = 1): ReadAloudController {
  if (!ttsSupported()) {
    cb.onError?.('这个浏览器不支持朗读');
    return { pause() {}, resume() {}, stop() {}, playing: false };
  }

  const synth = window.speechSynthesis;
  const version = restartSynthesis(synth);
  const limit = Math.max(30, Math.min(200, Math.floor(160 * rate)));
  let voice: SpeechSynthesisVoice | undefined;
  let ready = false;
  let paused = false;
  let finished = false;
  let index = Math.max(0, Math.trunc(startIndex));
  let chunks: ReturnType<typeof speechChunks> | undefined;
  let speaking: SpeechSynthesisUtterance | undefined;
  const active = () => !finished && version === playbackVersion;

  function next(): void {
    if (!active() || paused || !ready || speaking) return;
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
    ready = true;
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

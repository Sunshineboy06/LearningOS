import type { Block, ReadAloudCallbacks, ReadAloudController, VoiceInfo } from './types';

// STUB-QUALITY but functional. Codex: voice loading race (voiceschanged), natural-voice
// preference, Chrome's 15-second utterance cut-off (chunk by sentence), boundary events.

const VOICE_KEY = 'lo.voice';

export const ttsSupported = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window;

export async function listVoices(): Promise<VoiceInfo[]> {
  if (!ttsSupported()) return [];
  return speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('en'))
    .map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, natural: /natural|neural/i.test(v.name) }))
    .sort((a, b) => Number(b.natural) - Number(a.natural));
}

export const getVoiceId = (): string | null => localStorage.getItem(VOICE_KEY);
export const setVoiceId = (id: string | null): void => {
  if (id) localStorage.setItem(VOICE_KEY, id);
  else localStorage.removeItem(VOICE_KEY);
};

function utterance(text: string, rate = 1): SpeechSynthesisUtterance {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.rate = rate;
  const id = getVoiceId();
  const voice = speechSynthesis.getVoices().find((v) => v.voiceURI === id);
  if (voice) u.voice = voice;
  return u;
}

export function speakWord(word: string): void {
  if (!ttsSupported()) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance(word, 0.9));
}

export function readAloud(blocks: Block[], startIndex: number, cb: ReadAloudCallbacks, rate = 1): ReadAloudController {
  let index = startIndex;
  let playing = true;
  let stopped = false;
  const next = () => {
    if (stopped) return;
    if (index >= blocks.length) {
      playing = false;
      cb.onEnd?.();
      return;
    }
    cb.onBlock?.(index);
    const u = utterance(blocks[index].text, rate);
    const blockIndex = index;
    u.onboundary = (ev) => {
      if (ev.name === 'word') cb.onWord?.(blockIndex, ev.charIndex, ev.charIndex + (ev.charLength || 0));
    };
    u.onend = () => {
      index += 1;
      next();
    };
    u.onerror = (ev) => {
      if (ev.error !== 'interrupted' && ev.error !== 'canceled') cb.onError?.(ev.error);
    };
    speechSynthesis.speak(u);
  };
  if (ttsSupported()) {
    speechSynthesis.cancel();
    next();
  } else {
    playing = false;
    cb.onError?.('这个浏览器不支持朗读');
  }
  return {
    pause() {
      speechSynthesis.pause();
      playing = false;
    },
    resume() {
      speechSynthesis.resume();
      playing = true;
    },
    stop() {
      stopped = true;
      playing = false;
      speechSynthesis.cancel();
    },
    get playing() {
      return playing;
    }
  };
}

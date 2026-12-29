/**
 * Offline voice playback for Ice onboarding and local Ice lines.
 *
 * Primary source: the bundled trained Ice voice pack (`public/ice/voice/*.ogg`, 215 lines
 * recorded with the locked Ice master timbre — 204 common scenario lines + 11 onboarding lines).
 * Local OS Chinese speech (`voice.localService === true`) is kept only as a fallback when a
 * line has no bundled clip or audio playback fails, so no text ever leaves the machine.
 */
import { ICE_VOICE_PACK, type IceVoiceClip } from './iceVoicePack';

export type { IceVoiceClip };

const MUTE_KEY = 'lo.ice.voice.muted';
const PREFERRED_ZH_VOICE = /xiaoxiao|xiaoyi|yaoyao|huihui|tingting|meijia|lili|natural|neural/i;

const clipById = new Map<string, IceVoiceClip>();
const clipByText = new Map<string, IceVoiceClip>();

function normalizeLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

for (const clip of ICE_VOICE_PACK) {
  clipById.set(clip.id, clip);
  const key = normalizeLine(clip.text);
  if (key && !clipByText.has(key)) clipByText.set(key, clip);
}

export function iceVoiceClipForId(id: string): IceVoiceClip | undefined {
  return clipById.get(id.trim());
}

export function iceVoiceClipForText(text: string): IceVoiceClip | undefined {
  return clipByText.get(normalizeLine(text));
}

export function iceVoiceClipUrl(clip: IceVoiceClip): string {
  const relative = `ice/voice/${clip.file}`;
  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(relative, document.baseURI).href;
  }
  return relative;
}

export function isIceVoicePackSupported(): boolean {
  return typeof Audio === 'function';
}

export function isIceVoiceSupported(): boolean {
  return (
    isIceVoicePackSupported() ||
    (typeof window !== 'undefined' &&
      Boolean(window.speechSynthesis) &&
      typeof window.SpeechSynthesisUtterance === 'function')
  );
}

export function isIceVoiceMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setIceVoiceMuted(muted: boolean): boolean {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Keep session preference even if storage is blocked.
  }
  if (muted) stopIceSpeech();
  return muted;
}

export function pickLocalChineseVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const localZh = voices.filter((v) => v.localService && /^zh(?:[-_]|$)/i.test(v.lang));
  if (!localZh.length) return undefined;
  return (
    localZh.find((v) => PREFERRED_ZH_VOICE.test(v.name)) ??
    localZh.find((v) => /zh[-_](?:cn|hans)/i.test(v.lang)) ??
    localZh[0]
  );
}

let speechToken = 0;
export function iceSpeechActive() { return activeAudio !== null; }
let activeAudio: HTMLAudioElement | null = null;

function stopActiveAudio(): void {
  if (!activeAudio) return;
  const audio = activeAudio;
  activeAudio = null;
  audio.onplay = null;
  audio.onended = null;
  audio.onerror = null;
  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // Ignore audio teardown errors.
  }
}

export function stopIceSpeech(): void {
  speechToken += 1;
  stopActiveAudio();
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech cancellation errors.
  }
}

export interface SpeakIceOptions {
  onStart?: () => void;
  onEnd?: () => void;
  force?: boolean;
  clipOnly?: boolean;
}

function speakWithLocalVoice(text: string, opts: SpeakIceOptions = {}): boolean {
  const clean = text.trim();
  if (!clean || typeof window === 'undefined' || !window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
    opts.onEnd?.();
    return false;
  }

  const token = ++speechToken;
  stopActiveAudio();
  const synth = window.speechSynthesis;

  const dispatch = (voices: SpeechSynthesisVoice[]): boolean => {
    if (token !== speechToken) return false;
    const voice = pickLocalChineseVoice(voices);
    if (!voice) {
      opts.onEnd?.();
      return false;
    }
    try {
      synth.cancel();
      if (synth.paused) synth.resume();
      const u = new window.SpeechSynthesisUtterance(clean);
      u.voice = voice;
      u.lang = voice.lang || 'zh-CN';
      u.rate = 1.05;
      u.pitch = 1.1;
      u.onstart = () => {
        if (token === speechToken) opts.onStart?.();
      };
      u.onend = () => {
        if (token === speechToken) opts.onEnd?.();
      };
      u.onerror = () => {
        if (token === speechToken) opts.onEnd?.();
      };
      synth.speak(u);
      return true;
    } catch {
      opts.onEnd?.();
      return false;
    }
  };

  const immediate = synth.getVoices();
  if (immediate.length > 0) {
    return dispatch(immediate);
  }

  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    synth.removeEventListener?.('voiceschanged', finish);
    dispatch(synth.getVoices());
  };
  const timer = setTimeout(finish, 450);
  synth.addEventListener?.('voiceschanged', finish);
  return true;
}

function playClip(clip: IceVoiceClip, opts: SpeakIceOptions = {}): boolean {
  if (!isIceVoicePackSupported()) return false;
  stopActiveAudio();
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore speech cancellation errors.
    }
  }

  const token = ++speechToken;
  let settled = false;
  let audio: HTMLAudioElement;
  try {
    audio = new Audio(iceVoiceClipUrl(clip));
  } catch {
    return false;
  }
  audio.preload = 'auto';
  activeAudio = audio;

  const finish = (fallbackToSystem: boolean) => {
    if (settled) return;
    settled = true;
    if (activeAudio === audio) {
      activeAudio = null;
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
    }
    if (token !== speechToken) return;
    if (fallbackToSystem && !opts.clipOnly) {
      speakWithLocalVoice(clip.text, opts);
      return;
    }
    opts.onEnd?.();
  };

  audio.onplay = () => {
    if (token !== speechToken || settled) return;
    opts.onStart?.();
  };
  audio.onended = () => finish(false);
  audio.onerror = () => finish(true);

  try {
    const played = audio.play();
    if (played && typeof played.then === 'function') {
      played.catch(() => {
        if (token !== speechToken) return;
        stopActiveAudio();
        finish(true);
      });
    }
  } catch {
    stopActiveAudio();
    finish(true);
  }
  return true;
}

/**
 * Speaks a line with the bundled Ice voice when the exact line is in the pack;
 * otherwise falls back to local OS Chinese speech.
 */
export function speakIceLine(text: string, opts: SpeakIceOptions = {}): boolean {
  const clean = text.trim();
  if (!clean) {
    opts.onEnd?.();
    return false;
  }
  if (!opts.force && isIceVoiceMuted()) {
    opts.onEnd?.();
    return false;
  }

  const clip = iceVoiceClipForText(clean);
  if (clip && playClip(clip, opts)) {
    return true;
  }
  return speakWithLocalVoice(clean, opts);
}

/** Plays a specific bundled Ice voice clip by its pack id (e.g. `pet_01`, `intro_03`). */
export function speakIceClip(id: string, opts: SpeakIceOptions = {}): boolean {
  if (!opts.force && isIceVoiceMuted()) {
    opts.onEnd?.();
    return false;
  }
  const clip = iceVoiceClipForId(id);
  if (!clip) {
    opts.onEnd?.();
    return false;
  }
  if (playClip(clip, opts)) return true;
  return !opts.clipOnly && speakWithLocalVoice(clip.text, opts);
}

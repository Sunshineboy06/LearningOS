/**
 * Offline local Chinese speech helper for Ice onboarding / greeting lines.
 * Strictly uses local OS voices (`voice.localService === true`) so no text ever leaves the machine.
 */

const MUTE_KEY = 'lo.ice.voice.muted';
const PREFERRED_ZH_VOICE = /xiaoxiao|xiaoyi|yaoyao|huihui|tingting|meijia|lili|natural|neural/i;

let speechToken = 0;

export function isIceVoiceSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.speechSynthesis) &&
    typeof window.SpeechSynthesisUtterance === 'function'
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

export function stopIceSpeech(): void {
  speechToken += 1;
  if (!isIceVoiceSupported()) return;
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
}

/**
 * Speaks a short Chinese Ice line using a local system voice when available and unmuted.
 * Returns `true` if utterance playback was queued, or `false` when unavailable/muted.
 */
export function speakIceLine(text: string, opts: SpeakIceOptions = {}): boolean {
  const clean = text.trim();
  if (!clean || !isIceVoiceSupported()) {
    opts.onEnd?.();
    return false;
  }
  if (!opts.force && isIceVoiceMuted()) {
    opts.onEnd?.();
    return false;
  }

  const token = ++speechToken;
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

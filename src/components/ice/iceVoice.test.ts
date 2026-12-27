import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isIceVoiceMuted,
  pickLocalChineseVoice,
  setIceVoiceMuted,
  speakIceLine,
  stopIceSpeech
} from './iceVoice';

function makeVoice(partial: Partial<SpeechSynthesisVoice>): SpeechSynthesisVoice {
  return {
    default: false,
    lang: 'zh-CN',
    localService: true,
    name: 'Microsoft Huihui Desktop',
    voiceURI: 'huihui',
    ...partial
  } as SpeechSynthesisVoice;
}

describe('iceVoice local offline Chinese speech helper', () => {
  const originalSynth = window.speechSynthesis;
  const originalUtterance = window.SpeechSynthesisUtterance;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: originalSynth, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: originalUtterance, configurable: true });
  });

  it('picks only local Chinese voices and ignores remote or non-Chinese voices', () => {
    const remoteZh = makeVoice({ name: 'Google 普通话', localService: false, lang: 'zh-CN' });
    const localEn = makeVoice({ name: 'Microsoft Zira', localService: true, lang: 'en-US' });
    const localZhBasic = makeVoice({ name: 'Microsoft Kangkang', localService: true, lang: 'zh-CN' });
    const localZhPreferred = makeVoice({ name: 'Microsoft Xiaoxiao Natural', localService: true, lang: 'zh-CN' });

    expect(pickLocalChineseVoice([remoteZh, localEn])).toBeUndefined();
    expect(pickLocalChineseVoice([remoteZh, localZhBasic, localZhPreferred])).toBe(localZhPreferred);
  });

  it('speaks via local Chinese voice, respects mute state and cancels cleanly', () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    const resume = vi.fn();
    const localZh = makeVoice({ name: 'Microsoft Xiaoxiao', localService: true, lang: 'zh-CN' });

    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        paused: false,
        getVoices: () => [localZh],
        speak,
        cancel,
        resume,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      }
    });
    class FakeUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true,
      value: FakeUtterance
    });

    expect(speakIceLine('你好，我是 Ice')).toBe(true);
    expect(speak).toHaveBeenCalledTimes(1);
    const spoken = speak.mock.calls[0][0] as FakeUtterance;
    expect(spoken.voice).toBe(localZh);
    expect(spoken.text).toBe('你好，我是 Ice');

    setIceVoiceMuted(true);
    expect(isIceVoiceMuted()).toBe(true);
    expect(speakIceLine('静音期间不播报')).toBe(false);
    expect(speak).toHaveBeenCalledTimes(1);

    stopIceSpeech();
    expect(cancel).toHaveBeenCalled();
  });
});

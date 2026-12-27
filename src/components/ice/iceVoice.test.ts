import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  iceVoiceClipForId,
  iceVoiceClipForText,
  iceVoiceClipUrl,
  isIceVoiceMuted,
  pickLocalChineseVoice,
  setIceVoiceMuted,
  speakIceClip,
  speakIceLine,
  stopIceSpeech
} from './iceVoice';
import { ICE_VOICE_PACK } from './iceVoicePack';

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

  it('bundles the trained Ice voice pack including every onboarding line', () => {
    expect(ICE_VOICE_PACK.length).toBeGreaterThanOrEqual(215);
    expect(iceVoiceClipForId('intro_01')?.text).toBe('嗨，我是Ice。');
    expect(iceVoiceClipForText('嗨，我是Ice。')?.file).toBe('intro_01.ogg');
    const onboarding = ICE_VOICE_PACK.filter((clip) => clip.id.startsWith('onboarding_'));
    expect(onboarding).toHaveLength(11);
    for (const clip of onboarding) {
      expect(clip.text.length).toBeGreaterThan(0);
      expect(clip.file).toBe(`${clip.id}.ogg`);
      expect(clip.bytes).toBeGreaterThan(1000);
    }
    expect(iceVoiceClipForText(onboarding[0].text)?.id).toBe(onboarding[0].id);
  });

  it('plays bundled Ice clips offline, respects mute and stops audio cleanly', async () => {
    class FakeAudio {
      static instances: FakeAudio[] = [];
      src: string;
      preload = '';
      currentTime = 0;
      paused = true;
      onplay: (() => void) | null = null;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(src: string) {
        this.src = src;
        FakeAudio.instances.push(this);
      }
      play() {
        this.paused = false;
        this.onplay?.();
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    vi.stubGlobal('Audio', FakeAudio);
    localStorage.clear();

    const clip = iceVoiceClipForId('onboarding_intro_new')!;
    const onStart = vi.fn();
    const onEnd = vi.fn();
    expect(speakIceLine(clip.text, { onStart, onEnd })).toBe(true);
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].src).toContain('/ice/voice/onboarding_intro_new.ogg');
    expect(iceVoiceClipUrl(clip)).toContain('/ice/voice/onboarding_intro_new.ogg');
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();

    FakeAudio.instances[0].onended?.();
    expect(onEnd).toHaveBeenCalledTimes(1);

    expect(speakIceClip('pet_01')).toBe(true);
    expect(FakeAudio.instances).toHaveLength(2);
    setIceVoiceMuted(true);
    expect(FakeAudio.instances[1].paused).toBe(true);
    expect(speakIceLine(clip.text)).toBe(false);
    expect(FakeAudio.instances).toHaveLength(2);
    expect(isIceVoiceMuted()).toBe(true);

    setIceVoiceMuted(false);
    expect(speakIceClip('not-a-clip')).toBe(false);
    vi.unstubAllGlobals();
    stopIceSpeech();
  });
});

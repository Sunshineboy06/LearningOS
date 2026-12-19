import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listVoices, readAloud, setVoiceId, speakWord, stopSpeaking } from './tts';

class TestUtterance {
  voice?: SpeechSynthesisVoice;
  lang?: string;
  rate?: number;
  onend?: () => void;
  onboundary?: (event: { name: string; charIndex: number; charLength: number }) => void;

  constructor(readonly text: string) {}
}

const standard = { name: 'Standard English', voiceURI: 'standard', lang: 'en-US', localService: true };
const natural = { name: 'English Natural', voiceURI: 'natural', lang: 'en-GB', localService: true };
const remote = { name: 'Online English Natural', voiceURI: 'online', lang: 'en-GB', localService: false };
const chinese = { name: 'Microsoft Huihui', voiceURI: 'zh', lang: 'zh-CN', localService: true };

class TestSynthesis extends EventTarget {
  voices: typeof standard[] = [];
  paused = false;
  getVoices = () => this.voices;
  speak = vi.fn<(utterance: TestUtterance) => void>();
  cancel = vi.fn();
  pause = () => { this.paused = true; };
  resume = () => { this.paused = false; };
}

let synth: TestSynthesis;

beforeEach(() => {
  synth = new TestSynthesis();
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', TestUtterance);
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits for voiceschanged and lists natural English voices first', async () => {
  const voices = listVoices();
  synth.voices = [remote, standard, natural, { ...standard, name: '中文 Natural', voiceURI: 'zh', lang: 'zh-CN' }];
  synth.dispatchEvent(new Event('voiceschanged'));
  expect((await voices).map((voice) => voice.id)).toEqual(['natural', 'standard']);
});

it('returns when voice loading times out', async () => {
  vi.useFakeTimers();
  const voices = listVoices();
  await vi.advanceTimersByTimeAsync(1_000);
  await expect(voices).resolves.toEqual([]);
});

it('chooses a natural voice by default and honors a saved English voice', () => {
  synth.voices = [standard, natural];
  speakWord('word');
  expect(synth.speak.mock.calls[0][0].voice).toBe(natural);
  setVoiceId('standard');
  speakWord('another');
  expect(synth.speak.mock.calls[1][0].voice).toBe(standard);
});

it('ignores an online voice both as a saved preference and as a default', () => {
  synth.voices = [remote, standard];
  speakWord('word');
  expect(synth.speak.mock.calls[0][0].voice).toBe(standard);
  setVoiceId(remote.voiceURI);
  readAloud([{ type: 'p', text: 'A sentence to read.' }], 0, {});
  expect(synth.speak.mock.calls[1][0].voice).toBe(standard);
});

it('waits for local voices and never submits text to an implicit or online default', async () => {
  vi.useFakeTimers();
  synth.voices = [remote];
  speakWord('word');
  await vi.advanceTimersByTimeAsync(1_000);
  expect(synth.speak).not.toHaveBeenCalled();

  const onError = vi.fn();
  const blocks = [{ type: 'p' as const, text: 'A sentence to read.' }];
  const controller = readAloud(blocks, 0, { onError });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(synth.speak).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith(expect.stringContaining('本机语音'));
  expect(controller.playing).toBe(false);

  readAloud(blocks, 0, { onError });
  synth.voices = [remote, standard];
  synth.dispatchEvent(new Event('voiceschanged'));
  await vi.advanceTimersByTimeAsync(0);
  expect(synth.speak.mock.calls[0][0].voice).toBe(standard);
});

it('falls back to an installed local voice when no English voice is available', async () => {
  synth.voices = [remote, chinese];
  const voices = await listVoices();
  expect(voices.map((voice) => voice.id)).toEqual(['zh']);

  const onError = vi.fn();
  readAloud([{ type: 'p', text: 'Hello world.' }], 0, { onError });
  expect(onError).not.toHaveBeenCalled();
  expect(synth.speak).toHaveBeenCalledTimes(1);
  const spoken = synth.speak.mock.calls[0][0];
  expect(spoken.voice).toBe(chinese);
  expect(spoken.lang).toBe('en-US');
});

it('splits long blocks, reports block-relative offsets, and advances after resuming', () => {
  synth.voices = [natural];
  const first = `Dr. Lee reads ${'a word '.repeat(13)}here.`;
  const second = `Next she reads ${'another word '.repeat(7)}there.`;
  const text = `  ${first}  ${second}`;
  const onBlock = vi.fn();
  const onWord = vi.fn();
  const onEnd = vi.fn();
  const controller = readAloud([{ type: 'p', text }, { type: 'p', text: 'Another block.' }], 0, { onBlock, onWord, onEnd });
  expect(synth.speak.mock.calls[0][0].text).toBe(first);

  controller.pause();
  expect(controller.playing).toBe(false);
  finishUtterance(0);
  expect(synth.speak).toHaveBeenCalledTimes(1);
  controller.resume();
  const next = synth.speak.mock.calls[1][0];
  expect(next.text).toBe(second);
  next.onboundary?.({ name: 'word', charIndex: 0, charLength: 0 });
  expect(onWord).toHaveBeenCalledWith(0, text.indexOf('Next'), text.indexOf('Next') + 4);
  expect(onBlock.mock.calls).toEqual([[0]]);

  finishUtterance(1);
  expect(onBlock.mock.calls).toEqual([[0], [1]]);
  finishUtterance(2);
  expect(onEnd).toHaveBeenCalledOnce();
  expect(controller.playing).toBe(false);
});

function finishUtterance(index: number): void {
  synth.speak.mock.calls[index][0].onend?.();
}

it('ignores events from narration replaced by a word lookup', () => {
  synth.voices = [natural];
  const onEnd = vi.fn();
  const controller = readAloud([{ type: 'p', text: 'First.' }], 0, { onEnd });
  speakWord('second');
  finishUtterance(0);
  expect(onEnd).not.toHaveBeenCalled();
  expect(controller.playing).toBe(false);
  expect(synth.speak).toHaveBeenCalledTimes(2);
});

it('stopSpeaking cancels the current utterance and ignores stale finish events', () => {
  synth.voices = [natural];
  const onEnd = vi.fn();
  const controller = readAloud([{ type: 'p', text: 'First.' }], 0, { onEnd });
  expect(controller.playing).toBe(true);
  stopSpeaking();
  expect(synth.cancel).toHaveBeenCalled();
  finishUtterance(0);
  expect(onEnd).not.toHaveBeenCalled();
  expect(controller.playing).toBe(false);
});

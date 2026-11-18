import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listVoices, readAloud, setVoiceId, speakWord } from './tts';

class TestUtterance {
  voice?: SpeechSynthesisVoice;
  onend?: () => void;
  onboundary?: (event: { name: string; charIndex: number; charLength: number }) => void;

  constructor(readonly text: string) {}
}

const standard = { name: 'Standard English', voiceURI: 'standard', lang: 'en-US' };
const natural = { name: 'English Natural', voiceURI: 'natural', lang: 'en-GB' };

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
  synth.voices = [standard, natural, { name: '中文 Natural', voiceURI: 'zh', lang: 'zh-CN' }];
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

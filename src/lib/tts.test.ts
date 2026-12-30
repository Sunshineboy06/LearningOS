import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as piper from './piper';
import { clearSpeechCache } from './speech-cache';
import {
  KOKORO_GB_FEMALE_VOICE_ID,
  PIPER_MALE_VOICE_ID,
  playVoicePreview,
  prewarmReadAloud,
  listVoices,
  readAloud,
  setVoiceId,
  speakWord,
  stopSpeaking
} from './tts';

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
  clearSpeechCache();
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

class PreviewAudio {
  static instances: PreviewAudio[] = [];
  pause = vi.fn();
  play = vi.fn(async () => {});
  onended?: () => void;
  onerror?: () => void;
  constructor(readonly src: string) {
    PreviewAudio.instances.push(this);
  }
}

it('plays only local previews, interrupting each previous clip without starting a worker', async () => {
  const worker = vi.fn();
  vi.stubGlobal('Worker', worker);
  vi.stubGlobal('Audio', PreviewAudio);
  PreviewAudio.instances = [];
  const first = playVoicePreview('piper:female');
  const second = playVoicePreview('piper:male');
  const third = playVoicePreview(KOKORO_GB_FEMALE_VOICE_ID);
  const clips = PreviewAudio.instances;
  expect(clips.map(c => c.src)).toEqual(['us-female', 'us-male', 'kokoro-gb-female'].map(
    name => new URL(`tts/previews/${name}.mp3`, document.baseURI).href
  ));
  expect(clips[0].pause).toHaveBeenCalledOnce();
  expect(clips[1].pause).toHaveBeenCalledOnce();
  clips[2].onended?.();
  expect(await Promise.all([first, second, third])).toEqual(['stopped', 'stopped', 'ended']);
  await expect(playVoicePreview('constructor')).resolves.toBe('error');
  expect(clips).toHaveLength(3);
  const failed = playVoicePreview('piper:male');
  clips[3].onerror?.();
  await expect(failed).resolves.toBe('error');
  await Promise.resolve();
  expect(worker).not.toHaveBeenCalled();
});

it('stops previews on stop, word playback or narration', async () => {
  vi.stubGlobal('Audio', PreviewAudio);
  synth.voices = [standard];
  setVoiceId('standard');
  for (const interrupt of [stopSpeaking, () => speakWord('test'),
    () => readAloud([{ type: 'p', text: 'Hello.' }], 0, {})]) {
    const preview = playVoicePreview(KOKORO_GB_FEMALE_VOICE_ID);
    interrupt();
    await expect(preview).resolves.toBe('stopped');
  }
});

it('clears the word cache even when switching back from Joe', async () => {
  vi.stubGlobal('Audio', PreviewAudio);
  vi.stubGlobal('Worker', vi.fn());
  const generate = vi.spyOn(piper, 'synthesizePiper').mockResolvedValue({ wav: new ArrayBuffer(8), duration: 1 });
  try {
    for (const id of ['piper:female', 'piper:female', PIPER_MALE_VOICE_ID, 'piper:female']) {
      setVoiceId(id);
      speakWord('reading');
      await Promise.resolve();
    }
    expect(generate.mock.calls.map(call => call[2])).toEqual(['tts-std-female', 'tts-std-male', 'tts-std-female']);
  } finally {
    stopSpeaking();
    setVoiceId(null);
    generate.mockRestore();
  }
});

class AutoEndAudio {
  onended?: () => void;
  onerror?: () => void;
  pause = vi.fn();
  constructor(readonly src: string) {}
  play = () => {
    queueMicrotask(() => this.onended?.());
    return Promise.resolve();
  };
}

function mockPiperSynthesis() {
  vi.stubGlobal('Audio', AutoEndAudio);
  vi.stubGlobal('Worker', class {});
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  return vi.spyOn(piper, 'synthesizePiper').mockResolvedValue({ wav: new ArrayBuffer(8), duration: 0.1 });
}

it('keeps consecutive short sentences in one Piper chunk for natural prosody', async () => {
  const generate = mockPiperSynthesis();
  const sentences = Array.from({ length: 6 }, (_, i) => `Sentence ${i + 1} has exactly enough words for us.`);
  const text = sentences.join(' ');
  const onEnd = vi.fn();
  try {
    readAloud([{ type: 'p', text }], 0, { onEnd });
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());
    const chunks = generate.mock.calls.map((call) => call[0]);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toBe(sentences.slice(0, 5).join(' '));
    expect(chunks[1]).toBe(sentences[5]);
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('splits an over-long Piper sentence at a clause boundary instead of mid-clause', async () => {
  const generate = mockPiperSynthesis();
  const clauses = Array.from({ length: 6 }, (_, i) => `clause ${i + 1} explains one part of the argument`);
  const text = `The writer ${clauses.join(', ')}, and then closes the paragraph.`;
  const onEnd = vi.fn();
  try {
    readAloud([{ type: 'p', text }], 0, { onEnd });
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());
    const chunks = generate.mock.calls.map((call) => call[0]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 220)).toBe(true);
    expect(chunks[0].endsWith(',')).toBe(true);
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('reuses synthesized audio when revisiting the same paragraph', async () => {
  const generate = mockPiperSynthesis();
  const onEnd = vi.fn();
  try {
    for (let i = 0; i < 2; i += 1) {
      onEnd.mockClear();
      readAloud([{ type: 'p', text: 'A cached paragraph should only be synthesized once.' }], 0, { onEnd });
      await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());
    }
    expect(generate).toHaveBeenCalledTimes(1);
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

class ManualAudio {
  onended?: () => void;
  onerror?: () => void;
  pause = vi.fn();
  constructor(readonly src: string) {}
  play = () => Promise.resolve();
}

it('switching away and back to a paragraph reuses synthesized audio instead of waiting again', async () => {
  vi.stubGlobal('Audio', ManualAudio);
  vi.stubGlobal('Worker', class {});
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  const generate = vi.spyOn(piper, 'synthesizePiper').mockResolvedValue({ wav: new ArrayBuffer(8), duration: 0.1 });
  const blocks = [
    { type: 'p' as const, text: 'First paragraph stays available when switching back.' },
    { type: 'p' as const, text: 'Second paragraph is playing before switching away.' }
  ];
  const started = () => vi.fn();
  try {
    for (const index of [1, 0, 1]) {
      const onStart = started();
      const controller = readAloud(blocks, index, { onStart });
      await vi.waitFor(() => expect(onStart).toHaveBeenCalledOnce());
      controller.stop();
    }
    expect(generate.mock.calls.map((call) => call[0])).toEqual([
      'Second paragraph is playing before switching away.',
      'First paragraph stays available when switching back.'
    ]);
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('shares one synthesis request when playback restarts on the same pending paragraph', async () => {
  vi.stubGlobal('Audio', ManualAudio);
  vi.stubGlobal('Worker', class {});
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  let resolveSynth!: (value: { wav: ArrayBuffer; duration: number }) => void;
  const pending = new Promise<{ wav: ArrayBuffer; duration: number }>((resolve) => {
    resolveSynth = resolve;
  });
  const generate = vi.spyOn(piper, 'synthesizePiper').mockReturnValue(pending);
  const blocks = [{ type: 'p' as const, text: 'Pending paragraph restarted before synthesis finishes.' }];
  const onStart = vi.fn();
  try {
    const first = readAloud(blocks, 0, {});
    await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce());
    first.stop();
    const second = readAloud(blocks, 0, { onStart });
    expect(generate).toHaveBeenCalledOnce();
    resolveSynth({ wav: new ArrayBuffer(8), duration: 0.1 });
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledOnce());
    expect(generate).toHaveBeenCalledOnce();
    second.stop();
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('buffers opening chunks before playback starts so short headings do not cause a stall', async () => {
  const generate = mockPiperSynthesis();
  const onStart = vi.fn();
  try {
    readAloud(
      [
        { type: 'p', text: 'Short heading.' },
        { type: 'p', text: 'A longer paragraph that follows the heading.' }
      ],
      0,
      { onStart }
    );
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledOnce());
    expect(generate.mock.calls.map((call) => call[0])).toEqual([
      'Short heading.',
      'A longer paragraph that follows the heading.'
    ]);
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('normalizes typography before Piper synthesis without changing the displayed text', async () => {
  const generate = mockPiperSynthesis();
  const text = 'It’s a clear — and simple — idea…';
  const onEnd = vi.fn();
  try {
    readAloud([{ type: 'p', text }], 0, { onEnd });
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());
    expect(generate.mock.calls[0][0]).toBe("It's a clear, and simple, idea...");
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('reads only the English part of mixed Chinese-English material on the English voice', async () => {
  const generate = mockPiperSynthesis();
  const onEnd = vi.fn();
  try {
    readAloud([
      { type: 'p', text: '模块一：开场与亮立场（3 句 · ~30s）' },
      { type: 'p', text: '问好 + 抛题 Good morning/afternoon, everyone.' },
      { type: 'p', text: 'User: tool → expert → pro' }
    ], 0, { onEnd });
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());
    expect(generate.mock.calls.map((call) => call[0])).toEqual([
      'Good morning, afternoon, everyone.',
      'User: tool, expert, pro'
    ]);
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('falls back to the system voice for material with no speakable English', async () => {
  setVoiceId('piper:female');
  synth.voices = [chinese];
  const generate = vi.spyOn(piper, 'synthesizePiper');
  try {
    readAloud([{ type: 'p', text: '纯中文文章的第一段。' }], 0, {});
    await vi.waitFor(() => expect(synth.speak).toHaveBeenCalledOnce());
    expect(generate).not.toHaveBeenCalled();
    expect(synth.speak.mock.calls[0][0].text).toBe('纯中文文章的第一段。');
  } finally {
    stopSpeaking();
    generate.mockRestore();
    setVoiceId(null);
  }
});

it('starts playback once the opening chunk is long enough instead of waiting for four chunks', async () => {
  vi.stubGlobal('Audio', ManualAudio);
  vi.stubGlobal('Worker', class {});
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  const resolvers: Array<(value: { wav: ArrayBuffer; duration: number }) => void> = [];
  const generate = vi.spyOn(piper, 'synthesizePiper').mockImplementation(
    () => new Promise((resolve) => { resolvers.push(resolve); })
  );
  const onStart = vi.fn();
  const blocks = [1, 2, 3, 4].map((n) => ({ type: 'p' as const, text: `Paragraph ${n} is long enough to fill a few seconds.` }));
  try {
    const controller = readAloud(blocks, 0, { onStart });
    await vi.waitFor(() => expect(resolvers.length).toBeGreaterThanOrEqual(3));
    expect(onStart).not.toHaveBeenCalled();
    resolvers[0]({ wav: new ArrayBuffer(8), duration: 6 });
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledOnce());
    controller.stop();
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('still buffers the next chunk when the opening chunk is short', async () => {
  vi.stubGlobal('Audio', ManualAudio);
  vi.stubGlobal('Worker', class {});
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:test';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  const resolvers: Array<(value: { wav: ArrayBuffer; duration: number }) => void> = [];
  const generate = vi.spyOn(piper, 'synthesizePiper').mockImplementation(
    () => new Promise((resolve) => { resolvers.push(resolve); })
  );
  const onStart = vi.fn();
  const blocks = [1, 2, 3].map((n) => ({ type: 'p' as const, text: `Short heading paragraph ${n} still fills a second.` }));
  try {
    const controller = readAloud(blocks, 0, { onStart });
    await vi.waitFor(() => expect(resolvers.length).toBeGreaterThanOrEqual(3));
    resolvers[0]({ wav: new ArrayBuffer(8), duration: 1 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(onStart).not.toHaveBeenCalled();
    resolvers[1]({ wav: new ArrayBuffer(8), duration: 4 });
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledOnce());
    controller.stop();
  } finally {
    stopSpeaking();
    generate.mockRestore();
  }
});

it('prewarms only the selected Piper voice on the listening workbench', () => {
  vi.stubGlobal('Worker', class {});
  vi.stubGlobal('Audio', class {});
  const prewarm = vi.spyOn(piper, 'prewarmPiper').mockImplementation(() => {});
  try {
    setVoiceId('piper:female');
    prewarmReadAloud();
    expect(prewarm).toHaveBeenCalledWith('tts-std-female');

    prewarm.mockClear();
    setVoiceId(KOKORO_GB_FEMALE_VOICE_ID);
    prewarmReadAloud();
    expect(prewarm).not.toHaveBeenCalled();
  } finally {
    prewarm.mockRestore();
    setVoiceId(null);
  }
});

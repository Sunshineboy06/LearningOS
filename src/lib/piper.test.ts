import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { piperUsable, prewarmPiper, resetPiper, synthesizePiper } from './piper';

let mode: 'ok' | 'missing' = 'ok';

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  messages: Array<Record<string, unknown>> = [];

  constructor(readonly url: string) {
    FakeWorker.instances.push(this);
  }

  postMessage(message: Record<string, unknown>) {
    this.messages.push(message);
    if (message.type === 'prewarm') {
      queueMicrotask(() => {
        this.onmessage?.({
          data: mode === 'ok'
            ? { type: 'prewarmed', ok: true, voice: message.voice }
            : { type: 'prewarmed', ok: false, error: '内置语音文件 en_US-ljspeech-medium.onnx 不可用' }
        } as MessageEvent);
      });
    }
    if (message.type === 'synthesize') {
      const id = message.id;
      queueMicrotask(() => {
        if (mode === 'ok') {
          this.onmessage?.({
            data: { type: 'result', id, wav: new ArrayBuffer(16), duration: 0.5, voice: message.voice }
          } as MessageEvent);
        } else {
          this.onmessage?.({
            data: { type: 'error', id, error: '英语语音包未安装或文件不完整' }
          } as MessageEvent);
        }
      });
    }
  }

  terminate() {
    this.terminated = true;
  }
}

beforeEach(() => {
  mode = 'ok';
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker);
  vi.stubGlobal('Audio', class {});
  resetPiper();
});

afterEach(() => {
  resetPiper();
  vi.unstubAllGlobals();
});

describe('piper runtime state', () => {
  it('keeps the session usable after a failed prewarm and recovers after a voice pack install', async () => {
    mode = 'missing';
    prewarmPiper('tts-std-female');
    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1));
    await vi.waitFor(() => expect(FakeWorker.instances[0].terminated).toBe(true));
    expect(piperUsable()).toBe(true);
    await expect(synthesizePiper('hello', 1, 'tts-std-female')).rejects.toThrow();

    // Installing the pack calls resetPiper(); the next synthesis must work without a reload.
    mode = 'ok';
    resetPiper();
    prewarmPiper('tts-std-female');
    await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(2));
    const audio = await synthesizePiper('hello', 1, 'tts-std-female');
    expect(audio.wav.byteLength).toBe(16);
    expect(audio.duration).toBe(0.5);
    expect(FakeWorker.instances[1].terminated).toBe(false);
  });

  it('keeps only the active voice engine by terminating the old worker on a voice switch', async () => {
    await synthesizePiper('hello', 1, 'tts-std-female');
    expect(FakeWorker.instances).toHaveLength(1);
    await synthesizePiper('hello', 1, 'tts-std-male');
    expect(FakeWorker.instances).toHaveLength(2);
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(FakeWorker.instances[1].messages.at(-1)).toMatchObject({ type: 'synthesize', voice: 'tts-std-male' });
    await synthesizePiper('hello', 1, 'tts-std-gb-female');
    expect(FakeWorker.instances[1].terminated).toBe(true);
    expect(FakeWorker.instances[2].messages.at(-1)).toMatchObject({ voice: 'tts-std-gb-female' });
  });

  it.each(['tts-std-female', 'tts-std-gb-female'] as const)('releases %s after 45 idle seconds', async (voice) => {
    vi.useFakeTimers();
    try {
      await synthesizePiper('hello', 1, voice);
      expect(FakeWorker.instances).toHaveLength(1);
      expect(FakeWorker.instances[0].terminated).toBe(false);
      await vi.advanceTimersByTimeAsync(44_999);
      expect(FakeWorker.instances[0].terminated).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(FakeWorker.instances[0].terminated).toBe(true);
      await synthesizePiper('hello', 1, voice);
      expect(FakeWorker.instances).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

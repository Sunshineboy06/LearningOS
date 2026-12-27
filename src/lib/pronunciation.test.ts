import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as pron from './pronunciation';
import { mapPronunciationResult } from './pronunciation/result';

const state = vi.hoisted(() => ({ installed: true, service: false }));

vi.mock('./local/packs', () => ({
  list: async () => [{
    pack: 'pronunciation-en',
    state: state.installed ? 'installed' : 'not-installed',
    modelId: 'learningos-release/pronunciation-en-v1',
    sizeBytes: 76337535,
    ...(state.installed ? { installedAt: 1, installedBytes: 76337535 } : {})
  }],
  cacheName: (pack: string) => `lo-model-${pack}-test`,
  service: () => state.service
}));
vi.mock('./desktop-env', () => ({ desktopServiceOrigin: () => 'http://127.0.0.1:5181' }));
vi.mock('./storage/api', () => ({ token: () => (state.service ? 'test-token' : undefined) }));

interface FakeWorkerInstance {
  url: URL;
  options?: unknown;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  posted: { data: any; transfer?: Transferable[] }[];
  terminated: number;
  postMessage(data: any, transfer?: Transferable[]): void;
  terminate(): void;
}

let workers: FakeWorkerInstance[] = [];
let responder: ((worker: FakeWorkerInstance, data: any) => void) | undefined;

class FakeWorker implements FakeWorkerInstance {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  posted: { data: any; transfer?: Transferable[] }[] = [];
  terminated = 0;
  constructor(public url: URL, public options?: WorkerOptions) {
    workers.push(this);
  }
  postMessage(data: any, transfer?: Transferable[]) {
    this.posted.push({ data, transfer });
    responder?.(this, data);
  }
  terminate() {
    this.terminated++;
  }
}

function makeBlob(size = 100): Blob {
  return new Blob([new Uint8Array(size)], { type: 'audio/wav' });
}

function stubDecode(
  frames = 16000,
  fill = 0.1,
  channels?: Float32Array[],
  options: { fail?: boolean; duration?: number } = {}
) {
  const planes = channels ?? [new Float32Array(frames).fill(fill)];
  class FakeOfflineAudioContext {
    constructor(public numberOfChannels: number, public length: number, public sampleRate: number) {}
    async decodeAudioData() {
      if (options.fail) throw new Error('decode failed');
      return {
        numberOfChannels: planes.length,
        length: planes[0].length,
        sampleRate: 16000,
        duration: options.duration ?? planes[0].length / 16000,
        getChannelData: (index: number) => planes[index]
      };
    }
  }
  vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext);
}

beforeEach(() => {
  pron.releasePronunciation();
  workers = [];
  responder = undefined;
  state.installed = true;
  state.service = false;
  vi.stubGlobal('Worker', FakeWorker);
  stubDecode();
});

afterEach(() => {
  pron.releasePronunciation();
  vi.unstubAllGlobals();
});

describe('pronunciation scoring core', () => {
  it('decodes mono 16 kHz audio and rejects empty, short, long, silent or broken recordings', async () => {
    stubDecode(4000, 0.1, [new Float32Array(4000).fill(0.2), new Float32Array(4000).fill(0.4)]);
    const mono = await pron.decodePronunciationAudio(makeBlob());
    expect(mono).toHaveLength(4000);
    expect(mono[0]).toBeCloseTo(0.3);
    expect(mono[3999]).toBeCloseTo(0.3);

    await expect(pron.decodePronunciationAudio(new Blob([]))).rejects.toThrow('没有录到声音');

    stubDecode(1600, 0.1);
    await expect(pron.decodePronunciationAudio(makeBlob())).rejects.toThrow('录音太短');

    stubDecode(121 * 16000, 0.1);
    await expect(pron.decodePronunciationAudio(makeBlob())).rejects.toThrow('单次评测音频过长，请分段录制');

    stubDecode(16000, 0);
    await expect(pron.decodePronunciationAudio(makeBlob())).rejects.toThrow('没有录到清晰的声音');

    stubDecode(16000, 0.1, undefined, { fail: true });
    await expect(pron.decodePronunciationAudio(makeBlob())).rejects.toThrow('无法解码录音');
  });

  it('requires the installed pack, non-empty text and non-empty audio before creating a worker', async () => {
    state.installed = false;
    await expect(pron.scorePronunciation(makeBlob(), 'Hello')).rejects.toThrow(
      '请先在 设置 › AI 与模型 › 本地功能包 安装英语发音评分包'
    );
    expect(workers).toHaveLength(0);

    state.installed = true;
    await expect(pron.scorePronunciation(makeBlob(), '   ')).rejects.toThrow('请输入要评测的英文文本');
    await expect(pron.scorePronunciation(new Blob([]), 'Hello')).rejects.toThrow('没有录到声音');
    expect(workers).toHaveLength(0);
  });

  it('scores in a dedicated worker and forwards decoding, loading and scoring progress', async () => {
    const progress: string[] = [];
    responder = (worker, data) => {
      worker.onmessage?.({
        data: { id: data.id, progress: { stage: 'loading', loadedBytes: 10, totalBytes: 100, file: 'x' } }
      } as MessageEvent);
      worker.onmessage?.({ data: { id: data.id, progress: { stage: 'scoring' } } } as MessageEvent);
      worker.onmessage?.({
        data: {
          id: data.id,
          result: {
            prob: 0.9,
            completeness: 1,
            strictness: 0.5,
            scores: { accuracy: 0.8, total: 0.85 },
            warnings: ['warn'],
            words: [{ text: 'Hi', prob: 0.9, phones: [] }]
          }
        }
      } as MessageEvent);
    };
    const result = await pron.scorePronunciation(makeBlob(), '  Hi  ', {
      onProgress: (item) => progress.push(item.stage)
    });
    expect(result).toMatchObject({
      prob: 0.9,
      completeness: 1,
      strictness: 0.5,
      durationSec: 1,
      warnings: ['warn']
    });
    expect(result.scores).toEqual({ accuracy: 0.8, total: 0.85 });
    expect(progress).toEqual(['decoding', 'loading', 'scoring']);
    expect(workers).toHaveLength(1);
    expect(workers[0].url.pathname).toMatch(/pronunciation\.worker\.ts$/);
    expect(workers[0].options).toEqual({ type: 'module' });
    expect(workers[0].posted).toHaveLength(1);
    expect(workers[0].posted[0].data.text).toBe('Hi');
    expect(workers[0].posted[0].data.storage).toEqual({ cache: 'lo-model-pronunciation-en-test' });
    expect(workers[0].posted[0].transfer).toHaveLength(1);
    expect(workers[0].posted[0].data.samples).toBeInstanceOf(Float32Array);
    expect(workers[0].posted[0].data.samples.length).toBe(16000);
  });

  it('queues concurrent requests in one worker and passes desktop service storage', async () => {
    state.service = true;
    const wake: { text: string; run: () => void }[] = [];
    responder = (worker, data) => {
      wake.push({
        text: data.text,
        run: () => worker.onmessage?.({
          data: { id: data.id, result: { prob: data.text === 'one' ? 0.1 : 0.2, warnings: [], words: [] } }
        } as MessageEvent)
      });
    };
    const first = pron.scorePronunciation(makeBlob(), 'one');
    const second = pron.scorePronunciation(makeBlob(), 'two');
    await vi.waitFor(() => expect(workers[0]?.posted.length).toBe(1));
    expect(workers).toHaveLength(1);
    expect(workers[0].posted[0].data.storage).toEqual({
      origin: 'http://127.0.0.1:5181',
      token: 'test-token'
    });
    expect(wake).toHaveLength(1);
    wake.shift()!.run();
    await vi.waitFor(() => expect(workers[0].posted.length).toBe(2));
    expect(workers[0].posted[1].data.text).toBe('two');
    wake.shift()!.run();
    await expect(first).resolves.toMatchObject({ prob: 0.1 });
    await expect(second).resolves.toMatchObject({ prob: 0.2 });
    expect(workers).toHaveLength(1);
  });

  it('terminates the worker on abort, cancels queued requests and releases memory', async () => {
    responder = () => {};
    const controller = new AbortController();
    const aborted = pron.scorePronunciation(makeBlob(), 'pending', { signal: controller.signal });
    await vi.waitFor(() => expect(workers[0]?.posted.length).toBe(1));
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0].terminated).toBe(1);

    const active = pron.scorePronunciation(makeBlob(), 'active');
    await vi.waitFor(() => expect(workers[1]?.posted.length).toBe(1));
    const queuedController = new AbortController();
    const queued = pron.scorePronunciation(makeBlob(), 'queued', { signal: queuedController.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    queuedController.abort();
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[1].terminated).toBe(0);

    pron.releasePronunciation();
    await expect(active).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[1].terminated).toBe(1);

    responder = (worker, data) => {
      worker.onmessage?.({
        data: { id: data.id, result: { prob: 0.5, warnings: [], words: [] } }
      } as MessageEvent);
    };
    const again = await pron.scorePronunciation(makeBlob(), 'again');
    expect(again).toMatchObject({ prob: 0.5, durationSec: 1 });
    expect(workers).toHaveLength(3);
  });

  it('filters Pronunciada per-frame feature blobs when mapping the result', () => {
    const mapped = mapPronunciationResult({
      prob: 1.2,
      completeness: 0.8,
      strictness: 0.5,
      scores: { accuracy: 0.7, extra: 9, total: 0.75 },
      warnings: ['w', 3],
      words: [{
        text: 'Hi',
        prob: 0.9,
        start: 0.1,
        end: 0.2,
        omitted: true,
        features: { big: 'x' },
        phones: [
          { ipa: 'h', prob: 0.8, start: 0.1, end: 0.15, heard: null, features: { x: 1 } },
          { ipa: '', prob: 0.1 }
        ]
      }]
    });
    expect(mapped).toEqual({
      prob: 1.2,
      completeness: 0.8,
      strictness: 0.5,
      scores: { accuracy: 0.7, total: 0.75 },
      warnings: ['w'],
      words: [{
        text: 'Hi',
        prob: 0.9,
        start: 0.1,
        end: 0.2,
        omitted: true,
        phones: [{ ipa: 'h', prob: 0.8, start: 0.1, end: 0.15 }]
      }]
    });
  });
});

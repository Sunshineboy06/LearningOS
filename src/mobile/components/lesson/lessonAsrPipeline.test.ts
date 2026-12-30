import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LessonAsrPipeline,
  parseLessonOverviewResponse,
  renderLessonOverviewMarkdown,
  type AiPromptMessage,
  type LessonAsrChunk,
  type LessonCompanionConfig,
  type LessonOverviewInput,
  type LessonOverviewSavePayload,
  type PendingLessonRecording
} from './lessonAsrPipeline';
import type { LessonOverview } from './MobileClassOverviewCard.svelte';

const COMPANION_CONFIG: LessonCompanionConfig = {
  baseUrl: 'http://192.168.1.8:5202',
  deviceToken: 'lo_dev_test_token',
  deviceId: 'android-dev-1'
};

const NOW = 1_760_000_000_000;

const OVERVIEW_INPUT: LessonOverviewInput = {
  title: '高等数学 · 第 12 讲',
  spaceId: 'sp-1',
  lessonId: 'lesson-12',
  sessionId: 'lesson-sp-1-lesson-12',
  durationMs: 130000,
  segments: [
    { id: 'seg-1', timeMs: 5000, text: '今天我们讲极限的定义与 ε-δ 语言。' },
    { id: 'seg-2', timeMs: 42000, text: '注意这个定理的适用条件，考试常考。' },
    { id: 'seg-3', timeMs: 125000, text: '作业是第三章习题 1 到 5 题。' }
  ],
  photos: [{ id: 'board-1', timeMs: 60000, src: 'file://board.jpg', caption: '极限定义板书' }],
  anchors: [
    {
      id: 'a1',
      timeMs: 42000,
      tag: 'confused',
      text: '注意这个定理的适用条件，考试常考。',
      segmentId: 'seg-2'
    },
    {
      id: 'a2',
      timeMs: 5000,
      tag: 'important',
      text: '极限的定义与 ε-δ 语言',
      segmentId: 'seg-1'
    },
    {
      id: 'a3',
      timeMs: 125000,
      tag: 'revisit',
      text: '作业是第三章习题 1 到 5 题。',
      segmentId: 'seg-3'
    }
  ]
};

function audioChunk(overrides: Partial<LessonAsrChunk> = {}): LessonAsrChunk {
  return {
    id: 'chunk-1',
    timeMs: 5000,
    durationMs: 8000,
    mime: 'audio/ogg; codecs=opus',
    blob: new Blob(['audio-bytes'], { type: 'audio/ogg' }),
    ...overrides
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function createPendingStore() {
  const records = new Map<string, PendingLessonRecording>();
  return {
    records,
    save: vi.fn(async (record: PendingLessonRecording) => {
      records.set(record.id, record);
    }),
    list: vi.fn(async () => [...records.values()]),
    remove: vi.fn(async (id: string) => {
      records.delete(id);
    })
  };
}

function localFallbackOverview(input: LessonOverviewInput): LessonOverview {
  return {
    title: input.title,
    durationMs: input.durationMs,
    pendingSync: true,
    topics: input.segments.map((segment) => ({
      id: `local-${segment.id}`,
      timeMs: segment.timeMs,
      title: segment.text,
      segmentId: segment.id
    })),
    confusions: [],
    examPoints: [],
    homework: [],
    boardGallery: input.photos.map((photo) => ({ ...photo }))
  };
}

function createAbortableFetchResponse(text: string) {
  let notifyStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    notifyStarted = resolve;
  });
  const fetchMock = vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        notifyStarted();
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true }
        );
        setTimeout(() => {
          if (!signal?.aborted) resolve(jsonResponse({ text }));
        }, 0);
      })
  );
  return { fetchMock, started };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('LessonAsrPipeline 两级转写调度', () => {
  it('电脑伴侣在线时通过 companion ASR 代转并带上设备凭据', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ text: '今天讲极限的定义。' })
    );
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({ ok: true, asr: true, aiChat: false })
    });

    const result = await pipeline.transcribeChunk(audioChunk());

    expect(result.tier).toBe('companion');
    expect(result.segment?.text).toBe('今天讲极限的定义。');
    expect(result.segment?.timeMs).toBe(5000);
    expect(result.segment?.tier).toBe('companion');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('http://192.168.1.8:5202/api/v1/companion/asr/transcribe');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer lo_dev_test_token');
    expect(headers['X-LO-Device-Id']).toBe('android-dev-1');
    const form = init?.body as FormData;
    expect(form.get('timeMs')).toBe('5000');
    expect(form.get('file')).toBeTruthy();
  });

  it('电脑伴侣离线时切纯录音 16kHz Opus 落盘，绝不偷跑重模型', async () => {
    const store = createPendingStore();
    const fetchMock = vi.fn(async () => {
      throw new Error('离线时不应发起任何网络请求');
    });
    const onStateChange = vi.fn();
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      isOnline: () => true,
      getCompanionConfig: () => null,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove,
      onStateChange
    });

    const result = await pipeline.transcribeChunk(
      audioChunk({ id: 'offline-1', timeMs: 12000, durationMs: 10000 })
    );

    expect(result.tier).toBe('recorder-only');
    expect(result.degraded).toBe(true);
    expect(result.segment).toBeNull();
    expect(result.queued).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.records.size).toBe(1);
    const queued = store.records.get('offline-1')!;
    expect(queued).toMatchObject({
      id: 'offline-1',
      timeMs: 12000,
      durationMs: 10000,
      sampleRate: 16000,
      channels: 1,
      codec: 'opus',
      status: 'pending'
    });
    expect(queued.mime).toContain('opus');
    expect(pipeline.getState()).toMatchObject({
      tier: 'recorder-only',
      pendingCount: 1
    });
    expect(onStateChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ tier: 'recorder-only', pendingCount: 1 })
    );
  });

  it('电脑伴侣代算失败时自动降级纯录音并保留失败原因', async () => {
    const store = createPendingStore();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse({ error: '伴侣未安装 SenseVoiceSmall' }, 503)
    );
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });

    const result = await pipeline.transcribeChunk(audioChunk());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.tier).toBe('recorder-only');
    expect(result.degraded).toBe(true);
    expect(result.reason).toContain('电脑伴侣代算失败');
    expect(store.records.size).toBe(1);
    expect(store.records.get('chunk-1')?.lastError).toContain('电脑伴侣代算失败');
  });

  it('手动选择超省电纯录音时直接落盘，不发起任何远程请求', async () => {
    const store = createPendingStore();
    const fetchMock = vi.fn(async () => jsonResponse({ text: '不应被调用' }));
    const pipeline = new LessonAsrPipeline({
      preferredChannel: 'recorder-only',
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });

    const result = await pipeline.transcribeChunk(audioChunk());

    expect(result.tier).toBe('recorder-only');
    expect(result.degraded).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.records.size).toBe(1);
  });

  it('断网时跳过远程接口，联网连回电脑后可一键补转离线队列', async () => {
    let online = false;
    const store = createPendingStore();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/v1/companion/asr/transcribe')) {
        return jsonResponse({ text: '联网后补转成功的课堂内容' });
      }
      return jsonResponse({ error: 'unexpected endpoint' }, 500);
    });
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      isOnline: () => online,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => online,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });

    const offlineResult = await pipeline.transcribeChunk(
      audioChunk({ id: 'offline-chunk', timeMs: 30000, durationMs: 9000 })
    );
    expect(offlineResult.tier).toBe('recorder-only');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.records.size).toBe(1);

    const stillOfflineFlush = await pipeline.flushPendingRecordings();
    expect(stillOfflineFlush.tier).toBe('recorder-only');
    expect(stillOfflineFlush.remaining).toBe(1);
    expect(stillOfflineFlush.transcribed).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();

    online = true;
    const state = await pipeline.refreshState();
    expect(state).toMatchObject({ tier: 'companion', online: true, pendingCount: 1 });

    const flushed = await pipeline.flushPendingRecordings();
    expect(flushed.tier).toBe('companion');
    expect(flushed.transcribed).toHaveLength(1);
    expect(flushed.transcribed[0]).toMatchObject({
      timeMs: 30000,
      durationMs: 9000,
      text: '联网后补转成功的课堂内容',
      tier: 'companion'
    });
    expect(flushed.remaining).toBe(0);
    expect(flushed.failed).toBe(0);
    expect(store.records.size).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://192.168.1.8:5202/api/v1/companion/asr/transcribe'
    );
    expect(pipeline.getState()).toMatchObject({ tier: 'companion', pendingCount: 0 });

    const next = await pipeline.transcribeChunk(audioChunk({ id: 'live-2', timeMs: 52000 }));
    expect(next.tier).toBe('companion');
    expect(next.segment?.text).toBe('联网后补转成功的课堂内容');
  });
});

describe('LessonAsrPipeline 本地引擎与默认通道自动检测', () => {
  it('电脑远端与本地引擎都在时默认走电脑远端', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ text: '电脑远端优先结果' }));
    const transcribeLocal = vi.fn(async () => '不应走本地引擎');
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({ ok: true, asr: true, aiChat: false }),
      localAsrAvailable: () => true,
      transcribeLocal
    });

    const state = await pipeline.refreshState();
    expect(state).toMatchObject({
      preferredChannel: 'companion',
      tier: 'companion',
      localEngineAvailable: true
    });

    const result = await pipeline.transcribeChunk(audioChunk());
    expect(result.tier).toBe('companion');
    expect(result.segment?.text).toBe('电脑远端优先结果');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(transcribeLocal).not.toHaveBeenCalled();
  });

  it('没有电脑远端时自动切本地引擎，离线也能出字', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('本地引擎模式不应请求网络');
    });
    const transcribeLocal = vi.fn(async () => '本地引擎实时转写');
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      isOnline: () => false,
      getCompanionConfig: () => null,
      localAsrAvailable: () => true,
      transcribeLocal
    });

    const state = await pipeline.refreshState();
    expect(state).toMatchObject({
      preferredChannel: 'local',
      tier: 'local',
      localEngineAvailable: true
    });

    const result = await pipeline.transcribeChunk(
      audioChunk({ id: 'local-1', timeMs: 4000, fileName: '0001.ogg' })
    );
    expect(result.tier).toBe('local');
    expect(result.degraded).toBeUndefined();
    expect(result.segment).toMatchObject({ text: '本地引擎实时转写', tier: 'local' });
    expect(transcribeLocal).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('电脑远端和本地引擎都没有时默认仅存录音并标记降级', async () => {
    const store = createPendingStore();
    const pipeline = new LessonAsrPipeline({
      fetch: vi.fn() as unknown as typeof fetch,
      now: () => NOW,
      isOnline: () => true,
      getCompanionConfig: () => null,
      localAsrAvailable: () => false,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });

    const state = await pipeline.refreshState();
    expect(state).toMatchObject({
      preferredChannel: 'recorder-only',
      tier: 'recorder-only',
      localEngineAvailable: false
    });

    const result = await pipeline.transcribeChunk(audioChunk({ id: 'none-1' }));
    expect(result.tier).toBe('recorder-only');
    expect(result.degraded).toBe(true);
    expect(result.reason).toContain('本地引擎');
    expect(store.records.size).toBe(1);
  });

  it('手动选本地引擎时优先本地，本地失败可回退电脑远端', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ text: '回退电脑远端成功' }));
    const transcribeLocal = vi
      .fn()
      .mockRejectedValueOnce(new Error('模型文件损坏'))
      .mockResolvedValueOnce('本地引擎优先成功');
    const pipeline = new LessonAsrPipeline({
      preferredChannel: 'local',
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      localAsrAvailable: () => true,
      transcribeLocal
    });

    const first = await pipeline.transcribeChunk(audioChunk({ id: 'manual-local-1' }));
    expect(first.tier).toBe('companion');
    expect(first.segment?.text).toBe('回退电脑远端成功');

    const second = await pipeline.transcribeChunk(audioChunk({ id: 'manual-local-2' }));
    expect(second.tier).toBe('local');
    expect(second.segment?.text).toBe('本地引擎优先成功');
    expect(transcribeLocal).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('离线排队的录音在本地引擎可用时可以直接补转', async () => {
    const store = createPendingStore();
    const fetchMock = vi.fn(async () => jsonResponse({ text: '不应联网' }));
    const transcribeLocal = vi.fn(async () => '离线补转成功的文字');
    const pipeline = new LessonAsrPipeline({
      preferredChannel: 'recorder-only',
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      isOnline: () => false,
      getCompanionConfig: () => null,
      localAsrAvailable: () => true,
      transcribeLocal,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });

    const queued = await pipeline.transcribeChunk(
      audioChunk({ id: 'pending-local', timeMs: 1000, durationMs: 7000, fileName: '0001.ogg' })
    );
    expect(queued.tier).toBe('recorder-only');
    expect(store.records.size).toBe(1);
    expect(transcribeLocal).not.toHaveBeenCalled();

    const flushed = await pipeline.flushPendingRecordings();
    expect(flushed.tier).toBe('local');
    expect(flushed.transcribed).toHaveLength(1);
    expect(flushed.transcribed[0]).toMatchObject({
      text: '离线补转成功的文字',
      tier: 'local'
    });
    expect(flushed.remaining).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('LessonAsrPipeline 取消中止', () => {
  it('已中止的信号直接抛出 AbortError，不请求也不入队', async () => {
    const store = createPendingStore();
    const fetchMock = vi.fn(async () => jsonResponse({ text: '不应调用' }));
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });
    const controller = new AbortController();
    controller.abort();

    await expect(
      pipeline.transcribeChunk(audioChunk(), { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.records.size).toBe(0);
  });

  it('请求中取消会抛出 AbortError 且不降级伴侣也不偷偷切纯录音', async () => {
    const store = createPendingStore();
    const { fetchMock, started } = createAbortableFetchResponse('迟到的结果');
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });
    const controller = new AbortController();

    const pending = pipeline.transcribeChunk(audioChunk(), { signal: controller.signal });
    await started;
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(store.records.size).toBe(0);
  });

  it('pipeline.cancel() 可中止进行中的伴侣请求，不把切片误存为离线录音', async () => {
    const store = createPendingStore();
    const { fetchMock, started } = createAbortableFetchResponse('迟到的伴侣结果');
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });

    const pending = pipeline.transcribeChunk(audioChunk());
    await started;
    pipeline.cancel();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(store.records.size).toBe(0);
  });

  it('补转过程中取消会保留离线队列原样', async () => {
    const store = createPendingStore();
    const queued: PendingLessonRecording = {
      id: 'pending-abort',
      timeMs: 8000,
      durationMs: 6000,
      mime: 'audio/ogg; codecs=opus',
      fileName: 'lesson-8000.ogg',
      sampleRate: 16000,
      channels: 1,
      codec: 'opus',
      blob: new Blob(['audio'], { type: 'audio/ogg' }),
      createdAt: NOW,
      status: 'pending'
    };
    store.records.set(queued.id, queued);
    const { fetchMock, started } = createAbortableFetchResponse('迟到的补转结果');
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });
    const controller = new AbortController();

    const flushing = pipeline.flushPendingRecordings({ signal: controller.signal });
    await started;
    controller.abort();

    await expect(flushing).rejects.toMatchObject({ name: 'AbortError' });
    expect(store.records.has('pending-abort')).toBe(true);
    expect(store.records.get('pending-abort')?.status).toBe('pending');
    expect(store.save).not.toHaveBeenCalled();
  });
});

describe('LessonAsrPipeline 电脑伴侣能力握手与 SenseVoice 自动代转', () => {
  it('伴侣在线且 capabilities.asr=true 时自动启用电脑端代转', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/v1/companion/capabilities')) {
        return jsonResponse({ ok: true, asr: true, aiChat: true, gatewayOnline: true });
      }
      return jsonResponse({ text: '电脑伴侣自动代转结果' });
    });
    const getCompanionCapabilities = vi.fn(async () => ({
      ok: true,
      asr: true,
      aiChat: true,
      gatewayOnline: true,
      pronunciation: true,
      otaBundle: true
    }));
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities
    });

    const state = await pipeline.refreshState();
    expect(state).toMatchObject({
      tier: 'companion',
      companionAsr: true,
      companionAiChat: true
    });

    const result = await pipeline.transcribeChunk(audioChunk());

    expect(result.tier).toBe('companion');
    expect(result.segment?.text).toBe('电脑伴侣自动代转结果');
    expect(result.segment?.tier).toBe('companion');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://192.168.1.8:5202/api/v1/companion/asr/transcribe'
    );
    expect(getCompanionCapabilities).toHaveBeenCalledTimes(1);
    expect(pipeline.getState()).toMatchObject({ tier: 'companion', companionAsr: true });
  });

  it('伴侣 capabilities.asr=false 时不调用伴侣转写，直接纯录音排队', async () => {
    const store = createPendingStore();
    const fetchMock = vi.fn(async () => jsonResponse({ text: '不应调用' }));
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({
        ok: true,
        asr: false,
        aiChat: false,
        gatewayOnline: false
      }),
      savePendingRecording: store.save,
      listPendingRecordings: store.list,
      removePendingRecording: store.remove
    });

    const result = await pipeline.transcribeChunk(audioChunk({ id: 'no-asr' }));

    expect(result.tier).toBe('recorder-only');
    expect(result.degraded).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.records.size).toBe(1);
    expect(pipeline.getState()).toMatchObject({
      tier: 'recorder-only',
      companionAsr: false,
      companionAiChat: false
    });
  });

  it('能力握手带 15s 内存缓存，可强制刷新重新查询伴侣', async () => {
    let now = NOW;
    const getCompanionCapabilities = vi.fn(async () => ({ ok: true, asr: true, aiChat: false }));
    const pipeline = new LessonAsrPipeline({
      fetch: vi.fn() as unknown as typeof fetch,
      now: () => now,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities
    });

    await pipeline.refreshState();
    await pipeline.refreshState();
    expect(getCompanionCapabilities).toHaveBeenCalledTimes(1);

    now += 15_001;
    await pipeline.refreshState();
    expect(getCompanionCapabilities).toHaveBeenCalledTimes(2);

    now += 1;
    await pipeline.refreshCompanionCapabilities();
    expect(getCompanionCapabilities).toHaveBeenCalledTimes(3);
  });

  it('默认握手路径复用 companionCapabilities.fetchCompanionCapabilities 直连电脑伴侣', async () => {
    const endpoint = { url: 'http://192.168.6.20:5202', kind: 'lan' };
    localStorage.setItem(
      'lo.companion.v1',
      JSON.stringify({
        serverId: 'srv-1',
        serverName: 'PC',
        deviceId: 'android-dev-default',
        deviceName: 'Android 手机',
        platform: 'android-phone',
        deviceToken: 'lo_dev_default_token',
        endpoints: [endpoint],
        activeEndpoint: endpoint,
        wifiOnlyLargeFiles: false,
        clockOffsetMs: 0
      })
    );
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).endsWith('/api/v1/companion/capabilities')) {
        return jsonResponse({ ok: true, asr: true, aiChat: false, gatewayOnline: false });
      }
      return jsonResponse({ text: '默认握手后的伴侣转写' });
    });
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW
    });

    const result = await pipeline.transcribeChunk(audioChunk());

    expect(result.tier).toBe('companion');
    expect(result.segment?.text).toBe('默认握手后的伴侣转写');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [capUrl, capInit] = fetchMock.mock.calls[0];
    expect(String(capUrl)).toBe('http://192.168.6.20:5202/api/v1/companion/capabilities');
    expect((capInit?.headers as Record<string, string>).Authorization).toBe(
      'Bearer lo_dev_default_token'
    );
    expect((capInit?.headers as Record<string, string>)['X-LO-Device-Id']).toBe(
      'android-dev-default'
    );
    const [asrUrl] = fetchMock.mock.calls[1];
    expect(String(asrUrl)).toBe('http://192.168.6.20:5202/api/v1/companion/asr/transcribe');
  }, 15_000);
});

describe('LessonAsrPipeline 下课概览免 Key 直通电脑伴侣 AI', () => {
  const AI_OVERVIEW = {
    title: '伴侣 AI 概览',
    topics: [
      { timeMs: 5000, title: '极限定义', segmentId: 'seg-1' },
      { timeMs: 42000, title: '适用条件', segmentId: 'seg-2' }
    ],
    confusions: [],
    examPoints: ['适用条件是考点'],
    homework: ['习题 1 到 5']
  };

  it('本机未配 Key 且伴侣 aiChat=true 时调用 companion ai/chat 生成真实结构化概览', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/api/v1/companion/ai/chat')) {
        expect(init?.method).toBe('POST');
        return jsonResponse({ content: JSON.stringify(AI_OVERVIEW) });
      }
      return jsonResponse({ error: 'unexpected' }, 500);
    });
    const completeAi = vi.fn(async () => {
      throw new Error('尚未配置 AI 接口');
    });
    const saveSpy = vi.fn(async (_payload: LessonOverviewSavePayload) => 'lesson-12');
    const buildLocalOverview = vi.fn(localFallbackOverview);
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({ ok: true, asr: true, aiChat: true }),
      completeAi,
      buildLocalOverview,
      saveLessonOverview: saveSpy
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.pendingSync).toBe(false);
    expect(overview.title).toBe('伴侣 AI 概览');
    expect(overview.topics).toHaveLength(2);
    expect(overview.homework).toContain('习题 1 到 5');
    expect(buildLocalOverview).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('http://192.168.1.8:5202/api/v1/companion/ai/chat');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer lo_dev_test_token');
    expect(headers['X-LO-Device-Id']).toBe('android-dev-1');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ stream: false, temperature: 0.2, maxTokens: 1800 });
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].content).toContain('seg-1');
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect((saveSpy.mock.calls[0][0] as LessonOverviewSavePayload).source).toBe('ai');
  });

  it('伴侣即使回传 SSE 流式响应也能拼出完整概览', async () => {
    const json = JSON.stringify(AI_OVERVIEW);
    const half = Math.floor(json.length / 2);
    const sse = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: json.slice(0, half) } }] })}`,
      '',
      `data: ${JSON.stringify({ delta: { content: json.slice(half) } })}`,
      '',
      'data: [DONE]',
      ''
    ].join('\n');
    const fetchMock = vi.fn(async () =>
      new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      })
    );
    const completeAi = vi.fn(async () => {
      throw new Error('尚未配置 AI 接口');
    });
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({ ok: true, asr: true, aiChat: true }),
      completeAi,
      buildLocalOverview: localFallbackOverview,
      saveLessonOverview: vi.fn()
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.pendingSync).toBe(false);
    expect(overview.title).toBe('伴侣 AI 概览');
    expect(overview.topics).toHaveLength(2);
  });

  it('电脑伴侣 aiChat=true 时优先走电脑 AI，即使本机也配置了 API', async () => {
    const localComplete = vi.fn(async () => JSON.stringify(AI_OVERVIEW));
    const fetchMock = vi.fn(async () => jsonResponse({ content: JSON.stringify(AI_OVERVIEW) }));
    const caps = vi.fn(async () => ({ ok: true, asr: true, aiChat: true }));
    const saveSpy = vi.fn(async (_payload: LessonOverviewSavePayload) => 'lesson-12');
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: caps,
      completeAi: localComplete,
      buildLocalOverview: localFallbackOverview,
      saveLessonOverview: saveSpy
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.title).toBe('伴侣 AI 概览');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(localComplete).not.toHaveBeenCalled();
    expect(caps).toHaveBeenCalledTimes(1);
    expect((saveSpy.mock.calls[0][0] as LessonOverviewSavePayload).source).toBe('ai');
  });

  it('电脑伴侣 aiChat=false 时回退本机 API 直连', async () => {
    const localComplete = vi.fn(async () => JSON.stringify(AI_OVERVIEW));
    const fetchMock = vi.fn(async () => jsonResponse({ content: '不应调用' }));
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({ ok: true, asr: true, aiChat: false }),
      completeAi: localComplete,
      buildLocalOverview: localFallbackOverview,
      saveLessonOverview: vi.fn()
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.title).toBe('伴侣 AI 概览');
    expect(overview.pendingSync).toBe(false);
    expect(localComplete).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('电脑伴侣 AI 请求失败时刷新连接（跨网端点）并重试一次', async () => {
    const refreshedConfig: LessonCompanionConfig = {
      baseUrl: 'http://127.0.0.1:5203',
      deviceToken: 'lo_dev_test_token',
      deviceId: 'android-dev-1'
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith('http://192.168.1.8:5202')) {
        return jsonResponse({ error: '旧局域网端点不可达' }, 503);
      }
      return jsonResponse({ content: JSON.stringify(AI_OVERVIEW) });
    });
    const refresh = vi.fn(async () => refreshedConfig);
    const caps = vi.fn(async () => ({ ok: true, asr: true, aiChat: true }));
    const localComplete = vi.fn(async () => JSON.stringify(AI_OVERVIEW));
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      refreshCompanionConfig: refresh,
      isCompanionOnline: () => true,
      getCompanionCapabilities: caps,
      completeAi: localComplete,
      buildLocalOverview: localFallbackOverview,
      saveLessonOverview: vi.fn()
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.title).toBe('伴侣 AI 概览');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(caps).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://192.168.1.8:5202/api/v1/companion/ai/chat'
    );
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      'http://127.0.0.1:5203/api/v1/companion/ai/chat'
    );
    expect(localComplete).not.toHaveBeenCalled();
  });

  it('刷新后电脑伴侣仍失败时回退本机 AI', async () => {
    const refreshedConfig: LessonCompanionConfig = {
      baseUrl: 'http://127.0.0.1:5203',
      deviceToken: 'lo_dev_test_token',
      deviceId: 'android-dev-1'
    };
    const fetchMock = vi.fn(async () => jsonResponse({ error: '电脑端 AI 未配置' }, 503));
    const refresh = vi.fn(async () => refreshedConfig);
    const localComplete = vi.fn(async () => JSON.stringify(AI_OVERVIEW));
    const saveSpy = vi.fn(async (_payload: LessonOverviewSavePayload) => 'lesson-12');
    const pipeline = new LessonAsrPipeline({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      refreshCompanionConfig: refresh,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({ ok: true, asr: true, aiChat: true }),
      completeAi: localComplete,
      buildLocalOverview: localFallbackOverview,
      saveLessonOverview: saveSpy
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.title).toBe('伴侣 AI 概览');
    expect(overview.pendingSync).toBe(false);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(localComplete).toHaveBeenCalledTimes(1);
    expect((saveSpy.mock.calls[0][0] as LessonOverviewSavePayload).source).toBe('ai');
  });

  it('电脑伴侣 AI 失败且本机未配 AI 时本机整理兜底', async () => {
    const failingFetch = vi.fn(async () => jsonResponse({ error: '电脑端 AI 未配置' }, 503));
    const failingPipeline = new LessonAsrPipeline({
      fetch: failingFetch as unknown as typeof fetch,
      now: () => NOW,
      getCompanionConfig: () => COMPANION_CONFIG,
      isCompanionOnline: () => true,
      getCompanionCapabilities: () => ({ ok: true, asr: true, aiChat: true }),
      completeAi: async () => {
        throw new Error('尚未配置 AI 接口');
      },
      buildLocalOverview: localFallbackOverview,
      saveLessonOverview: vi.fn()
    });
    const fallback = await failingPipeline.generateLessonOverview(OVERVIEW_INPUT);
    expect(fallback.pendingSync).toBe(true);
    expect(fallback.topics).toHaveLength(3);
    expect(failingFetch).toHaveBeenCalledTimes(1);
  });
});

describe('LessonAsrPipeline 下课 AI 知识概览', () => {
  it('汇总转写段、3 锚点与板书调用 AI 生成结构化概览并写入本地课程记录', async () => {
    const saveSpy = vi.fn(async (_payload: LessonOverviewSavePayload) => 'lesson-12');
    const completeAi = vi.fn(
      async (
        _messages: AiPromptMessage[],
        opts: { signal?: AbortSignal; maxTokens?: number; spaceId?: string }
      ) =>
      [
        '```json',
        JSON.stringify({
          title: '极限与连续',
          topics: [
            {
              timeMs: 5000,
              title: '极限定义',
              summary: 'ε-δ 语言',
              segmentId: 'seg-1'
            },
            { timeMs: '00:42', title: '定理适用条件', segmentId: 'seg-2' }
          ],
          confusions: [
            {
              timeMs: 42000,
              text: '定理适用条件不清楚',
              segmentId: 'seg-2',
              hint: '回看 00:42 段落'
            }
          ],
          examPoints: ['适用条件是考试常考点'],
          homework: ['第三章习题 1 到 5 题']
        }),
        '```'
      ].join('\n')
    );
    const buildLocalOverview = vi.fn(localFallbackOverview);
    const pipeline = new LessonAsrPipeline({
      now: () => NOW,
      completeAi,
      buildLocalOverview,
      saveLessonOverview: saveSpy
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.title).toBe('极限与连续');
    expect(overview.pendingSync).toBe(false);
    expect(overview.generatedAt).toBe(NOW);
    expect(overview.topics).toHaveLength(2);
    expect(overview.topics[0]).toMatchObject({
      timeMs: 5000,
      title: '极限定义',
      summary: 'ε-δ 语言',
      segmentId: 'seg-1'
    });
    expect(overview.topics[1]).toMatchObject({
      timeMs: 42000,
      title: '定理适用条件',
      segmentId: 'seg-2'
    });
    expect(overview.confusions[0]).toMatchObject({
      timeMs: 42000,
      text: '定理适用条件不清楚',
      segmentId: 'seg-2',
      hint: '回看 00:42 段落'
    });
    expect(overview.examPoints).toContain('适用条件是考试常考点');
    expect(overview.examPoints.some((point) => point.includes('老师强调'))).toBe(true);
    expect(overview.homework).toContain('第三章习题 1 到 5 题');
    expect(overview.homework.some((item) => item.includes('回头再看'))).toBe(true);
    expect(overview.boardGallery).toHaveLength(1);
    expect(overview.boardGallery[0]).toMatchObject({
      id: 'board-1',
      caption: '极限定义板书',
      src: 'file://board.jpg'
    });
    expect(buildLocalOverview).not.toHaveBeenCalled();

    expect(completeAi).toHaveBeenCalledTimes(1);
    const [messages, opts] = completeAi.mock.calls[0];
    expect(messages[0].role).toBe('system');
    expect(messages[1].content).toContain('seg-1');
    expect(messages[1].content).toContain('没听懂');
    expect(messages[1].content).toContain('极限定义板书');
    expect(opts.signal).toBeDefined();
    expect(opts.spaceId).toBe('sp-1');

    expect(saveSpy).toHaveBeenCalledTimes(1);
    const saved = saveSpy.mock.calls[0][0] as unknown as LessonOverviewSavePayload;
    expect(saved.source).toBe('ai');
    expect(saved.overview).toBe(overview);
    expect(saved.markdown).toContain('# 极限与连续');
    expect(saved.markdown).toContain('[00:05] 极限定义');
    expect(saved.markdown).toContain('定理适用条件不清楚');
    expect(saved.markdown).toContain('极限定义板书');
    expect(saved.markdown).toContain('02:10');
  });

  it('AI 未配置或返回异常时用本机整理兜底并落库，联网后再次生成可升级为 AI 概览', async () => {
    let aiReady = false;
    const completeAi = vi.fn(async (_messages: AiPromptMessage[]) => {
      if (!aiReady) throw new Error('尚未配置 AI 接口');
      return JSON.stringify({
        title: '补成的 AI 概览',
        topics: [
          { timeMs: 5000, title: '极限定义', segmentId: 'seg-1' },
          { timeMs: 42000, title: '适用条件', segmentId: 'seg-2' }
        ],
        confusions: [],
        examPoints: ['考点'],
        homework: []
      });
    });
    const saveSpy = vi.fn(async (_payload: LessonOverviewSavePayload) => 'lesson-12');
    const pipeline = new LessonAsrPipeline({
      now: () => NOW,
      completeAi,
      buildLocalOverview: localFallbackOverview,
      saveLessonOverview: saveSpy
    });
    const local = await pipeline.generateLessonOverview(OVERVIEW_INPUT);
    expect(local.pendingSync).toBe(true);
    expect(local.topics).toHaveLength(3);
    expect(local.boardGallery).toHaveLength(1);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const firstSave = saveSpy.mock.calls[0][0] as unknown as LessonOverviewSavePayload;
    expect(firstSave.source).toBe('local');
    expect(firstSave.markdown).toContain('离线本机整理结果');

    aiReady = true;
    const upgraded = await pipeline.generateLessonOverview(OVERVIEW_INPUT);
    expect(upgraded.pendingSync).toBe(false);
    expect(upgraded.title).toBe('补成的 AI 概览');
    expect(saveSpy).toHaveBeenCalledTimes(2);
    const secondSave = saveSpy.mock.calls[1][0] as unknown as LessonOverviewSavePayload;
    expect(secondSave.source).toBe('ai');
    expect(secondSave.markdown).not.toContain('离线本机整理结果');
  });

  it('AI 输出无法解析时回退本机整理，不把垃圾内容写进概览', async () => {
    const completeAi = vi.fn(async () => '抱歉，我暂时无法生成 JSON');
    const saveSpy = vi.fn(async (_payload: LessonOverviewSavePayload) => 'lesson-12');
    const buildLocalOverview = vi.fn(localFallbackOverview);
    const pipeline = new LessonAsrPipeline({
      now: () => NOW,
      completeAi,
      buildLocalOverview,
      saveLessonOverview: saveSpy
    });

    const overview = await pipeline.generateLessonOverview(OVERVIEW_INPUT);

    expect(overview.pendingSync).toBe(true);
    expect(buildLocalOverview).toHaveBeenCalledTimes(1);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect((saveSpy.mock.calls[0][0] as unknown as LessonOverviewSavePayload).source).toBe('local');
  });

  it('概览生成中取消会抛出 AbortError 且不写入本地课程记录', async () => {
    let notifyStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const completeAi = vi.fn(
      (_messages: AiPromptMessage[], opts: { signal?: AbortSignal }) =>
        new Promise<string>((_resolve, reject) => {
          notifyStarted();
          opts.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true }
          );
        })
    );
    const saveSpy = vi.fn(async (_payload: LessonOverviewSavePayload) => 'lesson-12');
    const buildLocalOverview = vi.fn(localFallbackOverview);
    const pipeline = new LessonAsrPipeline({
      now: () => NOW,
      completeAi,
      buildLocalOverview,
      saveLessonOverview: saveSpy
    });
    const controller = new AbortController();

    const pending = pipeline.generateLessonOverview(OVERVIEW_INPUT, {
      signal: controller.signal
    });
    await started;
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(buildLocalOverview).not.toHaveBeenCalled();
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('概览解析与 Markdown 渲染保持时间戳与板书信息', () => {
    const parsed = parseLessonOverviewResponse(
      JSON.stringify({
        topics: [{ timeMs: 5000, title: '核心脉络' }],
        confusions: [],
        examPoints: [],
        homework: []
      }),
      OVERVIEW_INPUT,
      NOW
    );
    expect(parsed?.topics[0]?.timeMs).toBe(5000);
    expect(parseLessonOverviewResponse('{"unexpected":true}', OVERVIEW_INPUT, NOW)).toBeNull();

    const markdown = renderLessonOverviewMarkdown({
      title: '测试课堂',
      durationMs: 125000,
      generatedAt: NOW,
      topics: [{ id: 't1', timeMs: 5000, title: '极限定义' }],
      confusions: [],
      examPoints: ['重点关注'],
      homework: ['作业一'],
      boardGallery: [{ id: 'b1', timeMs: 60000, caption: '板书 1' }]
    });
    expect(markdown).toContain('# 测试课堂');
    expect(markdown).toContain('[00:05] 极限定义');
    expect(markdown).toContain('- 重点关注');
    expect(markdown).toContain('板书 1');
  });
});

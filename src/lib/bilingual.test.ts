import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import {
  BilingualQueue,
  clearBilingualCache,
  detectBilingualDirection,
  getCachedBilingual,
  hashBilingualSource,
  listBilingualSegments,
  translateBilingualStream
} from './bilingual';
import { db } from './db';
import type { BilingualStreamEvent } from './types';

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const delta of chunks) {
        const line = `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`;
        controller.enqueue(encoder.encode(line));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

beforeEach(async () => {
  localStorage.clear();
  setAiSettings({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test-bilingual',
    model: 'gpt-test'
  });
  await db.open();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  localStorage.clear();
  await Promise.all([
    db.bilingualTranslations.clear(),
    db.memories.clear(),
    db.articleSummaries.clear(),
    db.timelineEvents.clear(),
    db.aiUsageLogs.clear()
  ]);
});

describe('bilingual helpers', () => {
  it('detects English→Chinese and Chinese→English direction accurately', () => {
    expect(detectBilingualDirection('Gradient descent minimizes the empirical risk.')).toBe('en-zh');
    expect(detectBilingualDirection('梯度下降法用于最小化经验风险。')).toBe('zh-en');
    expect(detectBilingualDirection('在 Transformer 架构中，自注意力机制至关重要。')).toBe('zh-en');
    expect(detectBilingualDirection('The paper references 机器学习 as a motivating example.')).toBe('en-zh');
  });

  it('produces stable deterministic hashes normalized across CRLF/whitespace', () => {
    const h1 = hashBilingualSource('Hello\r\nworld  ');
    const h2 = hashBilingualSource('  Hello\nworld');
    const h3 = hashBilingualSource('Hello world');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(16);
  });
});

describe('translateBilingualStream & caching (R9)', () => {
  it('streams translation, injects confirmed space memories, persists Dexie cache, and hits cache without refetching', async () => {
    const now = Date.now();
    await db.memories.bulkAdd([
      {
        id: 'mem-confirmed',
        spaceId: 'space-ml',
        category: 'terminology',
        content: 'Translate "attention head" as 注意力头',
        sourceType: 'manual',
        confidence: 1,
        status: 'confirmed',
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'mem-candidate',
        spaceId: 'space-ml',
        category: 'terminology',
        content: 'Do NOT inject unconfirmed candidate memory',
        sourceType: 'ai',
        confidence: 0.5,
        status: 'candidate',
        createdAt: now,
        updatedAt: now
      }
    ]);

    const fetchMock = vi.fn(async () => makeSseResponse(['多头', '注意力头', '机制。']));
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const events: BilingualStreamEvent[] = [];

    const first = await translateBilingualStream({
      articleId: 'art-1',
      scope: 'page:1',
      sourceText: 'Multi-head attention head mechanism.',
      contextBefore: 'Previous paragraph discussed encoders.',
      spaceId: 'space-ml',
      onDelta: (partial) => deltas.push(partial),
      onEvent: (ev) => events.push(ev)
    });

    expect(first.direction).toBe('en-zh');
    expect(first.translatedText).toBe('多头注意力头机制。');
    expect(first.model).toBe('gpt-test');
    expect(deltas).toEqual(['多头', '多头注意力头', '多头注意力头机制。']);
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'delta', 'delta', 'segment', 'done']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Verify confirmed memory and contextBefore were included in request payload, while candidate was excluded.
    const requestInit = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    const bodyStr = String(requestInit.body ?? '');
    expect(bodyStr).toContain('注意力头');
    expect(bodyStr).toContain('Previous paragraph discussed encoders.');
    expect(bodyStr).not.toContain('Do NOT inject unconfirmed');

    // Second call hits cache without triggering fetch
    const cached = await getCachedBilingual('art-1', 'page:1', 'Multi-head attention head mechanism.', 'en-zh', 'gpt-test');
    expect(cached?.translatedText).toBe('多头注意力头机制。');

    const secondEvents: BilingualStreamEvent[] = [];
    const second = await translateBilingualStream({
      articleId: 'art-1',
      scope: 'page:1',
      sourceText: 'Multi-head attention head mechanism.',
      spaceId: 'space-ml',
      onEvent: (ev) => secondEvents.push(ev)
    });
    expect(second.translatedText).toBe('多头注意力头机制。');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(secondEvents.some((e) => e.type === 'done' && e.cached === true)).toBe(true);

    // Force refresh triggers new fetch
    fetchMock.mockImplementationOnce(async () => makeSseResponse(['刷新后的译文。']));
    const refreshed = await translateBilingualStream({
      articleId: 'art-1',
      scope: 'page:1',
      sourceText: 'Multi-head attention head mechanism.',
      force: true
    });
    expect(refreshed.translatedText).toBe('刷新后的译文。');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(await listBilingualSegments('art-1', 'en-zh')).toHaveLength(1);
    expect(await clearBilingualCache('art-1')).toBe(1);
    expect(await listBilingualSegments('art-1')).toHaveLength(0);
  });
});

describe('BilingualQueue', () => {
  it('enforces concurrency limit, honors priority preemption, supports pause/resume, and cancels per article', async () => {
    const order: string[] = [];
    let activeNow = 0;
    let peakActive = 0;

    const resolvers = new Map<string, () => void>();
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { messages: Array<{ content: string }> };
      const scopeText = parsed.messages[1]?.content ?? 'unknown';
      order.push(scopeText);
      activeNow++;
      peakActive = Math.max(peakActive, activeNow);

      await new Promise<void>((resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          activeNow--;
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const onAbort = () => {
          resolvers.delete(scopeText);
          activeNow--;
          reject(new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        resolvers.set(scopeText, () => {
          signal?.removeEventListener('abort', onAbort);
          activeNow--;
          resolve();
        });
      });

      return makeSseResponse([`T:${scopeText}`]);
    });
    vi.stubGlobal('fetch', fetchMock);

    const queue = new BilingualQueue(2);
    queue.pause();
    expect(queue.paused).toBe(true);

    const pLow = queue.enqueue(
      { articleId: 'a1', scope: 'b1', sourceText: 'Low priority block' },
      { priority: 1 }
    );
    const pHigh = queue.enqueue(
      { articleId: 'a1', scope: 'b2', sourceText: 'High priority block' },
      { priority: 10 }
    );
    const pMid = queue.enqueue(
      { articleId: 'a1', scope: 'b3', sourceText: 'Mid priority block' },
      { priority: 5 }
    );
    const pCancel = queue.enqueue(
      { articleId: 'a2', scope: 'b1', sourceText: 'Article two block' },
      { priority: 2 }
    );

    expect(queue.activeCount).toBe(0);
    expect(queue.pendingCount).toBe(4);

    // Cancel article a2 while still queued
    queue.cancelArticle('a2');
    await expect(pCancel).rejects.toMatchObject({ code: 'aborted' });
    expect(queue.pendingCount).toBe(3);

    queue.resume();
    await vi.waitFor(() => expect(order).toHaveLength(2));
    // Highest priority tasks started first and concurrency never exceeded 2
    expect(order).toEqual(['High priority block', 'Mid priority block']);
    expect(peakActive).toBe(2);

    resolvers.get('High priority block')?.();
    await vi.waitFor(() => expect(order).toHaveLength(3));
    expect(order[2]).toBe('Low priority block');

    resolvers.get('Mid priority block')?.();
    resolvers.get('Low priority block')?.();

    const results = await Promise.all([pHigh, pMid, pLow]);
    expect(results.map((r) => r.translatedText)).toEqual([
      'T:High priority block',
      'T:Mid priority block',
      'T:Low priority block'
    ]);
  });
});

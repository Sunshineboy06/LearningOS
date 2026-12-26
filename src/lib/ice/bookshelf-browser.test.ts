import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([
    db.metadata.clear(),
    db.memories.clear(),
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialBlobs.clear(),
    db.materialPages.clear(),
    db.trashItems.clear()
  ]);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('禁止联网'); }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.querySelectorAll('meta[name="lo-service-token"]').forEach((node) => node.remove());
});

it('skips direct external fetches on a plain web cold start and explains why', async () => {
  vi.stubEnv('MODE', 'production');
  const daily = await lib.refreshBookshelf();
  expect(fetch).not.toHaveBeenCalled();
  expect(daily.items).toEqual([]);
  expect(daily.errors).toHaveLength(1);
  expect(daily.errors[0]).toContain('本地抓取服务');

  const forced = await lib.refreshBookshelf({ force: true });
  expect(fetch).not.toHaveBeenCalled();
  expect(forced.errors).toEqual(daily.errors);
});

it('routes daily push fetches through the local proxy when a service token is present', async () => {
  vi.stubEnv('MODE', 'production');
  const meta = document.createElement('meta');
  meta.name = 'lo-service-token';
  meta.content = 'test-token';
  document.head.append(meta);
  const source = 'https://example.test/story';
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 1,
    sources: [source],
    englishExam: 'cet',
    englishLimit: 1
  });
  const stub = vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/api/v1/web-import');
    expect(JSON.parse(String(init?.body))).toEqual({ url: source, strict: true });
    return Response.json({
      url: source,
      html: '<html><head><title>Proxy story</title></head><body><article><p>' +
        'A proxy fetched reading story explains how evidence works in daily practice. '.repeat(20) +
        '</p></article></body></html>'
    });
  });
  vi.stubGlobal('fetch', stub);

  const daily = await lib.refreshBookshelf({ force: true });
  expect(daily.errors).toEqual([]);
  expect(daily.items).toHaveLength(1);
  expect(daily.items[0].title).toBe('Proxy story');
});

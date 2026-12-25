import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import { ENGLISH_PUSH_DIRECTIONS, ENGLISH_PUSH_PRESETS } from './bookshelf';

const EPAPER = lib.PEOPLE_DAILY_EPAPER_SOURCE;

function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('ships four exam directions, each with at least two distinct website sources', () => {
  expect([...ENGLISH_PUSH_DIRECTIONS].sort()).toEqual(['cet', 'ielts', 'kaoyan', 'toefl']);
  for (const direction of ENGLISH_PUSH_DIRECTIONS) {
    const preset = ENGLISH_PUSH_PRESETS[direction];
    expect(preset.label.length).toBeGreaterThan(0);
    expect(preset.sources.length).toBeGreaterThanOrEqual(2);
    const hosts = new Set(preset.sources.map(hostOf));
    expect(hosts.size, direction).toBeGreaterThanOrEqual(2);
    for (const source of preset.sources) {
      expect(source).toMatch(/^https:\/\//);
      expect(source).not.toContain('?');
    }
  }
});

it('derives the direction from the vocab goal and migrates the old default sources', async () => {
  await db.metadata.put({
    key: 'vocab.goalState',
    value: JSON.stringify({ onboarded: true, goals: ['ielts'] })
  });
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: true,
      dailyLimit: 3,
      sources: [EPAPER, 'https://api.sixthtone.com/cont/output/rssApi']
    })
  });
  const settings = await lib.getBookshelfSettings();
  expect(settings.englishExam).toBe('ielts');
  expect(settings.englishLimit).toBe(2);
  expect(settings.sources).toEqual([EPAPER, ...ENGLISH_PUSH_PRESETS.ielts.sources]);
});

it('validates exam direction and English limit when saving settings', async () => {
  await expect(
    lib.setBookshelfSettings({
      enabled: true,
      dailyLimit: 3,
      sources: [EPAPER],
      englishExam: 'gre' as never,
      englishLimit: 2
    })
  ).rejects.toThrow('请检查推送设置');
  await expect(
    lib.setBookshelfSettings({
      enabled: true,
      dailyLimit: 3,
      sources: [EPAPER],
      englishExam: 'cet',
      englishLimit: 6
    })
  ).rejects.toThrow('请检查推送设置');
});

it('pushes two English articles from two different preset sites and rotates the pair each day', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 25, 10, 0, 0));
  const ielts = ENGLISH_PUSH_PRESETS.ielts.sources;
  const bases: Record<string, string> = {
    'https://theconversation.com/articles.atom': 'https://theconversation.com/',
    'https://aeon.co/feed.rss': 'https://aeon.co/essays/',
    'https://www.smithsonianmag.com/rss/latest_articles/': 'https://www.smithsonianmag.com/smart-news/'
  };
  let dayTag = 'day1';
  const stub = vi.fn(async (url: string) => {
    const base = bases[url];
    if (base) {
      const item = (n: number) =>
        `<item><title>${dayTag} story ${hostOf(base)} ${n}</title>` +
        `<link>${base}${dayTag}-${n}</link>` +
        `<description>Exam reading practice story for ${dayTag}.</description></item>`;
      return new Response(`<rss version="2.0"><channel>${item(1)}${item(2)}</channel></rss>`, {
        headers: { 'Content-Type': 'application/xml; charset=utf-8' }
      });
    }
    if (Object.values(bases).some((b) => url.startsWith(b))) {
      return new Response(
        `<html><head><title>${url}</title></head><body><article><p>${
          'Reading exam style articles from different websites builds vocabulary and sentence sense. '.repeat(20)
        } ${url}</p></article></body></html>`,
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    throw new Error('unexpected request ' + url);
  });
  vi.stubGlobal('fetch', stub);
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 2,
    sources: [...ielts],
    englishExam: 'ielts',
    englishLimit: 2
  });

  const first = await lib.refreshBookshelf({ force: true });
  expect(first.errors).toEqual([]);
  expect(first.items).toHaveLength(2);
  const firstHosts = first.items.map((item) => hostOf(item.url));
  expect(new Set(firstHosts).size).toBe(2);
  expect(first.items.every((item) => item.examDirection === 'ielts')).toBe(true);

  dayTag = 'day2';
  vi.advanceTimersByTime(86400000);
  const second = await lib.refreshBookshelf();
  expect(second.errors).toEqual([]);
  expect(second.items).toHaveLength(2);
  const secondHosts = second.items.map((item) => hostOf(item.url));
  expect(new Set(secondHosts).size).toBe(2);
  expect(second.items.every((item) => item.examDirection === 'ielts')).toBe(true);
  expect(secondHosts).not.toEqual(firstHosts);
});

it('hides pushes from a previous direction', async () => {
  const date = localDate(new Date());
  const push = (direction: 'cet' | 'ielts', id: string) => ({
    namespace: 'reading' as const,
    date,
    url: `https://example.test/${direction}/${id}`,
    contentHash: `hash-${direction}-${id}`,
    title: `${direction} ${id}`,
    source: 'example.test',
    summary: 'summary',
    minutes: 2,
    examDirection: direction
  });
  const oldDirection = await lib.createArticle({
    title: 'Old CET story',
    kind: 'web',
    blocks: [{ type: 'p', text: 'Old CET story body.' }],
    readingNamespace: 'reading',
    dailyPush: push('cet', 'old')
  });
  const currentDirection = await lib.createArticle({
    title: 'Current IELTS story',
    kind: 'web',
    blocks: [{ type: 'p', text: 'Current IELTS story body.' }],
    readingNamespace: 'reading',
    dailyPush: push('ielts', 'current')
  });
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 2,
    sources: [...ENGLISH_PUSH_PRESETS.ielts.sources],
    englishExam: 'ielts',
    englishLimit: 2
  });
  const daily = await lib.getBookshelfDaily();
  expect(daily.items.map((item) => item.articleId)).toEqual([currentDirection.id]);
  expect(daily.items.some((item) => item.articleId === oldDirection.id)).toBe(false);
});

it('checks again on the same day after switching direction', async () => {
  const date = localDate(new Date());
  await lib.createArticle({
    title: 'Yesterday direction story',
    kind: 'web',
    blocks: [{ type: 'p', text: 'Yesterday direction story body.' }],
    readingNamespace: 'reading',
    dailyPush: {
      namespace: 'reading',
      date,
      url: 'https://example.test/cet/story',
      contentHash: 'hash-cet-story',
      title: 'Yesterday direction story',
      source: 'example.test',
      summary: 'summary',
      minutes: 2,
      examDirection: 'cet'
    }
  });
  await db.metadata.put({
    key: 'ice.bookshelf.status.v5',
    value: JSON.stringify({ lastPushDate: date, errors: [], direction: 'cet' })
  });
  let fetchedFeed = false;
  const stub = vi.fn(async (url: string) => {
    if (url === 'https://feeds.example.test/kaoyan.xml') {
      fetchedFeed = true;
      return new Response(
        '<rss version="2.0"><channel><item>' +
        '<title>Kaoyan argument essay</title>' +
        '<link>https://feeds.example.test/posts/kaoyan-story.html</link>' +
        '<description>Argument essay for kaoyan practice.</description>' +
        '</item></channel></rss>',
        { headers: { 'Content-Type': 'application/xml' } }
      );
    }
    if (url === 'https://feeds.example.test/posts/kaoyan-story.html') {
      return new Response(
        `<html><head><title>Kaoyan argument essay</title></head><body><article><p>${
          'The author argues that universities should rethink how they assess students across disciplines. '.repeat(20)
        }</p></article></body></html>`,
        { headers: { 'Content-Type': 'text/html' } }
      );
    }
    throw new Error('unexpected request ' + url);
  });
  vi.stubGlobal('fetch', stub);
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 2,
    sources: ['https://feeds.example.test/kaoyan.xml'],
    englishExam: 'kaoyan',
    englishLimit: 2
  });
  const daily = await lib.refreshBookshelf();
  expect(fetchedFeed).toBe(true);
  expect(daily.items).toHaveLength(1);
  expect(daily.items[0]).toMatchObject({
    title: 'Kaoyan argument essay',
    examDirection: 'kaoyan'
  });
});

it('skips preset video pages and short stubs for English pushes', async () => {
  const sources = ENGLISH_PUSH_PRESETS.kaoyan.sources;
  const [conversation, aeon, psyche] = sources;
  const stub = vi.fn(async (url: string) => {
    if (url === conversation) {
      return new Response(
        '<feed xmlns="http://www.w3.org/2005/Atom"><entry>' +
        '<title>Short stub</title><link rel="alternate" href="https://theconversation.com/short-stub"/>' +
        '<summary>Too short.</summary></entry></feed>',
        { headers: { 'Content-Type': 'application/atom+xml' } }
      );
    }
    if (url === aeon) {
      return new Response(
        '<rss version="2.0"><channel><item><title>Aeon video</title>' +
        '<link>https://aeon.co/videos/not-for-reading</link><description>Video.</description></item>' +
        '<item><title>Aeon essay</title><link>https://aeon.co/essays/real-essay</link>' +
        '<description>Essay summary.</description></item>' +
        '<item><title>Psyche essay</title><link>https://psyche.co/ideas/real-essay</link>' +
        '<description>Essay summary.</description></item></channel></rss>',
        { headers: { 'Content-Type': 'application/rss+xml' } }
      );
    }
    if (url === psyche) {
      return new Response(
        '<rss version="2.0"><channel><item><title>Psyche second</title>' +
        '<link>https://psyche.co/ideas/second-essay</link><description>Essay summary.</description></item></channel></rss>',
        { headers: { 'Content-Type': 'application/rss+xml' } }
      );
    }
    if (url === 'https://theconversation.com/short-stub') {
      return new Response(
        '<html><head><title>Short stub</title></head><body><article><p>Only a few words here.</p></article></body></html>',
        { headers: { 'Content-Type': 'text/html' } }
      );
    }
    if (url.startsWith('https://aeon.co/essays/') || url.startsWith('https://psyche.co/ideas/')) {
      return new Response(
        `<html><head><title>${url}</title></head><body><article><p>${
          'An argumentative essay explains how people weigh evidence, institutions and everyday choices. '.repeat(20)
        } ${url}</p></article></body></html>`,
        { headers: { 'Content-Type': 'text/html' } }
      );
    }
    throw new Error('unexpected request ' + url);
  });
  vi.stubGlobal('fetch', stub);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 24, 10, 0, 0));
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 2,
    sources: [...sources],
    englishExam: 'kaoyan',
    englishLimit: 2
  });
  const daily = await lib.refreshBookshelf({ force: true });
  expect(daily.errors).toEqual([]);
  expect(daily.items).toHaveLength(2);
  expect(daily.items.every((item) => item.url !== 'https://aeon.co/videos/not-for-reading')).toBe(true);
  expect(daily.items.every((item) => item.url !== 'https://theconversation.com/short-stub')).toBe(true);
  expect(daily.items.map((item) => item.url).sort()).toEqual([
    'https://aeon.co/essays/real-essay',
    'https://psyche.co/ideas/second-essay'
  ].sort());
  expect(stub.mock.calls.some(([url]) => url === 'https://theconversation.com/short-stub')).toBe(true);
  expect(stub.mock.calls.some(([url]) => url === 'https://aeon.co/videos/not-for-reading')).toBe(false);
});

it('treats legacy undirected English pushes as CET and frees the quota after switching to kaoyan', async () => {
  const date = localDate(new Date());
  await lib.createArticle({
    title: 'Legacy Sixth Tone story',
    kind: 'web',
    blocks: [{ type: 'p', text: 'Legacy Sixth Tone story body.' }],
    readingNamespace: 'reading',
    dailyPush: {
      namespace: 'reading',
      date,
      url: 'https://www.sixthtone.com/news/legacy',
      contentHash: 'legacy-sixth-tone',
      title: 'Legacy Sixth Tone story',
      source: 'www.sixthtone.com',
      summary: 'summary',
      minutes: 3
    }
  });
  await db.metadata.put({
    key: 'ice.bookshelf.status.v5',
    value: JSON.stringify({ lastPushDate: date, errors: [], direction: 'cet' })
  });
  const stub = vi.fn(async (url: string) => {
    if (url === 'https://aeon.co/feed.rss') {
      return new Response(
        '<rss version="2.0"><channel><item><title>Kaoyan fresh story</title>' +
        '<link>https://aeon.co/essays/kaoyan-fresh-story</link><description>Fresh essay.</description></item></channel></rss>',
        { headers: { 'Content-Type': 'application/rss+xml' } }
      );
    }
    if (url === 'https://aeon.co/essays/kaoyan-fresh-story') {
      return new Response(
        `<html><head><title>Kaoyan fresh story</title></head><body><article><p>${
          'The author examines how institutions shape everyday choices and public reasoning. '.repeat(20)
        } https://aeon.co/essays/kaoyan-fresh-story</p></article></body></html>`,
        { headers: { 'Content-Type': 'text/html' } }
      );
    }
    throw new Error('unexpected request ' + url);
  });
  vi.stubGlobal('fetch', stub);
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 2,
    sources: ['https://aeon.co/feed.rss'],
    englishExam: 'kaoyan',
    englishLimit: 1
  });
  const daily = await lib.refreshBookshelf();
  expect(daily.errors).toEqual([]);
  expect(daily.items).toHaveLength(1);
  expect(daily.items[0]).toMatchObject({
    title: 'Kaoyan fresh story',
    examDirection: 'kaoyan'
  });
});

it('refills the daily quota after a pushed article is dismissed', async () => {
  const stub = vi.fn(async (url: string) => {
    if (url === 'https://aeon.co/feed.rss') {
      const item = (n: number) =>
        `<item><title>Aeon story ${n}</title>` +
        `<link>https://aeon.co/essays/refill-${n}</link>` +
        `<description>Replacement essay candidate ${n}.</description></item>`;
      return new Response(`<rss version="2.0"><channel>${item(1)}${item(2)}${item(3)}</channel></rss>`, {
        headers: { 'Content-Type': 'application/rss+xml' }
      });
    }
    if (url.startsWith('https://aeon.co/essays/refill-')) {
      return new Response(
        `<html><head><title>${url}</title></head><body><article><p>${
          'A replacement essay explains how people weigh evidence and make everyday decisions. '.repeat(20)
        } ${url}</p></article></body></html>`,
        { headers: { 'Content-Type': 'text/html' } }
      );
    }
    throw new Error('unexpected request ' + url);
  });
  vi.stubGlobal('fetch', stub);
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 1,
    sources: ['https://aeon.co/feed.rss'],
    englishExam: 'kaoyan',
    englishLimit: 1
  });
  const first = await lib.refreshBookshelf({ force: true });
  expect(first.items).toHaveLength(1);
  const dismissedId = first.items[0].articleId;
  expect(await lib.dismissBookshelfItem(dismissedId, true)).toBe(true);
  const second = await lib.refreshBookshelf({ force: true });
  expect(second.errors).toEqual([]);
  expect(second.items).toHaveLength(1);
  expect(second.items[0].articleId).not.toBe(dismissedId);
  expect(second.items[0].url).not.toBe(first.items[0].url);
  expect(second.items[0].title).toContain('refill-2');
});

it('runs a queued forced refresh after the in-flight refresh finishes', async () => {
  let releaseFirst!: () => void;
  const gate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const stub = vi.fn(async (url: string) => {
    if (url === 'https://aeon.co/feed.rss') {
      markStarted();
      await gate;
      return new Response('<rss version="2.0"><channel></channel></rss>', {
        headers: { 'Content-Type': 'application/rss+xml' }
      });
    }
    if (url === 'https://psyche.co/feed.rss') {
      return new Response(
        '<rss version="2.0"><channel><item><title>Queued refresh story</title>' +
        '<link>https://psyche.co/ideas/queued-refresh-story</link><description>Fresh essay.</description></item></channel></rss>',
        { headers: { 'Content-Type': 'application/rss+xml' } }
      );
    }
    if (url === 'https://psyche.co/ideas/queued-refresh-story') {
      return new Response(
        `<html><head><title>Queued refresh story</title></head><body><article><p>${
          'A careful essay explains why people change their minds when new evidence arrives. '.repeat(20)
        } https://psyche.co/ideas/queued-refresh-story</p></article></body></html>`,
        { headers: { 'Content-Type': 'text/html' } }
      );
    }
    throw new Error('unexpected request ' + url);
  });
  vi.stubGlobal('fetch', stub);
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 1,
    sources: ['https://aeon.co/feed.rss'],
    englishExam: 'kaoyan',
    englishLimit: 1
  });
  const first = lib.refreshBookshelf({ force: true });
  await started;
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 1,
    sources: ['https://psyche.co/feed.rss'],
    englishExam: 'kaoyan',
    englishLimit: 1
  });
  const second = lib.refreshBookshelf({ force: true });
  releaseFirst();
  const result = await second;
  await first;
  expect(stub.mock.calls.some(([url]) => url === 'https://psyche.co/feed.rss')).toBe(true);
  expect(result.errors).toEqual([]);
  expect(result.items).toHaveLength(1);
  expect(result.items[0]).toMatchObject({
    title: 'Queued refresh story',
    examDirection: 'kaoyan'
  });
});

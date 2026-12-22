import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

const at = (year: number, month: number, day: number) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(year, month - 1, day, 10, 0, 0));
};

async function addPush(id: string, date: string) {
  return lib.createArticle({
    title: `人民日报 ${date} ${id}`,
    kind: 'web',
    blocks: [{ type: 'p', text: `正文 ${id}` }],
    readingNamespace: 'reading',
    dailyPush: {
      namespace: 'reading',
      date,
      url: `https://paper.people.com.cn/rmrb/pc/layout/index.html?d=${id}`,
      contentHash: `hash-${id}`,
      title: `人民日报 ${date} ${id}`,
      source: '人民日报电子版',
      summary: '人民日报电子版 PDF',
      minutes: 1
    }
  });
}

async function addBlob(articleId: string) {
  await db.materialBlobs.put({
    articleId,
    mimeType: 'application/pdf',
    data: new Uint8Array([1, 2, 3]).buffer,
    size: 3,
    updatedAt: Date.now()
  });
}

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([
    db.metadata.clear(),
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialBlobs.clear(),
    db.materialPages.clear(),
    db.trashItems.clear()
  ]);
  at(2026, 12, 23);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('auto-deletes expired unread pushes, asks about read ones, and keeps saved pushes', async () => {
  const unread = await addPush('unread', '2026-12-22');
  const read = await addPush('read', '2026-12-22');
  const saved = await addPush('saved', '2026-12-22');
  const dismissed = await addPush('dismissed', '2026-12-22');
  const today = await addPush('today', '2026-12-23');
  await lib.updateProgress(read.id, 0.25);
  await lib.updateProgress(saved.id, 0.8);
  localStorage.setItem('lo.reading.push.saved.v1', JSON.stringify(['hash-saved']));
  localStorage.setItem('lo.reading.push.dismissed.v1', JSON.stringify(['hash-dismissed']));
  await addBlob(unread.id);
  await addBlob(read.id);

  const daily = await lib.getBookshelfDaily();
  expect(daily.expiredRead?.map((item) => item.articleId)).toEqual([read.id]);
  const remaining = (await lib.listReadingArticles()).map((article) => article.id).sort();
  expect(remaining).toEqual([today.id, read.id, saved.id].sort());
  expect(await db.articleSummaries.get(unread.id)).toBeUndefined();
  expect(await db.articleSummaries.get(dismissed.id)).toBeUndefined();
  expect(await db.materialBlobs.get(unread.id)).toBeUndefined();
  expect(await db.materialBlobs.get(read.id)).toBeTruthy();

  await lib.confirmDeleteExpiredDailyPushes([read.id]);
  expect(await db.articleSummaries.get(read.id)).toBeUndefined();
  expect(await db.materialBlobs.get(read.id)).toBeUndefined();
  expect((await lib.getBookshelfDaily()).expiredRead).toEqual([]);
  expect((await lib.listReadingArticles()).map((article) => article.id).sort()).toEqual(
    [today.id, saved.id].sort()
  );
});

it('reminds read pushes daily after snooze and force-deletes them once 7 days old', async () => {
  const read = await addPush('read', '2026-12-22');
  await lib.updateProgress(read.id, 0.4);

  expect((await lib.getBookshelfDaily()).expiredRead?.map((item) => item.articleId)).toEqual([read.id]);
  await lib.snoozeExpiredDailyPushes([read.id]);
  expect((await lib.getBookshelfDaily()).expiredRead).toEqual([]);
  expect(await db.articleSummaries.get(read.id)).toBeTruthy();

  at(2026, 12, 24);
  expect((await lib.getBookshelfDaily()).expiredRead?.map((item) => item.articleId)).toEqual([read.id]);
  await lib.snoozeExpiredDailyPushes([read.id]);
  expect((await lib.getBookshelfDaily()).expiredRead).toEqual([]);

  at(2026, 12, 29);
  expect((await lib.getBookshelfDaily()).expiredRead).toEqual([]);
  expect(await db.articleSummaries.get(read.id)).toBeUndefined();
  expect(await db.materialBlobs.get(read.id)).toBeUndefined();
});
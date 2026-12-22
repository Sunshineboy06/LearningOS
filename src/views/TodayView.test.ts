import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { db } from '../lib/db';
import TodayView from './TodayView.svelte';

let app: ReturnType<typeof mount> | null = null;
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 6000, interval: 20 });

function button(label: string, root: ParentNode = document): HTMLButtonElement {
  const node = Array.from(root.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  sessionStorage.setItem('lo.airIntroPlayed', '1');
  await Promise.all([
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.metadata.clear(),
    db.spaces.clear(),
    db.studyTasks.clear(),
    db.examPlans.clear(),
    db.flashcards.clear(),
    db.words.clear(),
    db.inquiries.clear(),
    db.notifications.clear()
  ]);
  // These UI tests assert the disabled state and must never reach the network for default feeds.
  vi.stubGlobal('fetch', vi.fn(() => {
    throw new Error('测试不联网');
  }));
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({ enabled: false, dailyLimit: 3, sources: ['https://example.com/feed'] })
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('TodayView reading entry card', () => {
  it('keeps the existing Today actions and adds 今日推送/独立阅读 + 添加资料/导入 entries', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    app = mount(TodayView, {
      target: document.body,
      props: { onOpenArticle, onOpenSpace, onNavigate, onGoReview }
    });
    flushSync();

    await wait(() =>
      expect(document.body.textContent).toContain('从一篇文章或一份讲义开始')
    );

    const entry = document.querySelector<HTMLElement>('.today-reading');
    expect(entry).toBeTruthy();
    expect(entry?.textContent).toContain('今日推送 · 独立阅读');
    expect(entry?.textContent).toContain('每日推送未开启');
    expect(entry?.textContent).toContain('添加资料');

    button('打开今日推送', entry as ParentNode).click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=daily');

    button('阅读空间', entry as ParentNode).click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading');

    button('添加资料 / 导入', entry as ParentNode).click();
    expect(onNavigate).toHaveBeenLastCalledWith('/import');
  });
});

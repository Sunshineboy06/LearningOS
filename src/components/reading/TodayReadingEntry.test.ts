import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { BookshelfDaily } from '../../lib';
import TodayReadingEntry from './TodayReadingEntry.svelte';
import type { BookshelfClient } from './bookshelfClient';

let app: ReturnType<typeof mount> | null = null;
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 4000, interval: 20 });

function makeDaily(overrides: Partial<BookshelfDaily> = {}): BookshelfDaily {
  return {
    date: '2026-12-22',
    items: [],
    errors: [],
    enabled: true,
    lastPushDate: '2026-12-22',
    ...overrides
  };
}

function button(label: string, root: ParentNode = document): HTMLButtonElement {
  const node = Array.from(root.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('TodayReadingEntry', () => {
  it('shows today push count and latest title, opens the first item in browser or reader and navigates', async () => {
    const onNavigate = vi.fn();
    const onOpenArticle = vi.fn();
    const onOpenBrowser = vi.fn();
    const refreshCalls: Array<{ force?: boolean; signal?: AbortSignal } | undefined> = [];
    const client: Pick<BookshelfClient, 'getDaily' | 'refresh'> = {
      getDaily: async () =>
        makeDaily({
          items: [
            {
              namespace: 'reading',
              articleId: 'push-a',
              title: '今天的推送文章',
              url: 'https://example.com/a',
              contentHash: 'hash-a',
              date: '2026-12-22',
              source: 'example.com',
              summary: '摘要',
              minutes: 4
            }
          ]
        }),
      refresh: async (options) => {
        refreshCalls.push(options);
        return makeDaily({
          items: [
            {
              namespace: 'reading',
              articleId: 'push-a',
              title: '今天的推送文章',
              url: 'https://example.com/a',
              contentHash: 'hash-a',
              date: '2026-12-22',
              source: 'example.com',
              summary: '摘要',
              minutes: 4
            }
          ]
        });
      }
    };

    app = mount(TodayReadingEntry, {
      target: document.body,
      props: { onNavigate, onOpenArticle, onOpenBrowser, client }
    });
    flushSync();

    await wait(() => expect(document.body.textContent).toContain('今天有 1 篇推送'));
    expect(document.body.textContent).toContain('最新：今天的推送文章 · example.com');
    expect(refreshCalls.length).toBe(1);
    expect(refreshCalls[0]).toBeUndefined();

    button('浏览器打开').click();
    expect(onOpenBrowser).toHaveBeenCalledWith(
      expect.objectContaining({ articleId: 'push-a', url: 'https://example.com/a' })
    );
    expect(onOpenArticle).not.toHaveBeenCalled();
    button('精读').click();
    expect(onOpenArticle).toHaveBeenCalledWith('push-a');

    button('打开今日推送').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=daily');
    button('阅读空间').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading');
    button('添加资料 / 导入').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/import');
  });

  it('flags expired read pushes waiting for deletion confirmation', async () => {
    const onNavigate = vi.fn();
    const client: Pick<BookshelfClient, 'getDaily' | 'refresh'> = {
      getDaily: async () =>
        makeDaily({
          expiredRead: [
            {
              namespace: 'reading',
              articleId: 'old-push',
              title: '昨天读过的推送',
              url: 'https://example.com/old',
              contentHash: 'hash-old',
              date: '2026-12-22',
              source: '人民日报电子版',
              summary: '摘要',
              minutes: 1
            }
          ]
        }),
      refresh: async () => makeDaily({ expiredRead: [] })
    };

    app = mount(TodayReadingEntry, {
      target: document.body,
      props: { onNavigate, client, autoCheck: false }
    });
    flushSync();

    await wait(() => expect(document.body.textContent).toContain('有 1 篇读过的过期推送待确认删除'));
    const cleanup = button('确认过期推送（1）');
    cleanup.click();
    expect(onNavigate).toHaveBeenCalledWith('/reading?tab=daily');
  });

  it('shows a disabled-state hint and keeps navigation available when daily push is off', async () => {
    const onNavigate = vi.fn();
    const client: Pick<BookshelfClient, 'getDaily' | 'refresh'> = {
      getDaily: async () => makeDaily({ enabled: false, lastPushDate: undefined }),
      refresh: async () => makeDaily({ enabled: false, lastPushDate: undefined })
    };

    app = mount(TodayReadingEntry, {
      target: document.body,
      props: { onNavigate, client }
    });
    flushSync();

    await wait(() => expect(document.body.textContent).toContain('每日推送未开启'));
    expect(document.querySelector('.tr-badge')?.textContent).toBe('未开启');
    expect(document.querySelector('.tr-start')).toBeNull();
    button('打开今日推送').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=daily');
  });
});

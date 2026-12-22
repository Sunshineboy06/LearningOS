import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { BookshelfDaily, BookshelfItem, BookshelfSettings } from '../../lib';
import DailyPushPanel from './DailyPushPanel.svelte';
import type { BookshelfClient } from './bookshelfClient';
import { PUSH_STATE_KEYS } from './pushState';

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 4000, interval: 20 });

function makeItem(id: string, overrides: Partial<BookshelfItem> = {}): BookshelfItem {
  return {
    namespace: 'reading',
    articleId: `article-${id}`,
    title: `推送文章 ${id}`,
    url: `https://example.com/${id}`,
    contentHash: `hash-${id}`,
    date: '2026-12-22',
    source: 'example.com',
    author: '作者甲',
    summary: `这是推送文章 ${id} 的摘要。`,
    minutes: 4,
    ...overrides
  };
}

function makeDaily(items: BookshelfItem[], overrides: Partial<BookshelfDaily> = {}): BookshelfDaily {
  return {
    date: '2026-12-22',
    items,
    errors: [],
    enabled: true,
    lastPushDate: '2026-12-22',
    ...overrides
  };
}

const defaultSettings: BookshelfSettings = {
  enabled: true,
  sources: ['https://example.com/a'],
  dailyLimit: 3
};

function makeClient(
  daily: BookshelfDaily,
  settings: BookshelfSettings,
  refreshImpl?: BookshelfClient['refresh'],
  setSettingsImpl?: BookshelfClient['setSettings']
) {
  return {
    getDaily: async () => daily,
    getSettings: async () => settings,
    refresh: refreshImpl ?? (async () => daily),
    setSettings: setSettingsImpl ?? (async (next: BookshelfSettings) => next)
  } satisfies BookshelfClient;
}

function button(label: string, root: ParentNode = document): HTMLButtonElement {
  const node = Array.from(root.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
}

function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function mountPanel(props: Record<string, unknown>) {
  app = mount(DailyPushPanel, {
    target: document.body,
    props: { onOpenArticle: vi.fn(), onOpenBrowser: vi.fn(), autoRefresh: false, ...props }
  });
  flushSync();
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

describe('DailyPushPanel', () => {
  it('renders pushed cards with source, summary and minutes, and wires 浏览器打开 / 精读 / 保存 / 不感兴趣', async () => {
    const itemA = makeItem('a', { title: '晨读文章 A', summary: '摘要 A', minutes: 5 });
    const itemB = makeItem('b', { title: '夜间文章 B', source: 'example.org' });
    const onOpenArticle = vi.fn();
    const onOpenBrowser = vi.fn();
    const client = makeClient(makeDaily([itemA, itemB]), defaultSettings);

    mountPanel({ onOpenArticle, onOpenBrowser, client });
    await wait(() => expect(body()).toContain('晨读文章 A'));

    const panelText = document.querySelector('[data-reading-section="daily"]')?.textContent ?? '';
    expect(panelText).toContain('example.com');
    expect(panelText).toContain('摘要 A');
    expect(panelText).toContain('约 5 分钟');
    expect(panelText).toContain('已保存到本机，可离线精读');

    const firstCard = () => document.querySelectorAll('.push-card')[0] as HTMLElement;
    (firstCard().querySelector('.push-start') as HTMLButtonElement).click();
    expect(onOpenBrowser).toHaveBeenCalledWith(itemA);
    expect(onOpenArticle).not.toHaveBeenCalled();
    (firstCard().querySelector('.push-reader') as HTMLButtonElement).click();
    expect(onOpenArticle).toHaveBeenCalledWith('article-a');

    const saveBtn = firstCard().querySelector('.push-save') as HTMLButtonElement;
    expect(saveBtn.getAttribute('aria-pressed')).toBe('false');
    saveBtn.click();
    flushSync();
    expect(firstCard().querySelector('.push-save')?.textContent).toContain('已保存');
    expect(firstCard().querySelector('.push-save')?.getAttribute('aria-pressed')).toBe('true');
    const saved = JSON.parse(localStorage.getItem(PUSH_STATE_KEYS.saved) ?? '[]') as string[];
    expect(saved).toContain('hash-a');

    (firstCard().querySelector('.push-save') as HTMLButtonElement).click();
    flushSync();
    expect(firstCard().querySelector('.push-save')?.getAttribute('aria-pressed')).toBe('false');
    expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEYS.saved) ?? '[]')).not.toContain('hash-a');

    (firstCard().querySelector('.push-dismiss') as HTMLButtonElement).click();
    flushSync();
    expect(document.querySelectorAll('.push-card').length).toBe(1);
    expect(document.querySelector('.dismiss-undo')?.textContent).toContain('已隐藏《晨读文章 A》');
    expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEYS.dismissed) ?? '[]')).toContain('hash-a');

    button('撤销').click();
    flushSync();
    expect(document.querySelectorAll('.push-card').length).toBe(2);
    expect(JSON.parse(localStorage.getItem(PUSH_STATE_KEYS.dismissed) ?? '[]')).not.toContain('hash-a');
  });

  it('shows real refresh stage without a fake percentage and renders failure reasons while skipping broken sources', async () => {
    const itemA = makeItem('a', { title: '旧推送文章' });
    const itemB = makeItem('b', { title: '刷新后的新文章' });
    let resolveRefresh!: (daily: BookshelfDaily) => void;
    const pending = new Promise<BookshelfDaily>((resolve) => {
      resolveRefresh = resolve;
    });
    const refreshOptions: Array<{ force?: boolean; signal?: AbortSignal } | undefined> = [];
    const client: BookshelfClient = {
      getDaily: async () => makeDaily([itemA]),
      getSettings: async () => defaultSettings,
      refresh: async (options) => {
        refreshOptions.push(options);
        return pending;
      },
      setSettings: async (next) => next
    };

    mountPanel({ client });
    await wait(() => expect(body()).toContain('旧推送文章'));

    (document.querySelector('.daily-refresh') as HTMLButtonElement).click();
    flushSync();

    expect(refreshOptions).toEqual([{ force: true }]);
    expect(body()).toContain('正在读取 1 个来源并提取正文…');
    const progress = document.querySelector('[role="progressbar"]');
    expect(progress).toBeTruthy();
    expect(progress?.hasAttribute('aria-valuenow')).toBe(false);
    expect(progress?.getAttribute('aria-valuetext')).toContain('正在读取');
    expect(progress?.textContent ?? '').not.toContain('%');

    resolveRefresh(
      makeDaily([itemB], {
        errors: ['来源 1 无法读取或提取正文，请检查来源和网络权限']
      })
    );
    await wait(() => expect(body()).toContain('刷新后的新文章'));
    expect(body()).not.toContain('正在读取 1 个来源');
    expect(document.querySelector('.push-errors')?.textContent).toContain(
      '来源 1 无法读取或提取正文，请检查来源和网络权限'
    );
    expect(document.querySelector('[role="progressbar"]')).toBeNull();
    expect(body()).toContain('刷新完成，有 1 个来源失败并已跳过');
  });

  it('keeps locally stored push items readable when a refresh is rejected', async () => {
    const itemA = makeItem('a', { title: '离线仍可读的文章' });
    const onOpenArticle = vi.fn();
    const onOpenBrowser = vi.fn();
    const client = makeClient(
      makeDaily([itemA]),
      defaultSettings,
      async () => {
        throw new Error('网络不可用');
      }
    );

    mountPanel({ onOpenArticle, onOpenBrowser, client });
    await wait(() => expect(body()).toContain('离线仍可读的文章'));

    (document.querySelector('.daily-refresh') as HTMLButtonElement).click();
    await wait(() => expect(body()).toContain('网络不可用'));

    expect(document.querySelectorAll('.push-card').length).toBe(1);
    (document.querySelector('.push-start') as HTMLButtonElement).click();
    expect(onOpenBrowser).toHaveBeenCalledWith(itemA);
    (document.querySelector('.push-reader') as HTMLButtonElement).click();
    expect(onOpenArticle).toHaveBeenCalledWith('article-a');
  });

  it('asks for confirmation before deleting expired read pushes and supports snoozing', async () => {
    const expired = makeItem('old', { date: '2026-12-22', title: '昨天读过的推送' });
    let daily = makeDaily([], { expiredRead: [expired] });
    const deleteCalls: string[][] = [];
    const snoozeCalls: string[][] = [];
    const keepCalls: string[][] = [];
    const client: BookshelfClient = {
      getDaily: async () => daily,
      getSettings: async () => defaultSettings,
      refresh: async () => daily,
      setSettings: async (next) => next,
      confirmDeleteExpired: async (ids) => {
        deleteCalls.push(ids);
        daily = makeDaily([], { expiredRead: [] });
      },
      snoozeExpiredCleanup: async (ids) => {
        snoozeCalls.push(ids);
        daily = makeDaily([], { expiredRead: [] });
      },
      keepExpired: async (ids) => {
        keepCalls.push(ids);
        daily = makeDaily([], { expiredRead: [] });
      }
    };

    mountPanel({ client });
    await wait(() => expect(body()).toContain('有 1 篇读过的过期推送待确认删除'));
    expect(document.querySelector('.cleanup-list')?.textContent).toContain('昨天读过的推送');
    expect(document.querySelector('.cleanup-snooze')?.textContent).toContain('暂不删除');

    (document.querySelector('.cleanup-snooze') as HTMLButtonElement).click();
    await wait(() => expect(snoozeCalls).toEqual([['article-old']]));
    await wait(() => expect(document.querySelector('.cleanup-card')).toBeNull());
    expect(body()).toContain('最多保留 7 天');

    daily = makeDaily([], { expiredRead: [expired] });
    unmount(app!);
    app = null;
    document.body.innerHTML = '';
    mountPanel({ client });
    await wait(() => expect(document.querySelector('.cleanup-keep')).toBeTruthy());
    (document.querySelector('.cleanup-keep') as HTMLButtonElement).click();
    await wait(() => expect(keepCalls).toEqual([['article-old']]));
    await wait(() => expect(document.querySelector('.cleanup-card')).toBeNull());
    expect(body()).toContain('已永久保留 1 篇推送');

    daily = makeDaily([], { expiredRead: [expired] });
    unmount(app!);
    app = null;
    document.body.innerHTML = '';
    mountPanel({ client });
    await wait(() => expect(document.querySelector('.cleanup-delete')).toBeTruthy());
    (document.querySelector('.cleanup-delete') as HTMLButtonElement).click();
    await wait(() => expect(deleteCalls).toEqual([['article-old']]));
    await wait(() => expect(document.querySelector('.cleanup-card')).toBeNull());
    expect(body()).toContain('已删除 1 篇过期已读推送并释放空间');
  });

  it('checks today once on mount with refreshBookshelf() without force', async () => {
    const calls: Array<{ force?: boolean; signal?: AbortSignal } | undefined> = [];
    const client = makeClient(makeDaily([makeItem('a')]), defaultSettings, async (options) => {
      calls.push(options);
      return makeDaily([makeItem('a')]);
    });

    app = mount(DailyPushPanel, {
      target: document.body,
      props: { onOpenArticle: vi.fn(), client }
    });
    flushSync();
    await wait(() => expect(calls.length).toBe(1));
    expect(calls[0]).toBeUndefined();
  });

  it('saves settings (enabled / sources / dailyLimit), reports core validation errors, and closes daily push', async () => {
    const itemA = makeItem('a', { title: '设置测试文章' });
    let settings: BookshelfSettings = { ...defaultSettings };
    let daily = makeDaily([itemA]);
    const setSettingsCalls: BookshelfSettings[] = [];
    const client: BookshelfClient = {
      getDaily: async () => daily,
      getSettings: async () => settings,
      refresh: async () => daily,
      setSettings: async (next) => {
        setSettingsCalls.push(next);
        if (next.sources.some((source) => source.includes('?'))) {
          throw new Error('请使用不含查询参数的公开 HTTPS 正文链接');
        }
        settings = next;
        daily = { ...daily, enabled: next.enabled };
        return next;
      }
    };

    mountPanel({ client });
    await wait(() => expect(body()).toContain('设置测试文章'));

    button('推送设置').click();
    flushSync();
    const form = document.querySelector('#daily-push-settings') as HTMLFormElement;
    expect(form).toBeTruthy();
    expect((form.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(true);
    expect((form.querySelector('textarea') as HTMLTextAreaElement).value).toBe('https://example.com/a');

    setInput(form.querySelector('.limit-input') as HTMLInputElement, '5');
    setInput(form.querySelector('textarea') as HTMLTextAreaElement, 'https://example.com/a\nhttps://example.org/b?x=1');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() =>
      expect(document.querySelector('#daily-push-settings [role="alert"]')?.textContent).toContain(
        '请使用不含查询参数的公开 HTTPS 正文链接'
      )
    );
    expect(setSettingsCalls[0]).toEqual({
      enabled: true,
      sources: ['https://example.com/a', 'https://example.org/b?x=1'],
      dailyLimit: 5
    });

    const formAfterError = document.querySelector('#daily-push-settings') as HTMLFormElement;
    setInput(formAfterError.querySelector('textarea') as HTMLTextAreaElement, 'https://example.com/a\nhttps://example.org/b');
    formAfterError.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(body()).toContain('推送设置已保存'));
    expect(setSettingsCalls[1]).toEqual({
      enabled: true,
      sources: ['https://example.com/a', 'https://example.org/b'],
      dailyLimit: 5
    });
    expect(document.querySelector('#daily-push-settings')).toBeNull();

    (document.querySelector('.daily-close-push') as HTMLButtonElement).click();
    await wait(() => expect(document.querySelector('[data-reading-section="daily"]')?.textContent).toContain('每日推送已关闭'));
    expect(setSettingsCalls[2]).toEqual({
      enabled: false,
      sources: ['https://example.com/a', 'https://example.org/b'],
      dailyLimit: 5
    });
    expect(document.querySelector('.daily-enable-push')).toBeTruthy();
    expect(document.querySelector('.push-empty')?.textContent).toContain('开启并配置来源');
  });

  it('renders honest empty states for disabled push, missing sources, and no items today', async () => {
    const disabledClient = makeClient(
      makeDaily([], { enabled: false, lastPushDate: undefined }),
      { enabled: false, sources: [], dailyLimit: 3 }
    );
    mountPanel({ client: disabledClient });
    await wait(() => expect(body()).toContain('每日推送已关闭'));
    expect(body()).toContain('开启并配置来源');
    unmount(app!);
    app = null;
    document.body.innerHTML = '';

    const noSourcesClient = makeClient(makeDaily([], { enabled: true }), {
      enabled: true,
      sources: [],
      dailyLimit: 3
    });
    mountPanel({ client: noSourcesClient });
    await wait(() => expect(body()).toContain('还没有配置推送来源'));
    button('打开推送设置').click();
    flushSync();
    expect(document.querySelector('#daily-push-settings')).toBeTruthy();
    unmount(app!);
    app = null;
    document.body.innerHTML = '';

    let refreshCount = 0;
    const noItemsClient = makeClient(
      makeDaily([], { enabled: true }),
      { enabled: true, sources: ['https://example.com/a'], dailyLimit: 2 },
      async () => {
        refreshCount += 1;
        return makeDaily([], { enabled: true });
      }
    );
    mountPanel({ client: noItemsClient });
    await wait(() => expect(body()).toContain('今天还没有推送'));
    expect(body()).toContain('每天最多推送 2 篇');
    button('立即刷新', document.querySelector('.push-empty') as ParentNode).click();
    await wait(() => expect(refreshCount).toBe(1));
  });

  it('restores saved and dismissed push preferences from localStorage across mounts', async () => {
    const itemA = makeItem('a', { title: '已保存的文章' });
    const itemB = makeItem('b', { title: '已忽略的文章' });
    localStorage.setItem(PUSH_STATE_KEYS.saved, JSON.stringify(['hash-a']));
    localStorage.setItem(PUSH_STATE_KEYS.dismissed, JSON.stringify(['hash-b']));
    const client = makeClient(makeDaily([itemA, itemB]), defaultSettings);

    mountPanel({ client });
    await wait(() => expect(document.querySelectorAll('.push-card').length).toBe(1));
    expect(body()).toContain('已保存的文章');
    expect(body()).not.toContain('已忽略的文章');
    const saveBtn = document.querySelector('.push-save') as HTMLButtonElement;
    expect(saveBtn.getAttribute('aria-pressed')).toBe('true');
    expect(saveBtn.textContent).toContain('已保存');
  });

  it('reports a refresh error when push is disabled and the refresh button is clicked', async () => {
    const client = makeClient(makeDaily([], { enabled: false }), {
      enabled: false,
      sources: [],
      dailyLimit: 3
    });
    mountPanel({ client });
    await wait(() => expect(body()).toContain('每日推送已关闭'));
    (document.querySelector('.daily-refresh') as HTMLButtonElement).click();
    flushSync();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('每日推送已关闭，请先在推送设置中开启');
  });
});

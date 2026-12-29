import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IcePageContext, IceUiEffect } from '../../../lib';
import { parseHash, routeToHash } from '../../navigation';
import {
  createIceEffectQueue,
  executeIceEffect,
  resolveIceNavigate,
  type IceEffectAdapter,
  type ResolvedIceNavigation
} from './effectQueue';
import type { IceActionOutcome, IceAuthorizationRequest } from './types';

function baseContext(overrides: Partial<IcePageContext> = {}): IcePageContext {
  return {
    route: '#/today',
    page: 'today',
    title: '今天',
    availablePageActions: ['open_shelf', 'open_companion'],
    ...overrides
  };
}

interface FakeAdapter extends IceEffectAdapter {
  navigated: string[];
  performed: Array<{ type: string; target: string; params: Record<string, unknown> }>;
  toasts: string[];
  authRequests: IceAuthorizationRequest[];
  setContext: (context: IcePageContext) => void;
}

function makeAdapter(initial: IcePageContext = baseContext()): FakeAdapter {
  let context = initial;
  const adapter: FakeAdapter = {
    navigated: [],
    performed: [],
    toasts: [],
    authRequests: [],
    setContext(next) {
      context = next;
    },
    async navigate(hashPath: string, _navigation?: ResolvedIceNavigation) {
      adapter.navigated.push(hashPath);
    },
    getContext: () => context,
    isRouteVisible: () => true,
    perform(type, target, params): IceActionOutcome {
      adapter.performed.push({ type, target, params });
      return { ok: true, visible: true };
    },
    toast(message) {
      adapter.toasts.push(message);
      return true;
    },
    async requestAuthorization(request) {
      adapter.authRequests.push(request);
      return { approved: true, scope: 'once' };
    }
  };
  return adapter;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('resolveIceNavigate semantic route table', () => {
  it('resolves every allowed semantic target with contract parameters', () => {
    expect(resolveIceNavigate({ type: 'navigate', target: 'today' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/', expectedPage: 'today' }
    });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'space', params: { spaceId: 'sp1' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/spaces/sp1', expectedPage: 'space', ids: { spaceId: 'sp1' } } });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'lesson', params: { lessonId: 'l1' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/lessons/l1', expectedPage: 'lesson', ids: { lessonId: 'l1' } } });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'article', params: { articleId: 'a1' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/read/a1', expectedPage: 'reader', ids: { articleId: 'a1' } } });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'exam', params: { examPlanId: 'e1' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/exam/e1', expectedPage: 'exam', ids: { examPlanId: 'e1' } } });
    expect(resolveIceNavigate({ type: 'navigate', target: 'review' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/review', expectedPage: 'review' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'words' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/words', expectedPage: 'words' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'footprints' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/footprints', expectedPage: 'footprints' }
    });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'english_coach' })
    ).toMatchObject({ ok: true, nav: { hashPath: '/english', expectedPage: 'coach' } });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'english_coach', params: { sessionId: 's1' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/english', params: { sessionId: 's1' } } });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'settings', params: { section: 'ai' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/settings?tab=ai', expectedPage: 'settings' } });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'search', params: { query: '极限 定义' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/search?q=%E6%9E%81%E9%99%90+%E5%AE%9A%E4%B9%89', expectedPage: 'search' } });
    expect(resolveIceNavigate({ type: 'navigate', target: 'search' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/search' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'import' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/import', expectedPage: 'import' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'reading' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/reading', expectedPage: 'reading' }
    });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'reading', params: { section: 'discover' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/reading?tab=discover', expectedPage: 'reading' } });
    expect(resolveIceNavigate({ type: 'navigate', target: 'courses' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/spaces', expectedPage: 'courses' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'exams' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/exam', expectedPage: 'exam' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'notifications' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/notifications', expectedPage: 'ice' }
    });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'notifications', params: { tab: 'tasks' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/notifications?tab=tasks', expectedPage: 'ice' } });
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'notifications', params: { tab: 'alerts' } })
    ).toMatchObject({ ok: true, nav: { hashPath: '/notifications', expectedPage: 'ice' } });
    expect(resolveIceNavigate({ type: 'navigate', target: 'ice_appearance' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/ice-appearance', expectedPage: 'ice' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'convert' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/convert', expectedPage: 'import' }
    });
    expect(resolveIceNavigate({ type: 'navigate', target: 'privacy' })).toMatchObject({
      ok: true,
      nav: { hashPath: '/privacy', expectedPage: 'settings' }
    });
  });

  it('rejects arbitrary URLs, unknown targets, extra params and invalid values', () => {
    const bad: Array<Pick<IceUiEffect, 'type' | 'target' | 'params'>> = [
      { type: 'navigate', target: 'https://evil.example' },
      { type: 'navigate', target: 'lesson' },
      { type: 'navigate', target: 'space', params: { spaceId: '../secret' } },
      { type: 'navigate', target: 'lesson', params: { lessonId: 'a/b' } },
      { type: 'navigate', target: 'article', params: { articleId: 'a?b=1' } },
      { type: 'navigate', target: 'today', params: { url: 'https://evil.example' } },
      { type: 'navigate', target: 'space', params: { spaceId: 's1', tab: 'notes' } },
      { type: 'navigate', target: 'space', params: { spaceId: 42 } },
      { type: 'navigate', target: 'settings', params: { section: 'https://bad.invalid' } },
      { type: 'navigate', target: 'settings' },
      { type: 'navigate', target: 'reading', params: { section: 'settings' } },
      { type: 'navigate', target: 'search', params: { query: 'x'.repeat(201) } },
      { type: 'navigate', target: 'search', params: { query: 'bad\u0007char' } },
      { type: 'navigate', target: 'english_coach', params: { sessionId: 'a b' } }
    ];
    for (const effect of bad) {
      const result = resolveIceNavigate(effect);
      expect(result.ok, JSON.stringify(effect)).toBe(false);
    }
  });
});

describe('effect executor receipts', () => {
  it('navigates, then verifies the real route/ids before reporting success', async () => {
    const adapter = makeAdapter();
    adapter.navigate = async (hashPath) => {
      adapter.navigated.push(hashPath);
      adapter.setContext(
        baseContext({
          route: '#/lessons/l1',
          page: 'lesson',
          title: '课堂',
          lessonId: 'l1'
        })
      );
    };
    const receipt = await executeIceEffect(
      { type: 'navigate', target: 'lesson', params: { lessonId: 'l1' }, waitFor: 'route_ready' },
      adapter
    );
    expect(receipt).toMatchObject({
      ok: true,
      visible: true,
      context: { route: '#/lessons/l1', page: 'lesson', lessonId: 'l1' }
    });
    expect(adapter.navigated).toEqual(['/lessons/l1']);
  });

  it('fails honestly when navigation does not reach the requested page or id', async () => {
    const adapter = makeAdapter();
    adapter.navigate = async (hashPath) => {
      adapter.navigated.push(hashPath);
      // Wrong page: the navigation did not happen.
    };
    const wrongPage = await executeIceEffect(
      { type: 'navigate', target: 'lesson', params: { lessonId: 'l1' } },
      adapter
    );
    expect(wrongPage).toMatchObject({ ok: false, message: '未到达目标页面' });

    adapter.setContext(
      baseContext({ route: '#/lessons/other', page: 'lesson', title: '课堂', lessonId: 'other' })
    );
    const wrongId = await executeIceEffect(
      { type: 'navigate', target: 'lesson', params: { lessonId: 'l1' } },
      adapter
    );
    expect(wrongId.ok).toBe(false);
  });

  it('accepts the English Coach alias page and fails when the route is not visible', async () => {
    const adapter = makeAdapter();
    adapter.navigate = async () => {
      adapter.setContext(baseContext({ route: '#/english', page: 'english', title: '英语训练' }));
    };
    expect(
      await executeIceEffect({ type: 'navigate', target: 'english_coach' }, adapter)
    ).toMatchObject({ ok: true, context: { page: 'english' } });

    adapter.isRouteVisible = () => false;
    adapter.navigate = async () => {
      adapter.setContext(baseContext({ route: '#/lessons/l1', page: 'lesson', title: '课堂', lessonId: 'l1' }));
    };
    const invisible = await executeIceEffect(
      { type: 'navigate', target: 'lesson', params: { lessonId: 'l1' }, waitFor: 'target_visible' },
      adapter
    );
    expect(invisible).toMatchObject({ ok: false, visible: false });
  });

  it('runs focus/highlight/scroll/open_panel only for declared semantic actions', async () => {
    const adapter = makeAdapter();
    for (const type of ['focus', 'highlight', 'scroll', 'open_panel'] as const) {
      const receipt = await executeIceEffect(
        { type, target: 'open_shelf', params: { note: 'x' }, waitFor: 'target_visible' },
        adapter
      );
      expect(receipt.ok).toBe(true);
      expect(receipt.visible).toBe(true);
    }
    expect(adapter.performed.map((item) => item.type)).toEqual([
      'focus',
      'highlight',
      'scroll',
      'open_panel'
    ]);
    expect(adapter.performed[0].params).toEqual({ note: 'x' });

    adapter.performed.length = 0;
    const undeclared = await executeIceEffect({ type: 'focus', target: 'body' }, adapter);
    expect(undeclared).toMatchObject({ ok: false, message: '当前页面没有这个动作' });
    expect(adapter.performed).toHaveLength(0);
  });

  it('turns action failures and invisible targets into failure receipts', async () => {
    const adapter = makeAdapter();
    adapter.perform = () => ({ ok: false, visible: false, message: '未找到目标' });
    expect(await executeIceEffect({ type: 'focus', target: 'open_shelf' }, adapter)).toMatchObject({
      ok: false,
      message: '未找到目标'
    });

    adapter.perform = () => ({ ok: true, visible: false });
    const invisible = await executeIceEffect(
      { type: 'highlight', target: 'open_shelf', waitFor: 'target_visible' },
      adapter
    );
    expect(invisible).toMatchObject({ ok: false, visible: false, message: '目标不可见' });

    adapter.perform = () => {
      throw new Error('boom');
    };
    expect(await executeIceEffect({ type: 'highlight', target: 'open_shelf' }, adapter)).toMatchObject({
      ok: false,
      message: 'boom'
    });
  });

  it('shows toast text and rejects empty toast messages', async () => {
    const adapter = makeAdapter();
    expect(
      await executeIceEffect({ type: 'toast', params: { message: '  已打开课堂  ' } }, adapter)
    ).toMatchObject({ ok: true, message: '已打开课堂' });
    expect(adapter.toasts).toEqual(['已打开课堂']);

    expect(await executeIceEffect({ type: 'toast', params: { message: '  ' } }, adapter)).toMatchObject({
      ok: false,
      message: '提示内容为空'
    });
    expect(adapter.toasts).toEqual(['已打开课堂']);
  });

  it('waits for a real authorization decision (once / session / denied)', async () => {
    const adapter = makeAdapter();
    let resolve!: (value: { approved: true; scope: 'once' | 'session' } | { approved: false; message?: string }) => void;
    adapter.requestAuthorization = (request) =>
      new Promise((done) => {
        adapter.authRequests.push(request);
        resolve = done;
      });

    const pending = executeIceEffect(
      {
        type: 'request_authorization',
        target: 'files.request_permission',
        stepLabel: '确认文件操作',
        params: {
          operation: 'create',
          path: '笔记.md',
          purpose: '保存笔记',
          preview: '正文',
          scope: 'session',
          content: '正文'
        }
      },
      adapter
    );
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.waitFor(() => expect(adapter.authRequests).toHaveLength(1));
    expect(settled).toBe(false);
    expect(adapter.authRequests[0]).toMatchObject({
      capability: 'files.request_permission',
      title: '确认文件操作',
      params: { path: '笔记.md', content: '正文' }
    });

    resolve({ approved: true, scope: 'session' });
    expect(await pending).toMatchObject({ ok: true, approved: true, scope: 'session' });

    // "once" is normalised; denial reports 已拒绝.
    adapter.requestAuthorization = async () => ({ approved: true, scope: 'once' });
    expect(
      await executeIceEffect(
        { type: 'request_authorization', target: 'notes.update', params: { spaceId: 's1' } },
        adapter
      )
    ).toMatchObject({ ok: true, approved: true, scope: 'once' });

    adapter.requestAuthorization = async () => ({ approved: false });
    expect(
      await executeIceEffect({ type: 'request_authorization', target: 'notes.update' }, adapter)
    ).toMatchObject({ ok: false, message: '已拒绝' });

    adapter.requestAuthorization = async () => ({ approved: false, message: '路径不安全' });
    expect(
      await executeIceEffect({ type: 'request_authorization', target: 'notes.update' }, adapter)
    ).toMatchObject({ ok: false, message: '路径不安全' });

    adapter.requestAuthorization = () => Promise.reject(new Error('card failed'));
    expect(
      await executeIceEffect({ type: 'request_authorization', target: 'notes.update' }, adapter)
    ).toMatchObject({ ok: false, message: '已拒绝' });
  });

  it('forwards a validated format choice from the authorization decision', async () => {
    const adapter = makeAdapter();
    adapter.requestAuthorization = async (request) => {
      adapter.authRequests.push(request);
      return { approved: true, scope: 'once', choice: 'pdf' };
    };
    const receipt = await executeIceEffect(
      { type: 'request_authorization', target: 'document.format', params: { kind: 'document-format' } },
      adapter
    );
    expect(receipt).toMatchObject({ ok: true, approved: true, scope: 'once', choice: 'pdf' });
    expect(adapter.authRequests.at(-1)).toMatchObject({ capability: 'document.format' });

    adapter.requestAuthorization = async () => ({ approved: true, scope: 'once', choice: 'bad choice!' });
    const sanitized = await executeIceEffect(
      { type: 'request_authorization', target: 'document.format' },
      adapter
    );
    expect(sanitized).toMatchObject({ ok: true, approved: true, scope: 'once' });
    expect(sanitized.choice).toBeUndefined();
  });

  it('cancels before start, during navigation or during authorization without reporting success', async () => {
    const adapter = makeAdapter();
    const aborted = new AbortController();
    aborted.abort();
    expect(
      await executeIceEffect({ type: 'toast', params: { message: 'x' } }, adapter, aborted.signal)
    ).toMatchObject({ ok: false, message: '已取消' });
    expect(adapter.toasts).toHaveLength(0);

    const navStop = new AbortController();
    adapter.navigate = () => new Promise<void>(() => {});
    const navPending = executeIceEffect(
      { type: 'navigate', target: 'today' },
      adapter,
      navStop.signal
    );
    navStop.abort();
    expect(await navPending).toMatchObject({ ok: false, message: '已取消' });

    const authStop = new AbortController();
    adapter.requestAuthorization = () => new Promise(() => {});
    const authPending = executeIceEffect(
      { type: 'request_authorization', target: 'notes.update' },
      adapter,
      authStop.signal
    );
    authStop.abort();
    expect(await authPending).toMatchObject({ ok: false, message: '已取消' });
  });

  it('never throws on malformed effects and rejects unsupported types', async () => {
    const adapter = makeAdapter();
    expect(await executeIceEffect(null as unknown as IceUiEffect, adapter)).toMatchObject({
      ok: false
    });
    expect(
      await executeIceEffect({ type: 'teleport' } as unknown as IceUiEffect, adapter)
    ).toMatchObject({ ok: false, message: '不支持的界面动作' });
  });

  it('compares search routes and queries via URLSearchParams normalization', async () => {
    const queries = ['极限 定义', 'a+b & c=d', 'C++ 50% ?=#', '中文 空格 + 加号 & 与'];
    for (const query of queries) {
      const resolution = resolveIceNavigate({
        type: 'navigate',
        target: 'search',
        params: { query }
      });
      expect(resolution.ok, query).toBe(true);
      if (!resolution.ok) continue;
      // App parseHash -> routeToHash rebuilds search queries with URLSearchParams (`+` spaces).
      const appHash = `#${routeToHash(parseHash(`#${resolution.nav.hashPath}`))}`;
      expect(appHash).toBe(`#${resolution.nav.hashPath}`);

      const adapter = makeAdapter();
      adapter.navigate = async () => {
        adapter.setContext(baseContext({ route: appHash, page: 'search', title: '全局检索' }));
      };
      const viaApp = await executeIceEffect(
        { type: 'navigate', target: 'search', params: { query } },
        adapter
      );
      expect(viaApp.ok, `URLSearchParams context for ${query}`).toBe(true);

      // A context encoded with encodeURIComponent (%20 spaces) still matches after normalization.
      const percentEncoded = `/search?q=${encodeURIComponent(query)}`;
      adapter.navigate = async () => {
        adapter.setContext(
          baseContext({ route: `#${percentEncoded}`, page: 'search', title: '全局检索' })
        );
      };
      const viaPercent = await executeIceEffect(
        { type: 'navigate', target: 'search', params: { query } },
        adapter
      );
      expect(viaPercent.ok, `%20 context for ${query}`).toBe(true);
    }

    // A literal '+' must survive; an unescaped '+' in the live route decodes as a space.
    const adapter = makeAdapter();
    adapter.navigate = async () => {
      adapter.setContext(baseContext({ route: '#/search?q=a%2Bb', page: 'search', title: '全局检索' }));
    };
    expect(
      await executeIceEffect({ type: 'navigate', target: 'search', params: { query: 'a+b' } }, adapter)
    ).toMatchObject({ ok: true });

    adapter.navigate = async () => {
      adapter.setContext(baseContext({ route: '#/search?q=a+b', page: 'search', title: '全局检索' }));
    };
    expect(
      await executeIceEffect({ type: 'navigate', target: 'search', params: { query: 'a+b' } }, adapter)
    ).toMatchObject({ ok: false, message: '未到达目标页面' });

    // A different decoded keyword is still rejected.
    adapter.navigate = async () => {
      adapter.setContext(baseContext({ route: '#/search?q=derivative', page: 'search', title: '全局检索' }));
    };
    expect(
      await executeIceEffect({ type: 'navigate', target: 'search', params: { query: '极限 定义' } }, adapter)
    ).toMatchObject({ ok: false, message: '未到达目标页面' });
  });

  it('normalizes paths and the reading daily default when comparing routes', async () => {
    const adapter = makeAdapter();
    adapter.navigate = async () => {
      adapter.setContext(baseContext({ route: '#/reading/?tab=daily', page: 'reading', title: '阅读' }));
    };
    expect(await executeIceEffect({ type: 'navigate', target: 'reading' }, adapter)).toMatchObject({
      ok: true
    });

    adapter.navigate = async () => {
      adapter.setContext(
        baseContext({ route: '#/reading?tab=discover', page: 'reading', title: '阅读', tab: 'discover' })
      );
    };
    expect(
      await executeIceEffect(
        { type: 'navigate', target: 'reading', params: { section: 'shelf' } },
        adapter
      )
    ).toMatchObject({ ok: false, message: '未到达目标页面' });
  });

  it('times out a stuck navigation, DOM verification or DOM action instead of locking the caller', async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter();
    adapter.navigate = () => new Promise<void>(() => {});
    const navPending = executeIceEffect({ type: 'navigate', target: 'today' }, adapter);
    let navReceipt: unknown = 'PENDING';
    void navPending.then((receipt) => {
      navReceipt = receipt;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(navReceipt).toMatchObject({ ok: false, message: '页面打开超时，请稍后重试' });

    adapter.navigate = async () => {
      adapter.setContext(
        baseContext({ route: '#/reading?tab=shelf', page: 'reading', title: '阅读', tab: 'shelf' })
      );
    };
    adapter.verifyTarget = () => new Promise(() => {});
    const verifyPending = executeIceEffect(
      { type: 'navigate', target: 'reading', params: { section: 'shelf' } },
      adapter
    );
    let verifyReceipt: unknown = 'PENDING';
    void verifyPending.then((receipt) => {
      verifyReceipt = receipt;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(verifyReceipt).toMatchObject({
      ok: false,
      visible: false,
      message: '目标页面验证超时'
    });

    adapter.verifyTarget = undefined;
    adapter.perform = () => new Promise(() => {});
    const domPending = executeIceEffect({ type: 'focus', target: 'open_shelf' }, adapter);
    let domReceipt: unknown = 'PENDING';
    void domPending.then((receipt) => {
      domReceipt = receipt;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(domReceipt).toMatchObject({ ok: false, message: '界面动作超时，请稍后重试' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never times out an authorization waiting for the user', async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter();
    adapter.requestAuthorization = () => new Promise(() => {});
    const pending = executeIceEffect(
      { type: 'request_authorization', target: 'notes.update' },
      adapter
    );
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(settled).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('runs the adapter DOM verification and fails honestly when it rejects', async () => {
    const adapter = makeAdapter();
    adapter.navigate = async () => {
      adapter.setContext(
        baseContext({ route: '#/reading?tab=shelf', page: 'reading', title: '阅读', tab: 'shelf' })
      );
    };
    adapter.verifyTarget = () => ({ ok: false, message: '阅读分区未切换' });
    const failed = await executeIceEffect(
      { type: 'navigate', target: 'reading', params: { section: 'shelf' } },
      adapter
    );
    expect(failed).toMatchObject({ ok: false, visible: false, message: '阅读分区未切换' });

    adapter.verifyTarget = () => true;
    expect(
      await executeIceEffect(
        { type: 'navigate', target: 'reading', params: { section: 'shelf' }, waitFor: 'target_visible' },
        adapter
      )
    ).toMatchObject({ ok: true, visible: true });
  });
});

describe('serial effect queue', () => {
  it('executes effects one at a time in order and tracks pending count', async () => {
    const adapter = makeAdapter();
    const log: string[] = [];
    const releases: Array<() => void> = [];
    adapter.navigate = async (hashPath: string) => {
      log.push(`start:${hashPath}`);
      await new Promise<void>((resolve) => releases.push(resolve));
      log.push(`end:${hashPath}`);
      adapter.setContext(
        baseContext({ route: '#/lessons/l1', page: 'lesson', title: '课堂', lessonId: 'l1' })
      );
    };
    adapter.perform = (type, target) => {
      log.push(`perform:${type}:${target}`);
      return { ok: true, visible: true };
    };

    const queue = createIceEffectQueue(adapter, {
      onStart: ({ index, effect }) => log.push(`queue-start:${index}:${effect.type}`),
      onFinish: ({ index, effect, receipt }) =>
        log.push(`queue-finish:${index}:${effect.type}:${receipt.ok ? 'ok' : 'fail'}`)
    });

    const first = queue.enqueue({ type: 'navigate', target: 'lesson', params: { lessonId: 'l1' } });
    const second = queue.enqueue({ type: 'focus', target: 'open_shelf' });
    const third = queue.enqueue({ type: 'toast', params: { message: '完成' } });
    expect(queue.pending()).toBe(3);

    await vi.waitFor(() => expect(releases).toHaveLength(1));
    expect(adapter.toasts).toEqual([]);
    expect(adapter.performed).toEqual([]);
    releases[0]();
    const firstReceipt = await first;
    expect(firstReceipt.ok).toBe(true);

    await vi.waitFor(() => expect(adapter.toasts).toEqual(['完成']));
    await queue.drain();
    expect(queue.pending()).toBe(0);
    expect((await second).ok).toBe(true);
    expect((await third).ok).toBe(true);

    expect(log).toEqual([
      'queue-start:1:navigate',
      'start:/lessons/l1',
      'end:/lessons/l1',
      'queue-finish:1:navigate:ok',
      'queue-start:2:focus',
      'perform:focus:open_shelf',
      'queue-finish:2:focus:ok',
      'queue-start:3:toast',
      'queue-finish:3:toast:ok'
    ]);
  });

  it('unblocks the serial queue after a stuck effect times out', async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter();
    adapter.navigate = () => new Promise<void>(() => {});
    const queue = createIceEffectQueue(adapter);
    const stuck = queue.enqueue({ type: 'navigate', target: 'today' });
    const next = queue.enqueue({ type: 'toast', params: { message: '继续' } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await stuck).toMatchObject({ ok: false, message: '页面打开超时，请稍后重试' });
    expect(await next).toMatchObject({ ok: true });
    expect(adapter.toasts).toEqual(['继续']);
    expect(queue.pending()).toBe(0);
    await queue.drain();
  });

  it('keeps later effects moving after a failure', async () => {
    const adapter = makeAdapter();
    const queue = createIceEffectQueue(adapter);
    const bad = queue.enqueue({ type: 'focus', target: 'not_declared' });
    const good = queue.enqueue({ type: 'toast', params: { message: '继续' } });
    expect((await bad).ok).toBe(false);
    expect((await good).ok).toBe(true);
    expect(adapter.toasts).toEqual(['继续']);
  });

  it('clears pending timeout guards after normal completion or cancellation', async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter();
    adapter.navigate = async () => {
      adapter.setContext(
        baseContext({ route: '#/lessons/l1', page: 'lesson', title: '课堂', lessonId: 'l1' })
      );
    };
    expect(
      await executeIceEffect(
        { type: 'navigate', target: 'lesson', params: { lessonId: 'l1' } },
        adapter
      )
    ).toMatchObject({ ok: true });
    expect(
      await executeIceEffect({ type: 'focus', target: 'open_shelf' }, adapter)
    ).toMatchObject({ ok: true });
    expect(vi.getTimerCount()).toBe(0);

    const stop = new AbortController();
    adapter.navigate = () => new Promise<void>(() => {});
    const pending = executeIceEffect({ type: 'navigate', target: 'today' }, adapter, stop.signal);
    stop.abort();
    expect(await pending).toMatchObject({ ok: false, message: '已取消' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves fine-grained settings sub-section deep links and rejects unknown sections', () => {
    for (const section of ['skin', 'theme', 'zoom', 'voice', 'companion', 'local-models', 'model-tiers', 'providers', 'budget', 'update']) {
      expect(
        resolveIceNavigate({ type: 'navigate', target: 'settings', params: { section } })
      ).toEqual({
        ok: true,
        nav: {
          target: 'settings',
          hashPath: `/settings?tab=${section}`,
          params: { section },
          expectedPage: 'settings',
          ids: {}
        }
      });
    }
    expect(
      resolveIceNavigate({ type: 'navigate', target: 'settings', params: { section: 'nonexistent-tab' } })
    ).toMatchObject({ ok: false, message: '设置分区无效' });
  });
});

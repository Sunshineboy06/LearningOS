import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import {
  getIcePageContext,
  setIcePageContext,
  type IceUiEffect,
  type IceUiReceipt
} from '../../../lib';
import HostHarness from './HostHarness.svelte';
import { registerCompanionPanel, isIceWorking, setIceWorking } from '../../companionHotkey';
import type { ResolvedIceNavigation } from './effectQueue';
import type { IceHostStepState } from './types';
import type { AppRoute } from './routes';

vi.mock('../../CompanionPanel.svelte', async () => {
  const stub = await import('./PanelStub.svelte');
  return { default: stub.default };
});

let app: ReturnType<typeof mount> | null = null;

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  flushSync();
}

async function waitForElement<T extends Element>(selector: string): Promise<T> {
  let found: T | null = null;
  await vi.waitFor(() => {
    flushSync();
    found = document.querySelector<T>(selector);
    expect(found, selector).toBeTruthy();
  });
  return found!;
}

type PanelModule = { default: typeof import('../../CompanionPanel.svelte')['default'] };

interface MountOptions {
  initialRoute: AppRoute;
  ignoreNavigation?: boolean;
  navigateDelayMs?: number;
  pending?: string;
  hideOrb?: boolean;
  keyboard?: boolean;
  loadPanel?: () => Promise<PanelModule>;
}

function mountHost(options: MountOptions) {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  let handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null = null;
  const steps: IceHostStepState[] = [];
  const navigated: string[] = [];
  const before: ResolvedIceNavigation[] = [];
  app = mount(HostHarness, {
    target: document.body,
    props: {
      initialRoute: options.initialRoute,
      ignoreNavigation: options.ignoreNavigation ?? false,
      navigateDelayMs: options.navigateDelayMs ?? 0,
      pending: options.pending,
      hideOrb: options.hideOrb ?? false,
      keyboard: options.keyboard ?? true,
      loadPanel: options.loadPanel,
      onNavigateSpy: (hashPath: string) => navigated.push(hashPath),
      onBeforeNavigateSpy: (navigation: ResolvedIceNavigation) => before.push(navigation),
      onStepSpy: (state: IceHostStepState) => steps.push({ ...state }),
      onHandlerSpy: (next: typeof handler) => {
        handler = next;
      }
    }
  });
  flushSync();
  return {
    getHandler: () => handler!,
    steps,
    navigated,
    before
  };
}

function pointer(type: string, init: Record<string, unknown>): Event {
  const Ctor: typeof PointerEvent | typeof MouseEvent =
    typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
  return new Ctor(type, { bubbles: true, ...init } as PointerEventInit);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // Reset the shared core context between tests.
  setIcePageContext({ page: 'ice', route: '#/ice', title: 'Ice' });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('root Ice host', () => {
  it('publishes the reader title and page so Ice knows the reading state', async () => {
    mountHost({ initialRoute: { name: 'read', id: 'a1', tab: 'chat' } });
    await settle();
    expect(getIcePageContext()).toMatchObject({
      page: 'reader',
      route: '#/read/a1',
      articleId: 'a1',
      articleTitle: '高等数学',
      pageNumber: 3,
      pageCount: 12
    });
    expect(getIcePageContext().availablePageActions).toEqual(
      expect.arrayContaining(['open_reader_chat', 'focus_reader_chat'])
    );
  });

  it('focuses the reader chat composer through a declared reader action', async () => {
    const host = mountHost({ initialRoute: { name: 'read', id: 'a1' } });
    await settle();
    const onCommand = (event: Event) => {
      if ((event as CustomEvent<{ action?: string }>).detail?.action !== 'focus') return;
      const input = document.createElement('textarea');
      input.id = 'reader-chat-input';
      document.body.appendChild(input);
    };
    window.addEventListener('ice-reader-chat-command', onCommand);
    try {
      const receipt = await host.getHandler()({
        type: 'focus',
        target: 'focus_reader_chat',
        stepLabel: '聚焦边读边问'
      });
      expect(receipt).toMatchObject({ ok: true, visible: true });
      expect(document.activeElement?.id).toBe('reader-chat-input');
    } finally {
      window.removeEventListener('ice-reader-chat-command', onCommand);
    }
  });

  it('declares the controlled web browser only on pages with a web materials panel and opens it', async () => {
    const host = mountHost({ initialRoute: { name: 'lesson', id: 'l1' } });
    await settle();
    expect(getIcePageContext().availablePageActions).toContain('study_browser');
    let opened = 0;
    const onCommand = (event: Event) => {
      if ((event as CustomEvent<{ action?: string }>).detail?.action !== 'open') return;
      opened += 1;
      const panel = document.createElement('section');
      panel.className = 'study-browser';
      document.body.appendChild(panel);
    };
    window.addEventListener('ice-study-browser-command', onCommand);
    try {
      const receipt = await host.getHandler()({
        type: 'open_panel',
        target: 'study_browser',
        stepLabel: '打开受控浏览器面板'
      });
      expect(receipt).toMatchObject({ ok: true, visible: true });
      expect(opened).toBe(1);
      expect(document.querySelector('.study-browser')).not.toBeNull();
    } finally {
      window.removeEventListener('ice-study-browser-command', onCommand);
    }
  });

  it('does not declare the controlled web browser on pages without a web materials panel', async () => {
    mountHost({ initialRoute: { name: 'today' } });
    await settle();
    expect(getIcePageContext().availablePageActions).not.toContain('study_browser');
  });

  it('lets Ice discover and operate every visible page control, including new dialogs', async () => {
    const host = mountHost({ initialRoute: { name: 'today' } });
    await settle();
    const main = document.querySelector('.main-area')!;
    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.textContent = '打开导入';
    let clicks = 0;
    openButton.addEventListener('click', () => {
      clicks += 1;
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      const confirm = document.createElement('button');
      confirm.type = 'button';
      confirm.textContent = '确认导入';
      confirm.addEventListener('click', () => confirm.setAttribute('data-clicked', '1'));
      dialog.appendChild(confirm);
      document.body.appendChild(dialog);
    });
    main.appendChild(openButton);
    const search = document.createElement('input');
    search.setAttribute('aria-label', '搜索资料');
    main.appendChild(search);

    window.dispatchEvent(new CustomEvent('ice-request-fresh-context'));
    await vi.waitFor(
      () => {
        flushSync();
        expect(getIcePageContext().controls?.some((control) => control.label === '打开导入')).toBe(true);
      },
      { timeout: 1500 }
    );
    const context = getIcePageContext();
    const openControl = context.controls!.find((control) => control.label === '打开导入')!;
    const searchControl = context.controls!.find((control) => control.label === '搜索资料')!;
    expect(context.availablePageActions).toEqual(
      expect.arrayContaining([openControl.target, searchControl.target])
    );
    expect(searchControl).toMatchObject({ role: 'input', label: '搜索资料' });

    const opened = await host.getHandler()({
      type: 'open_panel',
      target: openControl.target,
      stepLabel: '打开导入'
    });
    expect(opened.ok).toBe(true);
    expect(clicks).toBe(1);
    const confirmControl = opened.context?.controls?.find((control) => control.label === '确认导入');
    expect(confirmControl).toBeTruthy();
    expect(opened.context?.availablePageActions).toContain(confirmControl!.target);

    const confirmed = await host.getHandler()({
      type: 'open_panel',
      target: confirmControl!.target,
      stepLabel: '确认导入'
    });
    expect(confirmed.ok).toBe(true);
    expect(document.querySelector('[data-clicked="1"]')).toBeTruthy();

    const filled = await host.getHandler()({
      type: 'fill',
      target: searchControl.target,
      params: { target: searchControl.target, text: '高等数学' },
      stepLabel: '搜索资料'
    });
    expect(filled.ok).toBe(true);
    expect(search.value).toBe('高等数学');
  });

  it('settles a control click without the old 60ms idle wait', async () => {
    const host = mountHost({ initialRoute: { name: 'today' } });
    await settle();
    const main = document.querySelector('.main-area')!;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '轻量开关';
    let clicks = 0;
    button.addEventListener('click', () => {
      clicks += 1;
      button.setAttribute('data-toggled', '1');
    });
    main.appendChild(button);
    window.dispatchEvent(new CustomEvent('ice-request-fresh-context'));
    await vi.waitFor(() => {
      flushSync();
      expect(getIcePageContext().controls?.some((control) => control.label === '轻量开关')).toBe(true);
    });
    const control = getIcePageContext().controls!.find((item) => item.label === '轻量开关')!;

    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = host.getHandler()({
        type: 'open_panel',
        target: control.target,
        stepLabel: '轻量开关'
      });
      void pending.then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(20);
      expect(settled).toBe(true);
      const receipt = await pending;
      expect(receipt.ok).toBe(true);
      expect(clicks).toBe(1);
      expect(button.getAttribute('data-toggled')).toBe('1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('mounts a liquid-glass orb and publishes the reading page context', async () => {
    const host = mountHost({ initialRoute: { name: 'reading', tab: 'shelf' } });
    await settle();

    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]');
    expect(orb).toBeTruthy();
    expect(orb!.getAttribute('aria-expanded')).toBe('false');
    expect(orb!.getAttribute('aria-label')).toContain('Ice');
    expect(document.querySelector('[data-ice-coach]')).toBeFalsy();

    // Core's snapshot keeps the route path and stores the active tab separately.
    expect(getIcePageContext()).toMatchObject({
      route: '#/reading',
      page: 'reading',
      title: '阅读',
      tab: 'shelf'
    });
    expect(getIcePageContext().availablePageActions).toEqual(
      expect.arrayContaining([
        'open_daily_push',
        'open_shelf',
        'open_discover',
        'open_import',
        'open_ice'
      ])
    );
    expect(getIcePageContext().visibleItems).toEqual(expect.arrayContaining(['阅读', '我的书架']));
    expect(typeof host.getHandler()).toBe('function');
  });

  it('hides the duplicate orb on desktop while keeping UI effects available', async () => {
    const host = mountHost({
      initialRoute: { name: 'reading', tab: 'shelf' },
      hideOrb: true
    });
    await settle();

    expect(document.querySelector('[data-ice-orb]')).toBeFalsy();
    expect(document.querySelector('[data-ice-host]')).toBeTruthy();
    expect(typeof host.getHandler()).toBe('function');

    const receipt = await host.getHandler()({
      type: 'toast',
      params: { message: '桌面提示' },
      stepLabel: '提示'
    });
    await settle();
    expect(receipt.ok).toBe(true);
    expect(document.querySelector('.ice-toast')?.textContent).toBe('桌面提示');
  });

  it('expands the root panel on click, keeps it mounted across collapse and closes on Esc', async () => {
    mountHost({ initialRoute: { name: 'today' } });
    await settle();

    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    orb.click();
    flushSync();
    await waitForElement('[data-panel-stub]');
    expect(orb.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(true);
    expect(document.querySelector('[data-ice-panel]')!.getAttribute('aria-hidden')).toBeNull();
    expect(localStorage.getItem('lo.iceHost.expanded.v1')).toBe('1');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    flushSync();
    expect(orb.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-hidden')).toBe(true);
    expect(document.querySelector('[data-ice-panel]')!.getAttribute('aria-hidden')).toBe('true');
    // The panel stays mounted so the conversation / draft survives collapsing.
    expect(document.querySelector('[data-panel-stub]')).toBeTruthy();
    expect(localStorage.getItem('lo.iceHost.expanded.v1')).toBe('0');

    // The panel's own close button collapses too.
    orb.click();
    flushSync();
    const close = await waitForElement<HTMLButtonElement>('[data-panel-close]');
    close.click();
    flushSync();
    expect(orb.getAttribute('aria-expanded')).toBe('false');
  });

  it('hides both the Ice orb and any duplicate floating Coach entry on the English Coach route', async () => {
    mountHost({ initialRoute: { name: 'english' } });
    await settle();

    expect(document.querySelector('[data-ice-orb]')).toBeFalsy();
    expect(document.querySelector('[data-ice-coach]')).toBeFalsy();
    expect(getIcePageContext()).toMatchObject({
      route: '#/english',
      page: 'coach',
      title: '英语训练'
    });
  });

  it('remembers the draggable orb position and snaps it to the nearest edge', async () => {
    mountHost({ initialRoute: { name: 'today' } });
    await settle();

    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    const startTop = parseFloat(orb.style.top);
    orb.dispatchEvent(pointer('pointerdown', { clientX: 900, clientY: 100, button: 0, pointerType: 'mouse' }));
    orb.dispatchEvent(pointer('pointermove', { clientX: 300, clientY: 220, pointerType: 'mouse' }));
    orb.dispatchEvent(pointer('pointerup', { clientX: 300, clientY: 220, pointerType: 'mouse' }));
    flushSync();
    await settle();

    const stored = JSON.parse(localStorage.getItem('lo.iceHost.orbPos.v1') ?? 'null');
    expect(stored).toMatchObject({ side: 'left' });
    expect(stored.top).toBeCloseTo(Math.min(startTop + 120, window.innerHeight - 56 - 12), 0);
    expect(orb.classList.contains('is-left')).toBe(true);
    // A drag is not a click: the panel stayed closed.
    expect(orb.getAttribute('aria-expanded')).toBe('false');
  });

  it('reports open_ice failure when the lazy panel cannot load, then retries successfully', async () => {
    const stub = await import('./PanelStub.svelte');
    const loadPanel = vi
      .fn<() => Promise<PanelModule>>()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValue({ default: stub.default as unknown as PanelModule['default'] });
    const host = mountHost({ initialRoute: { name: 'today' }, loadPanel });
    await settle();

    const failed = await host.getHandler()({
      type: 'open_panel',
      target: 'open_ice',
      stepLabel: '打开 Ice 面板',
      waitFor: 'target_visible'
    });
    expect(failed).toMatchObject({ ok: false, visible: false, message: 'Ice 面板加载失败' });
    expect(loadPanel).toHaveBeenCalledTimes(1);
    flushSync();
    const state = document.querySelector('.ice-panel-state');
    expect(state?.textContent).toContain('Ice 面板加载失败');
    const retry = Array.from(state?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((b) =>
      b.textContent?.includes('重试')
    );
    expect(retry).toBeTruthy();

    retry!.click();
    flushSync();
    await waitForElement('[data-panel-stub]');
    expect(loadPanel).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(true);

    // Once loaded, another open_ice succeeds without re-importing the module.
    const reopened = await host.getHandler()({ type: 'open_panel', target: 'open_ice' });
    expect(reopened).toMatchObject({ ok: true, visible: true });
    expect(loadPanel).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight panel import across concurrent open requests', async () => {
    const stub = await import('./PanelStub.svelte');
    let resolveLoad!: (mod: PanelModule) => void;
    const loadPanel = vi.fn(
      () =>
        new Promise<PanelModule>((resolve) => {
          resolveLoad = resolve;
        })
    );
    const host = mountHost({ initialRoute: { name: 'today' }, loadPanel });
    await settle();

    // Clicking the orb starts loading; an open_ice effect arrives before it finishes.
    document.querySelector<HTMLButtonElement>('[data-ice-orb]')!.click();
    flushSync();
    expect(loadPanel).toHaveBeenCalledTimes(1);
    const pending = host.getHandler()({ type: 'open_panel', target: 'open_ice' });
    await settle();
    expect(loadPanel).toHaveBeenCalledTimes(1);

    resolveLoad({ default: stub.default as unknown as PanelModule['default'] });
    const receipt = await pending;
    expect(receipt).toMatchObject({ ok: true, visible: true });
    expect(loadPanel).toHaveBeenCalledTimes(1);
    flushSync();
    expect(document.querySelector('[data-panel-stub]')).toBeTruthy();
  });

  it('cancels open_ice without pretending the panel opened when aborted', async () => {
    let rejectLoad!: (error: Error) => void;
    const loadPanel = vi.fn(
      () =>
        new Promise<PanelModule>((_resolve, reject) => {
          rejectLoad = reject;
        })
    );
    const host = mountHost({ initialRoute: { name: 'today' }, loadPanel });
    await settle();
    const controller = new AbortController();
    const pending = host.getHandler()(
      { type: 'open_panel', target: 'open_ice' },
      controller.signal
    );
    await vi.waitFor(() => expect(loadPanel).toHaveBeenCalledTimes(1));
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, message: '已取消' });
    rejectLoad(new Error('aborted load'));
    await settle();
  });

  it('executes a navigate effect serially with a real receipt and step progress', async () => {
    const host = mountHost({ initialRoute: { name: 'today' } });
    await settle();
    const handler = host.getHandler();

    const navigate = handler({
      type: 'navigate',
      target: 'lesson',
      params: { lessonId: 'lesson-1' },
      stepLabel: '打开课堂',
      waitFor: 'route_ready'
    });
    await settle();
    const receipt = await navigate;
    expect(receipt).toMatchObject({
      ok: true,
      visible: true,
      context: { route: '#/lessons/lesson-1', page: 'lesson', lessonId: 'lesson-1', title: '课堂' }
    });
    expect(host.navigated).toEqual(['/lessons/lesson-1']);
    expect(getIcePageContext()).toMatchObject({
      route: '#/lessons/lesson-1',
      page: 'lesson',
      lessonId: 'lesson-1'
    });
    expect(host.steps.at(-1)).toMatchObject({
      phase: 'done',
      stepLabel: '打开课堂',
      stepIndex: 1,
      stepCount: 1
    });
    flushSync();
    expect(document.querySelector('[data-ice-step]')!.textContent).toContain('已完成 1 步');
    expect(document.querySelector('[data-ice-orb]')!.getAttribute('data-step-phase')).toBe('done');

    // A second step continues the step count.
    const toast = await handler({ type: 'toast', params: { message: '第二步完成' }, stepLabel: '提示' });
    expect(toast.ok).toBe(true);
    expect(host.steps.at(-1)).toMatchObject({ phase: 'done', stepIndex: 2, stepCount: 2 });
    flushSync();
    expect(document.querySelector('[data-ice-step]')!.textContent).toContain('已完成 2 步');
  });

  it('navigates to the Coach route and triggers the pre-navigation handoff hook', async () => {
    const host = mountHost({ initialRoute: { name: 'today' } });
    await settle();
    const handler = host.getHandler();

    const receipt = await handler({
      type: 'navigate',
      target: 'english_coach',
      params: { sessionId: 'sess-1' },
      stepLabel: '打开 Coach'
    });
    expect(receipt.ok).toBe(true);
    expect(host.before.at(-1)).toMatchObject({
      target: 'english_coach',
      hashPath: '/english',
      params: { sessionId: 'sess-1' }
    });
    expect(receipt.context).toMatchObject({ page: 'coach', route: '#/english' });
    flushSync();
    expect(document.querySelector('[data-ice-orb]')).toBeFalsy();
    expect(document.querySelector('[data-ice-coach]')).toBeFalsy();
  });

  it('does not trust the route context alone when the reading DOM tab did not switch', async () => {
    const host = mountHost({ initialRoute: { name: 'reading' } });
    await settle();
    const receipt = await host.getHandler()({
      type: 'navigate',
      target: 'reading',
      params: { section: 'shelf' },
      stepLabel: '打开书架',
      waitFor: 'route_ready'
    });
    expect(receipt).toMatchObject({ ok: false, visible: false, message: '阅读分区未切换' });
    expect(document.querySelector('[data-test-main]')!.getAttribute('data-route')).toBe('reading');
    expect(
      document.querySelector('[role="tab"][data-tab="daily"]')!.getAttribute('aria-selected')
    ).toBe('true');
  });

  it('does not pretend navigation succeeded when the page does not change', async () => {
    const host = mountHost({ initialRoute: { name: 'today' }, ignoreNavigation: true });
    await settle();
    const handler = host.getHandler();

    const receipt = await handler({
      type: 'navigate',
      target: 'lesson',
      params: { lessonId: 'lesson-1' },
      stepLabel: '打开课堂'
    });
    expect(receipt).toMatchObject({ ok: false, message: '未到达目标页面' });
    expect(host.navigated).toEqual(['/lessons/lesson-1']);
    expect(host.steps.at(-1)).toMatchObject({ phase: 'error', stepLabel: '打开课堂' });
    flushSync();
    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    expect(orb.getAttribute('data-step-phase')).toBe('error');
    const pill = document.querySelector<HTMLButtonElement>('[data-ice-step]')!;
    expect(pill.textContent).toContain('未完成');
    pill.click();
    flushSync();
    await waitForElement('[data-panel-stub]');
    expect(orb.getAttribute('aria-expanded')).toBe('true');
  });

  it('collapses the open panel while executing steps without losing the panel instance', async () => {
    const host = mountHost({ initialRoute: { name: 'today' } });
    await settle();
    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    orb.click();
    flushSync();
    await waitForElement('[data-panel-stub]');
    expect(orb.getAttribute('aria-expanded')).toBe('true');

    const receipt = await host.getHandler()({
      type: 'navigate',
      target: 'lesson',
      params: { lessonId: 'lesson-1' },
      stepLabel: '打开课堂'
    });
    expect(receipt.ok).toBe(true);
    flushSync();
    const panel = document.querySelector('[data-ice-panel]')!;
    expect(panel.classList.contains('is-open')).toBe(false);
    expect(panel.classList.contains('is-hidden')).toBe(true);
    expect(document.querySelector('[data-panel-stub]')).toBeTruthy();
    expect(orb.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the root panel and page companion mutually exclusive', async () => {
    mountHost({ initialRoute: { name: 'today' } });
    await settle();
    let companionOpen = true;
    const off = registerCompanionPanel({
      isOpen: () => companionOpen,
      setOpen: (next) => (companionOpen = next)
    });
    try {
      const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
      orb.click();
      flushSync();
      await waitForElement('[data-panel-stub]');
      expect(orb.getAttribute('aria-expanded')).toBe('true');
      expect(companionOpen).toBe(false);

      window.dispatchEvent(new CustomEvent('lo:companion-panel', { detail: { open: true } }));
      flushSync();
      expect(orb.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-hidden')).toBe(true);
    } finally {
      off();
    }
  });

  it('folds both chat surfaces while executing and stays folded afterwards', async () => {
    const host = mountHost({ initialRoute: { name: 'today' } });
    await settle();
    let companionOpen = false;
    const off = registerCompanionPanel({
      isOpen: () => companionOpen,
      setOpen: (next) => (companionOpen = next)
    });
    try {
      const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
      orb.click();
      flushSync();
      await waitForElement('[data-panel-stub]');
      expect(orb.getAttribute('aria-expanded')).toBe('true');
      companionOpen = true;

      const receipt = await host.getHandler()({
        type: 'navigate',
        target: 'lesson',
        params: { lessonId: 'lesson-1' },
        stepLabel: '打开课堂'
      });
      expect(receipt.ok).toBe(true);
      flushSync();
      expect(companionOpen).toBe(false);
      expect(orb.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-hidden')).toBe(true);
      expect(isIceWorking()).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      flushSync();
      expect(orb.getAttribute('aria-expanded')).toBe('false');
    } finally {
      off();
      setIceWorking(false);
    }
  });

  it('runs declared reading actions with real DOM receipts and rejects undeclared ones', async () => {
    const host = mountHost({ initialRoute: { name: 'reading' } });
    await settle();
    const handler = host.getHandler();

    const focus = await handler({
      type: 'focus',
      target: 'open_shelf',
      waitFor: 'target_visible'
    });
    expect(focus).toMatchObject({ ok: true, visible: true });
    expect(document.activeElement?.getAttribute('data-tab')).toBe('shelf');

    const highlight = await handler({ type: 'highlight', target: 'open_shelf' });
    expect(highlight.ok).toBe(true);

    const scroll = await handler({ type: 'scroll', target: 'open_shelf' });
    expect(scroll.ok).toBe(true);

    const open = await handler({
      type: 'open_panel',
      target: 'open_discover',
      waitFor: 'target_visible'
    });
    expect(open).toMatchObject({ ok: true, visible: true });
    flushSync();
    expect(document.querySelector('[data-test-main]')!.getAttribute('data-route-tab')).toBe('discover');
    expect(document.querySelector('[data-panel="discover"]')).toBeTruthy();
    expect(getIcePageContext()).toMatchObject({
      route: '#/reading',
      page: 'reading',
      tab: 'discover'
    });

    const undeclared = await handler({ type: 'focus', target: 'body' });
    expect(undeclared).toMatchObject({ ok: false, message: '当前页面没有这个动作' });
  });

  it('shows toast effects as plain text announcements', async () => {
    const host = mountHost({ initialRoute: { name: 'today' } });
    await settle();
    const receipt = await host.getHandler()({
      type: 'toast',
      params: { message: '已打开课堂' },
      stepLabel: '提示'
    });
    expect(receipt.ok).toBe(true);
    flushSync();
    expect(document.querySelector('.ice-toast')?.textContent).toBe('已打开课堂');

    const empty = await host.getHandler()({ type: 'toast', params: { message: '   ' } });
    expect(empty.ok).toBe(false);
  });

  it('waits for a real authorization card click (session / once / deny / Esc)', async () => {
    const host = mountHost({ initialRoute: { name: 'reading' } });
    await settle();
    const handler = host.getHandler();
    const request: IceUiEffect = {
      type: 'request_authorization',
      target: 'files.request_permission',
      stepLabel: '确认文件操作',
      params: {
        operation: 'create',
        path: '学习笔记.md',
        purpose: '保存笔记',
        preview: '第一行\n第二行',
        scope: 'session',
        content: '第一行\n第二行',
        diff: '新增文件'
      }
    };

    const sessionPending = handler(request);
    const layer = await waitForElement('[data-ice-auth]');
    expect(layer.textContent).toContain('确认文件操作');
    expect(layer.textContent).toContain('路径');
    expect(layer.textContent).toContain('学习笔记.md');
    expect(layer.textContent).toContain('第一行');
    expect(layer.textContent).toContain('新增文件');
    // The preview/content duplicate is shown once, as plain text.
    expect(layer.querySelectorAll('[data-auth-key="content"]').length).toBe(0);
    expect(layer.querySelectorAll('[data-auth-key="preview"]').length).toBe(1);
    expect(layer.querySelector('[data-auth-key="path"]')?.textContent).toContain('学习笔记.md');
    await settle();
    expect(getIcePageContext().pending).toContain('等待确认');

    let settled = false;
    void sessionPending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);

    const allowSession = Array.from(layer.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('允许本次会话')
    )!;
    allowSession.click();
    flushSync();
    expect(await sessionPending).toMatchObject({ ok: true, approved: true, scope: 'session' });
    expect(document.querySelector('[data-ice-auth]')).toBeFalsy();
    await settle();
    expect(getIcePageContext().pending).toBeUndefined();

    // "允许本次"
    const oncePending = handler(request);
    const onceLayer = await waitForElement('[data-ice-auth]');
    Array.from(onceLayer.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === '允许本次')!
      .click();
    expect(await oncePending).toMatchObject({ ok: true, approved: true, scope: 'once' });

    // 拒绝
    const deniedPending = handler(request);
    const deniedLayer = await waitForElement('[data-ice-auth]');
    Array.from(deniedLayer.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === '拒绝')!
      .click();
    expect(await deniedPending).toMatchObject({ ok: false, message: '已拒绝' });

    // Esc / close returns denied, never approved.
    const escPending = handler(request);
    const escLayer = await waitForElement('[data-ice-auth]');
    const card = escLayer.querySelector<HTMLElement>('.ice-auth-card')!;
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await escPending).toMatchObject({ ok: false, message: '已拒绝' });
    expect(document.querySelector('[data-ice-auth]')).toBeFalsy();
  });

  it('queues authorization requests and cancels pending cards on unmount', async () => {
    const host = mountHost({ initialRoute: { name: 'reading' } });
    await settle();
    const handler = host.getHandler();
    const request = (title: string): IceUiEffect => ({
      type: 'request_authorization',
      target: 'files.request_permission',
      stepLabel: title,
      params: { operation: 'create', path: 'note.md', purpose: '保存笔记', preview: '正文' }
    });

    const first = handler(request('第一次确认'));
    const second = handler(request('第二次确认'));
    const layer = await waitForElement('[data-ice-auth]');
    expect(layer.textContent).toContain('第一次确认');
    expect(layer.textContent).not.toContain('第二次确认');
    Array.from(layer.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.trim() === '允许本次')!
      .click();
    expect(await first).toMatchObject({ ok: true, approved: true, scope: 'once' });

    await vi.waitFor(() => {
      flushSync();
      expect(document.querySelector('[data-ice-auth]')?.textContent).toContain('第二次确认');
    });

    unmount(app!);
    app = null;
    expect(await second).toMatchObject({ ok: false, message: '已取消' });
  });

  it('shows the step label and progress ring while running, then a done ring', async () => {
    const host = mountHost({ initialRoute: { name: 'today' }, navigateDelayMs: 150 });
    await settle();
    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;

    const pending = host.getHandler()({
      type: 'navigate',
      target: 'lesson',
      params: { lessonId: 'lesson-1' },
      stepLabel: '打开课堂'
    });
    await vi.waitFor(() => {
      flushSync();
      expect(orb.getAttribute('data-step-phase')).toBe('running');
    });
    expect(orb.classList.contains('is-navigating')).toBe(true);
    expect(orb.getAttribute('aria-label')).toContain('第 1 步');
    expect(orb.getAttribute('aria-label')).toContain('打开课堂');
    expect(orb.querySelector('.ice-ring-spin')).toBeTruthy();
    const pill = document.querySelector('[data-ice-step]');
    expect(pill?.textContent).toContain('打开课堂');
    expect(pill?.textContent).toContain('1');

    const receipt = await pending;
    expect(receipt.ok).toBe(true);
    await settle();
    expect(orb.getAttribute('data-step-phase')).toBe('done');
    expect(orb.querySelector('.ice-ring-done')).toBeTruthy();
  });

  it('publishes the current text selection in the page context', async () => {
    mountHost({ initialRoute: { name: 'reading' } });
    await settle();
    const heading = document.querySelector('[data-test-main] h1')!;
    const range = document.createRange();
    range.selectNodeContents(heading);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await vi.waitFor(
      () => {
        flushSync();
        expect(getIcePageContext().selection).toBe('阅读');
      },
      { timeout: 1500 }
    );
  });

  it('reports pending operations from the page and refreshes on route changes', async () => {
    const host = mountHost({ initialRoute: { name: 'today' }, pending: '正在保存笔记' });
    await settle();
    expect(getIcePageContext().pending).toBe('正在保存笔记');

    await host.getHandler()({
      type: 'navigate',
      target: 'space',
      params: { spaceId: 'space-1' },
      stepLabel: '打开课程'
    });
    await settle();
    expect(getIcePageContext()).toMatchObject({
      route: '#/spaces/space-1',
      page: 'space',
      title: '课程详情',
      spaceId: 'space-1'
    });
    expect(getIcePageContext().pending).toBe('正在保存笔记');
  });

  it('passes the current page entity scope to the root Ice panel', async () => {
    mountHost({ initialRoute: { name: 'space-detail', id: 'space-1', tab: 'notes' } });
    await settle();
    document.querySelector<HTMLButtonElement>('[data-ice-orb]')!.click();
    flushSync();
    const spaceStub = await waitForElement('[data-panel-stub]');
    expect(spaceStub.getAttribute('data-space-id')).toBe('space-1');

    mountHost({ initialRoute: { name: 'lesson', id: 'lesson-1' } });
    await settle();
    document.querySelector<HTMLButtonElement>('[data-ice-orb]')!.click();
    flushSync();
    const lessonStub = await waitForElement('[data-panel-stub]');
    expect(lessonStub.getAttribute('data-lesson-id')).toBe('lesson-1');
  });

  it('does not trigger getComputedStyle reflows on background DOM mutations or scroll events (C-01)', async () => {
    mountHost({ initialRoute: { name: 'reading', tab: 'daily' } });
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 90));
    flushSync();

    const styleSpy = vi.spyOn(window, 'getComputedStyle');
    const main = document.querySelector('.main-area')!;
    for (let i = 0; i < 6; i++) {
      const word = document.createElement('span');
      word.className = 'floating-word';
      word.style.opacity = '0.5';
      word.textContent = `word-${i}`;
      main.appendChild(word);
    }
    window.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => setTimeout(resolve, 220));
    expect(styleSpy).not.toHaveBeenCalled();
    styleSpy.mockRestore();
  });

  it('suppresses the floating orb when a page companion or reader chat sidebar is open (D-01)', async () => {
    mountHost({ initialRoute: { name: 'lesson', id: 'l1' } });
    await settle();
    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    expect(orb.hidden).toBe(false);

    window.dispatchEvent(new CustomEvent('lo:companion-panel', { detail: { open: true } }));
    flushSync();
    expect(orb.hidden).toBe(true);
    expect(orb.classList.contains('is-suppressed')).toBe(true);

    window.dispatchEvent(new CustomEvent('lo:companion-panel', { detail: { open: false } }));
    flushSync();
    expect(orb.hidden).toBe(false);

    mountHost({ initialRoute: { name: 'read', id: 'a1' } });
    await settle();
    const readerOrb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    expect(readerOrb.hidden).toBe(false);
    const readerChat = document.createElement('aside');
    readerChat.setAttribute('data-tour', 'reader-chat-panel');
    document.querySelector('.reader-page')!.appendChild(readerChat);
    window.dispatchEvent(new Event('ice-reader-context'));
    flushSync();
    expect(readerOrb.hidden).toBe(true);
    expect(readerOrb.classList.contains('is-suppressed')).toBe(true);
  });

  it('keeps the open Ice panel open for lightweight effects and only collapses on navigation or occlusion (D-07)', async () => {
    const host = mountHost({ initialRoute: { name: 'reading' } });
    await settle();
    const orb = document.querySelector<HTMLButtonElement>('[data-ice-orb]')!;
    orb.click();
    flushSync();
    await waitForElement('[data-panel-stub]');
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(true);

    // Lightweight toast does not close the panel.
    const toast = await host.getHandler()({
      type: 'toast',
      params: { message: '已同步' },
      stepLabel: '提示'
    });
    expect(toast.ok).toBe(true);
    flushSync();
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(true);

    // Non-overlapping highlight does not close the panel.
    const highlight = await host.getHandler()({
      type: 'highlight',
      target: 'open_shelf',
      stepLabel: '高亮书架'
    });
    expect(highlight.ok).toBe(true);
    flushSync();
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(true);

    // Authorization keeps the panel open so the card renders inline.
    const authPending = host.getHandler()({
      type: 'request_authorization',
      target: 'files.request_permission',
      stepLabel: '确认操作',
      params: { operation: 'create', path: 'note.md' }
    });
    const authLayer = await waitForElement('[data-ice-auth]');
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(true);
    Array.from(authLayer.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === '拒绝')!
      .click();
    await authPending;
    flushSync();
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(true);

    // Occluded target collapses the panel.
    const panelEl = document.querySelector('[data-ice-panel]')!;
    const tabEl = document.querySelector('[data-tab="shelf"]')!;
    vi.spyOn(panelEl, 'getBoundingClientRect').mockReturnValue({
      left: 900, right: 1300, top: 200, bottom: 800, width: 400, height: 600, x: 900, y: 200, toJSON: () => ({})
    });
    vi.spyOn(tabEl, 'getBoundingClientRect').mockReturnValue({
      left: 950, right: 1050, top: 300, bottom: 340, width: 100, height: 40, x: 950, y: 300, toJSON: () => ({})
    });
    const occluded = await host.getHandler()({
      type: 'highlight',
      target: 'open_shelf',
      stepLabel: '高亮被遮挡目标'
    });
    expect(occluded.ok).toBe(true);
    flushSync();
    expect(document.querySelector('[data-ice-panel]')!.classList.contains('is-open')).toBe(false);
  });
});

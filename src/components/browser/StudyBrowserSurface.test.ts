import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import StudyBrowserSurface from './StudyBrowserSurface.svelte';
import { notifyTourVisible } from '../tour/tour-events';
import type { StudyBrowserStateEvent, StudyBrowserSurfaceKey } from '../../lib';

const mocks = vi.hoisted(() => ({
  open: vi.fn(async () => {}),
  setBounds: vi.fn(async () => {}),
  setVisible: vi.fn(async () => {}),
  action: vi.fn(async () => {}),
  shellTarget: vi.fn<() => Promise<{ url: string; title: string } | null>>(async () => null),
  onState: vi.fn(async (cb: (state: StudyBrowserStateEvent) => void) => {
    mocks.stateCb = cb;
    return () => {};
  }),
  stateCb: null as ((state: StudyBrowserStateEvent) => void) | null,
  onOpen: vi.fn(async () => () => {}),
  extract: vi.fn(async () => {
    throw new Error('这个视频没有可用字幕（可在 B 站打开 CC 或 AI 字幕后再试）');
  }),
  summarize: vi.fn(async () => '## 核心要点\n- 测试'),
  save: vi.fn(async () => ({})),
  external: vi.fn(async () => {}),
  readingBrowser: vi.fn(async () => {})
}));

vi.mock('../../lib', async (original) => {
  const actual = await original<typeof import('../../lib')>();
  return {
    ...actual,
    isDesktopShell: () => true,
    browserSurfaceOpen: mocks.open,
    browserSurfaceSetBounds: mocks.setBounds,
    browserSurfaceSetVisible: mocks.setVisible,
    browserSurfaceAction: mocks.action,
    browserShellTarget: mocks.shellTarget,
    onBrowserSurfaceState: mocks.onState,
    onBrowserShellOpen: mocks.onOpen,
    openExternalLink: mocks.external,
    openReadingBrowser: mocks.readingBrowser,
    extractVideoTranscript: mocks.extract,
    summarizeVideoTranscript: mocks.summarize,
    saveVideoSummary: mocks.save
  };
});

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  mocks.stateCb = null;
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function mountSurface(props: {
  surface: StudyBrowserSurfaceKey;
  initialUrl?: string;
  visible?: boolean;
  onUrlChange?: (info: { url: string; title: string }) => void;
}) {
  app = mount(StudyBrowserSurface, { target: document.body, props });
  flushSync();
  await vi.waitFor(() => expect(mocks.stateCb).not.toBeNull());
}

function submitAddress(value: string) {
  const input = document.querySelector<HTMLInputElement>('.sb-address')!;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const form = document.querySelector<HTMLFormElement>('.sb-address-form')!;
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  flushSync();
}

describe('StudyBrowserSurface', () => {
  it('normalizes a typed address and navigates the pane surface', async () => {
    await mountSurface({ surface: 'pane' });
    expect(mocks.open).not.toHaveBeenCalled();

    submitAddress('www.bilibili.com/video/BV1xx411c7mD');
    await vi.waitFor(() =>
      expect(mocks.open).toHaveBeenCalledWith('pane', 'https://www.bilibili.com/video/BV1xx411c7mD')
    );
    await vi.waitFor(() => expect(document.querySelector('.sb-summarize')?.textContent).toContain('总结视频'));
  });

  it('rejects non-public addresses inline without calling the native surface', async () => {
    await mountSurface({ surface: 'pane' });
    submitAddress('http://127.0.0.1/secret');
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('仅支持打开公开网页链接'));
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it('syncs address bar and notifies the reader on surface state events', async () => {
    const onUrlChange = vi.fn();
    await mountSurface({ surface: 'pane', onUrlChange });

    mocks.stateCb!({
      surface: 'pane',
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      loading: false,
      title: '线性代数速成'
    });
    flushSync();

    expect(document.querySelector<HTMLInputElement>('.sb-address')!.value).toBe(
      'https://www.bilibili.com/video/BV1xx411c7mD'
    );
    expect(onUrlChange).toHaveBeenCalledWith({
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      title: '线性代数速成'
    });
  });

  it('opens the summary overlay, hides the native webview while covered, and shows extraction errors', async () => {
    await mountSurface({ surface: 'pane', initialUrl: 'https://www.bilibili.com/video/BV1xx411c7mD' });
    await vi.waitFor(() => expect(mocks.open).toHaveBeenCalled());

    const button = document.querySelector<HTMLButtonElement>('.sb-summarize')!;
    expect(button).not.toBeNull();
    button.click();
    flushSync();

    await vi.waitFor(() => expect(document.querySelector('.sb-summary')?.textContent).toContain('这个视频没有可用字幕'));
    expect(document.querySelector('.sb-host')?.classList.contains('is-covered')).toBe(true);
    expect(mocks.setVisible).toHaveBeenCalledWith('pane', false);

    const close = document.querySelector<HTMLButtonElement>('.sb-summary button[aria-label="关闭视频总结"]')!;
    close.click();
    flushSync();
    expect(document.querySelector('.sb-summary')).toBeNull();
    await vi.waitFor(() => expect(mocks.setVisible).toHaveBeenLastCalledWith('pane', true));
  });

  it('hides the native webview while a guided tour overlay is visible', async () => {
    await mountSurface({ surface: 'pane', initialUrl: 'https://www.bilibili.com/video/BV1xx411c7mD' });
    await vi.waitFor(() => expect(mocks.setVisible).toHaveBeenLastCalledWith('pane', true));
    notifyTourVisible(true);
    flushSync();
    await vi.waitFor(() => expect(mocks.setVisible).toHaveBeenLastCalledWith('pane', false));
    notifyTourVisible(false);
    flushSync();
    await vi.waitFor(() => expect(mocks.setVisible).toHaveBeenLastCalledWith('pane', true));
  });

  it('loads the initial target for the shell window surface', async () => {
    mocks.shellTarget.mockResolvedValueOnce({
      url: 'https://www.youtube.com/watch?v=abc123',
      title: '示例视频'
    });
    await mountSurface({ surface: 'window' });
    await vi.waitFor(() =>
      expect(mocks.open).toHaveBeenCalledWith('window', 'https://www.youtube.com/watch?v=abc123')
    );
    expect(mocks.onOpen).toHaveBeenCalled();
  });

  it('scales native bounds by the interface zoom for the pane surface', async () => {
    localStorage.setItem('lo.uiZoom', '1.25');
    const rect = { left: 0, top: 80, width: 400, height: 300, right: 400, bottom: 380, x: 0, y: 80, toJSON: () => ({}) } as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
    try {
      await mountSurface({ surface: 'pane' });
      await vi.waitFor(() => expect(mocks.setBounds).toHaveBeenCalledWith('pane', 0, 100, 500, 375));

      localStorage.setItem('lo.uiZoom', '1');
      window.dispatchEvent(new CustomEvent('lo:ui-zoom', { detail: { scale: 1 } }));
      await vi.waitFor(() => expect(mocks.setBounds).toHaveBeenLastCalledWith('pane', 0, 80, 400, 300));
    } finally {
      spy.mockRestore();
      localStorage.removeItem('lo.uiZoom');
    }
  });

  it('keeps the shell window bounds unscaled because that window never applies interface zoom', async () => {
    localStorage.setItem('lo.uiZoom', '1.25');
    const rect = { left: 0, top: 50, width: 400, height: 300, right: 400, bottom: 350, x: 0, y: 50, toJSON: () => ({}) } as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
    try {
      await mountSurface({ surface: 'window' });
      await vi.waitFor(() => expect(mocks.setBounds).toHaveBeenCalledWith('window', 0, 50, 400, 300));
    } finally {
      spy.mockRestore();
      localStorage.removeItem('lo.uiZoom');
    }
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MobileIceDrawerContent from './MobileIceDrawerContent.svelte';

vi.mock('../../../lib', async () => {
  const markdown = await vi.importActual<typeof import('../../../lib/markdown')>('../../../lib/markdown');
  const garble = await vi.importActual<typeof import('../../../lib/text-garble')>('../../../lib/text-garble');
  return {
    parseMarkdown: markdown.parseMarkdown,
    repairGarbledText: garble.repairGarbledText
  };
});

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  private callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  trigger() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

let app: ReturnType<typeof mount> | null = null;

afterEach(async () => {
  if (app) {
    await unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  FakeResizeObserver.instances = [];
  vi.unstubAllGlobals();
});

function mockListMetrics(list: HTMLElement, initial: { scrollHeight: number; clientHeight: number; scrollTop: number }) {
  const metrics = { ...initial };
  Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => metrics.scrollHeight });
  Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => metrics.clientHeight });
  Object.defineProperty(list, 'scrollTop', {
    configurable: true,
    get: () => metrics.scrollTop,
    set: (value: number) => {
      metrics.scrollTop = value;
    }
  });
  return metrics;
}

describe('Ice 对话列表在输入法升降时保持贴底', () => {
  it('处于底部时列表变矮会重新贴到底部，用户上翻查看历史时不被拉回', async () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    app = mount(MobileIceDrawerContent as never, {
      target: document.body,
      props: {
        messages: [
          { id: 'u1', role: 'user', content: '帮我理解这段话' },
          { id: 'a1', role: 'assistant', content: '先看句子主干，再看从句。' }
        ]
      }
    });
    flushSync();
    const list = document.querySelector<HTMLElement>('.ice-chat-list')!;
    expect(list).not.toBeNull();
    const observer = FakeResizeObserver.instances.at(-1)!;
    const metrics = mockListMetrics(list, { scrollHeight: 600, clientHeight: 300, scrollTop: 300 });

    list.dispatchEvent(new Event('scroll'));
    flushSync();
    metrics.clientHeight = 120;
    observer.trigger();
    expect(metrics.scrollTop).toBe(600);

    metrics.scrollTop = 150;
    list.dispatchEvent(new Event('scroll'));
    flushSync();
    metrics.clientHeight = 80;
    observer.trigger();
    expect(metrics.scrollTop).toBe(150);
  });
});

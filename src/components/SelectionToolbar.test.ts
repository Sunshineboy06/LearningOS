import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, createCapture: vi.fn() };
});

import SelectionToolbar from './SelectionToolbar.svelte';

let app: ReturnType<typeof mount> | null = null;

const anchorRect = { left: 40, right: 220, top: 120, bottom: 142 };

function render(props: Record<string, unknown> = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(SelectionToolbar, {
    target: document.body,
    props: {
      anchorRect,
      copied: false,
      onCopy: vi.fn(),
      ...props
    }
  });
  flushSync();
}

function button(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
}

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('SelectionToolbar 去练', () => {
  it('shows the 去练 button in non-course reading and calls onPractice', () => {
    const onPractice = vi.fn();
    const onTranslate = vi.fn();
    const onSpeak = vi.fn();
    render({
      onPractice,
      onTranslate,
      onSpeak,
      articleId: 'article-1',
      articleTitle: 'A Study Habit'
    });

    expect(button('翻译')).toBeTruthy();
    expect(button('朗读')).toBeTruthy();
    expect(button('去练')).toBeTruthy();
    expect(button('复制')).toBeTruthy();
    expect(button('摘录入库')).toBeTruthy();

    button('去练')!.click();
    flushSync();
    expect(onPractice).toHaveBeenCalledTimes(1);
    expect(onTranslate).not.toHaveBeenCalled();
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it('hides the 去练 button when no onPractice callback is provided', () => {
    render({
      onTranslate: vi.fn(),
      onSpeak: vi.fn(),
      articleId: 'article-1',
      articleTitle: 'A Study Habit'
    });

    expect(button('翻译')).toBeTruthy();
    expect(button('去练')).toBeUndefined();
  });
});

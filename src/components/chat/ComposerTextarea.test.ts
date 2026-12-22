import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ComposerTextarea from './ComposerTextarea.svelte';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
});

function mountComposer(props: Record<string, unknown>) {
  app = mount(ComposerTextarea, {
    target: document.body,
    props: {
      ariaLabel: '测试输入',
      value: '',
      ...props
    }
  });
  flushSync();
  return document.querySelector<HTMLTextAreaElement>('textarea')!;
}

function type(el: HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function press(el: HTMLTextAreaElement, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  flushSync();
  return event;
}

describe('ComposerTextarea', () => {
  it('submits on Enter, keeps Shift+Enter for a newline and leaves paste keys alone', () => {
    const onSubmit = vi.fn();
    const el = mountComposer({ onSubmit });
    type(el, '第一行');

    const shift = press(el, { key: 'Enter', shiftKey: true });
    expect(shift.defaultPrevented).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();

    const paste = press(el, { key: 'v', ctrlKey: true });
    expect(paste.defaultPrevented).toBe(false);

    const enter = press(el, { key: 'Enter' });
    expect(enter.defaultPrevented).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('never submits while composing with an input method or during the IME guard window', () => {
    const onSubmit = vi.fn();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const el = mountComposer({ onSubmit });

      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      press(el, { key: 'Enter' });
      expect(onSubmit).not.toHaveBeenCalled();

      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      now.mockReturnValue(1020);
      press(el, { key: 'Enter' });
      expect(onSubmit).not.toHaveBeenCalled();

      now.mockReturnValue(1080);
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      el.dispatchEvent(event);
      expect(onSubmit).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it('lets the user keep drafting while busy and never queues a send', () => {
    const onSubmit = vi.fn();
    const el = mountComposer({ onSubmit, busy: true });
    type(el, '下一句先写着');
    const enter = press(el, { key: 'Enter' });
    expect(enter.defaultPrevented).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(el.value).toBe('下一句先写着');
  });

  it('runs a custom keydown handler first and skips submit when it handles the key', () => {
    const onSubmit = vi.fn();
    const onKeydown = vi.fn((event: KeyboardEvent) => event.preventDefault());
    const el = mountComposer({ onSubmit, onKeydown });
    press(el, { key: 'Enter' });
    expect(onKeydown).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
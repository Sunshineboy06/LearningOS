import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import UpdateNotes from './UpdateNotes.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('UpdateNotes', () => {
  it('shows the grouped latest release notes and closes on confirmation', () => {
    const onClose = vi.fn();
    app = mount(UpdateNotes, { target: document.body, props: { onClose } });
    flushSync();

    const text = document.body.textContent ?? '';
    expect(text).toContain('更新说明 · 319.0.7');
    expect(text).toContain('Ice 个人管家、今日推送与沉浸背单词');
    expect(text).toContain('Ice 成为真正的个人学习管家');
    expect(text).toContain('背单词全屏沉浸学习');
    expect(text).toContain('性能与桌面 Ice');
    expect(text).toContain('语音输入快捷键改为 Ctrl+Alt+M');
    expect(document.querySelectorAll('.wn-sections .wn-section')).toHaveLength(6);

    document.querySelector<HTMLButtonElement>('.wn-foot [data-autofocus]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
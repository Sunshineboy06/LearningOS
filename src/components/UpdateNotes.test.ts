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
    expect(text).toContain('更新说明 · 319.1.1');
    expect(text).toContain('Ice 个人管家全面升级、记忆画像、3D 图示与体验整改');
    expect(text).toContain('Ice 个人管家：更快、更能干、可续接');
    expect(text).toContain('保存到本地…');
    expect(text).toContain('图示与文档生成');
    expect(text).toContain('英语 Coach 与语音');
    expect(text).toContain('取消所有自动弹出的功能导览');
    expect(document.querySelectorAll('.wn-sections .wn-section')).toHaveLength(6);

    document.querySelector<HTMLButtonElement>('.wn-foot [data-autofocus]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
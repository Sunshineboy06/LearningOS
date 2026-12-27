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
    expect(text).toContain('更新说明 · 319.1.4');
    expect(text).toContain('Ice 桌宠无级缩放、书架文件夹整理、新版 Ice 引导与首屏加载优化');
    expect(text).toContain('Ice 桌宠与入口');
    expect(text).toContain('Ice 可靠性与书架工具');
    expect(text).toContain('阅读书架与课程文件夹');
    expect(text).toContain('新版 Ice 引导与界面整理');
    expect(text).toContain('性能与稳定性');
    expect(document.querySelectorAll('.wn-sections .wn-section')).toHaveLength(5);
    // The full list stays collapsed so the summary and confirmation button fit without scrolling.
    const details = document.querySelector<HTMLDetailsElement>('details.wn-details');
    expect(details).toBeTruthy();
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toContain('查看完整更新内容');

    document.querySelector<HTMLButtonElement>('.wn-foot [data-autofocus]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
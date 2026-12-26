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
    expect(text).toContain('更新说明 · 319.1.3');
    expect(text).toContain('Ice 任务中心与桌宠换装、记忆中心重塑、发现订阅与性能优化');
    expect(text).toContain('Ice 任务与文档');
    expect(text).toContain('Ice 桌宠与形象');
    expect(text).toContain('足迹与记忆中心');
    expect(text).toContain('发现与今日推送');
    expect(text).toContain('性能与多空间体验');
    expect(text).toContain('桌面更新与学习浏览器');
    expect(document.querySelectorAll('.wn-sections .wn-section')).toHaveLength(6);
    // The full list stays collapsed so the summary and confirmation button fit without scrolling.
    const details = document.querySelector<HTMLDetailsElement>('details.wn-details');
    expect(details).toBeTruthy();
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toContain('查看完整更新内容');

    document.querySelector<HTMLButtonElement>('.wn-foot [data-autofocus]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
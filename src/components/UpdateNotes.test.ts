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
    expect(text).toContain('更新说明 · 319.1.2');
    expect(text).toContain('交互图解、全页拖放导入与阅读分栏升级');
    expect(text).toContain('交互图解与图示');
    expect(text).toContain('拖入文件与阅读分栏');
    expect(text).toContain('AI 服务与每日英文推送');
    expect(text).toContain('Ice 与文档');
    expect(text).toContain('保存到书架（未分类 / 英语资料）');
    expect(document.querySelectorAll('.wn-sections .wn-section')).toHaveLength(4);

    document.querySelector<HTMLButtonElement>('.wn-foot [data-autofocus]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
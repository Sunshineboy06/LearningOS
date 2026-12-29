import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import MobileSegmentedTabs from './MobileSegmentedTabs.svelte';

const ITEMS = [
  { key: 'course', label: '课程', icon: 'spaces' as const },
  { key: 'english', label: '英语', icon: 'english' as const },
  { key: 'personal', label: '个人', icon: 'bookmark' as const }
];

let app: ReturnType<typeof mount> | null = null;

function render(props: ComponentProps<typeof MobileSegmentedTabs>) {
  app = mount(MobileSegmentedTabs, { target: document.body, props });
  flushSync();
}

afterEach(async () => {
  if (app) await unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('MobileSegmentedTabs', () => {
  it('渲染统一分段胶囊、计数与滑块位置，并保留业务数据属性', () => {
    render({
      items: ITEMS,
      value: 'english',
      ariaLabel: '书架分类',
      dataKey: 'shelf-tab',
      counts: { course: 2, english: 1, personal: 0 },
      onSelect: vi.fn()
    });

    const tablist = document.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(tablist.getAttribute('aria-label')).toBe('书架分类');
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.m-seg-btn'));
    expect(buttons.map((button) => button.dataset.shelfTab)).toEqual([
      'course',
      'english',
      'personal'
    ]);
    expect(buttons[1].getAttribute('aria-selected')).toBe('true');
    expect(buttons[1].classList.contains('is-active')).toBe(true);
    expect(buttons[0].getAttribute('aria-selected')).toBe('false');
    expect(buttons[0].querySelector('.m-seg-count')?.textContent).toBe('2');
    expect(buttons[2].querySelector('.m-seg-count')?.classList.contains('is-zero')).toBe(true);

    const thumb = document.querySelector<HTMLElement>('.m-seg-thumb')!;
    expect(thumb.style.width).toBe('calc((100% - 8px) / 3)');
    expect(thumb.style.transform).toBe('translateX(100%)');
  });

  it('点击与方向键都通过 onSelect 回调切换', () => {
    const onSelect = vi.fn();
    render({ items: ITEMS, value: 'course', ariaLabel: '书架分类', onSelect });

    document.querySelectorAll<HTMLButtonElement>('.m-seg-btn')[2].click();
    expect(onSelect).toHaveBeenLastCalledWith('personal');

    const tablist = document.querySelector<HTMLElement>('[role="tablist"]')!;
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(onSelect).toHaveBeenLastCalledWith('english');
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(onSelect).toHaveBeenLastCalledWith('personal');
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(onSelect).toHaveBeenLastCalledWith('personal');
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(onSelect).toHaveBeenLastCalledWith('course');
  });

  it('设置类场景使用 group 与 aria-pressed 语义', () => {
    const onSelect = vi.fn();
    render({
      items: [
        { key: 'light', label: '浅色' },
        { key: 'dark', label: '深色' },
        { key: 'auto', label: '跟随系统' }
      ],
      value: 'auto',
      ariaLabel: '外观主题',
      role: 'group',
      onSelect
    });

    const group = document.querySelector<HTMLElement>('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('外观主题');
    expect(document.querySelectorAll('[role="tab"]').length).toBe(0);
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.m-seg-btn'));
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true'
    ]);
    buttons[0].click();
    expect(onSelect).toHaveBeenCalledWith('light');
  });
});

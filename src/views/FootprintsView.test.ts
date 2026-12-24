import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import FootprintsView from './FootprintsView.svelte';

let app: ReturnType<typeof mount> | null = null;

function mountTab(tab: 'insights' | 'memory' | 'timeline' | 'stats') {
  if (app) unmount(app);
  document.body.innerHTML = '';
  app = mount(FootprintsView, {
    target: document.body,
    props: {
      tab,
      onNavigate: vi.fn(),
      onOpenArticle: vi.fn(),
      onGoSettings: vi.fn()
    }
  });
  flushSync();
}

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('FootprintsView growth tabs', () => {
  it('shows a distinct heading and subtitle for insights, timeline and stats', async () => {
    mountTab('insights');
    expect(document.querySelector('h1')?.textContent).toContain('成长');

    mountTab('timeline');
    expect(document.querySelector('h1')?.textContent).toContain('时间线');
    expect(document.querySelector('.v-sub')?.textContent).toContain('按日期倒序记录');
    await vi.waitFor(() => expect(document.querySelector('[aria-label="筛选学习足迹"]')).not.toBeNull());

    mountTab('stats');
    expect(document.querySelector('h1')?.textContent).toContain('学习数据');
    await vi.waitFor(() => expect(document.querySelector('.more-data')).not.toBeNull());
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    const more = document.querySelector<HTMLDetailsElement>('.more-data')!;
    expect(more.open).toBe(false);
    expect(more.querySelector('summary')?.textContent).toContain('更多数据');
    // Weak points stay visible by default; trend and weekly report are folded under 更多数据.
    expect(document.body.textContent).toContain('各课程掌握度与薄弱点');
    expect(more.textContent).not.toContain('各课程掌握度与薄弱点');
    expect(more.textContent).toContain('每日学习与正确率趋势');
    expect(more.textContent).toContain('一键生成学习周报');

    mountTab('memory');
    expect(document.querySelector('h1')?.textContent).toContain('学习记忆');
    expect(document.querySelector('h2.mc-heading')).toBeNull();
  });
});

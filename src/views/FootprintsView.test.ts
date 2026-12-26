import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import FootprintsView from './FootprintsView.svelte';

let app: ReturnType<typeof mount> | null = null;

function mountTab(
  tab: 'questions' | 'notes' | 'insights' | 'memory' | 'timeline' | 'stats',
  extra: Record<string, unknown> = {}
) {
  if (app) unmount(app);
  document.body.innerHTML = '';
  app = mount(FootprintsView, {
    target: document.body,
    props: {
      tab,
      onNavigate: vi.fn(),
      onOpenArticle: vi.fn(),
      onGoSettings: vi.fn(),
      ...extra
    }
  });
  flushSync();
}

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('FootprintsView information architecture and growth chapters', () => {
  it('shows a distinct heading, subtitle and editorial chapter navigation across growth subviews', async () => {
    mountTab('insights');
    expect(document.querySelector('h1')?.textContent).toContain('成长');
    const nav = document.querySelector<HTMLElement>('[data-tour="footprints-growth"]');
    expect(nav).not.toBeNull();
    const links = Array.from(nav!.querySelectorAll<HTMLAnchorElement>('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '#/footprints?tab=insights',
      '#/footprints?tab=memory',
      '#/footprints?tab=timeline',
      '#/footprints?tab=stats'
    ]);
    // Editorial text links rather than boxed toolbar buttons
    expect(links.every((a) => !a.classList.contains('btn'))).toBe(true);
    expect(links[0].getAttribute('aria-current')).toBe('page');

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
    expect(document.body.textContent).toContain('各课程掌握度与薄弱点');
    expect(more.textContent).not.toContain('各课程掌握度与薄弱点');
    expect(more.textContent).toContain('每日学习与正确率趋势');
    expect(more.textContent).toContain('一键生成学习周报');

    mountTab('memory', { spaceId: 'sp1', memoryId: 'mem-1' });
    expect(document.querySelector('h1')?.textContent).toContain('学习记忆');
    expect(document.querySelector('h2.mc-heading')).toBeNull();
    expect(document.querySelector('[data-tour="footprints-memory"]')).not.toBeNull();
  });

  it('keeps questions and notes clean without showing the growth chapter bar', () => {
    mountTab('questions', { inquiryId: 'inq-1' });
    expect(document.querySelector('h1')?.textContent).toContain('我的所有问题');
    expect(document.querySelector('[data-tour="footprints-growth"]')).toBeNull();

    mountTab('notes');
    expect(document.querySelector('h1')?.textContent).toContain('知识库');
    expect(document.querySelector('[data-tour="footprints-growth"]')).toBeNull();

    mountTab('notes', { noteId: 'note-1', returnTo: '/exam/e1' });
    expect(document.querySelector('[data-tour="footprints-head"]')).toBeNull();
    expect(document.querySelector('[data-tour="footprints-growth"]')).toBeNull();
  });
});

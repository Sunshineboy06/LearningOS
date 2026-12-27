import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const mocks = vi.hoisted(() => ({
  listSpaces: vi.fn(),
  getSpaceStats: vi.fn(),
  actual: null as typeof import('../lib') | null
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  mocks.actual = actual;
  return { ...actual, listSpaces: mocks.listSpaces, getSpaceStats: mocks.getSpaceStats };
});

import SpacesView from './SpacesView.svelte';

let app: ReturnType<typeof mount> | null = null;

const text = () => document.body.textContent ?? '';

function button(root: ParentNode, label: string): HTMLButtonElement {
  const found = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!found) throw new Error('找不到按钮 ' + label);
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listSpaces.mockImplementation(
    (...args: Parameters<NonNullable<typeof mocks.actual>['listSpaces']>) =>
      mocks.actual!.listSpaces(...args)
  );
  mocks.getSpaceStats.mockImplementation(
    (...args: Parameters<NonNullable<typeof mocks.actual>['getSpaceStats']>) =>
      mocks.actual!.getSpaceStats(...args)
  );
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('SpacesView course cards and load failure', () => {
  it('shows start actions instead of zero metrics for an empty course while keeping the exam countdown', async () => {
    const space = await mocks.actual!.createSpace({
      name: '空课程',
      category: 'math',
      examDate: '2099-01-01'
    });
    const onOpenSpace = vi.fn();
    const onGoCards = vi.fn();
    app = mount(SpacesView, { target: document.body, props: { onOpenSpace, onGoCards } });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.space-card')).not.toBeNull());

    const card = Array.from(document.querySelectorAll('.space-card')).find((el) =>
      el.textContent?.includes('空课程')
    )!;
    expect(card.textContent).toContain('距考试');
    expect(card.textContent).not.toContain('待办任务');
    expect(card.textContent).not.toContain('到期闪卡');
    expect(card.textContent).not.toContain('未解错题');
    expect(card.textContent).not.toContain('更新于');

    button(card, '开始第一讲').click();
    expect(onOpenSpace).toHaveBeenCalledWith(space.id, 'lessons');
    button(card, '加第一份资料').click();
    expect(onOpenSpace).toHaveBeenCalledWith(space.id, 'materials');
  });

  it('shows one meaningful summary line for a started course instead of stacked metrics', async () => {
    const space = await mocks.actual!.createSpace({ name: '已有资料课', category: 'math' });
    await mocks.actual!.createArticle({
      title: '第一章讲义',
      kind: 'text',
      spaceId: space.id,
      blocks: [{ type: 'p', text: '极限的定义。' }]
    });
    app = mount(SpacesView, {
      target: document.body,
      props: { onOpenSpace: vi.fn(), onGoCards: vi.fn() }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.space-card')).not.toBeNull());

    const card = Array.from(document.querySelectorAll('.space-card')).find((el) =>
      el.textContent?.includes('已有资料课')
    )!;
    await vi.waitFor(() => expect(card.textContent).toContain('资料进度 0 / 1 份'));
    expect(card.querySelectorAll('.card-summary')).toHaveLength(1);
    expect(card.textContent).toContain('更新于');
    expect(card.textContent).not.toContain('待办任务');
  });

  it('shows a retryable error card instead of the first-course empty state when loading fails', async () => {
    await mocks.actual!.createSpace({ name: '重试后可见', category: 'math' });
    mocks.listSpaces.mockRejectedValueOnce(new Error('离线了'));
    app = mount(SpacesView, {
      target: document.body,
      props: { onOpenSpace: vi.fn(), onGoCards: vi.fn() }
    });
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('课程加载失败'));
    expect(text()).toContain('离线了');
    expect(text()).not.toContain('添加第一门课');

    button(document, '重试').click();
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('重试后可见'));
    expect(text()).not.toContain('课程加载失败');
  });
});

it('到期闪卡行动条进入全部课程复习', () => {
  const onGoCards = vi.fn();
  app = mount(SpacesView, {target:document.body, props:{onOpenSpace:vi.fn(),onGoCards,cardsDueTotal:7}});
  flushSync();
  button(document, '7 张闪卡到期').click();
  expect(onGoCards).toHaveBeenCalledWith();
});

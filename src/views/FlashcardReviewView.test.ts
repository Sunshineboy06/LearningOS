import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { Flashcard } from '../lib';

const mocks = vi.hoisted(() => ({
  dueFlashcards: vi.fn(),
  listFlashcards: vi.fn(),
  getFlashcard: vi.fn(),
  getSpace: vi.fn(),
  previewFlashcardIntervals: vi.fn(),
  reviewFlashcard: vi.fn()
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, ...mocks };
});

import FlashcardReviewView from './FlashcardReviewView.svelte';
import {
  initNavigation,
  resetNavigationForTests,
  resetNavigationMemoryForTests,
  syncNavigation
} from '../components/navigation';

function card(overrides: Partial<Flashcard> = {}): Flashcard {
  return {
    id: 'card-1',
    front: '什么是条件概率？',
    back: '**P(B|A)=P(AB)/P(A)**',
    spaceId: 'space-1',
    articleId: 'article-1',
    articleTitle: '概率论讲义',
    page: 2,
    sourceType: 'manual',
    tags: ['模拟'],
    createdAt: 1,
    updatedAt: 1,
    srs: {
      due: 10,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      state: 0
    },
    ...overrides
  };
}

let app: ReturnType<typeof mount> | null = null;

function mountView(props: Record<string, unknown> = {}) {
  if (app) unmount(app);
  document.body.innerHTML = '';
  app = mount(FlashcardReviewView, {
    target: document.body,
    props: {
      onOpenArticle: vi.fn(),
      onGoBack: vi.fn(),
      onReviewed: vi.fn(),
      ...props
    }
  });
  flushSync();
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function button(root: ParentNode, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button, a')].find((node) =>
    node.textContent?.includes(label)
  ) as HTMLButtonElement | undefined;
  if (!found) throw new Error(`找不到：${label}`);
  return found;
}

function text(): string {
  return document.body.textContent ?? '';
}

beforeEach(() => {
  vi.clearAllMocks();
  resetNavigationForTests();
  resetNavigationMemoryForTests();
  window.history.replaceState({}, '', '#/review?tab=cards');
  mocks.dueFlashcards.mockResolvedValue([card()]);
  mocks.listFlashcards.mockResolvedValue([card()]);
  mocks.getFlashcard.mockResolvedValue(undefined);
  mocks.getSpace.mockResolvedValue({ id: 'space-1', name: '概率论' });
  mocks.previewFlashcardIntervals.mockReturnValue({ 1: '1 分钟', 2: '6 分钟', 3: '2 天', 4: '4 天' });
  mocks.reviewFlashcard.mockImplementation(async (id: string) => card({ id }));
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  resetNavigationForTests();
  resetNavigationMemoryForTests();
});

describe('FlashcardReviewView', () => {
  it('shows the source and rating only after revealing, then completes in place', async () => {
    const onOpenArticle = vi.fn();
    const onReviewed = vi.fn();
    mountView({ onOpenArticle, onReviewed });

    await vi.waitFor(() => expect(text()).toContain('什么是条件概率？'));
    expect(text()).toContain('出自：概率论讲义 · 第 2 页');
    expect(text()).not.toContain('P(AB)/P(A)');
    expect(document.querySelector('.rating-grid')).toBeNull();
    click(button(document, '概率论讲义'));
    expect(onOpenArticle).toHaveBeenCalledWith('article-1', 2);

    click(button(document, '翻到背面'));
    expect(text()).toContain('P(AB)/P(A)');
    expect(document.querySelectorAll('.rate-btn')).toHaveLength(4);

    click(button(document, '良好'));
    await vi.waitFor(() => expect(mocks.reviewFlashcard).toHaveBeenCalledWith('card-1', 3));
    await vi.waitFor(() => expect(text()).toContain('本轮已完成，复习了 1 张知识闪卡'));
    expect(onReviewed).toHaveBeenCalled();
  });

  it('returns to Today after finishing when entered from Today', async () => {
    window.history.replaceState({}, '', '#/');
    initNavigation('#/');
    window.history.replaceState({}, '', '#/review?tab=cards');
    syncNavigation('#/review?tab=cards');
    const onGoBack = vi.fn();
    mountView({ onGoBack });

    await vi.waitFor(() => expect(text()).toContain('什么是条件概率？'));
    expect(button(document, '返回今天')).toBeTruthy();
    click(button(document, '返回今天'));
    expect(onGoBack).toHaveBeenCalledTimes(1);

    click(button(document, '翻到背面'));
    click(button(document, '良好'));
    await vi.waitFor(() => expect(text()).toContain('本轮已完成'));
    expect(text()).not.toContain('去课程');
    click(button(document, '回到今天'));
    expect(onGoBack).toHaveBeenCalledTimes(2);
  });

  it('filters due cards by course and keeps a path back to the course and all cards', async () => {
    mocks.dueFlashcards.mockResolvedValue([]);
    mocks.listFlashcards.mockResolvedValue([]);
    const onGoBack = vi.fn();
    mountView({ spaceId: 'space-1', onGoBack });

    await vi.waitFor(() => expect(mocks.dueFlashcards).toHaveBeenCalledWith(expect.any(Number), { spaceId: 'space-1' }));
    await vi.waitFor(() => expect(text()).toContain('这门课当前没有到期的知识闪卡'));
    expect(text()).toContain('概率论');
    expect(document.querySelector<HTMLAnchorElement>('a[href="#/review?tab=cards"]')).not.toBeNull();
    expect(document.querySelector<HTMLAnchorElement>('a[href^="#/spaces/space-1"]')).not.toBeNull();
    click(button(document, '返回'));
    expect(onGoBack).toHaveBeenCalled();
  });

  it('loads active cards globally, including cards without a course', async () => {
    mocks.dueFlashcards.mockResolvedValue([card({ id: 'unassigned', spaceId: undefined })]);
    mocks.listFlashcards.mockResolvedValue([card({ id: 'unassigned', spaceId: undefined })]);
    mountView();

    await vi.waitFor(() => expect(mocks.dueFlashcards).toHaveBeenCalledWith(expect.any(Number), {}));
    await vi.waitFor(() => expect(text()).toContain('包含各门课程以及未归属课程的到期知识闪卡'));
    await vi.waitFor(() => expect(text()).toContain('什么是条件概率？'));
  });

  it('opens a specified card even when it is not due, without pretending it is a due queue', async () => {
    const future = card({
      id: 'future-card',
      front: '尚未到期但可回看的卡片',
      srs: { ...card().srs, due: Date.now() + 86_400_000 }
    });
    mocks.getFlashcard.mockResolvedValue(future);
    mocks.listFlashcards.mockResolvedValue([card(), future]);
    mountView({ cardId: 'future-card', spaceId: 'space-1' });

    await vi.waitFor(() => expect(text()).toContain('尚未到期但可回看的卡片'));
    expect(mocks.getFlashcard).toHaveBeenCalledWith('future-card');
    expect(mocks.dueFlashcards).not.toHaveBeenCalled();
    expect(text()).toContain('正在查看指定闪卡（即使尚未到期也可以查看）');
    expect(document.querySelector('.due-counter')).toBeNull();
    expect(text()).toContain('指定查看');
    expect(text()).not.toContain('剩余');
  });

  it('shows an explicit message with a way back when the specified card is missing or deleted', async () => {
    const onGoBack = vi.fn();
    mocks.getFlashcard.mockResolvedValue(undefined);
    mountView({ cardId: 'gone-card', spaceId: 'space-1', onGoBack });

    await vi.waitFor(() => expect(text()).toContain('这张闪卡已删除或不存在'));
    expect(text()).toContain('查看全部到期闪卡');
    click(button(document, '返回上一页'));
    expect(onGoBack).toHaveBeenCalled();
    expect(text()).not.toContain('当前没有到期的知识闪卡');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    mocks.getFlashcard.mockResolvedValue(card({ id: 'deleted-card', deletedAt: 123 }));
    mountView({ cardId: 'deleted-card' });
    await vi.waitFor(() => expect(text()).toContain('这张闪卡已删除或不存在'));
  });
});

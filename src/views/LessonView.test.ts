import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import * as lib from '../lib';
import { db } from '../lib/db';
import LessonView from './LessonView.svelte';

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';

function button(label: string, root: ParentNode = document): HTMLButtonElement {
  const node = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node;
}

beforeEach(() => {
  localStorage.clear();
  if (typeof location !== 'undefined') location.hash = '';
});

afterEach(() => {
  vi.restoreAllMocks();
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('LessonView citations, material tabs and chat restoration', () => {
  it('tags current-lesson vs cross-course citations, opens the cited page, and restores after remount', async () => {
    const space = await lib.createSpace({ name: '高数课堂', category: 'math' });
    const otherSpace = await lib.createSpace({ name: '数学分析', category: 'math' });
    const material = await lib.createArticle(
      {
        title: '极限课件',
        kind: 'text',
        spaceId: space.id,
        blocks: [{ type: 'p', text: '第一页内容' }]
      },
      {
        pages: [
          { page: 1, text: '第一页内容', blocks: [{ type: 'p', text: '第一页内容' }] },
          { page: 2, text: '第二页：差商极限的定义。', blocks: [{ type: 'p', text: '第二页：差商极限的定义。' }] }
        ]
      }
    );
    const foreignMaterial = await lib.createArticle({
      title: '外课讲义',
      kind: 'text',
      spaceId: otherSpace.id,
      blocks: [{ type: 'p', text: '数学分析中的定义' }]
    });
    const lesson = await lib.createLesson({
      spaceId: space.id,
      title: '第 3 讲 极限',
      status: 'organized',
      articleIds: [material.id]
    });
    const sibling = await lib.createLesson({
      spaceId: space.id,
      title: '第 4 讲 连续',
      status: 'organized'
    });
    const session = await lib.createChatSession({
      spaceId: space.id,
      lessonId: lesson.id,
      title: '课堂对话',
      sourceMode: 'chat'
    });
    await db.chatMessages.add({
      id: 'u1',
      sessionId: session.id,
      role: 'user',
      content: '这里的第二个等号怎么来的？',
      createdAt: 1
    });
    await db.chatMessages.add({
      id: 'a1',
      sessionId: session.id,
      role: 'assistant',
      content: '第二个等号来自差商极限的定义。',
      citations: [
        { source: 'lesson_notes', lessonId: lesson.id, label: '第 3 讲 极限 · 课堂笔记', excerpt: '课堂内容' },
        { articleId: material.id, page: 2, label: '《极限课件》第 2 页', excerpt: '差商极限' },
        { source: 'lesson_notes', lessonId: sibling.id, label: '第 4 讲 连续 · 课堂笔记', excerpt: '连续定义' },
        { articleId: foreignMaterial.id, page: 1, label: '《外课讲义》第 1 页', excerpt: '外课定义' }
      ],
      createdAt: 2
    });

    const onOpenArticle = vi.fn();
    app = mount(LessonView, {
      target: document.body,
      props: {
        lessonId: lesson.id,
        onBack: vi.fn(),
        onOpenArticle,
        onGoSettings: vi.fn(),
        onNavigate: vi.fn()
      }
    });
    await vi.waitFor(() => expect(body()).toContain('第二个等号来自差商极限的定义'));

    const sources = Array.from(document.querySelectorAll<HTMLButtonElement>('.source'));
    expect(sources).toHaveLength(4);
    expect(sources[0].textContent).toContain('本讲');
    expect(sources[1].textContent).toContain('本讲课件');
    expect(sources[2].textContent).toContain('同课其他讲');
    expect(sources[3].textContent).toContain('跨课引用');

    // Clicking the current-material citation opens that tab on page 2 inside this lesson.
    sources[1].click();
    await vi.waitFor(() => expect(body()).toContain('第 2 / 2 页'));
    expect(body()).toContain('第二页：差商极限的定义');
    expect(body()).toContain('第 3 讲 极限');
    expect(document.querySelector('.mat-tab-name')?.textContent).toContain('极限课件');

    // Cross-course citations are read-only: opening them navigates away without editing this lesson.
    sources[3].click();
    expect(onOpenArticle).toHaveBeenCalledWith(foreignMaterial.id, 1);
    expect((await lib.getLesson(lesson.id))?.articleIds).toEqual([material.id]);

    // Selecting text inside the material feeds the companion context line.
    const textEl = document.querySelector<HTMLElement>('.mat-text')!;
    const anchor = textEl.querySelector('p') ?? textEl;
    vi.spyOn(window, 'getSelection').mockReturnValue({
      isCollapsed: false,
      anchorNode: anchor,
      toString: () => '差商极限的定义说明（选中追问）'
    } as unknown as Selection);
    textEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('选中「差商极限的定义说明（选中追问）」'));
    expect(document.querySelector('.ctx-line')?.textContent).toContain('第 2 页');

    // Tabs/pages are remembered, and remounting restores the same lesson, page and chat.
    const stored = JSON.parse(localStorage.getItem(`lo.lessonTabs.${lesson.id}`) ?? 'null');
    expect(stored?.pages?.[material.id]).toBe(2);
    unmount(app);
    app = null;
    document.body.innerHTML = '';
    app = mount(LessonView, {
      target: document.body,
      props: {
        lessonId: lesson.id,
        onBack: vi.fn(),
        onOpenArticle,
        onGoSettings: vi.fn(),
        onNavigate: vi.fn()
      }
    });
    await vi.waitFor(() => expect(body()).toContain('第二个等号来自差商极限的定义'));
    await vi.waitFor(() => expect(body()).toContain('第 2 / 2 页'));
    expect(body()).toContain('第 3 讲 极限');
  });

  it('shows a clear message when a referenced lesson no longer exists', async () => {
    app = mount(LessonView, {
      target: document.body,
      props: {
        lessonId: 'lesson-gone',
        onBack: vi.fn(),
        onOpenArticle: vi.fn(),
        onGoSettings: vi.fn(),
        onNavigate: vi.fn()
      }
    });
    await vi.waitFor(() => expect(body()).toContain('找不到这节课'));
    expect(button('返回课程')).toBeTruthy();
  });
});

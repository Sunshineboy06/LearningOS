import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  getNote: vi.fn(),
  getFlashcard: vi.fn(),
  getExamPlan: vi.fn(),
  listExamSheets: vi.fn(),
  listQuestions: vi.fn(),
  getArticle: vi.fn(),
  getLesson: vi.fn(),
  getEnglishCoachSession: vi.fn(),
  listStudyTasks: vi.fn()
}));
const coachHandoff = vi.hoisted(() => ({ openEnglishCoachHandoff: vi.fn() }));

vi.mock('../../lib', () => ({ ...api }));
vi.mock('../english/coach/handoff', () => ({ openEnglishCoachHandoff: coachHandoff.openEnglishCoachHandoff }));

import StudyResultCards from './StudyResultCards.svelte';

let app: ReturnType<typeof mount> | null = null;

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  flushSync();
};

function mountCards(props: Record<string, unknown>) {
  app = mount(StudyResultCards, { target: document.body, props });
  flushSync();
}

const button = (label: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => b.textContent?.replace(/\s+/g, ' ').trim() === label
  );

beforeEach(() => {
  vi.clearAllMocks();
  location.hash = '';
  document.body.innerHTML = '';
  api.getNote.mockResolvedValue(undefined);
  api.getFlashcard.mockResolvedValue(undefined);
  api.getExamPlan.mockResolvedValue(undefined);
  api.listExamSheets.mockResolvedValue([]);
  api.listQuestions.mockResolvedValue([]);
  api.getArticle.mockResolvedValue(undefined);
  api.getLesson.mockResolvedValue(undefined);
  api.getEnglishCoachSession.mockResolvedValue(undefined);
  api.listStudyTasks.mockResolvedValue([]);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('StudyResultCards', () => {
  it('renders persisted note, card, outline, practice and evidence results as plain text', () => {
    mountCards({
      results: [
        { kind: 'note', id: 'n1', label: '极限定义与推导' },
        { kind: 'card', id: 'c1', label: '差商极限' },
        { kind: 'outline', id: 'o1', label: '新版考点梳理' },
        { kind: 'practice', planId: 'p1', questionIds: ['q1', 'q2', 'q3'], label: '3 道极限证明题' },
        { kind: 'evidence', count: 2, label: '<script>alert(1)</script>查到 2 处' }
      ]
    });
    const text = document.body.textContent ?? '';
    expect(text).toContain('极限定义与推导');
    expect(text).toContain('差商极限');
    expect(text).toContain('新版考点梳理');
    expect(text).toContain('3 道极限证明题');
    expect(text).toContain('已存入题库');
    expect(text).toContain('<script>alert(1)</script>查到 2 处');
    expect(document.querySelector('script')).toBeNull();
    expect(button('打开笔记')).toBeTruthy();
    expect(button('打开闪卡')).toBeTruthy();
    expect(button('查看这版考点梳理')).toBeTruthy();
    expect(button('开始练习')).toBeTruthy();
  });

  it('ignores empty or malformed results instead of rendering a success card', () => {
    mountCards({
      results: [
        { kind: 'note', id: '', label: '假笔记' },
        { kind: 'practice', planId: 'p1', questionIds: [], label: '零道题' },
        { kind: 'practice', planId: '', questionIds: ['q1'], label: '无考试题组' }
      ]
    });
    expect(document.querySelector('.study-results')).toBeNull();
    expect(document.body.textContent).not.toContain('已存入题库');
    expect(document.body.textContent).not.toContain('假笔记');
  });

  it('deduplicates legacy examSheetId against an outline study result', () => {
    mountCards({
      results: [{ kind: 'outline', id: 'sheet-1', label: '新版考点梳理' }],
      examSheetId: 'sheet-1'
    });
    expect(Array.from(document.querySelectorAll('button')).filter((b) => b.textContent?.includes('考点梳理'))).toHaveLength(1);
    expect(document.body.textContent).toContain('新版考点梳理');
  });

  it('keeps legacy examSheetId openable when no matching study result exists', () => {
    const onOpenOutline = vi.fn();
    mountCards({ examSheetId: 'sheet-legacy-1', examPlanId: 'plan-1', onOpenOutline });
    expect(button('查看这版考点梳理')).toBeTruthy();
  });

  it('re-resolves a note before navigating and reports a deleted target', async () => {
    mountCards({ results: [{ kind: 'note', id: 'note-gone', label: '同名笔记' }] });
    button('打开笔记')!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-err')?.textContent).toContain('这条笔记已被删除或不存在'));
    expect(api.getNote).toHaveBeenCalledWith('note-gone');
    expect(location.hash).toBe('');

    if (app) unmount(app);
    document.body.innerHTML = '';
    api.getNote.mockResolvedValue({ id: 'note-ok', title: '同名笔记' });
    mountCards({ results: [{ kind: 'note', id: 'note-ok', label: '同名笔记' }] });
    button('打开笔记')!.click();
    await vi.waitFor(() => expect(location.hash).toBe('#/footprints?tab=notes&note=note-ok'));
  });

  it('re-resolves a flashcard and opens the exact card route', async () => {
    mountCards({ results: [{ kind: 'card', id: 'card-gone', label: '闪卡' }], spaceId: 'sp1' });
    button('打开闪卡')!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-err')?.textContent).toContain('这张闪卡已被删除或不存在'));
    expect(location.hash).toBe('');

    if (app) unmount(app);
    document.body.innerHTML = '';
    api.getFlashcard.mockResolvedValue({ id: 'card-ok', spaceId: 'sp2', front: '正面', deletedAt: undefined });
    mountCards({ results: [{ kind: 'card', id: 'card-ok', label: '闪卡' }], spaceId: 'sp1' });
    button('打开闪卡')!.click();
    await vi.waitFor(() => expect(location.hash).toBe('#/review?tab=cards&card=card-ok&space=sp2'));
  });

  it('verifies the exact outline version in the active exam before calling onOpenOutline', async () => {
    const onOpenOutline = vi.fn();
    mountCards({
      results: [{ kind: 'outline', id: 'sheet-gone', label: '旧版' }],
      examPlanId: 'plan-1',
      onOpenOutline
    });
    api.listExamSheets.mockResolvedValue([{ id: 'sheet-other', kind: 'outline', title: '同名新版' }]);
    button('查看这版考点梳理')!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-err')?.textContent).toContain('这版考点梳理已被删除或不存在'));
    expect(onOpenOutline).not.toHaveBeenCalled();

    api.listExamSheets.mockResolvedValue([{ id: 'sheet-gone', kind: 'outline' }]);
    button('查看这版考点梳理')!.click();
    await vi.waitFor(() => expect(onOpenOutline).toHaveBeenCalledWith('sheet-gone'));
  });

  it('opens only the returned question ids and reports a fully deleted practice group', async () => {
    const onOpenPractice = vi.fn();
    mountCards({
      results: [{ kind: 'practice', planId: 'plan-1', questionIds: ['q1', 'q2'], label: '2 道极限题' }],
      onOpenPractice
    });
    api.getExamPlan.mockResolvedValue({ id: 'plan-1', spaceIds: ['sp1'] });
    api.listQuestions.mockResolvedValue([
      { id: 'q1', prompt: '题一' },
      { id: 'q3', prompt: '题三' }
    ]);
    button('开始练习')!.click();
    await vi.waitFor(() => expect(onOpenPractice).toHaveBeenCalledWith({ planId: 'plan-1', questionIds: ['q1', 'q2'], label: '2 道极限题' }));

    onOpenPractice.mockClear();
    api.listQuestions.mockResolvedValue([{ id: 'q3', prompt: '题三' }]);
    button('开始练习')!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-err')?.textContent).toContain('这组题已从题库中删除'));
    expect(onOpenPractice).not.toHaveBeenCalled();

    api.getExamPlan.mockResolvedValue(undefined);
    button('开始练习')!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-err')?.textContent).toContain('对应的考试已被删除或不存在'));
  });

  it('verifies a Coach handoff session/material before opening it with a return route', async () => {
    mountCards({
      results: [
        {
          kind: 'coach_handoff',
          id: 's-en',
          sessionId: 's-en',
          taskId: 't-en',
          materialId: 'm-en',
          mode: 'translation',
          label: '转交英语精读：极限英文段'
        }
      ],
      spaceId: 'sp1',
      lessonId: 'l1',
      sessionId: 'chat-1'
    });
    expect(document.body.textContent).toContain('转交英语精读：极限英文段');
    expect(button('进入 Coach 任务')).toBeTruthy();

    button('进入 Coach 任务')!.click();
    await vi.waitFor(() =>
      expect(document.querySelector('.study-err')?.textContent).toContain('该英语 Coach 任务已删除或不可用')
    );
    expect(coachHandoff.openEnglishCoachHandoff).not.toHaveBeenCalled();

    api.getEnglishCoachSession.mockResolvedValue({
      session: { id: 's-en' },
      materials: [{ id: 'm-en' }]
    });
    button('进入 Coach 任务')!.click();
    await vi.waitFor(() => expect(coachHandoff.openEnglishCoachHandoff).toHaveBeenCalledTimes(1));
    expect(coachHandoff.openEnglishCoachHandoff).toHaveBeenCalledWith(
      expect.objectContaining({
        articleId: 'm-en',
        sessionId: 's-en',
        materialId: 'm-en',
        taskId: 't-en',
        mode: 'translation',
        returnTo: { hash: '#/lessons/l1?chat=chat-1', label: '← 返回课堂' }
      })
    );
  });

  it('verifies a study task against its course before opening the plan view', async () => {
    mountCards({
      results: [{ kind: 'study_task', id: 'task-1', spaceId: 'sp1', dueDate: '2099-01-02', label: '明天复习极限证明' }],
      spaceId: 'sp1'
    });
    expect(document.body.textContent).toContain('明天复习极限证明');
    expect(button('查看计划')).toBeTruthy();

    api.listStudyTasks.mockResolvedValue([{ id: 'other', spaceId: 'sp1' }]);
    button('查看计划')!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-err')?.textContent).toContain('这条学习任务已删除或不存在'));
    expect(location.hash).toBe('');

    api.listStudyTasks.mockResolvedValue([{ id: 'task-1', spaceId: 'sp1', title: '明天复习极限证明' }]);
    button('查看计划')!.click();
    await vi.waitFor(() => expect(location.hash).toBe('#/spaces/sp1?tab=plan'));
    expect(api.listStudyTasks).toHaveBeenCalledWith('sp1');
  });

  it('renders adjusted and cancelled study tasks honestly and only opens active verified tasks', async () => {
    const updated = {
      kind: 'study_task' as const,
      id: 'task-2',
      spaceId: 'sp1',
      dueDate: '2099-01-05',
      action: 'updated' as const,
      label: '已调整 · 2099-01-05 复习极限证明'
    };
    const cancelled = {
      kind: 'study_task' as const,
      id: 'task-2',
      spaceId: 'sp1',
      dueDate: '2099-01-05',
      action: 'cancelled' as const,
      label: '已取消 · 复习极限证明'
    };
    mountCards({ results: [updated, cancelled], spaceId: 'sp1' });
    expect(document.body.textContent).toContain('已调整 · 2099-01-05 复习极限证明');
    expect(document.body.textContent).toContain('已取消 · 复习极限证明');
    expect(document.body.textContent).toContain('已移入可恢复回收站');
    const openButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.study-open'));
    expect(openButtons).toHaveLength(1);
    expect(openButtons[0].textContent?.trim()).toBe('查看计划');

    api.listStudyTasks.mockResolvedValue([{ id: 'task-2', spaceId: 'sp1', dueDate: '2099-01-05' }]);
    openButtons[0].click();
    await vi.waitFor(() => expect(location.hash).toBe('#/spaces/sp1?tab=plan'));
  });

  it('opens verified note/article/lesson evidence refs and keeps web refs static', async () => {
    mountCards({
      results: [
        {
          kind: 'evidence',
          count: 3,
          label: '查到 3 条个人笔记',
          refs: [
            { kind: 'note', id: 'n1', label: '极限定义' },
            { kind: 'article', id: 'a1', label: '讲义', page: 2 },
            { kind: 'web_page', id: 'w1', label: 'example.org', source: 'https://example.org/notes' }
          ]
        }
      ]
    });
    expect(document.body.textContent).toContain('极限定义');
    expect(document.body.textContent).toContain('example.org');
    expect(button('example.org')).toBeUndefined();

    api.getNote.mockResolvedValue(undefined);
    button('极限定义')!.click();
    await vi.waitFor(() => expect(document.querySelector('.study-err')?.textContent).toContain('这条笔记已删除或不存在'));
    expect(location.hash).toBe('');

    api.getNote.mockResolvedValue({ id: 'n1', title: '极限定义' });
    button('极限定义')!.click();
    await vi.waitFor(() => expect(location.hash).toBe('#/footprints?tab=notes&note=n1'));
    expect(api.getNote).toHaveBeenCalledWith('n1');

    api.getArticle.mockResolvedValue({ id: 'a1', title: '讲义' });
    button('讲义')!.click();
    await vi.waitFor(() => expect(location.hash).toBe('#/read/a1?page=2'));
    expect(api.getArticle).toHaveBeenCalledWith('a1');
  });

  it('renders a local-only web excerpt preview without auto-saving and copies text on request', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const onAskExcerpt = vi.fn();
    mountCards({
      results: [
        {
          kind: 'web_excerpt',
          id: 'p1:b2',
          pageId: 'p1',
          handle: 'b2',
          domain: 'example.org',
          source: 'https://example.org/notes',
          text: 'Definition 1: 一致连续',
          label: '网页摘录预览 · example.org'
        }
      ],
      onAskExcerpt
    });
    expect(document.body.textContent).toContain('网页摘录');
    expect(document.body.textContent).toContain('仅本地预览，尚未写入笔记');
    expect(document.body.textContent).toContain('Definition 1: 一致连续');
    expect(document.body.textContent).toContain('https://example.org/notes');

    button('复制摘录')!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('Definition 1: 一致连续'));
    await vi.waitFor(() => expect(button('已复制')).toBeTruthy());

    button('让伴学存为笔记')!.click();
    expect(onAskExcerpt).toHaveBeenCalledWith(expect.objectContaining({ pageId: 'p1', handle: 'b2' }));
  });

  it('ignores malformed round-4 results instead of rendering success cards', () => {
    mountCards({
      results: [
        { kind: 'coach_handoff', id: 's1', sessionId: '', materialId: 'm1', mode: 'translation', label: '坏 Coach' },
        { kind: 'study_task', id: '', spaceId: 'sp1', label: '坏任务' },
        { kind: 'web_excerpt', id: 'p1:b1', pageId: 'p1', handle: 'b1', domain: 'example.org', source: 'https://example.org', text: '', label: '空摘录' }
      ]
    });
    expect(document.querySelector('.study-results')).toBeNull();
    expect(document.body.textContent).not.toContain('坏 Coach');
    expect(document.body.textContent).not.toContain('坏任务');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  getNote: vi.fn(),
  getFlashcard: vi.fn(),
  getExamPlan: vi.fn(),
  listExamSheets: vi.fn(),
  listQuestions: vi.fn()
}));

vi.mock('../../lib', () => ({ ...api }));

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
});

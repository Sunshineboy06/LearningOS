import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const mocks = vi.hoisted(() => ({
  getIceMemoryState: vi.fn(),
  listSpaces: vi.fn(),
  isMemoryEnabled: vi.fn(() => true),
  setMemoryEnabled: vi.fn(),
  onMemoryChanged: vi.fn(() => () => {}),
  consolidateIceMemory: vi.fn(),
  confirmIceMemory: vi.fn(),
  resolveIceMemoryConflict: vi.fn(),
  undoIceMemoryBatch: vi.fn(),
  clearIceMemoryData: vi.fn(),
  exportIceMemoryData: vi.fn(),
  createMemory: vi.fn(),
  updateMemory: vi.fn(),
  confirmMemory: vi.fn(),
  rejectMemory: vi.fn(),
  toggleMemoryLock: vi.fn(),
  deleteMemory: vi.fn(),
  rejectIceMemoryCandidate: vi.fn(),
  analyzeSpaceMemories: vi.fn(),
  analyzeLearnerMemories: vi.fn(),
  organizeMemoriesWithAi: vi.fn(),
  buildLearnerProfile: vi.fn(),
  detectMemoryConflicts: vi.fn(async () => []),
  aiConfigured: vi.fn(() => true)
}));

vi.mock('../../lib', () => mocks);

import MemoryTab from './MemoryTab.svelte';
import {
  clickButton,
  localDateString,
  makeEvent,
  makeMemory,
  makeSpace,
  makeState,
  makeSummary,
  q,
  setFieldValue,
  tabByText
} from '../memory/testSupport';
import { localDayRange } from '../memory/memoryView';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isMemoryEnabled.mockReturnValue(true);
  mocks.createMemory.mockImplementation(async (input: { content: string; spaceId?: string | null }) =>
    makeMemory({ id: 'm-new', content: input.content, spaceId: input.spaceId ?? null, sourceType: 'manual' })
  );
  mocks.updateMemory.mockImplementation(async (id: string) => makeMemory({ id }));
  mocks.confirmMemory.mockImplementation(async (id: string) => makeMemory({ id, status: 'confirmed' }));
  mocks.rejectMemory.mockImplementation(async (id: string) => makeMemory({ id, status: 'rejected' }));
  mocks.toggleMemoryLock.mockImplementation(async (id: string) => makeMemory({ id }));
  mocks.deleteMemory.mockResolvedValue(true);
  mocks.rejectIceMemoryCandidate.mockResolvedValue(true);
  mocks.clearIceMemoryData.mockResolvedValue(undefined);
  mocks.resolveIceMemoryConflict.mockResolvedValue(true);
  mocks.undoIceMemoryBatch.mockResolvedValue(true);
  mocks.listSpaces.mockResolvedValue([
    makeSpace(),
    makeSpace({ id: 'sp2', name: '高等数学' })
  ]);
  mocks.getIceMemoryState.mockResolvedValue(
    makeState({
      memories: [
        makeMemory({ id: 'm1', spaceId: 'sp1', content: '这门课的记忆' }),
        makeMemory({ id: 'm2', spaceId: 'sp2', content: '另一门课的记忆' })
      ]
    })
  );
  mocks.analyzeSpaceMemories.mockResolvedValue({
    ok: true,
    message: '已提炼 2 条候选记忆',
    created: [],
    skippedDuplicates: 0,
    conflicts: []
  });
  mocks.buildLearnerProfile.mockResolvedValue({
    generatedAt: Date.now(),
    insufficientEvidence: true,
    sections: { identity: [], goal: [], preference: [], habit: [], confusion: [], english: [] },
    unknown: ['尚未提及身份背景（年级/专业/学校/英语基础）']
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('MemoryTab wrapper', () => {
  it('keeps the course hero and scopes the memory center to the course', async () => {
    const onChanged = vi.fn();
    app = mount(MemoryTab, { target: document.body, props: { spaceId: 'sp1', onChanged } });
    flushSync();

    await vi.waitFor(() => expect(document.body.textContent).toContain('这门课的记忆'));
    expect(document.body.textContent).toContain('跨会话长期记忆沉淀');
    expect(document.body.textContent).toContain('AI 记忆提炼已就绪');
    expect(document.body.textContent).not.toContain('另一门课的记忆');
    expect(mocks.detectMemoryConflicts).toHaveBeenCalledWith('sp1', { includeGlobal: true });

    clickButton('从本课程对话提炼候选记忆');
    await vi.waitFor(() => expect(mocks.analyzeSpaceMemories).toHaveBeenCalledWith('sp1'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已提炼 2 条候选记忆'));
    expect(onChanged).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(mocks.getIceMemoryState.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('creates a manual memory inside the current course', async () => {
    const onChanged = vi.fn();
    app = mount(MemoryTab, { target: document.body, props: { spaceId: 'sp1', onChanged } });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('这门课的记忆'));

    clickButton('写一条');
    const form = q<HTMLFormElement>('form.add-card');
    setFieldValue(q<HTMLTextAreaElement>('textarea[aria-label="新记忆内容"]', form), '这门课先看例题');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="新记忆分类"]', form), 'habit');
    setFieldValue(q<HTMLInputElement>('input[aria-label="新记忆依据"]', form), '课堂反馈');
    clickButton('保存', form);

    await vi.waitFor(() => expect(mocks.createMemory).toHaveBeenCalledTimes(1));
    expect(mocks.createMemory).toHaveBeenCalledWith({
      content: '这门课先看例题',
      category: 'habit',
      spaceId: 'sp1',
      evidence: '课堂反馈',
      tags: [],
      status: 'confirmed',
      locked: false
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('已添加，AI 会参考这条记忆。'));
    expect(onChanged).toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('新记忆适用范围');
  });

  it('clears only the current course journal through clearIceMemoryData with exact filter', async () => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const e1 = makeEvent({
      id: 'e1',
      spaceId: 'sp1',
      kind: 'behavior',
      createdAt: today.getTime()
    });
    const e2 = makeEvent({
      id: 'e2',
      spaceId: 'sp2',
      kind: 'behavior',
      createdAt: today.getTime(),
      text: '另一门课的事件'
    });
    const s1 = makeSummary({ id: 's1', eventIds: ['e1'], spaceId: 'sp1', createdAt: today.getTime() });
    const s2 = makeSummary({ id: 's2', eventIds: ['e2'], spaceId: 'sp2', createdAt: today.getTime(), text: '另一门课的摘要' });
    mocks.getIceMemoryState.mockResolvedValue(
      makeState({
        memories: [
          makeMemory({ id: 'm1', spaceId: 'sp1', content: '这门课的记忆' }),
          makeMemory({ id: 'm2', spaceId: 'sp2', content: '另一门课的记忆' })
        ],
        events: [e1, e2],
        summaries: [s1, s2]
      })
    );

    app = mount(MemoryTab, { target: document.body, props: { spaceId: 'sp1' } });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('这门课的记忆'));
    tabByText('高级').click();
    flushSync();
    setFieldValue(q<HTMLSelectElement>('select[aria-label="按数据类型筛选"]'), 'behavior');
    const dateStr = localDateString(today.getTime());
    setFieldValue(q<HTMLInputElement>('input[aria-label="按日期筛选"]'), dateStr);

    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('行为与摘要作用范围：本课程「概率论」（按当前类型/日期筛选）');
    expect(dialog.textContent).toContain('清除本课程「概率论」符合当前类型/日期筛选的 1 条行为/对话事件');
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(mocks.clearIceMemoryData).toHaveBeenCalledTimes(1));
    const range = localDayRange(dateStr);
    expect(range).toBeTruthy();
    expect(mocks.clearIceMemoryData.mock.calls[0]).toEqual([
      { spaceId: 'sp1', kind: 'behavior', from: range!.from, to: range!.to }
    ]);
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清除行为事件、对话摘要与整理记录。')
    );
  });
});

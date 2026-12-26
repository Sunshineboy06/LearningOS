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
  buildLearnerProfile: vi.fn(async () => ({
    generatedAt: Date.now(),
    insufficientEvidence: true,
    sections: { identity: [], goal: [], preference: [], habit: [], confusion: [], english: [] },
    unknown: ['尚未提及身份背景（年级/专业/学校/英语基础）']
  })),
  detectMemoryConflicts: vi.fn(async () => []),
  aiConfigured: vi.fn(() => true)
}));

vi.mock('../../lib', () => mocks);

import MemoriesPane from './MemoriesPane.svelte';
import {
  clickButton,
  makeBatch,
  makeEvent,
  makeIceCandidate,
  makeIceConflict,
  makeMemory,
  makeSpace,
  makeState,
  makeSummary,
  q,
  tabByText
} from '../memory/testSupport';

let app: ReturnType<typeof mount> | null = null;
let enabled = true;

beforeEach(() => {
  vi.clearAllMocks();
  enabled = true;
  mocks.isMemoryEnabled.mockImplementation(() => enabled);
  mocks.setMemoryEnabled.mockImplementation((next: boolean) => {
    enabled = next;
  });
  mocks.confirmMemory.mockImplementation(async (id: string) => makeMemory({ id, status: 'confirmed' }));
  mocks.rejectMemory.mockImplementation(async (id: string) => makeMemory({ id, status: 'rejected' }));
  mocks.updateMemory.mockImplementation(async (id: string) => makeMemory({ id }));
  mocks.toggleMemoryLock.mockImplementation(async (id: string) => makeMemory({ id }));
  mocks.createMemory.mockImplementation(async () => makeMemory({ id: 'm-new', sourceType: 'manual' }));
  mocks.deleteMemory.mockResolvedValue(true);
  mocks.rejectIceMemoryCandidate.mockResolvedValue(true);
  mocks.clearIceMemoryData.mockResolvedValue(undefined);
  mocks.resolveIceMemoryConflict.mockResolvedValue(true);
  mocks.undoIceMemoryBatch.mockResolvedValue(true);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

function mountPane(props: Record<string, unknown> = {}) {
  app = mount(MemoriesPane, { target: document.body, props });
  flushSync();
}

function openRowActions(id: string) {
  const row = q<HTMLLIElement>(`#mem-${id}`);
  const trigger = row.querySelector<HTMLButtonElement>('[data-memory-action="more"]');
  if (trigger && trigger.getAttribute('aria-expanded') !== 'true') {
    trigger.click();
    flushSync();
  }
  return row;
}

describe('MemoriesPane wrapper', () => {
  it('loads the memory state through the contract adapter and expands archived focusId', async () => {
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '正在用的记忆' });
    const m4 = makeMemory({ id: 'm4', spaceId: 'sp1', status: 'rejected', content: '已归档的记忆' });
    mocks.getIceMemoryState.mockResolvedValue(makeState({ memories: [m1, m4] }));
    mocks.listSpaces.mockResolvedValue([
      makeSpace(),
      makeSpace({ id: 'sp2', name: '高等数学' })
    ]);

    mountPane({ spaceId: 'sp1', focusId: 'm4' });
    await vi.waitFor(() => expect(document.body.textContent).toContain('已归档的记忆'));

    expect(mocks.getIceMemoryState).toHaveBeenCalledTimes(1);
    expect(mocks.listSpaces).toHaveBeenCalledWith({ includeArchived: true });
    expect(document.querySelector('h2.mc-heading')).toBeNull();
    expect(document.body.textContent).not.toContain('记忆中心');
    expect(tabByText('已记住').getAttribute('aria-selected')).toBe('true');
    const drawer = q<HTMLDetailsElement>('details.archived-drawer');
    expect(drawer.open).toBe(true);
    expect(q('#mem-m4').classList.contains('is-focus')).toBe(true);
    expect(clickButton('重新启用', q('#mem-m4'))).toBeTruthy();
    await vi.waitFor(() => expect(mocks.confirmMemory).toHaveBeenCalledWith('m4'));
  });

  it('wires the master switch, consolidation and undo through the contract exports', async () => {
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉' });
    mocks.getIceMemoryState.mockResolvedValue(makeState({ memories: [m1] }));
    mocks.listSpaces.mockResolvedValue([makeSpace()]);
    mocks.consolidateIceMemory.mockResolvedValue(
      makeBatch({ id: 'b9', summaryIds: ['s9'], candidateIds: ['cand9'], conflictIds: ['cf9'] })
    );
    mocks.undoIceMemoryBatch.mockResolvedValue(true);

    mountPane();
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    clickButton('管理');
    const toggle = q<HTMLButtonElement>('button[role="switch"][aria-label="让 AI 使用学习记忆"]');
    toggle.click();
    flushSync();
    expect(mocks.setMemoryEnabled).toHaveBeenCalledWith(false);
    expect(document.body.textContent).toContain('学习记忆已关闭');

    toggle.click();
    flushSync();
    expect(mocks.setMemoryEnabled).toHaveBeenCalledWith(true);
    clickButton('管理');

    const row = openRowActions('m1');
    clickButton('不再使用', row);
    await vi.waitFor(() => expect(mocks.rejectMemory).toHaveBeenCalledWith('m1'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已移入「不再使用」，AI 不再参考这条。'));

    mocks.getIceMemoryState.mockResolvedValue(
      makeState({
        memories: [m1],
        batches: [makeBatch({ id: 'b9', summaryIds: ['s9'], candidateIds: ['cand9'], conflictIds: ['cf9'] })]
      })
    );
    clickButton('整理记忆');
    clickButton('整理最近行为与摘要');
    await vi.waitFor(() => expect(mocks.consolidateIceMemory).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('整理完成：生成 1 条待确认记忆，有 1 处和之前的记录不一致。')
    );

    mocks.getIceMemoryState.mockResolvedValue(makeState({ memories: [m1] }));
    clickButton('撤销此次整理');
    await vi.waitFor(() => expect(mocks.undoIceMemoryBatch).toHaveBeenCalledWith('b9'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已撤销这次整理：生成的待确认记忆和摘要已撤回。')
    );
  });

  it('exports memory data through exportIceMemoryData', async () => {
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉' });
    mocks.getIceMemoryState.mockResolvedValue(makeState({ memories: [m1] }));
    mocks.listSpaces.mockResolvedValue([makeSpace()]);
    mocks.exportIceMemoryData.mockResolvedValue('{"exported":true}');

    mountPane();
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    clickButton('管理');
    clickButton('导出全部（JSON）');
    await vi.waitFor(() => expect(mocks.exportIceMemoryData).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已导出全部记忆与行为数据（JSON）。')
    );
  });

  it('clears the whole journal without filter from the footprints manage drawer', async () => {
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉' });
    const e1 = makeEvent({ id: 'e1', spaceId: 'sp1' });
    const e2 = makeEvent({ id: 'e2', text: '未归属课程的全局事件', spaceId: undefined });
    mocks.getIceMemoryState.mockResolvedValue(
      makeState({ memories: [m1], events: [e1, e2], summaries: [makeSummary({ id: 's1', eventIds: ['e1'] })] })
    );
    mocks.listSpaces.mockResolvedValue([makeSpace()]);

    mountPane();
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    clickButton('管理');
    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('全部课程（含无课程范围条目）');
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(mocks.clearIceMemoryData).toHaveBeenCalledTimes(1));
    expect(mocks.clearIceMemoryData.mock.calls[0]).toEqual([]);
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清除行为事件、对话摘要与整理记录。')
    );
  });

  it('cleans conflicts through rejectIceMemoryCandidate after forgetting a memory', async () => {
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉' });
    const cand1 = makeIceCandidate({ id: 'cand1', spaceId: 'sp1' });
    let current = makeState({
      memories: [m1],
      candidates: [cand1],
      conflicts: [makeIceConflict({ candidateContent: cand1.content })],
      batches: [makeBatch()]
    });
    mocks.getIceMemoryState.mockImplementation(async () => current);
    mocks.listSpaces.mockResolvedValue([makeSpace()]);
    mocks.deleteMemory.mockImplementation(async () => {
      current = makeState({ ...current, memories: [] });
      return true;
    });
    mocks.rejectIceMemoryCandidate.mockImplementation(async () => {
      current = makeState({ ...current, candidates: [], conflicts: [] });
      return true;
    });

    mountPane();
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    const row = openRowActions('m1');
    clickButton('忘记', row);
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() => expect(mocks.rejectIceMemoryCandidate).toHaveBeenCalledWith('cand1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清理 1 条关联的待确认记忆与不一致')
    );
    expect(mocks.getIceMemoryState.mock.calls.length).toBeGreaterThanOrEqual(2);
    tabByText('待确认').click();
    flushSync();
    expect(document.querySelector('.conflict-section')).toBeNull();
    expect(document.body.textContent).toContain('暂无待确认的记忆');
  });
});

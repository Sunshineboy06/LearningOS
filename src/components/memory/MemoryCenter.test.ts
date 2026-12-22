import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MemoryCenter from './MemoryCenter.svelte';
import {
  buttonIn,
  clickButton,
  localDateString,
  makeApi,
  makeBatch,
  makeEvent,
  makeIceCandidate,
  makeIceConflict,
  makeMemory,
  makeSpace,
  makeState,
  makeSummary,
  q,
  setFieldValue,
  tabByText
} from './testSupport';
import { findSensitiveMemoryField, localDayRange } from './memoryView';
import type { IceMemoryBatch, MemoryConflictDetail } from '../../lib';
import type { MemoryCenterApi } from './memoryView';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

function mountCenter(props: Record<string, unknown>) {
  app = mount(MemoryCenter, { target: document.body, props });
  flushSync();
}

function openTab(label: string) {
  tabByText(label).click();
  flushSync();
}

describe('MemoryCenter classification and filters', () => {
  function richState() {
    const m1 = makeMemory({
      id: 'm1',
      content: '讲证明前先给直觉',
      evidence: '来自第三次对话',
      confidence: 0.82,
      lastUsedAt: Date.now() - 60 * 60_000,
      updatedAt: Date.now() - 5 * 60_000
    });
    const m2 = makeMemory({
      id: 'm2',
      spaceId: null,
      category: 'goal',
      content: '期末目标 90 分',
      sourceType: 'manual',
      evidence: undefined,
      sourceId: undefined,
      confidence: 1,
      tags: undefined
    });
    const m3 = makeMemory({
      id: 'm3',
      status: 'candidate',
      category: 'confusion',
      content: '特征值与特征向量别混',
      confidence: 0.72
    });
    const m4 = makeMemory({ id: 'm4', status: 'rejected', content: '旧习惯：晚上复习' });
    const s1 = makeSummary({
      id: 's1',
      eventIds: ['e1'],
      text: '摘要：用户提到矩阵乘法顺序容易混'
    });
    const e1 = makeEvent({
      id: 'e1',
      kind: 'conversation',
      sourceId: 'ice:session-1',
      category: 'terminology',
      text: '矩阵乘法顺序',
      spaceId: 'sp1'
    });
    const cand1 = makeIceCandidate({
      id: 'cand1',
      summaryId: 's1',
      evidence: 'evt-src-1',
      content: '矩阵乘法顺序'
    });
    const cf1 = makeIceConflict({
      id: 'cf1',
      existingMemoryId: 'm1',
      candidateMemoryId: 'cand1',
      existingContent: m1.content,
      candidateContent: cand1.content
    });
    const b1 = makeBatch({
      id: 'b1',
      summaryIds: ['s1'],
      candidateIds: ['cand1'],
      conflictIds: ['cf1']
    });
    return makeState({
      memories: [m1, m2, m3, m4],
      events: [e1],
      summaries: [s1],
      candidates: [cand1],
      conflicts: [cf1],
      batches: [b1]
    });
  }

  it('shows confirmed/candidate/archived/conflict tabs with evidence, confidence and last use', async () => {
    const handle = makeApi({ state: richState(), spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })] });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    expect(tabByText('已确认').textContent).toContain('2');
    expect(tabByText('候选').textContent).toContain('2');
    expect(tabByText('已归档').textContent).toContain('1');
    expect(tabByText('冲突').textContent).toContain('1');
    expect(document.body.textContent).toContain('依据：来自第三次对话');
    expect(document.body.textContent).toContain('置信度 82%');
    expect(document.body.textContent).toContain('最近一次被 AI 用到');
    expect(document.body.textContent).toContain('来源记录：src-m1');
    expect(document.body.textContent).toContain('期末目标 90 分');

    openTab('候选');
    expect(document.body.textContent).toContain('矩阵乘法顺序');
    expect(document.body.textContent).toContain('特征值与特征向量别混');
    expect(document.body.textContent).toContain('来源证据：evt-src-1');
    expect(document.body.textContent).toContain('存在冲突');
    expect(document.body.textContent).toContain('摘要：用户提到矩阵乘法顺序容易混');
    const conflictedCard = q<HTMLLIElement>('#mem-cand-cand1');
    expect(conflictedCard.textContent).toContain('去处理冲突');
    expect(Array.from(conflictedCard.querySelectorAll('button')).some((b) => b.textContent?.trim() === '确认')).toBe(
      false
    );
    const storeCandidateCard = q<HTMLLIElement>('#mem-m3');
    expect(buttonIn(storeCandidateCard, '确认')).toBeTruthy();

    openTab('已归档');
    expect(document.body.textContent).toContain('旧习惯：晚上复习');
    expect(buttonIn(q('#mem-m4'), '重新启用')).toBeTruthy();

    openTab('冲突');
    expect(document.body.textContent).toContain('原记忆 A（已确认）');
    expect(document.body.textContent).toContain('新候选 B（置信度 60%）');
    expect(buttonIn(document, '保留原记忆')).toBeTruthy();
    expect(buttonIn(document, '用候选替换')).toBeTruthy();
    expect(buttonIn(document, '合并…')).toBeTruthy();
    expect(buttonIn(document, '两条均保留')).toBeTruthy();
  });

  it('filters by course, category and search query', async () => {
    const handle = makeApi({
      state: richState(),
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    const scopeSelect = q<HTMLSelectElement>('select[aria-label="按课程筛选"]');
    setFieldValue(scopeSelect, 'global');
    expect(document.body.textContent).toContain('期末目标 90 分');
    expect(document.body.textContent).not.toContain('讲证明前先给直觉');

    setFieldValue(scopeSelect, 'all');
    const categorySelect = q<HTMLSelectElement>('select[aria-label="按分类筛选"]');
    setFieldValue(categorySelect, 'goal');
    expect(document.body.textContent).toContain('期末目标 90 分');
    expect(document.body.textContent).not.toContain('讲证明前先给直觉');

    setFieldValue(categorySelect, 'all');
    const search = q<HTMLInputElement>('input[aria-label="搜索记忆"]');
    setFieldValue(search, '直觉');
    expect(document.body.textContent).toContain('讲证明前先给直觉');
    expect(document.body.textContent).not.toContain('期末目标 90 分');
  });
});

describe('MemoryCenter empty, unavailable and error states', () => {
  it('shows clear empty states for every classification and the data panel', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已确认的记忆'));

    openTab('候选');
    expect(document.body.textContent).toContain('暂无待确认的候选记忆');
    openTab('已归档');
    expect(document.body.textContent).toContain('暂无已归档的记忆');
    openTab('冲突');
    expect(document.body.textContent).toContain('没有待处理的记忆冲突');
    openTab('行为与摘要');
    expect(document.body.textContent).toContain('行为与对话摘要');
    expect(document.body.textContent).toContain('当前筛选：0 条事件 · 0 条摘要');
    expect(document.body.textContent).toContain('还没有整理记录');
    expect(document.body.textContent).toContain('没有符合条件的事件');
  });

  it('shows an explicit unavailable state when no core adapter is injected', () => {
    mountCenter({});
    expect(document.body.textContent).toContain('记忆中心暂不可用');
    expect(document.body.textContent).toContain('当前版本尚未提供本地记忆接口');
    expect(document.querySelector('[role="tablist"]')).toBeNull();
  });

  it('reports a loading failure and retries', async () => {
    const state = makeState({ memories: [makeMemory({ content: '重试后出现的记忆' })] });
    const getState = vi
      .fn<MemoryCenterApi['getState']>()
      .mockRejectedValueOnce(new Error('本地数据库不可用'))
      .mockResolvedValue(state);
    const handle = makeApi({ state }, { getState });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('本地数据库不可用'));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('读取记忆数据失败');

    clickButton('重试');
    await vi.waitFor(() => expect(document.body.textContent).toContain('重试后出现的记忆'));
  });
});

describe('MemoryCenter switch and manual memory flow', () => {
  it('keeps the master switch and disables consolidation when memory is off', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已确认的记忆'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('AI 正在参考你的学习记忆'));

    const toggle = q<HTMLButtonElement>('button[role="switch"][aria-label="让 AI 使用学习记忆"]');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    toggle.click();
    flushSync();
    expect(handle.api.setEnabled).toHaveBeenCalledWith(false);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(document.body.textContent).toContain('学习记忆已关闭');
    expect(document.body.textContent).toContain('已关闭：AI 不再读取记忆');
    expect(buttonIn(document, '记忆整理').disabled).toBe(true);

    toggle.click();
    flushSync();
    expect(handle.api.setEnabled).toHaveBeenCalledWith(true);
    expect(document.body.textContent).toContain('AI 正在参考你的学习记忆');
    expect(buttonIn(document, '记忆整理').disabled).toBe(false);
  });

  it('creates a manual memory with evidence, tags and lock state', async () => {
    const handle = makeApi({ state: makeState() });
    vi.mocked(handle.api.createMemory).mockImplementation(async (input) => {
      const created = makeMemory({
        id: 'm-new',
        content: input.content,
        category: input.category,
        spaceId: input.spaceId ?? null,
        evidence: input.evidence,
        tags: input.locked ? [...(input.tags ?? []), 'locked'] : input.tags,
        status: input.status,
        sourceType: 'manual'
      });
      handle.state.current = makeState({ memories: [created] });
      return created;
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已确认的记忆'));

    clickButton('写一条');
    const form = q<HTMLFormElement>('form.add-card');
    setFieldValue(q<HTMLTextAreaElement>('textarea[aria-label="新记忆内容"]', form), '复习时先做题再看答案');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="新记忆分类"]', form), 'confusion');
    setFieldValue(q<HTMLInputElement>('input[aria-label="新记忆依据"]', form), '来自期中复盘');
    setFieldValue(q<HTMLInputElement>('input[aria-label="新记忆标签"]', form), '复习, 做题');
    q<HTMLInputElement>('input[type="checkbox"]', form).click();
    flushSync();
    clickButton('保存', form);

    await vi.waitFor(() => expect(handle.api.createMemory).toHaveBeenCalledTimes(1));
    expect(handle.api.createMemory).toHaveBeenCalledWith({
      content: '复习时先做题再看答案',
      category: 'confusion',
      spaceId: null,
      evidence: '来自期中复盘',
      tags: ['复习', '做题'],
      status: 'confirmed',
      locked: true
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('已添加，AI 会参考这条记忆。'));
    expect(document.body.textContent).toContain('复习时先做题再看答案');
  });
});

describe('MemoryCenter edit, lock, archive and forget', () => {
  it('edits, locks, archives and unlocks memories with disabled guards', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const m2 = makeMemory({
      id: 'm2',
      content: '锁定偏好',
      tags: ['locked'],
      spaceId: 'sp1'
    });
    const handle = makeApi({
      state: makeState({ memories: [m1, m2] }),
      spaces: [makeSpace()]
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    const card1 = q<HTMLLIElement>('#mem-m1');
    clickButton('编辑', card1);
    const textarea = q<HTMLTextAreaElement>('#mem-m1 textarea[aria-label="记忆内容"]');
    setFieldValue(textarea, '讲证明前先给直觉，再给反例');
    setFieldValue(q<HTMLSelectElement>('#mem-m1 select[aria-label="记忆分类"]'), 'habit');
    setFieldValue(q<HTMLSelectElement>('#mem-m1 select[aria-label="适用范围"]'), '');
    clickButton('保存', q('#mem-m1'));

    await vi.waitFor(() => expect(handle.api.updateMemory).toHaveBeenCalledTimes(1));
    expect(handle.api.updateMemory).toHaveBeenCalledWith('m1', {
      content: '讲证明前先给直觉，再给反例',
      category: 'habit',
      spaceId: null
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('已保存修改。'));

    clickButton('锁定', q('#mem-m1'));
    await vi.waitFor(() => expect(handle.api.toggleLock).toHaveBeenCalledWith('m1', true));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已锁定：不会被归档或删除，除非先解锁。')
    );

    const lockedCard = q<HTMLLIElement>('#mem-m2');
    expect(buttonIn(lockedCard, '归档').disabled).toBe(true);
    expect(buttonIn(lockedCard, '忘记').disabled).toBe(true);
    clickButton('解锁', lockedCard);
    await vi.waitFor(() => expect(handle.api.toggleLock).toHaveBeenCalledWith('m2', false));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已解锁。'));

    clickButton('归档', q('#mem-m1'));
    await vi.waitFor(() => expect(handle.api.rejectMemory).toHaveBeenCalledWith('m1'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已归档，AI 不再参考这条。'));
  });

  it('requires confirmation before forgetting and can re-enable archived memories', async () => {
    const m1 = makeMemory({ id: 'm1', content: '可以忘记的偏好' });
    const m4 = makeMemory({ id: 'm4', status: 'rejected', content: '已归档的习惯' });
    const handle = makeApi({ state: makeState({ memories: [m1, m4] }) });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('可以忘记的偏好'));

    clickButton('忘记', q('#mem-m1'));
    expect(buttonIn(q('#mem-m1'), '确认忘记')).toBeTruthy();
    clickButton('取消', q('#mem-m1'));
    expect(handle.api.deleteMemory).not.toHaveBeenCalled();

    clickButton('忘记', q('#mem-m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() => expect(handle.api.deleteMemory).toHaveBeenCalledWith('m1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已移入回收站，30 天内可以恢复。')
    );

    openTab('已归档');
    expect(document.body.textContent).toContain('已归档的习惯');
    clickButton('重新启用', q('#mem-m4'));
    await vi.waitFor(() => expect(handle.api.confirmMemory).toHaveBeenCalledWith('m4'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已重新启用。'));
  });
});

describe('MemoryCenter consolidation and conflict resolution', () => {
  it('shows real consolidation state, result counts and can undo the batch', async () => {
    const batch: IceMemoryBatch = makeBatch({
      id: 'b2',
      summaryIds: ['s2'],
      candidateIds: ['cand2'],
      conflictIds: ['cf2']
    });
    let resolveConsolidate!: (value: IceMemoryBatch) => void;
    const pending = new Promise<IceMemoryBatch>((resolve) => {
      resolveConsolidate = resolve;
    });
    const handle = makeApi({
      state: makeState({
        events: [makeEvent({ id: 'e1' })],
        memories: [makeMemory({ id: 'm1' })]
      })
    });
    vi.mocked(handle.api.consolidate).mockReturnValue(pending);
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    clickButton('记忆整理');
    expect(buttonIn(document, '整理中…').disabled).toBe(true);
    expect(document.body.textContent).toContain('正在整理行为与对话摘要');

    const cand2 = makeIceCandidate({ id: 'cand2', content: '新整理的候选', summaryId: 's2', batchId: 'b2' });
    handle.state.current = makeState({
      ...handle.state.current,
      events: [],
      summaries: [makeSummary({ id: 's2', eventIds: ['e1'], text: '摘要：新整理' })],
      candidates: [cand2],
      conflicts: [
        makeIceConflict({
          id: 'cf2',
          candidateMemoryId: 'cand2',
          candidateContent: cand2.content,
          batchId: 'b2'
        })
      ],
      batches: [batch]
    });
    resolveConsolidate(batch);

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('整理完成：生成 1 条候选记忆，发现 1 处冲突。')
    );
    expect(buttonIn(document, '查看候选')).toBeTruthy();
    expect(buttonIn(document, '查看冲突')).toBeTruthy();
    expect(buttonIn(document, '撤销此次整理')).toBeTruthy();

    handle.state.current = makeState({ ...handle.state.current, candidates: [], conflicts: [], batches: [] });
    clickButton('撤销此次整理');
    await vi.waitFor(() => expect(handle.api.undoBatch).toHaveBeenCalledWith('b2'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已撤销该次整理：生成的候选与摘要已撤回。')
    );
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('撤销此次整理'))).toBe(
      false
    );
  });

  it('reports an empty consolidation result honestly', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已确认的记忆'));

    clickButton('记忆整理');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('整理完成：没有新的行为或对话数据需要整理。')
    );
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('撤销此次整理'))).toBe(
      false
    );
  });

  it('confirms a clean candidate and routes conflicted candidates to the conflict tab', async () => {
    const candClean = makeIceCandidate({ id: 'cand2', content: '先做题再看答案', summaryId: 's2', batchId: 'b2' });
    const candBlocked = makeIceCandidate({ id: 'cand1', content: '存在冲突的候选', summaryId: 's1', batchId: 'b1' });
    const state = makeState({
      memories: [makeMemory({ id: 'm1' })],
      summaries: [makeSummary({ id: 's1' }), makeSummary({ id: 's2', text: '摘要 2' })],
      events: [makeEvent()],
      candidates: [candClean, candBlocked],
      conflicts: [
        makeIceConflict({
          candidateMemoryId: 'cand1',
          candidateContent: candBlocked.content,
          batchId: 'b1'
        })
      ],
      batches: [makeBatch({ candidateIds: ['cand2'], conflictIds: ['cf1'] })]
    });
    const handle = makeApi({ state });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('候选');
    const cleanCard = q<HTMLLIElement>('#mem-cand-cand2');
    clickButton('确认', cleanCard);
    await vi.waitFor(() => expect(handle.api.confirmCandidate).toHaveBeenCalledWith('cand2'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已确认候选记忆，AI 会开始参考这条。')
    );

    const blockedCard = q<HTMLLIElement>('#mem-cand-cand1');
    clickButton('去处理冲突', blockedCard);
    expect(tabByText('冲突').getAttribute('aria-selected')).toBe('true');
    expect(handle.api.confirmCandidate).toHaveBeenCalledTimes(1);
  });

  it('resolves an Ice conflict with keep_existing, replace, merge and keep_both', async () => {
    const setup = (memoryOverrides: Record<string, unknown> = {}) => {
      const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉', ...memoryOverrides });
      const cand1 = makeIceCandidate({ content: '矩阵乘法顺序' });
      const state = makeState({
        memories: [m1],
        summaries: [makeSummary()],
        events: [makeEvent()],
        candidates: [cand1],
        conflicts: [
          makeIceConflict({
            existingContent: m1.content,
            candidateContent: cand1.content
          })
        ],
        batches: [makeBatch()]
      });
      const handle = makeApi({ state });
      mountCenter({ api: handle.api });
      return handle;
    };

    {
      const handle = setup();
      await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
      openTab('冲突');
      clickButton('保留原记忆');
      await vi.waitFor(() =>
        expect(handle.api.resolveConflict).toHaveBeenCalledWith('cf1', 'keep_existing', undefined)
      );
      await vi.waitFor(() => expect(document.body.textContent).toContain('已保留原记忆，丢弃候选。'));
      unmount(app!);
      app = null;
      document.body.innerHTML = '';
    }

    {
      const handle = setup();
      await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
      openTab('冲突');
      clickButton('用候选替换');
      await vi.waitFor(() =>
        expect(handle.api.resolveConflict).toHaveBeenCalledWith('cf1', 'replace', undefined)
      );
      unmount(app!);
      app = null;
      document.body.innerHTML = '';
    }

    {
      const handle = setup();
      await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
      openTab('冲突');
      clickButton('合并…');
      const editor = q<HTMLTextAreaElement>('textarea[aria-label="合并后的记忆内容"]');
      expect(editor.value).toBe('讲证明前先给直觉；矩阵乘法顺序');
      setFieldValue(editor, '讲证明前先给直觉，再给矩阵例子');
      clickButton('确认合并');
      await vi.waitFor(() =>
        expect(handle.api.resolveConflict).toHaveBeenCalledWith(
          'cf1',
          'merge',
          '讲证明前先给直觉，再给矩阵例子'
        )
      );
      unmount(app!);
      app = null;
      document.body.innerHTML = '';
    }

    {
      const handle = setup();
      await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
      openTab('冲突');
      clickButton('两条均保留');
      await vi.waitFor(() =>
        expect(handle.api.resolveConflict).toHaveBeenCalledWith('cf1', 'keep_both', undefined)
      );
    }
  });

  it('disables replace/merge on a locked memory and surfaces core errors', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉', tags: ['locked'] });
    const cand1 = makeIceCandidate({ content: '矩阵乘法顺序' });
    const state = makeState({
      memories: [m1],
      summaries: [makeSummary()],
      events: [makeEvent()],
      candidates: [cand1],
      conflicts: [
        makeIceConflict({ existingContent: m1.content, candidateContent: cand1.content })
      ],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    vi.mocked(handle.api.resolveConflict).mockRejectedValueOnce(new Error('记忆已变化'));
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('冲突');
    expect(buttonIn(document, '用候选替换').disabled).toBe(true);
    expect(buttonIn(document, '合并…').disabled).toBe(true);
    expect(buttonIn(document, '保留原记忆').disabled).toBe(false);
    clickButton('保留原记忆');
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('记忆已变化'));
  });

  it('surfaces core errors and blocks empty merge content', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const cand1 = makeIceCandidate({ content: '矩阵乘法顺序' });
    const state = makeState({
      memories: [m1],
      summaries: [makeSummary()],
      events: [makeEvent()],
      candidates: [cand1],
      conflicts: [makeIceConflict({ existingContent: m1.content, candidateContent: cand1.content })],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    vi.mocked(handle.api.resolveConflict).mockRejectedValueOnce(new Error('需要安全的合并内容'));
    vi.mocked(handle.api.rejectMemory).mockRejectedValueOnce(new Error('该记忆已锁定，请先解锁后再拒绝'));
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    clickButton('归档', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('该记忆已锁定')
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('冲突');
    clickButton('合并…');
    const editor = q<HTMLTextAreaElement>('textarea[aria-label="合并后的记忆内容"]');
    setFieldValue(editor, '   ');
    expect(buttonIn(document, '确认合并').disabled).toBe(true);
    setFieldValue(editor, '合并后的内容');
    clickButton('确认合并');
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('需要安全的合并内容')
    );
  });

  it('resolves detected duplicates in course mode', async () => {
    const m1 = makeMemory({ id: 'm1', content: '矩阵可以交换', category: 'confusion' });
    const m2 = makeMemory({
      id: 'm2',
      status: 'candidate',
      content: '矩阵一般不可以交换',
      category: 'confusion'
    });
    const detected: MemoryConflictDetail = {
      id: 'detected-1',
      existingMemoryId: 'm1',
      candidateMemoryId: 'm2',
      existingContent: m1.content,
      candidateContent: m2.content,
      reason: '同类别记忆存在语义冲突',
      detectedAt: Date.now(),
      similarity: 0.8,
      conflictKind: 'contradiction',
      resolved: false
    };
    const handle = makeApi(
      { state: makeState({ memories: [m1, m2] }) },
      { detectConflicts: vi.fn(async () => [detected]) }
    );
    mountCenter({ api: handle.api, mode: 'space', spaceId: 'sp1', heading: null });
    await vi.waitFor(() => expect(document.body.textContent).toContain('矩阵可以交换'));

    openTab('冲突');
    await vi.waitFor(() => expect(document.body.textContent).toContain('重复/矛盾检测'));
    clickButton('保留 B（归档 A）');
    await vi.waitFor(() => expect(handle.api.confirmMemory).toHaveBeenCalledWith('m2'));
    await vi.waitFor(() => expect(handle.api.rejectMemory).toHaveBeenCalledWith('m1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('冲突已解决：已保留选定记忆并归档另一条。')
    );
  });
});

describe('MemoryDataPanel inside MemoryCenter', () => {
  function dataState() {
    const base = new Date();
    base.setHours(12, 0, 0, 0);
    const today = base.getTime();
    const yesterdayDate = new Date(base);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = yesterdayDate.getTime();

    const e1 = makeEvent({
      id: 'e1',
      kind: 'behavior',
      sourceId: 'reader:1',
      text: '阅读了概率论第三章',
      category: 'habit',
      createdAt: today,
      spaceId: 'sp1'
    });
    const e2 = makeEvent({
      id: 'e2',
      kind: 'conversation',
      sourceId: 'ice:session-2',
      text: '和 Ice 讨论了矩阵乘法',
      category: 'terminology',
      createdAt: yesterday,
      spaceId: undefined
    });
    const e3 = makeEvent({
      id: 'e3',
      kind: 'behavior',
      sourceId: 'exam:3',
      text: '完成了高数测验',
      category: 'goal',
      createdAt: yesterday - 60_000,
      spaceId: 'sp2'
    });
    const s1 = makeSummary({
      id: 's1',
      eventIds: ['e1'],
      text: '摘要：阅读概率论第三章',
      createdAt: today,
      spaceId: 'sp1'
    });
    const s2 = makeSummary({
      id: 's2',
      eventIds: ['e2'],
      text: '摘要：讨论了矩阵乘法',
      createdAt: yesterday,
      spaceId: undefined
    });
    const b1 = makeBatch({
      id: 'b1',
      createdAt: yesterday,
      summaryIds: ['s1', 's2'],
      candidateIds: ['cand1', 'cand2'],
      conflictIds: ['cf1']
    });
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉' });
    const m2 = makeMemory({
      id: 'm2',
      spaceId: 'sp1',
      content: '锁定偏好',
      tags: ['locked']
    });
    const m3 = makeMemory({ id: 'm3', spaceId: 'sp2', content: '高数目标 90 分' });
    return {
      today,
      yesterday,
      state: makeState({
        events: [e1, e2, e3],
        summaries: [s1, s2],
        batches: [b1],
        memories: [m1, m2, m3]
      })
    };
  }

  it('filters events/summaries by type, date, course and query and exports all/filtered JSON', async () => {
    const { state, yesterday } = dataState();
    const download = vi.fn();
    const handle = makeApi({
      state,
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api, download });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('行为与摘要');
    expect(document.body.textContent).toContain('当前筛选：3 条事件 · 2 条摘要');
    expect(document.body.textContent).toContain('生成 2 条候选 · 冲突 1 处 · 摘要 2 条');

    const kindSelect = q<HTMLSelectElement>('select[aria-label="按数据类型筛选"]');
    setFieldValue(kindSelect, 'conversation');
    expect(document.body.textContent).toContain('当前筛选：1 条事件 · 1 条摘要');
    expect(document.body.textContent).toContain('和 Ice 讨论了矩阵乘法');
    expect(document.body.textContent).not.toContain('阅读了概率论第三章');

    setFieldValue(kindSelect, 'all');
    const dateInput = q<HTMLInputElement>('input[aria-label="按日期筛选"]');
    setFieldValue(dateInput, localDateString(yesterday));
    expect(document.body.textContent).toContain('当前筛选：2 条事件 · 1 条摘要');

    setFieldValue(dateInput, '');
    const scopeSelect = q<HTMLSelectElement>('select[aria-label="按课程筛选行为数据"]');
    setFieldValue(scopeSelect, 'sp2');
    expect(document.body.textContent).toContain('当前筛选：1 条事件 · 0 条摘要');
    expect(document.body.textContent).toContain('完成了高数测验');

    setFieldValue(scopeSelect, 'all');
    const searchInput = q<HTMLInputElement>('input[aria-label="搜索行为与摘要"]');
    setFieldValue(searchInput, '矩阵');
    expect(document.body.textContent).toContain('当前筛选：1 条事件 · 1 条摘要');
    expect(document.body.textContent).toContain('摘要：讨论了矩阵乘法');

    setFieldValue(searchInput, '');
    setFieldValue(kindSelect, 'behavior');
    setFieldValue(scopeSelect, 'sp1');
    clickButton('导出当前筛选（JSON）');
    expect(download).toHaveBeenCalledTimes(1);
    const [filteredName, filteredContent, filteredMime] = download.mock.calls[0];
    expect(filteredName).toMatch(/^learningos-memory-filter-\d{4}-\d{2}-\d{2}\.json$/);
    expect(filteredMime).toBe('application/json');
    const parsed = JSON.parse(filteredContent as string);
    expect(parsed.events.map((event: { id: string }) => event.id)).toEqual(['e1']);
    expect(parsed.summaries.map((summary: { id: string }) => summary.id)).toEqual(['s1']);
    expect(parsed.filter).toEqual({ kind: 'behavior', date: null, space: 'sp1', query: '' });

    clickButton('导出全部（JSON）');
    await vi.waitFor(() => expect(handle.api.exportAll).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    const [allName, allContent] = download.mock.calls[1];
    expect(allName).toMatch(/^learningos-memory-\d{4}-\d{2}-\d{2}\.json$/);
    expect(allContent).toBe(JSON.stringify(handle.state.current, null, 2));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已导出全部记忆与行为数据（JSON）。')
    );
  });

  it('clears journal data, scoped unlocked memories, and all data with confirmation', async () => {
    const { state } = dataState();
    const handle = makeApi({ state, spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })] });
    vi.mocked(handle.api.clearJournal).mockImplementation(async () => {
      handle.state.current = makeState({ ...handle.state.current, events: [], summaries: [], batches: [] });
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('行为与摘要');
    clickButton('清除…');
    const firstDialog = q('[role="alertdialog"]');
    expect(firstDialog.textContent).toContain('清除全部 3 条行为/对话事件');
    expect(firstDialog.textContent).toContain('长期记忆保留');
    clickButton('确认清除', firstDialog);
    await vi.waitFor(() => expect(handle.api.clearJournal).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清除行为事件、对话摘要与整理记录')
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('当前筛选：0 条事件 · 0 条摘要'));
    expect(handle.api.deleteMemory).not.toHaveBeenCalled();

    const clearSelect = q<HTMLSelectElement>('select[aria-label="清除范围"]');
    setFieldValue(clearSelect, 'memories');
    clickButton('清除…');
    const secondDialog = q('[role="alertdialog"]');
    expect(secondDialog.textContent).toContain('把 2 条未锁定长期记忆移入回收站');
    expect(secondDialog.textContent).toContain('跳过 1 条已锁定记忆');
    clickButton('确认清除', secondDialog);
    await vi.waitFor(() => expect(handle.api.deleteMemory).toHaveBeenCalledTimes(2));
    expect(handle.api.deleteMemory).toHaveBeenCalledWith('m1');
    expect(handle.api.deleteMemory).toHaveBeenCalledWith('m3');
    expect(handle.api.deleteMemory).not.toHaveBeenCalledWith('m2');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清除 2 条长期记忆（移入回收站），跳过 1 条锁定记忆。')
    );
  });

  it('supports clearing both scopes together, undoing a batch and toggling auto memory', async () => {
    const { state } = dataState();
    const handle = makeApi({ state, spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })] });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('行为与摘要');
    clickButton('撤销批次');
    await vi.waitFor(() => expect(handle.api.undoBatch).toHaveBeenCalledWith('b1'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已撤销该次整理：生成的候选与摘要已撤回。'));

    const autoSwitch = q<HTMLButtonElement>('button[role="switch"][aria-label="自动记忆与整理"]');
    expect(autoSwitch.getAttribute('aria-checked')).toBe('true');
    autoSwitch.click();
    flushSync();
    expect(handle.api.setEnabled).toHaveBeenCalledWith(false);
    expect(autoSwitch.getAttribute('aria-checked')).toBe('false');
    expect(document.body.textContent).toContain('已关闭：AI 不再读取记忆');

    setFieldValue(q<HTMLSelectElement>('select[aria-label="清除范围"]'), 'all');
    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('清除全部 3 条行为/对话事件');
    expect(dialog.textContent).toContain('把 2 条未锁定长期记忆移入回收站');
    expect(dialog.textContent).toContain('跳过 1 条已锁定记忆');
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(handle.api.clearJournal).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(handle.api.deleteMemory).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清除行为事件、对话摘要与整理记录；已清除 2 条长期记忆')
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('跳过 1 条锁定记忆'));
  });

  it('reports batch undo failures without pretending success', async () => {
    const { state } = dataState();
    const handle = makeApi({ state });
    vi.mocked(handle.api.undoBatch).mockResolvedValue(false);
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    clickButton('撤销批次');
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(
        '该批次无法撤销（可能已确认候选或已处理冲突）。'
      )
    );
  });

  it('scopes space-mode journal clearing to the current course and shows scope and counts', async () => {
    const { state } = dataState();
    const handle = makeApi({
      state,
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api, mode: 'space', spaceId: 'sp1', heading: null });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    expect(document.body.textContent).toContain('当前筛选：1 条事件 · 1 条摘要');

    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('行为与摘要作用范围：本课程「概率论」');
    expect(dialog.textContent).toContain(
      '清除本课程「概率论」的 1 条行为/对话事件、1 条摘要、0 条候选、0 条冲突与 1 个整理批次'
    );
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(handle.api.clearJournal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(handle.api.clearJournal).mock.calls[0]).toEqual([{ spaceId: 'sp1' }]);
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清除行为事件、对话摘要与整理记录。')
    );
  });

  it('combines spaceId with kind and date filters when clearing journal in space mode', async () => {
    const { state, today } = dataState();
    const handle = makeApi({
      state,
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api, mode: 'space', spaceId: 'sp1', heading: null });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="按数据类型筛选"]'), 'behavior');
    const dateStr = localDateString(today);
    setFieldValue(q<HTMLInputElement>('input[aria-label="按日期筛选"]'), dateStr);
    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('按当前类型/日期筛选');
    expect(dialog.textContent).toContain(
      '清除本课程「概率论」符合当前类型/日期筛选的 1 条行为/对话事件、1 条摘要'
    );
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(handle.api.clearJournal).toHaveBeenCalledTimes(1));
    const range = localDayRange(dateStr);
    expect(range).toBeTruthy();
    expect(vi.mocked(handle.api.clearJournal).mock.calls[0]).toEqual([
      { spaceId: 'sp1', kind: 'behavior', from: range!.from, to: range!.to }
    ]);
  });

  it('clears the whole journal with no filter in footprints mode and labels all courses', async () => {
    const { state } = dataState();
    const handle = makeApi({
      state,
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('行为与摘要作用范围：全部课程（含无课程范围条目）');
    expect(dialog.textContent).toContain('清除全部 3 条行为/对话事件');
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(handle.api.clearJournal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(handle.api.clearJournal).mock.calls[0]).toEqual([]);
  });

  it('scopes footprints journal clearing to the selected course with kind/date filters', async () => {
    const { state, yesterday } = dataState();
    const handle = makeApi({
      state,
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="按课程筛选行为数据"]'), 'sp2');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="按数据类型筛选"]'), 'behavior');
    const dateStr = localDateString(yesterday);
    setFieldValue(q<HTMLInputElement>('input[aria-label="按日期筛选"]'), dateStr);
    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('行为与摘要作用范围：课程「高等数学」（按当前类型/日期筛选）');
    expect(dialog.textContent).toContain(
      '清除课程「高等数学」符合当前类型/日期筛选的 1 条行为/对话事件'
    );
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(handle.api.clearJournal).toHaveBeenCalledTimes(1));
    const range = localDayRange(dateStr);
    expect(vi.mocked(handle.api.clearJournal).mock.calls[0]).toEqual([
      { spaceId: 'sp2', kind: 'behavior', from: range!.from, to: range!.to }
    ]);
  });

  it('only clears unlocked long-term memories in the current course in space mode', async () => {
    const { state } = dataState();
    const handle = makeApi({
      state,
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api, mode: 'space', spaceId: 'sp1', heading: null });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="清除范围"]'), 'memories');
    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.textContent).toContain('长期记忆作用范围：本课程「概率论」');
    expect(dialog.textContent).toContain('把 1 条未锁定长期记忆移入回收站');
    expect(dialog.textContent).toContain('跳过 1 条已锁定记忆');
    clickButton('确认清除', dialog);
    await vi.waitFor(() => expect(handle.api.deleteMemory).toHaveBeenCalledTimes(1));
    expect(handle.api.deleteMemory).toHaveBeenCalledWith('m1');
    expect(handle.api.deleteMemory).not.toHaveBeenCalledWith('m3');
  });

  it('reports failed clears honestly, excludes false deletes and refreshes state', async () => {
    const { state } = dataState();
    const handle = makeApi({
      state,
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    vi.mocked(handle.api.clearJournal).mockRejectedValueOnce(new Error('本地存储不可用'));
    vi.mocked(handle.api.deleteMemory).mockImplementation(async (id: string) => {
      if (id === 'm1') {
        handle.state.current = makeState({
          ...handle.state.current,
          memories: handle.state.current.memories.filter((memory) => memory.id !== 'm1')
        });
        return true;
      }
      return false;
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    const getStateBefore = vi.mocked(handle.api.getState).mock.calls.length;
    openTab('行为与摘要');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="清除范围"]'), 'all');
    clickButton('清除…');
    clickButton('确认清除', q('[role="alertdialog"]'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('本地存储不可用')
    );
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清除 1 条长期记忆（移入回收站）')
    );
    expect(document.body.textContent).not.toContain('已清除行为事件、对话摘要与整理记录');
    expect(document.body.textContent).not.toContain('已清除 2 条长期记忆');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('有 1 条长期记忆未能清除');
    await vi.waitFor(() =>
      expect(vi.mocked(handle.api.getState).mock.calls.length).toBeGreaterThan(getStateBefore)
    );
  });

  it('cleans Ice conflicts after bulk-deleting long-term memories and refreshes', async () => {
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉' });
    const cand1 = makeIceCandidate({ id: 'cand1', spaceId: 'sp1' });
    const state = makeState({
      memories: [m1],
      summaries: [makeSummary()],
      events: [makeEvent()],
      candidates: [cand1],
      conflicts: [makeIceConflict({ candidateContent: cand1.content })],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    vi.mocked(handle.api.deleteMemory).mockImplementation(async (id: string) => {
      handle.state.current = makeState({
        ...handle.state.current,
        memories: handle.state.current.memories.filter((memory) => memory.id !== id)
      });
      return true;
    });
    vi.mocked(handle.api.rejectCandidate).mockImplementation(async (candidateId: string) => {
      const current = handle.state.current;
      handle.state.current = makeState({
        ...current,
        candidates: current.candidates.filter((candidate) => candidate.id !== candidateId),
        conflicts: current.conflicts.filter((conflict) => conflict.candidateMemoryId !== candidateId)
      });
      return true;
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="清除范围"]'), 'memories');
    clickButton('清除…');
    clickButton('确认清除', q('[role="alertdialog"]'));
    await vi.waitFor(() => expect(handle.api.rejectCandidate).toHaveBeenCalledWith('cand1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清理 1 条关联的整理候选与冲突')
    );
    openTab('冲突');
    expect(document.body.textContent).toContain('没有待处理的记忆冲突');
  });

  it('reports bulk conflict cleanup failure honestly and marks the conflict stale', async () => {
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉' });
    const cand1 = makeIceCandidate({ id: 'cand1', spaceId: 'sp1' });
    const state = makeState({
      memories: [m1],
      summaries: [makeSummary()],
      events: [makeEvent()],
      candidates: [cand1],
      conflicts: [makeIceConflict({ candidateContent: cand1.content })],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    vi.mocked(handle.api.deleteMemory).mockImplementation(async (id: string) => {
      handle.state.current = makeState({
        ...handle.state.current,
        memories: handle.state.current.memories.filter((memory) => memory.id !== id)
      });
      return true;
    });
    vi.mocked(handle.api.rejectCandidate).mockRejectedValueOnce(new Error('写入失败'));
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    setFieldValue(q<HTMLSelectElement>('select[aria-label="清除范围"]'), 'memories');
    clickButton('清除…');
    clickButton('确认清除', q('[role="alertdialog"]'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('关联的整理冲突未能清理')
    );
    expect(document.body.textContent).not.toContain('已清理 1 条关联的整理候选与冲突');
    openTab('冲突');
    expect(document.body.textContent).toContain('已失效冲突（1）');
    expect(document.body.textContent).toContain('已失效');
    expect(
      Array.from(document.querySelectorAll('button')).some((button) =>
        button.textContent?.includes('保留原记忆')
      )
    ).toBe(false);
    expect(buttonIn(document, '忽略候选并移除该冲突')).toBeTruthy();
  });
});

describe('MemoryCenter failure receipts and sensitive content guard', () => {
  it('matches the same sensitive patterns as core for every editable field', () => {
    expect(findSensitiveMemoryField({ content: '看这个 https://example.com/a' })).toBe('内容');
    expect(findSensitiveMemoryField({ content: '联系 student@example.com' })).toBe('内容');
    expect(findSensitiveMemoryField({ content: '卡号 6222021234567890123' })).toBe('内容');
    expect(findSensitiveMemoryField({ content: 'sk-abc123' })).toBe('内容');
    expect(findSensitiveMemoryField({ content: '密码是 123' })).toBe('内容');
    expect(findSensitiveMemoryField({ content: '13800138000' })).toBe('内容');
    expect(findSensitiveMemoryField({ content: '安全内容', evidence: 'a@b.com' })).toBe('依据或备注');
    expect(findSensitiveMemoryField({ content: '安全内容', tags: ['正常', '12345678901'] })).toBe('标签');
    expect(findSensitiveMemoryField({ content: '安全内容', spaceId: 'https://x' })).toBe('所属课程');
    expect(findSensitiveMemoryField({ content: '安全内容', sourceId: 'bearer abc' })).toBe('来源记录');
    expect(
      findSensitiveMemoryField({
        content: '讲证明前先给直觉',
        evidence: '来自第三次对话',
        tags: ['推导'],
        spaceId: 'sp1'
      })
    ).toBeNull();
  });

  it('rejects sensitive manual memory content, keeps the form and saves once fixed', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已确认的记忆'));
    clickButton('写一条');
    const form = q<HTMLFormElement>('form.add-card');
    const textarea = q<HTMLTextAreaElement>('textarea[aria-label="新记忆内容"]', form);
    setFieldValue(textarea, '我的邮箱是 student@example.com');
    clickButton('保存', form);
    expect(handle.api.createMemory).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('敏感信息');
    expect(document.body.textContent).not.toContain('已添加');
    expect(q<HTMLTextAreaElement>('textarea[aria-label="新记忆内容"]', form).value).toBe(
      '我的邮箱是 student@example.com'
    );

    setFieldValue(q<HTMLTextAreaElement>('textarea[aria-label="新记忆内容"]', form), '复习时先做题再看答案');
    clickButton('保存', form);
    await vi.waitFor(() => expect(handle.api.createMemory).toHaveBeenCalledTimes(1));
    expect(handle.api.createMemory).toHaveBeenCalledWith({
      content: '复习时先做题再看答案',
      category: 'preference',
      spaceId: null,
      evidence: undefined,
      tags: [],
      status: 'confirmed',
      locked: false
    });
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已添加，AI 会参考这条记忆。')
    );
  });

  it('rejects sensitive evidence or tags when creating a memory', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已确认的记忆'));
    clickButton('写一条');
    const form = q<HTMLFormElement>('form.add-card');
    setFieldValue(q<HTMLTextAreaElement>('textarea[aria-label="新记忆内容"]', form), '正常学习偏好');
    setFieldValue(q<HTMLInputElement>('input[aria-label="新记忆依据"]', form), '电话 13800138000');
    clickButton('保存', form);
    expect(handle.api.createMemory).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('依据或备注包含疑似敏感信息');

    setFieldValue(q<HTMLInputElement>('input[aria-label="新记忆依据"]', form), '来自期中复盘');
    setFieldValue(q<HTMLInputElement>('input[aria-label="新记忆标签"]', form), '正常, a@b.com');
    clickButton('保存', form);
    expect(handle.api.createMemory).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('标签包含疑似敏感信息');
  });

  it('rejects sensitive edits on normal and locked memories, and sensitive merge text', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const m2 = makeMemory({ id: 'm2', content: '锁定偏好', tags: ['locked'] });
    const cand1 = makeIceCandidate({ content: '矩阵乘法顺序' });
    const state = makeState({
      memories: [m1, m2],
      candidates: [cand1],
      conflicts: [makeIceConflict({ existingContent: m1.content, candidateContent: cand1.content })],
      summaries: [makeSummary()],
      events: [makeEvent()],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    clickButton('编辑', q('#mem-m1'));
    setFieldValue(q<HTMLTextAreaElement>('#mem-m1 textarea[aria-label="记忆内容"]'), '访问 https://example.com/x 查看');
    clickButton('保存', q('#mem-m1'));
    expect(handle.api.updateMemory).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('敏感信息');
    expect(document.querySelector('#mem-m1 textarea[aria-label="记忆内容"]')).toBeTruthy();
    clickButton('取消', q('#mem-m1'));

    clickButton('编辑', q('#mem-m2'));
    setFieldValue(q<HTMLTextAreaElement>('#mem-m2 textarea[aria-label="记忆内容"]'), 'password=abc123');
    clickButton('保存', q('#mem-m2'));
    expect(handle.api.updateMemory).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('敏感信息');
    clickButton('取消', q('#mem-m2'));

    openTab('冲突');
    clickButton('合并…');
    const editor = q<HTMLTextAreaElement>('textarea[aria-label="合并后的记忆内容"]');
    setFieldValue(editor, '合并后包含 13800138000');
    clickButton('确认合并');
    expect(handle.api.resolveConflict).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('敏感信息');
  });

  it('refreshes real state and never claims success when single actions return false or undefined', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const m4 = makeMemory({ id: 'm4', status: 'rejected', content: '已归档的习惯' });
    const handle = makeApi({ state: makeState({ memories: [m1, m4] }) });
    vi.mocked(handle.api.updateMemory).mockResolvedValueOnce(undefined);
    vi.mocked(handle.api.toggleLock).mockResolvedValueOnce(undefined);
    vi.mocked(handle.api.rejectMemory).mockResolvedValueOnce(undefined);
    vi.mocked(handle.api.confirmMemory).mockResolvedValueOnce(undefined);
    vi.mocked(handle.api.deleteMemory).mockResolvedValueOnce(false);
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    const getStateBefore = vi.mocked(handle.api.getState).mock.calls.length;

    clickButton('编辑', q('#mem-m1'));
    setFieldValue(q<HTMLTextAreaElement>('#mem-m1 textarea[aria-label="记忆内容"]'), '新的内容');
    clickButton('保存', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('保存失败')
    );
    expect(document.body.textContent).not.toContain('已保存修改。');
    expect(document.querySelector('#mem-m1 textarea[aria-label="记忆内容"]')).toBeTruthy();
    clickButton('取消', q('#mem-m1'));

    clickButton('锁定', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('锁定状态更新失败')
    );
    expect(document.body.textContent).not.toContain('已锁定：不会被归档或删除');

    clickButton('归档', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('归档失败')
    );
    expect(document.body.textContent).not.toContain('已归档，AI 不再参考这条。');

    clickButton('忘记', q('#mem-m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('未能忘记这条记忆')
    );
    expect(document.body.textContent).not.toContain('已移入回收站');

    openTab('已归档');
    clickButton('重新启用', q('#mem-m4'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('确认失败')
    );
    expect(document.body.textContent).not.toContain('已重新启用。');
    await vi.waitFor(() =>
      expect(vi.mocked(handle.api.getState).mock.calls.length).toBeGreaterThan(getStateBefore)
    );
  });

  it('does not claim success when conflict resolution or candidate confirmation fails', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const cand1 = makeIceCandidate({ content: '矩阵乘法顺序' });
    const cand2 = makeIceCandidate({ id: 'cand2', content: '先做题再看答案', summaryId: 's2', batchId: 'b2' });
    const state = makeState({
      memories: [m1],
      summaries: [makeSummary(), makeSummary({ id: 's2', text: '摘要 2' })],
      events: [makeEvent()],
      candidates: [cand1, cand2],
      conflicts: [makeIceConflict({ existingContent: m1.content, candidateContent: cand1.content })],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    vi.mocked(handle.api.resolveConflict).mockResolvedValueOnce(false);
    vi.mocked(handle.api.confirmCandidate).mockResolvedValueOnce(undefined as never);
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('冲突');
    clickButton('保留原记忆');
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('处理冲突失败')
    );
    expect(document.body.textContent).not.toContain('已保留原记忆，丢弃候选。');

    openTab('候选');
    clickButton('确认', q('#mem-cand-cand2'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('确认候选失败')
    );
    expect(document.body.textContent).not.toContain('已确认候选记忆，AI 会开始参考这条。');
  });

  it('cleans Ice conflicts referencing a forgotten memory through rejectCandidate', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const cand1 = makeIceCandidate({ id: 'cand1' });
    const state = makeState({
      memories: [m1],
      summaries: [makeSummary()],
      events: [makeEvent()],
      candidates: [cand1],
      conflicts: [makeIceConflict({ candidateContent: cand1.content })],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    vi.mocked(handle.api.deleteMemory).mockImplementation(async (id: string) => {
      handle.state.current = makeState({
        ...handle.state.current,
        memories: handle.state.current.memories.filter((memory) => memory.id !== id)
      });
      return true;
    });
    vi.mocked(handle.api.rejectCandidate).mockImplementation(async (candidateId: string) => {
      const current = handle.state.current;
      if (!current.candidates.some((candidate) => candidate.id === candidateId)) return false;
      handle.state.current = makeState({
        ...current,
        candidates: current.candidates.filter((candidate) => candidate.id !== candidateId),
        conflicts: current.conflicts.filter((conflict) => conflict.candidateMemoryId !== candidateId)
      });
      return true;
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    const getStateBefore = vi.mocked(handle.api.getState).mock.calls.length;
    clickButton('忘记', q('#mem-m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() => expect(handle.api.rejectCandidate).toHaveBeenCalledWith('cand1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清理 1 条关联的整理候选与冲突')
    );
    expect(vi.mocked(handle.api.getState).mock.calls.length).toBeGreaterThan(getStateBefore);
    openTab('冲突');
    expect(document.body.textContent).toContain('没有待处理的记忆冲突');
  });

  it('marks conflicts stale and reports cleanup failure honestly when rejectCandidate fails', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const cand1 = makeIceCandidate({ id: 'cand1' });
    const state = makeState({
      memories: [m1],
      summaries: [makeSummary()],
      events: [makeEvent()],
      candidates: [cand1],
      conflicts: [makeIceConflict({ candidateContent: cand1.content })],
      batches: [makeBatch()]
    });
    const handle = makeApi({ state });
    vi.mocked(handle.api.deleteMemory).mockImplementation(async (id: string) => {
      handle.state.current = makeState({
        ...handle.state.current,
        memories: handle.state.current.memories.filter((memory) => memory.id !== id)
      });
      return true;
    });
    vi.mocked(handle.api.rejectCandidate).mockRejectedValueOnce(new Error('写入失败'));
    vi.mocked(handle.api.rejectCandidate).mockImplementationOnce(async () => {
      const current = handle.state.current;
      handle.state.current = makeState({
        ...current,
        candidates: [],
        conflicts: []
      });
      return true;
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    clickButton('忘记', q('#mem-m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(
        '关联的整理冲突未能清理'
      )
    );
    expect(document.body.textContent).not.toContain('已清理 1 条关联的整理候选与冲突');
    openTab('冲突');
    expect(document.body.textContent).toContain('已失效冲突（1）');
    expect(document.body.textContent).toContain('已失效');
    expect(
      Array.from(document.querySelectorAll('button')).some((button) =>
        button.textContent?.includes('保留原记忆')
      )
    ).toBe(false);
    clickButton('忽略候选并移除该冲突');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已移除失效冲突及其候选记忆。')
    );
    expect(document.body.textContent).toContain('没有待处理的记忆冲突');
  });
});

describe('MemoryCenter accessibility', () => {
  function dataState() {
    const e1 = makeEvent({ id: 'e1', spaceId: 'sp1' });
    const s1 = makeSummary({ id: 's1', eventIds: ['e1'], spaceId: 'sp1' });
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1' });
    return makeState({
      events: [e1],
      summaries: [s1],
      memories: [m1],
      batches: [makeBatch({ summaryIds: ['s1'], candidateIds: [], conflictIds: [] })]
    });
  }

  it('makes the clear confirmation an accessible modal alertdialog with focus and Escape', async () => {
    const handle = makeApi({ state: dataState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('行为与摘要');
    clickButton('清除…');
    const dialog = q('[role="alertdialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(labelledBy && q(`#${labelledBy}`).textContent).toBeTruthy();
    expect(describedBy && q(`#${describedBy}`).textContent).toContain('清除全部');
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('确认清除'));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('清除…'));
    expect(handle.api.clearJournal).not.toHaveBeenCalled();
  });

  it('makes forget confirmation an accessible modal alertdialog and restores focus on Escape/cancel', async () => {
    const m1 = makeMemory({ id: 'm1', content: '可以忘记的偏好' });
    const handle = makeApi({ state: makeState({ memories: [m1] }) });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('可以忘记的偏好'));
    clickButton('忘记', q('#mem-m1'));
    const dialog = q('#mem-m1 [role="alertdialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const titleId = dialog.getAttribute('aria-labelledby');
    const descId = dialog.getAttribute('aria-describedby');
    expect(titleId && q(`#${titleId}`).textContent).toContain('忘记');
    expect(descId && q(`#${descId}`).textContent).toContain('回收站');
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('确认忘记'));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(document.querySelector('#mem-m1 [role="alertdialog"]')).toBeNull());
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('aria-label')).toBe('忘记这条记忆')
    );
    expect(handle.api.deleteMemory).not.toHaveBeenCalled();

    clickButton('忘记', q('#mem-m1'));
    clickButton('取消', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('aria-label')).toBe('忘记这条记忆')
    );
  });

  it('moves focus into the edit form and returns it to the edit button on cancel and save', async () => {
    const m1 = makeMemory({ id: 'm1', content: '讲证明前先给直觉' });
    const handle = makeApi({ state: makeState({ memories: [m1] }) });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    clickButton('编辑', q('#mem-m1'));
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('记忆内容'));
    clickButton('取消', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-memory-action')).toBe('edit')
    );

    clickButton('编辑', q('#mem-m1'));
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('记忆内容'));
    setFieldValue(
      q<HTMLTextAreaElement>('#mem-m1 textarea[aria-label="记忆内容"]'),
      '讲证明前先给直觉，再给反例'
    );
    clickButton('保存', q('#mem-m1'));
    await vi.waitFor(() => expect(handle.api.updateMemory).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-memory-action')).toBe('edit')
    );
  });

  it('supports roving tabindex and arrow/Home/End navigation on the tablist', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(tabByText('已确认')).toBeTruthy());
    const confirmed = tabByText('已确认');
    expect(confirmed.tabIndex).toBe(0);
    expect(tabByText('候选').tabIndex).toBe(-1);
    confirmed.focus();
    confirmed.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('候选').getAttribute('aria-selected')).toBe('true'));
    await vi.waitFor(() => expect(document.activeElement).toBe(tabByText('候选')));
    expect(tabByText('候选').tabIndex).toBe(0);
    expect(tabByText('已确认').tabIndex).toBe(-1);

    tabByText('候选').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('行为与摘要').getAttribute('aria-selected')).toBe('true'));
    await vi.waitFor(() => expect(document.activeElement).toBe(tabByText('行为与摘要')));
    tabByText('行为与摘要').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    );
    flushSync();
    await vi.waitFor(() => expect(tabByText('已确认').getAttribute('aria-selected')).toBe('true'));
    await vi.waitFor(() => expect(document.activeElement).toBe(tabByText('已确认')));

    tabByText('已确认').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('行为与摘要').getAttribute('aria-selected')).toBe('true'));
    tabByText('行为与摘要').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('已确认').getAttribute('aria-selected')).toBe('true'));
  });
});

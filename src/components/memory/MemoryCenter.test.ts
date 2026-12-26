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
  makeProfile,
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

function openManage() {
  const btn = document.querySelector<HTMLButtonElement>('button[aria-label="管理"]');
  if (!btn) throw new Error('Manage button not found');
  if (btn.getAttribute('aria-expanded') !== 'true') {
    btn.click();
    flushSync();
  }
}

function openOrganizeMenu() {
  const btn = q<HTMLButtonElement>('button.organize-btn');
  if (btn.getAttribute('aria-expanded') !== 'true') {
    btn.click();
    flushSync();
  }
}

function openFilterBar() {
  if (document.querySelector('.light-filter-bar')) return;
  const trigger = q<HTMLButtonElement>('button[aria-label="筛选与搜索"]');
  trigger.click();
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

function openArchivedDrawer() {
  const details = q<HTMLDetailsElement>('details.archived-drawer');
  if (!details.open) {
    details.querySelector('summary')?.click();
    flushSync();
  }
  return details;
}

describe('MemoryCenter classification, archive drawer and adaptive filters', () => {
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

  it('converges to 3 intuitive tabs with inline conflicts at top of 待确认 and archived drawer under 已记住', async () => {
    const handle = makeApi({ state: richState(), spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })] });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    expect(tabs).toHaveLength(3);
    expect(tabByText('已记住').textContent).toContain('2');
    // 2 candidates + 1 unresolved conflict = 3 pending items
    expect(tabByText('待确认').textContent).toContain('3');
    expect(tabByText('个人画像')).toBeTruthy();

    expect(document.body.textContent).toContain('依据：来自第三次对话');
    const confirmedCard = q<HTMLLIElement>('#mem-m1');
    expect(confirmedCard.querySelector('.meta-line')?.textContent).not.toContain('置信度');
    expect(confirmedCard.querySelector('details')?.textContent).toContain('置信度：82%');
    expect(confirmedCard.querySelector('details')?.textContent).toContain('来源记录：src-m1');
    expect(document.body.textContent).toContain('最近一次被 AI 用到');
    expect(document.body.textContent).toContain('期末目标 90 分');

    // Archived memories live in a calm collapsible section at bottom of 已记住
    const archivedDrawer = openArchivedDrawer();
    expect(archivedDrawer.textContent).toContain('不再使用的记忆（1）');
    expect(archivedDrawer.textContent).toContain('旧习惯：晚上复习');
    expect(buttonIn(q('#mem-m4'), '重新启用')).toBeTruthy();

    // Pending tab shows conflicts gently on top, followed by candidates
    openTab('待确认');
    const conflictSection = q<HTMLElement>('.conflict-section');
    expect(conflictSection.textContent).toContain('和之前不一致（1）');
    expect(conflictSection.textContent).toContain('之前的记录（已记住）');
    expect(conflictSection.textContent).toContain('新的说法');
    const conflictCard = q<HTMLElement>('[data-conflict-id="cf1"]');
    expect(conflictCard.querySelector('.conflict-compare')?.textContent).not.toContain('置信度');
    expect(conflictCard.querySelector('details')?.textContent).toContain('置信度：60%');
    expect(buttonIn(conflictCard, '保留旧的')).toBeTruthy();
    expect(buttonIn(conflictCard, '换成新的')).toBeTruthy();
    expect(buttonIn(conflictCard, '合并…')).toBeTruthy();
    expect(buttonIn(conflictCard, '两条都保留')).toBeTruthy();

    expect(document.body.textContent).toContain('矩阵乘法顺序');
    expect(document.body.textContent).toContain('特征值与特征向量别混');
    expect(document.body.textContent).toContain('来源证据：evt-src-1');
    expect(document.body.textContent).toContain('要不要记住这条？');
    expect(document.body.textContent).toContain('摘要：用户提到矩阵乘法顺序容易混');
    const conflictedCard = q<HTMLLIElement>('#mem-cand-cand1');
    expect(conflictedCard.textContent).toContain('去处理不一致');
    expect(Array.from(conflictedCard.querySelectorAll('button')).some((b) => b.textContent?.trim() === '记住')).toBe(
      false
    );
    const storeCandidateCard = q<HTMLLIElement>('#mem-m3');
    expect(buttonIn(storeCandidateCard, '记住')).toBeTruthy();
  });

  it('hides the filter bar when memory count is small, opens on demand, and auto-shows when memories grow', async () => {
    const handle = makeApi({
      state: richState(),
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    // 5 total records (< 6 threshold): calm blank space, filter bar hidden by default
    expect(document.querySelector('.light-filter-bar')).toBeNull();
    openFilterBar();
    expect(document.querySelector('.light-filter-bar')).not.toBeNull();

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

    // Auto-shows when >= 6 memories
    unmount(app!);
    app = null;
    document.body.innerHTML = '';
    const many = Array.from({ length: 6 }, (_, i) =>
      makeMemory({ id: `m${i + 1}`, content: `记忆条目 ${i + 1}` })
    );
    const bigHandle = makeApi({ state: makeState({ memories: many }), spaces: [makeSpace()] });
    mountCenter({ api: bigHandle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('记忆条目 1'));
    expect(document.querySelector('.light-filter-bar')).not.toBeNull();
  });

  it('does not render conflict section or archived drawer when none exist', async () => {
    const handle = makeApi({
      state: makeState({ memories: [makeMemory({ id: 'm1', content: '唯一一条记忆' })] }),
      spaces: [makeSpace()]
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('唯一一条记忆'));
    expect(document.querySelector('details.archived-drawer')).toBeNull();

    openTab('待确认');
    expect(document.querySelector('.conflict-section')).toBeNull();
    expect(document.body.textContent).toContain('暂无待确认的记忆');
  });
});

describe('MemoryCenter converged header actions and extraction menu', () => {
  it('converges top actions into 整理记忆 menu + 手动记一条 + 管理 drawer with a single master switch', async () => {
    const handle = makeApi({ state: makeState(), spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })] });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(tabByText('已记住')).toBeTruthy());

    const tabTexts = Array.from(document.querySelectorAll('[role="tab"]')).map((t) => t.textContent ?? '');
    expect(tabTexts.map((t) => t.trim())).toEqual(['已记住', '待确认', '个人画像']);
    expect(tabTexts.some((text) => /已确认|候选|已归档|冲突|行为与摘要|高级/.test(text))).toBe(false);

    // Master switch is calmly tucked inside the manage drawer (no giant top switch card when enabled)
    expect(document.querySelectorAll('button[role="switch"]')).toHaveLength(0);
    openManage();
    expect(document.querySelectorAll('button[role="switch"]')).toHaveLength(1);
    expect(q<HTMLButtonElement>('button[role="switch"]').getAttribute('aria-label')).toBe('让 AI 使用学习记忆');
  });

  it('lets the user extract memories from this course conversation in space mode via the 整理记忆 menu', async () => {
    const onChanged = vi.fn();
    const handle = makeApi({
      state: makeState(),
      spaces: [makeSpace()],
      enabled: true
    });
    vi.mocked(handle.api.analyzeSpaceMemories!).mockResolvedValue({
      ok: true,
      message: '已提炼 1 条待确认记忆',
      created: [makeMemory({ id: 'm-new', content: '提炼出的记忆' })],
      skippedDuplicates: 0,
      conflicts: []
    });
    mountCenter({ api: handle.api, mode: 'space', spaceId: 'sp1', heading: null, onChanged });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));

    openOrganizeMenu();
    clickButton('从本课程对话提炼');
    await vi.waitFor(() => expect(handle.api.analyzeSpaceMemories).toHaveBeenCalledWith('sp1'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已提炼 1 条待确认记忆'));
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(tabByText('待确认').getAttribute('aria-selected')).toBe('true');
  });

  it('lets footprints mode choose a course directly inside the 整理记忆 menu without needing a filter bar', async () => {
    const handle = makeApi({
      state: makeState(),
      spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })]
    });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));

    openOrganizeMenu();
    const courseSelect = q<HTMLSelectElement>('select[aria-label="选择要提炼的课程"]');
    setFieldValue(courseSelect, 'sp2');
    clickButton('从「高等数学」对话提炼');
    await vi.waitFor(() => expect(handle.api.analyzeSpaceMemories).toHaveBeenCalledWith('sp2'));
  });

  it('disables AI extraction items and shows the existing AI hint when AI is not configured', async () => {
    const handle = makeApi(
      { state: makeState(), spaces: [makeSpace()] },
      { aiConfigured: vi.fn(() => false) }
    );
    mountCenter({ api: handle.api, mode: 'space', spaceId: 'sp1', heading: null });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));

    openOrganizeMenu();
    const extract = buttonIn(document, '从本课程对话提炼');
    expect(extract.disabled).toBe(true);
    expect(document.body.textContent).toContain(
      '还没配好 AI。可以用账号登录，也可以自己填 API Key；仍可手动录入与冲突检测'
    );
    extract.click();
    flushSync();
    expect(handle.api.analyzeSpaceMemories).not.toHaveBeenCalled();
  });
});

describe('MemoryCenter empty, unavailable and error states', () => {
  it('shows clear empty states for every view and the manage data panel', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));

    openTab('待确认');
    expect(document.body.textContent).toContain('暂无待确认的记忆');
    openTab('个人画像');
    expect(document.body.textContent).toContain('目前还没有足够的证据形成画像');
    openManage();
    expect(document.body.textContent).toContain('行为与对话摘要');
    expect(document.body.textContent).toContain('当前筛选：0 条事件 · 0 条摘要');
    expect(document.body.textContent).toContain('还没有整理记录');
    expect(document.body.textContent).toContain('没有符合条件的事件');
  });

  it('shows an explicit unavailable state when no core adapter is injected', () => {
    mountCenter({});
    expect(document.body.textContent).toContain('学习记忆暂不可用');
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
  it('keeps the master switch in manage drawer, shows calm paused strip and disables 整理记忆 when off', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));

    openManage();
    await vi.waitFor(() => expect(document.body.textContent).toContain('AI 正在参考你的学习记忆'));
    const toggle = q<HTMLButtonElement>('button[role="switch"][aria-label="让 AI 使用学习记忆"]');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    toggle.click();
    flushSync();
    expect(handle.api.setEnabled).toHaveBeenCalledWith(false);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(document.body.textContent).toContain('学习记忆已关闭');
    expect(document.body.textContent).toContain('已关闭：AI 不再读取记忆');
    expect(q<HTMLButtonElement>('button.organize-btn').disabled).toBe(true);

    // Closing manage drawer surfaces the quiet paused strip with quick re-enable
    clickButton('管理');
    expect(document.querySelector('.paused-strip')?.textContent).toContain('学习记忆已关闭');
    clickButton('重新开启');
    expect(handle.api.setEnabled).toHaveBeenCalledWith(true);
    expect(q<HTMLButtonElement>('button.organize-btn').disabled).toBe(false);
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
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));

    clickButton('手动记一条');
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

    const card1 = openRowActions('m1');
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

    clickButton('锁定', openRowActions('m1'));
    await vi.waitFor(() => expect(handle.api.toggleLock).toHaveBeenCalledWith('m1', true));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        '已锁定，不让自动整理改动：不会被移入「不再使用」或忘记，除非先解锁。'
      )
    );

    const lockedCard = openRowActions('m2');
    expect(lockedCard.textContent).toContain('锁定，不让自动整理改动');
    expect(buttonIn(lockedCard, '不再使用').disabled).toBe(true);
    expect(buttonIn(lockedCard, '忘记').disabled).toBe(true);
    clickButton('解锁', lockedCard);
    await vi.waitFor(() => expect(handle.api.toggleLock).toHaveBeenCalledWith('m2', false));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已解锁。'));

    clickButton('不再使用', openRowActions('m1'));
    await vi.waitFor(() => expect(handle.api.rejectMemory).toHaveBeenCalledWith('m1'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已移入「不再使用」，AI 不再参考这条。'));
  });

  it('requires confirmation before forgetting and can re-enable archived memories', async () => {
    const m1 = makeMemory({ id: 'm1', content: '可以忘记的偏好' });
    const m4 = makeMemory({ id: 'm4', status: 'rejected', content: '已归档的习惯' });
    const handle = makeApi({ state: makeState({ memories: [m1, m4] }) });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('可以忘记的偏好'));

    clickButton('忘记', openRowActions('m1'));
    expect(buttonIn(q('#mem-m1'), '确认忘记')).toBeTruthy();
    clickButton('取消', q('#mem-m1'));
    expect(handle.api.deleteMemory).not.toHaveBeenCalled();

    clickButton('忘记', openRowActions('m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() => expect(handle.api.deleteMemory).toHaveBeenCalledWith('m1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已移入回收站，30 天内可以恢复。')
    );

    openArchivedDrawer();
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

    openOrganizeMenu();
    clickButton('整理最近行为与摘要');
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
      expect(document.body.textContent).toContain('整理完成：生成 1 条待确认记忆，有 1 处和之前的记录不一致。')
    );
    expect(buttonIn(document, '查看待确认')).toBeTruthy();
    expect(buttonIn(document, '查看不一致')).toBeTruthy();
    expect(buttonIn(document, '撤销此次整理')).toBeTruthy();

    handle.state.current = makeState({ ...handle.state.current, candidates: [], conflicts: [], batches: [] });
    clickButton('撤销此次整理');
    await vi.waitFor(() => expect(handle.api.undoBatch).toHaveBeenCalledWith('b2'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已撤销这次整理：生成的待确认记忆和摘要已撤回。')
    );
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('撤销此次整理'))).toBe(
      false
    );
  });

  it('reports an empty consolidation result honestly', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));

    openOrganizeMenu();
    clickButton('整理最近行为与摘要');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('整理完成：没有新的行为或对话数据需要整理。')
    );
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('撤销此次整理'))).toBe(
      false
    );
  });

  it('confirms a clean candidate and keeps conflicted candidates routed to the inline conflict section', async () => {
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

    openTab('待确认');
    const cleanCard = q<HTMLLIElement>('#mem-cand-cand2');
    clickButton('记住', cleanCard);
    await vi.waitFor(() => expect(handle.api.confirmCandidate).toHaveBeenCalledWith('cand2'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已记住，AI 会开始参考这条。')
    );

    const blockedCard = q<HTMLLIElement>('#mem-cand-cand1');
    clickButton('去处理不一致', blockedCard);
    expect(tabByText('待确认').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-conflict-id="cf1"]')).not.toBeNull();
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
      openTab('待确认');
      clickButton('保留旧的');
      await vi.waitFor(() =>
        expect(handle.api.resolveConflict).toHaveBeenCalledWith('cf1', 'keep_existing', undefined)
      );
      await vi.waitFor(() => expect(document.body.textContent).toContain('已保留旧的记录，丢弃了新的说法。'));
      unmount(app!);
      app = null;
      document.body.innerHTML = '';
    }

    {
      const handle = setup();
      await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
      openTab('待确认');
      clickButton('换成新的');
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
      openTab('待确认');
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
      openTab('待确认');
      clickButton('两条都保留');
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

    openTab('待确认');
    expect(buttonIn(document, '换成新的').disabled).toBe(true);
    expect(buttonIn(document, '合并…').disabled).toBe(true);
    expect(buttonIn(document, '保留旧的').disabled).toBe(false);
    clickButton('保留旧的');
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

    clickButton('不再使用', openRowActions('m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('该记忆已锁定')
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));

    openTab('待确认');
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

    openTab('待确认');
    await vi.waitFor(() => expect(document.body.textContent).toContain('重复或矛盾检查'));
    clickButton('换成新的');
    await vi.waitFor(() => expect(handle.api.confirmMemory).toHaveBeenCalledWith('m2'));
    await vi.waitFor(() => expect(handle.api.rejectMemory).toHaveBeenCalledWith('m1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已处理：保留了选定的记忆，另一条移入「不再使用」。')
    );
  });

  it('runs duplicate/contradiction checks when a course-scoped memory center opens from footprints', async () => {
    const m1 = makeMemory({ id: 'm1', content: '矩阵可以交换', category: 'confusion' });
    const m2 = makeMemory({ id: 'm2', status: 'candidate', content: '矩阵一般不可以交换', category: 'confusion' });
    const detected: MemoryConflictDetail = {
      id: 'detected-footprints',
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
      { state: makeState({ memories: [m1, m2] }), spaces: [makeSpace({ id: 'sp1', name: '线性代数' })] },
      { detectConflicts: vi.fn(async () => [detected]) }
    );
    mountCenter({ api: handle.api, mode: 'footprints', spaceId: 'sp1' });
    await vi.waitFor(() => expect(handle.api.detectConflicts).toHaveBeenCalledWith('sp1'));
    await vi.waitFor(() => expect(tabByText('待确认').textContent).toContain('2'));
    openTab('待确认');
    expect(document.body.textContent).toContain('重复或矛盾检查');
  });
});

describe('MemoryDataPanel inside MemoryCenter manage drawer', () => {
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

    openManage();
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

    openManage();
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

    openManage();
    clickButton('撤销批次');
    await vi.waitFor(() => expect(handle.api.undoBatch).toHaveBeenCalledWith('b1'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已撤销该次整理：生成的候选与摘要已撤回。'));

    const switches = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="switch"]'));
    expect(switches).toHaveLength(1);
    const autoSwitch = switches[0];
    expect(autoSwitch.getAttribute('aria-label')).toBe('让 AI 使用学习记忆');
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
    openManage();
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
    openManage();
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
    openManage();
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
    openManage();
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
    openManage();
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
    openManage();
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
    openManage();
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
    openManage();
    setFieldValue(q<HTMLSelectElement>('select[aria-label="清除范围"]'), 'memories');
    clickButton('清除…');
    clickButton('确认清除', q('[role="alertdialog"]'));
    await vi.waitFor(() => expect(handle.api.rejectCandidate).toHaveBeenCalledWith('cand1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清理 1 条关联的整理候选与冲突')
    );
    openTab('待确认');
    expect(document.querySelector('.conflict-section')).toBeNull();
    expect(document.body.textContent).toContain('暂无待确认的记忆');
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
    openManage();
    setFieldValue(q<HTMLSelectElement>('select[aria-label="清除范围"]'), 'memories');
    clickButton('清除…');
    clickButton('确认清除', q('[role="alertdialog"]'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('关联的整理冲突未能清理')
    );
    expect(document.body.textContent).not.toContain('已清理 1 条关联的整理候选与冲突');
    openTab('待确认');
    expect(document.body.textContent).toContain('已过时的不一致（1）');
    expect(document.body.textContent).toContain('已过时');
    expect(
      Array.from(document.querySelectorAll('button')).some((button) =>
        button.textContent?.includes('保留旧的')
      )
    ).toBe(false);
    expect(buttonIn(document, '忽略并移除这条不一致')).toBeTruthy();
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
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));
    clickButton('手动记一条');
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
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));
    clickButton('手动记一条');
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

    clickButton('编辑', openRowActions('m1'));
    setFieldValue(q<HTMLTextAreaElement>('#mem-m1 textarea[aria-label="记忆内容"]'), '访问 https://example.com/x 查看');
    clickButton('保存', q('#mem-m1'));
    expect(handle.api.updateMemory).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('敏感信息');
    expect(document.querySelector('#mem-m1 textarea[aria-label="记忆内容"]')).toBeTruthy();
    clickButton('取消', q('#mem-m1'));

    clickButton('编辑', openRowActions('m2'));
    setFieldValue(q<HTMLTextAreaElement>('#mem-m2 textarea[aria-label="记忆内容"]'), 'password=abc123');
    clickButton('保存', q('#mem-m2'));
    expect(handle.api.updateMemory).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('敏感信息');
    clickButton('取消', q('#mem-m2'));

    openTab('待确认');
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

    clickButton('编辑', openRowActions('m1'));
    setFieldValue(q<HTMLTextAreaElement>('#mem-m1 textarea[aria-label="记忆内容"]'), '新的内容');
    clickButton('保存', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('保存失败')
    );
    expect(document.body.textContent).not.toContain('已保存修改。');
    expect(document.querySelector('#mem-m1 textarea[aria-label="记忆内容"]')).toBeTruthy();
    clickButton('取消', q('#mem-m1'));

    clickButton('锁定', openRowActions('m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('锁定状态更新失败')
    );
    expect(document.body.textContent).not.toContain('已锁定，不让自动整理改动');

    clickButton('不再使用', openRowActions('m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('移入「不再使用」失败')
    );
    expect(document.body.textContent).not.toContain('已移入「不再使用」，AI 不再参考这条。');

    clickButton('忘记', openRowActions('m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('未能忘记这条记忆')
    );
    expect(document.body.textContent).not.toContain('已移入回收站');

    openArchivedDrawer();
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

    openTab('待确认');
    clickButton('保留旧的');
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('处理不一致失败')
    );
    expect(document.body.textContent).not.toContain('已保留旧的记录，丢弃了新的说法。');

    clickButton('记住', q('#mem-cand-cand2'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('记住失败')
    );
    expect(document.body.textContent).not.toContain('已记住，AI 会开始参考这条。');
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
    clickButton('忘记', openRowActions('m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() => expect(handle.api.rejectCandidate).toHaveBeenCalledWith('cand1'));
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已清理 1 条关联的待确认记忆与不一致')
    );
    expect(vi.mocked(handle.api.getState).mock.calls.length).toBeGreaterThan(getStateBefore);
    openTab('待确认');
    expect(document.querySelector('.conflict-section')).toBeNull();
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
    clickButton('忘记', openRowActions('m1'));
    clickButton('确认忘记', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(
        '关联的不一致未能清理'
      )
    );
    expect(document.body.textContent).not.toContain('已清理 1 条关联的待确认记忆与不一致');
    openTab('待确认');
    expect(document.body.textContent).toContain('已过时的不一致（1）');
    expect(document.body.textContent).toContain('已过时');
    expect(
      Array.from(document.querySelectorAll('button')).some((button) =>
        button.textContent?.includes('保留旧的')
      )
    ).toBe(false);
    clickButton('忽略并移除这条不一致');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('已移除过时的不一致和新的说法。')
    );
    expect(document.querySelector('.conflict-section')).toBeNull();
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
    openManage();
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
    clickButton('忘记', openRowActions('m1'));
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

    clickButton('忘记', openRowActions('m1'));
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
    clickButton('编辑', openRowActions('m1'));
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('记忆内容'));
    clickButton('取消', q('#mem-m1'));
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-memory-action')).toBe('edit')
    );

    clickButton('编辑', openRowActions('m1'));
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

  it('supports roving tabindex and arrow/Home/End navigation across the 3 tabs', async () => {
    const handle = makeApi({ state: makeState() });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(tabByText('已记住')).toBeTruthy());
    const confirmed = tabByText('已记住');
    expect(confirmed.tabIndex).toBe(0);
    expect(tabByText('待确认').tabIndex).toBe(-1);
    confirmed.focus();
    confirmed.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('待确认').getAttribute('aria-selected')).toBe('true'));
    await vi.waitFor(() => expect(document.activeElement).toBe(tabByText('待确认')));
    expect(tabByText('待确认').tabIndex).toBe(0);
    expect(tabByText('已记住').tabIndex).toBe(-1);

    tabByText('待确认').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('个人画像').getAttribute('aria-selected')).toBe('true'));
    await vi.waitFor(() => expect(document.activeElement).toBe(tabByText('个人画像')));
    tabByText('个人画像').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    );
    flushSync();
    await vi.waitFor(() => expect(tabByText('已记住').getAttribute('aria-selected')).toBe('true'));
    await vi.waitFor(() => expect(document.activeElement).toBe(tabByText('已记住')));

    tabByText('已记住').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('个人画像').getAttribute('aria-selected')).toBe('true'));
    tabByText('个人画像').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(tabByText('已记住').getAttribute('aria-selected')).toBe('true'));
  });
});

describe('MemoryCenter learner profile, evidence dates and AI organization', () => {
  it('shows only populated profile dimensions as cards and keeps sparse/unknown dimensions calmly tucked away', async () => {
    const updatedAt = new Date(2026, 11, 20, 12, 0, 0).getTime();
    const handle = makeApi(
      { state: makeState(), spaces: [makeSpace(), makeSpace({ id: 'sp2', name: '高等数学' })] },
      {
        buildLearnerProfile: vi.fn(async (scope: string | null | undefined) =>
          makeProfile({
            sections: {
              identity: [
                {
                  text: '大三计算机专业学生',
                  section: 'identity',
                  memoryIds: ['m-id'],
                  evidence: '我是大三计算机的',
                  scope: scope === 'sp1' ? 'space' : 'global',
                  spaceId: scope === 'sp1' ? 'sp1' : null,
                  confidence: 0.9,
                  updatedAt
                }
              ],
              goal: [],
              preference: [],
              habit: [],
              confusion: [],
              english: []
            },
            unknown: [
              '尚未确定学习目标或考试目标',
              '英语学习证据还不足，画像暂不推断英语水平或薄弱项'
            ]
          })
        )
      }
    );
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(tabByText('已记住')).toBeTruthy());
    openTab('个人画像');
    await vi.waitFor(() => expect(document.body.textContent).toContain('大三计算机专业学生'));
    expect(handle.api.buildLearnerProfile).toHaveBeenCalledWith(undefined);
    // Only the populated section gets a card (no 5 empty white cards)
    expect(document.querySelectorAll('.profile-card')).toHaveLength(1);
    expect(document.body.textContent).toContain('依据：我是大三计算机的');
    expect(document.body.textContent).toContain('全局 · 2026-12-20');
    expect(document.body.textContent).toContain('尚未确定学习目标或考试目标');
    const englishUnknown = q<HTMLElement>('details.profile-unknown [data-profile-section="english"]');
    expect(englishUnknown.textContent).toContain('英语学习证据还不足');
    expect(englishUnknown.textContent).not.toContain('尚未提及身份背景');
    expect(document.body.textContent).toContain('刷新画像');

    setFieldValue(q<HTMLSelectElement>('select[aria-label="按课程筛选"]'), 'sp1');
    await vi.waitFor(() =>
      expect(handle.api.buildLearnerProfile).toHaveBeenCalledWith('sp1')
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('概率论 · 2026-12-20'));
  });

  it('shows conflict evidence quotes and record dates on both sides', async () => {
    const existingAt = new Date(2026, 11, 20, 12, 0, 0).getTime();
    const candidateAt = new Date(2026, 11, 22, 12, 0, 0).getTime();
    const m1 = makeMemory({ id: 'm1', spaceId: 'sp1', content: '讲证明前先给直觉', evidence: '第三次对话原句' });
    const state = makeState({
      memories: [m1],
      candidates: [makeIceCandidate({ id: 'cand1', spaceId: 'sp1', content: '希望直接看推导' })],
      conflicts: [
        makeIceConflict({
          candidateMemoryId: 'cand1',
          candidateContent: '希望直接看推导',
          existingEvidence: '第三次对话原句',
          candidateEvidence: '昨天说希望直接看推导',
          existingUpdatedAt: existingAt,
          candidateUpdatedAt: candidateAt
        })
      ]
    });
    const handle = makeApi({ state });
    mountCenter({ api: handle.api });
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲证明前先给直觉'));
    openTab('待确认');
    expect(document.body.textContent).toContain('依据：第三次对话原句');
    expect(document.body.textContent).toContain('依据：昨天说希望直接看推导');
    expect(document.body.textContent).toContain('记录于 2026-12-20');
    expect(document.body.textContent).toContain('记录于 2026-12-22');
  });

  it('organizes memories with AI as an undoable batch of candidates and conflicts', async () => {
    const onChanged = vi.fn();
    const handle = makeApi({ state: makeState(), spaces: [makeSpace()] });
    vi.mocked(handle.api.organizeMemoriesWithAi!).mockImplementation(async () => {
      const batch = makeBatch({
        id: 'b-ai',
        summaryIds: [],
        candidateIds: ['cand-ai'],
        conflictIds: ['cf-ai'],
        organizedWithAi: true
      });
      handle.state.current = makeState({ ...handle.state.current, batches: [batch] });
      return {
        ok: true,
        message: 'AI 整理完成：生成 1 条待确认记忆，有 1 处需要你确认。',
        batch,
        createdCandidateIds: ['cand-ai'],
        conflictIds: ['cf-ai'],
        notes: []
      };
    });
    mountCenter({ api: handle.api, onChanged });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));
    openOrganizeMenu();
    clickButton('AI 归并整理');
    await vi.waitFor(() =>
      expect(handle.api.organizeMemoriesWithAi).toHaveBeenCalledWith({ includeGlobal: true })
    );
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('AI 整理完成：生成 1 条待确认记忆，有 1 处需要你确认。')
    );
    expect(document.querySelector('.batch-banner')?.textContent).toContain(
      'AI 整理完成：生成 1 条待确认记忆，有 1 处需要你确认。'
    );
    expect(buttonIn(document, '撤销此次整理')).toBeTruthy();
    expect(onChanged).toHaveBeenCalled();
  });

  it('extracts global memories from all conversations in footprints mode', async () => {
    const onChanged = vi.fn();
    const handle = makeApi({ state: makeState(), spaces: [makeSpace()] });
    vi.mocked(handle.api.analyzeLearnerMemories!).mockResolvedValue({
      ok: true,
      message: '已提取 1 条候选记忆。',
      created: [makeMemory({ id: 'm-global', spaceId: null, content: '英语目标是六级 550' })],
      skippedDuplicates: 0,
      conflicts: []
    });
    mountCenter({ api: handle.api, onChanged });
    await vi.waitFor(() => expect(document.body.textContent).toContain('还没有已记住的记忆'));
    openOrganizeMenu();
    clickButton('从全部对话提炼');
    await vi.waitFor(() =>
      expect(handle.api.analyzeLearnerMemories).toHaveBeenCalledWith({ spaceId: null })
    );
    await vi.waitFor(() => expect(document.body.textContent).toContain('已提取 1 条候选记忆。'));
    expect(tabByText('待确认').getAttribute('aria-selected')).toBe('true');
    expect(onChanged).toHaveBeenCalled();
  });
});

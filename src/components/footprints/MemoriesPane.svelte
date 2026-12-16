<script lang="ts">
  // W4: every long-term memory the AI may use, across all courses, in one place: view, correct,
  // confirm, lock, delete, and a master switch that keeps all AI features from using them.
  import {
    confirmMemory,
    createMemory,
    deleteMemory,
    isMemoryEnabled,
    isMemoryLocked,
    listMemories,
    listSpaces,
    onMemoryChanged,
    rejectMemory,
    setMemoryEnabled,
    toggleMemoryLock,
    updateMemory,
    type LongTermMemory,
    type MemoryCategory,
    type MemoryStatus,
    type StudySpace
  } from '../../lib';
  import { formatRelativeTime } from '../format';
  import Icon from '../Icon.svelte';

  interface Props {
    /** Opens a memory id coming from an AI answer ("参考了 N 条学习记忆"). */
    focusId?: string;
  }

  let { focusId }: Props = $props();

  const CATEGORY: Record<MemoryCategory, string> = {
    preference: '学习偏好', confusion: '易混概念', terminology: '专业术语', habit: '学习习惯', goal: '学习目标'
  };
  const CATEGORIES = Object.keys(CATEGORY) as MemoryCategory[];
  const STATUS: Record<MemoryStatus, string> = { confirmed: '在用', candidate: '待你确认', rejected: '已驳回' };
  const SOURCE: Record<LongTermMemory['sourceType'], string> = {
    manual: '你自己写的', chat: '从对话里提炼', exam: '从测验里归纳', reading: '从阅读里沉淀', ai: 'AI 分析'
  };

  let memories = $state<LongTermMemory[]>([]);
  let spaces = $state<StudySpace[]>([]);
  let enabled = $state(isMemoryEnabled());
  let loading = $state(true);
  let status = $state<MemoryStatus>('confirmed');
  let scope = $state<'all' | 'global' | string>('all');
  let query = $state('');
  let notice = $state('');
  let error = $state('');
  let busy = $state<string | null>(null);
  let deleting = $state<string | null>(null);

  let editingId = $state<string | null>(null);
  let editText = $state('');
  let editCategory = $state<MemoryCategory>('preference');
  let editScope = $state('');

  let adding = $state(false);
  let newText = $state('');
  let newCategory = $state<MemoryCategory>('preference');
  let newScope = $state('');

  let spaceName = $derived(new Map(spaces.map((s) => [s.id, s.name])));
  let counts = $derived({
    confirmed: memories.filter((m) => m.status === 'confirmed').length,
    candidate: memories.filter((m) => m.status === 'candidate').length,
    rejected: memories.filter((m) => m.status === 'rejected').length
  });
  let shown = $derived(memories.filter((m) =>
    m.status === status &&
    (scope === 'all' || (scope === 'global' ? !m.spaceId : m.spaceId === scope)) &&
    (!query.trim() || `${m.content} ${m.evidence ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
  ));

  async function load() {
    // Archived courses included: their memories still exist and still need a name.
    const [m, s] = await Promise.all([listMemories(), listSpaces({ includeArchived: true })]);
    memories = m;
    spaces = s;
    enabled = isMemoryEnabled();
    loading = false;
  }

  $effect(() => {
    void load();
    return onMemoryChanged(() => void load());
  });

  // Coming from an AI answer: show the memory where it lives and scroll to it.
  let focused = '';
  $effect(() => {
    const id = focusId;
    if (!id || focused === id || loading) return;
    const m = memories.find((x) => x.id === id);
    if (!m) return;
    focused = id;
    status = m.status;
    scope = 'all';
    query = '';
    queueMicrotask(() => document.getElementById(`mem-${id}`)?.scrollIntoView({ block: 'center' }));
  });

  function scopeLabel(m: LongTermMemory) {
    return m.spaceId ? (spaceName.get(m.spaceId) ?? '已删除的课程') : '全局';
  }

  async function act(id: string, fn: () => Promise<unknown>, done: string) {
    busy = id;
    error = '';
    notice = '';
    try {
      await fn();
      notice = done;
    } catch (e) {
      error = e instanceof Error ? e.message : '操作失败';
    } finally {
      busy = null;
    }
  }

  function toggleEnabled() {
    setMemoryEnabled(!enabled);
    enabled = isMemoryEnabled();
    notice = enabled ? '已开启：AI 会参考下面「在用」的记忆。' : '已关闭：AI 伴学、学习规划和双语翻译都不再使用这些记忆。记忆本身保留。';
  }

  function startEdit(m: LongTermMemory) {
    editingId = m.id;
    editText = m.content;
    editCategory = m.category;
    editScope = m.spaceId ?? '';
    deleting = null;
  }

  function saveEdit(m: LongTermMemory) {
    return act(m.id, async () => {
      await updateMemory(m.id, { content: editText, category: editCategory, spaceId: editScope || null });
      editingId = null;
    }, '已保存修改。');
  }

  function addMemory() {
    return act('new', async () => {
      await createMemory({ content: newText, category: newCategory, spaceId: newScope || null, sourceType: 'manual' });
      newText = '';
      adding = false;
      status = 'confirmed';
    }, '已添加，AI 会参考这条记忆。');
  }
</script>

<section class="switch-card" class:is-off={!enabled}>
  <div class="switch-text">
    <strong>{enabled ? 'AI 正在参考你的学习记忆' : '学习记忆已关闭'}</strong>
    <p>
      {#if enabled}
        AI 伴学、学习规划和双语翻译会参考下面「在用」的记忆，让讲解更贴合你。每次用到都会记下时间，回答下面也会标出参考了哪几条。
      {:else}
        AI 现在不会读取任何一条记忆。记忆都还在，随时可以打开。
      {/if}
    </p>
  </div>
  <label class="switch">
    <input type="checkbox" role="switch" checked={enabled} onchange={toggleEnabled} aria-label="让 AI 使用学习记忆" />
    <span>{enabled ? '开' : '关'}</span>
  </label>
</section>

<div class="toolbar">
  <div class="v-tabs" role="tablist" aria-label="记忆状态">
    {#each ['confirmed', 'candidate', 'rejected'] as const as s (s)}
      <button type="button" role="tab" class="v-tab" aria-selected={status === s} onclick={() => (status = s)}>
        {STATUS[s]}<small>{counts[s]}</small>
      </button>
    {/each}
  </div>
  <select class="v-input scope" bind:value={scope} aria-label="按课程筛选">
    <option value="all">全部课程</option>
    <option value="global">只看全局</option>
    {#each spaces as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
  </select>
  <input class="v-input search" type="search" placeholder="搜索记忆…" bind:value={query} aria-label="搜索记忆" />
  <button type="button" class="btn btn-sm" onclick={() => (adding = !adding)}><Icon name="plus" size={13} />写一条</button>
</div>

{#if adding}
  <div class="add-card">
    <textarea class="v-input" rows="2" placeholder="比如：讲证明时先给直觉，再写严格推导" bind:value={newText} aria-label="新记忆内容"></textarea>
    <div class="row">
      <select class="v-input" bind:value={newCategory} aria-label="新记忆分类">
        {#each CATEGORIES as c (c)}<option value={c}>{CATEGORY[c]}</option>{/each}
      </select>
      <select class="v-input" bind:value={newScope} aria-label="新记忆适用范围">
        <option value="">全局（所有课程）</option>
        {#each spaces as s (s.id)}<option value={s.id}>只用于 {s.name}</option>{/each}
      </select>
      <button type="button" class="btn btn-sm btn-primary" disabled={!newText.trim() || busy === 'new'} onclick={addMemory}>保存</button>
      <button type="button" class="btn btn-sm btn-ghost" onclick={() => (adding = false)}>取消</button>
    </div>
  </div>
{/if}

{#if notice}<p class="notice" role="status">{notice}</p>{/if}
{#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

{#if loading}
  <p class="v-hint">正在读取…</p>
{:else if shown.length === 0}
  <div class="v-empty">
    {#if memories.length === 0}
      <strong>还没有学习记忆</strong>在课程的「记忆」页可以让 AI 从对话里提炼候选，你确认后才会生效；也可以点「写一条」自己写。
    {:else}
      <strong>这里没有符合条件的记忆</strong>换个状态或课程看看。
    {/if}
  </div>
{:else}
  <ul class="list">
    {#each shown as m (m.id)}
      {@const locked = isMemoryLocked(m)}
      <li id={`mem-${m.id}`} class="item" class:is-focus={m.id === focusId} class:is-locked={locked}>
        <div class="meta">
          <span class="chip cat">{CATEGORY[m.category]}</span>
          <span class="chip">{scopeLabel(m)}</span>
          <span class="chip">{SOURCE[m.sourceType] ?? m.sourceType}</span>
          {#if locked}<span class="chip lock"><Icon name="pin" size={11} />已锁定</span>{/if}
        </div>

        {#if editingId === m.id}
          <div class="edit">
            <textarea class="v-input" rows="3" bind:value={editText} aria-label="记忆内容"></textarea>
            <div class="row">
              <select class="v-input" bind:value={editCategory} aria-label="记忆分类">
                {#each CATEGORIES as c (c)}<option value={c}>{CATEGORY[c]}</option>{/each}
              </select>
              <select class="v-input" bind:value={editScope} aria-label="适用范围">
                <option value="">全局（所有课程）</option>
                {#each spaces as s (s.id)}<option value={s.id}>只用于 {s.name}</option>{/each}
              </select>
              <button type="button" class="btn btn-sm btn-primary" disabled={!editText.trim() || busy === m.id} onclick={() => saveEdit(m)}>保存</button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => (editingId = null)}>取消</button>
            </div>
          </div>
        {:else}
          <p class="content">{m.content}</p>
        {/if}
        {#if m.evidence}<p class="evidence">依据：{m.evidence}</p>{/if}

        <div class="foot">
          <span class="when">
            {m.lastUsedAt ? `最近一次被 AI 用到：${formatRelativeTime(m.lastUsedAt)}` : m.status === 'confirmed' ? '还没被 AI 用到过' : `更新于 ${formatRelativeTime(m.updatedAt)}`}
          </span>
          <span class="actions">
            {#if editingId !== m.id}
              <button type="button" class="btn btn-sm btn-ghost" disabled={busy === m.id} onclick={() => startEdit(m)}>编辑</button>
            {/if}
            {#if m.status !== 'confirmed'}
              <button type="button" class="btn btn-sm btn-primary" disabled={busy === m.id}
                onclick={() => act(m.id, () => confirmMemory(m.id), '已确认，AI 会开始参考这条。')}>
                {m.status === 'rejected' ? '重新启用' : '确认'}
              </button>
            {/if}
            {#if m.status !== 'rejected'}
              <button type="button" class="btn btn-sm btn-ghost" disabled={busy === m.id}
                onclick={() => act(m.id, () => toggleMemoryLock(m.id, !locked), locked ? '已解锁。' : '已锁定：不会被驳回或删除，除非先解锁。')}>
                {locked ? '解锁' : '锁定'}
              </button>
              <button type="button" class="btn btn-sm btn-ghost" disabled={busy === m.id || locked} title={locked ? '先解锁才能驳回' : '不再让 AI 参考这条'}
                onclick={() => act(m.id, () => rejectMemory(m.id), '已驳回，AI 不再参考这条。')}>
                {m.status === 'candidate' ? '不对' : '停用'}
              </button>
            {/if}
            {#if deleting === m.id}
              <button type="button" class="btn btn-sm btn-danger" disabled={busy === m.id}
                onclick={() => act(m.id, async () => { await deleteMemory(m.id); deleting = null; }, '已移入回收站，30 天内可以恢复。')}>确认删除</button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => (deleting = null)}>取消</button>
            {:else}
              <button type="button" class="icon-btn" aria-label="删除这条记忆" title={locked ? '先解锁才能删除' : '移入回收站'}
                disabled={busy === m.id || locked} onclick={() => (deleting = m.id)}><Icon name="trash" size={15} /></button>
            {/if}
          </span>
        </div>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .switch-card { display: flex; align-items: center; gap: 16px; padding: 16px 18px; margin-bottom: 16px; border-radius: 12px;
    background: var(--paper-2); border: 1px solid var(--rule); }
  .switch-card.is-off { background: var(--paper); border-style: dashed; }
  .switch-text { flex: 1; min-width: 0; }
  .switch-text strong { font-size: 15px; }
  .switch-text p { margin: 4px 0 0; font-size: 13px; color: var(--ink-2); line-height: 1.6; }
  .switch { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-2); cursor: pointer; }
  .switch input { appearance: none; width: 40px; height: 22px; border-radius: 999px; background: var(--rule); position: relative;
    cursor: pointer; transition: background 0.15s; margin: 0; }
  .switch input::after { content: ''; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%;
    background: #fff; transition: transform 0.15s; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2); }
  .switch input:checked { background: var(--green-700, #1d6b48); }
  .switch input:checked::after { transform: translateX(18px); }
  .switch input:focus-visible { outline: 2px solid var(--color-cyan, #4aa3c7); outline-offset: 2px; }

  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
  .toolbar .v-tabs { flex: 1 1 auto; }
  .v-tab small { margin-left: 4px; font-size: 11px; color: var(--ink-3); }
  .scope { width: auto; max-width: 200px; }
  .search { width: 180px; }

  .add-card, .edit { display: flex; flex-direction: column; gap: 8px; }
  .add-card { padding: 12px 14px; margin-bottom: 12px; border-radius: 10px; border: 1px solid var(--rule); background: var(--paper-2); }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .row select { width: auto; max-width: 220px; }
  .notice { margin: 0 0 10px; font-size: 13px; color: var(--success, #1d6b48); }

  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .item { padding: 12px 14px; border-radius: 10px; border: 1px solid var(--rule); background: var(--paper-2); display: flex;
    flex-direction: column; gap: 6px; scroll-margin: 80px; }
  .item.is-focus { border-color: var(--color-cyan, #4aa3c7); box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-cyan, #4aa3c7) 25%, transparent); }
  .item.is-locked { border-left: 3px solid var(--brass, #b08a3e); }
  .meta { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 3px; padding: 1px 8px; border-radius: 999px; font-size: 11.5px;
    color: var(--ink-2); background: var(--paper); border: 1px solid var(--rule); }
  .chip.cat { color: var(--green-700); border-color: transparent; background: var(--primary-wash); }
  .content { margin: 0; font-size: 14.5px; line-height: 1.6; color: var(--ink); overflow-wrap: anywhere; }
  .evidence { margin: 0; font-size: 12.5px; color: var(--ink-3); overflow-wrap: anywhere; }
  .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .when { font-size: 12px; color: var(--ink-3); }
  .actions { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; }
</style>

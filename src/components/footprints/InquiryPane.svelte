<script lang="ts">
  import Guide from '../Guide.svelte';
  import { tick, untrack } from 'svelte';
  import {
    classifyInquiryGap,
    deleteInquiry,
    isUtilityPrompt,
    listArticles,
    listChatMessages,
    listInquiries,
    listLessons,
    listSpaces,
    onInquiriesChanged,
    updateInquiry,
    type ChatMessage,
    type GapKind,
    type Inquiry,
    type InquiryStatus,
    type Lesson,
    type StudySpace
  } from '../../lib';
  import { aiReady } from '../aiReady';
  import Icon from '../Icon.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import { thinkingModeMeta } from '../thinkingModes';
  import { GAP_LABELS, shortDate, STATUS_LABELS } from './labels';

  interface Props {
    atlas?: boolean;
    focusId?: string;
    onOpenArticle: (id: string, page?: number) => void;
    onNavigate: (hash: string) => void;
  }

  let { atlas = false, focusId, onOpenArticle, onNavigate }: Props = $props();

  let items = $state<Inquiry[]>([]);
  let spaces = $state<StudySpace[]>([]);
  let lessons = $state<Record<string, Lesson>>({});
  let articleTitles = $state<Record<string, string>>({});
  let loading = $state(true);
  let spaceFilter = $state('');
  let statusFilter = $state<InquiryStatus | 'general' | 'knowledge' | ''>('knowledge');
  let gapFilter = $state<GapKind | ''>('');
  let query = $state('');
  let expanded = $state<string | null>(null);
  let answer = $state<ChatMessage | null>(null);
  let answerState = $state<'none' | 'loading' | 'found' | 'missing'>('none');
  let busy = $state<Record<string, boolean>>({});
  let error = $state('');

  async function refresh() {
    const [list, sp, ls, articles] = await Promise.all([listInquiries(), listSpaces(), listLessons(), listArticles()]);
    // Quick starter buttons and drawing/formatting commands are not doubts. Keep them out of
    // this list unless the user explicitly marked an answer as not understood or reclassified it.
    items = list.filter((i) => !isUtilityPrompt(i.text) || i.stuckAt !== undefined ||
      i.kindSource === 'user' || i.gapSource === 'user');
    spaces = sp;
    lessons = Object.fromEntries(ls.map((l) => [l.id, l]));
    articleTitles = Object.fromEntries(articles.map((a) => [a.id, a.title]));
    loading = false;
  }

  $effect(() => {
    void refresh();
    return onInquiriesChanged(() => void refresh());
  });

  let focusedOnce: string | null = null;

  $effect(() => {
    const id = focusId;
    if (!id || loading || focusedOnce === id) return;
    focusedOnce = id;
    untrack(() => {
      void open(id, true).then(async () => {
        await tick();
        document.getElementById(`inq-${id}`)?.scrollIntoView({ block: 'center' });
      });
    });
  });

  let spaceName = $derived(Object.fromEntries(spaces.map((s) => [s.id, s.name])) as Record<string, string>);

  let matches = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) =>
      (!spaceFilter || i.spaceId === spaceFilter) &&
      (!gapFilter || (i.kind !== 'general' && i.gapKind === gapFilter)) &&
      (!q || i.text.toLowerCase().includes(q) || (i.excerpt ?? '').toLowerCase().includes(q))
    );
  });

  let filtered = $derived(matches.filter(i => !statusFilter || (statusFilter === 'general'
    ? i.kind === 'general'
    : i.kind !== 'general' && (statusFilter === 'knowledge' || i.status === statusFilter))));
  let totals = $derived.by(() => {
    const counts: Record<string, number> = { knowledge: 0, general: 0 };
    for (const i of matches) {
      if (i.kind === 'general') counts.general++;
      else {
        counts.knowledge++;
        counts[i.status] = (counts[i.status] ?? 0) + 1;
      }
    }
    return counts;
  });

  let knowledgeCount = $derived(items.filter((i) => i.kind !== 'general').length);
  let generalCount = $derived(items.length - knowledgeCount);
  let openCount = $derived(items.filter((i) => i.kind !== 'general' && i.status === 'open').length);

  function doubtTitle(item: Inquiry): string {
    const chars = Array.from((item.excerpt ?? '').trim());
    return chars.length > 96 ? chars.slice(0, 96).join('').trimEnd() + '…' : chars.join('');
  }

  async function open(id: string, keepOpen = false) {
    if (expanded === id && !keepOpen) {
      expanded = null;
      return;
    }
    expanded = id;
    answer = null;
    answerState = 'none';
    const item = items.find((i) => i.id === id);
    if (!item?.sessionId) return;
    answerState = 'loading';
    const all = await listChatMessages(item.sessionId);
    if (expanded !== id) return;
    const at = item.messageId
      ? all.findIndex((m) => m.id === item.messageId)
      : all.findIndex((m) => m.role === 'user' && m.createdAt >= item.createdAt);
    // Only the message right after the question, and only if the AI wrote it, is the answer.
    // A failed request leaves the next user question there instead.
    const next = at >= 0 ? all[at + 1] : undefined;
    if (next?.role === 'assistant' && next.content.trim()) {
      answer = next;
      answerState = 'found';
    } else {
      answerState = 'missing';
    }
  }

  async function setStatus(item: Inquiry, status: InquiryStatus) {
    await updateInquiry(item.id, { status });
  }

  async function setGap(item: Inquiry, event: Event) {
    const value = (event.currentTarget as HTMLSelectElement).value as GapKind | '';
    if (value) await updateInquiry(item.id, { gapKind: value });
  }

  async function classify(item: Inquiry) {
    if (!aiReady()) {
      error = '让 AI 判断需要先配置 AI；你也可以直接手动选一个类型。';
      return;
    }
    busy = { ...busy, [item.id]: true };
    error = '';
    try {
      await classifyInquiryGap(item.id);
    } catch (e) {
      error = e instanceof Error ? e.message : '判断失败';
    } finally {
      busy = { ...busy, [item.id]: false };
    }
  }

  function origin(item: Inquiry): { label: string; go: () => void } | null {
    if (item.lessonId && lessons[item.lessonId]) {
      const l = lessons[item.lessonId];
      return { label: l.title, go: () => onNavigate(`/lessons/${encodeURIComponent(l.id)}`) };
    }
    if (item.articleId) {
      return { label: item.page ? `原文第 ${item.page} 页` : '回到原文', go: () => onOpenArticle(item.articleId!, item.page) };
    }
    if (item.examPlanId) return { label: '备考', go: () => onNavigate(`/exam/${encodeURIComponent(item.examPlanId!)}`) };
    return null;
  }
</script>

<div class="filters" data-tour="inquiry-filters">
  <Guide id="inquiry"/>
  <input class="v-input search" type="search" bind:value={query} placeholder="搜我问过的问题" aria-label="搜索问题" />
  <select class="v-input narrow" bind:value={spaceFilter} aria-label="按课程筛选">
    <option value="">全部课程</option>
    {#each spaces as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
  </select>
  <div class="chips" role="group" aria-label="按状态筛选">
    <button type="button" class="v-chip" aria-pressed={statusFilter === ''} onclick={() => (statusFilter = '')}>全部{#if atlas}<small>{matches.length}</small>{/if}</button>
    <button type="button" class="v-chip" aria-pressed={statusFilter === 'knowledge'} onclick={() => statusFilter = 'knowledge'}>知识卡点{#if atlas}<small>{totals.knowledge}</small>{/if}</button>
    <button type="button" class="v-chip" aria-pressed={statusFilter === 'general'} onclick={() => {statusFilter = 'general'; gapFilter = '';}}>一般提问{#if atlas && !gapFilter}<small>{totals.general}</small>{/if}</button>
    {#each Object.entries(STATUS_LABELS) as [id, label] (id)}
      <button type="button" class="v-chip" aria-pressed={statusFilter === id} onclick={() => (statusFilter = id as InquiryStatus)}>{label}{#if atlas}<small>{totals[id] ?? 0}</small>{/if}</button>
    {/each}
  </div>
  <select class="v-input narrow" disabled={statusFilter === 'general'} bind:value={gapFilter} aria-label="按卡点类型筛选">
    <option value="">全部卡点</option>
    {#each Object.entries(GAP_LABELS) as [id, label] (id)}<option value={id}>{label}</option>{/each}
  </select>
</div>

{#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
{#if focusId && !loading && !items.some((i) => i.id === focusId)}
  <p class="alert alert-error" role="status">要找的那个问题已经不存在了（可能已删除）。</p>
{/if}

{#if loading}
  <p class="v-empty" role="status">正在加载…</p>
{:else if items.length === 0}
  <div class="v-empty">
    <strong>还没有需要记下的问题</strong>
    快捷提问、画图等操作请求不会占用这里（除非你把它的回答标为没懂）。真正卡住的问题会带着当时问的那一段收进来，点开能回到原来的页面和对话。
  </div>
{:else}
  <p class="v-hint count">
    {#if statusFilter === 'knowledge'}
      共 {knowledgeCount} 个知识卡点，{openCount} 个还没验证。{generalCount > 0 ? `另有 ${generalCount} 条一般提问可见。` : ''}
    {:else if statusFilter === 'general'}
      共 {generalCount} 条一般提问。
    {:else if statusFilter === ''}
      共 {items.length} 个问题，{openCount} 个卡点还没验证。
    {:else}
      当前筛选 {filtered.length} 个问题。
    {/if}
  </p>
  {#if filtered.length === 0}
    <p class="v-empty">
      {#if statusFilter === 'knowledge' && knowledgeCount === 0}
        还没有知识卡点。{generalCount > 0 ? '可在上方切到「一般提问」查看其他提问记录。' : ''}
      {:else}
        没有符合筛选的问题。
      {/if}
    </p>
  {/if}
  <ul class="v-list">
    {#each filtered as item (item.id)}
      {@const from = origin(item)}
      <li id={`inq-${item.id}`} class:is-focus={item.id === focusId}>
        <button type="button" class="v-row" aria-expanded={expanded === item.id} onclick={() => open(item.id)}>
          <span class="v-row-main">
            {#if item.excerpt}
              <span class="v-row-title is-doubt">{doubtTitle(item)}</span>
              <span class="v-row-ask">问：{item.text}</span>
            {:else}
              <span class="v-row-title">{item.text}</span>
            {/if}
            <span class="v-row-meta">
              <span>{shortDate(item.createdAt)}</span>
              {#if item.spaceId && spaceName[item.spaceId]}<span>{spaceName[item.spaceId]}</span>{/if}
              {#if item.lessonId && lessons[item.lessonId]}<span>{lessons[item.lessonId].title}</span>{/if}
              {#if item.articleId && articleTitles[item.articleId]}<span>{articleTitles[item.articleId]}{item.page ? ` · 第 ${item.page} 页` : ''}</span>{/if}
              {#if item.kind !== 'general' && item.gapKind}<span>{GAP_LABELS[item.gapKind]}{item.gapSource === 'ai' ? '（AI 判断）' : ''}</span>{/if}
            </span>
          </span>
          {#if item.kind === 'general'}<span class="v-chip">一般提问</span>{:else}
          <span class="v-chip" class:is-ok={item.status !== 'open'} class:is-warn={item.status === 'open'}>{STATUS_LABELS[item.status]}</span>{/if}
        </button>
        {#if expanded === item.id}
          <div class="detail">
            {#if item.excerpt}
              <div class="doubt-card">
                <span class="doubt-label">你问的是这部分</span>
                <p>{item.excerpt}</p>
                <span class="doubt-ask">问：{item.text}</span>
              </div>
            {/if}
            {#if answerState === 'found' && answer}
              <div class="answer">
                {#if answer.thinkingMode}<span class="v-hint">当时用的是「{thinkingModeMeta(answer.thinkingMode).label}」</span>{/if}
                <div class="font-talk"><SafeMarkdown source={answer.content} compact={true} diagrams={true} /></div>
              </div>
            {:else if answerState === 'missing'}
              <p class="v-hint">当时没有收到 AI 的回复（请求可能失败了）。问题本身已经记下，可以重新去问一次。</p>
            {:else if answerState === 'loading'}
              <p class="v-hint" role="status">正在找当时的回答…</p>
            {/if}
            <div class="detail-actions">
              <select class="v-input gap-select" aria-label="问题类型" value={item.kind ?? 'knowledge'}
                onchange={(e) => updateInquiry(item.id, {kind:e.currentTarget.value === 'general' ? 'general' : 'knowledge'}).catch(() => error = '更改类型失败，请重试。')}>
                <option value="knowledge">知识卡点</option>
                <option value="general">一般提问</option>
              </select>
              {#if item.kind !== 'general'}
              {#if item.status !== 'understood'}
                <button type="button" class="btn btn-sm" onclick={() => setStatus(item, 'understood')}>懂了</button>
              {/if}
              {#if item.status !== 'verified'}
                <button type="button" class="btn btn-sm btn-primary" onclick={() => setStatus(item, 'verified')}><Icon name="check" size={16} />能独立做对了</button>
              {/if}
              {#if item.status !== 'open'}
                <button type="button" class="btn btn-sm btn-ghost" onclick={() => setStatus(item, 'open')}><Icon name="question" size={16} />还没懂</button>
              {/if}
              <select class="v-input gap-select" value={item.gapKind ?? ''} onchange={(e) => setGap(item, e)} aria-label="卡点类型">
                <option value="" disabled>卡在哪？</option>
                {#each Object.entries(GAP_LABELS) as [id, label] (id)}<option value={id}>{label}</option>{/each}
              </select>
              {#if item.gapSource !== 'user'}
                <button type="button" class="btn btn-sm btn-ghost" disabled={busy[item.id]} onclick={() => classify(item)}>
                  <Icon name="sparkles" size={13} />{busy[item.id] ? '判断中…' : '让 AI 判断'}
                </button>
              {/if}
              {/if}
              {#if from}
                <button type="button" class="btn btn-sm btn-ghost" onclick={from.go}><Icon name="external" size={13} />{from.label}</button>
              {/if}
              <button type="button" class="icon-btn" aria-label="删除这个问题" onclick={() => deleteInquiry(item.id)}>
                <Icon name="trash" size={13} />
              </button>
            </div>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .chips small { margin-left: 6px; font-size: 12px; font-variant-numeric: tabular-nums; }
  .filters { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; margin-bottom: 16px; }
  .search { flex: 1 1 220px; max-width: 340px; }
  .narrow { width: auto; min-width: 120px; }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; }
  .count { margin: 0 0 8px; }
  .v-row-ask { display: block; margin-top: 4px; font-size: 12.5px; color: var(--ink-3); line-height: 1.5; overflow-wrap: anywhere; }
  li.is-focus { background: color-mix(in srgb, var(--brass-wash, #eaf2ff) 60%, transparent); }
  .detail { padding: 4px 4px 16px; display: flex; flex-direction: column; gap: 12px; }
  .doubt-card { padding: 10px 12px; border-radius: 10px; background: var(--paper-2); border: 1px solid var(--rule); font-size: 13.5px; line-height: 1.65; }
  .doubt-label { font-size: 11.5px; font-weight: 600; color: var(--ink-2); }
  .doubt-card p { margin: 4px 0 0; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
  .doubt-ask { display: block; margin-top: 6px; font-size: 12px; color: var(--ink-3); }
  .answer { padding: 12px 14px; border-radius: 10px; background: var(--paper-2); border: 1px solid var(--rule); font-size: 14px; line-height: 1.7; }
  .detail-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .gap-select { width: auto; padding: 5px 8px; font-size: 13px; }
</style>

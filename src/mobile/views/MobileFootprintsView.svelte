<script lang="ts">
  /**
   * 足迹（二级入口）· M3 List-Detail 范式（只读）
   * - 问题归档（没懂待验证置顶）+ 只读笔记列表
   * - 手机 / 平板竖屏：单列列表 → 下钻详情（限宽 68ch 可读行宽）
   * - 平板横屏：左 360px 目录 + 右弹性正文预览
   */
  import { onMount, tick } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import {
    listInquiries,
    listNotes,
    type Inquiry,
    type KnowledgeNote,
    type NoteLayer
  } from '../../lib';
  import { androidBridge, type MobileFormFactor } from '../bridge';

  type FootprintsTab = 'inquiries' | 'notes';

  interface Props {
    formFactor: MobileFormFactor;
    onNavigate: (route: string) => void;
    onOpenIce: (context?: { prompt?: string; label?: string }) => void;
  }

  let { formFactor, onNavigate, onOpenIce }: Props = $props();

  const isLandscape = $derived(formFactor === 'tablet-landscape');
  const margin = $derived(formFactor === 'phone' ? '16' : '24');
  const columns = $derived(isLandscape ? '2' : '1');

  const TABS: { key: FootprintsTab; label: string }[] = [
    { key: 'inquiries', label: '问题归档' },
    { key: 'notes', label: '笔记' }
  ];

  const STATUS_LABELS: Record<Inquiry['status'], string> = {
    open: '没懂待验证',
    understood: '已理解',
    verified: '已确认'
  };

  const SOURCE_LABELS: Record<Inquiry['source'], string> = {
    chat: '来自问答',
    lesson: '来自课堂',
    reader: '来自阅读',
    manual: '手动记录'
  };

  const LAYER_LABELS: Record<NoteLayer, string> = {
    raw: '原始',
    digest: '摘要',
    knowledge: '知识'
  };

  let tab = $state<FootprintsTab>('inquiries');
  let inquiries = $state<Inquiry[]>([]);
  let notes = $state<KnowledgeNote[]>([]);
  let loading = $state(true);
  let selectedInquiryId = $state<string | null>(null);
  let selectedNoteId = $state<string | null>(null);
  let detailOpen = $state(false);
  let listScrollY = 0;

  const sortedInquiries = $derived(
    inquiries
      .slice()
      .sort((a, b) => {
        const aOpen = a.status === 'open' ? 0 : 1;
        const bOpen = b.status === 'open' ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;
        return b.createdAt - a.createdAt;
      })
  );
  const sortedNotes = $derived(notes.slice().sort((a, b) => b.updatedAt - a.updatedAt));

  const selectedInquiry = $derived(
    sortedInquiries.find((item) => item.id === selectedInquiryId) ?? null
  );
  const selectedNote = $derived(sortedNotes.find((item) => item.id === selectedNoteId) ?? null);
  const hasSelection = $derived(Boolean(selectedInquiry || selectedNote));
  const listVisible = $derived(isLandscape || !detailOpen || !hasSelection);
  const detailVisible = $derived(
    isLandscape ? hasSelection : detailOpen && hasSelection
  );

  const tabIndex = $derived(TABS.findIndex((item) => item.key === tab));
  const openCount = $derived(sortedInquiries.filter((item) => item.status === 'open').length);

  onMount(() => {
    void load();
  });

  async function load() {
    loading = true;
    const [inquiryRes, noteRes] = await Promise.allSettled([listInquiries(), listNotes()]);
    inquiries =
      inquiryRes.status === 'fulfilled'
        ? inquiryRes.value.filter((item) => !item.deletedAt)
        : [];
    notes =
      noteRes.status === 'fulfilled'
        ? noteRes.value.filter((item) => !item.deletedAt)
        : [];
    loading = false;
    if (isLandscape) ensureLandscapeSelection();
  }

  function ensureLandscapeSelection() {
    if (!isLandscape) return;
    if (tab === 'inquiries') {
      const first = sortedInquiries[0];
      selectedInquiryId = first ? first.id : null;
      selectedNoteId = null;
    } else {
      const first = sortedNotes[0];
      selectedNoteId = first ? first.id : null;
      selectedInquiryId = null;
    }
  }

  function selectTab(next: FootprintsTab) {
    if (next === tab) return;
    androidBridge.haptic('selection');
    tab = next;
    detailOpen = false;
    selectedInquiryId = null;
    selectedNoteId = null;
    if (isLandscape) ensureLandscapeSelection();
  }

  async function scrollWindowTo(top: number) {
    await tick();
    try {
      window.scrollTo({ top, behavior: 'auto' });
    } catch {
      // ignore environments without scrolling
    }
  }

  function openInquiry(inquiry: Inquiry) {
    androidBridge.haptic('selection');
    if (!isLandscape) {
      listScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      void scrollWindowTo(0);
    }
    selectedInquiryId = inquiry.id;
    selectedNoteId = null;
    detailOpen = true;
  }

  function openNote(note: KnowledgeNote) {
    androidBridge.haptic('selection');
    if (!isLandscape) {
      listScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      void scrollWindowTo(0);
    }
    selectedNoteId = note.id;
    selectedInquiryId = null;
    detailOpen = true;
  }

  function backToMaster() {
    androidBridge.haptic('press');
    detailOpen = false;
    if (!isLandscape) void scrollWindowTo(listScrollY);
  }

  // 手机/竖屏在详情页按系统返回键先回到列表，而不是直接退出足迹页。
  $effect(() => {
    if (isLandscape || !detailOpen || !hasSelection) return;
    return androidBridge.onSystemBack(() => {
      backToMaster();
      return true;
    });
  });

  function askIceInquiry(inquiry: Inquiry) {
    androidBridge.haptic('tap');
    const prompt = inquiry.excerpt
      ? `关于「${inquiry.excerpt}」：${inquiry.text}`
      : inquiry.text;
    onOpenIce({ prompt, label: '足迹' });
  }

  function askIceNotes() {
    androidBridge.haptic('tap');
    onOpenIce({ prompt: '帮我回顾最近的笔记，理一下知识脉络', label: '足迹' });
  }

  function formatDate(ts: number): string {
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function inquiryTitle(inquiry: Inquiry): string {
    return inquiry.excerpt || inquiry.text || '（无标题提问）';
  }

  function notePreview(note: KnowledgeNote): string {
    const flat = (note.markdown || '').replace(/\s+/g, ' ').trim();
    if (!flat) return '空白笔记';
    return flat.length > 64 ? `${flat.slice(0, 64)}…` : flat;
  }
</script>

<div
  class="m-view m-footprints m-page"
  data-view="footprints"
  data-form-factor={formFactor}
  data-margin={margin}
  data-columns={columns}
  data-has-side-pane={isLandscape ? 'true' : 'false'}
>
  <header class="m-footprints-head">
    <div class="m-head-copy">
      <h1 class="m-page-title">足迹</h1>
    </div>
    {#if openCount > 0}
      <span class="m-open-pill" data-open-count={openCount}>
        <Icon name="pin" size={13} />
        {openCount} 个卡点待验证
      </span>
    {/if}
  </header>

  <div class="m-seg" role="tablist" aria-label="足迹分类">
    <span
      class="m-seg-thumb"
      aria-hidden="true"
      style:transform={`translateX(${tabIndex * 100}%)`}
    ></span>
    {#each TABS as item (item.key)}
      <button
        type="button"
        role="tab"
        class="m-seg-btn m-pressable"
        class:is-active={tab === item.key}
        aria-selected={tab === item.key}
        data-footprints-tab={item.key}
        onclick={() => selectTab(item.key)}
      >
        <Icon name={item.key === 'inquiries' ? 'question' : 'note'} size={15} />
        {item.label}
      </button>
    {/each}
  </div>

  <div
    class="m-footprints-layout"
    class:m-list-detail={isLandscape}
  >
    {#if listVisible}
      <section
        class="m-foot-master"
        data-master-pane={isLandscape ? 'footprints' : undefined}
        aria-label={tab === 'inquiries' ? '问题归档列表' : '笔记列表'}
      >
        {#if loading}
          <div class="m-state-card m-card" data-state="loading">
            <span class="m-state-icon" aria-hidden="true"><Icon name="footprints" size={22} /></span>
            <p class="m-state-title">正在读取足迹…</p>
            <p class="m-state-sub">把问过的卡点和整理好的笔记归位。</p>
          </div>
        {:else if tab === 'inquiries'}
          {#if sortedInquiries.length === 0}
            <div class="m-state-card m-card" data-state="empty-inquiries">
              <span class="m-empty-ice" aria-hidden="true">
                <img src="./ice/ice-avatar.png" alt="" draggable="false" />
              </span>
              <p class="m-state-title">还没有提问记录</p>
              <p class="m-state-sub">在阅读、课堂或问答里问过的问题，会自动归档到这里，标记没懂后会置顶。</p>
              <button type="button" class="m-ghost-btn m-pressable" onclick={askIceNotes}>
                <Icon name="sparkles" size={15} />
                问问 Ice
              </button>
            </div>
          {:else}
            <div class="m-foot-list m-card">
              {#each sortedInquiries as inquiry (inquiry.id)}
                <button
                  type="button"
                  class="m-foot-row m-pressable"
                  class:is-selected={inquiry.id === selectedInquiryId}
                  class:is-open={inquiry.status === 'open'}
                  data-inquiry-id={inquiry.id}
                  data-status={inquiry.status}
                  onclick={() => openInquiry(inquiry)}
                >
                  <span class="m-foot-row-body">
                    <span class="m-foot-row-top">
                      <span class="m-foot-row-title">{inquiryTitle(inquiry)}</span>
                      <span class="m-foot-row-meta">
                        <span class="m-foot-status" data-status={inquiry.status}>
                          {STATUS_LABELS[inquiry.status]}
                        </span>
                        <span class="m-foot-date">{formatDate(inquiry.createdAt)}</span>
                      </span>
                    </span>
                    {#if inquiry.excerpt}
                      <span class="m-foot-row-sub">问：{inquiry.text}</span>
                    {/if}
                  </span>
                  <span class="m-foot-chevron" aria-hidden="true">
                    <Icon name="chevron-down" size={16} />
                  </span>
                </button>
              {/each}
            </div>
          {/if}
        {:else if sortedNotes.length === 0}
          <div class="m-state-card m-card" data-state="empty-notes">
            <span class="m-empty-ice" aria-hidden="true">
              <img src="./ice/academy.webp" alt="" draggable="false" />
            </span>
            <p class="m-state-title">还没有笔记</p>
            <p class="m-state-sub">下课后确认的课堂笔记或整理出的知识卡会出现在这里。</p>
            <button type="button" class="m-ghost-btn m-pressable" onclick={askIceNotes}>
              <Icon name="sparkles" size={15} />
              让 Ice 理一理
            </button>
          </div>
        {:else}
          <div class="m-foot-list m-card">
            {#each sortedNotes as note (note.id)}
              <button
                type="button"
                class="m-foot-row m-pressable"
                class:is-selected={note.id === selectedNoteId}
                data-note-id={note.id}
                onclick={() => openNote(note)}
              >
                <span class="m-foot-row-body">
                  <span class="m-foot-row-top">
                    <span class="m-foot-row-title">{note.title || '未命名笔记'}</span>
                    <span class="m-foot-row-meta">
                      <span class="m-note-layer">{LAYER_LABELS[note.layer] ?? note.layer}</span>
                      <span class="m-foot-date">{formatDate(note.updatedAt)}</span>
                    </span>
                  </span>
                  <span class="m-foot-row-sub">{notePreview(note)}</span>
                </span>
                <span class="m-foot-chevron" aria-hidden="true">
                  <Icon name="chevron-down" size={16} />
                </span>
              </button>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if detailVisible}
      {#if selectedInquiry}
        <article
          class="m-foot-detail m-card"
          data-detail-pane={isLandscape ? 'footprints' : undefined}
          data-detail-kind="inquiry"
          aria-label="问题归档详情"
        >
          {#if !isLandscape}
            <button type="button" class="m-back-btn m-pressable" onclick={backToMaster}>
              <Icon name="back" size={16} />
              返回目录
            </button>
          {/if}
          <div class="m-detail-meta-row">
            <span class="m-foot-status" data-status={selectedInquiry.status}>
              {STATUS_LABELS[selectedInquiry.status]}
            </span>
            <span class="m-foot-date">
              {SOURCE_LABELS[selectedInquiry.source]} · {formatDate(selectedInquiry.createdAt)}
            </span>
          </div>
          <h2 class="m-detail-title">{inquiryTitle(selectedInquiry)}</h2>
          {#if selectedInquiry.excerpt}
            <p class="m-detail-question">问：{selectedInquiry.text}</p>
          {/if}
          {#if selectedInquiry.gapKind}
            <p class="m-detail-gap">卡点类型：{selectedInquiry.gapKind}</p>
          {/if}
          <button
            type="button"
            class="m-primary-btn m-pressable"
            data-action="ask-ice-inquiry"
            onclick={() => askIceInquiry(selectedInquiry)}
          >
            <Icon name="sparkles" size={16} />
            让 Ice 重新讲一遍
          </button>
        </article>
      {:else if selectedNote}
        <article
          class="m-foot-detail m-card"
          data-detail-pane={isLandscape ? 'footprints' : undefined}
          data-detail-kind="note"
          aria-label="笔记预览"
        >
          {#if !isLandscape}
            <button type="button" class="m-back-btn m-pressable" onclick={backToMaster}>
              <Icon name="back" size={16} />
              返回目录
            </button>
          {/if}
          <div class="m-detail-meta-row">
            <span class="m-note-layer">{LAYER_LABELS[selectedNote.layer] ?? selectedNote.layer}</span>
            <span class="m-foot-date">更新于 {formatDate(selectedNote.updatedAt)}</span>
          </div>
          <h2 class="m-detail-title">{selectedNote.title || '未命名笔记'}</h2>
          <pre class="m-note-body" data-note-body="true">{selectedNote.markdown || '（空白笔记）'}</pre>
        </article>
      {/if}
    {/if}

    {#if isLandscape && !loading && !hasSelection}
      <aside class="m-foot-detail m-foot-placeholder m-card" data-detail-placeholder="true">
        <p class="m-placeholder-title">
          {tab === 'inquiries' ? '选择一条问题查看详情' : '选择一条笔记查看正文'}
        </p>
        <p class="m-state-sub">在左侧列表轻点即可切换，无需离开当前页。</p>
      </aside>
    {/if}
  </div>
</div>

<style>
  .m-footprints {
    padding-top: var(--m-space-2);
    overflow-x: clip;
    padding-bottom: var(--m-space-4);
  }

  .m-footprints-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--m-space-2);
    max-width: 1080px;
    margin: 0 auto var(--m-space-4);
  }

  .m-footprints[data-form-factor='tablet-landscape'] .m-footprints-head {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-head-copy {
    min-width: 0;
  }

  .m-page-title {
    margin: 0;
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--m-ink);
  }

  .m-open-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-warning-wash);
    color: var(--m-warning);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-seg {
    position: relative;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0;
    padding: 8px;
    max-width: 480px;
    margin: 0 auto var(--m-space-4);
    border-radius: 999px;
    background: color-mix(in srgb, var(--m-surface-muted) 86%, transparent);
    border: var(--m-hairline) solid var(--m-crystal-border);
    box-shadow:
      inset 0 1px 3px rgba(19, 57, 106, 0.08),
      0 1px 0 rgba(255, 255, 255, 0.8);
  }

  .m-seg-thumb {
    position: absolute;
    top: 8px;
    bottom: 8px;
    left: 8px;
    width: calc((100% - 16px) / 2);
    border-radius: 999px;
    background: var(--m-crystal-bg);
    border: var(--m-hairline) solid var(--m-crystal-border);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.98),
      0 4px 12px -4px rgba(19, 57, 106, 0.16);
    transition: transform var(--m-dur-smooth) var(--m-ease-smooth);
    will-change: transform;
  }

  .m-seg-btn {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition: color 160ms ease;
  }

  .m-seg-btn.is-active {
    color: var(--m-primary);
    font-weight: 600;
  }

  .m-footprints-layout {
    max-width: 1080px;
    margin-inline: auto;
    min-width: 0;
  }

  .m-footprints[data-form-factor='tablet-landscape'] .m-footprints-layout {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-foot-master {
    min-width: 0;
  }

  .m-state-card {
    max-width: 540px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--card-gap);
    padding: var(--card-inset);
    text-align: center;
    font-size: var(--m-type-body);
    color: var(--m-ink-2);
  }

  .m-state-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-empty-ice {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--m-accent-wash);
    border: var(--m-hairline) solid var(--m-rule);
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
  }

  .m-empty-ice img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
  }

  .m-state-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-state-sub {
    margin: 0;
    max-width: 40ch;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.55;
  }

  .m-state-card .m-ghost-btn {
    margin-top: 8px;
  }

  .m-foot-list {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .m-foot-row {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    padding: 16px;
    border: none;
    border-bottom: var(--m-hairline) solid var(--m-rule);
    background: transparent;
    text-align: left;
    cursor: pointer;
    color: var(--m-ink);
    min-width: 0;
    transition: background-color 160ms ease;
  }

  .m-foot-row:last-child {
    border-bottom: none;
  }

  .m-foot-row.is-open::before {
    content: '';
    position: absolute;
    left: 0;
    top: 12px;
    bottom: 12px;
    width: 3px;
    border-radius: 0 3px 3px 0;
    background: var(--m-warning);
  }

  .m-foot-row.is-selected {
    background: color-mix(in srgb, var(--m-accent-wash) 45%, var(--m-surface));
  }

  .m-foot-row-body {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }

  .m-foot-row-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    width: 100%;
    gap: 8px;
    min-width: 0;
  }

  .m-foot-row-meta {
    flex-shrink: 0;
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
  }

  .m-foot-chevron {
    display: inline-flex;
    align-items: center;
    align-self: center;
    color: var(--m-ink-3);
    transform: rotate(-90deg);
  }

  .m-foot-status {
    display: inline-flex;
    align-items: center;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-3);
    white-space: nowrap;
  }

  .m-foot-status[data-status='open'] {
    color: var(--m-warning);
  }

  .m-foot-status[data-status='verified'] {
    color: var(--m-success);
  }

  .m-note-layer {
    display: inline-flex;
    align-items: center;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-primary);
    white-space: nowrap;
  }

  .m-foot-date {
    display: inline-flex;
    align-items: center;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .m-foot-row-title {
    flex: 1;
    min-width: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    line-height: 1.4;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .m-foot-row-sub {
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.5;
    overflow-wrap: anywhere;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-foot-detail {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--card-gap);
    padding: var(--card-inset);
    max-width: var(--m-measure-prose);
    margin-inline: auto;
    min-width: 0;
  }

  .m-footprints[data-form-factor='tablet-landscape'] .m-foot-detail {
    margin-inline: 0;
  }

  .m-foot-placeholder {
    align-items: flex-start;
    justify-content: center;
    min-height: 160px;
  }

  .m-placeholder-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-back-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 0 16px 0 8px;
    border-radius: var(--m-radius-control);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-detail-meta-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .m-detail-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    line-height: 1.35;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-detail-question {
    margin: 0;
    padding: 8px 16px;
    border-radius: var(--m-radius-sm);
    border-left: 3px solid var(--m-accent);
    background: var(--m-surface-soft);
    font-size: var(--m-type-body);
    color: var(--m-ink-2);
    line-height: 1.6;
    overflow-wrap: anywhere;
  }

  .m-detail-gap {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-note-body {
    margin: 0 auto 0 0;
    width: 100%;
    max-width: var(--m-measure-prose);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: var(--m-font-serif);
    font-size: var(--m-type-body);
    line-height: 1.75;
    color: var(--m-ink);
  }

  .m-primary-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 16px;
    border: none;
    border-radius: var(--m-radius-control);
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-ghost-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 0 16px;
    border-radius: var(--m-radius-control);
    border: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  @media (min-width: 840px) {
    .m-footprints-layout.m-list-detail {
      grid-template-columns: var(--m-side-pane) minmax(0, 1fr);
      align-items: start;
      gap: var(--m-pane-gap);
    }

    .m-foot-master {
      position: sticky;
      top: calc(var(--m-safe-top) + 16px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-seg-thumb,
    .m-seg-btn {
      transition: none;
    }
  }
</style>

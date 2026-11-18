<script lang="ts">
  import { untrack } from 'svelte';
  import {
    AiError,
    aiConfigured,
    explainInContext,
    saveWord,
    speakWord,
    ttsSupported,
    unsaveWord,
    type ContextMeaning,
    type LookupResult
  } from '../lib';
  import { EXAM_LABELS } from './format';
  import Icon from './Icon.svelte';
  import TextHighlight from './TextHighlight.svelte';

  export interface AnchorRect {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }

  interface Props {
    query: string;
    result: LookupResult | null;
    loading: boolean;
    anchorRect: AnchorRect | null;
    sentence: string;
    articleId: string;
    articleTitle: string;
    saved: boolean;
    onSavedChange: (saved: boolean) => void;
    onClose: () => void;
    onGoSettings: () => void;
  }

  let {
    query,
    result,
    loading,
    anchorRect,
    sentence,
    articleId,
    articleTitle,
    saved,
    onSavedChange,
    onClose,
    onGoSettings
  }: Props = $props();

  let cardEl = $state<HTMLElement | null>(null);
  let isMobile = $state(typeof window !== 'undefined' ? window.innerWidth < 720 : false);
  let cardHeight = $state(280);

  // Save toggling state
  let saving = $state(false);
  let saveError = $state('');
  let savePulse = $state(false);

  // AI contextual explanation state
  let hasAi = $state(aiConfigured());
  let aiLoading = $state(false);
  let aiResult = $state<ContextMeaning | null>(null);
  let aiError = $state('');
  let aiAbort: AbortController | null = null;

  // Mobile sheet drag-to-close state
  let dragY = $state(0);
  let dragStartY = 0;
  let dragging = $state(false);

  // Track viewport width
  $effect(() => {
    const onResize = () => {
      isMobile = window.innerWidth < 720;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });

  // Measure card size after render or content updates
  $effect(() => {
    void result;
    void aiResult;
    void aiError;
    void loading;
    if (!cardEl) return;
    const rect = cardEl.getBoundingClientRect();
    if (rect.height > 0) cardHeight = rect.height;
  });

  // Reset AI state & abort pending request when query/sentence changes or card unmounts
  $effect(() => {
    void query;
    void sentence;
    aiAbort?.abort();
    aiAbort = null;
    aiLoading = false;
    aiResult = null;
    aiError = '';
    saveError = '';
    hasAi = aiConfigured();
    return () => {
      aiAbort?.abort();
      aiAbort = null;
    };
  });

  // Move focus into the card when opened
  $effect(() => {
    const el = cardEl;
    if (!el) return;
    untrack(() => {
      // Focus the dialog container without scrolling the page
      el.focus({ preventScroll: true });
    });
  });

  let entry = $derived(result?.entry ?? null);
  let headword = $derived(entry?.word ?? query);

  let inflectionNotice = $derived.by(() => {
    if (!result?.entry) return '';
    if (result.via !== 'inflection' && result.via !== 'rule') return '';
    if (result.query.toLowerCase() === result.entry.word.toLowerCase()) return '';
    return `由 ${result.query} 变形而来`;
  });

  let highlightForms = $derived.by(() => {
    const set = new Set<string>([query]);
    if (entry) {
      set.add(entry.word);
      for (const f of entry.forms) set.add(f);
    }
    return Array.from(set);
  });

  // Compute desktop popover position and transform-origin anchored to the clicked word
  let popoverStyle = $derived.by(() => {
    if (isMobile || !anchorRect || typeof window === 'undefined') return '';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 8;
    const width = Math.min(364, vw - margin * 2);

    const anchorCenterX = (anchorRect.left + anchorRect.right) / 2;
    const anchorCenterY = (anchorRect.top + anchorRect.bottom) / 2;
    const left = Math.max(margin, Math.min(anchorCenterX - width / 2, vw - width - margin));

    const spaceBelow = vh - anchorRect.bottom - margin;
    const spaceAbove = anchorRect.top - margin;
    const placeAbove = spaceBelow < Math.min(cardHeight, 260) + gap && spaceAbove > spaceBelow;

    const top = placeAbove
      ? Math.max(margin, anchorRect.top - cardHeight - gap)
      : Math.min(vh - margin - Math.min(cardHeight, vh - margin * 2), anchorRect.bottom + gap);

    const originX = Math.max(18, Math.min(width - 18, anchorCenterX - left));
    const originY = anchorCenterY - top;
    return `left: ${Math.round(left)}px; top: ${Math.round(top)}px; width: ${Math.round(width)}px; transform-origin: ${Math.round(originX)}px ${Math.round(originY)}px;`;
  });

  async function toggleSave() {
    if (!entry || saving) return;
    saving = true;
    saveError = '';
    try {
      if (saved) {
        await unsaveWord(entry.word);
        onSavedChange(false);
      } else {
        await saveWord(entry, {
          articleId,
          articleTitle,
          sentence: sentence || entry.word
        });
        onSavedChange(true);
        savePulse = true;
        setTimeout(() => (savePulse = false), 260);
      }
    } catch (err) {
      saveError = err instanceof Error ? err.message : '保存失败，请重试';
    } finally {
      saving = false;
    }
  }

  async function askAi() {
    if (aiLoading) return;
    aiAbort?.abort();
    const controller = new AbortController();
    aiAbort = controller;
    aiLoading = true;
    aiError = '';
    try {
      const targetSentence = sentence || query;
      const res = await explainInContext(query, targetSentence, controller.signal);
      if (aiAbort === controller) {
        aiResult = res;
      }
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      aiError = err instanceof Error ? err.message : 'AI 释义请求失败';
    } finally {
      if (aiAbort === controller) {
        aiLoading = false;
      }
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    const target = e.target as HTMLElement | null;
    const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
    if (!inField && (e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (entry) {
        e.preventDefault();
        void toggleSave();
      }
    }
  }

  function onSheetPointerDown(e: PointerEvent) {
    if (!isMobile) return;
    dragging = true;
    dragStartY = e.clientY;
    dragY = 0;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onSheetPointerMove(e: PointerEvent) {
    if (!dragging) return;
    dragY = Math.max(0, e.clientY - dragStartY);
  }

  function onSheetPointerUp() {
    if (!dragging) return;
    dragging = false;
    if (dragY > 64) {
      onClose();
    }
    dragY = 0;
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isMobile}
  <button
    type="button"
    class="sheet-backdrop"
    aria-label="关闭词卡"
    onclick={onClose}
  ></button>
{/if}

<div
  bind:this={cardEl}
  class="word-card"
  class:is-mobile={isMobile}
  class:is-desktop={!isMobile}
  style={isMobile && dragY > 0 ? `transform: translateY(${dragY}px); transition: none;` : popoverStyle}
  role="dialog"
  aria-modal={isMobile ? 'true' : 'false'}
  aria-labelledby="word-card-headword"
  tabindex="-1"
>
  {#if isMobile}
    <div
      class="sheet-handle-area"
      role="presentation"
      onpointerdown={onSheetPointerDown}
      onpointermove={onSheetPointerMove}
      onpointerup={onSheetPointerUp}
      onpointercancel={onSheetPointerUp}
    >
      <span class="sheet-handle" aria-hidden="true"></span>
    </div>
  {/if}

  <div class="card-header">
    <div class="headword-wrap">
      <h2 id="word-card-headword" class="headword">{headword}</h2>
      <div class="meta-row">
        {#if entry?.phonetic}
          <span class="phonetic">/{entry.phonetic}/</span>
        {/if}
        {#if ttsSupported()}
          <button
            type="button"
            class="icon-btn speak-btn"
            aria-label="朗读单词发音"
            title="发音"
            onclick={() => speakWord(headword)}
          >
            <Icon name="volume" size={16} />
          </button>
        {/if}
        {#if inflectionNotice}
          <span class="inflection-note">{inflectionNotice}</span>
        {/if}
      </div>
    </div>

    <div class="header-actions">
      {#if entry}
        <button
          type="button"
          class="save-btn"
          class:is-saved={saved}
          class:is-pulsing={savePulse}
          disabled={saving}
          aria-pressed={saved}
          title={saved ? '取消收藏 (S)' : '收藏到词本 (S)'}
          onclick={toggleSave}
        >
          <Icon name={saved ? 'bookmark-filled' : 'bookmark'} size={15} />
          <span>{saved ? '已收藏' : '收藏'}</span>
        </button>
      {/if}
      <button
        type="button"
        class="icon-btn close-btn"
        aria-label="关闭词卡 (Esc)"
        title="关闭 (Esc)"
        onclick={onClose}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  </div>

  {#if saveError}
    <p class="inline-error" role="alert">{saveError}</p>
  {/if}

  <div class="card-body">
    {#if loading}
      <p class="card-status">正在查词…</p>
    {:else if entry}
      {#if entry.senses.length > 0}
        <ul class="sense-list">
          {#each entry.senses as sense}
            <li class="sense-item">
              {#if sense.pos}
                <span class="sense-pos">{sense.pos}</span>
              {/if}
              <span class="sense-meaning">{sense.meaning}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="card-status">词典中暂无中文释义。</p>
      {/if}

      {#if entry.tags.length > 0}
        <div class="tag-row" aria-label="考试标签">
          {#each entry.tags as tag}
            <span class="exam-chip">{EXAM_LABELS[tag] ?? tag}</span>
          {/each}
        </div>
      {/if}
    {:else}
      <p class="not-found">词库暂未收录 “{query}”。</p>
    {/if}

    {#if sentence}
      <div class="sentence-box">
        <span class="section-label">当前语境</span>
        <p class="sentence-text">
          <TextHighlight {sentence} forms={highlightForms} />
        </p>
      </div>
    {/if}

    <div class="ai-section">
      {#if hasAi}
        {#if aiResult}
          <div class="ai-result">
            <div class="ai-result-head">
              <span class="ai-badge">
                <Icon name="sparkles" size={13} />
                语境释义
              </span>
              {#if aiResult.pos}
                <span class="ai-pos">{aiResult.pos}</span>
              {/if}
            </div>
            <p class="ai-meaning">{aiResult.meaning}</p>
            {#if aiResult.note}
              <p class="ai-note">{aiResult.note}</p>
            {/if}
          </div>
        {:else if aiLoading}
          <div class="ai-loading">
            <span class="spinner" aria-hidden="true"></span>
            <span>正在结合句意分析…</span>
          </div>
        {:else}
          <button type="button" class="ai-trigger" onclick={askAi}>
            <Icon name="sparkles" size={14} />
            <span>看语境释义</span>
          </button>
          {#if aiError}
            <p class="inline-error" role="alert">{aiError}</p>
          {/if}
        {/if}
      {:else}
        <button type="button" class="ai-setup-link" onclick={onGoSettings}>
          设置 AI 后可以看这个词在句中的意思
        </button>
      {/if}
    </div>
  </div>
</div>

<style>
  .sheet-backdrop {
    position: fixed;
    inset: 0;
    background: var(--backdrop);
    z-index: 48;
    animation: fade-in var(--duration-fast) ease-out;
  }

  .word-card {
    position: fixed;
    z-index: 50;
    background: var(--surface);
    border: 1px solid var(--rule-strong);
    box-shadow: var(--shadow-card);
    color: var(--ink);
    outline: none;
    display: flex;
    flex-direction: column;
    max-height: min(76vh, 540px);
  }

  .word-card.is-desktop {
    border-radius: 10px;
    padding: 14px 16px 15px;
    animation: card-grow var(--duration-card) var(--ease-out-spring);
  }

  .word-card.is-mobile {
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    max-height: 78dvh;
    border-radius: 14px 14px 0 0;
    border-bottom: none;
    padding: 4px 18px calc(18px + env(safe-area-inset-bottom));
    animation: sheet-up var(--duration-card) var(--ease-out-spring);
    transition: transform var(--duration-card) var(--ease-out-spring);
  }

  @keyframes card-grow {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes sheet-up {
    from {
      opacity: 0;
      transform: translateY(24px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .sheet-handle-area {
    display: flex;
    justify-content: center;
    padding: 8px 0 10px;
    touch-action: none;
    cursor: grab;
  }

  .sheet-handle {
    width: 36px;
    height: 4px;
    border-radius: 99px;
    background: var(--rule-strong);
  }

  .card-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--rule);
  }

  .headword-wrap {
    min-width: 0;
  }

  .headword {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 25px;
    font-weight: 500;
    font-style: italic;
    font-variation-settings: 'opsz' 36;
    line-height: 1.15;
    letter-spacing: -0.01em;
    color: var(--ink);
    word-break: break-word;
  }

  .meta-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
  }

  .phonetic {
    font-family: var(--font-sans);
    font-size: 13px;
    color: var(--ink-2);
  }

  .speak-btn {
    width: 26px;
    height: 26px;
    color: var(--blue-pencil);
  }

  .inflection-note {
    font-size: 12px;
    color: var(--ink-3);
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .save-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12.5px;
    font-weight: 500;
    border: 1px solid var(--rule-strong);
    color: var(--ink-2);
    background: var(--surface);
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      transform var(--duration-fast) var(--ease-out-spring);
  }

  .save-btn:hover:not(:disabled) {
    border-color: var(--blue-pencil);
    color: var(--blue-pencil);
  }

  .save-btn.is-saved {
    background: var(--blue-wash);
    border-color: color-mix(in srgb, var(--blue-pencil) 40%, transparent);
    color: var(--blue-pencil);
  }

  .save-btn.is-pulsing {
    transform: scale(1.06);
  }

  .close-btn {
    width: 30px;
    height: 30px;
  }

  .card-body {
    overflow-y: auto;
    padding-top: 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .card-status,
  .not-found {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .sense-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .sense-item {
    display: flex;
    align-items: baseline;
    gap: 7px;
    font-size: 14px;
    line-height: 1.5;
  }

  .sense-pos {
    flex-shrink: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: 13px;
    color: var(--ink-3);
    min-width: 24px;
  }

  .sense-meaning {
    color: var(--ink);
  }

  .tag-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .sentence-box {
    padding: 8px 10px;
    background: var(--paper);
    border: 1px solid var(--rule);
    border-radius: 6px;
  }

  .section-label {
    display: block;
    font-size: 11.5px;
    color: var(--ink-3);
    margin-bottom: 3px;
  }

  .sentence-text {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 14px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .ai-section {
    padding-top: 2px;
  }

  .ai-trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 500;
    color: var(--blue-pencil);
    background: var(--blue-wash);
    transition: background-color var(--duration-fast) ease;
  }

  .ai-trigger:hover {
    background: var(--blue-wash-strong);
  }

  .ai-loading {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--blue-pencil);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .ai-result {
    padding: 9px 11px;
    border-radius: 6px;
    background: var(--blue-wash);
    border: 1px solid color-mix(in srgb, var(--blue-pencil) 22%, transparent);
  }

  .ai-result-head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 4px;
  }

  .ai-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 500;
    color: var(--blue-pencil);
  }

  .ai-pos {
    font-family: var(--font-serif);
    font-style: italic;
    font-size: 12px;
    color: var(--ink-2);
  }

  .ai-meaning {
    margin: 0;
    font-size: 14.5px;
    font-weight: 500;
    color: var(--ink);
  }

  .ai-note {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .ai-setup-link {
    font-size: 12.5px;
    color: var(--ink-3);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .ai-setup-link:hover {
    color: var(--blue-pencil);
  }

  .inline-error {
    margin: 6px 0 0;
    font-size: 12.5px;
    color: var(--danger);
  }
</style>

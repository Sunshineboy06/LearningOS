<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { AiErrorCode, TranslationResult } from '../lib';
  import AiOrb from './AiOrb.svelte';
  import Icon from './Icon.svelte';
  import type { AnchorRect } from './WordCard.svelte';

  interface Props {
    sourceText: string;
    anchorRect: AnchorRect | null;
    /** The selection toolbar's box: on desktop the card grows out of it. */
    originRect?: AnchorRect | null;
    /** Which side of the selection to open on when both fit. */
    prefer?: 'above' | 'below';
    /** Collapse back into the selection toolbar. */
    onBack?: () => void;
    loading: boolean;
    result: TranslationResult | null;
    errorMessage: string;
    errorCode: AiErrorCode | null;
    onRetry: () => void;
    onClose: () => void;
    onGoSettingsAi: () => void;
  }

  let {
    sourceText,
    anchorRect,
    originRect = null,
    prefer = 'below',
    onBack,
    loading,
    result,
    errorMessage,
    errorCode,
    onRetry,
    onClose,
    onGoSettingsAi
  }: Props = $props();

  let cardEl = $state<HTMLElement | null>(null);
  let sourceTextEl = $state<HTMLElement | null>(null);
  let viewportW = $state(typeof window !== 'undefined' ? window.innerWidth : 1280);
  let viewportH = $state(typeof window !== 'undefined' ? window.innerHeight : 900);
  let isMobile = $derived(viewportW < 720);
  let cardHeight = $state(260);

  let sourceExpanded = $state(false);
  let sourceOverflows = $state(false);
  let copiedTranslation = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  let dragY = $state(0);
  let dragStartY = 0;
  let dragging = $state(false);

  function measureCardHeight() {
    if (!cardEl) return;
    const h = cardEl.offsetHeight;
    if (h > 0) cardHeight = h;
  }

  $effect(() => {
    const onResize = () => {
      viewportW = window.innerWidth;
      viewportH = window.innerHeight;
      measureCardHeight();
      if (!sourceExpanded) void measureSourceOverflow();
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      if (copyTimer) clearTimeout(copyTimer);
    };
  });

  $effect(() => {
    const el = cardEl;
    if (!el) return;
    measureCardHeight();
    let cancelled = false;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            measureCardHeight();
          })
        : null;
    ro?.observe(el);
    void document.fonts?.ready.then(() => {
      if (!cancelled) measureCardHeight();
    });
    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  });

  async function measureSourceOverflow() {
    await tick();
    if (!sourceTextEl || sourceExpanded) return;
    sourceOverflows = sourceTextEl.scrollHeight > sourceTextEl.clientHeight + 2;
  }

  $effect(() => {
    void sourceText;
    sourceExpanded = false;
    sourceOverflows = false;
    copiedTranslation = false;
    void measureSourceOverflow();
  });

  $effect(() => {
    void result;
    void loading;
    void errorMessage;
    void sourceExpanded;
    measureCardHeight();
  });

  $effect(() => {
    const el = cardEl;
    if (!el) return;
    untrack(() => {
      el.focus({ preventScroll: true });
    });
  });

  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Decided once at mount: a card that opens from the toolbar morphs instead of popping.
  const morphing =
    untrack(() => !!originRect) &&
    !reducedMotion &&
    typeof window !== 'undefined' &&
    window.innerWidth >= 720;

  /** Morph from the toolbar pill: the box stretches out of it while the content fades in. */
  function growFromToolbar(el: HTMLElement, from: AnchorRect) {
    if (typeof el.animate !== 'function') return;
    const to = el.getBoundingClientRect();
    if (to.width === 0 || to.height === 0) return;
    const sx = Math.max(0.05, (from.right - from.left) / to.width);
    const sy = Math.max(0.05, (from.bottom - from.top) / to.height);
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const timing = { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' };
    el.animate(
      [
        { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: '99px' },
        { transformOrigin: '0 0', transform: 'none', borderRadius: '4px 14px 14px 14px' }
      ],
      timing
    );
    const fadeIn = [{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }];
    for (const child of el.children) {
      (child as HTMLElement).animate(fadeIn, timing);
    }
    el.animate(fadeIn, { ...timing, pseudoElement: '::before' });
  }

  $effect(() => {
    const el = cardEl;
    if (!el || !morphing) return;
    const from = untrack(() => originRect);
    // Wait for the height measurement to settle the final position before playing.
    void tick().then(() => {
      if (from && el.isConnected) growFromToolbar(el, from);
    });
  });

  let popoverStyle = $derived.by(() => {
    if (isMobile || !anchorRect) return '';
    const vw = viewportW;
    const vh = viewportH;
    const margin = 14;
    const tabHeight = 26;
    const gap = 10;
    const width = Math.min(420, vw - margin * 2);
    const maxCardHeight = Math.max(160, vh - margin * 2 - tabHeight);
    const effectiveHeight = Math.min(cardHeight, maxCardHeight);

    const anchorCenterX = (anchorRect.left + anchorRect.right) / 2;
    const anchorCenterY = (anchorRect.top + anchorRect.bottom) / 2;
    const left = Math.max(margin, Math.min(anchorCenterX - width / 2, vw - width - margin));

    const spaceBelow = vh - anchorRect.bottom - margin;
    const spaceAbove = anchorRect.top - margin - tabHeight;
    const fitsAbove = spaceAbove >= effectiveHeight + gap;
    const placeAbove =
      (prefer === 'above' && fitsAbove) ||
      (spaceBelow < effectiveHeight + tabHeight + gap && spaceAbove > spaceBelow);

    const minTop = margin + tabHeight;
    const maxTop = Math.max(minTop, vh - margin - effectiveHeight);
    const desiredTop = placeAbove
      ? anchorRect.top - effectiveHeight - gap
      : anchorRect.bottom + gap + tabHeight;
    const top = Math.max(minTop, Math.min(desiredTop, maxTop));

    const originX = Math.max(18, Math.min(width - 18, anchorCenterX - left));
    const originY = anchorCenterY - top;
    return `left: ${Math.round(left)}px; top: ${Math.round(top)}px; width: ${Math.round(width)}px; transform-origin: ${Math.round(originX)}px ${Math.round(originY)}px;`;
  });

  async function copyResultText() {
    if (!result?.text) return;
    try {
      await navigator.clipboard.writeText(result.text);
      copiedTranslation = true;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copiedTranslation = false;
        copyTimer = null;
      }, 2000);
    } catch {
      // Ignore clipboard failures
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

{#if isMobile}
  <button
    type="button"
    class="sheet-backdrop"
    aria-label="关闭译文卡片"
    onclick={onClose}
  ></button>
{/if}

<div
  bind:this={cardEl}
  class="translation-card card"
  data-tour="reader-translation-card"
  class:is-mobile={isMobile}
  class:is-desktop={!isMobile}
  class:is-morph={morphing}
  style={isMobile && dragY > 0 ? `transform: translateY(${dragY}px); transition: none;` : popoverStyle}
  role="dialog"
  aria-modal={isMobile ? 'true' : 'false'}
  aria-label="译文卡片"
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

  <div class="card-top-row">
    <div class="top-label-group">
      {#if onBack}
        <button
          type="button"
          class="back-link"
          aria-label="返回选区工具条"
          title="返回"
          onclick={onBack}
        >
          <Icon name="back" size={14} />
          <span>返回</span>
        </button>
      {/if}
      {#if isMobile}
        <span class="mobile-tag">译文</span>
      {/if}
      <span class="source-label">所选原文</span>
    </div>

    <button
      type="button"
      class="icon-btn close-btn"
      aria-label="关闭译文卡片 (Esc)"
      title="关闭 (Esc)"
      onclick={onClose}
    >
      <Icon name="close" size={16} />
    </button>
  </div>

  <div class="card-body">
    <div class="source-box">
      <p
        bind:this={sourceTextEl}
        class="source-text"
        class:is-clamped={!sourceExpanded}
      >{sourceText}</p>
      {#if sourceOverflows || sourceExpanded}
        <button
          type="button"
          class="source-toggle"
          aria-expanded={sourceExpanded}
          onclick={() => (sourceExpanded = !sourceExpanded)}
        >
          <span>{sourceExpanded ? '收起原文' : '展开原文'}</span>
          <Icon name={sourceExpanded ? 'chevron-up' : 'chevron-down'} size={13} />
        </button>
      {/if}
    </div>

    {#if loading}
      <div class="skeleton-area" aria-live="polite" aria-label="正在翻译">
        <span class="ai-working"><AiOrb size={15} /><span>正在翻译…</span></span>
        <span class="skeleton-line w-100"></span>
        <span class="skeleton-line w-90"></span>
        <span class="skeleton-line w-65"></span>
      </div>
    {:else if errorCode === 'no-key'}
      <div class="no-ai-box">
        <p class="no-ai-title">翻译需要 AI</p>
        <p class="no-ai-desc">
          当前浏览器未开启离线翻译引擎，在设置中配置兼容 OpenAI 的接口后即可直接翻译句子或段落。
        </p>
        <button type="button" class="btn-main" onclick={onGoSettingsAi}>
          前往设置 AI
        </button>
      </div>
    {:else if errorMessage}
      <div class="error-box">
        <p class="alert alert-error" role="alert">{errorMessage}</p>
        <button type="button" class="btn-main" onclick={onRetry}>重试</button>
      </div>
    {:else if result}
      <div class="translation-result">
        <p class="translated-text">{result.text}</p>

        {#if result.notes && result.notes.length > 0}
          <div class="notes-section">
            <h3 class="notes-heading">难点</h3>
            <ul class="notes-list">
              {#each result.notes as note}
                <li>{note}</li>
              {/each}
            </ul>
          </div>
        {/if}

        <div class="result-footer">
          <span class="engine-meta">
            {result.engine === 'ai' ? 'AI 翻译' : '浏览器离线翻译'}{result.cached ? ' · 已缓存' : ''}
          </span>
        </div>

        <button
          type="button"
          class="btn-main"
          class:is-copied={copiedTranslation}
          onclick={copyResultText}
        >
          <Icon name={copiedTranslation ? 'check' : 'copy'} size={15} />
          <span>{copiedTranslation ? '已复制译文' : '复制译文'}</span>
        </button>
      </div>
    {/if}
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

  .translation-card {
    position: fixed;
    z-index: 50;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    color: var(--ink);
    outline: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .translation-card.is-desktop {
    border-radius: 4px 14px 14px 14px;
    padding: 18px 20px 16px;
    max-height: min(calc(100dvh - var(--titlebar-h, 0px) - 54px), 560px);
    animation: card-grow var(--duration-card) var(--ease-out-spring);
  }

  .translation-card.is-desktop::before {
    content: '译文';
    position: absolute;
    top: -25px;
    left: -1px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
    font-size: 12px;
    font-weight: 500;
    padding: 4px 14px 7px;
    border-radius: 8px 8px 0 0;
    line-height: 1.2;
  }

  .translation-card.is-desktop.is-morph {
    animation: none;
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 3px 8px 3px 4px;
    margin-left: -4px;
    border-radius: 99px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--green-800);
  }

  .back-link:hover {
    background: var(--green-wash);
  }

  .ai-working {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .translation-card.is-mobile {
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    max-height: 82dvh;
    border-radius: 18px 18px 0 0;
    border-bottom: none;
    padding: 4px 20px calc(18px + env(safe-area-inset-bottom));
    animation: sheet-up var(--duration-card) var(--ease-out-spring);
    transition: transform var(--duration-card) var(--ease-out-spring);
  }

  @keyframes card-grow {
    from {
      opacity: 0;
      transform: scale(0.86);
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
    padding: 8px 0 6px;
    touch-action: none;
    cursor: grab;
  }

  .sheet-handle {
    width: 38px;
    height: 4px;
    border-radius: 99px;
    background: var(--rule-strong);
  }

  .card-top-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .top-label-group {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .mobile-tag {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
  }

  .source-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .close-btn {
    width: 30px;
    height: 30px;
    flex-shrink: 0;
  }

  .card-body {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .source-box {
    padding: 10px 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .source-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 14px;
    line-height: 1.55;
    color: var(--ink-2);
    word-break: break-word;
  }

  .source-text.is-clamped {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .source-toggle {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 12px;
    font-weight: 500;
    color: var(--green-700);
  }

  .source-toggle:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .skeleton-area {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 6px 0;
  }

  .skeleton-line {
    display: block;
    height: 14px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--rule) 75%, var(--paper-2));
    animation: skel-pulse 1.3s ease-in-out infinite alternate;
  }

  .w-100 {
    width: 100%;
  }

  .w-90 {
    width: 90%;
  }

  .w-65 {
    width: 65%;
  }

  @keyframes skel-pulse {
    from {
      opacity: 0.55;
    }
    to {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .skeleton-line {
      animation: none;
      opacity: 0.75;
    }
  }

  .translation-result {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .translated-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17.5px;
    line-height: 1.78;
    color: var(--ink);
    word-break: break-word;
    white-space: pre-wrap;
  }

  .notes-section {
    padding-top: 10px;
    border-top: 1px dashed var(--rule);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .notes-heading {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--brass-ink);
    letter-spacing: 0.02em;
  }

  .notes-list {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .result-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .engine-meta {
    font-size: 12px;
    color: var(--ink-3);
  }

  .no-ai-box,
  .error-box {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .no-ai-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    color: var(--ink);
  }

  .no-ai-desc {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .btn-main {
    width: 100%;
    padding: 10px 14px;
    border: 0;
    border-radius: 10px;
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-size: 14px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.25);
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .btn-main:hover {
    background: var(--btn-hover-bg);
  }

  .btn-main.is-copied {
    background: var(--brass-wash);
    color: var(--green-800);
    border: 1px solid var(--brass-soft);
    box-shadow: none;
  }

  .btn-main.is-copied:hover {
    background: var(--brass-soft);
    color: var(--green-800);
  }
</style>

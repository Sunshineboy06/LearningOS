<script module lang="ts">
  export interface IceWordQuestionContext {
    word: string;
    phonetic?: string;
    definition: string;
    quote: string;
    prompt: string;
    label: string;
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { androidBridge } from '../../bridge';
  import {
    computeSafeFloatingPosition,
    type AnchorRect,
    type ViewportInsets
  } from '../../theme/motion';

  interface Props {
    anchor: AnchorRect;
    word: string;
    definition: string;
    phonetic?: string;
    context?: string;
    saved?: boolean;
    safeTop?: number;
    safeBottom?: number;
    viewport?: ViewportInsets;
    floatingSize?: { width: number; height: number };
    onSpeak?: () => void;
    onToggleSave?: (next: boolean) => void;
    onAskIce?: (ctx: IceWordQuestionContext) => void;
    onClose?: () => void;
  }

  let {
    anchor,
    word,
    definition,
    phonetic = '',
    context = '',
    saved = $bindable(false),
    safeTop = 0,
    safeBottom = 0,
    viewport,
    floatingSize,
    onSpeak,
    onToggleSave,
    onAskIce,
    onClose
  }: Props = $props();

  const DEFAULT_WIDTH = 300;
  const DEFAULT_HEIGHT = 168;

  let popoverEl = $state<HTMLDivElement | null>(null);
  let winWidth = $state(typeof window === 'undefined' ? 390 : window.innerWidth || 390);
  let winHeight = $state(typeof window === 'undefined' ? 844 : window.innerHeight || 844);
  let measured = $state<{ width: number; height: number }>({
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT
  });

  let speaking = $state(false);
  let speakTimer: ReturnType<typeof setTimeout> | null = null;

  function measureFloating() {
    const el = popoverEl;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = rect.width || el.offsetWidth;
    const height = rect.height || el.offsetHeight;
    if (width <= 0 || height <= 0) return;
    const prev = untrack(() => measured);
    if (Math.round(width) !== prev.width || Math.round(height) !== prev.height) {
      measured = { width: Math.round(width), height: Math.round(height) };
    }
  }

  $effect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      winWidth = window.innerWidth || winWidth;
      winHeight = window.innerHeight || winHeight;
      measureFloating();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });

  $effect(() => {
    // Re-measure whenever the bubble content changes size.
    void word;
    void definition;
    void phonetic;
    measureFloating();
  });

  $effect(() => {
    return () => {
      if (speakTimer) {
        clearTimeout(speakTimer);
        speakTimer = null;
      }
    };
  });

  const effectiveViewport: ViewportInsets = $derived.by(() => {
    if (viewport) return viewport;
    const next: ViewportInsets = {
      width: winWidth,
      height: winHeight,
      safeTop: Math.max(0, safeTop),
      safeBottom: Math.max(0, safeBottom),
      padding: 12
    };
    return next;
  });

  const effectiveSize = $derived(floatingSize ?? measured);

  const position = $derived(
    computeSafeFloatingPosition(anchor, effectiveSize, effectiveViewport, 'top', 10)
  );

  const arrowLeft = $derived.by(() => {
    const width = effectiveSize.width || DEFAULT_WIDTH;
    const raw = anchor.left + anchor.width / 2 - position.x;
    return Math.round(Math.min(Math.max(raw, 18), Math.max(18, width - 18)));
  });

  function handleSpeak() {
    androidBridge.haptic('tap');
    speaking = true;
    if (speakTimer) clearTimeout(speakTimer);
    speakTimer = setTimeout(() => {
      speaking = false;
      speakTimer = null;
    }, 650);
    onSpeak?.();
  }

  function handleToggleSave() {
    saved = !saved;
    androidBridge.haptic('toggle');
    onToggleSave?.(saved);
  }

  function handleAskIce() {
    androidBridge.haptic('tap');
    const quote = context.trim();
    const ctx: IceWordQuestionContext = {
      word,
      phonetic: phonetic || undefined,
      definition,
      quote,
      prompt: quote
        ? `我在阅读时遇到单词「${word}」（${definition}）。原文语境是：“${quote}”。请结合语境帮我讲讲这个词的用法、搭配和近义表达。`
        : `我在阅读时遇到单词「${word}」（${definition}）。请帮我讲讲这个词的用法、搭配和近义表达。`,
      label: `查词：${word}`
    };
    onAskIce?.(ctx);
  }

  function handleClose() {
    androidBridge.haptic('selection');
    onClose?.();
  }
</script>

<div
  class="m-word-popover"
  class:is-speaking={speaking}
  bind:this={popoverEl}
  role="dialog"
  aria-label={`查词：${word}`}
  data-placement={position.placement}
  style:left={`${position.x}px`}
  style:top={`${position.y}px`}
>
  <span class="m-word-arrow" aria-hidden="true" style:left={`${arrowLeft}px`}></span>

  <div class="m-word-head">
    <div class="m-word-main">
      <span class="m-word-text">{word}</span>
      {#if phonetic}
        <span class="m-word-phonetic">{phonetic}</span>
      {/if}
    </div>

    <div class="m-word-head-actions">
      <button
        type="button"
        class="m-word-speak m-pressable"
        class:is-active={speaking}
        aria-label={`朗读 ${word}`}
        aria-pressed={speaking}
        onclick={handleSpeak}
      >
        <span class="m-word-speak-ring" aria-hidden="true"></span>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"></path>
          <path
            d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          ></path>
        </svg>
      </button>

      <button
        type="button"
        class="m-word-close m-pressable"
        aria-label="关闭查词"
        onclick={handleClose}
      >
        ✕
      </button>
    </div>
  </div>

  <p class="m-word-def">{definition}</p>

  <div class="m-word-actions">
    <button
      type="button"
      class="m-word-action m-pressable"
      class:is-saved={saved}
      aria-pressed={saved}
      onclick={handleToggleSave}
    >
      {saved ? '已在生词本' : '加入生词本'}
    </button>
    <button
      type="button"
      class="m-word-action is-ice m-pressable"
      aria-label={`向 Ice 提问：${word}`}
      onclick={handleAskIce}
    >
      向 Ice 提问
    </button>
  </div>
</div>

<style>
  .m-word-popover {
    position: fixed;
    z-index: 240;
    width: min(300px, calc(100vw - 24px));
    padding: 8px;
    border-radius: var(--m-radius-md);
    border: 1px solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-ink);
    box-shadow:
      0 12px 32px rgba(19, 57, 106, 0.18),
      0 2px 8px rgba(19, 57, 106, 0.08);
    transform-origin: center bottom;
    animation: m-word-pop-in 180ms var(--m-ease-bouncy);
    will-change: transform, opacity;
  }

  .m-word-popover[data-placement='bottom'] {
    transform-origin: center top;
  }

  .m-word-arrow {
    position: absolute;
    width: 10px;
    height: 10px;
    margin-left: -8px;
    background: var(--m-surface);
    border: 1px solid var(--m-rule);
    transform: rotate(45deg);
    pointer-events: none;
  }

  .m-word-popover[data-placement='top'] .m-word-arrow {
    bottom: -6px;
    border-top: none;
    border-left: none;
  }

  .m-word-popover[data-placement='bottom'] .m-word-arrow {
    top: -6px;
    border-bottom: none;
    border-right: none;
  }

  .m-word-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-left: 0;
  }

  .m-word-main {
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px 8px;
  }

  .m-word-text {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-word-phonetic {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    font-family: var(--m-font-mono);
  }

  .m-word-head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .m-word-speak {
    position: relative;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 1px solid var(--m-rule);
    background: var(--m-accent-wash);
    color: var(--m-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .m-word-speak.is-active {
    background: var(--m-accent);
    border-color: var(--m-accent);
    color: var(--m-primary-fg);
  }

  .m-word-speak-ring {
    position: absolute;
    inset: -4px;
    border-radius: 50%;
    border: 1.5px dashed var(--m-accent);
    opacity: 0;
    pointer-events: none;
    transition: opacity 180ms var(--m-ease-smooth);
  }

  .m-word-speak.is-active .m-word-speak-ring {
    opacity: 1;
    animation: m-word-ring-spin 6s linear infinite;
  }

  .m-word-close {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .m-word-def {
    margin: 8px 0 8px;
    font-size: var(--m-type-meta);
    line-height: 1.55;
    color: var(--m-ink-2);
    max-height: 88px;
    overflow-y: auto;
    overflow-wrap: anywhere;
  }

  .m-word-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .m-word-action {
    min-height: var(--m-touch-min);
    padding: 0 8px;
    border-radius: var(--m-radius-sm);
    border: 1px solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      border-color 180ms ease;
  }

  .m-word-action.is-saved {
    background: var(--m-success-wash);
    border-color: transparent;
    color: var(--m-success);
  }

  .m-word-action.is-ice {
    background: var(--m-accent-wash);
    border-color: transparent;
    color: var(--m-primary);
  }

  @keyframes m-word-pop-in {
    from {
      opacity: 0;
      transform: translateY(4px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes m-word-ring-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-word-popover {
      animation: none;
    }

    .m-word-speak.is-active .m-word-speak-ring {
      animation: none;
    }

    .m-word-speak-ring {
      transition: none;
    }
  }
</style>

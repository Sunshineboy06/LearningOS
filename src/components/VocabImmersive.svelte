<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    subtitle?: string;
    progressText: string;
    progressPercent?: number | null;
    mode: 'card' | 'list';
    onModeChange: (mode: 'card' | 'list') => void;
    onExit: () => void;
    children: Snippet;
  }

  let {
    title,
    subtitle = '',
    progressText,
    progressPercent = null,
    mode,
    onModeChange,
    onExit,
    children
  }: Props = $props();

  let root = $state<HTMLElement | null>(null);
  let progressWidth = $derived(
    progressPercent === null ? null : Math.max(0, Math.min(100, Math.round(progressPercent)))
  );

  $effect(() => {
    const node = root;
    if (!node) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    try {
      node.focus({ preventScroll: true });
    } catch {
      // Focus is progressive enhancement.
    }
    return () => {
      document.body.style.overflow = previousOverflow;
      try {
        previousFocus?.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration failures during unmount.
      }
    };
  });
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onExit();
    }
  }}
/>

<div
  bind:this={root}
  class="vocab-immersive"
  class:is-list={mode === 'list'}
  role="region"
  aria-label={`${title} · 沉浸背诵`}
  tabindex="-1"
  data-tour="vocab-immersive"
>
  <header class="imm-bar">
    <button type="button" class="imm-exit" onclick={onExit}>
      <Icon name="back" size={16} />
      <span>退出</span>
    </button>
    <div class="imm-heading">
      <span class="imm-kicker">沉浸背诵</span>
      <h2 class="imm-title">{title}</h2>
      {#if subtitle}<span class="imm-sub">{subtitle}</span>{/if}
    </div>
    <div class="imm-progress">
      {#if progressWidth !== null}
        <div
          class="imm-track"
          role="progressbar"
          aria-label="本轮进度"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={progressWidth}
        >
          <div class="imm-fill" style:width={`${progressWidth}%`}></div>
        </div>
      {/if}
      <span class="imm-progress-text">{progressText}</span>
    </div>
    <div class="imm-modes" role="group" aria-label="背诵方式" data-tour="vocab-immersive-modes">
      <button
        type="button"
        class="imm-mode-btn"
        class:is-active={mode === 'card'}
        aria-pressed={mode === 'card'}
        onclick={() => onModeChange('card')}
      >卡片</button>
      <button
        type="button"
        class="imm-mode-btn"
        class:is-active={mode === 'list'}
        aria-pressed={mode === 'list'}
        onclick={() => onModeChange('list')}
      >列表</button>
    </div>
  </header>
  <div class="imm-body">
    <div class="imm-content">
      {@render children()}
    </div>
  </div>
</div>

<style>
  .vocab-immersive {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: flex;
    flex-direction: column;
    background:
      radial-gradient(1100px 520px at 50% -12%, color-mix(in srgb, var(--green-wash) 82%, transparent), transparent 68%),
      var(--paper);
    color: var(--ink);
    outline: none;
    animation: immersive-in 180ms ease-out;
  }

  @keyframes immersive-in {
    from {
      opacity: 0;
      transform: scale(0.992);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .imm-bar {
    flex: none;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px 16px;
    padding: 12px clamp(16px, 4vw, 40px);
    border-bottom: 1px solid color-mix(in srgb, var(--rule) 86%, transparent);
    background: color-mix(in srgb, var(--card) 78%, transparent);
    backdrop-filter: blur(14px);
  }

  .imm-exit {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    padding: 4px 10px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color var(--duration-fast) ease, color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .imm-exit:hover {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
  }

  .imm-heading {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .imm-kicker {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: var(--ink-3);
  }

  .imm-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    color: var(--ink);
  }

  .imm-sub {
    max-width: 34ch;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 12px;
    color: var(--ink-3);
  }

  .imm-progress {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .imm-track {
    width: clamp(90px, 16vw, 180px);
    height: 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--ink-3) 14%, var(--paper-2));
    overflow: hidden;
  }

  .imm-fill {
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--green-700), var(--green-500));
    transition: width 220ms ease;
  }

  .imm-progress-text {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .imm-modes {
    display: inline-flex;
    padding: 3px;
    gap: 2px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--paper-2);
  }

  .imm-mode-btn {
    min-height: 30px;
    padding: 4px 15px;
    border: 0;
    border-radius: 99px;
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .imm-mode-btn:hover {
    color: var(--ink);
  }

  .imm-mode-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    box-shadow: 0 1px 4px rgba(19, 57, 106, 0.12);
  }

  .imm-exit:focus-visible,
  .imm-mode-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .imm-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    -ms-overflow-style: none;
    padding: clamp(18px, 3.2vh, 34px) clamp(16px, 4.5vw, 48px) 56px;
  }

  .imm-body::-webkit-scrollbar {
    display: none;
  }

  .imm-content {
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
  }

  .vocab-immersive.is-list .imm-content {
    max-width: 1040px;
  }

  @media (max-width: 719px) {
    .imm-bar {
      padding: 10px 14px;
      gap: 8px 10px;
    }

    .imm-kicker {
      display: none;
    }

    .imm-heading {
      flex: 1 1 110px;
    }

    .imm-title {
      font-size: 17px;
    }

    .imm-sub {
      max-width: 22ch;
    }

    .imm-modes {
      margin-left: auto;
    }

    .imm-progress {
      order: 5;
      flex-basis: 100%;
      margin-left: 0;
    }

    .imm-track {
      flex: 1;
      width: auto;
    }

    .imm-body {
      padding: 16px 12px 40px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .vocab-immersive {
      animation: none;
    }

    .imm-fill {
      transition: none;
    }
  }
</style>
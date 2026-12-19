<script lang="ts">
  // Integrated title bar for the desktop shell (V3a). The window has no native decorations, so
  // this bar is the drag region and holds minimize / maximize / close. Rendered only when
  // isDesktopShell() is true; it reserves --titlebar-h at the top of the viewport.
  // L2: in reader focus mode it tucks away and peeks back from the top 6px edge (or keyboard focus).
  import {
    closeWindow,
    minimizeWindow,
    onWindowMaximizedChanged,
    startWindowDragging,
    toggleMaximizeWindow
  } from '../lib';

  interface Props {
    focusHidden?: boolean;
  }

  let { focusHidden = false }: Props = $props();

  const EDGE_PX = 6;
  const HIDE_DELAY_MS = 1000;

  let maximized = $state(false);
  let barEl = $state<HTMLElement | null>(null);
  let revealed = $state(false);
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    let off: (() => void) | null = null;
    let alive = true;
    void onWindowMaximizedChanged((m) => (maximized = m)).then((u) => {
      if (alive) off = u;
      else u();
    });
    return () => {
      alive = false;
      off?.();
    };
  });

  function clearHideTimer() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function scheduleHide() {
    if (!focusHidden) return;
    clearHideTimer();
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (focusHidden) revealed = false;
    }, HIDE_DELAY_MS);
  }

  // Show the bar when the pointer reaches the top edge (or stays over the bar); tuck it back
  // about a second after the pointer leaves.
  $effect(() => {
    if (!focusHidden) {
      revealed = false;
      clearHideTimer();
      return;
    }
    const onPointerMove = (e: PointerEvent) => {
      if (e.clientY <= EDGE_PX) {
        revealed = true;
        clearHideTimer();
        return;
      }
      const barHeight = barEl?.getBoundingClientRect().height ?? 24;
      if (revealed && e.clientY <= barHeight) {
        clearHideTimer();
        return;
      }
      if (revealed && !hideTimer) scheduleHide();
    };
    const onLeave = () => {
      if (revealed) scheduleHide();
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onLeave);
      clearHideTimer();
    };
  });

  $effect(() => () => clearHideTimer());

  function handleFocusIn() {
    if (!focusHidden) return;
    revealed = true;
    clearHideTimer();
  }

  function handleFocusOut(e: FocusEvent) {
    if (!focusHidden) return;
    const next = e.relatedTarget as Node | null;
    if (next && barEl?.contains(next)) return;
    scheduleHide();
  }

  function onBarMouseDown(e: MouseEvent) {
    if (e.button !== 0) return;
    if (e.detail === 2) void toggleMaximizeWindow();
    else void startWindowDragging();
  }
</script>

<div
  bind:this={barEl}
  class="titlebar"
  data-window-chrome="true"
  class:is-focus={focusHidden}
  class:is-hidden={focusHidden && !revealed}
  onfocusin={handleFocusIn}
  onfocusout={handleFocusOut}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="drag" onmousedown={onBarMouseDown}>
    <img src="favicon.svg" width="16" height="16" alt="" aria-hidden="true" />
    <span>Learning OS</span>
  </div>
  <div class="controls">
    <button type="button" title="最小化" aria-label="最小化" onclick={() => void minimizeWindow()}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5h10" stroke="currentColor" /></svg>
    </button>
    <button
      type="button"
      title={maximized ? '向下还原' : '最大化'}
      aria-label={maximized ? '向下还原' : '最大化'}
      onclick={() => void toggleMaximizeWindow()}
    >
      {#if maximized}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor">
          <rect x="0.5" y="2.5" width="7" height="7" /><path d="M2.5 2.5V0.5h7v7h-2" />
        </svg>
      {:else}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor">
          <rect x="0.5" y="0.5" width="9" height="9" />
        </svg>
      {/if}
    </button>
    <button type="button" class="close" title="关闭" aria-label="关闭" onclick={() => void closeWindow()}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" /></svg>
    </button>
  </div>
</div>

<style>
  .titlebar {
    position: fixed;
    inset: 0 0 auto 0;
    height: 24px;
    z-index: 30;
    display: flex;
    align-items: stretch;
    background: color-mix(in srgb, var(--paper) 46%, var(--paper-2));
    border-bottom: 1px solid var(--rule);
    color: var(--ink-2);
    user-select: none;
  }
  .titlebar.is-focus {
    background: color-mix(in srgb, var(--card) 84%, transparent);
    backdrop-filter: blur(14px) saturate(1.15);
    -webkit-backdrop-filter: blur(14px) saturate(1.15);
    border-bottom-color: color-mix(in srgb, var(--rule) 70%, transparent);
    box-shadow: 0 10px 24px -16px color-mix(in srgb, var(--ink) 35%, transparent);
    transition:
      transform 180ms cubic-bezier(0.2, 0.7, 0.2, 1),
      opacity 160ms ease;
  }
  .titlebar.is-focus.is-hidden {
    transform: translateY(-100%);
    opacity: 0;
    pointer-events: none;
  }
  .drag {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    padding-left: 10px;
    font-size: 11.5px;
  }
  .drag img { width: 14px; height: 14px; }
  .controls {
    display: flex;
  }
  .controls button {
    width: 44px;
    border: 0;
    background: transparent;
    color: inherit;
    display: grid;
    place-items: center;
    cursor: default;
  }
  .controls button:hover {
    background: color-mix(in srgb, var(--ink) 10%, transparent);
    color: var(--ink);
  }
  .controls button:focus-visible {
    outline: 2px solid var(--accent, #2362d8);
    outline-offset: -2px;
  }
  .controls .close:hover {
    background: #c42b1c;
    color: #fff;
  }
  @media (prefers-reduced-motion: reduce) {
    .titlebar.is-focus {
      transition: none;
    }
  }
</style>

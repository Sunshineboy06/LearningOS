<script lang="ts">
  // Integrated title bar for the desktop shell (V3a). The window has no native decorations, so
  // this bar is the drag region and holds minimize / maximize / close. Rendered only when
  // isDesktopShell() is true; it reserves --titlebar-h at the top of the viewport.
  import {
    closeWindow,
    minimizeWindow,
    onWindowMaximizedChanged,
    startWindowDragging,
    toggleMaximizeWindow
  } from '../lib';

  let maximized = $state(false);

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

  function onBarMouseDown(e: MouseEvent) {
    if (e.button !== 0) return;
    if (e.detail === 2) void toggleMaximizeWindow();
    else void startWindowDragging();
  }
</script>

<div class="titlebar">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="drag" onmousedown={onBarMouseDown}>
    <svg width="14" height="14" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#2362d8" />
      <path d="M6 9q5-1 9 2v13q-4-3-9-2Z" fill="white" />
      <path d="M17 11q4-3 9-2v13q-5-1-9 2Z" fill="#bcdcff" />
    </svg>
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
    height: var(--titlebar-h, 32px);
    z-index: 30;
    display: flex;
    align-items: stretch;
    background: color-mix(in srgb, var(--paper) 46%, var(--paper-2));
    border-bottom: 1px solid var(--rule);
    color: var(--ink-2);
    user-select: none;
  }
  .drag {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding-left: 12px;
    font-size: 12px;
  }
  .controls {
    display: flex;
  }
  .controls button {
    width: 46px;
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
</style>

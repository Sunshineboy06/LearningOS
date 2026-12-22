<script lang="ts">
  interface Props {
    page: number;
    pageCount: number;
    onPageChange: (page: number) => void;
    storageKey?: string;
    /** Auto-hidden after scrolling: collapses to a compact page pill until hovered/focused/clicked. */
    sleeping?: boolean;
    onWake?: () => void;
  }

  let {
    page,
    pageCount,
    onPageChange,
    storageKey = 'lo.floatingPageBar',
    sleeping = false,
    onWake
  }: Props = $props();

  interface SavedState {
    x: number | null;
    y: number | null;
    collapsed: boolean;
  }

  const MARGIN = 16;

  function loadSaved(): SavedState {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return { x: null, y: null, collapsed: false };
      const parsed = JSON.parse(raw) as Partial<SavedState>;
      return {
        x: typeof parsed.x === 'number' && Number.isFinite(parsed.x) ? parsed.x : null,
        y: typeof parsed.y === 'number' && Number.isFinite(parsed.y) ? parsed.y : null,
        collapsed: Boolean(parsed.collapsed)
      };
    } catch {
      return { x: null, y: null, collapsed: false };
    }
  }

  function persistState(x: number | null, y: number | null, collapsed: boolean) {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ x, y, collapsed }));
    } catch {
      // Ignore storage errors
    }
  }

  const initial = loadSaved();
  let posX = $state<number | null>(initial.x);
  let posY = $state<number | null>(initial.y);
  let collapsed = $state<boolean>(initial.collapsed);
  let dragging = $state(false);
  let pageInput = $state('1');
  let barEl = $state<HTMLElement | null>(null);
  let wakeHover = $state(false);
  let wakeFocus = $state(false);
  let wakeClick = $state(false);
  let focusAfterWake = $state(false);
  let narrow = $state(typeof window !== 'undefined' ? window.innerWidth < 720 : false);
  let dragStartPointerX = 0;
  let dragStartPointerY = 0;
  let dragOriginX = 0;
  let dragOriginY = 0;
  let movedDuringDrag = false;

  let awake = $derived(!sleeping || wakeHover || wakeFocus || wakeClick);

  $effect(() => {
    pageInput = String(page);
  });

  $effect(() => {
    if (!sleeping) wakeClick = false;
  });

  function clampPosition(x: number, y: number): { x: number; y: number } {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const rect = barEl?.getBoundingClientRect();
    const w = rect?.width || (collapsed || (sleeping && !awake) ? 84 : 246);
    const h = rect?.height || 40;
    const maxX = Math.max(MARGIN, vw - w - MARGIN);
    const maxY = Math.max(MARGIN, vh - h - MARGIN);
    return {
      x: Math.round(Math.max(MARGIN, Math.min(x, maxX))),
      y: Math.round(Math.max(MARGIN, Math.min(y, maxY)))
    };
  }

  function ensureClamped() {
    if (posX === null || posY === null) return;
    const clamped = clampPosition(posX, posY);
    posX = clamped.x;
    posY = clamped.y;
  }

  $effect(() => {
    if (typeof window === 'undefined') return;
    ensureClamped();
    const onResize = () => {
      narrow = window.innerWidth < 720;
      ensureClamped();
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  });

  function resetPosition() {
    posX = null;
    posY = null;
    persistState(null, null, collapsed);
  }

  function toggleCollapsed() {
    collapsed = !collapsed;
    persistState(posX, posY, collapsed);
    requestAnimationFrame(() => ensureClamped());
  }

  function handleDragStart(e: PointerEvent) {
    if (e.button !== 0 || !barEl) return;
    e.preventDefault();
    const rect = barEl.getBoundingClientRect();
    dragging = true;
    movedDuringDrag = false;
    dragStartPointerX = e.clientX;
    dragStartPointerY = e.clientY;
    dragOriginX = rect.left;
    dragOriginY = rect.top;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handleDragMove(e: PointerEvent) {
    if (!dragging) return;
    const dx = e.clientX - dragStartPointerX;
    const dy = e.clientY - dragStartPointerY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      movedDuringDrag = true;
    }
    const clamped = clampPosition(dragOriginX + dx, dragOriginY + dy);
    posX = clamped.x;
    posY = clamped.y;
  }

  function handleDragEnd(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    if (movedDuringDrag && posX !== null && posY !== null) {
      persistState(posX, posY, collapsed);
    }
  }

  function handleGripKeyDown(e: KeyboardEvent) {
    if (e.key === 'Home') {
      e.preventDefault();
      resetPosition();
      return;
    }
    const step = e.shiftKey ? 40 : 14;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    if (!barEl) return;
    const rect = barEl.getBoundingClientRect();
    const baseX = posX ?? rect.left;
    const baseY = posY ?? rect.top;
    const clamped = clampPosition(baseX + dx, baseY + dy);
    posX = clamped.x;
    posY = clamped.y;
    persistState(posX, posY, collapsed);
  }

  function goToPage(target: number) {
    const safe = Math.max(1, Math.min(pageCount, Math.round(target)));
    pageInput = String(safe);
    if (safe !== page) {
      onPageChange(safe);
    }
  }

  function handleInputSubmit(e: SubmitEvent) {
    e.preventDefault();
    const num = Number(pageInput.trim());
    if (Number.isFinite(num) && num >= 1) {
      goToPage(num);
    } else {
      pageInput = String(page);
    }
  }

  function focusEquivalentControl(): boolean {
    const root = barEl;
    if (!root) return false;
    const candidates = [
      root.querySelector<HTMLElement>('#floating-page-input'),
      root.querySelector<HTMLElement>('.nav-btn:not([disabled])'),
      root.querySelector<HTMLElement>('.collapsed-pill'),
      root.querySelector<HTMLElement>('.drag-grip')
    ];
    for (const el of candidates) {
      if (!el) continue;
      el.focus({ preventScroll: true });
      if (document.activeElement === el) return true;
    }
    return false;
  }

  function wakeFromSleep() {
    if (!sleeping || wakeClick) return;
    wakeClick = true;
    focusAfterWake = true;
    onWake?.();
  }

  // The sleeping pill is replaced by the full bar when it wakes; move focus to its equivalent
  // control so keyboard users do not fall back to <body>. Covers both focusin and click races.
  $effect(() => {
    if (!awake || !focusAfterWake) return;
    focusAfterWake = false;
    if (focusEquivalentControl()) wakeFocus = true;
  });

  let positionStyle = $derived(
    posX !== null && posY !== null
      ? `left: ${posX}px; top: ${posY}px; bottom: auto;`
      : narrow
        ? `left: 12px; bottom: calc(var(--tabbar-height, 58px) + env(safe-area-inset-bottom) + 68px);`
        : `left: 20px; bottom: calc(22px + env(safe-area-inset-bottom));`
  );
</script>

{#if pageCount > 0}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={barEl}
    class="floating-page-bar"
    class:is-dragging={dragging}
    class:is-collapsed={collapsed}
    class:is-sleeping={sleeping && !awake}
    style={positionStyle}
    role="region"
    aria-label="悬浮翻页条"
    onpointerenter={() => {
      if (sleeping) {
        wakeHover = true;
        onWake?.();
      }
    }}
    onpointerleave={() => {
      wakeHover = false;
    }}
    onfocusin={(e) => {
      const wasSleeping = sleeping && !awake;
      wakeFocus = true;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.sleeping-pill')) {
        // Keep the bar awake and schedule focus transfer to the full bar's equivalent control.
        wakeClick = true;
        focusAfterWake = true;
        if (collapsed) toggleCollapsed();
      }
      if (wasSleeping) onWake?.();
    }}
    onfocusout={(e) => {
      const next = e.relatedTarget as Node | null;
      if (next && barEl?.contains(next)) return;
      if (focusAfterWake) return;
      const active = document.activeElement as Node | null;
      if (active && barEl?.contains(active)) return;
      wakeFocus = false;
      wakeClick = false;
    }}
  >
    {#if sleeping && !awake}
      <button
        type="button"
        class="sleeping-pill"
        aria-label={`第 ${page} 页，共 ${pageCount} 页，展开翻页条`}
        title="展开翻页条"
        onclick={() => {
          wakeFromSleep();
          if (collapsed) toggleCollapsed();
        }}
      >
        <span>{page}</span>
        <span class="slash">/</span>
        <span>{pageCount}</span>
      </button>
    {:else}
      <button
        type="button"
        class="drag-grip"
        title="拖拽移动（方向键微调，双击或 Home 复位左下角）"
        aria-label="拖拽移动翻页条，方向键微调，Home 复位左下角"
        onpointerdown={handleDragStart}
        onpointermove={handleDragMove}
        onpointerup={handleDragEnd}
        onpointercancel={handleDragEnd}
        onkeydown={handleGripKeyDown}
        ondblclick={resetPosition}
      >
        <svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true">
          <circle cx="3.5" cy="3" r="1.2" />
          <circle cx="8.5" cy="3" r="1.2" />
          <circle cx="3.5" cy="7" r="1.2" />
          <circle cx="8.5" cy="7" r="1.2" />
          <circle cx="3.5" cy="11" r="1.2" />
          <circle cx="8.5" cy="11" r="1.2" />
        </svg>
      </button>

      {#if collapsed}
        <button
          type="button"
          class="collapsed-pill"
          title="点击展开翻页条"
          onclick={toggleCollapsed}
        >
          <span>{page}</span>
          <span class="slash">/</span>
          <span>{pageCount}</span>
        </button>
      {:else}
        <button
          type="button"
          class="nav-btn"
          aria-label="上一页"
          title="上一页"
          disabled={page <= 1}
          onclick={() => goToPage(page - 1)}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <form class="page-form" onsubmit={handleInputSubmit}>
          <label class="sr-only" for="floating-page-input">跳转到指定页码</label>
          <input
            id="floating-page-input"
            type="text"
            inputmode="numeric"
            class="page-input"
            bind:value={pageInput}
            onblur={() => {
              const num = Number(pageInput.trim());
              if (Number.isFinite(num) && num >= 1) goToPage(num);
              else pageInput = String(page);
            }}
          />
          <span class="page-total">/ {pageCount}</span>
        </form>

        <button
          type="button"
          class="nav-btn"
          aria-label="下一页"
          title="下一页"
          disabled={page >= pageCount}
          onclick={() => goToPage(page + 1)}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>

        <span class="bar-sep" aria-hidden="true"></span>

        <button
          type="button"
          class="collapse-btn"
          aria-label="折叠为页码胶囊"
          title="折叠为胶囊"
          onclick={toggleCollapsed}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12h14" />
          </svg>
        </button>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .floating-page-bar {
    position: fixed;
    z-index: 34;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 7px 4px 5px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--card) 92%, transparent);
    backdrop-filter: blur(14px) saturate(1.2);
    -webkit-backdrop-filter: blur(14px) saturate(1.2);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    color: var(--ink);
    user-select: none;
    max-width: calc(100vw - 12px);
    transition: opacity 0.18s ease, transform 0.18s ease;
  }

  .floating-page-bar.is-sleeping {
    opacity: 0.76;
    padding: 2px;
    transform: translateY(2px);
  }

  .floating-page-bar.is-sleeping:hover,
  .floating-page-bar.is-sleeping:focus-within {
    opacity: 1;
  }

  .floating-page-bar.is-dragging {
    cursor: grabbing;
    box-shadow: 0 20px 44px -16px rgba(15, 20, 35, 0.45);
    border-color: var(--green-700);
  }

  .sleeping-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    min-height: 36px;
    padding: 0 12px;
    border-radius: 99px;
    font-size: 12.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .sleeping-pill:hover,
  .sleeping-pill:focus-visible {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .drag-grip {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 32px;
    border-radius: 99px;
    color: var(--ink-3);
    cursor: grab;
    touch-action: none;
  }

  .drag-grip:hover {
    color: var(--ink);
    background: var(--paper-2);
  }

  .is-dragging .drag-grip {
    cursor: grabbing;
    color: var(--green-700);
  }

  .collapsed-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    min-height: 32px;
    padding: 4px 10px 4px 6px;
    border-radius: 99px;
    font-size: 12.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .collapsed-pill:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .slash {
    color: var(--ink-3);
    font-weight: 400;
  }

  .nav-btn,
  .collapse-btn {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    color: var(--ink-2);
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .nav-btn:hover:not(:disabled),
  .collapse-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .page-form {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 2px;
  }

  .page-input {
    width: 40px;
    height: 28px;
    padding: 0 4px;
    text-align: center;
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    border-radius: 7px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
  }

  .page-input:focus {
    outline: none;
    border-color: var(--green-700);
    background: var(--card);
  }

  .page-total {
    font-size: 12.5px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .bar-sep {
    width: 1px;
    height: 16px;
    background: var(--rule);
    margin: 0 2px;
  }

  @media (max-width: 719px) {
    .floating-page-bar {
      gap: 2px;
      padding: 3px 5px;
    }

    .nav-btn,
    .collapse-btn {
      width: 38px;
      height: 38px;
    }

    .drag-grip {
      width: 28px;
      height: 38px;
    }

    .sleeping-pill {
      min-height: 40px;
      padding: 0 14px;
    }

    .page-input {
      width: 34px;
      height: 32px;
    }

    .page-total {
      font-size: 12px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .floating-page-bar {
      transition: none;
    }
  }
</style>

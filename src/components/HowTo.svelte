<script module lang="ts">
  import type { Feature as TourIdShape } from './tour/tours';
  export type Feature = TourIdShape;
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { getTour } from './tour/tours';
  import { notifyTourVisible } from './tour/tour-events';
  import type { Feature as TourFeature, TourPlacement, TourStep } from './tour/tours';

  let {
    id,
    close,
    abandon,
    auto = false
  }: { id: TourFeature; close: () => void; abandon?: () => void; auto?: boolean } = $props();

  const AUTO_STEP_MS = 12000;
  let dialog: HTMLDialogElement;
  let cardEl = $state<HTMLElement | null>(null);
  let step = $state(0);
  let rect = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  let cardPos = $state<{ left: number; top: number } | null>(null);
  let placement = $state<TourPlacement>('center');
  let sheet = $state(false);
  let targetEl: HTMLElement | null = null;
  let autoPlay = $state(false);
  let progress = $state(0);
  let reduceMotion = $state(false);
  let setupToken = 0;
  let retryTimers: ReturnType<typeof setTimeout>[] = [];
  let resizeObserver: ResizeObserver | null = null;

  const tour = $derived(getTour(id));
  const steps = $derived((tour?.steps ?? []) as TourStep[]);
  const current = $derived(steps[step]);
  const tourLabel = $derived(tour?.label ?? '功能导览');
  const last = $derived(step >= steps.length - 1);
  const pointerPos = $derived(
    rect
      ? {
          x: Math.max(rect.x + 10, Math.min(rect.x + rect.w - 12, rect.x + rect.w * 0.66)),
          y: Math.max(rect.y + 10, Math.min(rect.y + rect.h - 12, rect.y + rect.h * 0.56))
        }
      : null
  );
  const spotlightRadius = $derived(
    rect
      ? Math.max(8, Math.min(18, Math.min(rect.w, rect.h) * 0.22))
      : 14
  );

  function isVisible(el: HTMLElement): boolean {
    if (!el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function pickTarget(item: TourStep): HTMLElement | null {
    const selectors = [...(item.selectors ?? []), ...(item.selector ? [item.selector] : [])];
    for (const selector of selectors) {
      let nodes: NodeListOf<HTMLElement>;
      try {
        nodes = document.querySelectorAll<HTMLElement>(selector);
      } catch {
        continue;
      }
      for (const node of Array.from(nodes)) {
        if (dialog?.contains(node)) continue;
        if (isVisible(node)) return node;
      }
    }
    return null;
  }

  function choosePlacement(r: { x: number; y: number; w: number; h: number }, item: TourStep): TourPlacement {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw < 680) return 'center';
    if (item.placement === 'center') return 'center';
    if (item.placement) {
      if (item.placement === 'bottom' && vh - (r.y + r.h) >= 190) return 'bottom';
      if (item.placement === 'top' && r.y >= 190) return 'top';
      if (item.placement === 'right' && vw - (r.x + r.w) >= 390) return 'right';
      if (item.placement === 'left' && r.x >= 390) return 'left';
    }
    const spaces: Array<[TourPlacement, number]> = [
      ['bottom', vh - (r.y + r.h)],
      ['top', r.y],
      ['right', vw - (r.x + r.w)],
      ['left', r.x]
    ];
    spaces.sort((a, b) => b[1] - a[1]);
    const best = spaces[0];
    if (best[1] >= 190) return best[0];
    return 'center';
  }

  function positionCard() {
    if (!current) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    sheet = vw < 660;
    if (sheet) {
      placement = 'center';
      cardPos = null;
      return;
    }
    const cardW = cardEl?.offsetWidth || 384;
    const cardH = cardEl?.offsetHeight || 260;
    if (!rect) {
      placement = 'center';
      cardPos = {
        left: Math.max(12, (vw - cardW) / 2),
        top: Math.max(12, (vh - cardH) / 2)
      };
      return;
    }
    const nextPlacement = choosePlacement(rect, current);
    placement = nextPlacement;
    let left = (vw - cardW) / 2;
    let top = (vh - cardH) / 2;
    if (nextPlacement === 'bottom') {
      left = rect.x + rect.w / 2 - cardW / 2;
      top = rect.y + rect.h + 18;
    } else if (nextPlacement === 'top') {
      left = rect.x + rect.w / 2 - cardW / 2;
      top = rect.y - cardH - 18;
    } else if (nextPlacement === 'right') {
      left = rect.x + rect.w + 18;
      top = rect.y + rect.h / 2 - cardH / 2;
    } else if (nextPlacement === 'left') {
      left = rect.x - cardW - 18;
      top = rect.y + rect.h / 2 - cardH / 2;
    }
    cardPos = {
      left: Math.round(Math.max(14, Math.min(vw - cardW - 14, left))),
      top: Math.round(Math.max(14, Math.min(vh - cardH - 14, top)))
    };
  }

  function measure() {
    if (!targetEl || !targetEl.isConnected) {
      rect = null;
      positionCard();
      return;
    }
    const r = targetEl.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) {
      rect = null;
      positionCard();
      return;
    }
    const pad = 5;
    rect = {
      x: Math.max(0, r.left - pad),
      y: Math.max(0, r.top - pad),
      w: Math.min(window.innerWidth, r.width + pad * 2),
      h: Math.min(window.innerHeight, r.height + pad * 2)
    };
    positionCard();
  }

  function applyTarget(scroll: boolean) {
    if (!current) return;
    const found = pickTarget(current);
    if (!found) {
      targetEl = null;
      rect = null;
      positionCard();
      return;
    }
    targetEl = found;
    if (scroll && typeof found.scrollIntoView === 'function') {
      const r = found.getBoundingClientRect();
      const inView = r.top >= 64 && r.bottom <= window.innerHeight - 64 && r.left >= 0 && r.right <= window.innerWidth;
      if (!inView) {
        found.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    }
    measure();
    resizeObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => measure());
      resizeObserver.observe(found);
    }
    const token = setupToken;
    requestAnimationFrame(() => {
      if (token !== setupToken) return;
      measure();
      void tick().then(positionCard);
    });
    retryTimers.push(
      setTimeout(() => {
        if (token === setupToken) measure();
      }, 260),
      setTimeout(() => {
        if (token === setupToken) measure();
      }, 620)
    );
  }

  function setupStep() {
    const token = ++setupToken;
    for (const timer of retryTimers) clearTimeout(timer);
    retryTimers = [];
    void tick().then(() => {
      if (token !== setupToken) return;
      applyTarget(true);
    });
  }

  function go(next: number) {
    if (next < 0 || next >= steps.length || next === step) return;
    step = next;
    progress = 0;
    setupStep();
  }

  function finish() {
    close();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish();
    } else if (event.key === 'ArrowRight' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (!last) go(step + 1);
    } else if (event.key === 'ArrowLeft' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      go(step - 1);
    }
  }

  function onWindowScrollOrResize() {
    if (!targetEl) return;
    measure();
  }

  onMount(() => {
    reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    dialog.showModal();
    // Safety net: a modal dialog that cannot be seen still makes the whole page inert.
    if (!steps.length || dialog.getClientRects().length === 0 || getComputedStyle(dialog).display === 'none') {
      dialog.close();
      (abandon ?? close)();
      return;
    }
    autoPlay = auto && steps.length > 1 && !reduceMotion;
    notifyTourVisible(true);
    setupStep();
    void tick().then(() => cardEl?.focus({ preventScroll: true }));
    window.addEventListener('resize', onWindowScrollOrResize);
    window.addEventListener('scroll', onWindowScrollOrResize, true);
    return () => {
      setupToken++;
      for (const timer of retryTimers) clearTimeout(timer);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowScrollOrResize);
      window.removeEventListener('scroll', onWindowScrollOrResize, true);
      notifyTourVisible(false);
      dialog.close();
    };
  });

  $effect(() => {
    if (!autoPlay || steps.length < 2) return;
    const index = step;
    let elapsed = 0;
    progress = 0;
    const timer = setInterval(() => {
      if (document.hidden || cardEl?.matches(':hover')) return;
      elapsed += 100;
      progress = Math.min(1, elapsed / AUTO_STEP_MS);
      if (elapsed >= AUTO_STEP_MS) {
        elapsed = 0;
        if (index < steps.length - 1) go(index + 1);
        else finish();
      }
    }, 100);
    return () => clearInterval(timer);
  });
</script>

<dialog
  class="tour-dialog"
  class:reduce-motion={reduceMotion}
  aria-labelledby="guide-title"
  bind:this={dialog}
  oncancel={(e) => {
    e.preventDefault();
    finish();
  }}
  onkeydown={onKeydown}
>
  {#if current}
    <div class="tour-layer">
      {#if rect}
        <div
          class="tour-spot"
          style:left={`${rect.x}px`}
          style:top={`${rect.y}px`}
          style:width={`${rect.w}px`}
          style:height={`${rect.h}px`}
          style:border-radius={`${spotlightRadius}px`}
          aria-hidden="true"
        ></div>
        {#if pointerPos}
          <div
            class="tour-pointer"
            style:transform={`translate3d(${pointerPos.x}px, ${pointerPos.y}px, 0)`}
            aria-hidden="true"
          >
            <span class="pointer-ripple"></span>
            <span class="pointer-dot"></span>
          </div>
        {/if}
      {:else}
        <div class="tour-dim" aria-hidden="true"></div>
      {/if}

      <section
        class="tour-card"
        class:is-sheet={sheet}
        class:is-center={placement === 'center'}
        bind:this={cardEl}
        tabindex="-1"
        style={cardPos && !sheet ? `left:${cardPos.left}px; top:${cardPos.top}px` : undefined}
      >
        <div class="tour-progress-track" aria-hidden="true">
          <span class="tour-progress-fill" style:width={`${((step + (autoPlay ? progress : 0)) / steps.length) * 100}%`}></span>
        </div>

        <header class="tour-head">
          <div class="tour-brand">
            <span class="tour-beacon" aria-hidden="true"><i></i><i></i></span>
            <div>
              <p class="tour-kicker">{tour.kicker ?? '功能导览'} · {tourLabel}</p>
              <span class="tour-step-count">{step + 1} / {steps.length}</span>
            </div>
          </div>
          <button type="button" class="tour-close" aria-label="跳过导览" title="跳过导览" onclick={finish}>
            <Icon name="close" size={15} />
          </button>
        </header>

        {#key step}
          <div class="tour-copy">
            <h2 id="guide-title">{current.title}</h2>
            {#if !rect}
              <div class="tour-illustration" aria-hidden="true">
                <div class="illus-window">
                  <span class="illus-bar"></span>
                  <span class="illus-line is-strong"></span>
                  <span class="illus-line"></span>
                  <span class="illus-line is-short"></span>
                  <span class="illus-cursor"><i></i></span>
                </div>
              </div>
            {/if}
            <p class="tour-body">{current.body}</p>
            {#if current.tip}
              <p class="tour-tip"><Icon name="sparkles" size={13} /><span>{current.tip}</span></p>
            {/if}
          </div>
        {/key}

        <div class="tour-dots" role="tablist" aria-label="导览步骤">
          {#each steps as item, i (i)}
            <button
              type="button"
              class="tour-dot"
              class:is-current={i === step}
              class:is-done={i < step}
              role="tab"
              aria-selected={i === step}
              aria-label={`第 ${i + 1} 步：${item.title}`}
              title={item.title}
              onclick={() => go(i)}
            ></button>
          {/each}
        </div>

        <footer class="tour-foot">
          <div class="tour-foot-left">
            <button type="button" class="tour-skip" onclick={finish}>跳过</button>
            {#if steps.length > 1}
              <button
                type="button"
                class="tour-auto"
                class:is-on={autoPlay}
                aria-pressed={autoPlay}
                onclick={() => (autoPlay = !autoPlay)}
              >
                <span class="auto-dot" aria-hidden="true"></span>{autoPlay ? '自动演示中' : '自动演示'}
              </button>
            {/if}
          </div>
          <div class="tour-foot-actions">
            <button type="button" class="btn btn-sm btn-ghost tour-prev" disabled={step === 0} onclick={() => go(step - 1)}>
              上一步
            </button>
            <button type="button" class="btn btn-sm btn-primary tour-next" onclick={() => (last ? finish() : go(step + 1))}>
              {last ? '完成导览' : '下一步'}
            </button>
          </div>
        </footer>
        <p class="tour-keys" aria-hidden="true">← → 切换步骤 · Esc 跳过 · 高亮区域就是现在要看的入口</p>
      </section>
    </div>
  {/if}
</dialog>

<style>
  .tour-dialog {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink);
    overflow: hidden;
  }
  .tour-dialog::backdrop {
    background: transparent;
  }
  .tour-layer {
    position: fixed;
    inset: 0;
    pointer-events: none;
    font-family: var(--font-body, system-ui, sans-serif);
  }
  .tour-dim {
    position: fixed;
    inset: 0;
    background: rgba(8, 20, 38, 0.58);
    backdrop-filter: blur(2px);
    -webkit-backdrop-filter: blur(2px);
    pointer-events: none;
  }
  .tour-spot {
    position: fixed;
    z-index: 1;
    border: 2px solid #ffffff;
    box-shadow:
      0 0 0 9999px rgba(8, 20, 38, 0.58),
      0 0 0 5px color-mix(in srgb, var(--green-500, #2f9e8f) 55%, transparent),
      0 12px 34px rgba(0, 0, 0, 0.28);
    pointer-events: none;
    transition:
      left 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      top 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      width 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      height 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      border-radius 240ms ease;
    animation: spot-pulse 2.4s ease-in-out infinite;
  }
  @keyframes spot-pulse {
    0%, 100% { border-color: #ffffff; }
    50% { border-color: color-mix(in srgb, #bfece5 80%, white); }
  }
  .tour-pointer {
    position: fixed;
    z-index: 4;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    pointer-events: none;
    transition: transform 620ms cubic-bezier(0.22, 0.9, 0.25, 1);
  }
  .pointer-dot {
    position: absolute;
    left: -9px;
    top: -9px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #ffffff;
    border: 3px solid var(--green-700, #0f766e);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
    animation: pointer-press 2.2s ease-in-out infinite;
  }
  .pointer-ripple {
    position: absolute;
    left: -18px;
    top: -18px;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.85);
    animation: pointer-ripple 2.2s ease-out infinite;
  }
  @keyframes pointer-press {
    0%, 38%, 100% { transform: scale(1); }
    46% { transform: scale(0.72); }
    56% { transform: scale(1.06); }
  }
  @keyframes pointer-ripple {
    0%, 38% { transform: scale(0.5); opacity: 0; }
    46% { transform: scale(0.75); opacity: 0.95; }
    100% { transform: scale(1.65); opacity: 0; }
  }

  .tour-card {
    position: fixed;
    z-index: 5;
    width: min(392px, calc(100vw - 28px));
    pointer-events: auto;
    padding: 16px 18px 12px;
    border-radius: 20px;
    border: 1px solid color-mix(in srgb, var(--rule, #d8e1e0) 80%, white);
    background:
      linear-gradient(155deg, color-mix(in srgb, var(--card, #fff) 96%, white), var(--card, #fff));
    box-shadow:
      0 24px 70px rgba(5, 18, 34, 0.32),
      0 2px 0 rgba(255, 255, 255, 0.65) inset;
    display: flex;
    flex-direction: column;
    gap: 10px;
    outline: none;
    animation: card-in 260ms cubic-bezier(0.2, 0.85, 0.3, 1);
  }
  .tour-card.is-sheet {
    left: 12px !important;
    right: 12px;
    top: auto !important;
    bottom: 12px;
    width: auto;
    max-height: 58dvh;
    overflow-y: auto;
    border-radius: 22px;
    padding: 14px 16px 10px;
  }
  @keyframes card-in {
    from { opacity: 0; transform: translateY(8px) scale(0.985); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .tour-progress-track {
    position: absolute;
    left: 18px;
    right: 18px;
    top: 0;
    height: 3px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--rule, #dbe5e4) 75%, transparent);
    overflow: hidden;
  }
  .tour-progress-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--green-700, #0f766e), var(--green-500, #2f9e8f));
    transition: width 180ms linear;
  }
  .tour-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }
  .tour-brand {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }
  .tour-beacon {
    position: relative;
    width: 26px;
    height: 26px;
    flex: none;
    border-radius: 9px;
    background: var(--green-wash, #e8f5f2);
    display: grid;
    place-items: center;
  }
  .tour-beacon i:first-child {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--green-700, #0f766e);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--green-700, #0f766e) 18%, transparent);
    animation: beacon-breathe 1.8s ease-in-out infinite;
  }
  .tour-beacon i:last-child {
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--green-700, #0f766e) 50%, transparent);
    animation: beacon-ring 1.8s ease-out infinite;
  }
  @keyframes beacon-breathe {
    50% { transform: scale(0.8); }
  }
  @keyframes beacon-ring {
    from { transform: scale(0.6); opacity: 0.8; }
    to { transform: scale(1.35); opacity: 0; }
  }
  .tour-kicker {
    margin: 0;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--green-700, #0f766e);
    line-height: 1.35;
  }
  .tour-step-count {
    font-size: 11px;
    color: var(--ink-3, #6c7b7b);
    font-variant-numeric: tabular-nums;
  }
  .tour-close {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex: none;
    border-radius: 50%;
    color: var(--ink-2, #4a5b5b);
    background: transparent;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .tour-close:hover {
    background: var(--paper-2, #edf2f1);
    color: var(--ink);
  }
  .tour-copy {
    display: flex;
    flex-direction: column;
    gap: 8px;
    animation: copy-in 260ms ease both;
  }
  @keyframes copy-in {
    from { opacity: 0; transform: translateY(5px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .tour-copy h2 {
    margin: 0;
    font-size: 18.5px;
    line-height: 1.35;
    letter-spacing: -0.01em;
    color: var(--ink, #172222);
  }
  .tour-body {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.68;
    color: var(--ink-2, #445454);
  }
  .tour-tip {
    margin: 0;
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 8px 10px;
    border-radius: 11px;
    background: var(--green-wash, #e8f5f2);
    color: var(--green-800, #145a54);
    font-size: 12px;
    line-height: 1.55;
  }
  .tour-tip :global(svg) {
    flex: none;
    margin-top: 1px;
  }
  .tour-illustration {
    height: 104px;
    border-radius: 14px;
    background:
      radial-gradient(circle at 20% 10%, rgba(47, 158, 143, 0.16), transparent 50%),
      linear-gradient(150deg, var(--green-wash, #e8f5f2), color-mix(in srgb, var(--paper, #f6f8f7) 80%, white));
    display: grid;
    place-items: center;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--rule, #d8e1e0) 70%, transparent);
  }
  .illus-window {
    position: relative;
    width: 72%;
    padding: 12px 13px 13px;
    border-radius: 12px;
    background: var(--card, #fff);
    box-shadow: 0 10px 26px rgba(14, 40, 40, 0.14);
    display: grid;
    gap: 6px;
  }
  .illus-bar {
    display: block;
    height: 5px;
    width: 34%;
    border-radius: 99px;
    background: color-mix(in srgb, var(--green-700, #0f766e) 65%, white);
    margin-bottom: 2px;
  }
  .illus-line {
    display: block;
    height: 5px;
    width: 88%;
    border-radius: 99px;
    background: var(--rule, #dbe4e3);
  }
  .illus-line.is-strong { width: 66%; background: color-mix(in srgb, var(--ink-2, #4a5b5b) 35%, white); }
  .illus-line.is-short { width: 48%; }
  .illus-cursor {
    position: absolute;
    right: 16%;
    bottom: 14px;
    width: 18px;
    height: 18px;
    animation: illus-cursor 3.2s cubic-bezier(0.3, 0.1, 0.3, 1) infinite;
  }
  .illus-cursor::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: #fff;
    border: 2.5px solid var(--green-700, #0f766e);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.22);
  }
  .illus-cursor i {
    position: absolute;
    inset: -7px;
    border-radius: 50%;
    border: 1.5px solid color-mix(in srgb, var(--green-700, #0f766e) 60%, white);
    animation: pointer-ripple 2s ease-out infinite;
  }
  @keyframes illus-cursor {
    0%, 12%, 100% { transform: translate(12px, 8px) scale(1); }
    42%, 54% { transform: translate(-28px, -2px) scale(0.82); }
    62% { transform: translate(-28px, -2px) scale(1.06); }
  }
  .tour-dots {
    display: flex;
    align-items: center;
    gap: 5px;
    padding-top: 2px;
    flex-wrap: wrap;
  }
  .tour-dot {
    width: 7px;
    height: 7px;
    padding: 0;
    border-radius: 99px;
    background: var(--rule-strong, #c6d2d1);
    transition: width 180ms ease, background-color 180ms ease;
  }
  .tour-dot.is-done {
    background: color-mix(in srgb, var(--green-700, #0f766e) 45%, white);
  }
  .tour-dot.is-current {
    width: 20px;
    background: var(--green-700, #0f766e);
  }
  .tour-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .tour-foot-left,
  .tour-foot-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tour-skip {
    font-size: 12px;
    color: var(--ink-3, #6c7b7b);
    padding: 4px 6px;
    border-radius: 7px;
  }
  .tour-skip:hover {
    color: var(--ink);
    background: var(--paper-2, #edf2f1);
  }
  .tour-auto {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    color: var(--ink-3, #6c7b7b);
    padding: 4px 7px;
    border-radius: 99px;
    border: 1px solid transparent;
  }
  .tour-auto.is-on {
    color: var(--green-800, #145a54);
    background: var(--green-wash, #e8f5f2);
    border-color: color-mix(in srgb, var(--green-700, #0f766e) 22%, transparent);
  }
  .auto-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.6;
  }
  .tour-auto.is-on .auto-dot {
    opacity: 1;
    animation: beacon-breathe 1.4s ease-in-out infinite;
  }
  .tour-keys {
    margin: 0;
    text-align: center;
    font-size: 10.5px;
    color: var(--ink-3, #7b8989);
    letter-spacing: 0.01em;
  }
  button:focus-visible {
    outline: 2px solid var(--green-700, #0f766e);
    outline-offset: 2px;
  }
  @media (max-width: 660px) {
    .tour-keys { display: none; }
    .tour-copy h2 { font-size: 17px; }
    .tour-foot-actions { margin-left: auto; }
  }
  .tour-dialog.reduce-motion *,
  .tour-dialog.reduce-motion *::before,
  .tour-dialog.reduce-motion *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
  @media (prefers-reduced-motion: reduce) {
    .tour-dialog *,
    .tour-dialog *::before,
    .tour-dialog *::after {
      animation-duration: 0.001ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.001ms !important;
    }
  }
</style>
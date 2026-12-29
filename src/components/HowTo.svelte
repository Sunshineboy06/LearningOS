<script module lang="ts">
  import type { Feature as TourIdShape } from './tour/tours';
  export type Feature = TourIdShape;
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { getTour } from './tour/tours';
  import { notifyTourVisible } from './tour/tour-events';
  import { getUiSkin, onUiSkinChanged, type UiSkinId } from './skin';
  import type { Feature as TourFeature, TourPlacement, TourStep } from './tour/tours';

  let {
    id,
    close,
    abandon,
    skin
  }: { id: TourFeature; close: () => void; abandon?: () => void; auto?: boolean; skin?: UiSkinId } = $props();

  let liveSkin = $state<UiSkinId>(getUiSkin());
  const activeSkin = $derived<UiSkinId>(skin ?? liveSkin);
  let tourSpace = $state<'today' | 'spaces' | 'reading' | 'english' | 'exam' | 'footprints' | 'ice'>('today');

  function detectTourSpace(): 'today' | 'spaces' | 'reading' | 'english' | 'exam' | 'footprints' | 'ice' {
    if (typeof document === 'undefined') return 'today';
    const shell = document.querySelector<HTMLElement>('.app-shell');
    const atlasAttr = shell?.dataset.atlas;
    const studyAttr = shell?.dataset.studyPage;
    if (atlasAttr === 'spaces' || studyAttr === 'space-detail' || studyAttr === 'lesson') return 'spaces';
    if (atlasAttr === 'reading' || studyAttr === 'reading' || studyAttr === 'read') return 'reading';
    if (atlasAttr === 'english' || studyAttr === 'english' || studyAttr === 'words') return 'english';
    if (studyAttr === 'review') return document.querySelector('.is-flashcard') ? 'spaces' : 'english';
    if (atlasAttr === 'exam' || studyAttr === 'exam') return 'exam';
    if (atlasAttr === 'footprints' || studyAttr === 'footprints') return 'footprints';
    if (studyAttr === 'ice-appearance') return 'ice';
    return 'today';
  }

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

  const tour = $derived(getTour(id, activeSkin));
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
    tourSpace = detectTourSpace();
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
    autoPlay = false;
    notifyTourVisible(true);
    setupStep();
    void tick().then(() => cardEl?.focus({ preventScroll: true }));
    const stopSkinSync = onUiSkinChanged((next) => {
      liveSkin = next;
    });
    window.addEventListener('resize', onWindowScrollOrResize);
    window.addEventListener('scroll', onWindowScrollOrResize, true);
    return () => {
      setupToken++;
      for (const timer of retryTimers) clearTimeout(timer);
      resizeObserver?.disconnect();
      stopSkinSync();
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
  class:is-classic={activeSkin === 'classic'}
  class:reduce-motion={reduceMotion}
  data-tour-skin={activeSkin}
  data-tour-space={tourSpace}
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
        {#if !current.tip?.includes('← →')}
          <p class="tour-keys" aria-hidden="true">← → 切换步骤 · Esc 跳过 · 高亮区域就是现在要看的入口</p>
        {/if}
      </section>
    </div>
  {/if}
</dialog>

<style>
  .tour-dialog {
    --tour-accent: #184578;
    --tour-accent-mid: #2b7fff;
    --tour-wash: #e6f0fe;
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
  .tour-dialog[data-tour-space='spaces'] { --tour-accent: #7a5024; --tour-accent-mid: #b87c3e; --tour-wash: #f4e6d0; }
  .tour-dialog[data-tour-space='reading'] { --tour-accent: #1d564c; --tour-accent-mid: #2f8574; --tour-wash: #dff0ea; }
  .tour-dialog[data-tour-space='english'] { --tour-accent: #17457a; --tour-accent-mid: #3278c4; --tour-wash: #dfedff; }
  .tour-dialog[data-tour-space='exam'] { --tour-accent: #193c66; --tour-accent-mid: #336eb0; --tour-wash: #dde9f7; }
  .tour-dialog[data-tour-space='footprints'] { --tour-accent: #48417a; --tour-accent-mid: #746bb8; --tour-wash: #e8e5f9; }
  .tour-dialog[data-tour-space='ice'] { --tour-accent: #1d5d9b; --tour-accent-mid: #4098e6; --tour-wash: #dff1ff; }
  :global([data-theme='dark']) .tour-dialog {
    --tour-accent: #7dd3fc;
    --tour-accent-mid: #bae6fd;
    --tour-wash: #182b40;
  }
  :global([data-theme='dark']) .tour-dialog[data-tour-space='spaces'] { --tour-accent: #e8c996; --tour-accent-mid: #f4ddb4; --tour-wash: #2e2418; }
  :global([data-theme='dark']) .tour-dialog[data-tour-space='reading'] { --tour-accent: #7ddbc8; --tour-accent-mid: #aef0e2; --tour-wash: #17332e; }
  :global([data-theme='dark']) .tour-dialog[data-tour-space='english'] { --tour-accent: #8cc4fa; --tour-accent-mid: #b9dcff; --tour-wash: #182b42; }
  :global([data-theme='dark']) .tour-dialog[data-tour-space='exam'] { --tour-accent: #7bb5f0; --tour-accent-mid: #a9d1f8; --tour-wash: #172840; }
  :global([data-theme='dark']) .tour-dialog[data-tour-space='footprints'] { --tour-accent: #b9b0f5; --tour-accent-mid: #d7d1fc; --tour-wash: #252242; }
  :global([data-theme='dark']) .tour-dialog[data-tour-space='ice'] { --tour-accent: #8cd8ff; --tour-accent-mid: #bceaff; --tour-wash: #162e45; }
  .tour-dialog::backdrop {
    background: transparent;
  }
  .tour-layer {
    position: fixed;
    inset: 0;
    pointer-events: none;
    font-family: var(--sans, system-ui, sans-serif);
  }
  .tour-dim {
    position: fixed;
    inset: 0;
    background: rgba(10, 22, 40, 0.5);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
    pointer-events: none;
  }
  .tour-spot {
    position: fixed;
    z-index: 1;
    border: 1.5px solid rgba(255, 255, 255, 0.92);
    box-shadow:
      0 0 0 9999px rgba(10, 22, 40, 0.5),
      0 0 0 5px rgba(125, 211, 252, 0.28),
      0 14px 36px rgba(6, 16, 32, 0.26);
    pointer-events: none;
    transition:
      left 340ms cubic-bezier(0.22, 0.8, 0.28, 1),
      top 340ms cubic-bezier(0.22, 0.8, 0.28, 1),
      width 340ms cubic-bezier(0.22, 0.8, 0.28, 1),
      height 340ms cubic-bezier(0.22, 0.8, 0.28, 1),
      border-radius 220ms ease;
  }
  .tour-pointer {
    position: fixed;
    z-index: 4;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    pointer-events: none;
    transition: transform 420ms cubic-bezier(0.22, 0.85, 0.28, 1);
  }
  .pointer-dot {
    position: absolute;
    left: -7px;
    top: -7px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #ffffff;
    border: 2.5px solid var(--tour-accent, #17457a);
    box-shadow: 0 4px 12px rgba(9, 24, 46, 0.34);
  }
  .pointer-ripple {
    position: absolute;
    left: -14px;
    top: -14px;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 1.5px solid rgba(255, 255, 255, 0.72);
    opacity: 0.55;
  }

  .tour-card {
    position: fixed;
    z-index: 5;
    width: min(404px, calc(100vw - 28px));
    pointer-events: auto;
    padding: 20px 22px 14px;
    border-radius: 22px;
    border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
    background: color-mix(in srgb, var(--paper-2, #ffffff) 96%, transparent);
    backdrop-filter: blur(16px) saturate(1.25);
    -webkit-backdrop-filter: blur(16px) saturate(1.25);
    box-shadow:
      0 24px 64px -18px rgba(8, 22, 44, 0.36),
      0 2px 8px rgba(8, 22, 44, 0.08),
      0 1px 0 rgba(255, 255, 255, 0.72) inset;
    display: flex;
    flex-direction: column;
    gap: 12px;
    outline: none;
    animation: card-in 220ms cubic-bezier(0.2, 0.8, 0.25, 1);
  }
  :global([data-theme='dark']) .tour-card {
    background: rgba(21, 29, 40, 0.96);
    border-color: rgba(255, 255, 255, 0.14);
    box-shadow:
      0 28px 72px -18px rgba(0, 0, 0, 0.72),
      0 1px 0 rgba(255, 255, 255, 0.08) inset;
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
    padding: 16px 18px 12px;
  }
  @keyframes card-in {
    from { opacity: 0; transform: translateY(6px) scale(0.99); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .tour-progress-track {
    position: absolute;
    left: 22px;
    right: 22px;
    top: 0;
    height: 2.5px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--rule, #d5e0ec) 72%, transparent);
    overflow: hidden;
  }
  .tour-progress-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--tour-accent, #17457a), var(--tour-accent-mid, #2b7fff));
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
    gap: 10px;
    min-width: 0;
  }
  .tour-beacon {
    position: relative;
    width: 28px;
    height: 28px;
    flex: none;
    border-radius: 10px;
    background: var(--tour-wash, #e6f0fe);
    display: grid;
    place-items: center;
  }
  .tour-beacon i:first-child {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--tour-accent, #2b7fff);
  }
  .tour-beacon i:last-child {
    position: absolute;
    inset: 5px;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--tour-accent, #2b7fff) 36%, transparent);
  }
  .tour-kicker {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.015em;
    color: var(--tour-accent, #1e57a8);
    line-height: 1.35;
  }
  .tour-step-count {
    font-size: 11.5px;
    color: var(--ink-3, #6a7a90);
    font-variant-numeric: tabular-nums;
  }
  .tour-close {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex: none;
    border-radius: 50%;
    color: var(--ink-3, #6a7a90);
    background: transparent;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .tour-close:hover {
    background: var(--surface-hover, #e3ecf5);
    color: var(--ink);
  }
  .tour-copy {
    display: flex;
    flex-direction: column;
    gap: 8px;
    animation: copy-in 200ms ease both;
  }
  @keyframes copy-in {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .tour-copy h2 {
    margin: 0;
    font-size: 19px;
    font-weight: 700;
    line-height: 1.35;
    letter-spacing: -0.02em;
    color: var(--ink);
  }
  .tour-body {
    margin: 0;
    font-size: 14px;
    line-height: 1.72;
    color: var(--ink-2);
  }
  .tour-tip {
    margin: 2px 0 0;
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 9px 12px;
    border-radius: 12px;
    background: var(--tour-wash, #e6f0fe);
    color: var(--tour-accent, #13396a);
    font-size: 12.5px;
    line-height: 1.55;
  }
  .tour-tip :global(svg) {
    flex: none;
    margin-top: 2px;
  }
  .tour-illustration {
    position: relative;
    height: 98px;
    border-radius: 15px;
    background:
      linear-gradient(115deg, rgba(16, 44, 84, 0.56), rgba(20, 52, 92, 0.22) 55%, rgba(255, 255, 255, 0.08)),
      url('/images/atlas-today.webp') center 28% / cover no-repeat;
    display: grid;
    place-items: center;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
  }
  .tour-dialog:not(.is-classic)[data-tour-space='spaces'] .tour-illustration {
    background:
      linear-gradient(115deg, rgba(44, 24, 10, 0.54), rgba(56, 34, 16, 0.22) 55%, rgba(255, 255, 255, 0.08)),
      url('../assets/scenes/courses.webp') center 34% / cover no-repeat;
  }
  .tour-dialog:not(.is-classic)[data-tour-space='reading'] .tour-illustration {
    background:
      linear-gradient(115deg, rgba(8, 42, 40, 0.58), rgba(16, 62, 56, 0.24) 55%, rgba(255, 255, 255, 0.08)),
      url('../assets/scenes/reading.webp') center 28% / cover no-repeat;
  }
  .tour-dialog:not(.is-classic)[data-tour-space='english'] .tour-illustration {
    background:
      linear-gradient(115deg, rgba(12, 38, 76, 0.56), rgba(18, 56, 102, 0.24) 55%, rgba(255, 255, 255, 0.08)),
      url('../assets/scenes/english.webp') center 32% / cover no-repeat;
  }
  .tour-dialog:not(.is-classic)[data-tour-space='exam'] .tour-illustration {
    background:
      linear-gradient(115deg, rgba(9, 24, 53, 0.6), rgba(18, 44, 88, 0.26) 55%, rgba(255, 255, 255, 0.08)),
      url('../assets/scenes/exams.webp') center 18% / cover no-repeat;
  }
  .tour-dialog:not(.is-classic)[data-tour-space='footprints'] .tour-illustration {
    background:
      linear-gradient(115deg, rgba(20, 20, 56, 0.6), rgba(44, 38, 92, 0.28) 55%, rgba(255, 255, 255, 0.08)),
      url('../assets/scenes/footprints.webp') center 38% / cover no-repeat;
  }
  .tour-dialog:not(.is-classic)[data-tour-space='ice'] .tour-illustration {
    background:
      radial-gradient(circle at 22% 24%, rgba(140, 216, 255, 0.48), transparent 58%),
      radial-gradient(circle at 82% 76%, rgba(186, 230, 253, 0.42), transparent 54%),
      linear-gradient(125deg, #1b5086, #499ae0 55%, #b9e4ff);
  }
  .illus-window {
    position: relative;
    width: 72%;
    padding: 11px 14px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.9);
    backdrop-filter: blur(8px);
    box-shadow: 0 10px 24px rgba(10, 26, 48, 0.22);
    display: grid;
    gap: 6px;
  }
  :global([data-theme='dark']) .illus-window {
    background: rgba(20, 28, 40, 0.86);
    border: 1px solid rgba(255, 255, 255, 0.14);
  }
  .illus-bar {
    display: block;
    height: 5px;
    width: 34%;
    border-radius: 99px;
    background: var(--primary-mid, #2b7fff);
    opacity: 0.72;
    margin-bottom: 1px;
  }
  .illus-line {
    display: block;
    height: 4.5px;
    width: 88%;
    border-radius: 99px;
    background: color-mix(in srgb, var(--ink-3) 26%, transparent);
  }
  .illus-line.is-strong { width: 64%; background: color-mix(in srgb, var(--ink-2) 40%, transparent); }
  .illus-line.is-short { width: 46%; }
  .illus-cursor {
    position: absolute;
    right: 14%;
    bottom: 12px;
    width: 14px;
    height: 14px;
  }
  .illus-cursor::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: #fff;
    border: 2px solid var(--primary, #17457a);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
  }
  .illus-cursor i {
    position: absolute;
    inset: -5px;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--primary-mid, #2b7fff) 55%, transparent);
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
    background: var(--rule-strong, #b4c6dc);
    transition: width 180ms ease, background-color 180ms ease;
  }
  .tour-dot.is-done {
    background: color-mix(in srgb, var(--tour-accent, #2b7fff) 45%, transparent);
  }
  .tour-dot.is-current {
    width: 22px;
    background: var(--tour-accent, #13396a);
  }
  .tour-dialog:not(.is-classic) .tour-next {
    background: var(--tour-accent, #184578);
    color: #ffffff;
  }
  :global([data-theme='dark']) .tour-dialog:not(.is-classic) .tour-next {
    color: #0d141d;
  }
  .tour-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 4px;
    border-top: 1px solid color-mix(in srgb, var(--rule) 65%, transparent);
  }
  .tour-foot-left,
  .tour-foot-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tour-skip {
    font-size: 12.5px;
    color: var(--ink-3);
    padding: 5px 8px;
    border-radius: 8px;
  }
  .tour-skip:hover {
    color: var(--ink);
    background: var(--surface-hover);
  }
  .tour-auto {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--ink-3);
    padding: 4px 9px;
    border-radius: 99px;
    border: 1px solid transparent;
  }
  .tour-auto.is-on {
    color: var(--green-800);
    background: var(--primary-wash);
    border-color: color-mix(in srgb, var(--primary-mid) 25%, transparent);
  }
  .auto-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.65;
  }
  .tour-auto.is-on .auto-dot { opacity: 1; }
  .tour-keys {
    margin: 0;
    text-align: center;
    font-size: 11px;
    color: var(--ink-3);
    letter-spacing: 0.01em;
  }
  button:focus-visible {
    outline: 2px solid var(--color-cyan, #2b7fff);
    outline-offset: 2px;
  }

  /* Classic ("晴空极简") tour skin: preserves original mint-teal pulse spotlight & card styling */
  .tour-dialog.is-classic .tour-layer {
    font-family: var(--font-body, system-ui, sans-serif);
  }
  .tour-dialog.is-classic .tour-dim {
    background: rgba(8, 20, 38, 0.58);
    backdrop-filter: blur(2px);
    -webkit-backdrop-filter: blur(2px);
  }
  .tour-dialog.is-classic .tour-spot {
    border: 2px solid #ffffff;
    box-shadow:
      0 0 0 9999px rgba(8, 20, 38, 0.58),
      0 0 0 5px color-mix(in srgb, var(--green-500, #2f9e8f) 55%, transparent),
      0 12px 34px rgba(0, 0, 0, 0.28);
    transition:
      left 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      top 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      width 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      height 420ms cubic-bezier(0.22, 0.8, 0.28, 1),
      border-radius 240ms ease;
    animation: classic-spot-pulse 2.4s ease-in-out infinite;
  }
  @keyframes classic-spot-pulse {
    0%, 100% { border-color: #ffffff; }
    50% { border-color: color-mix(in srgb, #bfece5 80%, white); }
  }
  .tour-dialog.is-classic .tour-pointer {
    transition: transform 620ms cubic-bezier(0.22, 0.9, 0.25, 1);
  }
  .tour-dialog.is-classic .pointer-dot {
    left: -9px;
    top: -9px;
    width: 18px;
    height: 18px;
    border: 3px solid var(--green-700, #0f766e);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
    animation: classic-pointer-press 2.2s ease-in-out infinite;
  }
  .tour-dialog.is-classic .pointer-ripple {
    left: -18px;
    top: -18px;
    width: 36px;
    height: 36px;
    border: 2px solid rgba(255, 255, 255, 0.85);
    opacity: 1;
    animation: classic-pointer-ripple 2.2s ease-out infinite;
  }
  @keyframes classic-pointer-press {
    0%, 38%, 100% { transform: scale(1); }
    46% { transform: scale(0.72); }
    56% { transform: scale(1.06); }
  }
  @keyframes classic-pointer-ripple {
    0%, 38% { transform: scale(0.5); opacity: 0; }
    46% { transform: scale(0.75); opacity: 0.95; }
    100% { transform: scale(1.65); opacity: 0; }
  }
  .tour-dialog.is-classic .tour-card {
    width: min(392px, calc(100vw - 28px));
    padding: 16px 18px 12px;
    border-radius: 20px;
    border: 1px solid color-mix(in srgb, var(--rule, #d8e1e0) 80%, white);
    background: linear-gradient(155deg, color-mix(in srgb, var(--card, #fff) 96%, white), var(--card, #fff));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow:
      0 24px 70px rgba(5, 18, 34, 0.32),
      0 2px 0 rgba(255, 255, 255, 0.65) inset;
    gap: 10px;
  }
  :global([data-theme='dark']) .tour-dialog.is-classic .tour-card {
    background: var(--card, #18202c);
    border-color: var(--rule, rgba(255, 255, 255, 0.14));
  }
  .tour-dialog.is-classic .tour-progress-fill {
    background: linear-gradient(90deg, var(--green-700, #0f766e), var(--green-500, #2f9e8f));
  }
  .tour-dialog.is-classic .tour-beacon {
    background: var(--green-wash, #e8f5f2);
  }
  .tour-dialog.is-classic .tour-beacon i:first-child {
    background: var(--green-700, #0f766e);
  }
  .tour-dialog.is-classic .tour-beacon i:last-child {
    border-color: color-mix(in srgb, var(--green-700, #0f766e) 35%, transparent);
    animation: classic-beacon-breathe 2.2s ease-out infinite;
  }
  @keyframes classic-beacon-breathe {
    0% { transform: scale(0.75); opacity: 0.9; }
    100% { transform: scale(1.45); opacity: 0; }
  }
  .tour-dialog.is-classic .tour-kicker {
    color: var(--green-700, #0f766e);
  }
  .tour-dialog.is-classic .tour-tip {
    background: var(--green-wash, #e8f5f2);
    color: var(--green-800, #145a54);
  }
  .tour-dialog.is-classic .tour-illustration {
    height: 88px;
    border-radius: 14px;
    border: 0;
    background:
      radial-gradient(circle at 20% 20%, color-mix(in srgb, var(--green-500, #2f9e8f) 16%, transparent), transparent 60%),
      linear-gradient(135deg, var(--paper-2, #eef4f3), var(--paper, #f7fafa));
  }
  :global([data-theme='dark']) .tour-dialog.is-classic .tour-illustration {
    background:
      radial-gradient(circle at 20% 20%, color-mix(in srgb, var(--green-500, #2f9e8f) 22%, transparent), transparent 60%),
      linear-gradient(135deg, #1b2633, #141c26);
  }
  .tour-dialog.is-classic .illus-window {
    background: var(--card, #ffffff);
    backdrop-filter: none;
    box-shadow: 0 8px 24px rgba(10, 26, 40, 0.08);
  }
  .tour-dialog.is-classic .illus-bar {
    background: color-mix(in srgb, var(--green-700, #0f766e) 65%, white);
    opacity: 1;
    margin-bottom: 2px;
  }
  .tour-dialog.is-classic .illus-line {
    height: 5px;
    background: var(--rule, #dbe4e3);
  }
  .tour-dialog.is-classic .illus-line.is-strong {
    width: 66%;
    background: color-mix(in srgb, var(--ink-2, #4a5b5b) 35%, white);
  }
  .tour-dialog.is-classic .illus-line.is-short { width: 48%; }
  .tour-dialog.is-classic .illus-cursor {
    right: 16%;
    bottom: 14px;
    width: 18px;
    height: 18px;
    animation: classic-illus-cursor 3.2s cubic-bezier(0.3, 0.1, 0.3, 1) infinite;
  }
  .tour-dialog.is-classic .illus-cursor::before {
    border: 2.5px solid var(--green-700, #0f766e);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.22);
  }
  .tour-dialog.is-classic .illus-cursor i {
    inset: -7px;
    border: 1.5px solid color-mix(in srgb, var(--green-700, #0f766e) 60%, white);
    animation: classic-pointer-ripple 2s ease-out infinite;
  }
  @keyframes classic-illus-cursor {
    0%, 12%, 100% { transform: translate(12px, 8px) scale(1); }
    42%, 54% { transform: translate(-28px, -2px) scale(0.82); }
    62% { transform: translate(-28px, -2px) scale(1.06); }
  }
  .tour-dialog.is-classic .tour-dot.is-done {
    background: color-mix(in srgb, var(--green-700, #0f766e) 45%, white);
  }
  .tour-dialog.is-classic .tour-dot.is-current {
    width: 20px;
    background: var(--green-700, #0f766e);
  }
  .tour-dialog.is-classic .tour-foot {
    padding-top: 0;
    border-top: 0;
  }
  .tour-dialog.is-classic .tour-auto.is-on {
    color: var(--green-800, #145a54);
    background: var(--green-wash, #e8f5f2);
    border-color: color-mix(in srgb, var(--green-700, #0f766e) 22%, transparent);
  }
  .tour-dialog.is-classic .tour-auto.is-on .auto-dot {
    animation: classic-beacon-breathe 1.4s ease-in-out infinite;
  }
  .tour-dialog.is-classic button:focus-visible {
    outline-color: var(--green-700, #0f766e);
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
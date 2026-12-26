<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../../Icon.svelte';
  import { lazyLiquidAction } from './liquidAction';
  import type { IceOrbVisualProps } from './types';
  import {
    clampIceOrbTop,
    ICE_ORB_SIZE,
    type IceOrbPosition,
    type IceOrbSide
  } from '../../companionPref';

  interface Props {
    open: boolean;
    phase: 'idle' | 'running' | 'done' | 'error';
    stepLabel: string;
    stepIndex: number;
    stepCount: number;
    side: IceOrbSide;
    top: number;
    onToggle: () => void;
    onPositionCommit: (position: IceOrbPosition) => void;
    onOpenDetails: () => void;
    /** Hide the floating orb when a right-side Ice/reader chat panel is already open. */
    suppressed?: boolean;
    /** Optional full visual override for the floating Ice orb; the button shell keeps drag/ARIA. */
    visual?: Snippet<[IceOrbVisualProps]>;
  }

  let {
    open,
    phase,
    stepLabel,
    stepIndex,
    stepCount,
    side,
    top,
    onToggle,
    onPositionCommit,
    onOpenDetails,
    suppressed = false,
    visual
  }: Props = $props();

  let isSuppressed = $derived(suppressed && !open && phase === 'idle');

  const ORB_GLASS = { radius: 28, bezel: 16, refraction: 24, dispersion: 0.08, blur: 1.5, elastic: true };
  const EDGE_GAP = 18;
  const DRAG_THRESHOLD = 5;

  let dragging = $state(false);
  let dragDx = $state(0);
  let dragDy = $state(0);
  let activePointer: number | null = null;
  let startX = 0;
  let startY = 0;
  let startTop = 0;
  let moved = false;
  let ignoreClick = false;

  let ariaLabel = $derived.by(() => {
    if (phase === 'running') return `Ice 正在执行第 ${stepIndex} 步：${stepLabel || '处理中'}`;
    if (phase === 'error') return `Ice 步骤未完成：${stepLabel || '步骤失败'}，按回车打开面板`;
    if (phase === 'done' && stepCount > 0 && !open) return `Ice 已完成 ${stepCount} 步，打开面板`;
    return open ? '收起 Ice 对话面板' : '打开 Ice 对话助手';
  });

  let pillText = $derived.by(() => {
    if (phase === 'running') return `${stepIndex > 0 ? `${stepIndex} · ` : ''}${stepLabel || '执行中'}`;
    if (phase === 'done') return stepCount > 0 ? `已完成 ${stepCount} 步` : '已完成';
    if (phase === 'error') return `未完成：${stepLabel || '步骤失败'}`;
    return '';
  });

  function orbCenterX(viewportWidth: number): number {
    const width = viewportWidth > 0 ? viewportWidth : 1024;
    return side === 'left' ? EDGE_GAP + ICE_ORB_SIZE / 2 : width - EDGE_GAP - ICE_ORB_SIZE / 2;
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    activePointer = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    startTop = top;
    moved = false;
    dragging = true;
    const target = event.currentTarget as HTMLElement | null;
    try {
      target?.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    moved = true;
    dragDx = dx;
    dragDy = dy;
    event.preventDefault();
  }

  function finishPointer(event: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    const wasMoved = moved;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    dragDx = 0;
    dragDy = 0;
    const target = event.currentTarget as HTMLElement | null;
    if (activePointer !== null) {
      try {
        target?.releasePointerCapture?.(activePointer);
      } catch {
        // Ignore pointer-capture failures.
      }
    }
    activePointer = null;
    if (!wasMoved) return;
    ignoreClick = true;
    const win = typeof window !== 'undefined' ? window : undefined;
    win?.setTimeout(() => {
      ignoreClick = false;
    }, 0);
    const vw = win?.innerWidth ?? 1024;
    const vh = win?.innerHeight ?? 720;
    const nextSide: IceOrbSide = orbCenterX(vw) + dx < vw / 2 ? 'left' : 'right';
    const nextTop = clampIceOrbTop(startTop + dy, vh, ICE_ORB_SIZE);
    onPositionCommit({ side: nextSide, top: nextTop });
  }

  function onClick() {
    if (ignoreClick) {
      ignoreClick = false;
      return;
    }
    if (moved) {
      moved = false;
      return;
    }
    onToggle();
  }
</script>

{#if phase !== 'idle' && !open && !isSuppressed}
  <button
    type="button"
    class="ice-step-pill"
    class:is-left={side === 'left'}
    class:is-right={side === 'right'}
    class:is-error={phase === 'error'}
    class:is-done={phase === 'done'}
    style="top: {Math.max(12, top + 14)}px;"
    data-ice-step
    data-step-phase={phase}
    aria-live="polite"
    onclick={onOpenDetails}
  >
    {#if phase === 'running'}
      <span class="step-spinner" aria-hidden="true"></span>
    {:else if phase === 'done'}
      <Icon name="check" size={13} />
    {:else}
      <Icon name="close" size={12} />
    {/if}
    <span class="step-text">{pillText}</span>
  </button>
{/if}

<button
  type="button"
  class="ice-orb lg"
  class:is-left={side === 'left'}
  class:is-right={side === 'right'}
  class:is-open={open}
  class:is-suppressed={isSuppressed}
  class:is-dragging={dragging}
  class:is-navigating={phase === 'running'}
  class:is-done={phase === 'done'}
  class:is-error={phase === 'error'}
  style="{open ? '' : `top: ${top}px; `}--ice-drag-x: {dragDx}px; --ice-drag-y: {dragDy}px;"
  use:lazyLiquidAction={ORB_GLASS}
  aria-label={ariaLabel}
  aria-expanded={open}
  aria-controls="ice-host-panel"
  aria-hidden={isSuppressed ? 'true' : undefined}
  tabindex={isSuppressed ? -1 : undefined}
  hidden={isSuppressed}
  title={ariaLabel}
  data-ice-orb
  data-step-phase={phase}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={finishPointer}
  onpointercancel={finishPointer}
  onclick={onClick}
>
  {#if visual}
    <span class="ice-orb-visual" aria-hidden="true">
      {@render visual({ phase, open, dragging, side, stepLabel, stepIndex, stepCount })}
    </span>
  {:else}
    <svg class="ice-orb-ring" viewBox="0 0 64 64" aria-hidden="true">
      <circle class="ice-ring-track" cx="32" cy="32" r="29" />
      {#if phase === 'running'}
        <circle class="ice-ring-spin" cx="32" cy="32" r="29" />
      {:else if phase === 'done'}
        <circle class="ice-ring-done" cx="32" cy="32" r="29" />
      {:else if phase === 'error'}
        <circle class="ice-ring-error" cx="32" cy="32" r="29" />
      {/if}
    </svg>
    <span class="ice-orb-icon" aria-hidden="true">
      <Icon name="sparkles" size={22} />
    </span>
    {#if stepCount > 0 && phase !== 'idle'}
      <span class="ice-orb-badge" aria-hidden="true">{stepCount}</span>
    {/if}
  {/if}
</button>

<style>
  .ice-orb {
    position: fixed;
    z-index: 72;
    width: 56px;
    height: 56px;
    border-radius: 50%;
    border: 1px solid var(--glass-edge, var(--rule, rgba(0, 0, 0, 0.12)));
    padding: 0;
    display: grid;
    place-items: center;
    color: var(--ink, #1c2430);
    background: color-mix(in srgb, var(--card, #fff) 62%, transparent);
    box-shadow: 0 12px 30px -14px rgba(16, 32, 54, 0.42), 0 2px 6px rgba(16, 32, 54, 0.12);
    backdrop-filter: blur(14px) saturate(1.35);
    -webkit-backdrop-filter: blur(14px) saturate(1.35);
    cursor: grab;
    touch-action: none;
    user-select: none;
    pointer-events: auto;
    --lg-tint: color-mix(in srgb, var(--glass-fill, var(--paper-2, #fff)) 58%, transparent);
    transition: top 220ms cubic-bezier(0.22, 0.61, 0.36, 1),
      background-color 180ms ease, box-shadow 180ms ease, color 180ms ease;
  }
  .ice-orb.is-left {
    left: 18px;
    right: auto;
  }
  .ice-orb.is-right {
    right: 18px;
    left: auto;
  }
  .ice-orb:hover {
    --lg-tint: color-mix(in srgb, var(--glass-fill, var(--paper-2, #fff)) 78%, transparent);
    box-shadow: 0 16px 36px -14px rgba(16, 32, 54, 0.5), 0 2px 8px rgba(16, 32, 54, 0.16);
  }
  .ice-orb:focus-visible {
    outline: 2px solid var(--accent, #2f6fed);
    outline-offset: 3px;
  }
  .ice-orb.is-dragging {
    cursor: grabbing;
    transition: none;
    transform: translate(var(--ice-drag-x), var(--ice-drag-y));
    box-shadow: 0 22px 44px -16px rgba(16, 32, 54, 0.55);
  }
  .ice-orb.is-open {
    top: auto;
    bottom: 16px;
    color: var(--green-700, var(--accent, #1d6b4f));
  }
  .ice-orb.is-suppressed {
    display: none;
    pointer-events: none;
  }
  .ice-orb.is-error {
    border-color: color-mix(in srgb, var(--danger, #c0392b) 60%, transparent);
    color: var(--danger, #c0392b);
  }
  .ice-orb-icon {
    display: grid;
    place-items: center;
    line-height: 0;
  }
  .ice-orb-visual {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    overflow: visible;
    pointer-events: none;
  }
  .ice-orb-badge {
    position: absolute;
    top: -4px;
    right: -4px;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 99px;
    background: var(--btn-bg, var(--green-700, #1d6b4f));
    color: var(--btn-fg, #fff);
    font-size: 10px;
    font-weight: 700;
    line-height: 18px;
    text-align: center;
    font-variant-numeric: tabular-nums;
    box-shadow: 0 0 0 2px var(--paper-2, #fff);
  }
  .ice-orb-ring {
    position: absolute;
    inset: -5px;
    width: calc(100% + 10px);
    height: calc(100% + 10px);
    pointer-events: none;
    transform: rotate(-90deg);
    overflow: visible;
  }
  .ice-orb-ring circle {
    fill: none;
    stroke-width: 2.5;
    stroke-linecap: round;
  }
  .ice-ring-track {
    stroke: color-mix(in srgb, var(--ink, #1c2430) 8%, transparent);
    opacity: 0;
  }
  .ice-orb.is-navigating .ice-ring-track,
  .ice-orb.is-done .ice-ring-track,
  .ice-orb.is-error .ice-ring-track {
    opacity: 1;
  }
  .ice-ring-spin {
    stroke: var(--accent, #2f6fed);
    stroke-dasharray: 34 148;
    transform-origin: 32px 32px;
    animation: ice-ring-rotate 1.1s linear infinite;
  }
  .ice-ring-done {
    stroke: var(--green-700, #1d6b4f);
    stroke-dasharray: 182.22;
    stroke-dashoffset: 0;
  }
  .ice-ring-error {
    stroke: var(--danger, #c0392b);
    stroke-dasharray: 182.22;
    stroke-dashoffset: 118;
  }
  @keyframes ice-ring-rotate {
    to {
      transform: rotate(360deg);
    }
  }

  .ice-step-pill {
    position: fixed;
    z-index: 71;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    max-width: min(280px, calc(100vw - 110px));
    padding: 7px 12px;
    border-radius: 999px;
    border: 1px solid var(--glass-edge, var(--rule, rgba(0, 0, 0, 0.12)));
    background: color-mix(in srgb, var(--card, #fff) 88%, transparent);
    color: var(--ink, #1c2430);
    box-shadow: 0 12px 28px -16px rgba(16, 32, 54, 0.45);
    backdrop-filter: blur(14px) saturate(1.25);
    -webkit-backdrop-filter: blur(14px) saturate(1.25);
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.35;
    cursor: pointer;
    pointer-events: auto;
    transition: opacity 180ms ease, transform 180ms ease;
  }
  .ice-step-pill.is-left {
    left: calc(18px + 56px + 10px);
  }
  .ice-step-pill.is-right {
    right: calc(18px + 56px + 10px);
  }
  .ice-step-pill:hover {
    background: var(--card, #fff);
  }
  .ice-step-pill:focus-visible {
    outline: 2px solid var(--accent, #2f6fed);
    outline-offset: 2px;
  }
  .ice-step-pill.is-error {
    border-color: color-mix(in srgb, var(--danger, #c0392b) 55%, transparent);
    color: var(--danger, #c0392b);
  }
  .step-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .step-spinner {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--accent, #2f6fed) 28%, transparent);
    border-top-color: var(--accent, #2f6fed);
    animation: ice-step-spin 0.8s linear infinite;
    flex: none;
  }
  @keyframes ice-step-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ice-orb,
    .ice-step-pill {
      transition: none;
    }
    .ice-ring-spin,
    .step-spinner {
      animation: none;
    }
  }
</style>

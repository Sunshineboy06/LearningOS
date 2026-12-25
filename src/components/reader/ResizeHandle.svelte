<script lang="ts">
  interface Props {
    orientation?: 'vertical' | 'horizontal';
    label?: string;
    onDelta: (delta: number) => void;
    onReset?: () => void;
    onDragStart?: () => void;
    onDragEnd?: () => void;
    onDragCancel?: () => void;
  }

  let {
    orientation = 'vertical',
    label = '拖拽调整栏宽',
    onDelta,
    onReset,
    onDragStart,
    onDragEnd,
    onDragCancel
  }: Props = $props();

  let dragging = $state(false);
  let lastPos = 0;
  let capturedPointerId: number | null = null;
  let captureEl: HTMLElement | null = null;

  function releaseCapture(el: HTMLElement | null, pointerId: number | null) {
    if (pointerId === null || !el) return;
    try {
      el.releasePointerCapture(pointerId);
    } catch {
      // Ignore if pointer already released
    }
  }

  function handlePointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    lastPos = orientation === 'vertical' ? e.clientX : e.clientY;
    capturedPointerId = e.pointerId;
    captureEl = e.currentTarget as HTMLElement;
    try {
      captureEl.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events or older engines may not support capture; the drag still tracks moves.
    }
    onDragStart?.();
  }

  function handlePointerMove(e: PointerEvent) {
    if (!dragging) return;
    const pos = orientation === 'vertical' ? e.clientX : e.clientY;
    const delta = pos - lastPos;
    if (delta !== 0) {
      lastPos = pos;
      onDelta(delta);
    }
  }

  function finishDrag(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    releaseCapture(e.currentTarget as HTMLElement | null, capturedPointerId);
    capturedPointerId = null;
    captureEl = null;
    onDragEnd?.();
  }

  function cancelDrag() {
    if (!dragging) return;
    dragging = false;
    releaseCapture(captureEl, capturedPointerId);
    capturedPointerId = null;
    captureEl = null;
    onDragCancel?.();
    onDragEnd?.();
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (dragging && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelDrag();
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    const step = e.shiftKey ? 48 : 16;
    if (orientation === 'vertical') {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onDelta(-step);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onDelta(step);
        return;
      }
    } else {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        onDelta(-step);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        onDelta(step);
        return;
      }
    }

    if (e.key === 'Home' && onReset) {
      e.preventDefault();
      onReset();
    }
  }

  function handleDblClick() {
    onReset?.();
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="resize-handle"
  class:is-vertical={orientation === 'vertical'}
  class:is-horizontal={orientation === 'horizontal'}
  class:is-dragging={dragging}
  role="separator"
  aria-orientation={orientation}
  aria-label={`${label}（方向键微调，双击或 Home 复位，拖动中按 Esc 取消）`}
  title={`${label}（双击复位）`}
  tabindex="0"
  onpointerdown={handlePointerDown}
  onpointermove={handlePointerMove}
  onpointerup={finishDrag}
  onpointercancel={finishDrag}
  onkeydown={handleKeyDown}
  ondblclick={handleDblClick}
>
  <span class="handle-bar" aria-hidden="true"></span>
</div>

{#if dragging}
  <!-- Transparent shield: keeps pointer interaction and cursor over panes/preview content while dragging. -->
  <div
    class="resize-shield"
    class:is-vertical={orientation === 'vertical'}
    class:is-horizontal={orientation === 'horizontal'}
    aria-hidden="true"
  ></div>
{/if}

<style>
  .resize-handle {
    position: relative;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    touch-action: none;
    user-select: none;
    z-index: 6;
    transition: background-color var(--duration-fast) ease;
  }

  .resize-handle.is-vertical {
    width: 5px;
    cursor: col-resize;
  }

  .resize-handle.is-horizontal {
    height: 5px;
    cursor: row-resize;
  }

  .handle-bar {
    border-radius: 99px;
    background: var(--rule);
    transition:
      background-color var(--duration-fast) ease,
      transform var(--duration-fast) ease,
      opacity var(--duration-fast) ease;
    opacity: 0.7;
  }

  .is-vertical .handle-bar {
    width: 2px;
    height: 44px;
  }

  .is-horizontal .handle-bar {
    height: 2px;
    width: 44px;
  }

  .resize-handle:hover .handle-bar,
  .resize-handle:focus-visible .handle-bar,
  .resize-handle.is-dragging .handle-bar {
    background: var(--green-700);
    opacity: 1;
  }

  .is-vertical:hover .handle-bar,
  .is-vertical.is-dragging .handle-bar {
    width: 3px;
    height: 68px;
  }

  .is-horizontal:hover .handle-bar,
  .is-horizontal.is-dragging .handle-bar {
    height: 3px;
    width: 68px;
  }

  .resize-handle:focus-visible {
    outline: none;
    background: color-mix(in srgb, var(--green-wash) 70%, transparent);
  }

  .resize-shield {
    position: fixed;
    inset: 0;
    z-index: 80;
    background: transparent;
    touch-action: none;
    user-select: none;
  }

  .resize-shield.is-vertical {
    cursor: col-resize;
  }

  .resize-shield.is-horizontal {
    cursor: row-resize;
  }
</style>

<script lang="ts">
  // Sonner-inspired stacked mobile toast with swipe-to-dismiss & subtle haptic confirmation.
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { androidBridge } from '../bridge';
  import { mobileToast, type MobileToastItem } from '../theme/toast.svelte';

  let dragId = $state<number | null>(null);
  let dragY = $state(0);
  let startY = 0;
  let moved = false;

  function onPointerDown(item: MobileToastItem, e: PointerEvent) {
    dragId = item.id;
    startY = e.clientY;
    dragY = 0;
    moved = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(item: MobileToastItem, e: PointerEvent) {
    if (dragId !== item.id) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 6) moved = true;
    // Allow easy upward flick to dismiss; gentle resistance downward
    dragY = dy < 0 ? dy : dy * 0.28;
  }

  function onPointerUp(item: MobileToastItem) {
    if (dragId !== item.id) return;
    if (dragY < -32) {
      androidBridge.haptic('snap');
      mobileToast.dismiss(item.id);
    } else if (!moved) {
      // 轻点吐司即可立即收起，不必等自动消失。
      mobileToast.dismiss(item.id);
    }
    dragId = null;
    dragY = 0;
    moved = false;
  }
</script>

{#if mobileToast.items.length > 0}
  <div class="m-toast-stack" role="status" aria-live="polite">
    {#each mobileToast.items as item, idx (item.id)}
      {@const depth = mobileToast.items.length - 1 - idx}
      {@const isDragging = dragId === item.id}
      <div
        class="m-toast m-glass-pill"
        role="alert"
        data-kind={item.kind}
        style:transform={`translateY(${isDragging ? dragY : depth * -6}px) scale(${1 - depth * 0.04})`}
        style:opacity={isDragging ? Math.max(0.35, 1 + dragY / 110) : 1 - depth * 0.14}
        in:fly={{ y: -26, duration: 320, easing: cubicOut }}
        out:fly={{ y: -20, duration: 240, easing: cubicOut }}
        onpointerdown={(e) => onPointerDown(item, e)}
        onpointermove={(e) => onPointerMove(item, e)}
        onpointerup={() => onPointerUp(item)}
        onpointercancel={() => onPointerUp(item)}
      >
        <span class="m-toast-dot" aria-hidden="true"></span>
        <div class="m-toast-body">
          <div class="m-toast-msg">{item.message}</div>
          {#if item.detail}
            <div class="m-toast-detail">{item.detail}</div>
          {/if}
        </div>
      </div>
    {/each}
  </div>
{/if}

<style>
  .m-toast-stack {
    position: fixed;
    top: calc(var(--m-safe-top) + var(--m-topbar-h) + 8px);
    left: 50%;
    transform: translateX(-50%);
    z-index: 220;
    width: min(calc(100% - 32px), 390px);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    pointer-events: none;
  }

  .m-toast {
    pointer-events: auto;
    touch-action: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px;
    border-radius: var(--m-radius-md);
    transition:
      transform var(--m-dur-smooth) var(--m-ease-smooth),
      opacity var(--m-dur-smooth) var(--m-ease-smooth);
  }

  .m-toast-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--m-accent);
  }

  .m-toast[data-kind='success'] .m-toast-dot {
    background: var(--m-success);
  }

  .m-toast[data-kind='warning'] .m-toast-dot {
    background: var(--m-warning);
  }

  .m-toast[data-kind='error'] .m-toast-dot {
    background: var(--m-danger);
  }

  .m-toast-body {
    min-width: 0;
    flex: 1;
  }

  .m-toast-msg {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    line-height: 1.3;
  }

  .m-toast-detail {
    margin-top: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.35;
  }
</style>

<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '../../Icon.svelte';
  import type { IceDeskMotion, IceDeskPatch, IceDeskSnapshot } from '../../../lib';
  import IceSprite from './IceSprite.svelte';
  import { applyIceDeskPatch } from './iceDeskState';
  import {
    fetchDeskSnapshot,
    isDeskTauriWindow,
    listenDeskPatch,
    sendDeskIntent,
    setIceDeskHidden,
    startDeskWindowDrag
  } from './deskTauri';

  let snapshot = $state<IceDeskSnapshot | null>(null);
  let dragPointer: number | null = null;
  let startX = 0;
  let startY = 0;
  let ignoreClick = false;
  let moving = false;

  let motion = $derived<IceDeskMotion>(snapshot?.motion ?? 'idle');
  let busy = $derived(
    motion === 'think' ||
      motion === 'tool' ||
      motion === 'talk' ||
      motion === 'navigate' ||
      motion === 'listen' ||
      snapshot?.activeTurn?.phase === 'waiting' ||
      snapshot?.activeTurn?.phase === 'streaming'
  );
  let bubble = $derived.by(() => {
    const snap = snapshot;
    if (!snap) return '';
    if (snap.notice === 'approval' || motion === 'question') return '等你确认';
    if (snap.notice === 'done') return '回复好了';
    if (snap.notice === 'error') return '出了点问题';
    if (motion === 'talk' || snap.activeTurn?.phase === 'streaming') return '正在回复…';
    if (motion === 'think' || snap.activeTurn?.phase === 'waiting') return '想一想…';
    if (motion === 'tool' || motion === 'navigate') return '处理中…';
    return '';
  });
  let bubbleTone = $derived(
    noticeTone(snapshot?.notice, snapshot?.pendingApproval !== undefined || motion === 'question')
  );
  let petLabel = $derived.by(() => {
    const parts = ['Ice 桌宠'];
    if (bubble) parts.push(bubble);
    parts.push(snapshot?.panelOpen ? '点击唤起对话窗口' : '点击打开快捷对话');
    return parts.join('，');
  });

  function noticeTone(
    notice: IceDeskSnapshot['notice'],
    waitingApproval: boolean
  ): 'info' | 'warn' | 'error' | 'done' {
    if (waitingApproval || notice === 'approval') return 'warn';
    if (notice === 'error') return 'error';
    if (notice === 'done') return 'done';
    return 'info';
  }

  function acceptSnapshot(next: IceDeskSnapshot | null) {
    if (!next) return;
    if (
      !snapshot ||
      next.epoch > snapshot.epoch ||
      (next.epoch === snapshot.epoch && next.seq >= snapshot.seq)
    ) {
      snapshot = next;
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragPointer = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    ignoreClick = false;
    moving = false;
    try {
      (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (dragPointer !== event.pointerId || moving) return;
    if (Math.hypot(event.clientX - startX, event.clientY - startY) < 6) return;
    moving = true;
    ignoreClick = true;
    void startDeskWindowDrag().catch(() => {});
  }

  function onPointerUp(event: PointerEvent) {
    if (dragPointer !== event.pointerId) return;
    dragPointer = null;
    try {
      (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  }

  async function openPanel() {
    if (ignoreClick) {
      ignoreClick = false;
      return;
    }
    try {
      await sendDeskIntent({ type: 'open_panel' });
    } catch {
      // Main runtime or IPC unavailable: keep the pet quiet.
    }
  }

  async function hidePet(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    try {
      await setIceDeskHidden(true);
    } catch {
      // Hiding is best-effort; the user can retry.
    }
  }

  onMount(() => {
    let active = true;
    const cleanups: Array<() => void> = [];
    if (isDeskTauriWindow()) {
      void (async () => {
        const off = await listenDeskPatch((patch: IceDeskPatch) => {
          if (!active) return;
          const next = applyIceDeskPatch(snapshot, patch);
          if (next) snapshot = next;
        });
        if (!active) {
          off();
          return;
        }
        cleanups.push(off);
        const current = await fetchDeskSnapshot();
        if (active) acceptSnapshot(current);
      })().catch(() => {});
    }
    return () => {
      active = false;
      for (const cleanup of cleanups) cleanup();
    };
  });
</script>

<div
  class="pet-window is-{motion}"
  class:is-busy={busy}
  class:is-open={snapshot?.panelOpen}
  data-ice-pet-window
>
  {#if bubble}
    <div class="pet-bubble is-{bubbleTone}" role="status" aria-live="polite">
      {#if bubbleTone === 'warn'}
        <span class="bubble-dot" aria-hidden="true"></span>
      {/if}
      {bubble}
    </div>
  {/if}

  <div class="pet-stage">
    <button
      type="button"
      class="pet-button"
      aria-label={petLabel}
      title={petLabel}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
      onclick={openPanel}
    >
      <span class="pet-aura" aria-hidden="true"></span>
      <IceSprite motion={motion} width={76} height={152} class="pet-sprite" />
      {#if snapshot?.notice === 'approval' || motion === 'question'}
        <span class="pet-approval-dot" aria-hidden="true">!</span>
      {:else if snapshot?.notice === 'done'}
        <span class="pet-done-dot" aria-hidden="true">✓</span>
      {:else if snapshot?.notice === 'error'}
        <span class="pet-error-dot" aria-hidden="true">!</span>
      {/if}
    </button>
    <button
      type="button"
      class="pet-hide"
      aria-label="隐藏 Ice 桌宠"
      title="隐藏 Ice 桌宠（全局快捷键或设置中可恢复）"
      onclick={hidePet}
    >
      <Icon name="close" size={11} />
    </button>
  </div>
</div>

<style>
  .pet-window {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
    padding: 6px 8px 10px;
    user-select: none;
    -webkit-user-select: none;
    font-family: var(--sans);
  }

  .pet-bubble {
    max-width: 148px;
    padding: 5px 10px;
    border-radius: 12px;
    border: 1px solid var(--glass-edge, var(--rule, rgba(0, 0, 0, 0.12)));
    background: color-mix(in srgb, var(--card, #fff) 90%, transparent);
    color: var(--ink, #1c2430);
    box-shadow: 0 10px 24px -14px rgba(16, 32, 54, 0.45), 0 2px 6px rgba(16, 32, 54, 0.08);
    backdrop-filter: blur(14px) saturate(1.25);
    -webkit-backdrop-filter: blur(14px) saturate(1.25);
    font-size: 12px;
    font-weight: 650;
    line-height: 1.35;
    text-align: center;
    white-space: nowrap;
    animation: pet-bubble-in 160ms ease-out;
  }

  .pet-bubble.is-warn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border-color: color-mix(in srgb, var(--brass, #c98a2e) 48%, transparent);
    color: var(--brass-ink, #7a4e08);
    background: color-mix(in srgb, var(--brass-wash, #fff3dc) 88%, transparent);
  }

  .pet-bubble.is-done {
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 34%, transparent);
    color: var(--green-800, #14523d);
    background: color-mix(in srgb, var(--green-wash, #e8f7ef) 88%, transparent);
  }

  .pet-bubble.is-error {
    border-color: color-mix(in srgb, var(--danger, #b42318) 36%, transparent);
    color: var(--danger, #b42318);
  }

  .bubble-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    animation: pet-dot-pulse 1.2s ease-in-out infinite;
    flex: none;
  }

  .pet-stage {
    position: relative;
    display: grid;
    place-items: end center;
    width: 112px;
    height: 160px;
  }

  .pet-button {
    position: relative;
    width: 104px;
    height: 160px;
    display: grid;
    place-items: center;
    padding: 0;
    border: none;
    border-radius: 26px;
    background: transparent;
    cursor: grab;
    touch-action: none;
    outline: none;
    transition: transform 180ms cubic-bezier(0.22, 0.61, 0.36, 1), filter 180ms ease;
  }

  .pet-button:active {
    cursor: grabbing;
    transform: scale(0.97);
  }

  .pet-button:focus-visible {
    outline: 2px solid var(--accent, #2f6fed);
    outline-offset: 2px;
  }

  .pet-aura {
    position: absolute;
    left: 50%;
    bottom: 4px;
    width: 104px;
    height: 34px;
    transform: translateX(-50%);
    border-radius: 50%;
    background: radial-gradient(
      ellipse at 50% 50%,
      color-mix(in srgb, var(--green-wash, #e8f7ef) 46%, transparent),
      transparent 72%
    );
    box-shadow: 0 10px 22px -14px rgba(16, 32, 54, 0.45);
    pointer-events: none;
    transition: box-shadow 180ms ease, background-color 180ms ease;
  }

  .pet-button :global(.pet-sprite) {
    position: relative;
    z-index: 1;
    filter: drop-shadow(0 8px 8px rgba(29, 55, 70, 0.2));
    transition: transform 180ms cubic-bezier(0.22, 0.61, 0.36, 1), filter 180ms ease;
  }

  .pet-button:hover .pet-aura {
    box-shadow: 0 14px 26px -14px rgba(16, 32, 54, 0.5);
  }

  .pet-button:hover :global(.pet-sprite) {
    transform: translateY(-2px);
  }

  .pet-window.is-busy .pet-aura {
    animation: pet-aura-breathe 1.8s ease-in-out infinite;
  }

  .pet-window.is-open .pet-aura {
    background: radial-gradient(
      ellipse at 50% 50%,
      color-mix(in srgb, var(--accent, #2f6fed) 22%, transparent),
      transparent 74%
    );
  }

  .pet-approval-dot,
  .pet-done-dot,
  .pet-error-dot {
    position: absolute;
    z-index: 2;
    top: 12px;
    right: 10px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 11px;
    font-weight: 800;
    line-height: 1;
    color: #fff;
    border: 2px solid color-mix(in srgb, var(--card, #fff) 90%, transparent);
    box-shadow: 0 4px 10px -4px rgba(16, 32, 54, 0.45);
  }

  .pet-approval-dot {
    background: var(--brass, #c98a2e);
    animation: pet-ping 1.4s ease-out infinite;
  }

  .pet-done-dot {
    background: var(--green-700, #1d6b4f);
  }

  .pet-error-dot {
    background: var(--danger, #b42318);
  }

  .pet-hide {
    position: absolute;
    z-index: 3;
    top: 6px;
    right: 4px;
    width: 20px;
    height: 20px;
    padding: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.14));
    background: color-mix(in srgb, var(--card, #fff) 86%, transparent);
    color: var(--ink-2, #475467);
    box-shadow: 0 4px 10px -6px rgba(16, 32, 54, 0.45);
    opacity: 0;
    pointer-events: none;
    transition: opacity 140ms ease, background-color 140ms ease, color 140ms ease;
  }

  .pet-window:hover .pet-hide,
  .pet-hide:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .pet-hide:hover {
    background: var(--card, #fff);
    color: var(--ink, #1c2430);
  }

  .pet-hide:focus-visible {
    outline: 2px solid var(--accent, #2f6fed);
    outline-offset: 1px;
  }

  @keyframes pet-bubble-in {
    from {
      opacity: 0;
      transform: translateY(4px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes pet-dot-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 1;
    }
  }

  @keyframes pet-aura-breathe {
    0%,
    100% {
      transform: translateX(-50%) scale(1);
      opacity: 0.8;
    }
    50% {
      transform: translateX(-50%) scale(1.08);
      opacity: 1;
    }
  }

  @keyframes pet-ping {
    0% {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--brass, #c98a2e) 55%, transparent);
    }
    70% {
      box-shadow: 0 0 0 7px transparent;
    }
    100% {
      box-shadow: 0 0 0 0 transparent;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .pet-bubble,
    .pet-aura,
    .pet-button,
    .pet-button :global(.pet-sprite),
    .pet-approval-dot,
    .bubble-dot {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
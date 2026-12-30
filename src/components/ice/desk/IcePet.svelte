<script lang="ts">
  import { onMount } from 'svelte';
  import { PetGait } from './petGait';
  import Icon from '../../Icon.svelte';
  import type { IceDeskMotion, IceDeskPatch, IceDeskSnapshot } from '../../../lib';
  import IceSprite from './IceSprite.svelte';
  import { applyIceDeskPatch } from './iceDeskState';
  import {
    fetchDeskSnapshot,
    getIceDeskState,
    isDeskTauriWindow,
    listenDeskPatch,
    listenDeskState,
    listenPetDragEnd,
    listenPetHover,
    listenPetMove,
    sendDeskIntent,
    setIceDeskHidden,
    setIceDeskHitRects,
    setIceDeskPetScale,
    startPetDrag,
    toggleMainWindow,
    type IceDeskHitRect,
    type IceDeskStateView
  } from './deskTauri';
  import { preferences } from './petSkin';
  import {
    PET_SCALE_DEFAULT,
    PET_SCALE_MAX,
    formatPetScalePercent,
    nextPetScaleFromWheel,
    normalizePetScale
  } from './petScale';

  const HINT_TEXTS = ['左键打开快捷对话', '右键打开或关闭 Learning OS'] as const;
  const SCALE_COMMIT_DELAY_MS = 220;
  const WELCOME_DELAY_MS = 700;
  const WELCOME_HELLO_MS = 3600;
  const WELCOME_SIGNATURE_MS = 3000;

  let snapshot = $state<IceDeskSnapshot | null>(null);
  let petScale = $state(1);
  let visualScale = $state(1);
  let windowScale = $state(1);
  let anchorOffsetX = $state(0);
  let anchorOffsetY = $state(0);
  let scalingActive = $state(false);
  let desktopWindow = isDeskTauriWindow();
  let petVisible = $state(true);
  let docHidden = $state(typeof document !== 'undefined' ? document.hidden : false);
  let dragPointer: number | null = null;
  let startX = 0;
  let startY = 0;
  let ignoreClick = false;
  let moving = $state(false);
  let lastPosition: { x: number; y: number } | null = null;
  let walkFrame = $state<number | null>(null);
  let leftward = $state(false);
  let gait = new PetGait();
  let walkRequest = 0;
  let dragId = 0;
  let petHovered = $state(false);
  let hintHovered = $state(false);
  let hintIndex = $state(0);
  let hintCursor = 0;
  let petButtonEl = $state<HTMLButtonElement | null>(null);
  let petBubbleEl = $state<HTMLButtonElement | null>(null);
  let petHideEl = $state<HTMLButtonElement | null>(null);
  let hitFrame = 0;
  let lastHitKey = '';
  let scaleHint = $state('');
  let scaleHintTimer: ReturnType<typeof setTimeout> | undefined;
  let scaleCommitTimer: ReturnType<typeof setTimeout> | undefined;
  let scaleAnimFrame = 0;
  let scaleAnimLastTs = 0;
  let pendingScale: number | null = null;
  let scaleSyncing = false;
  let preExpanding = false;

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
    parts.push(snapshot?.panelOpen ? '点击收起对话窗口' : '点击打开快捷对话');
    parts.push('右键打开或关闭主窗口');
    parts.push('按住 Ctrl 加滚轮调节大小');
    return parts.join('，');
  });
  let scale = $derived(normalizePetScale(petScale));
  let renderScale = $derived(normalizePetScale(visualScale));
  let spriteActive = $derived(petVisible && !docHidden);
  let greeting = $state(false);
  let welcome = $state<'hello' | 'signature' | null>(null);
  let welcomeStarted = false;
  let welcomeTimer: ReturnType<typeof setTimeout> | undefined;
  let resting = $derived<'listen' | 'hello' | 'eye' | 'idle'>(snapshot?.panelOpen ? 'listen' : hintHovered ? (greeting ? 'hello' : 'eye') : 'idle');
  let responded = $state(false);
  let tap = $state<'jump' | 'bounce' | null>(null);
  let tapTimer: ReturnType<typeof setTimeout> | undefined;
  let approval = $derived(!!snapshot?.pendingApproval || snapshot?.notice === 'approval' || motion === 'question');
  let atRest = $derived(motion === 'idle' || (responded && (motion === 'done' || motion === 'celebrate')));
  let visual = $derived.by<IceDeskMotion | 'hello' | 'walk' | 'eye' | 'jump' | 'signature'>(() => {
    if (walkFrame !== null) return 'walk';
    if (approval || snapshot?.notice === 'error' || snapshot?.activeTurn?.phase === 'error') return 'question';
    if (atRest) {
      if (tap === 'jump') return 'jump';
      if (welcome && motion === 'idle' && !hintHovered && !snapshot?.panelOpen) return welcome;
      return resting;
    }
    return motion;
  });

  function clearWelcome() {
    if (welcomeTimer) {
      clearTimeout(welcomeTimer);
      welcomeTimer = undefined;
    }
    welcome = null;
  }

  function cancelWelcome() {
    welcomeStarted = true;
    clearWelcome();
  }

  function canWelcome() {
    return (
      spriteActive &&
      !approval &&
      !snapshot?.panelOpen &&
      motion === 'idle' &&
      !hintHovered &&
      dragPointer === null &&
      !moving &&
      walkFrame === null &&
      !tap &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );
  }

  function startWelcome() {
    if (welcomeStarted || !desktopWindow) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    welcomeStarted = true;
    welcomeTimer = setTimeout(() => {
      welcomeTimer = undefined;
      if (!canWelcome()) return;
      welcome = 'hello';
      welcomeTimer = setTimeout(() => {
        welcomeTimer = undefined;
        if (!canWelcome() || preferences().choice === 'cloud') {
          clearWelcome();
          return;
        }
        welcome = 'signature';
        welcomeTimer = setTimeout(() => {
          welcomeTimer = undefined;
          clearWelcome();
        }, WELCOME_SIGNATURE_MS);
      }, WELCOME_HELLO_MS);
    }, WELCOME_DELAY_MS);
  }

  $effect(() => {
    if (!welcome) return;
    if (!spriteActive || approval || snapshot?.panelOpen || motion !== 'idle' || hintHovered) {
      clearWelcome();
    }
  });

  $effect(() => {
    if (!hintHovered || !spriteActive || snapshot?.panelOpen || !atRest || approval ||
        walkFrame !== null || tap || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const start = setTimeout(() => { greeting = true; }, 350);
    const finish = setTimeout(() => { greeting = false; }, 3950);
    return () => {
      clearTimeout(start);
      clearTimeout(finish);
      greeting = false;
    };
  });

  function endTap() {
    clearTimeout(tapTimer);
    tap = null;
  }

  function reactToTap() {
    if (tap || !spriteActive || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    tap = visual === resting && atRest ? 'jump' : 'bounce';
    tapTimer = setTimeout(endTap, tap === 'jump' ? 540 : 280);
  }

  $effect(() => {
    responded = false;
    if (motion !== 'done' && motion !== 'celebrate') return;
    // A completed snapshot may stay current until the next message.
    const timer = setTimeout(() => { responded = true; }, motion === 'done' ? 2460 : 3350);
    return () => clearTimeout(timer);
  });

  function resetWalk() {
    if (walkRequest) cancelAnimationFrame(walkRequest);
    walkRequest = 0;
    walkFrame = null;
    gait = new PetGait();
  }

  function paintStride() {
    walkRequest = 0;
    const phase = gait.tick(performance.now());
    if (phase === null || !spriteActive) {
      walkFrame = null;
      return;
    }
    walkFrame = gait.frame;
    walkRequest = requestAnimationFrame(paintStride);
  }

  function stride(dx: number, dy: number) {
    if (!spriteActive || (!dx && !dy)) return;
    gait.move(dx / scale, dy / scale, performance.now());
    leftward = gait.left;
    if (!walkRequest) paintStride();
  }

  function onWindowMove(x: number, y: number) {
    const previous = lastPosition;
    lastPosition = { x, y };
    if (!moving || !previous) return;
    const dpi = window.devicePixelRatio || 1;
    stride((x - previous.x) / dpi, (y - previous.y) / dpi);
  }

  function syncWindowMetrics(state: IceDeskStateView) {
    if (typeof state.petWindowScale === 'number' && Number.isFinite(state.petWindowScale)) {
      windowScale = normalizePetScale(state.petWindowScale);
    } else if (typeof state.petScale === 'number' && Number.isFinite(state.petScale)) {
      windowScale = normalizePetScale(state.petScale);
    }
    anchorOffsetX =
      typeof state.petAnchorOffsetX === 'number' && Number.isFinite(state.petAnchorOffsetX)
        ? Math.max(0, state.petAnchorOffsetX)
        : 0;
    anchorOffsetY =
      typeof state.petAnchorOffsetY === 'number' && Number.isFinite(state.petAnchorOffsetY)
        ? Math.max(0, state.petAnchorOffsetY)
        : 0;
  }

  function stopScaleAnimation() {
    if (scaleAnimFrame) {
      cancelAnimationFrame(scaleAnimFrame);
      scaleAnimFrame = 0;
    }
    scaleAnimLastTs = 0;
  }

  function tickScaleAnimation(ts: number) {
    scaleAnimFrame = 0;
    const target = normalizePetScale(petScale);
    const dt = scaleAnimLastTs ? Math.min(48, Math.max(4, ts - scaleAnimLastTs)) : 16;
    scaleAnimLastTs = ts;
    const diff = target - visualScale;
    if (Math.abs(diff) <= 0.0012 || docHidden) {
      visualScale = target;
      scaleAnimLastTs = 0;
      if (!scaleCommitTimer && pendingScale === null && !scaleSyncing && !preExpanding) {
        scalingActive = false;
        scheduleHitRects();
      }
      return;
    }
    // Frame-rate-independent exponential smoothing for silky 60-120fps scaling.
    const alpha = 1 - Math.exp(-dt * 0.024);
    visualScale = visualScale + diff * alpha;
    scaleAnimFrame = requestAnimationFrame(tickScaleAnimation);
  }

  function animateVisualScale(target: number, instant = false) {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (instant || reduced || docHidden || Math.abs(target - visualScale) <= 0.0012) {
      stopScaleAnimation();
      visualScale = target;
      return;
    }
    scalingActive = true;
    // Advance immediately so the very first frame reacts with zero perceptible lag.
    visualScale = visualScale + (target - visualScale) * 0.36;
    if (!scaleAnimFrame) {
      scaleAnimLastTs = 0;
      scaleAnimFrame = requestAnimationFrame(tickScaleAnimation);
    }
  }

  function applyState(state: IceDeskStateView, initial = false) {
    petVisible = !state.hidden;
    if (state.hidden) {
      endTap();
      petHovered = false;
      hintHovered = false;
      moving = false;
      dragPointer = null;
      resetWalk();
    }
    const localGestureActive = pendingScale !== null || scaleSyncing || preExpanding || scaleCommitTimer !== undefined;
    if (!localGestureActive) {
      syncWindowMetrics(state);
      if (typeof state.petScale === 'number' && Number.isFinite(state.petScale)) {
        const next = normalizePetScale(state.petScale);
        petScale = next;
        animateVisualScale(next, initial);
      }
    }
  }

  function showScaleHint(nextScale: number) {
    scaleHint = `大小 ${formatPetScalePercent(nextScale)}`;
    if (scaleHintTimer) clearTimeout(scaleHintTimer);
    scaleHintTimer = setTimeout(() => {
      scaleHint = '';
      scaleHintTimer = undefined;
    }, 900);
  }

  async function preExpandPetWindow(target: number) {
    if (!isDeskTauriWindow() || preExpanding) return;
    preExpanding = true;
    try {
      const state = await setIceDeskPetScale(target, { windowScale: PET_SCALE_MAX, persist: false });
      syncWindowMetrics(state);
    } catch {
      // Fall back cleanly to final commit.
    } finally {
      preExpanding = false;
      if (pendingScale !== null && !scaleCommitTimer) {
        void commitPetScale();
      }
    }
  }

  async function commitPetScale() {
    if (scaleSyncing || pendingScale === null) return;
    if (preExpanding) return;
    const target = pendingScale;
    pendingScale = null;
    scaleSyncing = true;
    try {
      const state = await setIceDeskPetScale(target, { persist: true });
      syncWindowMetrics(state);
      if (pendingScale === null && typeof state.petScale === 'number' && Number.isFinite(state.petScale)) {
        petScale = normalizePetScale(state.petScale);
      }
    } catch {
      // Keep local preview; next state event or adjustment will resync.
    } finally {
      scaleSyncing = false;
      if (pendingScale !== null && !scaleCommitTimer) {
        void commitPetScale();
      } else if (!scaleAnimFrame && !scaleCommitTimer) {
        scalingActive = false;
        scheduleHitRects();
      }
    }
  }

  function queuePetScale(nextScale: number, immediateCommit = false) {
    const clamped = normalizePetScale(nextScale);
    petScale = clamped;
    showScaleHint(clamped);
    scalingActive = true;
    animateVisualScale(clamped, false);
    if (!isDeskTauriWindow()) {
      if (!scaleAnimFrame) {
        scalingActive = false;
        scheduleHitRects();
      }
      return;
    }
    pendingScale = clamped;
    if (scaleCommitTimer) {
      clearTimeout(scaleCommitTimer);
      scaleCommitTimer = undefined;
    }
    if (immediateCommit) {
      void commitPetScale();
      return;
    }
    // Pre-expand the transparent window once when growing beyond current bounds,
    // so continuous wheel scrolling runs at pure GPU 60-120fps with zero window rebuilds.
    if (clamped > windowScale + 0.001 && windowScale < PET_SCALE_MAX - 0.001 && !preExpanding) {
      void preExpandPetWindow(clamped);
    }
    scaleCommitTimer = setTimeout(() => {
      scaleCommitTimer = undefined;
      void commitPetScale();
    }, SCALE_COMMIT_DELAY_MS);
  }

  function onPetWheel(event: WheelEvent) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const next = nextPetScaleFromWheel(scale, event.deltaY, event.deltaMode);
    if (next === scale && !scaleHint) {
      showScaleHint(next);
      return;
    }
    queuePetScale(next, false);
  }

  function onPetKeydown(event: KeyboardEvent) {
    if (!event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === '0') {
      event.preventDefault();
      queuePetScale(PET_SCALE_DEFAULT, true);
    } else if (event.key === '=' || event.key === '+') {
      event.preventDefault();
      queuePetScale(scale + 0.05, false);
    } else if (event.key === '-') {
      event.preventDefault();
      queuePetScale(scale - 0.05, false);
    }
  }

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
    cancelWelcome();
    hintHovered = false;
    dragPointer = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    ignoreClick = false;
    moving = false;
    dragId++;
    resetWalk();
    try {
      (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  }

  const gazeTarget: { point?: { x:number; y:number } } = {};
  function trackPointer(event: PointerEvent) {
    if (event.buttons || !petButtonEl) return;
    const rect=petButtonEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const clamp=(v:number) => Math.max(-1,Math.min(1,v));
    gazeTarget.point = {
      x:clamp(((event.clientX-rect.left)/rect.width-.5)*2.4),
      y:clamp(((event.clientY-rect.top)/rect.height-.44)*2.3)
    };
  }

  function onPointerMove(event: PointerEvent) {
    if (hintHovered) trackPointer(event);
    if (moving && dragPointer === null && event.buttons === 0) moving = false;
    if (dragPointer !== event.pointerId || moving) return;
    if (Math.hypot(event.clientX - startX, event.clientY - startY) < 6) return;
    moving = true;
    endTap();
    ignoreClick = true;
    lastPosition = null;
    try {
      (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    dragPointer = null;
    stride(event.clientX - startX, event.clientY - startY);
    const id = dragId;
    void startPetDrag()
      .then((started) => {
        if (started === false && id === dragId) {
          moving = false;
          resetWalk();
        }
      })
      .catch(() => {
        if (id !== dragId) return;
        moving = false;
        resetWalk();
      });
  }

  function onPointerUp(event: PointerEvent) {
    if (dragPointer !== event.pointerId) return;
    dragPointer = null;
    // Native drag takes pointer capture and can cancel DOM events before the first move.
    if (event.type === 'pointerup') moving = false;
    try {
      (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  }

  async function openPanel(event: MouseEvent) {
    stopHint();
    if (ignoreClick) {
      ignoreClick = false;
      return;
    }
    if (event.currentTarget === petButtonEl) reactToTap();
    try {
      await sendDeskIntent({ type: snapshot?.panelOpen ? 'close_panel' : 'open_panel' });
    } catch {
      // Main runtime or IPC unavailable: keep the pet quiet.
    }
  }

  async function onMainWindowContextMenu(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    stopHint();
    ignoreClick = false;
    try {
      await toggleMainWindow();
    } catch {
      // Main window or IPC unavailable: keep the pet quiet.
    }
  }

  function startHint(event?: PointerEvent) {
    if (event) trackPointer(event);
    petHovered = true;
    if (hintHovered || dragPointer !== null || moving || walkFrame !== null) return;
    hintIndex = hintCursor;
    hintCursor = hintCursor === 0 ? 1 : 0;
    hintHovered = true;
  }

  function stopHint() {
    gazeTarget.point = undefined;
    petHovered = false;
    hintHovered = false;
  }

  async function hidePet(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    cancelWelcome();
    stopHint();
    try {
      const state = await setIceDeskHidden(true);
      applyState(state);
    } catch {
      // Hiding is best-effort; the user can retry.
    }
  }

  function clampHitRect(rect: DOMRect, width: number, height: number): IceDeskHitRect | null {
    const left = Math.max(0, Math.floor(rect.left));
    const top = Math.max(0, Math.floor(rect.top));
    const right = Math.min(width, Math.ceil(rect.right));
    const bottom = Math.min(height, Math.ceil(rect.bottom));
    if (right <= left || bottom <= top) return null;
    return { x: left, y: top, width: right - left, height: bottom - top };
  }

  function measureHitRects() {
    hitFrame = 0;
    if (!isDeskTauriWindow()) return;
    const width = window.innerWidth || 164;
    const height = window.innerHeight || 224;
    const rects: IceDeskHitRect[] = [];
    for (const el of [petButtonEl, petBubbleEl, petHideEl]) {
      if (!el) continue;
      const rect = clampHitRect(el.getBoundingClientRect(), width, height);
      if (rect) rects.push(rect);
    }
    const key = JSON.stringify(rects);
    if (key === lastHitKey) return;
    lastHitKey = key;
    void setIceDeskHitRects(rects).catch(() => {
      lastHitKey = '';
    });
  }

  function scheduleHitRects() {
    if (!isDeskTauriWindow() || hitFrame) return;
    hitFrame = requestAnimationFrame(measureHitRects);
  }

  $effect(() => {
    void bubble;
    void motion;
    void snapshot?.notice;
    if (scalingActive) return;
    void scale;
    scheduleHitRects();
  });

  onMount(() => {
    let active = true;
    const cleanups: Array<() => void> = [];
    const onVisibility = () => {
      docHidden = document.hidden;
      if (docHidden) {
        endTap();
        moving = false;
        resetWalk();
      }
    };
    const onResize = () => scheduleHitRects();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);
    window.addEventListener('wheel', onPetWheel, { passive: false, capture: true });
    window.addEventListener('keydown', onPetKeydown);
    cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
    cleanups.push(() => window.removeEventListener('resize', onResize));
    cleanups.push(() => window.removeEventListener('wheel', onPetWheel, { capture: true }));
    cleanups.push(() => window.removeEventListener('keydown', onPetKeydown));
    scheduleHitRects();

    if (isDeskTauriWindow()) {
      void listenPetMove(onWindowMove).then((off) => {
        if (active) cleanups.push(off);
        else off();
      }).catch(() => {});
      void listenPetDragEnd(() => {
        if (!active) return;
        moving = false;
        dragPointer = null;
      }).then((off) => {
        if (active) cleanups.push(off);
        else off();
      }).catch(() => {});
      void (async () => {
        const offPatch = await listenDeskPatch((patch: IceDeskPatch) => {
          if (!active) return;
          const next = applyIceDeskPatch(snapshot, patch);
          if (next) snapshot = next;
        });
        if (!active) {
          offPatch();
          return;
        }
        cleanups.push(offPatch);

        const offState = await listenDeskState((state) => {
          if (active) applyState(state);
        });
        if (!active) {
          offState();
          return;
        }
        cleanups.push(offState);

        const offHover = await listenPetHover((hovered) => {
          if (!active) return;
          if (hovered) startHint();
          else stopHint();
        });
        if (!active) {
          offHover();
          return;
        }
        cleanups.push(offHover);

        const current = await fetchDeskSnapshot();
        if (active) acceptSnapshot(current);
        const state = await getIceDeskState();
        if (active) {
          applyState(state, true);
          startWelcome();
        }
      })().catch(() => {});
    }
    return () => {
      active = false;
      endTap();
      dragId++;
      resetWalk();
      clearWelcome();
      if (hitFrame) {
        cancelAnimationFrame(hitFrame);
        hitFrame = 0;
      }
      if (scaleHintTimer) {
        clearTimeout(scaleHintTimer);
        scaleHintTimer = undefined;
      }
      if (scaleCommitTimer) {
        clearTimeout(scaleCommitTimer);
        scaleCommitTimer = undefined;
      }
      stopScaleAnimation();
      for (const cleanup of cleanups) cleanup();
    };
  });
</script>

<div
  class="pet-window is-{motion}"
  class:is-desktop={desktopWindow}
  class:is-scaling={scalingActive}
  class:is-busy={busy}
  class:is-open={snapshot?.panelOpen}
  class:is-hovered={petHovered}
  class:is-dragging={moving || walkFrame !== null}
  style={`--pet-scale: ${renderScale}; --pet-offset-x: ${anchorOffsetX}px; --pet-offset-y: ${anchorOffsetY}px;`}
  data-ice-pet-window
>
  <div class="pet-canvas">
    {#if bubble}
      <button
        type="button"
        class="pet-bubble is-{bubbleTone}"
        aria-live="polite"
        bind:this={petBubbleEl}
        onclick={openPanel}
        oncontextmenu={onMainWindowContextMenu}
      >
        {#if bubbleTone === 'warn'}
          <span class="bubble-dot" aria-hidden="true"></span>
        {/if}
        {bubble}
      </button>
    {:else if scaleHint}
      <div class="pet-hint is-scale" role="status" aria-live="polite" data-pet-scale-hint>{scaleHint}</div>
    {:else if hintHovered}
      <div class="pet-hint" aria-hidden="true">{HINT_TEXTS[hintIndex]}</div>
    {/if}

    <div class="pet-stage">
      <button
        type="button"
        class="pet-button"
        class:is-tapped={tap === 'bounce'}
        aria-label={petLabel}
        bind:this={petButtonEl}
        onpointerenter={startHint}
        onpointerleave={stopHint}
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={onPointerUp}
        onclick={openPanel}
        oncontextmenu={onMainWindowContextMenu}
      >
        <span class="pet-aura" aria-hidden="true"></span>
        <IceSprite {gazeTarget} motion={visual} {walkFrame} {leftward} width={76} height={152} class="pet-sprite" active={spriteActive} />
        {#if approval}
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
        title="隐藏 Ice 桌宠（可在「Ice 形象」页面或按全局快捷键恢复）"
        bind:this={petHideEl}
        onclick={hidePet}
      >
        <Icon name="close" size={11} />
      </button>
    </div>
  </div>
</div>

<style>
  .pet-window {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    font-family: var(--sans);
  }

  .pet-canvas {
    position: absolute;
    left: 50%;
    bottom: 0;
    width: 164px;
    height: 224px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
    padding: 6px 8px 10px;
    transform-origin: bottom center;
    transform: translate3d(-50%, 0, 0) scale(var(--pet-scale, 1));
  }

  .pet-window.is-desktop .pet-canvas {
    left: auto;
    right: 0;
    transform-origin: bottom right;
    transform: translate3d(calc(var(--pet-offset-x, 0px) * -1), calc(var(--pet-offset-y, 0px) * -1), 0)
      scale(var(--pet-scale, 1));
  }

  .pet-window.is-scaling .pet-canvas {
    will-change: transform;
  }

  .pet-bubble {
    max-width: 148px;
    padding: 5px 10px;
    border-radius: 12px;
    border: 1px solid var(--glass-edge, var(--rule, rgba(0, 0, 0, 0.12)));
    background: color-mix(in srgb, var(--card, #fff) 95%, transparent);
    color: var(--ink, #1c2430);
    box-shadow: 0 10px 24px -14px rgba(16, 32, 54, 0.45), 0 2px 6px rgba(16, 32, 54, 0.08);
    font-size: 12px;
    font-family: inherit;
    font-weight: 650;
    line-height: 1.35;
    text-align: center;
    white-space: nowrap;
    cursor: pointer;
  }

  .pet-bubble.is-warn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border-color: color-mix(in srgb, var(--brass, #c98a2e) 48%, transparent);
    color: var(--brass-ink, #7a4e08);
    background: color-mix(in srgb, var(--brass-wash, #fff3dc) 94%, transparent);
  }

  .pet-bubble.is-done {
    border-color: color-mix(in srgb, var(--green-700, #1d6b4f) 34%, transparent);
    color: var(--green-800, #14523d);
    background: color-mix(in srgb, var(--green-wash, #e8f7ef) 94%, transparent);
  }

  .pet-bubble.is-error {
    border-color: color-mix(in srgb, var(--danger, #b42318) 36%, transparent);
    color: var(--danger, #b42318);
  }

  .pet-hint {
    max-width: 148px;
    padding: 5px 10px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--accent, #2f6fed) 32%, transparent);
    background: color-mix(in srgb, var(--card, #fff) 95%, transparent);
    color: var(--ink, #1c2430);
    box-shadow: 0 10px 24px -14px rgba(16, 32, 54, 0.45), 0 2px 6px rgba(16, 32, 54, 0.08);
    font-size: 12px;
    font-weight: 650;
    line-height: 1.35;
    text-align: center;
    white-space: nowrap;
    pointer-events: none;
    animation: pet-hint-in 130ms ease-out;
  }

  @keyframes pet-hint-in {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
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
    width: 84px;
    height: 160px;
    display: grid;
    place-items: center;
    padding: 0;
    border: none;
    border-radius: 24px;
    background: transparent;
    cursor: grab;
    touch-action: none;
    outline: none;
    transition: transform 180ms cubic-bezier(0.22, 0.61, 0.36, 1);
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
  }

  .pet-button :global(.pet-sprite) {
    position: relative;
    z-index: 1;
    transition: transform 180ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  .pet-button:hover .pet-aura {
    box-shadow: 0 14px 26px -14px rgba(16, 32, 54, 0.5);
  }

  .pet-button:hover :global(.pet-sprite) {
    transform: translateY(-2px);
  }

  .pet-button.is-tapped :global(.pet-sprite) {
    animation: pet-tap 270ms ease-in-out;
  }

  @keyframes pet-tap {
    20% { translate: 0 2px; }
    52% { translate: 0 -6px; }
    85% { translate: 0 1px; }
    100% { translate: 0 0; }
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
    animation: pet-dot-pulse 1.4s ease-in-out infinite;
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
    background: color-mix(in srgb, var(--card, #fff) 92%, transparent);
    color: var(--ink-2, #475467);
    box-shadow: 0 4px 10px -6px rgba(16, 32, 54, 0.45);
    opacity: 0;
    pointer-events: none;
    transition: opacity 140ms ease, background-color 140ms ease, color 140ms ease;
  }

  .pet-window.is-hovered:not(.is-dragging) .pet-hide,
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

  @media (prefers-reduced-motion: reduce) {
    .pet-aura,
    .pet-button,
    .pet-button :global(.pet-sprite),
    .pet-approval-dot,
    .bubble-dot,
    .pet-hint {
      animation: none !important;
      transition: none !important;
    }
  }
</style>

<script lang="ts">
  /**
   * 阅读页侧边 Ice 圆球：半隐藏贴在屏幕一侧避免挡正文；
   * 可上下/左右拖动，松手吸附最近侧边；拖出侧边到中间松手或轻点直接唤醒 Ice 抽屉。
   */
  import { onDestroy, onMount } from 'svelte';
  import IceFloatingOrb from '../IceFloatingOrb.svelte';
  import { androidBridge, type IceOrbMood, type IceOrbScene } from '../../bridge';

  interface Props {
    scene?: IceOrbScene;
    mood?: IceOrbMood;
    active?: boolean;
    onTap: (anchor?: { x: number; y: number }) => void;
  }

  let { scene = 'reading', mood = 'idle', active = false, onTap }: Props = $props();

  type DockSide = 'left' | 'right';

  const STORAGE_KEY = 'lo.mobile.reader.iceDock.v1';
  const ORB_SIZE = 60;
  const PEEK_VISIBLE = 34;
  const HIDDEN_SHIFT = ORB_SIZE - PEEK_VISIBLE;
  const EDGE_ZONE = 88;
  const VERTICAL_PAD = 16;
  const DEFAULT_RATIO = 0.42;
  const TAP_SLOP_PX = 16;
  const REVEAL_TIMEOUT_MS = 3200;

  function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  function readStored(): { side: DockSide; ratio: number } {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { side?: unknown; ratio?: unknown };
        const side: DockSide = parsed.side === 'left' ? 'left' : 'right';
        const ratio =
          typeof parsed.ratio === 'number' && Number.isFinite(parsed.ratio)
            ? clamp(parsed.ratio, 0, 1)
            : DEFAULT_RATIO;
        return { side, ratio };
      }
    } catch {
      // storage unavailable
    }
    return { side: 'right', ratio: DEFAULT_RATIO };
  }

  const stored = readStored();
  let side = $state<DockSide>(stored.side);
  let ratio = $state(stored.ratio);
  let viewportW = $state(typeof window === 'undefined' ? 390 : window.innerWidth || 390);
  let viewportH = $state(typeof window === 'undefined' ? 844 : window.innerHeight || 844);
  let safeTop = $state(0);
  let safeBottom = $state(0);
  let dragging = $state(false);
  let expanded = $state(false);
  let dragX = $state(0);
  let dragY = $state(0);
  let dragOriginX = 0;
  let dragOriginY = 0;
  let revealTimer: ReturnType<typeof setTimeout> | null = null;

  const minTop = $derived(safeTop + VERTICAL_PAD);
  const maxTop = $derived(Math.max(minTop, viewportH - ORB_SIZE - safeBottom - VERTICAL_PAD));
  const restX = $derived(
    expanded
      ? side === 'left'
        ? 0
        : viewportW - ORB_SIZE
      : side === 'left'
        ? -HIDDEN_SHIFT
        : Math.max(-HIDDEN_SHIFT, viewportW - ORB_SIZE + HIDDEN_SHIFT)
  );
  const restY = $derived(minTop + ratio * (maxTop - minTop));
  const x = $derived(dragging ? dragX : restX);
  const y = $derived(dragging ? dragY : restY);

  function clearRevealTimer() {
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
  }

  function collapseReveal() {
    clearRevealTimer();
    expanded = false;
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ side, ratio }));
    } catch {
      // storage unavailable
    }
  }

  function readInsets() {
    try {
      const styles = getComputedStyle(document.documentElement);
      const top = Number.parseFloat(styles.getPropertyValue('--m-safe-top'));
      const bottom = Number.parseFloat(styles.getPropertyValue('--m-safe-bottom'));
      safeTop = Number.isFinite(top) ? top : 0;
      safeBottom = Number.isFinite(bottom) ? bottom : 0;
    } catch {
      safeTop = 0;
      safeBottom = 0;
    }
  }

  function measureViewport() {
    viewportW = window.innerWidth || viewportW;
    viewportH = window.innerHeight || viewportH;
    readInsets();
  }

  onMount(() => {
    measureViewport();
    window.addEventListener('resize', measureViewport);
    window.addEventListener('orientationchange', measureViewport);
    return () => {
      window.removeEventListener('resize', measureViewport);
      window.removeEventListener('orientationchange', measureViewport);
    };
  });

  $effect(() => {
    if (active) collapseReveal();
  });

  // 原生端排除侧边球区域的系统返回手势：边缘横向拖动球时不再触发返回。
  $effect(() => {
    const pad = 8;
    const originX = restX;
    const originY = restY;
    const left = clamp(originX - pad, 0, viewportW);
    const top = clamp(originY - pad, 0, viewportH);
    const right = clamp(originX + ORB_SIZE + pad, 0, viewportW);
    const bottom = clamp(originY + ORB_SIZE + pad, 0, viewportH);
    androidBridge.setSystemGestureExclusion([
      { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
    ]);
    return () => {
      androidBridge.setSystemGestureExclusion([]);
    };
  });

  onDestroy(clearRevealTimer);

  function anchorAt(px: number, py: number): { x: number; y: number } {
    return {
      x: clamp(px + ORB_SIZE / 2, 0, viewportW),
      y: clamp(py + ORB_SIZE / 2, 0, viewportH)
    };
  }

  function handleTap() {
    // 防误触：半隐藏球第一次轻点只完整露出，确认窗口内再点一次才打开对话框。
    if (!expanded) {
      expanded = true;
      clearRevealTimer();
      revealTimer = setTimeout(() => {
        revealTimer = null;
        expanded = false;
      }, REVEAL_TIMEOUT_MS);
      androidBridge.haptic('selection');
      return;
    }
    const currentX = restX;
    collapseReveal();
    onTap?.(anchorAt(currentX, restY));
  }

  function handleDrag(info: { phase: 'move' | 'end' | 'cancel'; dx: number; dy: number }) {
    if (info.phase === 'move') {
      if (!dragging) {
        dragging = true;
        dragOriginX = restX;
        dragOriginY = restY;
      }
      dragX = clamp(dragOriginX + info.dx, -HIDDEN_SHIFT, viewportW - ORB_SIZE + HIDDEN_SHIFT);
      dragY = clamp(dragOriginY + info.dy, minTop, maxTop);
      return;
    }
    if (info.phase === 'cancel') {
      dragging = false;
      return;
    }

    // 轻点时的轻微手指抖动仍按轻点处理，不改变圆球位置。
    if (Math.hypot(info.dx, info.dy) <= TAP_SLOP_PX) {
      dragging = false;
      handleTap();
      return;
    }

    const finalX = clamp(dragOriginX + info.dx, -HIDDEN_SHIFT, viewportW - ORB_SIZE + HIDDEN_SHIFT);
    const finalY = clamp(dragOriginY + info.dy, minTop, maxTop);
    const finalCenterX = finalX + ORB_SIZE / 2;
    const nearEdge = finalCenterX < EDGE_ZONE || finalCenterX > viewportW - EDGE_ZONE;
    dragging = false;
    expanded = false;
    clearRevealTimer();
    ratio = maxTop > minTop ? clamp((finalY - minTop) / (maxTop - minTop), 0, 1) : 0;
    side = finalCenterX < viewportW / 2 ? 'left' : 'right';
    save();
    androidBridge.haptic('snap');
    if (!nearEdge) onTap?.(anchorAt(finalX, finalY));
  }
</script>

<div
  class="m-reader-ice-dock"
  class:is-snapping={!dragging}
  data-region="reader-ice-dock"
  data-side={side}
  data-revealed={expanded ? 'true' : 'false'}
  style:transform={`translate3d(${x}px, ${y}px, 0)`}
>
  <IceFloatingOrb
    {scene}
    {mood}
    {active}
    draggable
    voiceHoldEnabled={false}
    ariaLabel={expanded
      ? 'Ice 已完全露出，再点一次打开对话框'
      : '唤起 Ice（先点一下展开，再点一次打开）'}
    onDrag={handleDrag}
    onTap={handleTap}
  />
</div>

<style>
  .m-reader-ice-dock {
    position: fixed;
    top: 0;
    left: 0;
    width: 60px;
    height: 60px;
    z-index: 150;
    touch-action: none;
    will-change: transform;
  }

  .m-reader-ice-dock.is-snapping {
    transition: transform 340ms var(--m-spring-smooth);
  }

  @media (prefers-reduced-motion: reduce) {
    .m-reader-ice-dock.is-snapping {
      transition-duration: 1ms;
    }
  }
</style>

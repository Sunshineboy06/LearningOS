<script lang="ts">
  /**
   * 阅读页侧边 Ice 圆球：半隐藏贴在屏幕一侧避免挡正文；
   * 可上下/左右拖动，松手吸附最近侧边；拖出侧边到中间松手或轻点直接唤醒 Ice 抽屉。
   */
  import { onMount } from 'svelte';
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
  let dragX = $state(0);
  let dragY = $state(0);
  let dragOriginX = 0;
  let dragOriginY = 0;

  const minTop = $derived(safeTop + VERTICAL_PAD);
  const maxTop = $derived(Math.max(minTop, viewportH - ORB_SIZE - safeBottom - VERTICAL_PAD));
  const restX = $derived(
    side === 'left' ? -HIDDEN_SHIFT : Math.max(-HIDDEN_SHIFT, viewportW - ORB_SIZE + HIDDEN_SHIFT)
  );
  const restY = $derived(minTop + ratio * (maxTop - minTop));
  const x = $derived(dragging ? dragX : restX);
  const y = $derived(dragging ? dragY : restY);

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

  function anchorAt(px: number, py: number): { x: number; y: number } {
    return {
      x: clamp(px + ORB_SIZE / 2, 0, viewportW),
      y: clamp(py + ORB_SIZE / 2, 0, viewportH)
    };
  }

  function handleTap() {
    onTap?.(anchorAt(restX, restY));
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

    // 轻点时的轻微手指抖动仍按轻点直接打开聊天框，不改变圆球位置。
    if (Math.hypot(info.dx, info.dy) <= TAP_SLOP_PX) {
      dragging = false;
      onTap?.(anchorAt(restX, restY));
      return;
    }

    const finalX = clamp(dragOriginX + info.dx, -HIDDEN_SHIFT, viewportW - ORB_SIZE + HIDDEN_SHIFT);
    const finalY = clamp(dragOriginY + info.dy, minTop, maxTop);
    const finalCenterX = finalX + ORB_SIZE / 2;
    const nearEdge = finalCenterX < EDGE_ZONE || finalCenterX > viewportW - EDGE_ZONE;
    dragging = false;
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
  style:transform={`translate3d(${x}px, ${y}px, 0)`}
>
  <IceFloatingOrb
    {scene}
    {mood}
    {active}
    draggable
    voiceHoldEnabled={false}
    ariaLabel="唤起 Ice（可拖动，轻点打开，拖出侧边松手直接打开）"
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

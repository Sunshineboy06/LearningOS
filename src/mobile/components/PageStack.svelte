<script lang="ts">
  /**
   * 澎湃 OS / ColorOS / Material Expressive 流体页面切换与手势容器：
   * - 方向感知流体切换：主空间按空间顺序（今天 ↔ 课程 ↔ 阅读 ↔ 英语）沿真实左右方向柔滑推进/退回；
   * - 1:1 跟手横向滑动切页：在非沉浸/非横向滚动元素内，手指左右轻划实时跟随拖动（首尾带橡皮筋阻尼），
   *   达到位移或甩滑速度阈值触发清脆 snap 触觉并流畅切入相邻主空间；
   * - 二级页 Predictive Back：从左边缘右滑 1:1 跟手预览返回，松手流畅返回上一页；
   * - 严格守护原生纵向滚动与子组件手势（闪卡拖拽/滑块/输入框/横向滚动区绝不冲突）。
   */
  import type { Snippet } from 'svelte';
  import type { TransitionConfig } from 'svelte/transition';
  import { androidBridge } from '../bridge';
  import { prefersReducedMotion } from '../theme/motion';

  interface Props {
    routeKey: string;
    isSecondary?: boolean;
    direction?: -1 | 0 | 1;
    canSwipePrev?: boolean;
    canSwipeNext?: boolean;
    swipeEnabled?: boolean;
    onSwipeStep?: (delta: -1 | 1) => void;
    onBack?: () => void;
    children: Snippet;
  }

  let {
    routeKey,
    isSecondary = false,
    direction = 0,
    canSwipePrev = false,
    canSwipeNext = false,
    swipeEnabled = true,
    onSwipeStep,
    onBack,
    children
  }: Props = $props();

  let hostEl = $state<HTMLDivElement | null>(null);
  let dragX = $state(0);
  let dragging = $state(false);
  let crossedEdgeHaptic = false;

  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;
  let lockAxis: 'none' | 'x' | 'y' = 'none';
  let trackingTouch = false;
  let edgeBackMode = false;

  /** 澎湃/ColorOS 风格流体缓出：起势利落、后段丝绸般长尾减速落纸 */
  function fluidSilkEase(t: number): number {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const smoothStart = t * t * (3 - 2 * t);
    const softDecel = 1 - Math.pow(1 - t, 3.4);
    return smoothStart * 0.22 + softDecel * 0.78;
  }

  function kineticPageIn(
    _node: Element,
    params: { dir: -1 | 0 | 1; secondary: boolean }
  ): TransitionConfig {
    if (prefersReducedMotion()) {
      return { duration: 1 };
    }
    const dx = params.secondary ? 42 : params.dir !== 0 ? params.dir * 48 : 0;
    const dy = params.secondary || params.dir !== 0 ? 0 : 16;
    const duration = params.secondary ? 420 : 400;
    return {
      delay: 18,
      duration,
      easing: fluidSilkEase,
      css: (t, u) => {
        const opacity = +(Math.min(1, Math.pow(t, 0.72) * 1.15)).toFixed(3);
        const scale = +(0.976 + 0.024 * t).toFixed(4);
        const tx = +(dx * u).toFixed(2);
        const ty = +(dy * u).toFixed(2);
        return `transform: translate3d(${tx}px, ${ty}px, 0) scale(${scale}); opacity: ${opacity};`;
      }
    };
  }

  function kineticPageOut(
    _node: Element,
    params: { dir: -1 | 0 | 1; secondary: boolean }
  ): TransitionConfig {
    if (prefersReducedMotion()) {
      return { duration: 1 };
    }
    const exitX = params.secondary ? 32 : params.dir !== 0 ? -params.dir * 32 : 0;
    const exitY = params.secondary || params.dir !== 0 ? 0 : -6;
    return {
      duration: 210,
      easing: (t) => 1 - Math.pow(1 - t, 2.4),
      css: (t, u) => {
        const scale = +(0.98 + 0.02 * t).toFixed(4);
        const tx = +(exitX * u).toFixed(2);
        const ty = +(exitY * u).toFixed(2);
        return `position: absolute; inset: 0; width: 100%; pointer-events: none; transform: translate3d(${tx}px, ${ty}px, 0) scale(${scale}); opacity: ${t};`;
      }
    };
  }

  function isInteractiveSwipeTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (target.closest('input, textarea, select, [role="slider"], [data-swipe-ignore="true"], .m-vocab-deck')) {
      return true;
    }
    let cur: Element | null = target;
    while (cur && cur instanceof HTMLElement) {
      if (cur.classList.contains('m-stack-host')) break;
      const style = window.getComputedStyle(cur);
      const overflowX = style.overflowX;
      if ((overflowX === 'auto' || overflowX === 'scroll') && cur.scrollWidth > cur.clientWidth + 6) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function applyRubberBand(rawDx: number, hasNeighbor: boolean): number {
    if (hasNeighbor) {
      const limit = 148;
      const abs = Math.abs(rawDx);
      const damped = abs <= limit ? abs : limit + (abs - limit) * 0.24;
      return Math.sign(rawDx) * damped;
    }
    return Math.sign(rawDx) * Math.min(34, Math.pow(Math.abs(rawDx), 0.72) * 1.15);
  }

  function onTouchStart(e: TouchEvent) {
    if (!swipeEnabled || e.touches.length !== 1) return;
    if (isInteractiveSwipeTarget(e.target)) return;
    const t = e.touches[0];
    if (!t) return;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchStartTime = performance.now();
    lockAxis = 'none';
    crossedEdgeHaptic = false;
    edgeBackMode = isSecondary && touchStartX <= 42;
    trackingTouch = isSecondary ? edgeBackMode : Boolean(onSwipeStep);
  }

  function onTouchMove(e: TouchEvent) {
    if (!trackingTouch || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;

    if (lockAxis === 'none') {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx) * 0.9) {
        lockAxis = 'y';
        trackingTouch = false;
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        if (edgeBackMode && dx < 0) {
          lockAxis = 'y';
          trackingTouch = false;
          return;
        }
        lockAxis = 'x';
        dragging = true;
      } else {
        return;
      }
    }

    if (lockAxis !== 'x') return;
    const hasNeighbor = edgeBackMode ? dx > 0 : dx > 0 ? canSwipePrev : canSwipeNext;
    dragX = applyRubberBand(dx, hasNeighbor);

    const crossed = hasNeighbor && Math.abs(dx) >= 68;
    if (crossed && !crossedEdgeHaptic) {
      crossedEdgeHaptic = true;
      androidBridge.haptic('selection');
    } else if (!crossed && crossedEdgeHaptic) {
      crossedEdgeHaptic = false;
    }
  }

  function finishTouch(cancelled: boolean) {
    if (!trackingTouch && !dragging) return;
    const finalDx = dragX;
    const dt = Math.max(16, performance.now() - touchStartTime);
    const velocity = Math.abs(finalDx) / dt;
    const wasEdgeBack = edgeBackMode;

    trackingTouch = false;
    dragging = false;
    lockAxis = 'none';
    edgeBackMode = false;
    dragX = 0;

    if (cancelled || Math.abs(finalDx) < 28) return;

    const triggered = Math.abs(finalDx) >= 68 || (Math.abs(finalDx) >= 38 && velocity >= 0.42);
    if (!triggered) return;

    if (wasEdgeBack && finalDx > 0 && onBack) {
      androidBridge.haptic('snap');
      onBack();
      return;
    }
    if (!isSecondary && onSwipeStep) {
      if (finalDx > 0 && canSwipePrev) {
        androidBridge.haptic('snap');
        onSwipeStep(-1);
      } else if (finalDx < 0 && canSwipeNext) {
        androidBridge.haptic('snap');
        onSwipeStep(1);
      }
    }
  }

  const dragProgress = $derived(Math.min(1, Math.abs(dragX) / 140));
  const dragScale = $derived(+(1 - dragProgress * 0.022).toFixed(4));
  const dragTransform = $derived(
    dragX !== 0 ? `translate3d(${dragX.toFixed(1)}px, 0, 0) scale(${dragScale})` : undefined
  );

  $effect(() => {
    const el = hostEl;
    if (!el) return;
    const handleEnd = () => finishTouch(false);
    const handleCancel = () => finishTouch(true);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', handleEnd, { passive: true });
    el.addEventListener('touchcancel', handleCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', handleEnd);
      el.removeEventListener('touchcancel', handleCancel);
    };
  });

  $effect(() => {
    if (!isSecondary || !onBack) return;
    return androidBridge.onSystemBack(() => {
      androidBridge.haptic('snap');
      onBack();
      return true;
    });
  });
</script>

<div bind:this={hostEl} class="m-stack-host" class:is-dragging={dragging}>
  {#key routeKey}
    <div
      class="m-stack-pane"
      class:is-dragging={dragging}
      style:transform={dragTransform}
      in:kineticPageIn={{ dir: direction, secondary: isSecondary }}
      out:kineticPageOut={{ dir: direction, secondary: isSecondary }}
    >
      {@render children()}
    </div>
  {/key}
</div>

<style>
  .m-stack-host {
    position: relative;
    width: 100%;
    min-height: 100%;
    overflow-x: clip;
  }

  .m-stack-pane {
    width: 100%;
    min-height: 100%;
    transform-origin: center top;
    transition: transform 360ms var(--m-spring-smooth);
  }

  .m-stack-pane.is-dragging {
    transition: none;
    will-change: transform;
  }
</style>

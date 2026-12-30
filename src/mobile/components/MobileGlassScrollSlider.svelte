<script lang="ts">
  /**
   * 安卓全局液态玻璃滚动滑块：
   * - 全站原生滚动条由 mobile-tokens.css 统一隐藏，这里用全局捕获滚动事件覆盖页面根滚动与内部滚动容器
   *   （课堂工作区、转写流、阅读器、横向标签条等），不出现白底灰框系统滚动条；
   * - 冰球对话卡（.m-sheet）内部自动滚到底部时不显示全局滑块，避免打开对话卡时右缘闪出多余滑块；
   * - 滑块只作视觉指示（pointer-events: none），不拦截右侧 24px 系统返回手势与触控滚动；
   * - 零 backdrop-filter，使用半透纸面 + 镜面棱边 + 白色光芯模拟液态玻璃，滚动时显示、停止后淡出。
   */
  import { onMount } from 'svelte';
  import {
    computeScrollSliderGeometry,
    type ScrollSliderGeometry,
    type ScrollSliderMetrics,
    type ScrollSliderRect
  } from './glassScrollSlider';

  let { routeKey = '' }: { routeKey?: string } = $props();

  const HIDE_DELAY = 900;
  const OFFSET_EPSILON = 0.01;

  let vertical = $state<ScrollSliderGeometry | null>(null);
  let horizontal = $state<ScrollSliderGeometry | null>(null);
  let visible = $state(false);

  let disposed = false;
  let frame = 0;
  let hideTimer = 0;
  let pendingTarget: Element | null | undefined;
  const lastOffsets = new WeakMap<object, { top: number; left: number }>();

  function viewportSize() {
    return {
      width: window.innerWidth || document.documentElement.clientWidth || 0,
      height: window.innerHeight || document.documentElement.clientHeight || 0
    };
  }

  function isFormField(el: Element): boolean {
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function readRoot(): { metrics: ScrollSliderMetrics; rect: ScrollSliderRect } | null {
    const doc = document.scrollingElement ?? document.documentElement;
    if (!doc) return null;
    const viewport = viewportSize();
    if (viewport.width <= 0 || viewport.height <= 0) return null;
    const body = document.body;
    const metrics: ScrollSliderMetrics = {
      scrollTop: window.scrollY || doc.scrollTop || 0,
      scrollHeight: Math.max(doc.scrollHeight, body?.scrollHeight ?? 0),
      clientHeight: viewport.height,
      scrollLeft: window.scrollX || doc.scrollLeft || 0,
      scrollWidth: Math.max(doc.scrollWidth, body?.scrollWidth ?? 0),
      clientWidth: viewport.width
    };
    const rect: ScrollSliderRect = {
      top: 0,
      left: 0,
      right: viewport.width,
      bottom: viewport.height
    };
    return { metrics, rect };
  }

  function readElement(el: Element): { metrics: ScrollSliderMetrics; rect: ScrollSliderRect } {
    const box = el.getBoundingClientRect();
    const metrics: ScrollSliderMetrics = {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollLeft: el.scrollLeft,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth
    };
    const rect: ScrollSliderRect = {
      top: box.top,
      left: box.left,
      right: box.right,
      bottom: box.bottom
    };
    return { metrics, rect };
  }

  function hide() {
    vertical = null;
    horizontal = null;
    visible = false;
    pendingTarget = undefined;
    window.clearTimeout(hideTimer);
  }

  function applyForTarget(target: Element | null) {
    if (disposed) return;
    const viewport = viewportSize();
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const sample = target ? readElement(target) : readRoot();
    if (!sample) return;
    const { metrics, rect } = sample;
    const key: object = target ?? document;
    const previous = lastOffsets.get(key);
    const verticalMoved =
      !previous || Math.abs(metrics.scrollTop - previous.top) > OFFSET_EPSILON;
    const horizontalMoved =
      !previous || Math.abs(metrics.scrollLeft - previous.left) > OFFSET_EPSILON;
    // 布局或锚点触发的无位移 scroll 事件不打断正在显示的滑块。
    if (!verticalMoved && !horizontalMoved) return;
    lastOffsets.set(key, { top: metrics.scrollTop, left: metrics.scrollLeft });
    const nextVertical = verticalMoved
      ? computeScrollSliderGeometry('vertical', metrics, rect, viewport)
      : null;
    const nextHorizontal = horizontalMoved
      ? computeScrollSliderGeometry('horizontal', metrics, rect, viewport)
      : null;

    vertical = nextVertical;
    horizontal = nextHorizontal;
    if (!nextVertical && !nextHorizontal) {
      visible = false;
      return;
    }
    visible = true;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      visible = false;
    }, HIDE_DELAY);
  }

  function schedule(target: Element | null) {
    pendingTarget = target;
    if (frame) return;
    if (typeof requestAnimationFrame === 'function') {
      frame = requestAnimationFrame(() => {
        frame = 0;
        const next = pendingTarget;
        pendingTarget = undefined;
        if (next !== undefined) applyForTarget(next);
      });
    } else {
      frame = window.setTimeout(() => {
        frame = 0;
        const next = pendingTarget;
        pendingTarget = undefined;
        if (next !== undefined) applyForTarget(next);
      }, 16);
    }
  }

  function onRootScroll() {
    schedule(null);
  }

  function onElementScroll(event: Event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target === document.documentElement || target === document.body) return;
    if (target.closest('[data-scroll-slider]')) return;
    if (target.closest('.m-sheet')) return;
    if (isFormField(target)) return;
    schedule(target);
  }

  function onResize() {
    hide();
  }

  $effect(() => {
    // 切页后不保留上一页的滑块位置。
    routeKey;
    hide();
  });

  onMount(() => {
    disposed = false;
    window.addEventListener('scroll', onRootScroll, { passive: true });
    document.addEventListener('scroll', onElementScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      disposed = true;
      pendingTarget = undefined;
      if (frame) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
        else window.clearTimeout(frame);
      }
      window.removeEventListener('scroll', onRootScroll);
      document.removeEventListener('scroll', onElementScroll, { capture: true });
      window.removeEventListener('resize', onResize);
      window.clearTimeout(hideTimer);
    };
  });
</script>

{#if vertical}
  <div
    class="m-scroll-slider is-vertical"
    class:is-visible={visible}
    data-scroll-slider="vertical"
    aria-hidden="true"
    style:transform={`translate3d(${vertical.x}px, ${vertical.y}px, 0)`}
    style:height={`${vertical.length}px`}
  ></div>
{/if}
{#if horizontal}
  <div
    class="m-scroll-slider is-horizontal"
    class:is-visible={visible}
    data-scroll-slider="horizontal"
    aria-hidden="true"
    style:transform={`translate3d(${horizontal.x}px, ${horizontal.y}px, 0)`}
    style:width={`${horizontal.length}px`}
  ></div>
{/if}

<style>
  .m-scroll-slider {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 180;
    width: 12px;
    height: 12px;
    border-radius: 99px;
    pointer-events: none;
    opacity: 0;
    background: var(--m-slider-fill);
    box-shadow:
      inset 0.5px 1px 0 var(--m-slider-rim),
      inset -0.5px -1px 0 var(--m-slider-rim-soft),
      var(--m-slider-shadow);
    transition: opacity var(--m-dur-snappy) ease;
  }

  .m-scroll-slider.is-vertical {
    width: 12px;
  }

  .m-scroll-slider.is-horizontal {
    height: 12px;
  }

  .m-scroll-slider::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    border-radius: 99px;
    background: var(--m-slider-core);
    box-shadow: 0 0 0 0.5px var(--m-slider-core-edge);
  }

  .m-scroll-slider.is-vertical::after {
    width: 3px;
    height: 56%;
    min-height: 10px;
    max-height: 22px;
  }

  .m-scroll-slider.is-horizontal::after {
    height: 3px;
    width: 56%;
    min-width: 10px;
    max-width: 22px;
  }

  .m-scroll-slider.is-visible {
    opacity: 1;
  }

  @media (prefers-reduced-transparency: reduce) {
    .m-scroll-slider {
      background: var(--m-surface-translucent);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-scroll-slider {
      transition: none;
    }
  }
</style>

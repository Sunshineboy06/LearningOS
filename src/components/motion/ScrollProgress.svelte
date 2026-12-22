<script module lang="ts">
  export function clampProgress(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
  }

  /** Computes 0..1 scroll progress for a scroll container or the window. */
  export function computeScrollProgress(scroller: HTMLElement | Window): number {
    if (typeof window === 'undefined') return 0;
    if (scroller === window || !(scroller instanceof HTMLElement)) {
      const doc = document.documentElement;
      const bodyHeight = document.body ? document.body.scrollHeight : 0;
      const max = Math.max(doc.scrollHeight, bodyHeight) - window.innerHeight;
      if (max <= 0) return 0;
      const top = window.scrollY ?? doc.scrollTop ?? 0;
      return clampProgress(top / max);
    }
    const max = scroller.scrollHeight - scroller.clientHeight;
    if (max <= 0) return 0;
    return clampProgress(scroller.scrollTop / max);
  }

  export function scrollToProgress(scroller: HTMLElement | Window, progress: number): void {
    const ratio = clampProgress(progress);
    if (typeof window === 'undefined') return;
    if (scroller === window || !(scroller instanceof HTMLElement)) {
      const doc = document.documentElement;
      const bodyHeight = document.body ? document.body.scrollHeight : 0;
      const max = Math.max(0, Math.max(doc.scrollHeight, bodyHeight) - window.innerHeight);
      window.scrollTo({ top: max * ratio, behavior: 'auto' });
      return;
    }
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    scroller.scrollTop = max * ratio;
  }
</script>

<script lang="ts">
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    /** Optional scroll container; window/document scrolling is used when omitted. */
    target?: HTMLElement | null;
    /** Optional externally controlled progress (0..1). When set, scroll measurement is skipped. */
    value?: number | null;
    height?: number;
    class?: string;
    label?: string;
    position?: 'top' | 'bottom';
  }

  let {
    target = null,
    value = null,
    height = 2,
    class: className = '',
    label = '阅读进度',
    position = 'top'
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  let progress = $state(0);

  function readProgress(): number {
    if (value !== null && value !== undefined) return clampProgress(value);
    if (typeof window === 'undefined') return 0;
    return computeScrollProgress(target ?? window);
  }

  $effect(() => {
    const external = value;
    const scroller = target;
    if (external !== null && external !== undefined) {
      progress = clampProgress(external);
      return;
    }
    if (typeof window === 'undefined') return;
    const node: HTMLElement | Window = scroller ?? window;
    let frame = 0;
    const read = () => {
      frame = 0;
      progress = readProgress();
    };
    const schedule = () => {
      if (frame) return;
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(read);
      else read();
    };
    progress = readProgress();
    node.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      node.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      frame = 0;
    };
  });

  const percent = $derived(Math.round(progress * 100));
  const barHeight = $derived(Math.max(1, Math.min(12, height)));
</script>

<div
  class="motion-scroll-progress {className}"
  class:is-top={position === 'top'}
  class:is-bottom={position === 'bottom'}
  data-motion="scroll-progress"
  data-reduced={reduced ? 'true' : 'false'}
  role="progressbar"
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={100}
  aria-valuenow={percent}
  style:height={`${barHeight}px`}
>
  <span
    class="motion-scroll-bar"
    aria-hidden="true"
    style:transform={`scaleX(${progress})`}
  ></span>
</div>

<style>
  .motion-scroll-progress {
    position: fixed;
    left: 0;
    right: 0;
    z-index: 60;
    pointer-events: none;
    overflow: hidden;
  }

  .motion-scroll-progress.is-top {
    top: 0;
  }

  .motion-scroll-progress.is-bottom {
    bottom: 0;
  }

  .motion-scroll-bar {
    display: block;
    width: 100%;
    height: 100%;
    transform-origin: 0 50%;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--accent) 55%, transparent),
      var(--accent)
    );
    will-change: transform;
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-scroll-bar {
      will-change: auto;
    }
  }
</style>

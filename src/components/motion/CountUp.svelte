<script lang="ts">
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    value: number;
    from?: number;
    duration?: number;
    decimals?: number;
    prefix?: string;
    suffix?: string;
    class?: string;
    label?: string;
  }

  let {
    value,
    from = 0,
    duration = 900,
    decimals = 0,
    prefix = '',
    suffix = '',
    class: className = '',
    label
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  let displayed = $state(0);
  let initialized = false;
  let frame = 0;

  function cancelFrame() {
    if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    frame = 0;
  }

  function format(valueToFormat: number): string {
    if (!Number.isFinite(valueToFormat)) return '0';
    return valueToFormat.toFixed(Math.max(0, Math.min(6, Math.round(decimals))));
  }

  function run(target: number, start: number) {
    cancelFrame();
    if (reduced || duration <= 0 || typeof requestAnimationFrame !== 'function') {
      displayed = target;
      return;
    }
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const easeOutCubic = (progress: number) => 1 - Math.pow(1 - progress, 3);
    const tick = (now: number) => {
      const elapsed = Math.max(0, now - startedAt);
      const progress = Math.min(1, elapsed / duration);
      displayed = start + (target - start) * easeOutCubic(progress);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        displayed = target;
        frame = 0;
      }
    };
    frame = requestAnimationFrame(tick);
  }

  $effect(() => {
    const target = value;
    const initial = from;
    if (!Number.isFinite(target)) {
      cancelFrame();
      displayed = 0;
      return;
    }
    let start = displayed;
    if (!initialized) {
      initialized = true;
      start = Number.isFinite(initial) ? initial : 0;
      displayed = start;
    }
    if (reduced) {
      cancelFrame();
      displayed = target;
      return;
    }
    run(target, start);
    return cancelFrame;
  });

  const formatted = $derived(prefix + format(displayed) + suffix);
  const accessible = $derived(label ?? prefix + format(value) + suffix);
</script>

<span
  class="motion-count {className}"
  data-motion="count-up"
  data-reduced={reduced ? 'true' : 'false'}
  data-target={Number.isFinite(value) ? String(value) : '0'}
  role="img"
  aria-label={accessible}
>
  {formatted}
</span>

<style>
  .motion-count {
    display: inline-block;
    font-variant-numeric: tabular-nums;
  }
</style>

/**
 * Desktop route transition math mirrored from the Android PageStack kinetic page-in:
 * fluidSilkEase + 48px directional slide (42px for secondary pages) + 0.976 → 1 scale,
 * over a 400/420ms tail with an 18ms start delay.
 */

export interface KineticPageParams {
  direction: -1 | 0 | 1;
  secondary: boolean;
  reduced?: boolean;
}

export interface KineticPageConfig {
  dx: number;
  dy: number;
  duration: number;
  delay: number;
}

export interface KineticPageFrame {
  opacity: number;
  transform: string;
}

/** 澎湃/ColorOS 风格流体缓出：起势利落、后段丝绸般长尾减速落纸 */
export function fluidSilkEase(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const smoothStart = t * t * (3 - 2 * t);
  const softDecel = 1 - Math.pow(1 - t, 3.4);
  return smoothStart * 0.22 + softDecel * 0.78;
}

export function kineticPageConfig(params: KineticPageParams): KineticPageConfig | null {
  if (params.reduced) return null;
  const dx = params.secondary ? 42 : params.direction !== 0 ? params.direction * 48 : 0;
  const dy = params.secondary || params.direction !== 0 ? 0 : 16;
  const duration = params.secondary ? 420 : 400;
  return { dx, dy, duration, delay: 18 };
}

export function kineticPageFrame(progress: number, config: KineticPageConfig): KineticPageFrame {
  const p = Math.max(0, Math.min(1, progress));
  const t = fluidSilkEase(p);
  const u = 1 - t;
  const opacity = Number(Math.min(1, Math.pow(t, 0.72) * 1.15).toFixed(3));
  const scale = Number((0.976 + 0.024 * t).toFixed(4));
  const tx = Number((config.dx * u).toFixed(2));
  const ty = Number((config.dy * u).toFixed(2));
  return {
    opacity,
    transform: `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`
  };
}

function reducedMotionRequested(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Plays the Android-style kinetic page-in on a route content node using rAF so the easing
 * matches fluidSilkEase exactly. Returns a cancel function that restores prior inline styles.
 */
export function playKineticPageIn(
  node: HTMLElement,
  params: Omit<KineticPageParams, 'reduced'>
): () => void {
  const config = kineticPageConfig({ ...params, reduced: reducedMotionRequested() });
  if (!config || typeof requestAnimationFrame !== 'function') return () => {};
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return () => {};

  const previous = {
    transform: node.style.transform,
    opacity: node.style.opacity,
    willChange: node.style.willChange,
    transformOrigin: node.style.transformOrigin
  };
  node.style.willChange = 'transform, opacity';
  node.style.transformOrigin = 'center top';

  let raf = 0;
  let start = 0;
  let cancelled = false;

  const restore = () => {
    node.style.transform = previous.transform;
    node.style.opacity = previous.opacity;
    node.style.willChange = previous.willChange;
    node.style.transformOrigin = previous.transformOrigin;
  };

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    raf = 0;
    restore();
  };

  const tick = (now: number) => {
    if (cancelled) return;
    if (start === 0) start = now + config.delay;
    const elapsed = now - start;
    if (elapsed < 0) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const progress = Math.min(1, elapsed / config.duration);
    const frame = kineticPageFrame(progress, config);
    node.style.transform = frame.transform;
    node.style.opacity = String(frame.opacity);
    if (progress < 1) {
      raf = requestAnimationFrame(tick);
    } else {
      cancelled = true;
      raf = 0;
      restore();
    }
  };

  const first = kineticPageFrame(0, config);
  node.style.transform = first.transform;
  node.style.opacity = String(first.opacity);
  raf = requestAnimationFrame(tick);
  return cancel;
}

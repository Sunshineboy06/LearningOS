/**
 * Desktop route transition: the Android PageStack kinetic page-in was designed for a full-width
 * phone swipe. On a desktop content pane it read as a 48px jolt with a blurry 0.976 scale, so the
 * desktop variant keeps only a restrained directional cue + fade: 14px / 260ms for main spaces,
 * 10px / 220ms for same-space tabs, no scale and no start delay.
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
  if (params.secondary) return { dx: 10, dy: 0, duration: 220, delay: 0 };
  if (params.direction !== 0) return { dx: params.direction * 14, dy: 0, duration: 260, delay: 0 };
  return { dx: 0, dy: 6, duration: 220, delay: 0 };
}

export function kineticPageFrame(progress: number, config: KineticPageConfig): KineticPageFrame {
  const p = Math.max(0, Math.min(1, progress));
  const t = fluidSilkEase(p);
  const u = 1 - t;
  const opacity = Number(Math.min(1, Math.pow(t, 0.72) * 1.15).toFixed(3));
  const tx = Number((config.dx * u).toFixed(2));
  const ty = Number((config.dy * u).toFixed(2));
  return {
    opacity,
    transform: `translate3d(${tx}px, ${ty}px, 0)`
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
    willChange: node.style.willChange
  };
  node.style.willChange = 'transform, opacity';

  let raf = 0;
  let start = 0;
  let cancelled = false;

  const restore = () => {
    node.style.transform = previous.transform;
    node.style.opacity = previous.opacity;
    node.style.willChange = previous.willChange;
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

import { Spring } from 'svelte/motion';

export type MotionSpringTier = 'snappy' | 'smooth' | 'gentle' | 'bouncy';

export interface MotionSpringPreset {
  stiffness: number;
  damping: number;
}

/**
 * Desktop pointer-calibrated springs. They follow the same naming and physical model as the
 * Android presets, but converge in ~150–220ms at both 60Hz and 144Hz so pointer-driven
 * indicators do not lag behind the clicked tab for half a second.
 */
export const MOTION_SPRING_PRESETS: Record<MotionSpringTier, MotionSpringPreset> = {
  snappy: { stiffness: 0.36, damping: 0.84 },
  smooth: { stiffness: 0.3, damping: 0.84 },
  gentle: { stiffness: 0.24, damping: 0.86 },
  bouncy: { stiffness: 0.33, damping: 0.7 }
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createMotionSpring<T>(tier: MotionSpringTier, initial: T): Spring<T> {
  if (prefersReducedMotion()) {
    return new Spring(initial, { stiffness: 1, damping: 1 });
  }
  const preset = MOTION_SPRING_PRESETS[tier];
  return new Spring(initial, { stiffness: preset.stiffness, damping: preset.damping });
}

import { Spring } from 'svelte/motion';

export type MotionSpringTier = 'snappy' | 'smooth' | 'gentle' | 'bouncy';

export interface MotionSpringPreset {
  stiffness: number;
  damping: number;
}

/**
 * Mirrors src/mobile/theme/motion.ts so desktop tab/nav indicators use the exact same
 * physical spring presets as the Android shell.
 */
export const MOTION_SPRING_PRESETS: Record<MotionSpringTier, MotionSpringPreset> = {
  snappy: { stiffness: 0.19, damping: 0.76 },
  smooth: { stiffness: 0.12, damping: 0.8 },
  gentle: { stiffness: 0.1, damping: 0.84 },
  bouncy: { stiffness: 0.2, damping: 0.56 }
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

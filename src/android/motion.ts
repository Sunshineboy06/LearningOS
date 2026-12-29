// Unified Android physical motion presets (Svelte 5 Spring + CSS tokens).
// Single source of truth aligned with .agents/specs/android-eval-standard.md §2.1.
import { Spring } from 'svelte/motion';

export type AndroidMotionTier = 'snappy' | 'smooth' | 'gentle';

export interface AndroidMotionPreset {
  tier: AndroidMotionTier;
  label: string;
  stiffness: number;
  damping: number;
  precision: number;
  durationMs: number;
  easing: string;
  maxOffsetPx: number;
  pressScale?: number;
}

export const ANDROID_MOTION_PRESETS: Record<AndroidMotionTier, AndroidMotionPreset> = {
  snappy: {
    tier: 'snappy',
    label: '干脆反馈',
    stiffness: 0.32,
    damping: 0.82,
    precision: 0.005,
    durationMs: 130,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    maxOffsetPx: 4,
    pressScale: 0.97
  },
  smooth: {
    tier: 'smooth',
    label: '空间过渡',
    stiffness: 0.18,
    damping: 0.84,
    precision: 0.002,
    durationMs: 220,
    easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
    maxOffsetPx: 16
  },
  gentle: {
    tier: 'gentle',
    label: '轻盈入场',
    stiffness: 0.14,
    damping: 0.88,
    precision: 0.002,
    durationMs: 260,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    maxOffsetPx: 10
  }
};

export const ANDROID_EDGE_GUARD_PX = 24;
export const ANDROID_TOUCH_MIN_PX = 44;
export const ANDROID_TOUCH_COMFORT_PX = 48;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getEffectiveDurationMs(tier: AndroidMotionTier, slowMoMultiplier = 1): number {
  if (prefersReducedMotion()) return 80;
  const factor = Number.isFinite(slowMoMultiplier) && slowMoMultiplier > 0 ? slowMoMultiplier : 1;
  return Math.round(ANDROID_MOTION_PRESETS[tier].durationMs * factor);
}

export interface MotionSpringOptions {
  stiffness?: number;
  damping?: number;
  precision?: number;
  slowMoMultiplier?: number;
}

/**
 * Creates a Svelte 5 Spring configured from one of the three locked Android motion presets.
 * Slow-motion multiplier (e.g. 4 for 0.25x playback in the DEV motion lab) scales stiffness
 * smoothly while preserving the damping character.
 */
export function createMotionSpring<T>(
  tier: AndroidMotionTier,
  initialValue: T,
  options: MotionSpringOptions = {}
): Spring<T> {
  const preset = ANDROID_MOTION_PRESETS[tier];
  const reduced = prefersReducedMotion();
  const slow =
    !reduced && options.slowMoMultiplier && options.slowMoMultiplier > 1
      ? options.slowMoMultiplier
      : 1;
  const stiffness = reduced
    ? 1
    : Math.max(0.02, Math.min(1, (options.stiffness ?? preset.stiffness) / slow));
  const damping = reduced ? 1 : Math.max(0.1, Math.min(1, options.damping ?? preset.damping));
  const precision = options.precision ?? preset.precision;
  return new Spring<T>(initialValue, { stiffness, damping, precision });
}

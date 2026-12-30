import { afterEach, describe, expect, it } from 'vitest';
import { installMatchMedia } from './motion.test-helpers';
import { MOTION_SPRING_PRESETS, createMotionSpring } from './spring';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
});

describe('desktop motion spring presets', () => {
  it('uses desktop pointer-calibrated presets that settle quickly without overshoot', () => {
    expect(MOTION_SPRING_PRESETS.snappy).toEqual({ stiffness: 0.36, damping: 0.84 });
    expect(MOTION_SPRING_PRESETS.smooth).toEqual({ stiffness: 0.3, damping: 0.84 });
    expect(MOTION_SPRING_PRESETS.gentle).toEqual({ stiffness: 0.24, damping: 0.86 });
    expect(MOTION_SPRING_PRESETS.bouncy).toEqual({ stiffness: 0.33, damping: 0.7 });
  });

  it('creates springs from the preset and collapses under reduced motion', () => {
    restoreMedia = installMatchMedia(false);
    const spring = createMotionSpring('smooth', 2);
    expect(spring.current).toBe(2);
    expect(spring.stiffness).toBeCloseTo(0.3);
    expect(spring.damping).toBeCloseTo(0.84);

    restoreMedia();
    restoreMedia = installMatchMedia(true);
    const reduced = createMotionSpring('bouncy', 1);
    expect(reduced.stiffness).toBe(1);
    expect(reduced.damping).toBe(1);
  });
});

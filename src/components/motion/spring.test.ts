import { afterEach, describe, expect, it } from 'vitest';
import { installMatchMedia } from './motion.test-helpers';
import { MOTION_SPRING_PRESETS, createMotionSpring } from './spring';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
});

describe('desktop motion spring presets', () => {
  it('matches the Android mobile-shell physical presets', () => {
    expect(MOTION_SPRING_PRESETS.snappy).toEqual({ stiffness: 0.19, damping: 0.76 });
    expect(MOTION_SPRING_PRESETS.smooth).toEqual({ stiffness: 0.12, damping: 0.8 });
    expect(MOTION_SPRING_PRESETS.gentle).toEqual({ stiffness: 0.1, damping: 0.84 });
    expect(MOTION_SPRING_PRESETS.bouncy).toEqual({ stiffness: 0.2, damping: 0.56 });
  });

  it('creates springs from the preset and collapses under reduced motion', () => {
    restoreMedia = installMatchMedia(false);
    const spring = createMotionSpring('smooth', 2);
    expect(spring.current).toBe(2);
    expect(spring.stiffness).toBeCloseTo(0.12);
    expect(spring.damping).toBeCloseTo(0.8);

    restoreMedia();
    restoreMedia = installMatchMedia(true);
    const reduced = createMotionSpring('bouncy', 1);
    expect(reduced.stiffness).toBe(1);
    expect(reduced.damping).toBe(1);
  });
});

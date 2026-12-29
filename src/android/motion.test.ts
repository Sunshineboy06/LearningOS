import { describe, expect, it } from 'vitest';
import {
  ANDROID_EDGE_GUARD_PX,
  ANDROID_MOTION_PRESETS,
  ANDROID_TOUCH_COMFORT_PX,
  ANDROID_TOUCH_MIN_PX,
  createMotionSpring,
  getEffectiveDurationMs
} from './motion';
import { resolveAndroidFormFactor } from './platform';

describe('Android motion presets & form-factor breakpoints', () => {
  it('enforces spec duration and offset bounds across all three presets', () => {
    expect(ANDROID_MOTION_PRESETS.snappy.durationMs).toBeGreaterThanOrEqual(100);
    expect(ANDROID_MOTION_PRESETS.snappy.durationMs).toBeLessThanOrEqual(150);
    expect(ANDROID_MOTION_PRESETS.snappy.pressScale).toBe(0.97);

    expect(ANDROID_MOTION_PRESETS.smooth.durationMs).toBeGreaterThanOrEqual(180);
    expect(ANDROID_MOTION_PRESETS.smooth.durationMs).toBeLessThanOrEqual(260);

    expect(ANDROID_MOTION_PRESETS.gentle.durationMs).toBeGreaterThanOrEqual(220);
    expect(ANDROID_MOTION_PRESETS.gentle.durationMs).toBeLessThanOrEqual(300);
    expect(ANDROID_MOTION_PRESETS.gentle.maxOffsetPx).toBeLessThanOrEqual(12);

    expect(ANDROID_EDGE_GUARD_PX).toBe(24);
    expect(ANDROID_TOUCH_MIN_PX).toBe(44);
    expect(ANDROID_TOUCH_COMFORT_PX).toBe(48);
  });

  it('scales effective duration for slow-motion debugging and creates Svelte springs', () => {
    expect(getEffectiveDurationMs('smooth', 1)).toBe(ANDROID_MOTION_PRESETS.smooth.durationMs);
    expect(getEffectiveDurationMs('smooth', 4)).toBe(ANDROID_MOTION_PRESETS.smooth.durationMs * 4);

    const spring = createMotionSpring('smooth', 0, { slowMoMultiplier: 4 });
    expect(spring.current).toBe(0);
    expect(spring.stiffness).toBeCloseTo(ANDROID_MOTION_PRESETS.smooth.stiffness / 4, 4);
    expect(spring.damping).toBe(ANDROID_MOTION_PRESETS.smooth.damping);
  });

  it('maps viewport width to phone, tablet-portrait, and tablet-landscape breakpoints', () => {
    expect(resolveAndroidFormFactor(390)).toBe('phone');
    expect(resolveAndroidFormFactor(599)).toBe('phone');
    expect(resolveAndroidFormFactor(600)).toBe('tablet-portrait');
    expect(resolveAndroidFormFactor(839)).toBe('tablet-portrait');
    expect(resolveAndroidFormFactor(840)).toBe('tablet-landscape');
    expect(resolveAndroidFormFactor(1280)).toBe('tablet-landscape');
  });
});

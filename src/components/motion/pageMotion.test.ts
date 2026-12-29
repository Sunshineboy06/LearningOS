import { describe, expect, it } from 'vitest';
import { fluidSilkEase, kineticPageConfig, kineticPageFrame } from './pageMotion';

describe('desktop kinetic page transition (mirrors Android PageStack)', () => {
  it('fluidSilkEase starts at 0, ends at 1, and rises monotonically', () => {
    expect(fluidSilkEase(0)).toBe(0);
    expect(fluidSilkEase(1)).toBe(1);
    let previous = 0;
    for (let i = 1; i <= 20; i += 1) {
      const value = fluidSilkEase(i / 20);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  it('uses Android direction-aware offsets and durations', () => {
    expect(kineticPageConfig({ direction: 1, secondary: false })).toEqual({
      dx: 48,
      dy: 0,
      duration: 400,
      delay: 18
    });
    expect(kineticPageConfig({ direction: -1, secondary: false })).toEqual({
      dx: -48,
      dy: 0,
      duration: 400,
      delay: 18
    });
    expect(kineticPageConfig({ direction: 0, secondary: true })).toEqual({
      dx: 42,
      dy: 0,
      duration: 420,
      delay: 18
    });
    expect(kineticPageConfig({ direction: 0, secondary: false })).toEqual({
      dx: 0,
      dy: 16,
      duration: 400,
      delay: 18
    });
    expect(kineticPageConfig({ direction: 1, secondary: false, reduced: true })).toBeNull();
  });

  it('starts faded/scaled with offset and settles to identity', () => {
    const config = kineticPageConfig({ direction: 1, secondary: false })!;
    const start = kineticPageFrame(0, config);
    expect(start.opacity).toBe(0);
    expect(start.transform).toContain('translate3d(48px, 0px, 0)');
    expect(start.transform).toContain('scale(0.976)');

    const end = kineticPageFrame(1, config);
    expect(end.opacity).toBe(1);
    expect(end.transform).toBe('translate3d(0px, 0px, 0) scale(1)');
  });
});

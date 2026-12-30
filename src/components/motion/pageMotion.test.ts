import { describe, expect, it } from 'vitest';
import { fluidSilkEase, kineticPageConfig, kineticPageFrame } from './pageMotion';

describe('desktop route transition', () => {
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

  it('uses subtle desktop offsets and durations', () => {
    expect(kineticPageConfig({ direction: 1, secondary: false })).toEqual({
      dx: 14,
      dy: 0,
      duration: 260,
      delay: 0
    });
    expect(kineticPageConfig({ direction: -1, secondary: false })).toEqual({
      dx: -14,
      dy: 0,
      duration: 260,
      delay: 0
    });
    expect(kineticPageConfig({ direction: 0, secondary: true })).toEqual({
      dx: 10,
      dy: 0,
      duration: 220,
      delay: 0
    });
    expect(kineticPageConfig({ direction: 0, secondary: false })).toEqual({
      dx: 0,
      dy: 6,
      duration: 220,
      delay: 0
    });
    expect(kineticPageConfig({ direction: 1, secondary: false, reduced: true })).toBeNull();
  });

  it('fades and slides without scaling, then settles to identity', () => {
    const config = kineticPageConfig({ direction: 1, secondary: false })!;
    const start = kineticPageFrame(0, config);
    expect(start.opacity).toBe(0);
    expect(start.transform).toBe('translate3d(14px, 0px, 0)');
    expect(start.transform).not.toContain('scale');

    const end = kineticPageFrame(1, config);
    expect(end.opacity).toBe(1);
    expect(end.transform).toBe('translate3d(0px, 0px, 0)');
  });
});

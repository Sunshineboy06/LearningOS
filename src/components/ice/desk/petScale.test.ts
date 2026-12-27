import { describe, expect, it } from 'vitest';
import {
  PET_SCALE_MAX,
  PET_SCALE_MIN,
  formatPetScalePercent,
  nextPetScaleFromWheel,
  normalizePetScale,
  petScaleDeltaFromWheel
} from './petScale';

describe('petScale continuous linear scaling', () => {
  it('computes continuous linear steps without fixed preset snapping', () => {
    expect(petScaleDeltaFromWheel(0)).toBe(0);
    expect(petScaleDeltaFromWheel(-120)).toBeLessThan(0);
    expect(petScaleDeltaFromWheel(120)).toBeGreaterThan(0);

    const grewSmall = nextPetScaleFromWheel(1, -40);
    const grewLarge = nextPetScaleFromWheel(1, -120);
    expect(grewSmall).toBeGreaterThan(1);
    expect(grewLarge).toBeGreaterThan(grewSmall);
    expect(grewLarge).not.toBe(1.25);

    const shrunk = nextPetScaleFromWheel(grewLarge, 120);
    expect(shrunk).toBeCloseTo(1, 3);
  });

  it('clamps continuous values within [0.5, 2.0] and formats percentages', () => {
    expect(normalizePetScale(0.1)).toBe(PET_SCALE_MIN);
    expect(normalizePetScale(5.5)).toBe(PET_SCALE_MAX);
    expect(normalizePetScale(Number.NaN)).toBe(1);
    expect(formatPetScalePercent(1.143)).toBe('114%');
    expect(formatPetScalePercent(0.5)).toBe('50%');
    expect(formatPetScalePercent(2.0)).toBe('200%');
  });
});

export const PET_SCALE_MIN = 0.5;
export const PET_SCALE_MAX = 2.0;
export const PET_SCALE_DEFAULT = 1.0;
export const PET_SCALE_STEP = 0.01;

/** Clamps any scale value into the continuous supported pet range [0.5, 2.0]. */
export function normalizePetScale(scale: number): number {
  const clamped = Math.min(PET_SCALE_MAX, Math.max(PET_SCALE_MIN, Number.isFinite(scale) ? scale : PET_SCALE_DEFAULT));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Converts a Ctrl+wheel delta into a continuous linear scale delta.
 * Negative deltaY (scroll up) grows the pet; positive deltaY (scroll down) shrinks it.
 */
export function petScaleDeltaFromWheel(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const unit = deltaMode === 1 ? 40 : deltaMode === 2 ? 800 : 1;
  const magnitude = Math.min(0.12, Math.max(0.005, Math.abs(deltaY) * unit * 0.00045));
  return Math.sign(deltaY) * magnitude;
}

export function nextPetScaleFromWheel(current: number, deltaY: number, deltaMode = 0): number {
  return normalizePetScale(normalizePetScale(current) - petScaleDeltaFromWheel(deltaY, deltaMode));
}

export function formatPetScalePercent(scale: number): string {
  return `${Math.round(normalizePetScale(scale) * 100)}%`;
}

// Geometry for the Android liquid-glass scroll slider. Kept pure so layout math is easy to test.

export type ScrollSliderOrientation = 'vertical' | 'horizontal';

export interface ScrollSliderMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}

export interface ScrollSliderRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export interface ScrollSliderViewport {
  width: number;
  height: number;
}

export interface ScrollSliderGeometry {
  orientation: ScrollSliderOrientation;
  x: number;
  y: number;
  /** Thumb length along the scroll axis, always short and capsule-shaped. */
  length: number;
  thickness: number;
  /** 0 at the start, 1 at the end. */
  progress: number;
}

export const SCROLL_SLIDER_THICKNESS = 12;
export const SCROLL_SLIDER_MIN_LENGTH = 36;
export const SCROLL_SLIDER_MAX_LENGTH = 64;

const EDGE_INSET = 4;
const MIN_TRACK = 24;
const MIN_SCROLL_DELTA = 1;

function clamp(min: number, max: number, value: number): number {
  return Math.max(min, Math.min(max, value));
}

function overlapsViewport(rect: ScrollSliderRect, viewport: ScrollSliderViewport): boolean {
  return (
    rect.bottom > 0 &&
    rect.top < viewport.height &&
    rect.right > 0 &&
    rect.left < viewport.width
  );
}

function thumbLength(track: number, visible: number, total: number): number {
  const ratio = visible / Math.max(total, 1);
  const wanted = Math.round(track * ratio);
  return Math.min(track, Math.max(SCROLL_SLIDER_MIN_LENGTH, Math.min(SCROLL_SLIDER_MAX_LENGTH, wanted)));
}

export function computeScrollSliderGeometry(
  orientation: ScrollSliderOrientation,
  metrics: ScrollSliderMetrics,
  rect: ScrollSliderRect,
  viewport: ScrollSliderViewport
): ScrollSliderGeometry | null {
  if (viewport.width <= 0 || viewport.height <= 0) return null;
  if (!overlapsViewport(rect, viewport)) return null;

  if (orientation === 'vertical') {
    const maxScroll = metrics.scrollHeight - metrics.clientHeight;
    if (!(maxScroll > MIN_SCROLL_DELTA)) return null;
    const top = Math.max(rect.top, 0) + EDGE_INSET;
    const bottom = Math.min(rect.bottom, viewport.height) - EDGE_INSET;
    const track = bottom - top;
    if (track < MIN_TRACK) return null;
    const length = thumbLength(track, metrics.clientHeight, metrics.scrollHeight);
    const progress = clamp(0, 1, metrics.scrollTop / maxScroll);
    const x = Math.round(Math.min(rect.right, viewport.width) - EDGE_INSET - SCROLL_SLIDER_THICKNESS);
    if (x < 0 || x + SCROLL_SLIDER_THICKNESS > viewport.width) return null;
    const y = Math.round(top + progress * (track - length));
    return { orientation, x, y, length, thickness: SCROLL_SLIDER_THICKNESS, progress };
  }

  const maxScroll = metrics.scrollWidth - metrics.clientWidth;
  if (!(maxScroll > MIN_SCROLL_DELTA)) return null;
  const left = Math.max(rect.left, 0) + EDGE_INSET;
  const right = Math.min(rect.right, viewport.width) - EDGE_INSET;
  const track = right - left;
  if (track < MIN_TRACK) return null;
  const length = thumbLength(track, metrics.clientWidth, metrics.scrollWidth);
  const progress = clamp(0, 1, metrics.scrollLeft / maxScroll);
  const y = Math.round(Math.min(rect.bottom, viewport.height) - EDGE_INSET - SCROLL_SLIDER_THICKNESS);
  if (y < 0 || y + SCROLL_SLIDER_THICKNESS > viewport.height) return null;
  const x = Math.round(left + progress * (track - length));
  return { orientation, x, y, length, thickness: SCROLL_SLIDER_THICKNESS, progress };
}

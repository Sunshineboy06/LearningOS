// The first four rows contain a breathing loop with one blink. The last two
// rows are a single sleepy nod, never the default resting expression.
const BREATH = 48;
const ALERT = 16 * BREATH;
const CADENCE = [110, 135, 90, 100];

export function idleFrame(step: number) {
  const offset = step % (ALERT + 24);
  if (offset >= ALERT) return { index: BREATH + offset - ALERT, delay: 80 };
  const index = offset % BREATH;
  const blink = index >= 20 && index <= 25;
  return { index, delay: blink ? 40 : CADENCE[Math.floor(offset / BREATH) % CADENCE.length] };
}

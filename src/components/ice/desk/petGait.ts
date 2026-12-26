/** The two facing directions share the same foot contacts at 0 and 18. */
export const STRIDE = 36;
const HALF = STRIDE / 2;
const COAST_MS = 85;
// Last atlas row: left three-quarter, front, right three-quarter.
const FRONT = STRIDE * 2 + 1;
const TURN_MS = 50;

export class PetGait {
  left = false;
  phase = HALF;
  private facing = 0;
  private nextPivot = 0;
  get frame(): number {
    if (Math.abs(this.facing) < 2) return FRONT + this.facing;
    return (this.facing < 0 ? STRIDE : 0) + Math.round(this.phase) % STRIDE;
  }
  private distanceX = 0;
  private lastMove = -Infinity;
  private lastPaint = 0;
  private speed = 0;
  private cadence = 0;
  private landing: { time: number; from: number; to: number } | null = null;

  /** Logical distances only. Window events may arrive in bursts between repaints. */
  move(dx: number, dy: number, now: number) {
    this.distanceX = Math.max(-6, Math.min(6, this.distanceX + dx));
    if (Math.abs(this.distanceX) >= 4) {
      this.left = this.distanceX < 0;
      this.distanceX = 0;
    }
    const dt = now - this.lastMove;
    if (dt > 260) {
      this.phase = HALF;
      this.facing = 0;
      this.nextPivot = now;
      this.lastPaint = now;
      this.speed = .14;
      this.cadence = 0;
    } else {
      const weight = 1 - Math.exp(-dt / 75);
      this.speed += weight * (Math.min(.8, Math.hypot(dx, dy) / Math.max(1, dt)) - this.speed);
    }
    this.lastMove = now;
    this.landing = null;
  }

  /** Frames advance on the display clock, independently of native event frequency. */
  tick(now: number): number | null {
    const elapsed = now - this.lastMove;
    if (elapsed >= 260) return null;
    const direction = this.left ? -1 : 1;
    if (elapsed >= 200) {
      this.facing = direction;
    } else if (now >= this.nextPivot && this.facing !== direction * 2) {
      this.facing += direction;
      this.nextPivot = now + TURN_MS;
    }
    const dt = Math.min(48, Math.max(0, now - this.lastPaint));
    this.lastPaint = now;
    if (elapsed <= COAST_MS) {
      const rate = .055 + .032 * (1 - Math.exp(-this.speed / .26));
      this.cadence += (rate - this.cadence) * (1 - Math.exp(-dt / 55));
      this.phase += dt * this.cadence;
    } else {
      // Finish the airborne step before returning to the quarter pose.
      const { from, to, time } = this.landing ??= {
        from: this.phase, to: Math.ceil(this.phase / HALF) * HALF, time: this.lastMove + COAST_MS
      };
      const u = Math.min(1, (now - time) / 105);
      this.phase = from + (to - from) * u * (2 - u);
      this.cadence *= Math.exp(-dt / 60);
    }
    return this.phase;
  }
}

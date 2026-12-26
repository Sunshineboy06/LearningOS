import { describe, expect, it } from 'vitest';
import { PetGait } from './petGait';

describe('Ice stride timing', () => {
  function travel(interval: number, speed = .18) {
    const gait = new PetGait();
    gait.move(6, 0, 0);
    for (let t = 8; t <= 800; t += 8) {
      if (t % interval === 0) gait.move(speed * interval, 0, t);
      gait.tick(t);
    }
    return gait;
  }
  it('continues between position events and ramps up without snapping', () => {
    const gait = new PetGait();
    gait.move(15, 0, 0);
    const a = gait.tick(16)!;
    const b = gait.tick(48)!;
    const c = gait.tick(80)!;
    expect(b).toBeGreaterThan(a);
    expect(c - b).toBeGreaterThan(b - a);
  });
  it('keeps cadence independent of coalescing and responds to speed', () => {
    expect(Math.abs(travel(8).phase - travel(40).phase)).toBeLessThan(2);
    expect(travel(16, .4).phase).toBeGreaterThan(travel(16, .05).phase);
  });
  it('keeps a running cadence even on slow drags and lands without reversing', () => {
    const gait = travel(16, .05);
    expect(gait.phase - 18).toBeGreaterThan(36);
    let phase = gait.phase;
    for (let t = 816; t < 1000; t += 16) {
      expect(gait.tick(t)).toBeGreaterThanOrEqual(phase);
      phase = gait.phase;
    }
    expect(phase % 18).toBeCloseTo(0);
  });
  it('keeps phase on turns and decelerates to a stop', () => {
    const gait = travel(16);
    const p = gait.phase;
    gait.move(-12, 1, 801);
    expect(gait.left).toBe(true);
    expect(gait.phase).toBe(p);
    for (let t = 817; t < 1120; t += 16) gait.tick(t);
    expect(gait.tick(1120)).toBeNull();
  });
});

describe('side profiles and pivot frames', () => {
  it.each([1, -1])('turns to the profile before striding and back on landing (%i)', (sign) => {
    const g = new PetGait();
    const quarter = 73 + sign;
    g.move(12 * sign, 0, 0);
    g.tick(0);
    expect(g.frame).toBe(quarter);
    for (let t = 16; t <= 400; t += 16) {
      g.move(5 * sign, 0, t);
      g.tick(t);
      if (t >= 80) expect(Math.floor(g.frame / 36)).toBe(sign === 1 ? 0 : 1);
    }
    g.tick(615);
    expect(g.frame).toBe(quarter);
    expect(g.tick(680)).toBeNull();
  });
  it('passes through both three-quarter poses when reversing', () => {
    const g = new PetGait();
    const seen = new Set<number>();
    for (let t = 0; t < 600; t += 10) {
      g.move(t < 200 ? 10 : -10, 0, t);
      g.tick(t);
      if (t >= 200 && g.frame >= 72) seen.add(g.frame);
    }
    expect([...seen]).toEqual([74, 73, 72]);
    expect(Math.floor(g.frame / 36)).toBe(1);
  });
});

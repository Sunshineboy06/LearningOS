import { describe, expect, it } from 'vitest';
import { idleFrame } from './petIdle';

describe('Cloud Ice resting expression', () => {
  it('opens with bright eyes, with one short blink per breath cycle', () => {
    let elapsed = 0;
    for (let i = 0; i < 16; i++) {
      let blink = 0;
      for (let frame = 0; frame < 48; frame++) {
        const pose = idleFrame(i * 48 + frame);
        expect(pose.index).toBe(frame);
        elapsed += pose.delay;
        if (frame >= 20 && frame <= 25) blink += pose.delay;
      }
      expect(blink).toBeLessThanOrEqual(250);
    }
    expect(elapsed).toBeGreaterThan(70000);
    expect(elapsed).toBeLessThan(85000);
  });
  it('plays the slow nod once and returns to the open frame', () => {
    for (let i = 0; i < 24; i++) {
      expect(idleFrame(768 + i).index).toBe(48 + i);
    }
    expect(idleFrame(792)).toEqual(idleFrame(0));
  });
});

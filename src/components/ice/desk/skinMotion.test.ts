import { expect, it, vi } from 'vitest';
import { usesPortrait, readingBeat, bearPose, pose, relaxedArm, paintSkin, type SkinRig } from './skinMotion';

it('blinks briefly and returns to open eyes', () => {
  expect(pose('idle',22,false).closed).toBe(1);
  expect(pose('idle',26,false).closed).toBe(0);
});
it('lands the jump and suppresses travel and speech movement with reduced motion', () => {
  expect(pose('jump',8,false).rise).toBeGreaterThan(12);
  expect(pose('jump',17,false).rise).toBeCloseTo(0);
  for (const motion of ['jump','talk','idle','read','celebrate','think','nod','question','eye','listen','walk']) {
    expect(pose(motion,12,true)).toEqual(pose(motion,0,true));
  }
});
it('distinguishes speech, reading and thinking', () => {
  expect(pose('talk',2,false).mouth).not.toBe(pose('talk',0,false).mouth);
  expect(pose('read',2,false).read).toBe(true);
  expect(pose('think',2,false).think).toBe(true);
});


it('lets the forearms fall beside the hips with a slight inward turn', () => {
  for (let f = 0; f < 48; f++) {
    for (const side of [-1,1]) {
      const { angle, bend, shoulder } = relaxedArm(f*Math.PI/24,side);
      const palm = shoulder - 22*Math.sin(angle) - 24*Math.sin(angle+bend);
      expect(palm).toBeGreaterThan(34);
      expect(palm).toBeLessThan(42);
      expect(angle+bend).toBeGreaterThan(0);
      expect(angle+bend).toBeLessThan(.15);
    }
  }
});


it('uses the cloud idle atlas until it is time to wave', () => {
  expect(['idle','eye','hello'].map(m => usesPortrait(m,'cloud'))).toEqual([false,false,true]);
  for (const skin of ['bear','penguin','sakura','space'] as const)
    expect(['idle','eye','hello'].every(m => usesPortrait(m,skin))).toBe(true);
});

it('keeps reading stationary in reduced motion and curls the page before returning to the first line', () => {
  expect(readingBeat(60,true)).toEqual(readingBeat(0,true));
  expect(readingBeat(60,false).turn).toBeGreaterThan(0);
  expect(readingBeat(71,false).turn).toBe(1);
  expect(readingBeat(71,false).gaze).toBeCloseTo(readingBeat(0,false).gaze);
});

it('chooses distinct bear gestures instead of generic sleeves', () => {
  expect(['listen','think','talk','question','jump','signature'].map(bearPose)).toEqual([0,1,2,3,4,5]);
});

it('animates the signature action for every procedural outfit and holds still in reduced motion', () => {
  vi.stubGlobal('Path2D', class {
    rect() {}
    moveTo() {}
    ellipse() {}
    addPath() {}
  });
  const rig = new Proxy({}, { get: () => ({ naturalWidth: 1254 }) }) as unknown as SkinRig;
  const draw = (skin: 'bear' | 'penguin' | 'sakura' | 'space', frame: number, reduced = false) => {
    const calls: unknown[][] = [];
    const ctx = new Proxy({}, {
      get: (_, key) => (...args: unknown[]) => {
        calls.push([key, ...args]);
        if (key === 'createRadialGradient' || key === 'createLinearGradient') return { addColorStop() {} };
      }
    }) as unknown as CanvasRenderingContext2D;
    paintSkin(ctx, rig, skin, 'signature', frame, reduced);
    return calls;
  };
  try {
    for (const skin of ['bear', 'penguin', 'sakura', 'space'] as const) {
      expect(draw(skin, 20)).not.toEqual(draw(skin, 45));
      expect(draw(skin, 20, true)).toEqual(draw(skin, 45, true));
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it('returns between lines without teleporting and lets the page settle on all four books', () => {
  for (let slot = 0; slot < 4; slot++) {
    const beats = Array.from({ length: 72 }, (_, i) => readingBeat(i, false, slot));
    expect(beats[0].gaze).toBeLessThan(0);
    expect(beats[18].gaze).toBeGreaterThan(1);
    expect(beats[28].gaze).toBeLessThan(-1);
    for (let i = 1; i < beats.length; i++) {
      expect(Math.abs(beats[i].gaze - beats[i-1].gaze)).toBeLessThan(1.7);
      expect(beats[i].turn).toBeGreaterThanOrEqual(beats[i-1].turn);
    }
    expect(beats[71].lift).toBeCloseTo(beats[0].lift);
    expect(beats[71].tilt).toBeCloseTo(beats[0].tilt);
    expect(Math.max(...beats.map(b => b.lift))).toBeGreaterThan(1);
    expect(readingBeat(53,true,slot)).toEqual(readingBeat(0,true,slot));
  }
});

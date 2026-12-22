import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clampIceOrbTop,
  defaultIceOrbPosition,
  ICE_ORB_SIZE,
  loadIceHostExpanded,
  loadIceOrbPosition,
  saveIceHostExpanded,
  saveIceOrbPosition
} from '../../companionPref';
import { hasCompanionToggle, registerCompanionToggle } from '../../companionHotkey';

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('Ice host orb preferences', () => {
  it('clamps the orb top inside the viewport and falls back safely', () => {
    expect(clampIceOrbTop(-40, 800)).toBe(12);
    expect(clampIceOrbTop(2000, 800)).toBe(800 - ICE_ORB_SIZE - 12);
    expect(clampIceOrbTop(240, 800)).toBe(240);
    const fallback = clampIceOrbTop(Number.NaN, 800);
    expect(fallback).toBeGreaterThanOrEqual(12);
    expect(fallback).toBeLessThanOrEqual(800 - ICE_ORB_SIZE - 12);
    expect(clampIceOrbTop(Number.NaN, 0)).toBeGreaterThan(0);
    expect(defaultIceOrbPosition(800)).toEqual({ side: 'right', top: fallback });
  });

  it('remembers side and top across sessions; rejects malformed storage', () => {
    expect(loadIceOrbPosition()).toBeNull();
    saveIceOrbPosition({ side: 'left', top: 321.4 });
    expect(loadIceOrbPosition()).toEqual({ side: 'left', top: 321 });

    saveIceOrbPosition({ side: 'right', top: 12 });
    expect(loadIceOrbPosition()).toEqual({ side: 'right', top: 12 });

    localStorage.setItem('lo.iceHost.orbPos.v1', '{not json');
    expect(loadIceOrbPosition()).toBeNull();
    localStorage.setItem('lo.iceHost.orbPos.v1', JSON.stringify({ side: 'top', top: 20 }));
    expect(loadIceOrbPosition()).toBeNull();
    localStorage.setItem('lo.iceHost.orbPos.v1', JSON.stringify({ side: 'left', top: '20' }));
    expect(loadIceOrbPosition()).toBeNull();
  });

  it('remembers the expanded-panel preference (default collapsed)', () => {
    expect(loadIceHostExpanded()).toBe(false);
    saveIceHostExpanded(true);
    expect(loadIceHostExpanded()).toBe(true);
    saveIceHostExpanded(false);
    expect(loadIceHostExpanded()).toBe(false);
  });

  it('reports whether the current page registered a companion toggle', () => {
    // Other test files may leave no toggles; this file starts from an empty registry.
    const before = hasCompanionToggle();
    const off = registerCompanionToggle(() => undefined);
    expect(hasCompanionToggle()).toBe(true);
    off();
    expect(hasCompanionToggle()).toBe(before);
  });
});

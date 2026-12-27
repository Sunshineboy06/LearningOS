import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadIceHostExpanded, saveIceHostExpanded } from '../../companionPref';
import { hasCompanionToggle, registerCompanionToggle } from '../../companionHotkey';

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('Ice host panel preferences', () => {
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

import { describe, expect, it } from 'vitest';
import { isCompanionShortcut, openCompanion, registerCompanionToggle, toggleCompanion } from './companionHotkey';

const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

describe('companion hotkey', () => {
  it('matches Ctrl+J and Cmd+J only', () => {
    expect(isCompanionShortcut(key({ key: 'j', ctrlKey: true }))).toBe(true);
    expect(isCompanionShortcut(key({ key: 'J', metaKey: true }))).toBe(true);
    expect(isCompanionShortcut(key({ key: 'j' }))).toBe(false);
    expect(isCompanionShortcut(key({ key: 'j', ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isCompanionShortcut(key({ key: 'j', ctrlKey: true, altKey: true }))).toBe(false);
    expect(isCompanionShortcut(key({ key: 'k', ctrlKey: true }))).toBe(false);
  });

  it('toggles the most recently registered page and reports when none is registered', () => {
    expect(toggleCompanion()).toBe(false);
    const calls: string[] = [];
    const offA = registerCompanionToggle(() => void calls.push('a'));
    const offB = registerCompanionToggle(() => void calls.push('b'));
    expect(toggleCompanion()).toBe(true);
    offB();
    expect(toggleCompanion()).toBe(true);
    offA();
    expect(toggleCompanion()).toBe(false);
    expect(calls).toEqual(['b', 'a']);
  });

  it('openCompanion opens a closed panel and keeps an open one open', () => {
    expect(openCompanion()).toBe(false);
    let open = false;
    const off = registerCompanionToggle(() => (open = !open));
    expect(openCompanion()).toBe(true);
    expect(open).toBe(true);
    expect(openCompanion()).toBe(true);
    expect(open).toBe(true);
    off();
  });
});

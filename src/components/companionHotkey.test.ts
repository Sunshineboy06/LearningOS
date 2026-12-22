import { describe, expect, it } from 'vitest';
import {
  closeCompanion,
  ICE_WORKING_EVENT,
  isCompanionPanelOpen,
  isCompanionShortcut,
  isIceWorking,
  openCompanion,
  registerCompanionPanel,
  registerCompanionToggle,
  setIceWorking,
  toggleCompanion
} from './companionHotkey';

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

  it('exposes the page companion controller and broadcasts Ice working state', () => {
    expect(isCompanionPanelOpen()).toBe(false);
    expect(closeCompanion()).toBe(false);
    let open = false;
    const off = registerCompanionPanel({
      isOpen: () => open,
      setOpen: (next) => (open = next)
    });
    open = true;
    expect(isCompanionPanelOpen()).toBe(true);
    expect(closeCompanion()).toBe(true);
    expect(open).toBe(false);
    expect(closeCompanion()).toBe(false);
    off();
    expect(isCompanionPanelOpen()).toBe(false);

    const workingEvents: boolean[] = [];
    const listener = (event: Event) => workingEvents.push((event as CustomEvent<{ active: boolean }>).detail.active);
    window.addEventListener(ICE_WORKING_EVENT, listener);
    setIceWorking(true);
    expect(isIceWorking()).toBe(true);
    setIceWorking(false);
    expect(isIceWorking()).toBe(false);
    window.removeEventListener(ICE_WORKING_EVENT, listener);
    expect(workingEvents).toEqual([true, false]);
  });
});

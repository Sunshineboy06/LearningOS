import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  dismissCompanionHint,
  isCompanionEnabled,
  isCompanionHintDismissed,
  loadCompanionSidebarOpen,
  readerChatDefaultOpen,
  saveCompanionSidebarOpen,
  setCompanionEnabled
} from './companionPref';

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('companion default switch (M1)', () => {
  it('is on when the user has no explicit preference, for new and upgraded users', () => {
    expect(isCompanionEnabled()).toBe(true);
    expect(readerChatDefaultOpen()).toBe(true);
    expect(loadCompanionSidebarOpen('lesson')).toBe(true);
    expect(loadCompanionSidebarOpen('exam')).toBe(true);
  });

  it('preserves explicit collapsed sidebars even when the shared switch is on or off', () => {
    saveCompanionSidebarOpen('lesson', false);
    saveCompanionSidebarOpen('exam', true);
    expect(loadCompanionSidebarOpen('lesson')).toBe(false);
    expect(loadCompanionSidebarOpen('exam')).toBe(true);
    setCompanionEnabled(false);
    expect(isCompanionEnabled()).toBe(false);
    expect(loadCompanionSidebarOpen('lesson')).toBe(false);
    expect(loadCompanionSidebarOpen('exam')).toBe(true);
    setCompanionEnabled(true);
    expect(loadCompanionSidebarOpen('lesson')).toBe(false);
    expect(loadCompanionSidebarOpen('exam')).toBe(true);
  });

  it('turns default-open off without touching explicit choices and remembers dismissed hints', () => {
    setCompanionEnabled(false);
    expect(readerChatDefaultOpen()).toBe(false);
    localStorage.removeItem('lo.companion.lessonOpen');
    expect(loadCompanionSidebarOpen('lesson')).toBe(false);
    saveCompanionSidebarOpen('lesson', true);
    expect(loadCompanionSidebarOpen('lesson')).toBe(true);
    expect(isCompanionHintDismissed('after:m1')).toBe(false);
    dismissCompanionHint('after:m1');
    expect(isCompanionHintDismissed('after:m1')).toBe(true);
    dismissCompanionHint('after:m2');
    expect(isCompanionHintDismissed('after:m1')).toBe(true);
    expect(isCompanionHintDismissed('after:m2')).toBe(true);
  });
});

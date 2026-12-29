import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  TOUR_STATE_KEY,
  autoPageTourForRoute,
  isTourSeen,
  markHomeTourSeen,
  markTourSeen,
  readTourProgress,
  resetTourProgress,
  shouldAutoHomeTour
} from './tour-state';
import { SUBVIEW_ENTER_EVENT, announceSubview } from './tour-events';

afterEach(() => {
  localStorage.clear();
});

describe('tour progress', () => {
  it('shows the home feature tour once per app version', () => {
    expect(shouldAutoHomeTour('319.0.7')).toBe(true);
    markHomeTourSeen('319.0.7');
    expect(shouldAutoHomeTour('319.0.7')).toBe(false);
    expect(shouldAutoHomeTour('319.0.8')).toBe(true);
  });

  it('records page tours independently and ignores malformed storage', () => {
    expect(isTourSeen('reader')).toBe(false);
    markTourSeen('reader');
    expect(isTourSeen('reader')).toBe(true);
    expect(isTourSeen('reading')).toBe(false);
    expect(readTourProgress().seen.reader).toEqual(expect.any(Number));

    localStorage.setItem(TOUR_STATE_KEY, '{bad json');
    expect(isTourSeen('reader')).toBe(false);
    expect(shouldAutoHomeTour('319.0.7')).toBe(true);
  });

  it('resets all tour progress for replay', () => {
    markHomeTourSeen('319.0.7');
    markTourSeen('reading');
    resetTourProgress();
    expect(shouldAutoHomeTour('319.0.7')).toBe(true);
    expect(isTourSeen('reading')).toBe(false);
  });
});

describe('nested screen announcements', () => {
  it('dispatches the entered nested tour id so the app can queue it', () => {
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ id: string }>).detail.id);
    };
    window.addEventListener(SUBVIEW_ENTER_EVENT, listener);
    announceSubview('examPlan');
    announceSubview('settingsAi');
    window.removeEventListener(SUBVIEW_ENTER_EVENT, listener);
    expect(received).toEqual(['examPlan', 'settingsAi']);
  });
});

describe('manual-only tours', () => {
  it('App never queues automatic tours and only opens them on request', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/App.svelte'), 'utf8');
    expect(source).not.toMatch(/queueSubviewTour|schedulePendingSubviews|runPendingSubviews/);
    expect(source).not.toMatch(/autoPageTourForRoute|shouldAutoHomeTour/);
    expect(source).not.toContain('SUBVIEW_ENTER_EVENT');
    expect(source).toContain('TOUR_OPEN_EVENT');
    expect(source).toContain("openTour('home')");
  });

  it('keeps the settings AI advanced section collapsed by default', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/views/SettingsView.svelte'), 'utf8');
    expect(source).toContain('let advancedOpen = $state(false);');
    expect(source).toContain('bind:open={advancedOpen}');
    // Only deep links into advanced AI sections may expand it; ordinary visits keep it folded.
    expect(source.match(/advancedOpen\s*=\s*true/g)).toHaveLength(1);
    expect(source).toMatch(
      /if \(ADVANCED_AI_SECTIONS\.has\(group\) \|\| \(focusSection && ADVANCED_AI_SECTIONS\.has\(focusSection\)\)\) \{\s*advancedOpen = true;\s*\}/
    );
  });
});

describe('auto page tour mapping', () => {
  it('maps every main route to its owning page tour', () => {
    expect(autoPageTourForRoute({ name: 'today' })).toBeNull();
    expect(autoPageTourForRoute({ name: 'reading' })).toBe('reading');
    expect(autoPageTourForRoute({ name: 'read' })).toBe('reader');
    expect(autoPageTourForRoute({ name: 'spaces' })).toBe('spaces');
    expect(autoPageTourForRoute({ name: 'space-detail' })).toBe('spaceDetail');
    expect(autoPageTourForRoute({ name: 'lesson' })).toBe('lesson');
    expect(autoPageTourForRoute({ name: 'english' })).toBe('english');
    expect(autoPageTourForRoute({ name: 'review', tab: 'cards' })).toBe('flashcards');
    expect(autoPageTourForRoute({ name: 'review', tab: 'learn' })).toBe('vocab');
    expect(autoPageTourForRoute({ name: 'words' })).toBe('words');
    expect(autoPageTourForRoute({ name: 'exam' })).toBe('exam');
    expect(autoPageTourForRoute({ name: 'footprints' })).toBe('footprints');
    expect(autoPageTourForRoute({ name: 'search' })).toBe('search');
    expect(autoPageTourForRoute({ name: 'settings' })).toBe('settings');
    expect(autoPageTourForRoute({ name: 'notifications' })).toBe('notifications');
    expect(autoPageTourForRoute({ name: 'convert' })).toBe('convert');
    expect(autoPageTourForRoute({ name: 'import' })).toBe('import');
  });
});

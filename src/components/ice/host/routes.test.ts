import { describe, expect, it } from 'vitest';
import {
  appRouteSection,
  appRouteToHash,
  canonicalAppHash,
  icePageForRoute,
  isEnglishCoachRoute,
  isEnglishReadingRoute,
  isMainAppRoute,
  parseAppHash,
  readerSourceLabel,
  routeToAppPathOnly,
  titleForAppRoute,
  type AppRoute
} from './routes';

describe('independent reading space routes', () => {
  it('parses #/reading with optional section tabs and shelf folders', () => {
    expect(parseAppHash('#/reading')).toEqual({ name: 'reading' });
    expect(parseAppHash('#/reading?tab=shelf')).toEqual({ name: 'reading', tab: 'shelf' });
    expect(parseAppHash('#/reading?tab=discover')).toEqual({ name: 'reading', tab: 'discover' });
    expect(parseAppHash('#/reading?tab=import')).toEqual({ name: 'reading', tab: 'import' });
    expect(parseAppHash('#/reading?tab=daily')).toEqual({ name: 'reading', tab: 'daily' });
    expect(parseAppHash('#/reading?tab=shelf&folder=english')).toEqual({
      name: 'reading',
      tab: 'shelf',
      folder: 'english'
    });
    expect(parseAppHash('#/reading?folder=course')).toEqual({
      name: 'reading',
      tab: 'shelf',
      folder: 'course'
    });
    // Unknown tabs/folders fall back instead of inventing a route.
    expect(parseAppHash('#/reading?tab=unknown')).toEqual({ name: 'reading' });
    expect(parseAppHash('#/reading?tab=shelf&folder=bad%20folder')).toEqual({
      name: 'reading',
      tab: 'shelf'
    });
  });

  it('moves legacy English reading links into the reading shelf English folder', () => {
    expect(parseAppHash('#/english?tab=read')).toEqual({
      name: 'reading',
      tab: 'shelf',
      folder: 'english'
    });
    expect(parseAppHash('#/english')).toEqual({ name: 'english' });
    expect(parseAppHash('#/english?tab=writing')).toEqual({ name: 'english', tab: 'writing' });
    expect(parseAppHash('#/english?from=read')).toEqual({ name: 'english' });
  });

  it('canonicalises legacy bookshelf links and keeps the full discover page at #/sites', () => {
    expect(parseAppHash('#/library')).toEqual({ name: 'reading' });
    expect(parseAppHash('#/library?tab=import')).toEqual({ name: 'reading', tab: 'import' });
    expect(parseAppHash('#/library?tab=read')).toEqual({
      name: 'reading',
      tab: 'shelf',
      folder: 'english'
    });
    expect(parseAppHash('#/sites')).toEqual({ name: 'sites' });
    expect(canonicalAppHash('#/library')).toBe('#/reading');
    expect(canonicalAppHash('#/library?tab=shelf')).toBe('#/reading?tab=shelf');
    expect(canonicalAppHash('#/library?tab=read')).toBe('#/reading?tab=shelf&folder=english');
    expect(canonicalAppHash('#/english?tab=read')).toBe('#/reading?tab=shelf&folder=english');
    expect(canonicalAppHash('#/sites')).toBe('#/sites');
    // The existing analytics rewrite still runs through the wrapper.
    expect(canonicalAppHash('#/analytics')).toBe('#/footprints?tab=stats');
    expect(canonicalAppHash('#/reading?tab=shelf&folder=english')).toBe(
      '#/reading?tab=shelf&folder=english'
    );
  });

  it('builds hashes and path-only keys for the new routes', () => {
    expect(appRouteToHash({ name: 'reading' })).toBe('/reading');
    expect(appRouteToHash({ name: 'reading', tab: 'daily' })).toBe('/reading?tab=daily');
    expect(appRouteToHash({ name: 'reading', tab: 'shelf', folder: 'english' })).toBe(
      '/reading?tab=shelf&folder=english'
    );
    expect(appRouteToHash({ name: 'reading', folder: 'course' })).toBe(
      '/reading?tab=shelf&folder=course'
    );
    expect(appRouteToHash({ name: 'english', tab: 'writing' })).toBe('/english?tab=writing');
    expect(appRouteToHash({ name: 'english' })).toBe('/english');
    expect(appRouteToHash({ name: 'library' })).toBe('/reading');
    expect(appRouteToHash({ name: 'sites' })).toBe('/sites');
    expect(appRouteToHash({ name: 'lesson', id: 'l 1' })).toBe('/lessons/l%201');
    expect(routeToAppPathOnly({ name: 'reading', tab: 'shelf', folder: 'english' })).toBe('/reading');
    expect(routeToAppPathOnly({ name: 'english' })).toBe('/english');
    expect(routeToAppPathOnly({ name: 'lesson', id: 'l1' })).toBe('/lessons/l1');
  });

  it('round-trips app routes through parse and hash', () => {
    const routes: AppRoute[] = [
      { name: 'today' },
      { name: 'reading' },
      { name: 'reading', tab: 'shelf' },
      { name: 'reading', tab: 'shelf', folder: 'english' },
      { name: 'reading', tab: 'shelf', folder: 'f-1234' },
      { name: 'reading', tab: 'discover' },
      { name: 'english', tab: 'translate' },
      { name: 'english' },
      { name: 'lesson', id: 'lesson-1' },
      { name: 'read', id: 'article 1', page: 3 },
      { name: 'space-detail', id: 'space-1', tab: 'notes' },
      { name: 'exam', id: 'plan-1' },
      { name: 'review', tab: 'cards', spaceId: 'space-1' },
      { name: 'settings', focus: 'ai' }
    ];
    for (const route of routes) {
      expect(parseAppHash(`#${appRouteToHash(route)}`)).toEqual(route);
    }
  });
});

describe('route sections, titles and Ice page names', () => {
  it('assigns the reading space its own section and keeps English routes under English', () => {
    expect(appRouteSection({ name: 'reading' })).toBe('reading');
    expect(appRouteSection({ name: 'reading', tab: 'discover' })).toBe('reading');
    expect(appRouteSection({ name: 'reading', tab: 'shelf', folder: 'english' })).toBe('reading');
    expect(appRouteSection({ name: 'library' })).toBe('reading');
    expect(appRouteSection({ name: 'sites' })).toBe('reading');
    expect(appRouteSection({ name: 'english' })).toBe('english');
    expect(appRouteSection({ name: 'words' })).toBe('english');
    expect(appRouteSection({ name: 'review', tab: 'cards' })).toBe('spaces');
    expect(appRouteSection({ name: 'review', tab: 'words' })).toBe('english');
    expect(appRouteSection({ name: 'lesson', id: 'l1' })).toBe('spaces');
    expect(appRouteSection({ name: 'today' })).toBe('today');
  });

  it('maps routes to the frozen IcePageContext page union', () => {
    expect(icePageForRoute({ name: 'today' })).toBe('today');
    expect(icePageForRoute({ name: 'reading', tab: 'shelf' })).toBe('reading');
    expect(icePageForRoute({ name: 'reading', tab: 'shelf', folder: 'english' })).toBe('reading');
    expect(icePageForRoute({ name: 'english' })).toBe('coach');
    expect(icePageForRoute({ name: 'space-detail', id: 's' })).toBe('space');
    expect(icePageForRoute({ name: 'read', id: 'a' })).toBe('reader');
    expect(icePageForRoute({ name: 'review', tab: 'cards' })).toBe('review');
    expect(icePageForRoute({ name: 'settings', focus: 'ai' })).toBe('settings');
    expect(icePageForRoute({ name: 'import' })).toBe('import');
    expect(icePageForRoute({ name: 'convert' })).toBe('import');
    expect(icePageForRoute({ name: 'privacy' })).toBe('settings');
  });

  it('distinguishes English Coach from the reading shelf English folder', () => {
    expect(isEnglishCoachRoute({ name: 'english' })).toBe(true);
    expect(isEnglishCoachRoute({ name: 'english', tab: 'listening' })).toBe(true);
    expect(isEnglishCoachRoute({ name: 'reading' })).toBe(false);
    expect(isEnglishCoachRoute({ name: 'reading', tab: 'shelf', folder: 'english' })).toBe(false);
    expect(isEnglishReadingRoute({ name: 'reading', tab: 'shelf', folder: 'english' })).toBe(true);
    expect(isEnglishReadingRoute({ name: 'reading', tab: 'shelf' })).toBe(false);
    expect(isEnglishReadingRoute({ name: 'library' })).toBe(true);
    expect(isEnglishReadingRoute({ name: 'english' })).toBe(false);
  });

  it('gives reading and English their own titles and reader return labels', () => {
    expect(titleForAppRoute({ name: 'reading' })).toBe('阅读');
    expect(titleForAppRoute({ name: 'reading', tab: 'shelf', folder: 'english' })).toBe('阅读');
    expect(titleForAppRoute({ name: 'english' })).toBe('英语训练');
    expect(titleForAppRoute({ name: 'lesson', id: 'l1' })).toBe('课堂');
    expect(readerSourceLabel({ name: 'reading', tab: 'shelf' })).toBe('阅读');
    expect(readerSourceLabel({ name: 'review' })).toBe('复习');
    expect(readerSourceLabel({ name: 'footprints', tab: 'timeline' })).toBe('时间线');
    expect(readerSourceLabel({ name: 'lesson', id: 'l1' })).toBe('课堂');
  });

  it('keeps the logo (no global back) on top-level pages and back only on drill-down pages', () => {
    for (const route of [
      { name: 'today' },
      { name: 'spaces' },
      { name: 'reading' },
      { name: 'reading', tab: 'discover' },
      { name: 'english' },
      { name: 'review' },
      { name: 'words' },
      { name: 'sites' },
      { name: 'settings' },
      { name: 'import' },
      { name: 'exam' },
      { name: 'footprints' }
    ] as const) {
      expect(isMainAppRoute(route), route.name).toBe(true);
    }
    for (const route of [
      { name: 'space-detail', id: 's1' },
      { name: 'lesson', id: 'l1' },
      { name: 'read', id: 'a1' },
      { name: 'exam', id: 'p1' },
      { name: 'exam', create: true },
      { name: 'footprints', noteId: 'n1' },
      { name: 'footprints', inquiryId: 'i1' },
      { name: 'privacy' }
    ] as const) {
      expect(isMainAppRoute(route), route.name).toBe(false);
    }
  });
});
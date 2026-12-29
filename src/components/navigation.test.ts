import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildSearchHash,
  canonicalHash,
  canReturnToSource,
  ENGLISH_COACH_HANDOFF_EVENT,
  hasSavedCurrentScroll,
  initNavigation,
  isFlashcardReturnSource,
  parseHash,
  previousEntryMatchesCurrentSource,
  readCourseReturn,
  readCurrentScroll,
  readRouteScroll,
  rememberCourseReturn,
  rememberRouteScroll,
  replaceCurrentHash,
  requestEnglishCoachHandoff,
  resetNavigationForTests,
  resetNavigationMemoryForTests,
  routeToHash,
  saveCurrentScroll,
  syncNavigation,
  type EnglishCoachHandoffEventDetail
} from './navigation';

function simulatePush(hash: string) {
  history.replaceState(null, '', hash);
  return syncNavigation(hash);
}

beforeEach(() => {
  resetNavigationForTests();
  sessionStorage.clear();
  history.replaceState(null, '', '#/');
});

describe('parseHash / routeToHash navigation contract', () => {
  it('parses and preserves review tabs, card and space', () => {
    expect(parseHash('#/review')).toEqual({ name: 'review' });
    expect(parseHash('#/review?tab=learn')).toEqual({ name: 'review', tab: 'learn' });
    expect(parseHash('#/review?tab=words')).toEqual({ name: 'review', tab: 'words' });
    expect(parseHash('#/review?tab=books')).toEqual({ name: 'review', tab: 'books' });
    expect(parseHash('#/review?tab=cards&card=c%201&space=space-1')).toEqual({
      name: 'review',
      tab: 'cards',
      cardId: 'c 1',
      spaceId: 'space-1'
    });
    // Legacy flashcards tab maps to the knowledge flashcard page.
    expect(parseHash('#/review?tab=flashcards')).toEqual({ name: 'review', tab: 'cards' });
    expect(routeToHash({ name: 'review', tab: 'cards', cardId: 'c 1', spaceId: 'space-1' })).toBe(
      '/review?tab=cards&space=space-1&card=c+1'
    );
    expect(routeToHash({ name: 'review', tab: 'words' })).toBe('/review?tab=words');
    expect(routeToHash({ name: 'review' })).toBe('/review');
  });

  it('parses and formats notifications and ice-appearance routes', () => {
    expect(parseHash('#/ice-appearance')).toEqual({ name: 'ice-appearance' });
    expect(routeToHash({ name: 'ice-appearance' })).toBe('/ice-appearance');
    expect(parseHash('#/notifications')).toEqual({ name: 'notifications' });
    expect(parseHash('#/notifications?tab=tasks')).toEqual({ name: 'notifications', tab: 'tasks' });
    expect(routeToHash({ name: 'notifications' })).toBe('/notifications');
    expect(routeToHash({ name: 'notifications', tab: 'tasks' })).toBe('/notifications?tab=tasks');
    for (const focus of ['skin', 'theme', 'zoom', 'voice', 'companion', 'local-models', 'model-tiers', 'providers', 'budget', 'update'] as const) {
      expect(parseHash(`#/settings?tab=${focus}`)).toEqual({ name: 'settings', focus });
      expect(routeToHash({ name: 'settings', focus })).toBe(`/settings?tab=${focus}`);
    }
  });

  it('maps old course flashcard targets to the knowledge flashcard page', () => {
    expect(parseHash('#/spaces/space-1?tab=flashcards')).toEqual({
      name: 'review',
      tab: 'cards',
      spaceId: 'space-1'
    });
    expect(parseHash('#/spaces/space-1?tab=flashcards&card=card-9')).toEqual({
      name: 'review',
      tab: 'cards',
      spaceId: 'space-1',
      cardId: 'card-9'
    });
  });

  it('parses and preserves course detail deep-link parameters', () => {
    expect(
      parseHash('#/spaces/s1?tab=wrongs&wrong=w1&question=q1&kp=kp1&mode=sprint')
    ).toEqual({
      name: 'space-detail',
      id: 's1',
      tab: 'wrongs',
      mode: 'sprint',
      wrongId: 'w1',
      questionId: 'q1',
      kpId: 'kp1'
    });
    expect(parseHash('#/spaces/s1?tab=exams&wrong=w9')).toEqual({
      name: 'space-detail',
      id: 's1',
      tab: 'exams',
      wrongId: 'w9'
    });
    expect(parseHash('#/spaces/s1?tab=knowledge&kp=kp2')).toEqual({
      name: 'space-detail',
      id: 's1',
      tab: 'knowledge',
      kpId: 'kp2'
    });
    expect(parseHash('#/spaces/s1?tab=exams&question=q2')).toEqual({
      name: 'space-detail',
      id: 's1',
      tab: 'exams',
      questionId: 'q2'
    });
    expect(parseHash('#/spaces/s1?tab=chat&session=chat-1')).toEqual({
      name: 'space-detail',
      id: 's1',
      tab: 'chat',
      chatSessionId: 'chat-1'
    });
    expect(
      routeToHash({
        name: 'space-detail',
        id: 's1',
        tab: 'knowledge',
        mode: 'sprint',
        wrongId: 'w1',
        questionId: 'q1',
        kpId: 'kp1',
        chatSessionId: 'c1'
      })
    ).toBe('/spaces/s1?tab=knowledge&mode=sprint&wrong=w1&question=q1&kp=kp1&session=c1');
  });

  it('parses lesson/exam/read chat sessions and keeps other params', () => {
    expect(parseHash('#/lessons/lesson-1?chat=chat-1&mode=sprint')).toEqual({
      name: 'lesson',
      id: 'lesson-1',
      chatSessionId: 'chat-1',
      mode: 'sprint'
    });
    expect(routeToHash({ name: 'lesson', id: 'lesson-1', chatSessionId: 'chat-1', mode: 'sprint' })).toBe(
      '/lessons/lesson-1?chat=chat-1&mode=sprint'
    );
    expect(parseHash('#/exam/plan-1?chat=chat-2')).toEqual({
      name: 'exam',
      id: 'plan-1',
      chatSessionId: 'chat-2'
    });
    expect(routeToHash({ name: 'exam', id: 'plan-1', chatSessionId: 'chat-2' })).toBe(
      '/exam/plan-1?chat=chat-2'
    );
    expect(parseHash('#/read/article-1?page=3&tab=chat&session=chat-3')).toEqual({
      name: 'read',
      id: 'article-1',
      page: 3,
      tab: 'chat',
      sessionId: 'chat-3'
    });
    expect(
      routeToHash({ name: 'read', id: 'article-1', page: 3, tab: 'chat', sessionId: 'chat-3' })
    ).toBe('/read/article-1?page=3&tab=chat&session=chat-3');
    expect(routeToHash({ name: 'read', id: 'article-1' })).toBe('/read/article-1');
  });

  it('parses words q and search state with default omission', () => {
    expect(parseHash('#/words?q=approach')).toEqual({ name: 'words', q: 'approach' });
    expect(parseHash('#/words')).toEqual({ name: 'words' });
    expect(routeToHash({ name: 'words', q: 'take off' })).toBe('/words?q=take%20off');

    expect(parseHash('#/search')).toEqual({ name: 'search' });
    expect(
      parseHash('#/search?q=%E5%8E%9F%E7%90%86&mode=keyword&space=s1&types=article,flashcard')
    ).toEqual({
      name: 'search',
      q: '原理',
      mode: 'keyword',
      spaceId: 's1',
      types: ['article', 'flashcard']
    });
    expect(parseHash('#/search?q=x&mode=all')).toEqual({ name: 'search', q: 'x' });
    expect(
      buildSearchHash({ q: '原理', mode: 'keyword', spaceId: 's1', types: ['article', 'flashcard'] })
    ).toBe('/search?q=%E5%8E%9F%E7%90%86&mode=keyword&space=s1&types=article%2Cflashcard');
    expect(buildSearchHash({ q: '', mode: 'all', spaceId: '', types: [] })).toBe('/search');
    expect(routeToHash({ name: 'search', q: 'x', mode: 'semantic' })).toBe('/search?q=x&mode=semantic');
  });

  it('rewrites the legacy analytics hash', () => {
    expect(canonicalHash('#/analytics')).toBe('#/footprints?tab=stats');
    expect(canonicalHash('#/search?q=x')).toBe('#/search?q=x');
  });

  it('keeps a safe in-app return path on notes and rejects unsafe values', () => {
    const noteRoute = {
      name: 'footprints' as const,
      tab: 'notes' as const,
      noteId: 'n1',
      returnTo: '/exam/plan-1'
    };
    expect(parseHash('#/footprints/notes/n1?return=%2Fexam%2Fplan-1')).toEqual(noteRoute);
    expect(parseHash('#/footprints?tab=notes&note=n1&return=%2Fexam%2Fplan-1')).toEqual(noteRoute);
    expect(routeToHash(noteRoute)).toBe('/footprints?tab=notes&note=n1&return=%2Fexam%2Fplan-1');
    expect(parseHash('#/footprints/notes/n1?return=https%3A%2F%2Fevil.test')).toEqual({
      name: 'footprints',
      tab: 'notes',
      noteId: 'n1'
    });
    expect(parseHash('#/footprints/notes/n1?return=%2F%2Fevil.test')).toEqual({
      name: 'footprints',
      tab: 'notes',
      noteId: 'n1'
    });
    expect(parseHash('#/footprints/notes/n1?return=%2Fexam%2F..%0A%2Fevil')).toEqual({
      name: 'footprints',
      tab: 'notes',
      noteId: 'n1'
    });
  });
});

describe('navigation history source tracking', () => {
  it('records the origin on a pushed entry and confirms it matches the previous entry', () => {
    history.replaceState(null, '', '#/spaces');
    const first = initNavigation('#/spaces');
    expect(first.from).toBeUndefined();
    expect(previousEntryMatchesCurrentSource()).toBe(false);

    const second = simulatePush('#/review?tab=cards&space=space-1');
    expect(second.from).toBe('#/spaces');
    expect(second.fromKey).toBe(first.key);
    expect(previousEntryMatchesCurrentSource()).toBe(true);
    expect(canReturnToSource((hash) => isFlashcardReturnSource(hash))).toBe(true);

    // Reader origins are rejected for flashcards to avoid bouncing back into a lecture.
    const reader = simulatePush('#/read/article-1');
    expect(reader.from).toBe('#/review?tab=cards&space=space-1');
    const cardsAgain = simulatePush('#/review?tab=cards&space=space-1');
    expect(isFlashcardReturnSource(cardsAgain.from ?? '')).toBe(false);
    expect(canReturnToSource((hash) => isFlashcardReturnSource(hash))).toBe(false);
  });

  it('adopts an existing history entry on back/forward instead of creating a new origin', () => {
    history.replaceState(null, '', '#/spaces');
    const first = initNavigation('#/spaces');
    const stateA = history.state;
    const second = simulatePush('#/review?tab=cards');
    expect(second.from).toBe('#/spaces');

    // Simulate browser back to entry A (browser restores its history.state).
    history.replaceState(stateA, '', '#/spaces');
    const back = syncNavigation('#/spaces');
    expect(back.key).toBe(first.key);
    expect(back.from).toBeUndefined();

    // Forward to entry B again: it still carries its own origin, not the current one.
    history.replaceState({ loNav: second }, '', '#/review?tab=cards');
    const forward = syncNavigation('#/review?tab=cards');
    expect(forward.key).toBe(second.key);
    expect(forward.from).toBe('#/spaces');
    expect(previousEntryMatchesCurrentSource()).toBe(true);
  });

  it('keeps the entry key and origin when replacing the hash in place', () => {
    history.replaceState(null, '', '#/review');
    const start = initNavigation('#/review');
    const replaced = replaceCurrentHash('#/review?tab=words');
    expect(replaced.key).toBe(start.key);
    expect(replaced.hash).toBe('#/review?tab=words');
    expect(window.location.hash).toBe('#/review?tab=words');

    // Replace after arriving from today: origin survives for the next back action.
    history.replaceState(null, '', '#/');
    const today = syncNavigation('#/');
    const review = simulatePush('#/review');
    expect(review.from).toBe('#/');
    expect(today.key).toBe(review.fromKey);
    const withTab = replaceCurrentHash('#/review?tab=words');
    expect(withTab.from).toBe('#/');
    expect(previousEntryMatchesCurrentSource()).toBe(true);
  });

  it('clears the origin when replacing with a fallback parent', () => {
    history.replaceState(null, '', '#/');
    initNavigation('#/');
    simulatePush('#/review?tab=cards');
    const replaced = replaceCurrentHash('#/spaces', { clearSource: true });
    expect(replaced.from).toBeUndefined();
    expect(replaced.fromKey).toBeUndefined();
    expect(previousEntryMatchesCurrentSource()).toBe(false);
  });

  it('preserves origin and scroll across a simulated reload', () => {
    history.replaceState(null, '', '#/search?q=x&mode=keyword');
    const search = initNavigation('#/search?q=x&mode=keyword');
    saveCurrentScroll(480);
    expect(readCurrentScroll()).toBe(480);

    const reader = simulatePush('#/read/article-1');
    expect(reader.from).toBe('#/search?q=x&mode=keyword');
    saveCurrentScroll(120);

    // Reload while on the reader entry: history.state keeps the origin.
    history.replaceState({ loNav: reader }, '', '#/read/article-1');
    resetNavigationMemoryForTests();
    const restored = initNavigation('#/read/article-1');
    expect(restored.from).toBe('#/search?q=x&mode=keyword');
    expect(restored.fromKey).toBe(search.key);
    expect(previousEntryMatchesCurrentSource()).toBe(true);
    expect(readCurrentScroll()).toBe(120);
  });

  it('shares course planner return target through sessionStorage', () => {
    rememberCourseReturn('space-1', 'wrongs');
    expect(readCourseReturn('space-1')).toEqual(expect.objectContaining({ tab: 'wrongs' }));
    rememberCourseReturn('space-1', 'materials');
    expect(readCourseReturn('space-1')?.tab).toBe('materials');
    expect(readCourseReturn('missing')).toBeNull();
  });

  it('tracks whether the current entry has a saved scroll position', () => {
    history.replaceState(null, '', '#/');
    initNavigation('#/');
    expect(hasSavedCurrentScroll()).toBe(false);
    expect(readCurrentScroll()).toBe(0);
    saveCurrentScroll(0);
    expect(hasSavedCurrentScroll()).toBe(true);
    saveCurrentScroll(360);
    expect(readCurrentScroll()).toBe(360);
  });

  it('caches core-space scroll positions in a bounded in-memory LRU', () => {
    // Touch the first key after filling the cache so another key becomes the eviction candidate.
    rememberRouteScroll('#/reading?tab=shelf&folder=english', 640);
    expect(readRouteScroll('/reading?tab=shelf&folder=english')).toBe(640);
    expect(readRouteScroll('#/reading?tab=shelf&folder=english')).toBe(640);
    for (let i = 0; i < 23; i += 1) rememberRouteScroll(`#/spaces?tab=${i}`, 100 + i);
    rememberRouteScroll('#/reading?tab=shelf&folder=english', 700);
    expect(readRouteScroll('#/reading?tab=shelf&folder=english')).toBe(700);
    rememberRouteScroll('#/exam', 880);
    expect(readRouteScroll('#/exam')).toBe(880);
    expect(readRouteScroll('#/spaces?tab=0')).toBe(0);
    expect(readRouteScroll('#/spaces?tab=1')).toBe(101);

    resetNavigationForTests();
    expect(readRouteScroll('#/exam')).toBe(0);
  });

  it('lets a mounted English Coach view acknowledge a same-route handoff without remounting', () => {
    expect(requestEnglishCoachHandoff('coach-1')).toBe(false);
    const seen: string[] = [];
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<EnglishCoachHandoffEventDetail>).detail;
      seen.push(detail.sessionId);
      detail.acknowledge();
    };
    window.addEventListener(ENGLISH_COACH_HANDOFF_EVENT, listener);
    try {
      expect(requestEnglishCoachHandoff('coach-2')).toBe(true);
      expect(seen).toEqual(['coach-2']);
    } finally {
      window.removeEventListener(ENGLISH_COACH_HANDOFF_EVENT, listener);
    }
  });
});

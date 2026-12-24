export const TOUR_STATE_KEY = 'lo.tourProgress.v1';

export interface TourProgress {
  /** Tour ids the user has already finished or skipped, once each. */
  seen: Record<string, number>;
  /** App version whose home tour has already been shown. */
  homeVersion?: string;
}

export interface TourRouteLike {
  name: string;
  tab?: string;
}

function freshProgress(): TourProgress {
  return { seen: {} };
}

export function readTourProgress(): TourProgress {
  try {
    const raw = localStorage.getItem(TOUR_STATE_KEY);
    if (!raw) return freshProgress();
    const parsed = JSON.parse(raw) as Partial<TourProgress> | null;
    const seen: Record<string, number> = {};
    if (parsed?.seen && typeof parsed.seen === 'object') {
      for (const [id, value] of Object.entries(parsed.seen)) {
        if (typeof value === 'number' && Number.isFinite(value)) seen[id] = value;
      }
    }
    return {
      seen,
      ...(typeof parsed?.homeVersion === 'string' ? { homeVersion: parsed.homeVersion } : {})
    };
  } catch {
    return freshProgress();
  }
}

function writeTourProgress(progress: TourProgress): void {
  try {
    localStorage.setItem(TOUR_STATE_KEY, JSON.stringify(progress));
  } catch {
    // Storage unavailable: the tour may repeat next time, which is harmless.
  }
}

export function isTourSeen(id: string): boolean {
  return Boolean(readTourProgress().seen[id]);
}

export function markTourSeen(id: string): void {
  const progress = readTourProgress();
  if (progress.seen[id]) return;
  progress.seen[id] = Date.now();
  writeTourProgress(progress);
}

export function shouldAutoHomeTour(version: string): boolean {
  return readTourProgress().homeVersion !== version;
}

export function markHomeTourSeen(version: string): void {
  const progress = readTourProgress();
  progress.homeVersion = version;
  writeTourProgress(progress);
}

export function resetTourProgress(): void {
  writeTourProgress(freshProgress());
}

/** Routes that own a first-visit feature tour. Returns the tour id in tours.ts. */
export function autoPageTourForRoute(route: TourRouteLike): string | null {
  switch (route.name) {
    case 'reading':
    case 'library':
      return 'reading';
    case 'read':
      return 'reader';
    case 'spaces':
      return 'spaces';
    case 'space-detail':
      return 'spaceDetail';
    case 'lesson':
      return 'lesson';
    case 'english':
      return 'english';
    case 'review':
      return route.tab === 'cards' ? 'flashcards' : 'vocab';
    case 'words':
      return 'words';
    case 'exam':
      return 'exam';
    case 'footprints':
      return 'footprints';
    case 'search':
      return 'search';
    case 'settings':
      return 'settings';
    case 'notifications':
      return 'notifications';
    case 'convert':
      return 'convert';
    case 'import':
      return 'import';
    default:
      return null;
  }
}

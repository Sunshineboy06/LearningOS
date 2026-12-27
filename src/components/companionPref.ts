// Shared companion (伴学) preference: on by default when the user has no explicit choice.
// The switch only controls the default-open sidebars and proactive hints; manual Q&A,
// existing diagrams and user-initiated recall stay available after it is turned off.

const ENABLED_KEY = 'lo.companion.enabled';
const LESSON_OPEN_KEY = 'lo.companion.lessonOpen';
const EXAM_OPEN_KEY = 'lo.companion.examOpen';

export type CompanionSidebar = 'lesson' | 'exam';

export function isCompanionEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setCompanionEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Storage unavailable: keep the in-memory default for this session.
  }
}

/** Explicit user collapse/expand choices are preserved; otherwise follow the shared switch. */
export function loadCompanionSidebarOpen(sidebar: CompanionSidebar): boolean {
  try {
    const raw = localStorage.getItem(sidebar === 'lesson' ? LESSON_OPEN_KEY : EXAM_OPEN_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // Storage unavailable.
  }
  return isCompanionEnabled();
}

export function saveCompanionSidebarOpen(sidebar: CompanionSidebar, open: boolean): void {
  try {
    localStorage.setItem(sidebar === 'lesson' ? LESSON_OPEN_KEY : EXAM_OPEN_KEY, open ? '1' : '0');
  } catch {
    // Storage unavailable.
  }
}

/** ReaderView keeps its historical panel keys; this resolves the no-explicit-choice default. */
export function readerChatDefaultOpen(): boolean {
  return isCompanionEnabled();
}

const ICE_HOST_EXPANDED_KEY = 'lo.iceHost.expanded.v1';

/** Remember whether the root Ice panel prefers to reopen after a cross-page action. */
export function loadIceHostExpanded(): boolean {
  try {
    return localStorage.getItem(ICE_HOST_EXPANDED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveIceHostExpanded(open: boolean): void {
  try {
    localStorage.setItem(ICE_HOST_EXPANDED_KEY, open ? '1' : '0');
  } catch {
    // Storage unavailable.
  }
}

const DISMISSED_HINTS_KEY = 'lo.companion.dismissedHints.v1';

function readDismissedHints(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DISMISSED_HINTS_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** A dismissed proactive hint or recurrence clue never reappears for the same key. */
export function isCompanionHintDismissed(key: string): boolean {
  return readDismissedHints().includes(key);
}

export function dismissCompanionHint(key: string): void {
  try {
    const next = [key, ...readDismissedHints().filter((item) => item !== key)].slice(0, 80);
    localStorage.setItem(DISMISSED_HINTS_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: the in-memory component state still hides it for this session.
  }
}

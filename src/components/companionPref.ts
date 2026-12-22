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

// ---------- Root Ice host (Z2): orb position & expanded preference ----------

export type IceOrbSide = 'left' | 'right';

export interface IceOrbPosition {
  side: IceOrbSide;
  /** Vertical offset of the orb's top edge in CSS px (clamped to the viewport). */
  top: number;
}

const ICE_ORB_POS_KEY = 'lo.iceHost.orbPos.v1';
const ICE_HOST_EXPANDED_KEY = 'lo.iceHost.expanded.v1';

export const ICE_ORB_SIZE = 56;

export function clampIceOrbTop(
  top: number,
  viewportHeight: number,
  size = ICE_ORB_SIZE,
  margin = 12
): number {
  const height = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 720;
  const max = Math.max(margin, height - size - margin);
  const fallback = Math.min(Math.max(Math.round(height * 0.68), margin), max);
  if (!Number.isFinite(top)) return fallback;
  return Math.min(Math.max(Math.round(top), margin), max);
}

export function defaultIceOrbPosition(viewportHeight: number): IceOrbPosition {
  return { side: 'right', top: clampIceOrbTop(Number.NaN, viewportHeight) };
}

export function loadIceOrbPosition(): IceOrbPosition | null {
  try {
    const raw = localStorage.getItem(ICE_ORB_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IceOrbPosition> | null;
    if (!parsed || (parsed.side !== 'left' && parsed.side !== 'right')) return null;
    if (typeof parsed.top !== 'number' || !Number.isFinite(parsed.top)) return null;
    return { side: parsed.side, top: parsed.top };
  } catch {
    return null;
  }
}

export function saveIceOrbPosition(position: IceOrbPosition): void {
  try {
    const side: IceOrbSide = position.side === 'left' ? 'left' : 'right';
    const top = Number.isFinite(position.top) ? Math.round(position.top) : 0;
    localStorage.setItem(ICE_ORB_POS_KEY, JSON.stringify({ side, top }));
  } catch {
    // Storage unavailable: the in-memory position still applies for this session.
  }
}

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

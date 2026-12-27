// C1–C3: first-run & returning-user guide state, kept only on this device (localStorage `lo.onboarding`).
// It is not part of backups: a fresh install or an upgrade with a new guide version offers Ice's
// introduction once, without touching existing learning data.

export type OnboardingPath = 'read' | 'course' | 'exam';
export type OnboardingMode = 'new' | 'returning';

export interface OnboardingOffer {
  show: boolean;
  mode: OnboardingMode;
}

/** Bump when the guide flow changes so existing users see Ice's updated intro once more. */
export const ONBOARDING_VERSION = 3;

export interface OnboardingState {
  version: number;
  done: true;
  /** The direction picked in the starting step; absent when skipped or returning-user mode. */
  path?: OnboardingPath;
  at: number;
  target?: string;
}

const KEY = 'lo.onboarding';
const REPLAY_KEY = 'lo.onboarding.replay';
const PATHS = new Set<OnboardingPath>(['read', 'course', 'exam']);

function replayRequested(): boolean {
  try {
    return localStorage.getItem(REPLAY_KEY) === '1';
  } catch {
    return false;
  }
}

function readRawOnboarding(): Partial<OnboardingState> | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<OnboardingState> | null;
    return raw && typeof raw === 'object' ? raw : null;
  } catch {
    return null;
  }
}

/** True when an older guide record exists (pre-versioning or an earlier guide version). */
export function hasOutdatedOnboarding(): boolean {
  const raw = readRawOnboarding();
  return !!raw && raw.done === true && raw.version !== ONBOARDING_VERSION;
}

/**
 * Resets only first-run guide usage state so the full guide can be experienced again.
 * Learning data, AI settings, accounts and other UI preferences are untouched.
 */
export function resetOnboardingForReplay(): boolean {
  try {
    localStorage.removeItem(KEY);
    localStorage.setItem(REPLAY_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

export function readOnboarding(): OnboardingState | null {
  const raw = readRawOnboarding();
  if (!raw || raw.done !== true || raw.version !== ONBOARDING_VERSION) return null;
  const path = raw.path && PATHS.has(raw.path) ? raw.path : undefined;
  return {
    version: ONBOARDING_VERSION,
    done: true,
    ...(path ? { path } : {}),
    ...(typeof raw.target === 'string' ? { target: raw.target } : {}),
    at: typeof raw.at === 'number' ? raw.at : 0
  };
}

export function finishOnboarding(path?: OnboardingPath, target?: string): OnboardingState {
  const state: OnboardingState = {
    version: ONBOARDING_VERSION,
    done: true,
    ...(path ? { path } : {}),
    ...(target ? { target } : {}),
    at: Date.now()
  };
  try {
    localStorage.removeItem(REPLAY_KEY);
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Private mode / quota: the guide may show again next time, which is harmless.
  }
  return state;
}

/** Words for the greeting prompt: the direction is only a hint, never a fact about today. */
export function onboardingDirection(): string | undefined {
  switch (readOnboarding()?.path) {
    case 'read':
      return '读英文材料';
    case 'course':
      return '跟一门课';
    case 'exam':
      return '准备考试';
    default:
      return undefined;
  }
}

export interface ExistingData {
  courses: number;
  /** Articles other than the built-in sample. */
  materials: number;
  aiReady: boolean;
}

/**
 * Decides whether to show the guide and in which mode:
 * - `'new'`: brand-new users (or explicit replay from Settings) get the full 3-step guide.
 * - `'returning'`: existing users (earlier guide version or existing courses/materials/AI) get
 *   Ice's re-introduction + outfit & space style selection once, then return straight to Today.
 */
export async function resolveOnboardingOffer(load: () => Promise<ExistingData>): Promise<OnboardingOffer> {
  if (readOnboarding()) return { show: false, mode: 'new' };
  // Explicit replay from Settings always runs the full flow.
  if (replayRequested()) return { show: true, mode: 'new' };
  // Returning users who finished an earlier onboarding version see Ice's updated re-intro once.
  if (hasOutdatedOnboarding()) return { show: true, mode: 'returning' };
  let existing: ExistingData;
  try {
    existing = await load();
  } catch {
    return { show: false, mode: 'new' };
  }
  if (existing.courses > 0 || existing.materials > 0 || existing.aiReady) {
    return { show: true, mode: 'returning' };
  }
  return { show: true, mode: 'new' };
}

/** Backwards-compatible boolean helper around `resolveOnboardingOffer`. */
export async function shouldOfferOnboarding(load: () => Promise<ExistingData>): Promise<boolean> {
  const offer = await resolveOnboardingOffer(load);
  return offer.show;
}

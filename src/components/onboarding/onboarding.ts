// C1–C3: first-run guide state, kept only on this device (localStorage `lo.onboarding`).
// It is not part of backups: a fresh install on another machine simply asks again, unless the
// restored data already shows the user is not new (see `shouldOfferOnboarding`).

export type OnboardingPath = 'read' | 'course' | 'exam';

/** Bump when the guide flow changes so existing users see the improved guide once more. */
export const ONBOARDING_VERSION = 2;

export interface OnboardingState {
  version: number;
  done: true;
  /** The direction picked in step one; absent when the user skipped it or was never asked. */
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
 * Resets only first-run guide usage state so the three paths can be experienced again.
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
    done: true, ...(path ? { path } : {}), ...(target ? { target } : {}), at: Date.now()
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
 * Show the guide only to someone who is really new. A user who already has courses, their own
 * materials or a configured AI (an upgrade, or restored data) is marked done silently.
 */
export async function shouldOfferOnboarding(load: () => Promise<ExistingData>): Promise<boolean> {
  if (readOnboarding()) return false;
  // Explicit replay from Settings shows the guide even when courses/materials/AI already exist.
  if (replayRequested()) return true;
  // Users who only have the old guide record see the improved guide once, then get the new version.
  if (hasOutdatedOnboarding()) return true;
  let existing: ExistingData;
  try {
    existing = await load();
  } catch {
    return false;
  }
  if (existing.courses > 0 || existing.materials > 0 || existing.aiReady) {
    finishOnboarding();
    return false;
  }
  return true;
}

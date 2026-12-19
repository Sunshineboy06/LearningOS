// C1–C3: first-run guide state, kept only on this device (localStorage `lo.onboarding`).
// It is not part of backups: a fresh install on another machine simply asks again, unless the
// restored data already shows the user is not new (see `shouldOfferOnboarding`).

export type OnboardingPath = 'read' | 'course' | 'exam';

export interface OnboardingState {
  done: true;
  /** The direction picked in step one; absent when the user skipped it or was never asked. */
  path?: OnboardingPath;
  at: number;
  target?: string;
}

const KEY = 'lo.onboarding';
const PATHS = new Set<OnboardingPath>(['read', 'course', 'exam']);

export function readOnboarding(): OnboardingState | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<OnboardingState> | null;
    if (!raw || raw.done !== true) return null;
    const path = raw.path && PATHS.has(raw.path) ? raw.path : undefined;
    return {
      done: true,
      ...(path ? { path } : {}),
      ...(typeof raw.target === 'string' ? { target: raw.target } : {}),
      at: typeof raw.at === 'number' ? raw.at : 0
    };
  } catch {
    return null;
  }
}

export function finishOnboarding(path?: OnboardingPath, target?: string): OnboardingState {
  const state: OnboardingState = {
    done: true, ...(path ? { path } : {}), ...(target ? { target } : {}), at: Date.now()
  };
  try {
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

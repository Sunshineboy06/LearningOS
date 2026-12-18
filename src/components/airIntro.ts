// The opening wordmark animation plays once per app session (and can be replayed from the
// sky rail). First-run onboarding waits for it so the overlay does not cover the reveal.
const PLAYED_KEY = 'lo.airIntroPlayed';

let introDone = false;
const doneWaiters: Array<() => void> = [];

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function shouldAutoPlayAirIntro(): boolean {
  if (typeof window === 'undefined' || prefersReducedMotion()) return false;
  try {
    return sessionStorage.getItem(PLAYED_KEY) !== '1';
  } catch {
    return true;
  }
}

export function markAirIntroPlayed(): void {
  try {
    sessionStorage.setItem(PLAYED_KEY, '1');
  } catch {
    // Storage unavailable: the animation may play on the next visit, which is harmless.
  }
}

export function notifyAirIntroDone(): void {
  if (introDone) return;
  introDone = true;
  for (const resolve of doneWaiters.splice(0)) resolve();
}

export function waitForAirIntroDone(): Promise<void> {
  if (introDone) return Promise.resolve();
  return new Promise((resolve) => doneWaiters.push(resolve));
}

/** Used by tests. */
export function resetAirIntroState(): void {
  introDone = false;
  doneWaiters.length = 0;
  try {
    sessionStorage.removeItem(PLAYED_KEY);
  } catch {
    // ignore
  }
}

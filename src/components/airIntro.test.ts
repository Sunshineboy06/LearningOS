import { beforeEach, describe, expect, it } from 'vitest';
import {
  markAirIntroPlayed,
  notifyAirIntroDone,
  resetAirIntroState,
  shouldAutoPlayAirIntro,
  waitForAirIntroDone
} from './airIntro';

beforeEach(() => {
  resetAirIntroState();
  sessionStorage.clear();
});

describe('opening animation state', () => {
  it('plays once per session and resolves first-run onboarding waiters', async () => {
    expect(shouldAutoPlayAirIntro()).toBe(true);
    markAirIntroPlayed();
    expect(shouldAutoPlayAirIntro()).toBe(false);

    let resolved = false;
    const waiting = waitForAirIntroDone().then(() => {
      resolved = true;
    });
    expect(resolved).toBe(false);
    notifyAirIntroDone();
    await waiting;
    expect(resolved).toBe(true);
  });
});

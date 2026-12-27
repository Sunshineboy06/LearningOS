import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  finishOnboarding,
  hasOutdatedOnboarding,
  ONBOARDING_VERSION,
  onboardingDirection,
  readOnboarding,
  resetOnboardingForReplay,
  resolveOnboardingOffer,
  shouldOfferOnboarding
} from './onboarding';

const empty = { courses: 0, materials: 0, aiReady: false };

describe('first-run guide state (C3)', () => {
  beforeEach(() => localStorage.clear());

  it('offers the guide to a new user and records the chosen path once finished', async () => {
    expect(await shouldOfferOnboarding(async () => empty)).toBe(true);
    expect(readOnboarding()).toBeNull();
    finishOnboarding('exam');
    expect(readOnboarding()).toMatchObject({ done: true, path: 'exam' });
    expect(onboardingDirection()).toBe('准备考试');
    expect(await shouldOfferOnboarding(async () => empty)).toBe(false);
  });

  it('skipping leaves no direction for the greeting', () => {
    finishOnboarding();
    expect(readOnboarding()).toMatchObject({ done: true });
    expect(readOnboarding()?.path).toBeUndefined();
    expect(onboardingDirection()).toBeUndefined();
  });

  it.each([
    { courses: 1, materials: 0, aiReady: false },
    { courses: 0, materials: 2, aiReady: false },
    { courses: 0, materials: 0, aiReady: true }
  ])('offers returning-user Ice re-intro once for an existing user: %o', async (existing) => {
    expect(await resolveOnboardingOffer(async () => existing)).toEqual({ show: true, mode: 'returning' });
    expect(readOnboarding()).toBeNull();
    finishOnboarding();
    expect(await resolveOnboardingOffer(async () => existing)).toEqual({ show: false, mode: 'new' });
  });

  it('does not ask when the data cannot be read, and does not mark it done either', async () => {
    expect(await shouldOfferOnboarding(() => Promise.reject(new Error('db')))).toBe(false);
    expect(readOnboarding()).toBeNull();
  });

  it('ignores a malformed or tampered record', () => {
    localStorage.setItem(
      'lo.onboarding',
      `{"version":${ONBOARDING_VERSION},"done":true,"path":"hack"}`
    );
    expect(readOnboarding()).toMatchObject({ done: true });
    expect(readOnboarding()?.path).toBeUndefined();
    localStorage.setItem('lo.onboarding', 'not json');
    expect(readOnboarding()).toBeNull();
  });

  it('re-offers the improved guide once as returning mode for old onboarding records even with existing data', async () => {
    localStorage.setItem('lo.onboarding', JSON.stringify({ version: 2, done: true, path: 'read', at: 1 }));
    expect(readOnboarding()).toBeNull();
    expect(hasOutdatedOnboarding()).toBe(true);
    const load = vi.fn(async () => ({ courses: 3, materials: 5, aiReady: true }));
    expect(await resolveOnboardingOffer(load)).toEqual({ show: true, mode: 'returning' });
    expect(load).not.toHaveBeenCalled();

    finishOnboarding('read', '/read/a');
    expect(readOnboarding()).toMatchObject({
      version: ONBOARDING_VERSION,
      done: true,
      path: 'read',
      target: '/read/a'
    });
    expect(hasOutdatedOnboarding()).toBe(false);
    expect(await shouldOfferOnboarding(async () => ({ courses: 3, materials: 5, aiReady: true }))).toBe(false);
  });

  it('does not reload data once the guide is done', async () => {
    finishOnboarding('read');
    const load = vi.fn(async () => empty);
    expect(await shouldOfferOnboarding(load)).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('replays the guide on demand without touching learning data or settings', async () => {
    localStorage.setItem('lo.nickname', '小田');
    localStorage.setItem('lo.ai.providers', '[{"id":"my-provider"}]');
    localStorage.setItem(
      'lo.onboarding',
      JSON.stringify({ version: ONBOARDING_VERSION, done: true, path: 'read', at: 1 })
    );
    const existing = { courses: 3, materials: 5, aiReady: true };
    const load = vi.fn(async () => existing);

    expect(await shouldOfferOnboarding(load)).toBe(false);
    expect(resetOnboardingForReplay()).toBe(true);
    expect(readOnboarding()).toBeNull();
    expect(localStorage.getItem('lo.nickname')).toBe('小田');
    expect(localStorage.getItem('lo.ai.providers')).toBe('[{"id":"my-provider"}]');
    expect(await shouldOfferOnboarding(load)).toBe(true);
    expect(load).not.toHaveBeenCalled();

    finishOnboarding('exam', '/exam/e1');
    expect(readOnboarding()).toMatchObject({ done: true, path: 'exam', target: '/exam/e1' });
    expect(await shouldOfferOnboarding(async () => existing)).toBe(false);
  });
});

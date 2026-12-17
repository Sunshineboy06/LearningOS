import { beforeEach, describe, expect, it, vi } from 'vitest';
import { finishOnboarding, onboardingDirection, readOnboarding, shouldOfferOnboarding } from './onboarding';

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
  ])('marks an existing user done silently: %o', async (existing) => {
    expect(await shouldOfferOnboarding(async () => existing)).toBe(false);
    expect(readOnboarding()).toMatchObject({ done: true });
    expect(readOnboarding()?.path).toBeUndefined();
  });

  it('does not ask when the data cannot be read, and does not mark it done either', async () => {
    expect(await shouldOfferOnboarding(() => Promise.reject(new Error('db')))).toBe(false);
    expect(readOnboarding()).toBeNull();
  });

  it('ignores a malformed or tampered record', () => {
    localStorage.setItem('lo.onboarding', '{"done":true,"path":"hack"}');
    expect(readOnboarding()).toMatchObject({ done: true });
    expect(readOnboarding()?.path).toBeUndefined();
    localStorage.setItem('lo.onboarding', 'not json');
    expect(readOnboarding()).toBeNull();
  });

  it('does not reload data once the guide is done', async () => {
    finishOnboarding('read');
    const load = vi.fn(async () => empty);
    expect(await shouldOfferOnboarding(load)).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });
});

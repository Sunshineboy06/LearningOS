import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MobileOnboarding from './MobileOnboarding.svelte';
import { androidBridge } from '../bridge';
import {
  MOBILE_ONBOARDING_KEY,
  finishMobileOnboarding,
  hasCompletedMobileOnboarding,
  readMobileOnboarding,
  resetMobileOnboarding
} from './mobileOnboarding';

let app: ReturnType<typeof mount> | null = null;
const onDone = vi.fn();

function render() {
  app = mount(MobileOnboarding, { target: document.body, props: { onDone } });
  flushSync();
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

afterEach(async () => {
  if (app) await unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('mobile onboarding state', () => {
  it('starts unseen, persists completion on this device only, and can be reset', () => {
    expect(hasCompletedMobileOnboarding()).toBe(false);
    expect(readMobileOnboarding()).toBeNull();

    const state = finishMobileOnboarding();
    expect(state).toMatchObject({ version: 1, done: true });
    expect(hasCompletedMobileOnboarding()).toBe(true);
    expect(JSON.parse(localStorage.getItem(MOBILE_ONBOARDING_KEY) ?? '{}')).toMatchObject({
      version: 1,
      done: true
    });

    resetMobileOnboarding();
    expect(hasCompletedMobileOnboarding()).toBe(false);
  });

  it('ignores malformed or outdated records', () => {
    localStorage.setItem(MOBILE_ONBOARDING_KEY, 'not json');
    expect(hasCompletedMobileOnboarding()).toBe(false);
    localStorage.setItem(MOBILE_ONBOARDING_KEY, JSON.stringify({ version: 0, done: true, at: 1 }));
    expect(hasCompletedMobileOnboarding()).toBe(false);
  });
});

describe('MobileOnboarding', () => {
  it('renders a concise single-page guide covering latest Android features and push', () => {
    render();
    const dialog = document.querySelector<HTMLElement>('[data-mobile-onboarding="true"]')!;
    expect(dialog).toBeTruthy();
    const text = dialog.textContent ?? '';
    expect(text).toContain('欢迎使用 Learning OS');
    expect(text).toContain('今天');
    expect(text).toContain('课程');
    expect(text).toContain('阅读');
    expect(text).toContain('英语');
    expect(text).toContain('今日推送');
    expect(text).toContain('允许通知');
    // No desktop-style pet/outfit selection animation on Android.
    expect(text).not.toContain('装扮');
    expect(text).not.toContain('桌宠');
    expect(text).not.toContain('樱花冰');
    expect(document.querySelector('.ice-stage-wrap')).toBeNull();
  });

  it('finishes with start or skip and can route straight to companion pairing', () => {
    render();
    document.querySelector<HTMLButtonElement>('[data-onboarding-start="true"]')!.click();
    flushSync();
    expect(onDone).toHaveBeenCalledWith(undefined);

    onDone.mockClear();
    if (app) unmount(app);
    document.body.innerHTML = '';
    render();
    document.querySelector<HTMLButtonElement>('[data-onboarding-pair="true"]')!.click();
    flushSync();
    expect(onDone).toHaveBeenCalledWith('sync');

    onDone.mockClear();
    if (app) unmount(app);
    document.body.innerHTML = '';
    render();
    document.querySelector<HTMLButtonElement>('[data-onboarding-skip="true"]')!.click();
    flushSync();
    expect(onDone).toHaveBeenCalledWith(undefined);
  });

  it('requests notification permission from the onboarding push card', async () => {
    const request = vi
      .spyOn(androidBridge, 'requestNotificationPermission')
      .mockResolvedValue({ granted: true });
    render();
    const button = document.querySelector<HTMLButtonElement>('[data-onboarding-notify="true"]')!;
    button.click();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-onboarding-notify="true"]')?.textContent).toContain(
        '已开启通知'
      )
    );
    expect(document.querySelector('[data-onboarding-notify-hint="true"]')?.textContent).toContain(
      '已允许通知'
    );
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

vi.mock('../../lib', () => ({}));

const capsApi = vi.hoisted(() => ({
  fetchCompanionCapabilities: vi.fn(async () => null)
}));
vi.mock('../bridge/companionCapabilities', () => capsApi);

import MobileSettingsView from './MobileSettingsView.svelte';

let app: ReturnType<typeof mount> | null = null;

function render() {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  const target = document.createElement('div');
  document.body.appendChild(target);
  app = mount(MobileSettingsView, { target, props: { formFactor: 'phone' } });
  flushSync();
  return target;
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  delete window.__LO_ANDROID__;
});

describe('MobileSettingsView 阅读偏好', () => {
  it('字号与纸张底色写入阅读器偏好并在下次进入生效', () => {
    let target = render();
    const reading = target.querySelector('[data-settings-reading]')!;
    expect(reading.textContent).toContain('阅读偏好');
    expect(reading.querySelector('[data-reader-font-value]')?.textContent).toContain('标准');
    expect(reading.querySelector('[data-reader-font="dec"]')).not.toBeNull();
    expect(reading.querySelector('[data-reader-font="inc"]')).not.toBeNull();

    const inc = reading.querySelector<HTMLButtonElement>('[data-reader-font="inc"]')!;
    inc.click();
    flushSync();
    expect(localStorage.getItem('lo.mobile.reader.size.v1')).toBe('25');
    expect(reading.querySelector('[data-reader-font-value]')?.textContent).toContain('大');
    expect(reading.querySelector('[data-reader-font-value]')?.textContent).toContain('25px');

    const sepia = reading.querySelector<HTMLButtonElement>('[data-reader-paper="sepia"]')!;
    sepia.click();
    flushSync();
    expect(localStorage.getItem('lo.mobile.reader.paper.v1')).toBe('sepia');
    expect(sepia.getAttribute('aria-pressed')).toBe('true');
    expect(
      reading.querySelector('[data-reader-paper="sky"]')?.getAttribute('aria-pressed')
    ).toBe('false');

    target = render();
    expect(target.querySelector('[data-reader-font-value]')?.textContent).toContain('25px');
    expect(
      target.querySelector('[data-reader-paper="sepia"]')?.getAttribute('aria-pressed')
    ).toBe('true');
  });
});

describe('MobileSettingsView 主题切换与根组件同步', () => {
  it('切换主题时分发 lo:mobile-theme，让根组件同步天空背景与深浅色状态', () => {
    const events: string[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent<string>).detail);
    window.addEventListener('lo:mobile-theme', listener);
    try {
      const target = render();
      const themeGroup = target.querySelector('[aria-label="外观主题"]')!;
      const dark = Array.from(themeGroup.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === '深色'
      ) as HTMLButtonElement;
      expect(dark).toBeTruthy();
      events.length = 0;
      dark.click();
      flushSync();
      expect(document.documentElement.dataset.theme).toBe('dark');
      expect(events).toContain('dark');

      const light = Array.from(themeGroup.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === '浅色'
      ) as HTMLButtonElement;
      light.click();
      flushSync();
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(events[events.length - 1]).toBe('light');
    } finally {
      window.removeEventListener('lo:mobile-theme', listener);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { mount, unmount } from 'svelte';
import AndroidShellNav, { ANDROID_PRIMARY_TABS } from './AndroidShellNav.svelte';

describe('AndroidShellNav', () => {
  it('renders exactly 4 primary tabs on phone and tucks Footprints into secondary utilities', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const comp = mount(AndroidShellNav, {
      target,
      props: {
        formFactor: 'phone',
        currentSection: 'today',
        isMainPage: true,
        online: true,
        wordsDueBadgeText: '14'
      }
    });

    const primaryLinks = target.querySelectorAll('.an-bottom-nav .an-tab');
    expect(primaryLinks.length).toBe(4);
    expect(ANDROID_PRIMARY_TABS.map((t) => t.label)).toEqual(['今天', '课程', '阅读', '英语']);
    expect(target.querySelector('.an-bottom-nav')?.classList.contains('is-pill')).toBe(false);
    expect(target.querySelector('.an-topbar a[href="#/footprints"]')).not.toBeNull();
    expect(target.querySelector('a[href="#/ice-appearance"]')).toBeNull();
    expect(target.textContent).toContain('14');

    unmount(comp);
    target.remove();
  });

  it('renders floating pill on tablet-portrait and collapsible left rail on tablet-landscape', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);

    const portrait = mount(AndroidShellNav, {
      target,
      props: {
        formFactor: 'tablet-portrait',
        currentSection: 'reading',
        isMainPage: true,
        online: false
      }
    });
    expect(target.querySelector('.an-bottom-nav')?.classList.contains('is-pill')).toBe(true);
    expect(target.textContent).toContain('离线');
    unmount(portrait);

    const landscape = mount(AndroidShellNav, {
      target,
      props: {
        formFactor: 'tablet-landscape',
        currentSection: 'spaces',
        isMainPage: true,
        online: true,
        railExpanded: true
      }
    });
    expect(target.querySelector('.an-rail')?.classList.contains('is-expanded')).toBe(true);
    expect(target.querySelectorAll('.an-rail-primary .an-rail-item').length).toBe(4);
    expect(target.querySelector('.an-rail-secondary a[href="#/footprints"]')).not.toBeNull();

    unmount(landscape);
    target.remove();
  });
});

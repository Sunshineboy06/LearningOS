import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import SettingsView from './SettingsView.svelte';
import type { SettingsFocus } from '../components/navigation';

let app: ReturnType<typeof mount> | null = null;
const scrollIntoViewMock = vi.fn();

beforeEach(() => {
  scrollIntoViewMock.mockReset();
  Element.prototype.scrollIntoView = scrollIntoViewMock;
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('SettingsView focus scroll behavior', () => {
  it.each<SettingsFocus>(['ai', 'reading', 'backup', 'trash', 'appearance', 'about'])(
    'does not scroll down or flash highlight when focusing top-level tab "%s"',
    async (tab) => {
      const onFocusHandled = vi.fn();
      app = mount(SettingsView, {
        target: document.body,
        props: {
          group: tab,
          focusSection: tab,
          onFocusHandled
        }
      });
      flushSync();
      await tick();
      await tick();

      expect(onFocusHandled).toHaveBeenCalledTimes(1);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
      expect(document.querySelector('.ice-effect-highlight')).toBeNull();
    }
  );

  it('scrolls and highlights when deep-linking to a specific subsection inside a tab', async () => {
    const onFocusHandled = vi.fn();
    app = mount(SettingsView, {
      target: document.body,
      props: {
        group: 'appearance',
        focusSection: 'theme',
        onFocusHandled
      }
    });
    flushSync();
    await tick();
    await tick();

    const target = document.querySelector('[data-tour="settings-theme"]');
    expect(target).not.toBeNull();
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    expect(scrollIntoViewMock.mock.instances[0]).toBe(target);
    expect(target?.classList.contains('ice-effect-highlight')).toBe(true);
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
  });

  it('auto-expands the AI advanced panel and focuses providers on deep link', async () => {
    const onFocusHandled = vi.fn();
    app = mount(SettingsView, {
      target: document.body,
      props: {
        group: 'ai',
        focusSection: 'providers',
        onFocusHandled
      }
    });
    flushSync();
    await tick();
    await tick();

    const details = document.querySelector('details.advanced') as HTMLDetailsElement | null;
    expect(details?.open).toBe(true);
    const target = document.querySelector('[data-tour="settings-providers"]');
    expect(target).not.toBeNull();
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    expect(scrollIntoViewMock.mock.instances[0]).toBe(target);
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import InView from './InView.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
  vi.unstubAllGlobals();
});

describe('InView', () => {
  it('reveals when intersecting and disconnects when once is true', () => {
    restoreMedia = installMatchMedia(false);
    let callback: IntersectionObserverCallback | null = null;
    const observe = vi.fn();
    const disconnect = vi.fn();
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb;
      }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
      root = null;
      rootMargin = '';
      thresholds = [];
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);

    const host = renderComponent(InView, {});
    const root = host.querySelector<HTMLElement>('[data-motion="in-view"]')!;
    expect(root.getAttribute('data-visible')).toBe('false');
    expect(observe).toHaveBeenCalledTimes(1);

    const observer = callback as unknown as IntersectionObserverCallback;
    observer(
      [
        {
          isIntersecting: true,
          intersectionRatio: 1,
          target: root
        } as unknown as IntersectionObserverEntry
      ],
      {} as IntersectionObserver
    );
    flushSync();
    expect(root.getAttribute('data-visible')).toBe('true');
    expect(root.classList.contains('is-visible')).toBe(true);
    expect(disconnect).toHaveBeenCalled();
  });

  it('shows content immediately when IntersectionObserver is unavailable', () => {
    restoreMedia = installMatchMedia(false);
    vi.stubGlobal('IntersectionObserver', undefined);
    const host = renderComponent(InView, {});
    const root = host.querySelector<HTMLElement>('[data-motion="in-view"]')!;
    expect(root.getAttribute('data-visible')).toBe('true');
  });
});
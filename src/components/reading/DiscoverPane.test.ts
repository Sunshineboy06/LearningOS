import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import DiscoverPane from './DiscoverPane.svelte';
import type { BookshelfClient } from './bookshelfClient';
import { ENGLISH_PUSH_PRESETS, PEOPLE_DAILY_EPAPER_SOURCE, type BookshelfSettings } from '../../lib';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

async function wait(fn: () => void, ms = 1000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      fn();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 10));
    }
  }
  fn();
}

function makeClient(initial: BookshelfSettings): {
  client: BookshelfClient;
  saved: BookshelfSettings[];
} {
  let current = structuredClone(initial);
  const saved: BookshelfSettings[] = [];
  const client: BookshelfClient = {
    getDaily: async () => ({
      date: '2026-12-26',
      enabled: current.enabled,
      items: [],
      errors: []
    }),
    refresh: async () => ({
      date: '2026-12-26',
      enabled: current.enabled,
      items: [],
      errors: []
    }),
    getSettings: async () => structuredClone(current),
    setSettings: async (next) => {
      current = structuredClone(next);
      saved.push(structuredClone(next));
      return structuredClone(current);
    }
  };
  return { client, saved };
}

describe('DiscoverPane', () => {
  it('shows daily push source status and lets users add or remove a feed in one click', async () => {
    const initial: BookshelfSettings = {
      enabled: true,
      dailyLimit: 2,
      englishExam: 'kaoyan',
      sources: [PEOPLE_DAILY_EPAPER_SOURCE, ...ENGLISH_PUSH_PRESETS.kaoyan.sources]
    };
    const { client, saved } = makeClient(initial);
    const onGoDaily = vi.fn();

    app = mount(DiscoverPane, {
      target: document.body,
      props: { bookshelfClient: client, onGoDaily }
    });
    flushSync();

    await wait(() => {
      expect(document.body.textContent).toContain('今日推送源');
      expect(document.body.textContent).toContain('当前推送方向：考研英语');
      expect(document.body.textContent).toContain('Psyche');
      expect(document.body.textContent).toContain('Quanta Magazine');
    });

    // External site links stay valid and never wrap interactive toggle buttons.
    const siteLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('a.site'));
    expect(siteLinks.length).toBeGreaterThan(0);
    for (const link of siteLinks) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
      expect(link.querySelector('button')).toBeNull();
    }

    const toggleFor = (feedUrl: string) =>
      document.querySelector<HTMLButtonElement>(`button[data-push-feed="${feedUrl}"]`);

    const psycheBtn = toggleFor('https://psyche.co/feed.rss')!;
    const quantaBtn = toggleFor('https://www.quantamagazine.org/feed/')!;
    expect(psycheBtn).toBeTruthy();
    expect(quantaBtn).toBeTruthy();
    expect(psycheBtn.getAttribute('aria-pressed')).toBe('true');
    expect(psycheBtn.textContent).toContain('已加入今日推送');
    expect(quantaBtn.getAttribute('aria-pressed')).toBe('false');
    expect(quantaBtn.textContent).toContain('加入今日推送');

    // Add Quanta Magazine to daily push.
    quantaBtn.click();
    await wait(() => {
      expect(saved).toHaveLength(1);
      expect(saved[0].sources).toContain('https://www.quantamagazine.org/feed/');
      expect(toggleFor('https://www.quantamagazine.org/feed/')?.getAttribute('aria-pressed')).toBe('true');
    });

    // Remove it again.
    toggleFor('https://www.quantamagazine.org/feed/')!.click();
    await wait(() => {
      expect(saved).toHaveLength(2);
      expect(saved[1].sources).not.toContain('https://www.quantamagazine.org/feed/');
      expect(toggleFor('https://www.quantamagazine.org/feed/')?.getAttribute('aria-pressed')).toBe('false');
    });

    const goDailyBtn = document.querySelector<HTMLButtonElement>('[data-go-daily]');
    expect(goDailyBtn).toBeTruthy();
    goDailyBtn!.click();
    expect(onGoDaily).toHaveBeenCalledTimes(1);
  });
});

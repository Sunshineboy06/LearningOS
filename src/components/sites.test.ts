import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENGLISH_PUSH_DIRECTIONS, ENGLISH_PUSH_PRESETS, PEOPLE_DAILY_EPAPER_SOURCE } from '../lib';
import {
  DAILY_PUSH_SITES,
  SITE_GROUPS,
  SITE_LEVELS,
  buildDiscoverGroups,
  isSiteInPushSources,
  toggleSitePushSource
} from './sites';

describe('Bilibili English channel recommendations', () => {
  const group = SITE_GROUPS.find((g) => g.id === 'bilibili');

  it('exists with a meaningful set of channels', () => {
    expect(group).toBeDefined();
    expect(group!.sites.length).toBeGreaterThanOrEqual(6);
  });

  it('links every channel to a Bilibili space and names a 100k+ viewed representative video', () => {
    for (const site of group!.sites) {
      expect(site.url).toMatch(/^https:\/\/space\.bilibili\.com\/\d+$/);
      expect(site.import).toBe('none');
      expect(site.levels.length).toBeGreaterThan(0);
      expect(site.proof, `${site.name} needs a verified proof`).toBeTruthy();
      const wan = [...site.proof!.matchAll(/([\d.]+)\s*万/g)].map((m) => Number(m[1]));
      expect(Math.max(...wan), `${site.name} should have a 10万+ video`).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('Discover and daily push source integration', () => {
  it('covers every preset daily push English source and People Daily e-paper', () => {
    const feedUrls = new Set(DAILY_PUSH_SITES.map((s) => s.feedUrl).filter(Boolean));
    expect(feedUrls.has(PEOPLE_DAILY_EPAPER_SOURCE)).toBe(true);
    for (const dir of ENGLISH_PUSH_DIRECTIONS) {
      for (const source of ENGLISH_PUSH_PRESETS[dir].sources) {
        expect(feedUrls.has(source), `Missing discover entry for ${dir} source: ${source}`).toBe(true);
        const match = DAILY_PUSH_SITES.find((s) => s.feedUrl === source);
        expect(match?.pushDirections ?? []).toContain(dir);
      }
    }
    expect(SITE_LEVELS).toContain('考研');
    for (const site of DAILY_PUSH_SITES) {
      expect(site.image, `${site.name} must have a thumbnail image`).toBeTruthy();
      expect(existsSync(resolve(process.cwd(), 'public', site.image!)), `Missing public/${site.image}`).toBe(true);
    }
  });

  it('puts daily push sources first and prioritizes the active exam direction', () => {
    const groups = buildDiscoverGroups(null, 'toefl');
    expect(groups[0]?.id).toBe('daily-sources');
    const firstThreeFeeds = groups[0]!.sites.slice(0, 3).map((s) => s.feedUrl);
    for (const source of ENGLISH_PUSH_PRESETS.toefl.sources) {
      expect(firstThreeFeeds).toContain(source);
    }
  });

  it('matches and toggles push sources cleanly without duplicates', () => {
    const quanta = DAILY_PUSH_SITES.find((s) => s.feedUrl === 'https://www.quantamagazine.org/feed/')!;
    const base = {
      enabled: false,
      sources: [PEOPLE_DAILY_EPAPER_SOURCE],
      dailyLimit: 2,
      englishExam: 'kaoyan' as const
    };
    expect(isSiteInPushSources(quanta, base.sources)).toBe(false);

    const added = toggleSitePushSource(base, quanta);
    expect(added.added).toBe(true);
    expect(added.next.enabled).toBe(true);
    expect(added.next.sources).toEqual([PEOPLE_DAILY_EPAPER_SOURCE, quanta.feedUrl]);
    expect(isSiteInPushSources(quanta, added.next.sources)).toBe(true);

    const removed = toggleSitePushSource(added.next, quanta);
    expect(removed.added).toBe(false);
    expect(removed.next.sources).toEqual([PEOPLE_DAILY_EPAPER_SOURCE]);
  });
});

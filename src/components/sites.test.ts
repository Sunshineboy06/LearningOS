import { describe, expect, it } from 'vitest';
import { SITE_GROUPS } from './sites';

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

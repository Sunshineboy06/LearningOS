import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  clearLastLearningLocation,
  getLastLearningLocation,
  getPageViewStats,
  getSectionRoute,
  recordPageView,
  saveLastLearningLocation,
  saveSectionRoute,
  validateLastLearningLocation
} from './location';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([
    db.articleSummaries.clear(),
    db.spaces.clear(),
    db.pageViews.clear()
  ]);
});

describe('location memory & local PV stats (A4 + G3)', () => {
  it('persists section routes and last learning location', () => {
    expect(getSectionRoute('spaces')).toBeNull();
    saveSectionRoute('spaces', '#/spaces/sp-1?tab=knowledge');
    expect(getSectionRoute('spaces')).toBe('#/spaces/sp-1?tab=knowledge');

    const saved = saveLastLearningLocation({
      route: '#/read/art-1?page=4',
      label: '线性代数讲义 · 第 4 页',
      articleId: 'art-1',
      spaceId: 'sp-1',
      page: 4,
      scrollProgress: 0.42
    });
    expect(getLastLearningLocation()).toEqual(saved);

    clearLastLearningLocation();
    expect(getLastLearningLocation()).toBeNull();
  });

  it('validates last learning location against active articles and spaces in Dexie', async () => {
    const now = Date.now();
    await db.spaces.put({
      id: 'sp-1',
      name: '概率论',
      category: 'math',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    });
    await db.articleSummaries.put({
      id: 'art-1',
      title: '随机变量导论',
      kind: 'pdf',
      wordCount: 500,
      progress: 0.5,
      spaceId: 'sp-1',
      createdAt: now,
      updatedAt: now
    });

    saveLastLearningLocation({
      route: '#/read/art-1?page=2',
      label: '随机变量导论',
      articleId: 'art-1',
      spaceId: 'sp-1',
      page: 2
    });
    expect((await validateLastLearningLocation()).valid).toBe(false);
    await db.articles.put({id:'art-1',blocks:[{type:'p',text:'随机变量'}]});
    const ok = await validateLastLearningLocation();
    expect(ok.valid).toBe(true);
    expect(ok.location?.articleId).toBe('art-1');

    // Soft-deleted article makes location invalid.
    await db.articleSummaries.update('art-1', { deletedAt: now + 10 });
    const missingArticle = await validateLastLearningLocation();
    expect(missingArticle.valid).toBe(false);
    expect(missingArticle.reason).toBe('article_missing');

    // Space-only location becomes invalid when space is soft-deleted.
    saveLastLearningLocation({ route: '#/spaces/sp-1', label: '概率论' });
    expect((await validateLastLearningLocation()).valid).toBe(true);
    await db.spaces.update('sp-1', { deletedAt: now + 20 });
    const missingSpace = await validateLastLearningLocation();
    expect(missingSpace.valid).toBe(false);
    expect(missingSpace.reason).toBe('space_missing');

    // Malformed percent-encoding in route must not throw URIError.
    const malformed = await validateLastLearningLocation({
      route: '#/read/%E0%A4%A',
      label: '畸形路由',
      updatedAt: now
    });
    expect(malformed.valid).toBe(false);
    expect(malformed.reason).toBe('article_missing');
  });

  it('aggregates local page views within the 14-day ranking window', async () => {
    const now = new Date(2026, 4, 20, 12, 0, 0).getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    await recordPageView('#/read/art-1?page=2', { title: '微积分讲义', durationMs: 120_000, enteredAt: now - dayMs });
    await recordPageView('#/read/art-1?page=5', { title: '微积分讲义', durationMs: 180_000, enteredAt: now - 2 * dayMs });
    await recordPageView('#/spaces/sp-1?tab=exams', { title: '微积分空间', durationMs: 90_000, enteredAt: now - 3 * dayMs });
    // Older than 14 days: excluded.
    await recordPageView('#/settings', { title: '设置', durationMs: 30_000, enteredAt: now - 20 * dayMs });

    const stats = await getPageViewStats(14, now);
    expect(stats.totalViews).toBe(3);
    expect(stats.uniqueRoutes).toBe(2);
    expect(stats.topRoutes[0]).toMatchObject({
      route: '/read/art-1',
      category: 'reader',
      views: 2,
      totalDurationMs: 300_000
    });
    expect(stats.byCategory.map((c) => c.category)).toEqual(['reader', 'spaces']);
  });
});

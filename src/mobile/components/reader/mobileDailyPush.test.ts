import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getCompanionConfig: vi.fn(),
  fetchCompanionCatalog: vi.fn(),
  listLocalArticleIds: vi.fn(),
  syncSelectedFromCompanion: vi.fn()
}));

vi.mock('../../../lib', () => api);

import {
  localDateStamp,
  missingTodayPushItems,
  pullTodayDailyPush,
  todayPushItems,
  todayPushNotificationBody
} from './mobileDailyPush';

function pushItem(id: string, date: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    title: `Push ${id}`,
    kind: 'article',
    hasBinary: false,
    sizeBytes: 100,
    updatedAt: 1,
    dailyPush: {
      namespace: 'reading' as const,
      title: `Push ${id}`,
      url: `https://example.test/${id}`,
      contentHash: `hash-${id}`,
      date,
      source: '每日英文',
      summary: 'summary',
      minutes: 3
    },
    ...extra
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getCompanionConfig.mockReturnValue(null);
  api.fetchCompanionCatalog.mockResolvedValue({ items: [] });
  api.listLocalArticleIds.mockResolvedValue(new Set<string>());
  api.syncSelectedFromCompanion.mockResolvedValue({});
});

describe('mobileDailyPush', () => {
  it('formats local dates and selects only today push items', () => {
    expect(localDateStamp(new Date(2026, 11, 30))).toBe('2026-12-30');
    const items = [pushItem('a', '2026-12-30'), pushItem('b', '2026-12-29')];
    expect(todayPushItems(items, '2026-12-30').map((i) => i.id)).toEqual(['a']);
    expect(todayPushItems(items, '2026-12-31')).toEqual([]);
  });

  it('skips push items already cached locally', () => {
    const items = [pushItem('a', '2026-12-30'), pushItem('b', '2026-12-30')];
    expect(
      missingTodayPushItems(items, '2026-12-30', new Set(['a'])).map((i) => i.id)
    ).toEqual(['b']);
  });

  it('reports unpaired devices without touching the companion', async () => {
    const res = await pullTodayDailyPush({ date: '2026-12-30' });
    expect(res).toEqual({ paired: false, available: 0, pulled: [] });
    expect(api.fetchCompanionCatalog).not.toHaveBeenCalled();
  });

  it('pulls missing today push articles and reports counts', async () => {
    api.getCompanionConfig.mockReturnValue({ endpoints: [{ url: 'http://192.168.1.8:5202' }] });
    api.fetchCompanionCatalog.mockResolvedValue({
      items: [pushItem('a', '2026-12-30'), pushItem('b', '2026-12-30'), pushItem('old', '2026-12-29')]
    });
    api.listLocalArticleIds.mockResolvedValue(new Set(['a']));

    const res = await pullTodayDailyPush({ date: '2026-12-30' });
    expect(res).toEqual({ paired: true, available: 2, pulled: ['b'] });
    expect(api.syncSelectedFromCompanion).toHaveBeenCalledWith({
      articleIds: ['b'],
      syncLearningData: false,
      downloadBinaries: true
    });
  });

  it('builds a concise notification body for newly pulled push items', () => {
    expect(todayPushNotificationBody(1, ['Campus Life'])).toBe(
      '今天有 1 篇新的英文轻读：Campus Life'
    );
    expect(todayPushNotificationBody(3, ['Campus Life', 'Science Weekly'])).toBe(
      '今天有 3 篇新的英文轻读：Campus Life 等 3 篇'
    );
    expect(todayPushNotificationBody(2, [])).toBe('今天有 2 篇新的英文轻读，点开查看');
  });

  it('does not pull again when today push items are already local', async () => {
    api.getCompanionConfig.mockReturnValue({ endpoints: [{ url: 'http://192.168.1.8:5202' }] });
    api.fetchCompanionCatalog.mockResolvedValue({ items: [pushItem('a', '2026-12-30')] });
    api.listLocalArticleIds.mockResolvedValue(new Set(['a']));

    const res = await pullTodayDailyPush({ date: '2026-12-30' });
    expect(res).toEqual({ paired: true, available: 1, pulled: [] });
    expect(api.syncSelectedFromCompanion).not.toHaveBeenCalled();
  });
});

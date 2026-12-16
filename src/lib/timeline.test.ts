import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import {
  clearTimeline,
  listTimelineEvents,
  onTimelineChanged,
  recordTimelineEvent
} from './timeline';

beforeEach(async () => {
  await db.timelineEvents.clear();
});

describe('timeline (F1)', () => {
  it('records events, emits change signals, filters by space/type and paginates newest first', async () => {
    const spy = vi.fn();
    const unsub = onTimelineChanged(spy);

    await recordTimelineEvent({
      type: 'material_import',
      title: '导入线性代数教材',
      spaceId: 'sp-math',
      articleId: 'art-1',
      createdAt: 1_000
    });
    await recordTimelineEvent({
      type: 'flashcard_reviewed',
      title: '复习 10 张闪卡',
      spaceId: 'sp-math',
      durationSeconds: 180,
      createdAt: 2_000
    });
    await recordTimelineEvent({
      type: 'exam_completed',
      title: '完成英语模拟测验',
      spaceId: 'sp-eng',
      durationSeconds: 900,
      meta: { accuracy: 88 },
      createdAt: 3_000
    });

    expect(spy).toHaveBeenCalledTimes(3);

    const all = await listTimelineEvents();
    expect(all.map((e) => e.title)).toEqual([
      '完成英语模拟测验',
      '复习 10 张闪卡',
      '导入线性代数教材'
    ]);

    const mathOnly = await listTimelineEvents({ spaceId: 'sp-math' });
    expect(mathOnly).toHaveLength(2);

    const byType = await listTimelineEvents({ type: 'flashcard_reviewed' });
    expect(byType).toHaveLength(1);
    expect(byType[0].durationSeconds).toBe(180);

    const paged = await listTimelineEvents({ offset: 1, limit: 1 });
    expect(paged).toHaveLength(1);
    expect(paged[0].title).toBe('复习 10 张闪卡');

    const clearedMath = await clearTimeline('sp-math');
    expect(clearedMath).toBe(2);
    expect(await listTimelineEvents()).toHaveLength(1);

    const clearedAll = await clearTimeline();
    expect(clearedAll).toBe(1);
    expect(await listTimelineEvents()).toHaveLength(0);
    unsub();
  });
});

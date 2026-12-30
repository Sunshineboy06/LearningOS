import { beforeEach, describe, expect, it } from 'vitest';
import {
  LESSON_SESSIONS_STORAGE_KEY,
  lessonSessionStore
} from './lessonSessionStore.svelte';

beforeEach(() => {
  localStorage.clear();
  lessonSessionStore.reload();
});

describe('lessonSessionStore', () => {
  it('保存课堂记录到 localStorage，重新加载后仍可还原', () => {
    lessonSessionStore.upsert({
      sessionId: 'lesson-s1-live-1700000000000',
      spaceId: 's1',
      title: '高等数学',
      startedAt: 1700000000000,
      segments: [{ id: 'seg-1', timeMs: 1000, text: '极限定义' }],
      photos: [{ id: 'p1', timeMs: 2000, src: 'https://appassets.learningos.local/captures/s1/p1.jpg', caption: '板书 1' }],
      anchors: [{ id: 'a1', timeMs: 2500, tag: 'confused', text: '这里没听懂', segmentId: 'seg-1' }]
    });
    const raw = localStorage.getItem(LESSON_SESSIONS_STORAGE_KEY);
    expect(raw).toContain('极限定义');
    lessonSessionStore.reload();
    const record = lessonSessionStore.get('lesson-s1-live-1700000000000');
    expect(record?.spaceId).toBe('s1');
    expect(record?.segments).toHaveLength(1);
    expect(record?.photos[0].src).toContain('/captures/s1/p1.jpg');
    expect(record?.anchors[0].tag).toBe('confused');
  });

  it('后续补丁保留已有转写、照片和时长，只覆盖传入字段', () => {
    const id = 'lesson-s1-lesson-1-1700000000000';
    lessonSessionStore.upsert({
      sessionId: id,
      spaceId: 's1',
      lessonId: 'lesson-1',
      title: '第一讲',
      startedAt: 1700000000000,
      durationMs: 6000,
      segments: [{ id: 'seg-1', timeMs: 1000, text: '第一句' }],
      photos: [{ id: 'p1', timeMs: 2000, caption: '板书 1' }]
    });
    lessonSessionStore.upsert({
      sessionId: id,
      endedAt: 1700000010000,
      durationMs: 3000,
      photos: [{ id: 'p2', timeMs: 3000, caption: '板书 2' }]
    });
    const record = lessonSessionStore.get(id)!;
    expect(record.lessonId).toBe('lesson-1');
    expect(record.segments).toHaveLength(1);
    expect(record.photos.map((photo) => photo.id)).toEqual(['p2']);
    expect(record.durationMs).toBe(6000);
    expect(record.endedAt).toBe(1700000010000);
  });

  it('损坏的本机数据会被忽略，不影响新记录写入', () => {
    localStorage.setItem(LESSON_SESSIONS_STORAGE_KEY, '{bad json');
    lessonSessionStore.reload();
    expect(lessonSessionStore.list()).toEqual([]);
    localStorage.setItem(
      LESSON_SESSIONS_STORAGE_KEY,
      JSON.stringify([{ sessionId: '' }, { sessionId: 'ok', spaceId: 's1', title: '课', segments: 'bad' }])
    );
    lessonSessionStore.reload();
    expect(lessonSessionStore.list().map((item) => item.sessionId)).toEqual(['ok']);
    expect(lessonSessionStore.list()[0].segments).toEqual([]);
  });
});

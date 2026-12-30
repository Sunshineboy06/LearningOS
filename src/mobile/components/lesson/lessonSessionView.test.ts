import { describe, expect, it } from 'vitest';
import {
  buildLessonSessionViews,
  mergeTranscriptSegments,
  parseLessonSessionId,
  type LessonSessionRecord
} from './lessonSessionView';

const SPACES = [
  { id: 'demo-space-analysis', name: '空间解析几何' },
  { id: 'demo-space-analysis-adv', name: '高等空间解析' }
];

describe('parseLessonSessionId', () => {
  it('按已知课程编号解析直播课与课次编号及时间戳', () => {
    expect(
      parseLessonSessionId('lesson-demo-space-analysis-live-1798587163123', SPACES)
    ).toEqual({ spaceId: 'demo-space-analysis', startedAt: 1798587163123 });
    expect(
      parseLessonSessionId('lesson-demo-space-analysis-demo-lesson-analysis-3-1798557877101', SPACES)
    ).toEqual({
      spaceId: 'demo-space-analysis',
      lessonId: 'demo-lesson-analysis-3',
      startedAt: 1798557877101
    });
  });

  it('未知课程仍能拿到开始时间，无法判断时返回空对象', () => {
    expect(parseLessonSessionId('lesson-other-live-1798587163123', SPACES)).toEqual({
      spaceId: 'other',
      startedAt: 1798587163123
    });
    expect(parseLessonSessionId('plain-id', SPACES)).toEqual({});
  });
});

describe('buildLessonSessionViews', () => {
  const record: LessonSessionRecord = {
    sessionId: 'lesson-demo-space-analysis-live-1700000000000',
    spaceId: 'demo-space-analysis',
    title: '空间解析几何',
    startedAt: 1700000000000,
    endedAt: 1700000010000,
    durationMs: 9000,
    segments: [{ id: 'seg-1', timeMs: 1000, text: '第一句' }],
    photos: [{ id: 'board-1', timeMs: 2000, src: 'https://appassets.learningos.local/captures/a.jpg', caption: '板书 1' }],
    anchors: [],
    overview: null,
    createdAt: 1700000000000,
    updatedAt: 1700000010000
  };

  it('合并本机记录与原生扫描结果，旧录音没有记录也能显示', () => {
    const views = buildLessonSessionViews({
      spaceId: 'demo-space-analysis',
      spaceName: '空间解析几何',
      spaces: SPACES,
      lessons: [{ id: 'demo-lesson-analysis-3', title: '向量与平面' }],
      records: [record],
      assets: [
        {
          sessionId: record.sessionId,
          recordings: [
            {
              fileName: '0000-a.ogg',
              url: 'https://appassets.learningos.local/recordings/x/0000-a.ogg',
              bytes: 100,
              modifiedAt: 1700000000000
            }
          ],
          photos: []
        },
        {
          sessionId: 'lesson-demo-space-analysis-demo-lesson-analysis-3-1798557877101',
          recordings: [
            {
              fileName: 'old.ogg',
              url: 'https://appassets.learningos.local/recordings/y/old.ogg',
              bytes: 90,
              modifiedAt: 1798557877101
            }
          ],
          photos: [
            {
              fileName: 'old.jpg',
              url: 'https://appassets.learningos.local/captures/y/old.jpg',
              bytes: 80,
              modifiedAt: 1798557877101
            }
          ]
        }
      ]
    });

    expect(views).toHaveLength(2);
    const live = views.find((item) => item.sessionId === record.sessionId)!;
    expect(live.recordings).toHaveLength(1);
    expect(live.recordings[0].url).toContain('/recordings/x/0000-a.ogg');
    expect(live.photos).toHaveLength(1);
    expect(live.segments[0].text).toBe('第一句');
    expect(live.durationMs).toBe(9000);

    const legacy = views.find((item) => item.sessionId !== record.sessionId)!;
    expect(legacy.title).toBe('向量与平面');
    expect(legacy.startedAt).toBe(1798557877101);
    expect(legacy.recordings[0].fileName).toBe('old.ogg');
    expect(legacy.photos[0].src).toContain('/captures/y/old.jpg');
  });

  it('把记录里的照片与原生扫描照片按 URL 去重并归到对应课程', () => {
    const views = buildLessonSessionViews({
      spaceId: 'demo-space-analysis',
      spaceName: '空间解析几何',
      spaces: SPACES,
      lessons: [],
      records: [record],
      assets: [
        {
          sessionId: record.sessionId,
          recordings: [],
          photos: [
            {
              fileName: 'a.jpg',
              url: 'https://appassets.learningos.local/captures/a.jpg',
              bytes: 10,
              modifiedAt: 1
            },
            {
              fileName: 'b.jpg',
              url: 'https://appassets.learningos.local/captures/b.jpg',
              bytes: 10,
              modifiedAt: 2
            }
          ]
        }
      ]
    });
    expect(views[0].photos.map((photo) => photo.src)).toEqual([
      'https://appassets.learningos.local/captures/a.jpg',
      'https://appassets.learningos.local/captures/b.jpg'
    ]);
  });
});

describe('mergeTranscriptSegments', () => {
  it('按时间排序并去重，空文本不写入', () => {
    const list = [{ id: 'b', timeMs: 2000, text: '后一句' }];
    expect(mergeTranscriptSegments(list, { id: 'a', timeMs: 1000, text: '前一句' })).toEqual([
      { id: 'a', timeMs: 1000, text: '前一句' },
      { id: 'b', timeMs: 2000, text: '后一句' }
    ]);
    expect(mergeTranscriptSegments(list, { id: 'b', timeMs: 2000, text: '重复' })).toBe(list);
    expect(mergeTranscriptSegments(list, { id: 'c', timeMs: 3000, text: '   ' })).toBe(list);
    expect(mergeTranscriptSegments(list, { id: 'd', timeMs: 4000, text: '.' })).toBe(list);
    expect(mergeTranscriptSegments(list, { id: 'e', timeMs: 5000, text: '。' })).toBe(list);
  });
});

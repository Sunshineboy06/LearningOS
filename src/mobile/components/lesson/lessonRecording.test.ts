import { describe, expect, it } from 'vitest';
import {
  contentDurationMs,
  guessAudioMime,
  takeNewRecordingSegments
} from './lessonRecording';
import type { ClassRecordingSegment } from '../../bridge';

function segment(overrides: Partial<ClassRecordingSegment> = {}): ClassRecordingSegment {
  return {
    id: '0000-a.ogg',
    fileName: '0000-a.ogg',
    url: 'https://appassets.learningos.local/recordings/s/0000-a.ogg',
    startMs: 0,
    durationMs: 8000,
    bytes: 12000,
    complete: true,
    ...overrides
  };
}

describe('takeNewRecordingSegments', () => {
  it('只取新完成且足够长的分段，未完成的下轮再取', () => {
    const seen = new Set<string>();
    const state = {
      recording: true,
      paused: false,
      elapsedSec: 20,
      key: 's',
      segments: [
        segment({ id: 'a', startMs: 0 }),
        segment({ id: 'b', startMs: 8000, complete: false }),
        segment({ id: 'c', startMs: 4000, durationMs: 200, bytes: 20 }),
        segment({ id: 'd', startMs: 8000 })
      ]
    };
    expect(takeNewRecordingSegments(state, seen).map((item) => item.id)).toEqual(['a', 'd']);
    expect(takeNewRecordingSegments(state, seen)).toEqual([]);
    expect(seen.has('c')).toBe(true);
    expect(seen.has('b')).toBe(false);
  });

  it('空状态安全返回空数组', () => {
    expect(takeNewRecordingSegments(null, new Set())).toEqual([]);
    expect(takeNewRecordingSegments({ recording: false, paused: false, elapsedSec: 0 }, new Set())).toEqual([]);
  });
});

describe('guessAudioMime 与 contentDurationMs', () => {
  it('按扩展名识别音频类型', () => {
    expect(guessAudioMime('0000-a.ogg')).toBe('audio/ogg');
    expect(guessAudioMime('0000-a.m4a')).toBe('audio/mp4');
    expect(guessAudioMime('0000-a.wav')).toBe('audio/wav');
    expect(guessAudioMime('unknown')).toBe('audio/ogg');
  });

  it('取转写、照片与锚点的最晚时间', () => {
    expect(
      contentDurationMs({
        segments: [{ timeMs: 1000, durationMs: 8000 }],
        photos: [{ timeMs: 12000 }],
        anchors: [{ timeMs: 9000 }]
      })
    ).toBe(12000);
    expect(contentDurationMs({})).toBe(0);
  });
});

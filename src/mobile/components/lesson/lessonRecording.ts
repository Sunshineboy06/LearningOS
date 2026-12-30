import type { ClassRecordingSegment, ClassRecordingStatus } from '../../bridge';

export const MIN_TRANSCRIBE_SEGMENT_MS = 600;

/** 取出本轮新完成且有内容的录音分段；过短或空分段直接标记已处理。 */
export function takeNewRecordingSegments(
  state: ClassRecordingStatus | null | undefined,
  seen: Set<string>
): ClassRecordingSegment[] {
  const fresh: ClassRecordingSegment[] = [];
  for (const segment of state?.segments ?? []) {
    if (!segment?.id || !segment.fileName || !segment.url || !segment.complete) continue;
    if (seen.has(segment.id)) continue;
    seen.add(segment.id);
    if (!(segment.durationMs >= MIN_TRANSCRIBE_SEGMENT_MS) || !(segment.bytes > 0)) continue;
    fresh.push(segment);
  }
  return fresh.sort((a, b) => a.startMs - b.startMs);
}

export function guessAudioMime(fileName: string): string {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'ogg' || ext === 'opus') return 'audio/ogg';
  if (ext === 'm4a' || ext === 'aac' || ext === 'mp4') return 'audio/mp4';
  if (ext === 'mp3' || ext === 'mpeg') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'webm') return 'audio/webm';
  return 'audio/ogg';
}

export function contentDurationMs(input: {
  segments?: Array<{ timeMs: number; durationMs?: number }>;
  photos?: Array<{ timeMs: number }>;
  anchors?: Array<{ timeMs: number }>;
}): number {
  let max = 0;
  for (const segment of input.segments ?? []) {
    max = Math.max(max, segment.timeMs + (segment.durationMs ?? 0));
  }
  for (const photo of input.photos ?? []) max = Math.max(max, photo.timeMs);
  for (const anchor of input.anchors ?? []) max = Math.max(max, anchor.timeMs);
  return Math.max(0, Math.round(max));
}

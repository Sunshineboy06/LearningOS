import type { ClassAssetFile, ClassAssetSession } from '../../bridge';
import type { LessonAnchor, LessonBoardPhoto, LessonTranscriptSegment } from './MobileLiveTranscript.svelte';
import type { LessonOverview } from './MobileClassOverviewCard.svelte';

export interface LessonSessionRecord {
  sessionId: string;
  spaceId: string;
  lessonId?: string;
  title: string;
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  segments: LessonTranscriptSegment[];
  photos: LessonBoardPhoto[];
  anchors: LessonAnchor[];
  overview?: LessonOverview | null;
  overviewMarkdown?: string;
  audioPaths?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface LessonSessionView {
  sessionId: string;
  spaceId: string;
  lessonId?: string;
  title: string;
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  segments: LessonTranscriptSegment[];
  photos: LessonBoardPhoto[];
  anchors: LessonAnchor[];
  recordings: ClassAssetFile[];
  overview: LessonOverview | null;
  overviewMarkdown?: string;
}

export interface SessionSpaceRef {
  id: string;
  name: string;
}

export interface SessionLessonRef {
  id: string;
  title: string;
}

export interface ParsedSessionId {
  spaceId?: string;
  lessonId?: string;
  startedAt?: number;
}

/** 解析会话编号 `lesson-<spaceId>-<lessonId|live>-<timestamp>`，便于旧录音也能归到对应课程。 */
export function parseLessonSessionId(
  sessionId: string,
  spaces: SessionSpaceRef[]
): ParsedSessionId {
  const ordered = [...spaces].sort((a, b) => b.id.length - a.id.length);
  for (const space of ordered) {
    if (!space.id) continue;
    const prefix = `lesson-${space.id}-`;
    if (!sessionId.startsWith(prefix)) continue;
    const match = sessionId.slice(prefix.length).match(/^(.*)-(\d{10,})$/);
    if (!match) continue;
    const middle = match[1];
    return {
      spaceId: space.id,
      ...(middle && middle !== 'live' ? { lessonId: middle } : {}),
      startedAt: Number(match[2])
    };
  }
  const live = sessionId.match(/^lesson-(.+)-live-(\d{10,})$/);
  if (live) return { spaceId: live[1], startedAt: Number(live[2]) };
  const stamp = sessionId.match(/-(\d{10,})$/);
  return stamp ? { startedAt: Number(stamp[1]) } : {};
}

/** SenseVoice 等引擎在静音段常只返回句号/标点，这类结果不算有效转写。 */
export function hasTranscriptContent(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

export function mergeTranscriptSegments(
  list: LessonTranscriptSegment[],
  incoming: LessonTranscriptSegment
): LessonTranscriptSegment[] {
  if (!hasTranscriptContent(incoming.text) || list.some((item) => item.id === incoming.id)) return list;
  return [...list, incoming].sort((a, b) => a.timeMs - b.timeMs || a.id.localeCompare(b.id));
}

function recordingsFromPaths(paths: string[] | undefined): ClassAssetFile[] {
  return (paths ?? [])
    .filter((url) => typeof url === 'string' && url.trim())
    .map((url, index) => ({
      fileName: url.split('/').filter(Boolean).pop() ?? `part-${index + 1}.ogg`,
      url,
      bytes: 0,
      modifiedAt: 0
    }));
}

function photosFromAssets(files: ClassAssetFile[], existing: LessonBoardPhoto[]): LessonBoardPhoto[] {
  const seen = new Set(existing.map((photo) => photo.src).filter(Boolean));
  const extra: LessonBoardPhoto[] = [];
  for (const file of files) {
    if (seen.has(file.url)) continue;
    seen.add(file.url);
    extra.push({
      id: `asset-${file.fileName}`,
      timeMs: 0,
      src: file.url,
      caption: `板书 ${extra.length + 1}`
    });
  }
  return extra;
}

function contentDuration(record: LessonSessionRecord): number {
  let max = record.durationMs || 0;
  for (const segment of record.segments) {
    max = Math.max(max, segment.timeMs + (segment.durationMs ?? 0));
  }
  for (const photo of record.photos) max = Math.max(max, photo.timeMs);
  for (const anchor of record.anchors) max = Math.max(max, anchor.timeMs);
  return max;
}

export function buildLessonSessionViews(args: {
  spaceId: string | null;
  spaceName: string;
  spaces: SessionSpaceRef[];
  lessons: SessionLessonRef[];
  records: LessonSessionRecord[];
  assets: ClassAssetSession[];
}): LessonSessionView[] {
  const { spaceId, spaceName, spaces, lessons, records, assets } = args;
  if (!spaceId) return [];
  const assetById = new Map(assets.map((item) => [item.sessionId, item]));
  const lessonTitle = (id: string | undefined) =>
    id ? lessons.find((lesson) => lesson.id === id)?.title : undefined;
  const views = new Map<string, LessonSessionView>();

  for (const record of records) {
    const parsed = parseLessonSessionId(record.sessionId, spaces);
    const owner = record.spaceId || parsed.spaceId;
    if (owner !== spaceId) continue;
    const asset = assetById.get(record.sessionId);
    const lessonId = record.lessonId ?? parsed.lessonId;
    const recordings = asset?.recordings?.length
      ? [...asset.recordings]
      : recordingsFromPaths(record.audioPaths);
    const photos = [
      ...record.photos,
      ...(asset?.photos ? photosFromAssets(asset.photos, record.photos) : [])
    ];
    views.set(record.sessionId, {
      sessionId: record.sessionId,
      spaceId,
      ...(lessonId ? { lessonId } : {}),
      title: record.title?.trim() || lessonTitle(lessonId) || `${spaceName} · 课堂记录`,
      startedAt: record.startedAt || parsed.startedAt || record.createdAt,
      ...(record.endedAt ? { endedAt: record.endedAt } : {}),
      durationMs: contentDuration(record),
      segments: [...record.segments].sort((a, b) => a.timeMs - b.timeMs),
      photos,
      anchors: [...record.anchors].sort((a, b) => a.timeMs - b.timeMs),
      recordings,
      overview: record.overview ?? null,
      ...(record.overviewMarkdown ? { overviewMarkdown: record.overviewMarkdown } : {})
    });
  }

  for (const asset of assets) {
    if (views.has(asset.sessionId)) continue;
    const parsed = parseLessonSessionId(asset.sessionId, spaces);
    if (parsed.spaceId !== spaceId) continue;
    const lessonId = parsed.lessonId;
    const photos: LessonBoardPhoto[] = [];
    for (const file of asset.photos) {
      photos.push({
        id: `asset-${file.fileName}`,
        timeMs: 0,
        src: file.url,
        caption: `板书 ${photos.length + 1}`
      });
    }
    const modified = [...asset.recordings, ...asset.photos]
      .map((item) => item.modifiedAt)
      .filter((value) => value > 0);
    const startedAt =
      parsed.startedAt || (modified.length > 0 ? Math.min(...modified) : Date.now());
    views.set(asset.sessionId, {
      sessionId: asset.sessionId,
      spaceId,
      ...(lessonId ? { lessonId } : {}),
      title: lessonTitle(lessonId) || `${spaceName} · 课堂录音`,
      startedAt,
      durationMs: 0,
      segments: [],
      photos,
      anchors: [],
      recordings: [...asset.recordings],
      overview: null
    });
  }

  return [...views.values()].sort(
    (a, b) => b.startedAt - a.startedAt || b.sessionId.localeCompare(a.sessionId)
  );
}

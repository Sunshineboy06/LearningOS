import type { LessonSessionRecord } from './lessonSessionView';

export const LESSON_SESSIONS_STORAGE_KEY = 'lo.mobile.lesson.sessions.v1';
const MAX_SESSION_RECORDS = 80;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeRecord(value: unknown): LessonSessionRecord | null {
  const rec = asRecord(value);
  if (!rec || typeof rec.sessionId !== 'string' || !rec.sessionId.trim()) return null;
  const now = Date.now();
  const segments = Array.isArray(rec.segments)
    ? rec.segments
        .map(asRecord)
        .filter((item): item is Record<string, unknown> => Boolean(item))
        .filter(
          (item) => typeof item.id === 'string' && typeof item.text === 'string' && typeof item.timeMs === 'number'
        )
        .map((item) => ({
          id: item.id as string,
          timeMs: Math.max(0, Math.round(item.timeMs as number)),
          text: item.text as string,
          ...(typeof item.durationMs === 'number' ? { durationMs: item.durationMs } : {})
        }))
    : [];
  const photos = Array.isArray(rec.photos)
    ? rec.photos
        .map(asRecord)
        .filter((item): item is Record<string, unknown> => Boolean(item))
        .filter((item) => typeof item.id === 'string' && typeof item.timeMs === 'number')
        .map((item) => ({
          id: item.id as string,
          timeMs: Math.max(0, Math.round(item.timeMs as number)),
          ...(typeof item.src === 'string' ? { src: item.src } : {}),
          ...(typeof item.caption === 'string' ? { caption: item.caption } : {})
        }))
    : [];
  const anchors = Array.isArray(rec.anchors)
    ? rec.anchors
        .map(asRecord)
        .filter((item): item is Record<string, unknown> => Boolean(item))
        .filter(
          (item) =>
            typeof item.id === 'string' &&
            typeof item.timeMs === 'number' &&
            (item.tag === 'confused' || item.tag === 'important' || item.tag === 'revisit')
        )
        .map((item) => ({
          id: item.id as string,
          timeMs: Math.max(0, Math.round(item.timeMs as number)),
          tag: item.tag as 'confused' | 'important' | 'revisit',
          ...(typeof item.text === 'string' ? { text: item.text } : {}),
          ...(typeof item.segmentId === 'string' ? { segmentId: item.segmentId } : {})
        }))
    : [];
  return {
    sessionId: rec.sessionId as string,
    spaceId: typeof rec.spaceId === 'string' ? rec.spaceId : '',
    ...(typeof rec.lessonId === 'string' && rec.lessonId ? { lessonId: rec.lessonId } : {}),
    title: typeof rec.title === 'string' && rec.title.trim() ? rec.title : '课堂记录',
    startedAt: typeof rec.startedAt === 'number' ? rec.startedAt : now,
    ...(typeof rec.endedAt === 'number' ? { endedAt: rec.endedAt } : {}),
    durationMs: typeof rec.durationMs === 'number' ? Math.max(0, rec.durationMs) : 0,
    segments,
    photos,
    anchors,
    ...(rec.overview && typeof rec.overview === 'object' ? { overview: rec.overview as LessonSessionRecord['overview'] } : {}),
    ...(typeof rec.overviewMarkdown === 'string' ? { overviewMarkdown: rec.overviewMarkdown } : {}),
    ...(Array.isArray(rec.audioPaths)
      ? { audioPaths: rec.audioPaths.filter((item): item is string => typeof item === 'string') }
      : {}),
    createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : now,
    updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : now
  };
}

function readStored(): LessonSessionRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LESSON_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeRecord)
      .filter((item): item is LessonSessionRecord => Boolean(item))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SESSION_RECORDS);
  } catch {
    return [];
  }
}

export interface LessonSessionPatch {
  sessionId: string;
  spaceId?: string;
  lessonId?: string;
  title?: string;
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
  segments?: LessonSessionRecord['segments'];
  photos?: LessonSessionRecord['photos'];
  anchors?: LessonSessionRecord['anchors'];
  overview?: LessonSessionRecord['overview'];
  overviewMarkdown?: string;
  audioPaths?: string[];
}

class LessonSessionStore {
  records = $state<LessonSessionRecord[]>([]);

  constructor() {
    this.records = readStored();
  }

  list(): LessonSessionRecord[] {
    return this.records;
  }

  get(sessionId: string): LessonSessionRecord | undefined {
    return this.records.find((record) => record.sessionId === sessionId);
  }

  upsert(patch: LessonSessionPatch): LessonSessionRecord {
    const index = this.records.findIndex((record) => record.sessionId === patch.sessionId);
    const existing = index >= 0 ? this.records[index] : null;
    const now = Date.now();
    const lessonId = patch.lessonId ?? existing?.lessonId;
    const endedAt = patch.endedAt ?? existing?.endedAt;
    const overview = patch.overview !== undefined ? patch.overview : existing?.overview;
    const overviewMarkdown = patch.overviewMarkdown ?? existing?.overviewMarkdown;
    const audioPaths = patch.audioPaths ?? existing?.audioPaths;
    const next: LessonSessionRecord = {
      sessionId: patch.sessionId,
      spaceId: patch.spaceId ?? existing?.spaceId ?? '',
      ...(lessonId ? { lessonId } : {}),
      title: patch.title ?? existing?.title ?? '课堂记录',
      startedAt: patch.startedAt ?? existing?.startedAt ?? now,
      ...(endedAt ? { endedAt } : {}),
      durationMs: Math.max(0, patch.durationMs ?? 0, existing?.durationMs ?? 0),
      segments: patch.segments ?? existing?.segments ?? [],
      photos: patch.photos ?? existing?.photos ?? [],
      anchors: patch.anchors ?? existing?.anchors ?? [],
      ...(overview ? { overview } : {}),
      ...(overviewMarkdown ? { overviewMarkdown } : {}),
      ...(audioPaths ? { audioPaths } : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    const nextList =
      index >= 0
        ? this.records.map((record, i) => (i === index ? next : record))
        : [...this.records, next];
    nextList.sort((a, b) => b.updatedAt - a.updatedAt);
    this.records = nextList.slice(0, MAX_SESSION_RECORDS);
    this.persist();
    return next;
  }

  remove(sessionId: string): void {
    this.records = this.records.filter((record) => record.sessionId !== sessionId);
    this.persist();
  }

  reload(): void {
    this.records = readStored();
  }

  private persist(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(LESSON_SESSIONS_STORAGE_KEY, JSON.stringify(this.records));
    } catch {
      // 存储空间不足时保留内存态，不影响当前回看
    }
  }
}

export const lessonSessionStore = new LessonSessionStore();

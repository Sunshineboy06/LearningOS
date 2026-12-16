import { db } from './db';
import { timelineChanged } from './events';
import type { TimelineEvent, TimelineEventType } from './types';

export const onTimelineChanged = timelineChanged.subscribe;

export interface RecordTimelineEventInput {
  id?: string;
  type: TimelineEventType;
  title: string;
  detail?: string;
  spaceId?: string;
  articleId?: string;
  entityId?: string;
  durationSeconds?: number;
  meta?: Record<string, string | number | boolean | null>;
  createdAt?: number;
}

export interface ListTimelineEventsOptions {
  spaceId?: string;
  articleId?: string;
  type?: TimelineEventType;
  since?: number;
  until?: number;
  limit?: number;
  offset?: number;
}

export async function recordTimelineEvent(input: RecordTimelineEventInput): Promise<TimelineEvent> {
  const event: TimelineEvent = {
    id: input.id?.trim() || crypto.randomUUID(),
    type: input.type,
    title: input.title.trim() || '学习动态',
    ...(input.detail !== undefined && input.detail.trim() ? { detail: input.detail.trim() } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(input.articleId ? { articleId: input.articleId } : {}),
    ...(input.entityId ? { entityId: input.entityId } : {}),
    ...(input.durationSeconds !== undefined && Number.isFinite(input.durationSeconds) && input.durationSeconds >= 0
      ? { durationSeconds: Math.round(input.durationSeconds) }
      : {}),
    ...(input.meta ? { meta: { ...input.meta } } : {}),
    createdAt: input.createdAt !== undefined && Number.isFinite(input.createdAt) ? input.createdAt : Date.now()
  };

  await db.timelineEvents.put(event);
  timelineChanged.emit();
  return event;
}

export async function listTimelineEvents(opts: ListTimelineEventsOptions = {}): Promise<TimelineEvent[]> {
  let rows: TimelineEvent[];
  if (opts.spaceId) {
    rows = await db.timelineEvents.where('spaceId').equals(opts.spaceId).toArray();
  } else if (opts.type) {
    rows = await db.timelineEvents.where('type').equals(opts.type).toArray();
  } else if (opts.articleId) {
    rows = await db.timelineEvents.where('articleId').equals(opts.articleId).toArray();
  } else {
    rows = await db.timelineEvents.orderBy('createdAt').reverse().toArray();
  }

  const filtered = rows.filter((ev) => {
    if (opts.spaceId && ev.spaceId !== opts.spaceId) return false;
    if (opts.articleId && ev.articleId !== opts.articleId) return false;
    if (opts.type && ev.type !== opts.type) return false;
    if (opts.since !== undefined && ev.createdAt < opts.since) return false;
    if (opts.until !== undefined && ev.createdAt > opts.until) return false;
    return true;
  });

  filtered.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));

  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  if (opts.limit !== undefined && opts.limit >= 0) {
    return filtered.slice(offset, offset + Math.floor(opts.limit));
  }
  return offset > 0 ? filtered.slice(offset) : filtered;
}

export async function clearTimeline(spaceId?: string): Promise<number> {
  let removed: number;
  if (spaceId) {
    removed = await db.timelineEvents.where('spaceId').equals(spaceId).delete();
  } else {
    removed = await db.timelineEvents.count();
    await db.timelineEvents.clear();
  }
  if (removed > 0) timelineChanged.emit();
  return removed;
}

import { inquiriesChanged as changed } from './events';
import type { CreateInquiryInput, ListInquiriesFilter, UpdateInquiryPatch } from './inquiries';

import type { GapKind, Inquiry, InquiryStatus } from './types';
import { active, findActive, patchActive } from './study-utils';
import { db } from './db';
import { classifyInquiryKind } from './inquiry-kind';
import { recordTimelineEvent } from './timeline';

export async function createInquiry(input: CreateInquiryInput): Promise<Inquiry> {
  const now = Date.now();
  const row: Inquiry = { id: crypto.randomUUID(), status: 'open', createdAt: now, updatedAt: now, ...input, tags: input.tags?.slice() };
  row.kind = classifyInquiryKind(row.text);
  row.kindSource = 'rule';
  await db.inquiries.add(row);
  changed.emit();
  return row;
}

/** Newest first. */
export async function listInquiries(filter: ListInquiriesFilter = {}): Promise<Inquiry[]> {
  const statuses = filter.status === undefined ? undefined : ([] as InquiryStatus[]).concat(filter.status);
  const query = filter.query?.trim().toLowerCase();
  const list = (await db.inquiries.where('createdAt').between(filter.from ?? 0, filter.to ?? Number.MAX_SAFE_INTEGER, true, true).toArray())
    .filter(active)
    // Only project the override for lists. Undo retains the original user/AI classification.
    .map(r => r.stuckAt !== undefined ? { ...r, kind: 'knowledge' as const } : r)
    .filter((r) => (!filter.spaceId || r.spaceId === filter.spaceId) &&
      (!filter.lessonId || r.lessonId === filter.lessonId) &&
      (!filter.articleId || r.articleId === filter.articleId) &&
      (!statuses || (r.kind !== 'general' && statuses.includes(r.status))) &&
      (!filter.gapKind || r.gapKind === filter.gapKind) &&
      (filter.from === undefined || r.createdAt >= filter.from) &&
      (filter.to === undefined || r.createdAt <= filter.to) &&
      (!query || r.text.toLowerCase().includes(query)))
    .sort((a, b) => b.createdAt - a.createdAt);
  return filter.limit !== undefined ? list.slice(0, filter.limit) : list;
}

export async function getInquiry(id: string): Promise<Inquiry | undefined> {
  return findActive(db.inquiries, id);
}

/** Setting gapKind here marks gapSource 'user'. Moving to understood/verified sets resolvedAt. */
export async function updateInquiry(id: string, patch: UpdateInquiryPatch): Promise<Inquiry | undefined> {
  const now = Date.now();
  const extra: Partial<Inquiry> = { updatedAt: now };
  if (patch.kind) extra.kindSource = 'user';
  if (patch.tags) extra.tags = [...patch.tags];
  if ('gapKind' in patch) extra.gapSource = patch.gapKind ? 'user' : undefined;
  if (patch.status && patch.status !== 'open') {
    extra.resolvedAt = now;
    extra.stuckAt = undefined;
    extra.statusBeforeStuck = undefined;
  }
  if (patch.status === 'open') extra.resolvedAt = undefined;
  const next = await patchActive(db.inquiries, id, { ...patch, ...extra });
  if (next && extra.resolvedAt) await recordTimelineEvent({
    type: 'inquiry_resolved', entityId: id, spaceId: next.spaceId,
    title: (patch.status === 'verified' ? '已验证 · ' : '已懂 · ') + next.text.slice(0, 60)
  });
  if (next) changed.emit();
  return next;
}

export async function deleteInquiry(id: string): Promise<void> {
  if (await patchActive(db.inquiries, id, { deletedAt: Date.now() })) changed.emit();
}

/** On-demand AI classification (light tier). Never overrides a user-set gapKind. */
export async function classifyInquiryGap(id: string, signal?: AbortSignal): Promise<Inquiry> {
  signal?.throwIfAborted();
  const row = await getInquiry(id);
  if (!row) throw new Error('找不到这个问题');
  if (row.gapSource === 'user') return row;
  const context = row.sessionId ? await db.chatMessages.where('sessionId').equals(row.sessionId).sortBy('createdAt') : [];
  const index = context.findIndex(m => m.id === row.messageId);
  const turns = context.slice(Math.max(index - 4, 0), index < 0 ? 6 : index + 3).map(m => [m.role, m.content]);
  const { ask, parseResult } = await import('./study-ai');
  const result = await ask('light', 'insight', '按问题和对话分类，只返回 JSON {"kind":"knowledge","gapKind":"分类"}。概览、操作或闲聊用 general，知识卡点用 knowledge。gapKind 可选 ' + gaps.join(', '),
    JSON.stringify({ text: row.text, turns }), { signal, spaceId: row.spaceId });
  const raw = result.text.trim();
  const { gapKind, kind } = isGap(raw) ? { gapKind: raw, kind: undefined }
    : parseResult<{gapKind?: unknown; kind?: unknown}>(raw) ?? {};
  if (!isGap(gapKind) && kind !== 'general') throw new Error('未识别的问题类别');
  const next = await db.transaction('rw', db.inquiries, async () => {
    const latest = await getInquiry(id);
    if (!latest) throw new Error('问题已删除');
    if (latest.gapSource === 'user') return latest;
    const updated: Inquiry = { ...latest, updatedAt: Date.now() };
    if (isGap(gapKind)) {
      updated.gapKind = gapKind;
      updated.gapSource = 'ai';
    }
    if (latest.kindSource !== 'user' && (kind === 'general' || kind === 'knowledge')) {
      updated.kind = kind;
      updated.kindSource = 'ai';
    }
    await db.inquiries.put(updated);
    return updated;
  });
  changed.emit();
  return next;
}

/**
 * "最近值得再看一眼": up to `limit` (default 3) open inquiries from the last 14 days, preferring
 * ones linked to a lesson or page, oldest unresolved first. Empty when there is nothing.
 */
export async function getRevisitInquiries(limit = 3, now = Date.now()): Promise<Inquiry[]> {
  const since = now - 14 * 86_400_000;
  const rows = (await listInquiries({ status: 'open' })).filter(q =>
    q.stuckAt !== undefined || (q.createdAt >= since && q.createdAt <= now - 86_400_000));
  const ids = [...new Set(rows.flatMap(q => q.spaceId ? [q.spaceId] : []))];
  const courses = new Set((await db.spaces.bulkGet(ids)).filter(active).map(s => s.id));
  return rows.filter(q => !q.spaceId || courses.has(q.spaceId))
    .sort((a, b) => (b.stuckAt ?? -1) - (a.stuckAt ?? -1) ||
      Number(Boolean(b.lessonId || b.page)) - Number(Boolean(a.lessonId || a.page)) || a.createdAt - b.createdAt)
    .slice(0, limit);
}

const gaps: GapKind[] = ['concept_missing', 'misconception', 'reasoning_gap', 'fluency', 'curiosity'];
export function isGap(value: unknown): value is GapKind {
  return gaps.includes(value as GapKind);
}

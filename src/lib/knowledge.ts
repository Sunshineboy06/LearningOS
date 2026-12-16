import { db } from './db';
import { knowledgeChanged, timelineChanged, trashChanged } from './events';
import type {
  Flashcard,
  KnowledgePoint,
  TimelineEvent,
  TrashItem
} from './types';

const TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PRIOR_MEAN = 0.35;
const PRIOR_STRENGTH = 2.5;
const WEAK_THRESHOLD = 75;
const MASTERED_THRESHOLD = 85;
const LEARNING_THRESHOLD = 60;

export const onKnowledgeChanged = knowledgeChanged.subscribe;

export type KnowledgeMasteryLevel = 'unstarted' | 'weak' | 'learning' | 'mastered';

export interface CreateKnowledgePointInput {
  spaceId: string;
  name: string;
  description?: string;
  parentId?: string | null;
  level?: number;
  masteryScore?: number;
}

export interface UpdateKnowledgePointPatch {
  name?: string;
  description?: string;
  parentId?: string | null;
  level?: number;
  masteryScore?: number;
}

export interface KnowledgeMasteryDetail {
  id: string;
  name: string;
  parentId: string | null;
  level: number;
  masteryScore: number;
  attemptCount: number;
  correctCount: number;
  accuracy: number;
  flashcardCount: number;
  status: KnowledgeMasteryLevel;
}

export interface SpaceMasterySummary {
  spaceId: string;
  overallMastery: number;
  totalCount: number;
  masteredCount: number;
  learningCount: number;
  weakCount: number;
  unstartedCount: number;
  points: KnowledgeMasteryDetail[];
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

function flashcardMasteryRatio(card: Flashcard): number {
  const { reps, lapses, stability, state } = card.srs;
  if (reps <= 0 && stability <= 0) return 0.15;
  const stabilityFactor = 1 - Math.exp(-Math.max(0, stability) / 14);
  const repFactor = reps > 0
    ? (reps / (reps + 2)) * Math.max(0.3, 1 - lapses / (reps + 2))
    : 0;
  const stateBonus = state === 2 ? 0.1 : 0;
  return Math.max(0, Math.min(1, 0.55 * stabilityFactor + 0.35 * repFactor + stateBonus));
}

/**
 * Compute 0..100 mastery score combining:
 * 1. Historical attempt accuracy with Bayesian confidence smoothing (prevents 1/1 -> 100)
 * 2. Linked flashcards' FSRS stability, reps, lapses, and review state
 */
export function computeKnowledgeMastery(
  attemptCount: number,
  correctCount: number,
  linkedCards: Flashcard[],
  fallbackScore = 0
): number {
  const attempts = Math.max(0, attemptCount);
  const corrects = Math.max(0, Math.min(attempts, correctCount));
  const hasPractice = attempts > 0;
  const hasCards = linkedCards.length > 0;

  if (!hasPractice && !hasCards) {
    return clampScore(fallbackScore);
  }

  let practiceRatio = 0;
  let practiceWeight = 0;
  if (hasPractice) {
    practiceRatio = (corrects + PRIOR_MEAN * PRIOR_STRENGTH) / (attempts + PRIOR_STRENGTH);
    const confidence = attempts / (attempts + 3);
    practiceWeight = 0.65 * (0.5 + 0.5 * confidence);
  }

  let cardRatio = 0;
  let cardWeight = 0;
  if (hasCards) {
    let sum = 0;
    let totalReps = 0;
    for (const card of linkedCards) {
      sum += flashcardMasteryRatio(card);
      totalReps += Math.max(0, card.srs.reps);
    }
    cardRatio = sum / linkedCards.length;
    const confidence = totalReps > 0 ? totalReps / (totalReps + 4) : 0.15;
    cardWeight = 0.35 * (0.4 + 0.6 * confidence);
  }

  const totalWeight = practiceWeight + cardWeight;
  if (totalWeight <= 0) return clampScore(fallbackScore);
  const blended = (practiceRatio * practiceWeight + cardRatio * cardWeight) / totalWeight;
  return clampScore(blended * 100);
}

export function classifyMasteryStatus(
  point: Pick<KnowledgePoint, 'masteryScore' | 'attemptCount'>,
  flashcardCount = 0
): KnowledgeMasteryLevel {
  if (point.attemptCount <= 0 && flashcardCount === 0 && point.masteryScore <= 0) {
    return 'unstarted';
  }
  if (point.masteryScore >= MASTERED_THRESHOLD) return 'mastered';
  if (point.masteryScore >= LEARNING_THRESHOLD) return 'learning';
  return 'weak';
}

async function recordMasteryTimeline(
  point: KnowledgePoint,
  prevScore: number,
  detail: string,
  meta?: Record<string, string | number | boolean | null>
): Promise<void> {
  const event: TimelineEvent = {
    id: crypto.randomUUID(),
    type: 'knowledge_updated',
    title: `知识点掌握度更新：${point.name}`,
    detail,
    spaceId: point.spaceId,
    entityId: point.id,
    meta: {
      kind: 'mastery_change',
      prevScore,
      nextScore: point.masteryScore,
      delta: point.masteryScore - prevScore,
      ...meta
    },
    createdAt: Date.now()
  };
  await db.timelineEvents.add(event);
  timelineChanged.emit();
}

export async function listKnowledgePoints(spaceId: string): Promise<KnowledgePoint[]> {
  const rows = await db.knowledgePoints.where('spaceId').equals(spaceId).toArray();
  return rows
    .filter((kp) => kp.deletedAt === undefined)
    .sort((a, b) => {
      if (a.level !== b.level) return a.level - b.level;
      return a.createdAt - b.createdAt;
    });
}

export async function createKnowledgePoint(input: CreateKnowledgePointInput): Promise<KnowledgePoint> {
  const name = input.name.trim();
  if (!name) throw new Error('知识点名称不能为空');
  const spaceId = input.spaceId.trim();
  if (!spaceId) throw new Error('必须指定所属课程');

  let level = input.level;
  let parentId: string | null = input.parentId ?? null;
  if (parentId) {
    const parent = await db.knowledgePoints.get(parentId);
    if (!parent || parent.deletedAt !== undefined || parent.spaceId !== spaceId) {
      parentId = null;
    } else if (level === undefined) {
      level = parent.level + 1;
    }
  }

  const now = Date.now();
  const kp: KnowledgePoint = {
    id: crypto.randomUUID(),
    spaceId,
    parentId,
    name,
    description: input.description?.trim() ?? '',
    level: Math.max(1, Math.round(level ?? 1)),
    masteryScore: clampScore(input.masteryScore ?? 0),
    attemptCount: 0,
    correctCount: 0,
    createdAt: now,
    updatedAt: now
  };

  await db.knowledgePoints.add(kp);
  knowledgeChanged.emit();
  return kp;
}

export async function updateKnowledgePoint(
  id: string,
  patch: UpdateKnowledgePointPatch
): Promise<KnowledgePoint | undefined> {
  const existing = await db.knowledgePoints.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) throw new Error('知识点名称不能为空');

  let nextParentId = patch.parentId !== undefined ? patch.parentId : (existing.parentId ?? null);
  if (nextParentId === id) {
    throw new Error('知识点不能将自身设为父节点');
  }
  let nextLevel = patch.level !== undefined ? Math.max(1, Math.round(patch.level)) : existing.level;
  if (patch.parentId !== undefined && nextParentId) {
    const parent = await db.knowledgePoints.get(nextParentId);
    if (!parent || parent.deletedAt !== undefined || parent.spaceId !== existing.spaceId) {
      nextParentId = null;
    } else {
      // Traverse ancestor chain to prevent multi-hop cycles (e.g. A -> B -> A)
      const visited = new Set<string>([id]);
      let cursor: KnowledgePoint | undefined = parent;
      let hops = 0;
      while (cursor && hops < 64) {
        if (visited.has(cursor.id)) {
          throw new Error('知识点层级不能形成循环依赖');
        }
        visited.add(cursor.id);
        if (!cursor.parentId) break;
        cursor = await db.knowledgePoints.get(cursor.parentId);
        hops++;
      }
      if (patch.level === undefined) {
        nextLevel = parent.level + 1;
      }
    }
  }

  const nextScore = patch.masteryScore !== undefined
    ? clampScore(patch.masteryScore)
    : existing.masteryScore;

  const updated: KnowledgePoint = {
    ...existing,
    name: nextName,
    description: patch.description !== undefined ? patch.description.trim() : existing.description,
    parentId: nextParentId,
    level: nextLevel,
    masteryScore: nextScore,
    updatedAt: Date.now()
  };

  await db.knowledgePoints.put(updated);
  knowledgeChanged.emit();

  if (nextScore !== existing.masteryScore) {
    await recordMasteryTimeline(
      updated,
      existing.masteryScore,
      `掌握度调整为 ${nextScore}%（原 ${existing.masteryScore}%）`
    );
  }

  return updated;
}

export async function deleteKnowledgePoint(id: string): Promise<boolean> {
  const existing = await db.knowledgePoints.get(id);
  if (!existing || existing.deletedAt !== undefined) return false;

  const now = Date.now();
  const updated: KnowledgePoint = {
    ...existing,
    deletedAt: now,
    updatedAt: now
  };
  const trashItem: TrashItem = {
    id: `knowledge_point:${existing.id}`,
    entityType: 'knowledge_point',
    entityId: existing.id,
    title: existing.name,
    spaceId: existing.spaceId,
    snapshot: existing,
    deletedAt: now,
    expiresAt: now + TRASH_TTL_MS
  };

  await db.transaction('rw', db.knowledgePoints, db.trashItems, async () => {
    await db.knowledgePoints.put(updated);
    await db.trashItems.put(trashItem);
  });

  knowledgeChanged.emit();
  trashChanged.emit();
  return true;
}

export async function applyKnowledgeAttemptInTx(
  kpId: string,
  correct: boolean,
  weight = 1
): Promise<KnowledgePoint | undefined> {
  const existing = await db.knowledgePoints.get(kpId);
  if (!existing || existing.deletedAt !== undefined) return undefined;

  const safeWeight = Number.isFinite(weight) ? Math.max(0.25, Math.min(5, weight)) : 1;
  const attemptCount = roundTwo(existing.attemptCount + safeWeight);
  const correctCount = roundTwo(existing.correctCount + (correct ? safeWeight : 0));

  const linkedCards = (await db.flashcards.where('knowledgePointId').equals(kpId).toArray())
    .filter((card) => card.deletedAt === undefined);

  const nextScore = computeKnowledgeMastery(attemptCount, correctCount, linkedCards, existing.masteryScore);
  const now = Date.now();
  const updated: KnowledgePoint = {
    ...existing,
    attemptCount,
    correctCount,
    masteryScore: nextScore,
    updatedAt: now
  };

  await db.knowledgePoints.put(updated);
  const event: TimelineEvent = {
    id: crypto.randomUUID(),
    type: 'knowledge_updated',
    title: `知识点掌握度更新：${updated.name}`,
    detail: `${correct ? '答对' : '答错'}练习，掌握度 ${existing.masteryScore}% → ${nextScore}%`,
    spaceId: updated.spaceId,
    entityId: updated.id,
    meta: {
      kind: 'mastery_change',
      prevScore: existing.masteryScore,
      nextScore,
      delta: nextScore - existing.masteryScore,
      correct,
      weight: safeWeight
    },
    createdAt: now
  };
  await db.timelineEvents.add(event);
  return updated;
}

export async function recordKnowledgeAttempt(
  kpId: string,
  correct: boolean,
  weight = 1
): Promise<KnowledgePoint | undefined> {
  const updated = await db.transaction(
    'rw',
    db.knowledgePoints,
    db.flashcards,
    db.timelineEvents,
    () => applyKnowledgeAttemptInTx(kpId, correct, weight)
  );
  if (updated) {
    knowledgeChanged.emit();
    timelineChanged.emit();
  }
  return updated;
}

export async function recalculateSpaceMastery(spaceId: string): Promise<SpaceMasterySummary> {
  const [points, spaceCards] = await Promise.all([
    listKnowledgePoints(spaceId),
    db.flashcards.where('spaceId').equals(spaceId).toArray()
  ]);

  const cardsByKp = new Map<string, Flashcard[]>();
  for (const card of spaceCards) {
    if (card.deletedAt !== undefined || !card.knowledgePointId) continue;
    const list = cardsByKp.get(card.knowledgePointId) ?? [];
    list.push(card);
    cardsByKp.set(card.knowledgePointId, list);
  }

  const now = Date.now();
  const changedPoints: Array<{ prev: number; point: KnowledgePoint }> = [];
  const details: KnowledgeMasteryDetail[] = [];

  for (const kp of points) {
    const linkedCards = cardsByKp.get(kp.id) ?? [];
    const computed = computeKnowledgeMastery(kp.attemptCount, kp.correctCount, linkedCards, kp.masteryScore);
    let current = kp;
    if (computed !== kp.masteryScore) {
      current = { ...kp, masteryScore: computed, updatedAt: now };
      changedPoints.push({ prev: kp.masteryScore, point: current });
    }
    const accuracy = current.attemptCount > 0
      ? Math.round((current.correctCount / current.attemptCount) * 100)
      : 0;
    details.push({
      id: current.id,
      name: current.name,
      parentId: current.parentId ?? null,
      level: current.level,
      masteryScore: current.masteryScore,
      attemptCount: current.attemptCount,
      correctCount: current.correctCount,
      accuracy,
      flashcardCount: linkedCards.length,
      status: classifyMasteryStatus(current, linkedCards.length)
    });
  }

  if (changedPoints.length > 0) {
    await db.knowledgePoints.bulkPut(changedPoints.map((c) => c.point));
    knowledgeChanged.emit();

    const avgAfter = Math.round(
      details.reduce((sum, item) => sum + item.masteryScore, 0) / Math.max(1, details.length)
    );
    const event: TimelineEvent = {
      id: crypto.randomUUID(),
      type: 'knowledge_updated',
      title: '重新计算课程掌握度',
      detail: `已更新 ${changedPoints.length} 个知识点，当前综合掌握度 ${avgAfter}%`,
      spaceId,
      meta: { kind: 'mastery_change', updatedCount: changedPoints.length, overallMastery: avgAfter },
      createdAt: now
    };
    await db.timelineEvents.add(event);
    timelineChanged.emit();
  }

  const totalCount = details.length;
  const overallMastery = totalCount > 0
    ? Math.round(details.reduce((sum, item) => sum + item.masteryScore, 0) / totalCount)
    : 0;

  let masteredCount = 0;
  let learningCount = 0;
  let weakCount = 0;
  let unstartedCount = 0;
  for (const item of details) {
    if (item.status === 'mastered') masteredCount++;
    else if (item.status === 'learning') learningCount++;
    else if (item.status === 'weak') weakCount++;
    else unstartedCount++;
  }

  return {
    spaceId,
    overallMastery,
    totalCount,
    masteredCount,
    learningCount,
    weakCount,
    unstartedCount,
    points: details
  };
}

export async function getSpaceWeakPoints(spaceId: string, limit = 5): Promise<KnowledgePoint[]> {
  const maxItems = Math.max(1, Math.round(limit));
  const points = await listKnowledgePoints(spaceId);
  return points
    .filter((kp) => kp.masteryScore < WEAK_THRESHOLD)
    .sort((a, b) => {
      // Prioritize attempted weak points slightly over unstarted 0-score points if both very low,
      // otherwise strictly lowest masteryScore first, then more wrong attempts first.
      if (a.masteryScore !== b.masteryScore) return a.masteryScore - b.masteryScore;
      const wrongA = a.attemptCount - a.correctCount;
      const wrongB = b.attemptCount - b.correctCount;
      if (wrongA !== wrongB) return wrongB - wrongA;
      return a.createdAt - b.createdAt;
    })
    .slice(0, maxItems);
}

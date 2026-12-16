import { db } from '../db';
import { active } from '../study-utils';
import type { ExamScopeOptions, ScopedQuestion } from '../exam-practice';

export async function practiceScope(planId: string) {
  const plan = await db.examPlans.get(planId);
  if (!active(plan)) throw new Error('找不到这场考试，请检查考试是否已删除。');
  // Read the stored selector before removing deleted lessons. A stale nonempty selector must
  // never turn into "all lessons".
  const spaces = (await db.spaces.bulkGet(plan.spaceIds)).filter(active);
  const ids = spaces.map(s => s.id);
  const [lessons, points] = await Promise.all([
    db.lessons.where('spaceId').anyOf(ids).and(active).toArray(),
    db.knowledgePoints.where('spaceId').anyOf(ids).and(active).toArray()
  ]);
  const selected = new Set(plan.lessonIds);
  const inScope = lessons.filter(l => !selected.size || selected.has(l.id));
  const courseOrder = new Map(ids.map((id, i) => [id, i]));
  const compareLessons = (a: typeof lessons[number], b: typeof lessons[number]) =>
    courseOrder.get(a.spaceId)! - courseOrder.get(b.spaceId)! || a.index - b.index;
  return {
    plan, ids, points, selected, compareLessons,
    lessons: inScope.sort(compareLessons),
    lessonById: new Map(lessons.map(l => [l.id, l])),
    pointById: new Map(points.map(p => [p.id, p]))
  };
}

export async function questionPool(planId: string, opts: ExamScopeOptions = {}) {
  const scope = await practiceScope(planId);
  const { ids, selected, pointById, lessonById } = scope;
  const pointIds = new Set(scope.plan.knowledgePointIds);
  const candidates: ScopedQuestion[] = await db.questionBank.where('spaceId').anyOf(ids).and(active).toArray();
  let unassignedCount = 0;
  const questions = candidates.filter(q => {
    if (!q.lessonId) {
      if (!selected.size) return true;
      unassignedCount++;
      return opts.includeUnassigned === true;
    }
    if (lessonById.get(q.lessonId)?.spaceId !== q.spaceId) return false;
    return !selected.size || selected.has(q.lessonId) || Boolean(q.knowledgePointId &&
      pointIds.has(q.knowledgePointId) && pointById.get(q.knowledgePointId)?.spaceId === q.spaceId);
  });
  return { ...scope, questions, unassignedCount };
}

export type Pool = Awaited<ReturnType<typeof questionPool>>;

export async function scopedWrongs(pool: Pool) {
  const questions = new Map(pool.questions.map(q => [q.id, q.spaceId]));
  return db.wrongQuestions.where('spaceId').anyOf(pool.ids)
    .and(w => active(w) && questions.get(w.questionId) === w.spaceId).toArray();
}

export function practiceTags(examPlanId: string, opts: ExamScopeOptions) {
  return { examPlanId, ...(opts.includeUnassigned ? { includeUnassigned: true } : {}) };
}

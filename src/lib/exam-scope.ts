import { db } from './db';
import { active } from './study-utils';
import type { ExamPlan } from './types';

export function examScopeKey(plan: ExamPlan) {
  return JSON.stringify([plan.id, plan.spaceIds, plan.lessonIds, plan.referenceArticleIds,
    plan.knowledgePointIds, plan.scopeText]);
}

export async function scopeLessons(plan: ExamPlan) {
  const courses = new Set(plan.spaceIds);
  const selected = new Set(plan.lessonIds);
  const lessons = await db.lessons.where('spaceId').anyOf([...courses]).and(active).toArray();
  const matching = lessons.filter(l => selected.has(l.id));
  // Legacy plans can retain only stale IDs after a course switch.
  return (matching.length ? matching : lessons).sort((a,b) => a.date.localeCompare(b.date) || a.index - b.index);
}

export async function normalizePlan(plan: ExamPlan) {
  const courses = new Set(plan.spaceIds);
  const [lessons, points, articles] = await Promise.all([
    db.lessons.bulkGet(plan.lessonIds), db.knowledgePoints.bulkGet(plan.knowledgePointIds),
    db.articleSummaries.bulkGet(plan.referenceArticleIds)
  ]);
  return { ...plan,
    lessonIds: lessons.filter(active).filter(l => courses.has(l.spaceId)).map(l => l.id),
    knowledgePointIds: points.filter(active).filter(p => courses.has(p.spaceId)).map(p => p.id),
    referenceArticleIds: articles.filter(active).filter(a => !a.spaceId || courses.has(a.spaceId)).map(a => a.id)
  };
}

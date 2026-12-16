import { db } from '../db';
import type {
  ExamDrillItem, ExamPracticeOverview, ExamScopeOptions, ExamWeakSpot, ScopedDiagnosticSession, ScopedMockExam
} from '../exam-practice';
import { questionPool, scopedWrongs } from './scope';

type Bucket = { attempts: number; correct: number };

function add(buckets: Map<string, Bucket>, id: string, correct: boolean) {
  const b = buckets.get(id) ?? { attempts: 0, correct: 0 };
  b.attempts++;
  if (correct) b.correct++;
  buckets.set(id, b);
}

async function progress(planId: string, opts: ExamScopeOptions) {
  const pool = await questionPool(planId, opts);
  const questions = new Map(pool.questions.map(q => [q.id, q]));
  const [wrongs, sessions, exams, events] = await Promise.all([
    scopedWrongs(pool),
    db.diagnosticSessions.where('spaceId').anyOf(pool.plan.spaceIds).toArray(),
    db.exams.where('spaceId').anyOf(pool.plan.spaceIds)
      .and(e => e.deletedAt === undefined && e.status === 'submitted').toArray(),
    db.timelineEvents.where('type').equals('exercise_completed')
      .and(e => e.meta?.kind === 'bank_attempt' && questions.has(e.entityId ?? '')).toArray()
  ]);
  const latest = sessions.filter((s: ScopedDiagnosticSession) => s.examPlanId === planId &&
    s.status === 'completed' && s.completedAt !== undefined)
    .sort((a, b) => b.completedAt! - a.completedAt! || b.startedAt - a.startedAt)[0];
  const mock = exams.filter((e: ScopedMockExam) => e.examPlanId === planId && e.submittedAt !== undefined)
    .sort((a, b) => b.submittedAt! - a.submittedAt!)[0];

  const lessons = new Map<string, Bucket>();
  const points = new Map<string, Bucket>();
  const correctIds = new Set<string>();
  // Count each answer once, using its owning record. Wrong-book history mirrors these attempts.
  function record(questionId: string, correct: boolean, at: number, baseline = false) {
    const q = questions.get(questionId);
    if (!q) return;
    if (correct) correctIds.add(questionId);
    if (!latest || (!baseline && at < latest.completedAt!)) return;
    if (q.lessonId) add(lessons, q.lessonId, correct);
    if (q.knowledgePointId && pool.pointById.get(q.knowledgePointId)?.spaceId === q.spaceId) {
      add(points, q.knowledgePointId, correct);
    }
  }
  for (const s of sessions) {
    for (const a of s.answers) record(a.questionId, a.correct, a.answeredAt, s.id === latest?.id);
  }
  for (const e of exams) {
    for (const item of e.items) {
      if (item.correct !== undefined && item.userAnswer?.trim()) {
        record(item.questionId, item.correct, item.answeredAt ?? e.submittedAt ?? e.updatedAt);
      }
    }
  }
  for (const e of events) record(e.entityId!, e.meta!.correct === true, e.createdAt);
  for (const w of wrongs) {
    const history = (w as typeof w & { attempts?: { correct: boolean }[] }).attempts;
    if (w.consecutiveCorrect || w.status === 'mastered' || history?.some(a => a.correct)) correctIds.add(w.questionId);
  }

  const weak: ExamWeakSpot[] = [];
  function collect(kind: ExamWeakSpot['kind'], buckets: Map<string, Bucket>, label: (id: string) => string) {
    for (const [id, b] of buckets) {
      const accuracy = b.correct / b.attempts;
      // Same threshold as the existing adaptive diagnostic and mock reports.
      if (b.attempts >= 2 && accuracy < 0.7) weak.push({ kind, id, label: label(id), attempts: b.attempts, accuracy });
    }
  }
  collect('knowledge_point', points, id => pool.pointById.get(id)!.name);
  collect('lesson', lessons, id => pool.lessonById.get(id)!.title);
  weak.sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts || a.id.localeCompare(b.id));

  const counts = new Map<string, number>();
  for (const q of pool.questions) if (q.lessonId) counts.set(q.lessonId, (counts.get(q.lessonId) ?? 0) + 1);
  const byLesson = [...pool.lessonById.values()]
    .filter(l => !pool.selected.size || pool.selected.has(l.id) || counts.has(l.id))
    .sort(pool.compareLessons)
    .map(l => ({ lessonId: l.id, title: l.title, questions: counts.get(l.id) ?? 0 }));
  const open = wrongs.filter(w => w.status === 'open' || w.status === 'reviewing');
  const overview: ExamPracticeOverview = {
    planId, byLesson, questionCount: questions.size, unassignedCount: pool.unassignedCount,
    openWrong: open.length, masteredWrong: wrongs.filter(w => w.status === 'mastered').length
  };
  if (latest) {
    overview.latestDiagnostic = {
      sessionId: latest.id, completedAt: latest.completedAt!, weak,
      accuracy: latest.result?.accuracy ?? Math.round(100 * latest.answers.filter(a => a.correct).length /
        Math.max(1, latest.answers.length))
    };
  }
  if (mock) overview.latestMock = {
    examId: mock.id, submittedAt: mock.submittedAt!, score: mock.score ?? 0, totalPoints: mock.totalPoints
  };
  return { overview, questions, open, correctIds, weak };
}

export async function overview(planId: string, opts: ExamScopeOptions = {}) {
  return (await progress(planId, opts)).overview;
}

export async function drill(planId: string, opts: ExamScopeOptions & { limit?: number } = {}) {
  const { questions, open, correctIds, weak } = await progress(planId, opts);
  const limit = Math.max(0, Math.floor(opts.limit ?? 20));
  const queue: ExamDrillItem[] = [];
  const seen = new Set<string>();
  open.sort((a, b) => (a.nextReviewAt ?? 0) - (b.nextReviewAt ?? 0) ||
    b.wrongCount - a.wrongCount || a.id.localeCompare(b.id));
  for (const w of open) {
    if (queue.length >= limit) return queue;
    if (seen.has(w.questionId)) continue;
    seen.add(w.questionId);
    queue.push({ reason: 'wrong', question: questions.get(w.questionId)!, wrongQuestionId: w.id });
  }
  for (const weakSpot of weak) {
    for (const question of questions.values()) {
      if (queue.length >= limit) return queue;
      if (seen.has(question.id) || correctIds.has(question.id)) continue;
      const id = weakSpot.kind === 'lesson' ? question.lessonId : question.knowledgePointId;
      if (id !== weakSpot.id) continue;
      seen.add(question.id);
      queue.push({ reason: 'weak_spot', weakSpot, question });
    }
  }
  return queue;
}

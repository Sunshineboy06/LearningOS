import { insightsChanged as changed } from './events';
import { INSIGHT_MIN_EVIDENCE } from './insights';
import { textSimilarity } from './memory';
import { ask, parseResult } from './study-ai';
import type { InsightEvidence, WrongQuestion } from './types';
import { isGap, listInquiries } from './inquiries-store';
import type { BlindSpotInsight, GrowthStory, InsightReadiness, InsightStatus } from './types';
import { active } from './study-utils';
import { db } from './db';

/** Evidence items needed before insights are offered. */

const MIN_COURSE = 3;
const MIN_COURSES = 2;
const MIN_SUPPORT = 3;

function wrongEvidence(w: WrongQuestion): InsightEvidence {
  return { type: 'wrong_question', id: w.id, text: [w.questionSnapshot?.prompt, w.errorReason, w.note].filter(Boolean).join(' · ') || '错题',
    spaceId: w.spaceId, at: w.createdAt };
}

async function collectEvidence() {
  const rows: InsightEvidence[] = [];
  for (const i of await listInquiries()) {
    if (i.kind !== 'general' && i.gapKind) rows.push({ type: 'inquiry', id: i.id, text: i.gapKind + ' · ' + i.text, spaceId: i.spaceId, at: i.createdAt });
  }
  for (const w of await db.wrongQuestions.toArray()) {
    if (active(w) && (w.errorReason?.trim() || w.wrongCount >= 2)) rows.push(wrongEvidence(w));
  }
  for (const m of await db.lessonMarks.toArray()) {
    if (active(m) && m.kind !== 'important') rows.push({ type: 'lesson_mark', id: m.id, text: m.text, spaceId: m.spaceId, at: m.createdAt });
  }
  const courses = new Set((await db.spaces.toArray()).filter(active).map(s => s.id));
  return rows.filter(row => !row.spaceId || courses.has(row.spaceId));
}

function counts(rows: InsightEvidence[]) {
  const courses = new Map<string, number>();
  for (const { spaceId } of rows) if (spaceId) courses.set(spaceId, (courses.get(spaceId) ?? 0) + 1);
  return courses;
}

export async function insightReadiness(): Promise<InsightReadiness> {
  const rows = await collectEvidence();
  return { ready: rows.length >= INSIGHT_MIN_EVIDENCE, evidenceCount: rows.length,
    needed: INSIGHT_MIN_EVIDENCE, courseCount: counts(rows).size };
}

export async function generateInsights(signal?: AbortSignal): Promise<BlindSpotInsight[]> {
  signal?.throwIfAborted();
  const rows = await collectEvidence();
  if (rows.length < INSIGHT_MIN_EVIDENCE) throw new Error(`证据还不够（${rows.length}/${INSIGHT_MIN_EVIDENCE}），先不下结论`);
  const courses = counts(rows);
  const cross = [...courses.values()].filter(n => n >= MIN_COURSE).length >= MIN_COURSES;
  const { text, model } = await ask('strong', 'insight',
    '根据证据提出' + (cross ? '课程内或跨课程' : '仅单门课程内') +
    '的盲区候选。每项至少引用三个不同的原始证据 id。只返回 JSON 数组 [{ "title":"标题","summary":"依据","gapKind":"concept_missing 或 misconception 或 reasoning_gap 或 fluency 或 curiosity","spaceIds":[],"evidenceIds":[] }]',
    JSON.stringify(rows), { signal });
  const output = parseResult<Array<{ title: string; summary: string; gapKind: unknown; evidenceIds: string[] }>>(text);
  if (!Array.isArray(output)) throw new Error('洞察结果格式错误');
  const lookup = new Map(rows.map(r => [r.id, r]));
  const result = await db.transaction('rw', db.insights, async () => {
    const titles = (await db.insights.toArray()).map(i => i.title);
    const fresh: BlindSpotInsight[] = [];
    for (const item of output) {
      if (!item || !isGap(item.gapKind) || !Array.isArray(item.evidenceIds) || typeof item.title !== 'string'
        || !item.title.trim() || typeof item.summary !== 'string') continue;
      const evidence = [...new Set(item.evidenceIds)].flatMap(id => lookup.get(id) ?? []);
      const spaceIds = [...counts(evidence).keys()];
      if (evidence.length < MIN_SUPPORT || (spaceIds.length > 1 && (!cross || spaceIds.some(id => courses.get(id)! < MIN_COURSE)))) continue;
      const title = item.title.trim();
      if (titles.some(t => t === title || textSimilarity(t, title) >= 0.8)) continue;
      titles.push(title);
      fresh.push({ id: crypto.randomUUID(), title, summary: item.summary, gapKind: item.gapKind, spaceIds, evidence,
        status: 'candidate', model, createdAt: Date.now(), updatedAt: Date.now() });
    }
    await db.insights.bulkAdd(fresh);
    return fresh;
  });
  if (result.length) changed.emit();
  return result;
}

export async function listInsights(status?: InsightStatus | { spaceId?: string }): Promise<BlindSpotInsight[]> {
  const spaceId = typeof status === 'object' ? status.spaceId : undefined;
  return (await db.insights.toArray())
    .filter(r => typeof status !== 'string' || r.status === status)
    .filter(r => !spaceId || r.spaceIds.includes(spaceId) || r.evidence.some(e=>e.spaceId===spaceId))
    .sort((a,b)=>b.updatedAt-a.updatedAt);
}

export async function setInsightStatus(id: string, status: InsightStatus): Promise<BlindSpotInsight | undefined> {
  if (!await db.insights.update(id, { status, updatedAt: Date.now() })) return;
  changed.emit();
  return db.insights.get(id);
}

export async function getGrowthStories(limit = 10, filter?: { spaceId?: string }): Promise<GrowthStory[]> {
  const stories: GrowthStory[] = [];
  const questions = (await listInquiries()).filter(q => q.kind !== 'general');
  for (const q of questions) {
    if (q.status !== 'verified' || !q.resolvedAt) continue;
    const ref: InsightEvidence = { type: 'inquiry', id: q.id, text: q.text, at: q.createdAt, spaceId: q.spaceId };
    const steps = questions.filter(i => i.createdAt > q.createdAt && i.createdAt <= q.resolvedAt! &&
      ((q.lessonId && q.lessonId === i.lessonId) || (i.spaceId === q.spaceId && i.tags?.some(t => q.tags?.includes(t)))))
      .reverse().map(i => ({ at: i.createdAt, text: i.text, ref: { ...ref, id: i.id, at: i.createdAt, text: i.text } }));
    stories.push({ id: q.id, title: q.text, spaceId: q.spaceId, before: { at: q.createdAt, text: q.text, ref },
      steps, after: { at: q.resolvedAt, text: '已验证', ref } });
  }
  const reviews = await db.timelineEvents.where('type').equals('flashcard_reviewed').toArray();
  for (const w of await db.wrongQuestions.toArray()) {
    if (!active(w) || !w.wrongCount || (w.status !== 'mastered' && w.consecutiveCorrect < 2)) continue;
    const ref = wrongEvidence(w);
    const attempts = (w as WrongQuestion & { attempts?: {at: number; correct: boolean}[] }).attempts ?? [];
    const steps = attempts.map(a => ({ at: a.at, text: a.correct ? '答对' : '答错' }));
    for (const e of reviews) if (w.flashcardId && e.entityId === w.flashcardId) steps.push({ at: e.createdAt, text: e.title });
    const end = w.consecutiveCorrect >= 2 ? w.lastAttemptAt : w.updatedAt;
    stories.push({ id: w.id, title: ref.text, spaceId: w.spaceId, before: { at: w.createdAt, text: '首次答错', ref },
      steps: steps.filter(s => s.at > w.createdAt && s.at < end).sort((a,b) => a.at - b.at),
      after: { at: end, text: w.consecutiveCorrect >= 2 ? '连续答对' : '已标记掌握', ref } });
  }
  return stories.filter(story=>!filter?.spaceId || story.spaceId===filter.spaceId).sort((a, b) => b.after.at - a.after.at).slice(0, limit);
}

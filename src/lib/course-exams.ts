import { db } from './db';
import type { ExamPlan, StudySpace } from './types';
import { active, localDate } from './study-utils';
import { examplansChanged } from './events';

const chronological = (a: ExamPlan, b: ExamPlan) =>
  (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')) || a.id.localeCompare(b.id);

function legacy(space: Pick<StudySpace, 'id' | 'name' | 'examDate' | 'targetScore' | 'createdAt' | 'updatedAt'>): ExamPlan {
  return { id: 'legacy-space:' + space.id, title: space.name + ' 期末', date: space.examDate!,
    kind:'final', spaceIds:[space.id], scopeText:'', stage:'outline', lessonIds:[],
    knowledgePointIds:[], referenceArticleIds:[], targetScore:space.targetScore ?? undefined,
    createdAt:space.createdAt, updatedAt:space.updatedAt };
}

export async function listExamPlansForSpace(spaceId: string): Promise<ExamPlan[]> {
  const today = localDate();
  return (await db.examPlans.where('spaceIds').equals(spaceId).and(active).toArray())
    .sort((a,b) => Number(a.date < today) - Number(b.date < today) || chronological(a,b));
}

// Legacy rows are presentation-only. Never insert them while reading.
export async function schedule() {
  const plans = (await db.examPlans.toArray()).filter(active).sort(chronological);
  const grouped = new Map<string, ExamPlan[]>();
  for (const plan of plans) for (const id of plan.spaceIds) {
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id)!.push(plan);
  }
  function forCourse(space: StudySpace) {
    return grouped.get(space.id) ?? (space.examDate ? [legacy(space)] : []);
  }
  return { plans, grouped, forCourse };
}

export async function upcoming(today: string, end: string) {
  const [{plans,grouped},spaces] = await Promise.all([schedule(),db.spaces.toArray()]);
  for (const space of spaces) {
    if (active(space) && space.status !== 'archived' && space.examDate && !grouped.has(space.id)) plans.push(legacy(space));
  }
  return plans.filter(p => p.date >= today && p.date <= end).sort(chronological);
}

async function candidates() {
  const { grouped } = await schedule();
  const skipped: string[] = [];
  const preview = [];
  for (const space of await db.spaces.toArray()) {
    if (!active(space) || !space.examDate) continue;
    if (grouped.get(space.id)?.some(p => p.kind === 'final' && p.date === space.examDate)) skipped.push(space.id);
    else preview.push({spaceId:space.id, spaceName:space.name, examDate:space.examDate, targetScore:space.targetScore ?? undefined});
  }
  return {preview,skipped};
}

export async function previewSpaceExamMigration() {
  return (await db.transaction('r',db.spaces,db.examPlans,candidates)).preview;
}

// Only called by the confirmation action. Read and recheck within one serialized transaction.
export async function migrateSpaceExamDates() {
  const result = await db.transaction('rw', db.spaces, db.examPlans, async () => {
    const {preview,skipped} = await candidates();
    const now = Date.now();
    const created = preview.map(row => ({
      ...legacy({id:row.spaceId,name:row.spaceName,examDate:row.examDate,targetScore:row.targetScore,
        createdAt:now,updatedAt:now}), id:crypto.randomUUID()
    }));
    if (created.length) await db.examPlans.bulkAdd(created);
    return {created,skipped};
  });
  if (result.created.length) examplansChanged.emit();
  return result;
}

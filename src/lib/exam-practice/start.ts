import { examplansChanged } from '../events';
import { assembleFromPool, startFromPool, type AssembleMockExamOptions } from '../exams-store';
import type { ExamScopeOptions } from '../exam-practice';
import { practiceTags, questionPool, scopedWrongs } from './scope';

async function requirePool(planId: string, opts: ExamScopeOptions) {
  const pool = await questionPool(planId, opts);
  if (!pool.questions.length) throw new Error('考试范围内暂无可用题目，请先根据课堂材料出题或导入题目。');
  return pool;
}

export async function diagnose(planId: string, opts: ExamScopeOptions & { maxQuestions?: number } = {}) {
  const { plan, questions } = await requirePool(planId, opts);
  const result = await startFromPool(plan.spaceIds[0], questions, opts.maxQuestions ?? 8, practiceTags(planId, opts));
  examplansChanged.emit();
  return result;
}

export async function assemble(planId: string, opts: ExamScopeOptions & AssembleMockExamOptions = {}) {
  const pool = await requirePool(planId, opts);
  const wrongs = opts.includeWrong === false ? [] : await scopedWrongs(pool);
  const exam = await assembleFromPool(pool.plan.spaceIds[0], pool.questions, opts, {
    ...practiceTags(planId, opts), title: pool.plan.title, wrongs
  });
  examplansChanged.emit();
  return exam;
}

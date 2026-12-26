import type {
  DiagnosticSession,
  EnglishCoachDraft,
  EnglishCoachMaterial,
  EnglishCoachMode,
  EnglishCoachSession,
  EnglishCoachTask,
  ExamPlan,
  IceBackgroundTask,
  IceTask,
  IceTaskKind,
  IceTaskRevalidationResult,
  IceTaskScope,
  Lesson,
  MockExam,
  StudySpace
} from '../types';
import { db } from '../db';
import {
  chatChanged,
  englishCoachChanged,
  examplansChanged,
  examsChanged,
  iceTasksChanged,
  lessonsChanged,
  spacesChanged,
  type Unsubscribe
} from '../events';
import { internalPrefix } from '../storage/api';
import { cancelBackgroundTask, listBackgroundTasks } from './background';
import {
  clearIceResumeInTx,
  listIceResumes,
  readSessionIceResumes,
  type IceResumeCheckpoint
} from './resume';

const INVALID_TASKS_KEY = `${internalPrefix}ice-invalid-tasks`;
const MAX_INVALID_ENTRIES = 100;

const COACH_MODE_LABELS: Record<EnglishCoachMode, string> = {
  listening: '听力精听',
  speaking: '口语练习',
  writing: '写作草稿',
  translation: '翻译草稿',
  expressions: '表达积累'
};

export interface ListIceTasksOptions {
  kinds?: readonly IceTaskKind[];
  includeCompleted?: boolean;
  now?: number;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

async function readInvalidTaskMap(): Promise<Record<string, number>> {
  try {
    const row = await db.metadata.get(INVALID_TASKS_KEY);
    if (!row?.value) return {};
    const parsed = asRecord(JSON.parse(row.value));
    if (!parsed) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

async function markTaskInvalid(taskId: string): Promise<void> {
  try {
    const map = await readInvalidTaskMap();
    map[taskId] = Date.now();
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_INVALID_ENTRIES);
    await db.metadata.put({
      key: INVALID_TASKS_KEY,
      value: JSON.stringify(Object.fromEntries(entries))
    });
    iceTasksChanged.emit();
  } catch {
    // Best-effort local marker.
  }
}

function resumeTaskId(sessionId: string, turnId: string): string {
  return `resume:${encodeURIComponent(sessionId)}:${encodeURIComponent(turnId)}`;
}

function parseResumeTaskId(taskId: string): { sessionId: string; turnId: string } | null {
  if (!taskId.startsWith('resume:')) return null;
  const rest = taskId.slice('resume:'.length);
  const sep = rest.indexOf(':');
  if (sep <= 0) return null;
  try {
    const sessionId = decodeURIComponent(rest.slice(0, sep));
    const turnId = decodeURIComponent(rest.slice(sep + 1));
    return sessionId && turnId ? { sessionId, turnId } : null;
  } catch {
    return null;
  }
}

function routeForScope(scope?: IceTaskScope): string | undefined {
  if (!scope) return undefined;
  const sessionParam = scope.sessionId ? encodeURIComponent(scope.sessionId) : undefined;
  if (scope.lessonId) {
    return `#/lessons/${encodeURIComponent(scope.lessonId)}${sessionParam ? `?chat=${sessionParam}` : ''}`;
  }
  if (scope.examPlanId) {
    return `#/exam/${encodeURIComponent(scope.examPlanId)}${sessionParam ? `?chat=${sessionParam}` : ''}`;
  }
  if (scope.articleId) {
    return `#/read/${encodeURIComponent(scope.articleId)}${sessionParam ? `?tab=chat&session=${sessionParam}` : ''}`;
  }
  if (scope.spaceId) {
    return `#/spaces/${encodeURIComponent(scope.spaceId)}${sessionParam ? `?tab=chat&session=${sessionParam}` : ''}`;
  }
  return undefined;
}

function mapBackgroundTask(task: IceBackgroundTask): IceTask {
  const recurrence = task.recurrence ?? 'once';
  const recurring = recurrence === 'daily' || recurrence === 'weekly';
  const summary =
    task.status === 'running'
      ? task.progress?.stepLabel || '正在后台执行…'
      : task.status === 'failed'
        ? task.error || task.lastError || '后台执行未完成'
        : task.status === 'done'
          ? (task.result || task.lastResult || '后台任务已完成').slice(0, 160)
          : task.lastResult
            ? `上次结果：${task.lastResult.slice(0, 120)}`
            : task.lastError
              ? `上次失败：${task.lastError.slice(0, 120)}`
              : task.prompt.slice(0, 120);

  return {
    id: `bg:${task.id}`,
    kind: 'background',
    subkind: recurring ? 'background_recurring' : 'background_once',
    title: task.title,
    summary,
    status: task.status,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    background: {
      taskId: task.id,
      prompt: task.prompt,
      runAt: task.runAt,
      recurrence,
      ...(task.weekday !== undefined ? { weekday: task.weekday } : {}),
      ...(task.startedAt !== undefined ? { startedAt: task.startedAt } : {}),
      ...(task.finishedAt !== undefined ? { finishedAt: task.finishedAt } : {}),
      ...(task.lastRunAt !== undefined ? { lastRunAt: task.lastRunAt } : {}),
      ...(task.lastStatus !== undefined ? { lastStatus: task.lastStatus } : {}),
      ...(task.lastResult !== undefined ? { lastResult: task.lastResult } : {}),
      ...(task.lastError !== undefined ? { lastError: task.lastError } : {}),
      ...(task.result !== undefined ? { result: task.result } : {}),
      ...(task.error !== undefined ? { error: task.error } : {}),
      runCount: task.runCount ?? 0
    },
    ...(task.progress ? { progress: { ...task.progress } } : {}),
    cancellable: task.status === 'scheduled' || task.status === 'running',
    resumable: false
  };
}

function mapResumeTask(checkpoint: IceResumeCheckpoint): IceTask {
  const roundCount = checkpoint.rounds?.length ?? 0;
  const noteCount = checkpoint.notes?.length ?? 0;
  const hasDraft = Boolean(checkpoint.draft?.text?.trim());
  const bits: string[] = [];
  if (roundCount > 0) bits.push(`已保留 ${roundCount} 步只读读取`);
  if (hasDraft) bits.push('含未完回答草稿');
  else if (noteCount > 0) bits.push(`${noteCount} 条步骤记录`);
  const summary = bits.length ? `${bits.join('，')}（恢复不会自动重放写操作）` : '已保存中断上下文，可继续完成';
  const scope: IceTaskScope = {
    ...(checkpoint.scope ?? {}),
    sessionId: checkpoint.sessionId,
    turnId: checkpoint.turnId
  };
  const updatedAt = checkpoint.draft?.updatedAt ?? checkpoint.createdAt;
  return {
    id: resumeTaskId(checkpoint.sessionId, checkpoint.turnId),
    kind: 'interrupted',
    subkind: 'ice_checkpoint',
    title: checkpoint.task.trim().slice(0, 72) || '未完成的 Ice 任务',
    summary,
    status: 'paused',
    createdAt: checkpoint.createdAt,
    updatedAt,
    scope,
    route: routeForScope(scope),
    interrupted: {
      sessionId: checkpoint.sessionId,
      turnId: checkpoint.turnId,
      roundCount,
      noteCount,
      hasDraft
    },
    cancellable: false,
    resumable: true
  };
}

function mapDiagnosticTask(
  diag: DiagnosticSession,
  spaceMap: Map<string, StudySpace>,
  planMap: Map<string, ExamPlan>
): IceTask {
  const plan = diag.examPlanId ? planMap.get(diag.examPlanId) : undefined;
  const space = spaceMap.get(diag.spaceId);
  const prefix = plan?.title || space?.name || '备考';
  return {
    id: `study:diagnostic:${diag.id}`,
    kind: 'study',
    subkind: 'diagnostic',
    title: `${prefix} · 知识诊断`,
    summary: `已完成 ${diag.answers.length}/${diag.targetQuestionCount} 题`,
    status: 'in_progress',
    createdAt: diag.startedAt,
    updatedAt: diag.updatedAt,
    scope: {
      spaceId: diag.spaceId,
      ...(diag.examPlanId ? { examPlanId: diag.examPlanId } : {}),
      diagnosticId: diag.id
    },
    route: diag.examPlanId
      ? `#/exam/${encodeURIComponent(diag.examPlanId)}`
      : `#/spaces/${encodeURIComponent(diag.spaceId)}?tab=exams`,
    cancellable: false,
    resumable: true
  };
}

function mapMockExamTask(
  exam: MockExam,
  spaceMap: Map<string, StudySpace>,
  planMap: Map<string, ExamPlan>
): IceTask {
  const answered = exam.items.filter((item) => Boolean(item.userAnswer?.trim())).length;
  const total = exam.items.length;
  const plan = exam.examPlanId ? planMap.get(exam.examPlanId) : undefined;
  const space = spaceMap.get(exam.spaceId);
  const title = exam.title?.trim() || `${plan?.title || space?.name || '课程'}模拟考`;
  return {
    id: `study:mock:${exam.id}`,
    kind: 'study',
    subkind: 'mock_exam',
    title,
    summary: total > 0 ? `已答 ${answered}/${total} 题，尚未交卷` : '已组卷，尚未开始作答',
    status: 'in_progress',
    createdAt: exam.createdAt,
    updatedAt: exam.updatedAt,
    scope: {
      spaceId: exam.spaceId,
      ...(exam.examPlanId ? { examPlanId: exam.examPlanId } : {}),
      mockExamId: exam.id
    },
    route: exam.examPlanId
      ? `#/exam/${encodeURIComponent(exam.examPlanId)}`
      : `#/spaces/${encodeURIComponent(exam.spaceId)}?tab=exams`,
    cancellable: false,
    resumable: true
  };
}

function mapLessonDraftTask(lesson: Lesson, spaceMap: Map<string, StudySpace>): IceTask {
  const space = spaceMap.get(lesson.spaceId);
  const hasDraft = Boolean(lesson.draftMarkdown?.trim());
  const title = space?.name ? `${space.name} · ${lesson.title}` : lesson.title;
  return {
    id: `study:lesson_draft:${lesson.id}`,
    kind: 'study',
    subkind: 'lesson_draft',
    title,
    summary: hasDraft
      ? `已有课堂整理草稿（约 ${lesson.draftMarkdown!.trim().length} 字），待确认保存`
      : '课堂素材待整理为电子笔记',
    status: 'in_progress',
    createdAt: lesson.createdAt,
    updatedAt: lesson.updatedAt,
    scope: {
      spaceId: lesson.spaceId,
      lessonId: lesson.id
    },
    route: `#/lessons/${encodeURIComponent(lesson.id)}`,
    cancellable: false,
    resumable: true
  };
}

function collectCoachTasks(
  sessions: readonly EnglishCoachSession[],
  tasks: readonly EnglishCoachTask[],
  drafts: readonly EnglishCoachDraft[],
  materials: readonly EnglishCoachMaterial[],
  invalidMap: Record<string, number>
): IceTask[] {
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));
  const materialMap = new Map(materials.map((m) => [m.id, m]));
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const draftsByTask = new Map<string, EnglishCoachDraft>();
  const nonEmptyDrafts = drafts
    .filter((d) => Boolean(d.content?.trim()))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  for (const draft of nonEmptyDrafts) {
    if (draft.taskId && !draftsByTask.has(draft.taskId)) {
      draftsByTask.set(draft.taskId, draft);
    }
  }

  const consumedDraftIds = new Set<string>();
  const out: IceTask[] = [];

  for (const task of tasks) {
    if (task.status === 'done') continue;
    const session = sessionMap.get(task.sessionId);
    if (!session) continue;
    const material = task.materialId ? materialMap.get(task.materialId) : undefined;
    const draft = draftsByTask.get(task.id);
    const quiz = task.quiz;
    const quizTotal = quiz?.questions?.length ?? 0;
    const quizRemaining = quiz?.questions?.filter(
      (q) => q.status === 'unanswered' || q.status === 'hinted' || q.status === 'pending_grade'
    ).length ?? 0;
    const hasUnfinishedQuiz = quizTotal > 0 && quizRemaining > 0;
    const isSpeaking =
      task.mode === 'speaking' ||
      task.practiceTarget?.kind === 'pronunciation' ||
      Boolean(task.lastPronunciation);

    let id: string;
    let subkind: IceTask['subkind'];
    let summary: string;

    if (hasUnfinishedQuiz) {
      id = `coach:quiz:${task.id}`;
      subkind = 'coach_quiz';
      const answered = quizTotal - quizRemaining;
      summary = `英语测验进行中，已完成 ${answered}/${quizTotal} 题`;
    } else if (isSpeaking) {
      id = `coach:speaking:${task.id}`;
      subkind = 'coach_speaking';
      summary = task.lastPronunciation
        ? `口语练习 · 上次发音得分 ${Math.round(task.lastPronunciation.totalScore)} 分`
        : task.practiceTarget?.title
          ? `口语练习 · ${task.practiceTarget.title}`
          : '英语口语练习进行中';
    } else if (draft) {
      id = `coach:draft:${draft.id}`;
      subkind = 'coach_draft';
      consumedDraftIds.add(draft.id);
      const chars = draft.content.trim().length;
      summary = `${COACH_MODE_LABELS[draft.mode] ?? '英语草稿'}已写 ${chars} 字，可继续打磨`;
    } else {
      id = `coach:task:${task.id}`;
      subkind = 'coach_session';
      summary = material?.title
        ? `${COACH_MODE_LABELS[task.mode] ?? '英语练习'} · ${material.title}`
        : `${COACH_MODE_LABELS[task.mode] ?? '英语练习'}进行中`;
    }

    if (invalidMap[id]) continue;
    const updatedAt = Math.max(task.updatedAt, draft?.updatedAt ?? 0, quiz?.updatedAt ?? 0);
    const scope: IceTaskScope = {
      coachSessionId: session.id,
      coachTaskId: task.id,
      ...(task.materialId ? { coachMaterialId: task.materialId } : {}),
      ...(material?.sourceType === 'reading' && material.sourceId ? { articleId: material.sourceId } : {})
    };
    out.push({
      id,
      kind: 'coach',
      subkind,
      title: session.title?.trim() || material?.title || `英语 ${COACH_MODE_LABELS[task.mode]}`,
      summary,
      status: task.status === 'paused' ? 'paused' : 'in_progress',
      createdAt: task.createdAt,
      updatedAt,
      scope,
      route: '#/english?from=tasks',
      coach: {
        sessionId: session.id,
        taskId: task.id,
        materialId: task.materialId,
        mode: task.mode,
        ...(draft ? { draftChars: draft.content.trim().length } : {}),
        ...(hasUnfinishedQuiz ? { quizAnswered: quizTotal - quizRemaining, quizTotal } : {}),
        ...(task.lastPronunciation ? { speakingScore: Math.round(task.lastPronunciation.totalScore) } : {})
      },
      cancellable: false,
      resumable: true
    });
  }

  for (const draft of nonEmptyDrafts) {
    if (consumedDraftIds.has(draft.id)) continue;
    const session = sessionMap.get(draft.sessionId);
    if (!session) continue;
    if (draft.taskId) {
      const parentTask = taskMap.get(draft.taskId);
      if (parentTask?.status === 'done') continue;
    }
    const id = `coach:draft:${draft.id}`;
    if (invalidMap[id]) continue;
    const material = draft.materialId ? materialMap.get(draft.materialId) : undefined;
    const chars = draft.content.trim().length;
    out.push({
      id,
      kind: 'coach',
      subkind: 'coach_draft',
      title: session.title?.trim() || material?.title || `英语${COACH_MODE_LABELS[draft.mode]}`,
      summary: `${COACH_MODE_LABELS[draft.mode] ?? '英语草稿'}已写 ${chars} 字，可继续修改`,
      status: 'in_progress',
      createdAt: draft.updatedAt,
      updatedAt: draft.updatedAt,
      scope: {
        coachSessionId: session.id,
        ...(draft.taskId ? { coachTaskId: draft.taskId } : {}),
        ...(draft.materialId ? { coachMaterialId: draft.materialId } : {}),
        ...(material?.sourceType === 'reading' && material.sourceId ? { articleId: material.sourceId } : {})
      },
      route: '#/english?from=tasks',
      coach: {
        sessionId: session.id,
        ...(draft.taskId ? { taskId: draft.taskId } : {}),
        materialId: draft.materialId ?? null,
        mode: draft.mode,
        draftChars: chars
      },
      cancellable: false,
      resumable: true
    });
  }

  return out;
}

/**
 * Aggregates all four unified IceTask categories:
 * - background: one-shot and recurring scheduled tasks
 * - interrupted: cross-session Ice checkpoints (read-only context & drafts)
 * - study: in-progress diagnostics, unsubmitted mock exams, unconfirmed lesson drafts
 * - coach: English Coach drafts, speaking exercises, unfinished quizzes and active tasks
 */
export async function listIceTasks(opts: ListIceTasksOptions = {}): Promise<IceTask[]> {
  const kindSet = opts.kinds ? new Set(opts.kinds) : null;
  const includeCompleted = opts.includeCompleted ?? true;
  const now = opts.now ?? Date.now();
  const want = (kind: IceTaskKind) => !kindSet || kindSet.has(kind);

  const [
    invalidMap,
    bgTasks,
    resumes,
    spaces,
    examPlans,
    diagnostics,
    exams,
    lessons,
    coachSessions,
    coachTasks,
    coachDrafts,
    coachMaterials
  ] = await Promise.all([
    readInvalidTaskMap(),
    want('background') ? listBackgroundTasks() : Promise.resolve([] as IceBackgroundTask[]),
    want('interrupted') ? listIceResumes(now) : Promise.resolve([] as IceResumeCheckpoint[]),
    want('study') ? db.spaces.toArray() : Promise.resolve([] as StudySpace[]),
    want('study') ? db.examPlans.toArray() : Promise.resolve([] as ExamPlan[]),
    want('study') ? db.diagnosticSessions.toArray() : Promise.resolve([] as DiagnosticSession[]),
    want('study') ? db.exams.toArray() : Promise.resolve([] as MockExam[]),
    want('study') ? db.lessons.toArray() : Promise.resolve([] as Lesson[]),
    want('coach') ? db.englishCoachSessions.toArray() : Promise.resolve([] as EnglishCoachSession[]),
    want('coach') ? db.englishCoachTasks.toArray() : Promise.resolve([] as EnglishCoachTask[]),
    want('coach') ? db.englishCoachDrafts.toArray() : Promise.resolve([] as EnglishCoachDraft[]),
    want('coach') ? db.englishCoachMaterials.toArray() : Promise.resolve([] as EnglishCoachMaterial[])
  ]);

  const items: IceTask[] = [];

  if (want('background')) {
    for (const bg of bgTasks) {
      if (!includeCompleted && (bg.status === 'done' || bg.status === 'failed' || bg.status === 'cancelled')) {
        continue;
      }
      items.push(mapBackgroundTask(bg));
    }
  }

  if (want('interrupted')) {
    for (const checkpoint of resumes) {
      items.push(mapResumeTask(checkpoint));
    }
  }

  if (want('study')) {
    const spaceMap = new Map(spaces.map((s) => [s.id, s]));
    const planMap = new Map(examPlans.map((p) => [p.id, p]));

    for (const diag of diagnostics) {
      if (diag.status !== 'in_progress' || diag.answers.length >= diag.targetQuestionCount) continue;
      const mapped = mapDiagnosticTask(diag, spaceMap, planMap);
      if (invalidMap[mapped.id]) continue;
      items.push(mapped);
    }

    for (const exam of exams) {
      if (exam.deletedAt || exam.status === 'submitted') continue;
      if (exam.status !== 'in_progress' && exam.items.length === 0) continue;
      const mapped = mapMockExamTask(exam, spaceMap, planMap);
      if (invalidMap[mapped.id]) continue;
      items.push(mapped);
    }

    for (const lesson of lessons) {
      if (lesson.deletedAt || lesson.status === 'organized') continue;
      if (!lesson.draftMarkdown?.trim() && lesson.status !== 'pending') continue;
      const mapped = mapLessonDraftTask(lesson, spaceMap);
      if (invalidMap[mapped.id]) continue;
      items.push(mapped);
    }
  }

  if (want('coach')) {
    items.push(...collectCoachTasks(coachSessions, coachTasks, coachDrafts, coachMaterials, invalidMap));
  }

  const statusRank: Record<IceTask['status'], number> = {
    running: 0,
    scheduled: 1,
    in_progress: 2,
    paused: 3,
    failed: 4,
    done: 5,
    cancelled: 6,
    invalid: 7
  };

  return items.sort((a, b) => statusRank[a.status] - statusRank[b.status] || b.updatedAt - a.updatedAt);
}

export async function getIceTask(taskId: string): Promise<IceTask | undefined> {
  const all = await listIceTasks({ includeCompleted: true });
  return all.find((item) => item.id === taskId);
}

async function validateScopeResources(
  scope: IceTaskScope | undefined,
  opts: { skipArticleCheck?: boolean } = {}
): Promise<{ missing: string[]; reasons: string[] }> {
  const missing: string[] = [];
  const reasons: string[] = [];
  if (!scope) return { missing, reasons };

  const checkedSpaces = new Map<string, StudySpace | undefined>();
  const checkSpace = async (spaceId: string): Promise<StudySpace | undefined> => {
    if (checkedSpaces.has(spaceId)) return checkedSpaces.get(spaceId);
    const space = await db.spaces.get(spaceId);
    checkedSpaces.set(spaceId, space);
    if (!space || space.deletedAt) {
      missing.push(`space:${spaceId}`);
      reasons.push('原课程已删除或移入回收站');
      return undefined;
    }
    return space;
  };

  if (scope.spaceId) {
    await checkSpace(scope.spaceId);
  }

  if (scope.lessonId) {
    const lesson = await db.lessons.get(scope.lessonId);
    if (!lesson || lesson.deletedAt) {
      missing.push(`lesson:${scope.lessonId}`);
      reasons.push('原课堂已删除');
    } else {
      if (scope.spaceId && lesson.spaceId !== scope.spaceId) {
        missing.push(`lesson:${scope.lessonId}`);
        reasons.push('原课堂所属课程已变更');
      } else if (lesson.spaceId) {
        await checkSpace(lesson.spaceId);
      }
    }
  }

  if (scope.examPlanId) {
    const plan = await db.examPlans.get(scope.examPlanId);
    if (!plan || plan.deletedAt) {
      missing.push(`examPlan:${scope.examPlanId}`);
      reasons.push('原考试计划已删除');
    } else if (scope.spaceId && plan.spaceIds.length > 0 && !plan.spaceIds.includes(scope.spaceId)) {
      missing.push(`examPlan:${scope.examPlanId}`);
      reasons.push('原课程已移出该考试计划');
    }
  }

  if (scope.articleId && !opts.skipArticleCheck) {
    const article = await db.articleSummaries.get(scope.articleId);
    if (!article || article.deletedAt) {
      missing.push(`article:${scope.articleId}`);
      reasons.push('原阅读资料已删除');
    } else {
      if (scope.spaceId && article.spaceId && article.spaceId !== scope.spaceId) {
        missing.push(`article:${scope.articleId}`);
        reasons.push('原资料所属课程已变更');
      } else if (article.spaceId) {
        await checkSpace(article.spaceId);
      }
    }
  }

  if (scope.coachSessionId) {
    const session = await db.englishCoachSessions.get(scope.coachSessionId);
    if (!session) {
      missing.push(`coachSession:${scope.coachSessionId}`);
      reasons.push('原英语 Coach 会话已删除');
    } else {
      if (scope.coachTaskId) {
        const coachTask = await db.englishCoachTasks.get(scope.coachTaskId);
        if (!coachTask || coachTask.sessionId !== scope.coachSessionId) {
          missing.push(`coachTask:${scope.coachTaskId}`);
          reasons.push('原英语练习任务已不存在或归属失效');
        }
      }
      if (scope.coachMaterialId) {
        const material = await db.englishCoachMaterials.get(scope.coachMaterialId);
        if (!material || material.sessionId !== scope.coachSessionId) {
          missing.push(`coachMaterial:${scope.coachMaterialId}`);
          reasons.push('原英语练习材料快照已不存在');
        }
      }
    }
  }

  return { missing: [...new Set(missing)], reasons: [...new Set(reasons)] };
}

/**
 * Deterministic pre-resume revalidation for any unified IceTask.
 * Verifies existence and ownership of linked space/lesson/examPlan/article/coachSession.
 * Cleans up or invalidates stale tasks on failure, and NEVER auto-replays write operations.
 */
export async function revalidateIceTask(taskId: string): Promise<IceTaskRevalidationResult> {
  const cleanId = taskId.trim();
  if (!cleanId) {
    return {
      ok: false,
      taskId: cleanId,
      message: '任务编号无效。',
      missingResources: ['task'],
      cleaned: false,
      autoReplayedWrites: false
    };
  }

  // 1. Background tasks: informational only, never replayed on click.
  if (cleanId.startsWith('bg:')) {
    const rawId = cleanId.slice('bg:'.length);
    const bg = (await listBackgroundTasks()).find((item) => item.id === rawId);
    if (!bg) {
      return {
        ok: false,
        taskId: cleanId,
        message: '该后台任务已不存在。',
        missingResources: [cleanId],
        cleaned: false,
        autoReplayedWrites: false
      };
    }
    return {
      ok: true,
      taskId: cleanId,
      task: mapBackgroundTask(bg),
      route: '#/notifications?tab=tasks',
      message: '后台任务由调度器管理，不会在恢复时自动重放写操作。',
      autoReplayedWrites: false
    };
  }

  // 2. Interrupted Ice checkpoints
  if (cleanId.startsWith('resume:')) {
    const parsed = parseResumeTaskId(cleanId);
    if (!parsed) {
      return {
        ok: false,
        taskId: cleanId,
        message: '检查点标识无效。',
        missingResources: [cleanId],
        cleaned: false,
        autoReplayedWrites: false
      };
    }
    const checkpoints = await readSessionIceResumes(parsed.sessionId);
    const checkpoint = checkpoints.find((item) => item.turnId === parsed.turnId);
    if (!checkpoint) {
      return {
        ok: false,
        taskId: cleanId,
        message: '该中断检查点已过期或已被清理。',
        missingResources: [cleanId],
        cleaned: false,
        autoReplayedWrites: false
      };
    }
    const { missing, reasons } = await validateScopeResources(checkpoint.scope);
    if (missing.length > 0) {
      await clearIceResumeInTx(parsed.sessionId, parsed.turnId);
      return {
        ok: false,
        taskId: cleanId,
        message: `${reasons.join('、')}，无法恢复此任务，已自动清理失效检查点。`,
        missingResources: missing,
        cleaned: true,
        autoReplayedWrites: false
      };
    }
    const task = mapResumeTask(checkpoint);
    return {
      ok: true,
      taskId: cleanId,
      task,
      route: task.route,
      message: '已核对原场景归属，可安全续接只读上下文与草稿。',
      autoReplayedWrites: false
    };
  }

  // 3. Study: diagnostic session
  if (cleanId.startsWith('study:diagnostic:')) {
    const id = cleanId.slice('study:diagnostic:'.length);
    const diag = await db.diagnosticSessions.get(id);
    if (!diag || diag.status !== 'in_progress' || diag.answers.length >= diag.targetQuestionCount) {
      await markTaskInvalid(cleanId);
      return {
        ok: false,
        taskId: cleanId,
        message: '该知识诊断已完成或已被移除，已清理失效任务记录。',
        missingResources: [`diagnostic:${id}`],
        cleaned: true,
        autoReplayedWrites: false
      };
    }
    const { missing, reasons } = await validateScopeResources({
      spaceId: diag.spaceId,
      ...(diag.examPlanId ? { examPlanId: diag.examPlanId } : {})
    });
    if (missing.length > 0) {
      await markTaskInvalid(cleanId);
      return {
        ok: false,
        taskId: cleanId,
        message: `${reasons.join('、')}，无法恢复此诊断任务，已标记失效。`,
        missingResources: missing,
        cleaned: true,
        autoReplayedWrites: false
      };
    }
    const [space, plan] = await Promise.all([
      db.spaces.get(diag.spaceId),
      diag.examPlanId ? db.examPlans.get(diag.examPlanId) : Promise.resolve(undefined)
    ]);
    const task = mapDiagnosticTask(
      diag,
      new Map(space ? [[space.id, space]] : []),
      new Map(plan ? [[plan.id, plan]] : [])
    );
    return {
      ok: true,
      taskId: cleanId,
      task,
      route: task.route,
      autoReplayedWrites: false
    };
  }

  // 4. Study: mock exam
  if (cleanId.startsWith('study:mock:')) {
    const id = cleanId.slice('study:mock:'.length);
    const exam = await db.exams.get(id);
    if (exam?.spaceId) {
      const spaceCheck = await validateScopeResources({ spaceId: exam.spaceId });
      if (spaceCheck.missing.length > 0) {
        await markTaskInvalid(cleanId);
        return {
          ok: false,
          taskId: cleanId,
          message: `${spaceCheck.reasons.join('、')}，无法恢复此模考任务，已标记失效。`,
          missingResources: spaceCheck.missing,
          cleaned: true,
          autoReplayedWrites: false
        };
      }
    }
    if (!exam || exam.deletedAt || exam.status === 'submitted') {
      await markTaskInvalid(cleanId);
      return {
        ok: false,
        taskId: cleanId,
        message: '该模拟考已交卷或已删除，已清理失效任务记录。',
        missingResources: [`mockExam:${id}`],
        cleaned: true,
        autoReplayedWrites: false
      };
    }
    const { missing, reasons } = await validateScopeResources({
      spaceId: exam.spaceId,
      ...(exam.examPlanId ? { examPlanId: exam.examPlanId } : {})
    });
    if (missing.length > 0) {
      await markTaskInvalid(cleanId);
      return {
        ok: false,
        taskId: cleanId,
        message: `${reasons.join('、')}，无法恢复此模考任务，已标记失效。`,
        missingResources: missing,
        cleaned: true,
        autoReplayedWrites: false
      };
    }
    const [space, plan] = await Promise.all([
      db.spaces.get(exam.spaceId),
      exam.examPlanId ? db.examPlans.get(exam.examPlanId) : Promise.resolve(undefined)
    ]);
    const task = mapMockExamTask(
      exam,
      new Map(space ? [[space.id, space]] : []),
      new Map(plan ? [[plan.id, plan]] : [])
    );
    return {
      ok: true,
      taskId: cleanId,
      task,
      route: task.route,
      autoReplayedWrites: false
    };
  }

  // 5. Study: lesson draft
  if (cleanId.startsWith('study:lesson_draft:')) {
    const id = cleanId.slice('study:lesson_draft:'.length);
    const lesson = await db.lessons.get(id);
    if (lesson?.spaceId) {
      const spaceCheck = await validateScopeResources({ spaceId: lesson.spaceId });
      if (spaceCheck.missing.length > 0) {
        await markTaskInvalid(cleanId);
        return {
          ok: false,
          taskId: cleanId,
          message: `${spaceCheck.reasons.join('、')}，无法恢复此课堂整理任务，已标记失效。`,
          missingResources: spaceCheck.missing,
          cleaned: true,
          autoReplayedWrites: false
        };
      }
    }
    if (!lesson || lesson.deletedAt || lesson.status === 'organized') {
      await markTaskInvalid(cleanId);
      return {
        ok: false,
        taskId: cleanId,
        message: '原课堂已删除或笔记已确认完成，已清理失效任务记录。',
        missingResources: [`lesson:${id}`],
        cleaned: true,
        autoReplayedWrites: false
      };
    }
    const { missing, reasons } = await validateScopeResources({
      spaceId: lesson.spaceId,
      lessonId: lesson.id
    });
    if (missing.length > 0) {
      await markTaskInvalid(cleanId);
      return {
        ok: false,
        taskId: cleanId,
        message: `${reasons.join('、')}，无法恢复此课堂整理任务，已标记失效。`,
        missingResources: missing,
        cleaned: true,
        autoReplayedWrites: false
      };
    }
    const space = await db.spaces.get(lesson.spaceId);
    const task = mapLessonDraftTask(lesson, new Map(space ? [[space.id, space]] : []));
    return {
      ok: true,
      taskId: cleanId,
      task,
      route: task.route,
      autoReplayedWrites: false
    };
  }

  // 6. English Coach tasks & drafts
  if (cleanId.startsWith('coach:')) {
    const parts = cleanId.split(':');
    const kindPart = parts[1];
    const targetId = parts.slice(2).join(':');
    if (!targetId) {
      return {
        ok: false,
        taskId: cleanId,
        message: '英语练习任务标识无效。',
        missingResources: [cleanId],
        cleaned: false,
        autoReplayedWrites: false
      };
    }

    if (kindPart === 'draft') {
      const draft = await db.englishCoachDrafts.get(targetId);
      if (!draft || !draft.content?.trim()) {
        await markTaskInvalid(cleanId);
        return {
          ok: false,
          taskId: cleanId,
          message: '原英语草稿已不存在或为空，已标记失效。',
          missingResources: [`coachDraft:${targetId}`],
          cleaned: true,
          autoReplayedWrites: false
        };
      }
      const { missing, reasons } = await validateScopeResources(
        {
          coachSessionId: draft.sessionId,
          ...(draft.taskId ? { coachTaskId: draft.taskId } : {}),
          ...(draft.materialId ? { coachMaterialId: draft.materialId } : {})
        },
        { skipArticleCheck: true }
      );
      if (missing.length > 0) {
        await markTaskInvalid(cleanId);
        return {
          ok: false,
          taskId: cleanId,
          message: `${reasons.join('、')}，无法继续此英语草稿，已标记失效。`,
          missingResources: missing,
          cleaned: true,
          autoReplayedWrites: false
        };
      }
      const session = (await db.englishCoachSessions.get(draft.sessionId))!;
      const task = await getIceTask(cleanId);
      return {
        ok: true,
        taskId: cleanId,
        ...(task ? { task } : {}),
        route: '#/english?from=tasks',
        coachResume: {
          sessionId: session.id,
          ...(draft.taskId ? { taskId: draft.taskId } : {}),
          ...(draft.materialId ? { materialId: draft.materialId } : {}),
          mode: draft.mode,
          title: session.title || `英语${COACH_MODE_LABELS[draft.mode]}`
        },
        autoReplayedWrites: false
      };
    }

    if (kindPart === 'quiz' || kindPart === 'speaking' || kindPart === 'task') {
      const coachTask = await db.englishCoachTasks.get(targetId);
      if (!coachTask || coachTask.status === 'done') {
        await markTaskInvalid(cleanId);
        return {
          ok: false,
          taskId: cleanId,
          message: '原英语练习任务已完成或已删除，已标记失效。',
          missingResources: [`coachTask:${targetId}`],
          cleaned: true,
          autoReplayedWrites: false
        };
      }
      const { missing, reasons } = await validateScopeResources(
        {
          coachSessionId: coachTask.sessionId,
          coachTaskId: coachTask.id,
          ...(coachTask.materialId ? { coachMaterialId: coachTask.materialId } : {})
        },
        { skipArticleCheck: true }
      );
      if (missing.length > 0) {
        await markTaskInvalid(cleanId);
        return {
          ok: false,
          taskId: cleanId,
          message: `${reasons.join('、')}，无法恢复此英语练习，已标记失效。`,
          missingResources: missing,
          cleaned: true,
          autoReplayedWrites: false
        };
      }
      const session = (await db.englishCoachSessions.get(coachTask.sessionId))!;
      const task = await getIceTask(cleanId);
      return {
        ok: true,
        taskId: cleanId,
        ...(task ? { task } : {}),
        route: '#/english?from=tasks',
        coachResume: {
          sessionId: session.id,
          taskId: coachTask.id,
          ...(coachTask.materialId ? { materialId: coachTask.materialId } : {}),
          mode: coachTask.mode,
          title: session.title || `英语${COACH_MODE_LABELS[coachTask.mode]}`
        },
        autoReplayedWrites: false
      };
    }
  }

  return {
    ok: false,
    taskId: cleanId,
    message: '未找到对应的任务记录。',
    missingResources: [cleanId],
    cleaned: false,
    autoReplayedWrites: false
  };
}

/** Cancels a scheduled, running, or recurring background IceTask. */
export async function cancelIceTask(taskId: string): Promise<IceTask | undefined> {
  const rawId = taskId.startsWith('bg:') ? taskId.slice('bg:'.length) : taskId;
  const cancelled = await cancelBackgroundTask(rawId);
  return cancelled ? mapBackgroundTask(cancelled) : undefined;
}

/** Dismisses an interrupted checkpoint or marks a resumable task hidden from the list. */
export async function dismissIceTask(taskId: string): Promise<boolean> {
  if (taskId.startsWith('resume:')) {
    const parsed = parseResumeTaskId(taskId);
    if (!parsed) return false;
    await clearIceResumeInTx(parsed.sessionId, parsed.turnId);
    return true;
  }
  if (taskId.startsWith('bg:')) {
    const cancelled = await cancelIceTask(taskId);
    return Boolean(cancelled);
  }
  await markTaskInvalid(taskId);
  return true;
}

/** Subscribes to all underlying store changes that affect the unified IceTask list. */
export function onIceTasksChanged(cb: () => void): Unsubscribe {
  const unsubs = [
    iceTasksChanged.subscribe(cb),
    englishCoachChanged.subscribe(cb),
    lessonsChanged.subscribe(cb),
    examsChanged.subscribe(cb),
    examplansChanged.subscribe(cb),
    spacesChanged.subscribe(cb),
    chatChanged.subscribe(cb)
  ];
  return () => {
    for (const unsub of unsubs) unsub();
  };
}

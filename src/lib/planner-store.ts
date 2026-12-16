import { formatLocalDate, parseIsoDate, addDaysToDateStr } from './planner';
import { aiConfigured, complete, getAiSettings, parseAiJson } from './ai';
import { listArticles } from './articles';
import { db } from './db';
import { plannerChanged, timelineChanged, trashChanged } from './events';
import { getSpaceWeakPoints, listKnowledgePoints } from './knowledge';
import { buildMemoryPromptContext } from './memory';
import {
  AiError,
  type StudyTask,
  type StudyTaskPriority,
  type StudyTaskStatus,
  type TimelineEvent,
  type TrashItem
} from './types';

const TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const VALID_STATUSES: ReadonlySet<StudyTaskStatus> = new Set(['todo', 'doing', 'done', 'skipped']);

export interface CreateStudyTaskInput {
  spaceId: string;
  title: string;
  description?: string;
  priority?: StudyTaskPriority;
  estimatedMinutes?: number;
  dueDate?: string | null;
  status?: StudyTaskStatus;
  sourceType?: 'manual' | 'ai';
  knowledgePointId?: string;
  articleId?: string;
}

export interface UpdateStudyTaskPatch {
  title?: string;
  description?: string;
  priority?: StudyTaskPriority;
  estimatedMinutes?: number;
  dueDate?: string | null;
  status?: StudyTaskStatus;
  knowledgePointId?: string;
  articleId?: string;
}

export interface WeekCalendar {
  spaceId: string;
  startDate: string;
  endDate: string;
  dates: string[];
  days: Record<string, StudyTask[]>;
  unscheduled: StudyTask[];
  outsideRange: StudyTask[];
}

export interface GenerateStudyPlanOptions {
  days?: number;
  dailyMinutes?: number;
  startDate?: string;
  useAi?: boolean;
  signal?: AbortSignal;
}

export interface GenerateStudyPlanResult {
  spaceId: string;
  source: 'ai' | 'local';
  fallbackReason?: string;
  days: number;
  dailyMinutes: number;
  tasks: StudyTask[];
  summary: string;
}

function getCurrentMondayDateStr(now = Date.now()): string {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const diffFromMonday = (today.getDay() + 6) % 7;
  today.setDate(today.getDate() - diffFromMonday);
  return formatLocalDate(today);
}

function normalizeDueDate(dueDate?: string | null): string | null {
  if (dueDate == null) return null;
  const trimmed = dueDate.trim();
  if (!trimmed) return null;
  // Validate format & real date
  return formatLocalDate(parseIsoDate(trimmed));
}

function normalizePriority(priority?: number): StudyTaskPriority {
  if (priority === 1 || priority === 2 || priority === 3) return priority;
  return 2;
}

function normalizeMinutes(minutes?: number): number {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return 30;
  return Math.max(5, Math.min(480, Math.round(minutes)));
}

function sortTasks(tasks: StudyTask[]): StudyTask[] {
  return [...tasks].sort((a, b) => {
    const dateA = a.dueDate ?? '9999-99-99';
    const dateB = b.dueDate ?? '9999-99-99';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.createdAt - b.createdAt;
  });
}

async function recordPlannerTimeline(
  type: TimelineEvent['type'],
  spaceId: string,
  title: string,
  detail: string,
  meta: Record<string, string | number | boolean | null>,
  entityId?: string
): Promise<void> {
  const event: TimelineEvent = {
    id: crypto.randomUUID(),
    type,
    title,
    detail,
    spaceId,
    entityId,
    meta,
    createdAt: Date.now()
  };
  await db.timelineEvents.add(event);
  timelineChanged.emit();
}

export async function listStudyTasks(spaceId: string): Promise<StudyTask[]> {
  const rows = await db.studyTasks.where('spaceId').equals(spaceId).toArray();
  return sortTasks(rows.filter((t) => t.deletedAt === undefined));
}

export async function listWeekCalendar(
  spaceId: string,
  startDateStr?: string
): Promise<WeekCalendar> {
  const startDate = startDateStr ? formatLocalDate(parseIsoDate(startDateStr)) : getCurrentMondayDateStr();
  const dates = Array.from({ length: 7 }, (_, i) => addDaysToDateStr(startDate, i));
  const endDate = dates[6];
  const days: Record<string, StudyTask[]> = {};
  for (const d of dates) days[d] = [];

  const tasks = await listStudyTasks(spaceId);
  const unscheduled: StudyTask[] = [];
  const outsideRange: StudyTask[] = [];

  for (const task of tasks) {
    if (!task.dueDate) {
      unscheduled.push(task);
    } else if (days[task.dueDate]) {
      days[task.dueDate].push(task);
    } else {
      outsideRange.push(task);
    }
  }

  return {
    spaceId,
    startDate,
    endDate,
    dates,
    days,
    unscheduled,
    outsideRange
  };
}

export async function createStudyTask(input: CreateStudyTaskInput): Promise<StudyTask> {
  const title = input.title.trim();
  if (!title) throw new Error('任务标题不能为空');
  const spaceId = input.spaceId.trim();
  if (!spaceId) throw new Error('必须指定所属课程');

  const status = input.status ?? 'todo';
  if (!VALID_STATUSES.has(status)) {
    throw new Error(`不支持的任务状态：${String(status)}`);
  }

  const now = Date.now();
  const task: StudyTask = {
    id: crypto.randomUUID(),
    spaceId,
    title,
    description: input.description?.trim() || undefined,
    priority: normalizePriority(input.priority),
    estimatedMinutes: normalizeMinutes(input.estimatedMinutes),
    dueDate: normalizeDueDate(input.dueDate),
    status,
    sourceType: input.sourceType ?? 'manual',
    knowledgePointId: input.knowledgePointId,
    articleId: input.articleId,
    completedAt: status === 'done' ? now : undefined,
    createdAt: now,
    updatedAt: now
  };

  await db.studyTasks.add(task);
  plannerChanged.emit();
  return task;
}

export async function updateStudyTask(
  id: string,
  patch: UpdateStudyTaskPatch
): Promise<StudyTask | undefined> {
  const existing = await db.studyTasks.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) throw new Error('任务标题不能为空');

  const nextStatus = patch.status ?? existing.status;
  if (!VALID_STATUSES.has(nextStatus)) {
    throw new Error(`不支持的任务状态：${String(nextStatus)}`);
  }

  const now = Date.now();
  const becameDone = existing.status !== 'done' && nextStatus === 'done';
  const leftDone = existing.status === 'done' && nextStatus !== 'done';

  const updated: StudyTask = {
    ...existing,
    title: nextTitle,
    description: patch.description !== undefined ? (patch.description.trim() || undefined) : existing.description,
    priority: patch.priority !== undefined ? normalizePriority(patch.priority) : existing.priority,
    estimatedMinutes: patch.estimatedMinutes !== undefined
      ? normalizeMinutes(patch.estimatedMinutes)
      : existing.estimatedMinutes,
    dueDate: patch.dueDate !== undefined ? normalizeDueDate(patch.dueDate) : existing.dueDate,
    status: nextStatus,
    knowledgePointId: patch.knowledgePointId !== undefined ? patch.knowledgePointId : existing.knowledgePointId,
    articleId: patch.articleId !== undefined ? patch.articleId : existing.articleId,
    completedAt: becameDone ? now : leftDone ? undefined : existing.completedAt,
    updatedAt: now
  };

  await db.studyTasks.put(updated);
  plannerChanged.emit();

  if (becameDone) {
    await recordPlannerTimeline(
      'task_completed',
      updated.spaceId,
      `完成学习任务：${updated.title}`,
      `预计用时 ${updated.estimatedMinutes} 分钟`,
      { kind: 'task_completed', estimatedMinutes: updated.estimatedMinutes, priority: updated.priority },
      updated.id
    );
  }

  return updated;
}

export async function moveTaskToDate(
  id: string,
  dueDate: string | null
): Promise<StudyTask | undefined> {
  return updateStudyTask(id, { dueDate });
}

export async function setTaskStatus(
  id: string,
  status: StudyTaskStatus
): Promise<StudyTask | undefined> {
  return updateStudyTask(id, { status });
}

export async function deleteStudyTask(id: string): Promise<boolean> {
  const existing = await db.studyTasks.get(id);
  if (!existing || existing.deletedAt !== undefined) return false;

  const now = Date.now();
  const updated: StudyTask = {
    ...existing,
    deletedAt: now,
    updatedAt: now
  };
  const trashItem: TrashItem = {
    id: `study_task:${existing.id}`,
    entityType: 'study_task',
    entityId: existing.id,
    title: existing.title,
    spaceId: existing.spaceId,
    snapshot: existing,
    deletedAt: now,
    expiresAt: now + TRASH_TTL_MS
  };

  await db.transaction('rw', db.studyTasks, db.trashItems, async () => {
    await db.studyTasks.put(updated);
    await db.trashItems.put(trashItem);
  });

  plannerChanged.emit();
  trashChanged.emit();
  return true;
}

interface DraftPlanTask {
  dayOffset: number;
  title: string;
  description?: string;
  priority: StudyTaskPriority;
  estimatedMinutes: number;
  knowledgePointId?: string;
  articleId?: string;
}

function parseAiPlan(
  raw: string,
  days: number,
  validKpIds: Set<string>,
  validArticleIds: Set<string>
): { summary: string; tasks: DraftPlanTask[] } | null {
  const parsed = parseAiJson(raw);
  if (!parsed || !Array.isArray(parsed.tasks)) return null;

  const tasks: DraftPlanTask[] = [];
  for (const item of parsed.tasks) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;
    const rawOffset = typeof rec.dayOffset === 'number' && Number.isFinite(rec.dayOffset)
      ? Math.round(rec.dayOffset)
      : tasks.length % days;
    const dayOffset = Math.max(0, Math.min(days - 1, rawOffset));
    const description = typeof rec.description === 'string' && rec.description.trim()
      ? rec.description.trim()
      : undefined;
    const priority = normalizePriority(typeof rec.priority === 'number' ? rec.priority : 2);
    const estimatedMinutes = normalizeMinutes(typeof rec.estimatedMinutes === 'number' ? rec.estimatedMinutes : 30);
    const kpId = typeof rec.knowledgePointId === 'string' && validKpIds.has(rec.knowledgePointId)
      ? rec.knowledgePointId
      : undefined;
    const articleId = typeof rec.articleId === 'string' && validArticleIds.has(rec.articleId)
      ? rec.articleId
      : undefined;

    tasks.push({ dayOffset, title, description, priority, estimatedMinutes, knowledgePointId: kpId, articleId });
  }

  if (tasks.length === 0) return null;
  const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
    ? parsed.summary.trim()
    : `已根据课程目标与薄弱项生成未来 ${days} 天学习计划（共 ${tasks.length} 项任务）。`;
  return { summary, tasks };
}

function buildLocalPlan(params: {
  spaceName: string;
  days: number;
  dailyMinutes: number;
  daysUntilExam: number | null;
  weakPoints: Array<{ id: string; name: string; masteryScore: number }>;
  unreadArticles: Array<{ id: string; title: string; studyStatus?: string }>;
  openWrongCount: number;
  dueFlashcardCount: number;
}): { summary: string; tasks: DraftPlanTask[] } {
  const {
    spaceName,
    days,
    dailyMinutes,
    daysUntilExam,
    weakPoints,
    unreadArticles,
    openWrongCount,
    dueFlashcardCount
  } = params;

  const focusMinutes = Math.max(15, Math.min(45, Math.round(dailyMinutes * 0.55)));
  const reviewMinutes = Math.max(10, Math.min(30, Math.max(15, dailyMinutes - focusMinutes)));

  const queue: Array<Omit<DraftPlanTask, 'dayOffset'>> = [];

  // 1. Weak knowledge points (highest priority)
  for (const kp of weakPoints) {
    queue.push({
      title: `攻克薄弱知识点：${kp.name}`,
      description: `当前掌握度 ${kp.masteryScore}%。梳理核心定义与推导，并完成针对性巩固练习。`,
      priority: 1,
      estimatedMinutes: focusMinutes,
      knowledgePointId: kp.id
    });
  }

  // 2. Unfinished materials
  for (const article of unreadArticles) {
    const verb = article.studyStatus === 'in_progress' ? '继续精读' : '精读材料';
    queue.push({
      title: `${verb}：${article.title}`,
      description: '边读边做关键划线摘录，并将核心概念转为闪卡。',
      priority: weakPoints.length > 0 ? 2 : 1,
      estimatedMinutes: focusMinutes,
      articleId: article.id
    });
  }

  // 3. Wrong questions & flashcards
  if (openWrongCount > 0) {
    queue.push({
      title: `复盘并重做 ${Math.min(openWrongCount, 10)} 道未掌握错题`,
      description: '归纳错因并补充记忆卡片，避免同类错误再次发生。',
      priority: 1,
      estimatedMinutes: reviewMinutes
    });
  }
  if (dueFlashcardCount > 0) {
    queue.push({
      title: `完成 ${Math.min(dueFlashcardCount, 20)} 张到期闪卡复习`,
      description: '利用 FSRS 间隔重复巩固核心概念与公式记忆。',
      priority: 2,
      estimatedMinutes: Math.min(25, reviewMinutes)
    });
  }

  // 4. Cold-start fallback when the space has neither weak points nor materials yet
  if (queue.length === 0) {
    const starterTemplates: Array<{ title: string; description: string; priority: StudyTaskPriority }> = [
      {
        title: `整理「${spaceName}」核心资料并导入阅读器`,
        description: '上传教材 PDF、讲义或笔记，建立本课程的基础学习库。',
        priority: 1
      },
      {
        title: `搭建「${spaceName}」一级知识图谱框架`,
        description: '按章节拆解 5–8 个关键知识点，明确学习路径与目标。',
        priority: 1
      },
      {
        title: `精读「${spaceName}」第 1 份核心材料并划线摘录`,
        description: '针对难点概念提炼笔记并生成首批复习闪卡。',
        priority: 2
      },
      {
        title: `完成「${spaceName}」首次摸底诊断自测`,
        description: '通过 5–8 道练习评估初始掌握度，定位优先攻克方向。',
        priority: 1
      },
      {
        title: `巩固「${spaceName}」首批闪卡与核心术语`,
        description: '复习重点概念，在长期记忆中沉淀常用专业术语。',
        priority: 2
      },
      {
        title: `复盘「${spaceName}」本周错题与易混点`,
        description: '整理易错概念对比清单，补齐知识盲区。',
        priority: 2
      }
    ];
    for (const tpl of starterTemplates) {
      queue.push({
        title: tpl.title,
        description: tpl.description,
        priority: tpl.priority,
        estimatedMinutes: focusMinutes
      });
    }
  }

  const tasks: DraftPlanTask[] = [];
  const dayLoad = Array.from({ length: days }, () => 0);

  // Reserve the final day for a wrap-up review / mock test when days >= 3
  const coreDays = days >= 3 ? days - 1 : days;

  // Distribute queued tasks across coreDays
  for (let i = 0; i < queue.length; i++) {
    // Pick the day with the lightest load among coreDays
    let targetDay = i % coreDays;
    for (let d = 0; d < coreDays; d++) {
      if (dayLoad[d] < dayLoad[targetDay]) targetDay = d;
    }
    if (dayLoad[targetDay] + queue[i].estimatedMinutes > dailyMinutes * 1.35 && tasks.length >= days) {
      continue;
    }
    tasks.push({ ...queue[i], dayOffset: targetDay });
    dayLoad[targetDay] += queue[i].estimatedMinutes;
  }

  // Ensure every core day has at least one actionable task
  for (let d = 0; d < coreDays; d++) {
    if (dayLoad[d] === 0) {
      const targetKp = weakPoints[d % Math.max(1, weakPoints.length)];
      tasks.push({
        dayOffset: d,
        title: targetKp
          ? `巩固复习：${targetKp.name}（练习与闪卡）`
          : `「${spaceName}」日常巩固与笔记复盘`,
        description: '回顾近期摘录与闪卡，完成 3–5 道巩固练习。',
        priority: 2,
        estimatedMinutes: Math.min(dailyMinutes, 30),
        knowledgePointId: targetKp?.id
      });
      dayLoad[d] += Math.min(dailyMinutes, 30);
    }
  }

  // Final day wrap-up / mock exam
  if (days >= 3) {
    const examTip = daysUntilExam !== null && daysUntilExam <= 14
      ? `距考试还有 ${daysUntilExam} 天，按考试时长完成一次全真模拟并复盘错题。`
      : '通过一次阶段小测检验本周薄弱点掌握情况，并更新下周计划。';
    tasks.push({
      dayOffset: days - 1,
      title: `「${spaceName}」阶段自测与错题总复盘`,
      description: examTip,
      priority: 1,
      estimatedMinutes: Math.min(dailyMinutes, Math.max(30, focusMinutes))
    });
  }

  tasks.sort((a, b) => a.dayOffset - b.dayOffset || a.priority - b.priority);

  const summaryParts = [
    `已按本地规则为「${spaceName}」生成未来 ${days} 天学习计划（每日约 ${dailyMinutes} 分钟，共 ${tasks.length} 项任务）`
  ];
  if (weakPoints.length > 0) summaryParts.push(`优先覆盖 ${weakPoints.length} 个薄弱知识点`);
  if (unreadArticles.length > 0) summaryParts.push(`串联 ${unreadArticles.length} 份待学材料`);
  if (daysUntilExam !== null && daysUntilExam >= 0) summaryParts.push(`距目标考试还有 ${daysUntilExam} 天`);

  return {
    summary: `${summaryParts.join('，')}。`,
    tasks
  };
}

export async function generateStudyPlan(
  spaceId: string,
  opts: GenerateStudyPlanOptions = {}
): Promise<GenerateStudyPlanResult> {
  const space = await db.spaces.get(spaceId);
  if (!space || space.deletedAt !== undefined) {
    throw new Error('未找到指定的课程');
  }

  const days = Math.max(1, Math.min(30, Math.round(opts.days ?? 7)));
  const dailyMinutes = Math.max(15, Math.min(360, Math.round(opts.dailyMinutes ?? 60)));
  const startDate = opts.startDate
    ? formatLocalDate(parseIsoDate(opts.startDate))
    : formatLocalDate(new Date());

  const now = Date.now();
  const [weakPoints, allPoints, allArticles, allWrongs, allCards, memoryContext, existingTasks] = await Promise.all([
    getSpaceWeakPoints(spaceId, 8),
    listKnowledgePoints(spaceId),
    listArticles({ spaceId }),
    db.wrongQuestions.where('spaceId').equals(spaceId).toArray(),
    db.flashcards.where('spaceId').equals(spaceId).toArray(),
    buildMemoryPromptContext(spaceId, { maxItems: 8, maxChars: 600 }),
    db.studyTasks.where('spaceId').equals(spaceId).toArray()
  ]);

  const unreadArticles = allArticles
    .filter((a) => a.readability === 'ok' && a.studyStatus !== 'completed' && a.progress < 0.95)
    .sort((a, b) => {
      const aProg = a.studyStatus === 'in_progress' ? 0 : 1;
      const bProg = b.studyStatus === 'in_progress' ? 0 : 1;
      return aProg - bProg || a.createdAt - b.createdAt;
    })
    .slice(0, 8);

  const openWrongCount = allWrongs.filter((w) => w.deletedAt === undefined && w.status !== 'mastered').length;
  const dueFlashcardCount = allCards.filter((c) => c.deletedAt === undefined && c.srs.due <= now).length;

  let daysUntilExam: number | null = null;
  const target = (await (await import('./course-exams')).schedule()).forCourse(space).find(p => p.date >= startDate);
  if (target) {
    try {
      const exam = parseIsoDate(target.date);
      const start = parseIsoDate(startDate);
      daysUntilExam = Math.round((exam.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
    } catch {
      daysUntilExam = null;
    }
  }

  const validKpIds = new Set(allPoints.map((kp) => kp.id));
  const validArticleIds = new Set(unreadArticles.map((a) => a.id));

  let source: 'ai' | 'local' = 'local';
  let fallbackReason: string | undefined;
  let plan: { summary: string; tasks: DraftPlanTask[] } | null = null;

  const shouldTryAi = opts.useAi !== false && aiConfigured();
  if (shouldTryAi) {
    const settings = getAiSettings();
    if (settings) {
      const systemPrompt = [
        '你是专业课程学习规划师。请结合课程概况、考试倒计时、薄弱知识点与待学资料，为用户拆解可执行的学习计划。',
        '只输出严格 JSON：{"summary":"简短规划说明","tasks":[{"dayOffset":0,"title":"任务标题","description":"执行要点","priority":1,"estimatedMinutes":30,"knowledgePointId":"可选原样ID","articleId":"可选原样ID"}]}。',
        `要求：dayOffset 范围为 0..${days - 1}；每日总时长尽量接近 ${dailyMinutes} 分钟；priority 为 1(高)/2(中)/3(低)；仅可使用给定清单中的 ID，不要编造 ID。`
      ].join('\n');

      const userPayload = {
        space: {
          name: space.name,
          category: space.category,
          description: space.description,
          targetScore: target?.targetScore ?? null,
          examTitle: target?.title, scopeText: target?.scopeText,
          examDate: target?.date ?? null,
          daysUntilExam
        },
        days,
        dailyMinutes,
        weakKnowledgePoints: weakPoints.map((kp) => ({
          id: kp.id,
          name: kp.name,
          masteryScore: kp.masteryScore
        })),
        unfinishedMaterials: unreadArticles.map((a) => ({
          id: a.id,
          title: a.title,
          studyStatus: a.studyStatus ?? 'not_started'
        })),
        openWrongCount,
        dueFlashcardCount,
        learnerMemory: memoryContext || undefined
      };

      try {
        const raw = await complete(
          settings,
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: JSON.stringify(userPayload) }
          ],
          1200,
          opts.signal
        );
        const parsed = parseAiPlan(raw, days, validKpIds, validArticleIds);
        if (parsed) {
          plan = parsed;
          source = 'ai';
        } else {
          fallbackReason = 'AI 返回的规划格式无效，已自动切换为本地规则生成计划';
        }
      } catch (error) {
        if (error instanceof AiError && error.code === 'aborted') {
          throw error;
        }
        fallbackReason = error instanceof Error
          ? `AI 规划调用失败（${error.message}），已自动切换为本地规则生成计划`
          : 'AI 规划调用失败，已自动切换为本地规则生成计划';
      }
    }
  } else if (opts.useAi === true && !aiConfigured()) {
    fallbackReason = '尚未配置 AI API Key，已自动使用本地规则生成计划';
  }

  if (!plan) {
    plan = buildLocalPlan({
      spaceName: space.name,
      days,
      dailyMinutes,
      daysUntilExam,
      weakPoints,
      unreadArticles,
      openWrongCount,
      dueFlashcardCount
    });
    source = 'local';
  }

  const createdAt = Date.now();
  const draftTasks: StudyTask[] = plan.tasks.map((draft, idx) => ({
    id: crypto.randomUUID(),
    spaceId,
    title: draft.title,
    description: draft.description,
    priority: draft.priority,
    estimatedMinutes: draft.estimatedMinutes,
    dueDate: addDaysToDateStr(startDate, draft.dayOffset),
    status: 'todo',
    sourceType: source === 'ai' ? 'ai' : 'manual',
    knowledgePointId: draft.knowledgePointId,
    articleId: draft.articleId,
    createdAt: createdAt + idx,
    updatedAt: createdAt + idx
  }));

  // Generating a plan repeatedly must not duplicate tasks already on the calendar.
  const existingKeys = new Set(
    existingTasks
      .filter((task) => task.deletedAt === undefined)
      .map((task) => `${task.title.trim()}|${task.dueDate ?? ''}`)
  );
  const createdTasks: StudyTask[] = [];
  for (const task of draftTasks) {
    const key = `${task.title.trim()}|${task.dueDate ?? ''}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    createdTasks.push(task);
  }
  const skippedCount = draftTasks.length - createdTasks.length;

  if (createdTasks.length > 0) {
    await db.studyTasks.bulkAdd(createdTasks);
  }
  plannerChanged.emit();

  const summarySuffix = skippedCount > 0 ? `；已跳过 ${skippedCount} 项已存在的任务` : '';
  if (createdTasks.length > 0) {
    await recordPlannerTimeline(
      'custom',
      spaceId,
      `生成「${space.name}」${days} 天学习计划`,
      `${plan.summary}${summarySuffix}`,
      {
        kind: 'plan_change',
        source,
        days,
        dailyMinutes,
        taskCount: createdTasks.length,
        skippedCount
      }
    );
  }

  return {
    spaceId,
    source,
    fallbackReason,
    days,
    dailyMinutes,
    tasks: createdTasks,
    summary: `${plan.summary}${summarySuffix}`
  };
}

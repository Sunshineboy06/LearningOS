import {
  AiError,
  type AgentStudyTool,
  type BankQuestionType,
  type EnglishCoachLevel,
  type EnglishCoachMode
} from '../types';

export class AgentPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentPolicyError';
  }
}

export type HostClarificationKind =
  | 'course_disambiguation'
  | 'cross_course_target'
  | 'write_confirmation';

export interface PendingClarificationDraft {
  tool: AgentStudyTool;
  kind: HostClarificationKind;
  allowedCourseIds?: string[];
  allowedCourseNames?: string[];
  targetLabel?: string;
}

export class AgentAuthorizationError extends AgentPolicyError {
  readonly authzKind: 'denied' | 'clarify';
  readonly clarification?: PendingClarificationDraft;

  constructor(
    message: string,
    authzKind: 'denied' | 'clarify' = 'denied',
    clarification?: PendingClarificationDraft
  ) {
    super(message);
    this.name = 'AgentAuthorizationError';
    this.authzKind = authzKind;
    this.clarification = clarification;
  }
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CANDIDATE_REF_RE = /^A[1-9]\d?$/;
const VALID_QUESTION_TYPES: ReadonlySet<BankQuestionType> = new Set([
  'choice',
  'true_false',
  'fill_blank',
  'short_answer'
]);

/** Strips URLs, HTML tags, routes, control markers and secret patterns from UI-facing strings. */
export function sanitizeLabel(raw: string | undefined, fallback: string, maxLen = 48): string {
  const cleaned = (raw ?? '')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, '')
    .replace(/\bBearer[ \t]+[A-Za-z0-9._~+\/=-]{6,}/gi, '[已隐藏]')
    .replace(/\bsk-[a-z0-9_-]{8,}/gi, '[已隐藏]')
    .replace(/((?:\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)\b|密钥|密码)["']?\s*[:=：]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;，；}]+)/gi, '$1[已隐藏]')
    .replace(/\b(?:https?|file|javascript|data|vbscript):\/\/?\S+/gi, '')
    .replace(/#\/\S+/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\[\[|\]\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  const chars = Array.from(cleaned);
  return chars.length > maxLen ? `${chars.slice(0, maxLen).join('').trimEnd()}…` : cleaned;
}

const SAFE_ERROR_PREFIXES = [
  '找不到',
  '当前考点版本',
  '考试已更新',
  '这场考试',
  '选定的模型服务不可用',
  '生成期间考试已更新',
  '其他窗口已更新考点',
  '新版考点',
  '未找到',
  '没有通过来源',
  '范围内的可用材料',
  '尚未配置',
  '正在梳理',
  '笔记正文不能为空',
  '请先确认',
  '目标课程',
  '所选目标课程',
  '未授权',
  '已按你的要求',
  '宿主已拦截',
  '当前对话正在处理',
  '未能识别',
  '未能完成',
  '操作已取消',
  '当前环境不支持',
  '尚未批准',
  '网页已切换',
  '链接句柄',
  '段落句柄',
  '文件下载链接',
  '所选网页摘录',
  '无效日期格式',
  '无效日历日期'
];

export function sanitizeToolError(error: unknown, fallback = '操作未完成，请稍后重试。'): string {
  if (error instanceof AgentPolicyError) {
    return sanitizeLabel(error.message, fallback, 96);
  }
  if (error instanceof AiError) {
    if (error.code === 'aborted') return '操作已取消';
    return sanitizeLabel(error.message, fallback, 96);
  }
  if (error instanceof Error) {
    const msg = error.message.trim();
    if (SAFE_ERROR_PREFIXES.some((prefix) => msg.startsWith(prefix))) {
      return sanitizeLabel(msg, fallback, 96);
    }
  }
  return fallback;
}

function assertPlainObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AgentPolicyError('工具参数格式不正确，未执行该操作。');
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new AgentPolicyError('工具参数格式不被允许，未执行该操作。');
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new AgentPolicyError('工具参数包含受限键，已拒绝执行。');
    }
  }
  return value as Record<string, unknown>;
}

function rejectExtraKeys(obj: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) {
      throw new AgentPolicyError('工具参数包含未允许的字段，未执行该操作。');
    }
  }
}

function readRequiredString(obj: Record<string, unknown>, field: string, minLen: number, maxLen: number): string {
  const val = obj[field];
  if (typeof val !== 'string') {
    throw new AgentPolicyError(`工具参数 ${field} 必须是字符串。`);
  }
  const trimmed = val.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new AgentPolicyError(`工具参数 ${field} 长度不在允许范围内（${minLen}-${maxLen}）。`);
  }
  return trimmed;
}

function readOptionalString(obj: Record<string, unknown>, field: string, maxLen: number): string | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== 'string') {
    throw new AgentPolicyError(`工具参数 ${field} 必须是字符串。`);
  }
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen) {
    throw new AgentPolicyError(`工具参数 ${field} 过长。`);
  }
  return trimmed;
}

function readOptionalBoolean(obj: Record<string, unknown>, field: string): boolean | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== 'boolean') {
    throw new AgentPolicyError(`工具参数 ${field} 必须是布尔值。`);
  }
  return val;
}

function readOptionalInt(obj: Record<string, unknown>, field: string, min: number, max: number): number | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== 'number' || !Number.isInteger(val) || val < min || val > max) {
    throw new AgentPolicyError(`工具参数 ${field} 必须是 ${min} 到 ${max} 的整数。`);
  }
  return val;
}

export interface SearchToolArgs {
  query: string;
  scope: 'current' | 'course';
  courseName?: string;
}

export interface InquiriesToolArgs {
  query?: string;
  status: 'open' | 'understood' | 'verified' | 'all';
  scope?: 'lesson' | 'course' | 'exam';
}

const VALID_COACH_MODES: ReadonlySet<EnglishCoachMode> = new Set([
  'listening', 'speaking', 'writing', 'translation', 'expressions'
]);
const VALID_COACH_LEVELS: ReadonlySet<EnglishCoachLevel> = new Set([
  'cet4', 'cet6', 'ielts', 'toefl', 'kaoyan', 'b1', 'b2', 'c1', 'general'
]);

export interface SaveNoteToolArgs {
  target: 'last_answer' | 'quoted_answer' | 'candidate' | 'web_excerpt';
  ref?: string;
  title?: string;
  content?: string;
  courseName?: string;
  pageId?: string;
  webHandle?: string;
  start?: number;
  end?: number;
}

export interface MakeCardToolArgs {
  front: string;
  back: string;
  ref?: string;
  tags?: string[];
  courseName?: string;
}

export interface OutlineToolArgs {
  brief: string;
  courseName?: string;
}

export interface ExamOverviewToolArgs {
  includeUnassigned?: boolean;
}

export interface DrillToolArgs {
  limit: number;
  includeUnassigned?: boolean;
}

export interface QuestionsToolArgs {
  count: number;
  topic?: string;
  questionTypes?: BankQuestionType[];
  proofStyle?: boolean;
  difficulty?: 1 | 2 | 3 | 4 | 5;
  feedbackRequirement?: string;
  lessonTitles?: string[];
}

export interface SearchNotesToolArgs {
  query?: string;
  scope: 'current' | 'course';
  courseName?: string;
  layer: 'raw' | 'digest' | 'knowledge' | 'all';
  limit: number;
}

export interface HandoffEnglishCoachToolArgs {
  mode: EnglishCoachMode;
  title?: string;
  text?: string;
  source?: 'selection' | 'quote' | 'note' | 'web_excerpt' | 'candidate';
  ref?: string;
  noteId?: string;
  pageId?: string;
  webHandle?: string;
  start?: number;
  end?: number;
  level?: EnglishCoachLevel;
}

export type PlanRelativeDay =
  | 'today'
  | 'tomorrow'
  | 'day_after_tomorrow'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

const VALID_RELATIVE_DAYS: ReadonlySet<string> = new Set([
  'today',
  'tomorrow',
  'day_after_tomorrow',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday'
]);

const CHINESE_RELATIVE_DATE_RE = /^(?:今天|今日|明天|明日|后天|(?:这|下)?(?:周|星期)[一二三四五六日天])$/;

function readOptionalDateOrRelative(
  obj: Record<string, unknown>,
  field: string,
  errorMessage: string
): string | undefined {
  const raw = readOptionalString(obj, field, 20);
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(lower) || VALID_RELATIVE_DAYS.has(lower) || CHINESE_RELATIVE_DATE_RE.test(raw)) {
    return lower;
  }
  throw new AgentPolicyError(errorMessage);
}

export interface CreateStudyPlanToolArgs {
  title: string;
  dueDate?: string;
  relativeDay?: PlanRelativeDay;
  description?: string;
  estimatedMinutes?: number;
  priority?: 1 | 2 | 3;
  courseName?: string;
}

export interface UpdateStudyPlanToolArgs {
  taskId?: string;
  titleQuery?: string;
  currentDate?: string;
  dueDate?: string;
  relativeDay?: PlanRelativeDay;
  title?: string;
  description?: string;
  estimatedMinutes?: number;
  priority?: 1 | 2 | 3;
  courseName?: string;
}

export interface CancelStudyPlanToolArgs {
  taskId?: string;
  titleQuery?: string;
  targetDate?: string;
  relativeDay?: PlanRelativeDay;
  courseName?: string;
}

export interface WebBrowseToolArgs {
  action: 'inspect' | 'navigate' | 'find' | 'select';
  pageId?: string;
  navKind?: 'open' | 'back' | 'forward';
  handle?: string;
  query?: string;
  start?: number;
  end?: number;
}

export type ValidatedToolArgs =
  | { tool: 'search'; args: SearchToolArgs }
  | { tool: 'inquiries'; args: InquiriesToolArgs }
  | { tool: 'save_note'; args: SaveNoteToolArgs }
  | { tool: 'make_card'; args: MakeCardToolArgs }
  | { tool: 'outline'; args: OutlineToolArgs }
  | { tool: 'exam_overview'; args: ExamOverviewToolArgs }
  | { tool: 'drill'; args: DrillToolArgs }
  | { tool: 'questions'; args: QuestionsToolArgs }
  | { tool: 'search_notes'; args: SearchNotesToolArgs }
  | { tool: 'handoff_english_coach'; args: HandoffEnglishCoachToolArgs }
  | { tool: 'create_study_plan'; args: CreateStudyPlanToolArgs }
  | { tool: 'update_study_plan'; args: UpdateStudyPlanToolArgs }
  | { tool: 'cancel_study_plan'; args: CancelStudyPlanToolArgs }
  | { tool: 'web_browse'; args: WebBrowseToolArgs };

export function validateToolArgs(tool: AgentStudyTool, rawArgs: unknown): ValidatedToolArgs {
  const obj = assertPlainObject(rawArgs);

  switch (tool) {
    case 'search': {
      rejectExtraKeys(obj, ['query', 'scope', 'courseName']);
      const query = readRequiredString(obj, 'query', 1, 100);
      if (/[\r\n]/.test(query)) {
        throw new AgentPolicyError('检索关键词不能包含换行。');
      }
      const rawScope = obj.scope ?? 'current';
      if (rawScope !== 'current' && rawScope !== 'course') {
        throw new AgentPolicyError('检索范围无效。');
      }
      const courseName = readOptionalString(obj, 'courseName', 60);
      if (rawScope === 'course' && !courseName) {
        throw new AgentPolicyError('跨课检索必须指明要对照的课程名称。');
      }
      if (rawScope === 'current' && courseName) {
        throw new AgentPolicyError('指定课程名时必须使用跨课只读范围。');
      }
      return { tool: 'search', args: { query, scope: rawScope, ...(courseName ? { courseName } : {}) } };
    }

    case 'inquiries': {
      rejectExtraKeys(obj, ['query', 'status', 'scope']);
      const query = readOptionalString(obj, 'query', 80);
      const rawStatus = obj.status ?? 'all';
      if (!['open', 'understood', 'verified', 'all'].includes(String(rawStatus))) {
        throw new AgentPolicyError('提问状态筛选值无效。');
      }
      const rawScope = obj.scope;
      if (rawScope !== undefined && rawScope !== 'lesson' && rawScope !== 'course' && rawScope !== 'exam') {
        throw new AgentPolicyError('提问查询范围无效。');
      }
      return {
        tool: 'inquiries',
        args: {
          ...(query ? { query } : {}),
          status: rawStatus as InquiriesToolArgs['status'],
          ...(rawScope ? { scope: rawScope } : {})
        }
      };
    }

    case 'save_note': {
      rejectExtraKeys(obj, ['target', 'ref', 'title', 'content', 'courseName', 'pageId', 'webHandle', 'start', 'end']);
      const rawTarget = obj.target ?? (obj.ref !== undefined ? 'candidate' : 'last_answer');
      if (rawTarget !== 'last_answer' && rawTarget !== 'quoted_answer' && rawTarget !== 'candidate' && rawTarget !== 'web_excerpt') {
        throw new AgentPolicyError('保存笔记的目标类型无效。');
      }
      const ref = readOptionalString(obj, 'ref', 12);
      if (ref !== undefined && !CANDIDATE_REF_RE.test(ref)) {
        throw new AgentPolicyError('引用编号无效，请仅使用宿主提供的候选编号。');
      }
      if (rawTarget === 'candidate' && !ref) {
        throw new AgentPolicyError('按候选保存笔记时必须提供候选编号。');
      }
      const pageId = readOptionalString(obj, 'pageId', 120);
      const webHandle = readOptionalString(obj, 'webHandle', 120);
      const start = readOptionalInt(obj, 'start', 0, 200_000);
      const end = readOptionalInt(obj, 'end', 0, 200_000);
      if (rawTarget === 'web_excerpt' && (!pageId || !webHandle)) {
        throw new AgentPolicyError('保存网页摘录必须提供有效的页面与段落句柄。');
      }
      const title = readOptionalString(obj, 'title', 60);
      const content = readOptionalString(obj, 'content', 8000);
      const courseName = readOptionalString(obj, 'courseName', 60);
      return {
        tool: 'save_note',
        args: {
          target: rawTarget,
          ...(ref ? { ref } : {}),
          ...(title ? { title } : {}),
          ...(content ? { content } : {}),
          ...(courseName ? { courseName } : {}),
          ...(pageId ? { pageId } : {}),
          ...(webHandle ? { webHandle } : {}),
          ...(start !== undefined ? { start } : {}),
          ...(end !== undefined ? { end } : {})
        }
      };
    }

    case 'make_card': {
      rejectExtraKeys(obj, ['front', 'back', 'ref', 'tags', 'courseName']);
      const front = readRequiredString(obj, 'front', 2, 400);
      const back = readRequiredString(obj, 'back', 2, 2000);
      const ref = readOptionalString(obj, 'ref', 12);
      if (ref !== undefined && !CANDIDATE_REF_RE.test(ref)) {
        throw new AgentPolicyError('闪卡来源编号无效，请仅使用宿主提供的候选编号。');
      }
      let tags: string[] | undefined;
      if (obj.tags !== undefined) {
        if (!Array.isArray(obj.tags) || obj.tags.length > 5) {
          throw new AgentPolicyError('闪卡标签必须是最多 5 个短语的数组。');
        }
        tags = obj.tags.map((item) => {
          if (typeof item !== 'string' || !item.trim() || item.trim().length > 24) {
            throw new AgentPolicyError('闪卡标签格式无效或过长。');
          }
          return item.trim();
        });
      }
      const courseName = readOptionalString(obj, 'courseName', 60);
      return {
        tool: 'make_card',
        args: {
          front,
          back,
          ...(ref ? { ref } : {}),
          ...(tags?.length ? { tags } : {}),
          ...(courseName ? { courseName } : {})
        }
      };
    }

    case 'outline': {
      rejectExtraKeys(obj, ['brief', 'courseName']);
      const brief = readRequiredString(obj, 'brief', 1, 2000);
      if (brief.includes('[[') || brief.includes(']]')) {
        throw new AgentPolicyError('考点修改要求包含保留符号，未执行。');
      }
      const courseName = readOptionalString(obj, 'courseName', 60);
      return {
        tool: 'outline',
        args: { brief, ...(courseName ? { courseName } : {}) }
      };
    }

    case 'exam_overview': {
      rejectExtraKeys(obj, ['includeUnassigned']);
      const includeUnassigned = readOptionalBoolean(obj, 'includeUnassigned');
      return {
        tool: 'exam_overview',
        args: { ...(includeUnassigned !== undefined ? { includeUnassigned } : {}) }
      };
    }

    case 'drill': {
      rejectExtraKeys(obj, ['limit', 'includeUnassigned']);
      const limit = readOptionalInt(obj, 'limit', 1, 10) ?? 5;
      const includeUnassigned = readOptionalBoolean(obj, 'includeUnassigned');
      return {
        tool: 'drill',
        args: { limit, ...(includeUnassigned !== undefined ? { includeUnassigned } : {}) }
      };
    }

    case 'questions': {
      rejectExtraKeys(obj, ['count', 'topic', 'questionTypes', 'proofStyle', 'difficulty', 'feedbackRequirement', 'lessonTitles']);
      const count = readOptionalInt(obj, 'count', 1, 10) ?? 3;
      const topic = readOptionalString(obj, 'topic', 120);
      const proofStyle = readOptionalBoolean(obj, 'proofStyle');
      const difficulty = readOptionalInt(obj, 'difficulty', 1, 5) as 1 | 2 | 3 | 4 | 5 | undefined;
      const feedbackRequirement = readOptionalString(obj, 'feedbackRequirement', 200);

      let questionTypes: BankQuestionType[] | undefined;
      if (obj.questionTypes !== undefined) {
        if (!Array.isArray(obj.questionTypes) || obj.questionTypes.length === 0 || obj.questionTypes.length > 4) {
          throw new AgentPolicyError('题型列表无效。');
        }
        questionTypes = obj.questionTypes.map((t) => {
          if (typeof t !== 'string' || !VALID_QUESTION_TYPES.has(t as BankQuestionType)) {
            throw new AgentPolicyError('请求了不支持的题型。');
          }
          return t as BankQuestionType;
        });
      }

      let lessonTitles: string[] | undefined;
      if (obj.lessonTitles !== undefined) {
        if (!Array.isArray(obj.lessonTitles) || obj.lessonTitles.length === 0 || obj.lessonTitles.length > 10) {
          throw new AgentPolicyError('指定课堂列表无效。');
        }
        lessonTitles = obj.lessonTitles.map((title) => {
          if (typeof title !== 'string' || !title.trim() || title.trim().length > 80) {
            throw new AgentPolicyError('课堂名称格式无效或过长。');
          }
          return title.trim();
        });
      }

      return {
        tool: 'questions',
        args: {
          count,
          ...(topic ? { topic } : {}),
          ...(questionTypes ? { questionTypes } : {}),
          ...(proofStyle !== undefined ? { proofStyle } : {}),
          ...(difficulty ? { difficulty } : {}),
          ...(feedbackRequirement ? { feedbackRequirement } : {}),
          ...(lessonTitles ? { lessonTitles } : {})
        }
      };
    }

    case 'search_notes': {
      rejectExtraKeys(obj, ['query', 'scope', 'courseName', 'layer', 'limit']);
      const query = readOptionalString(obj, 'query', 100);
      const rawScope = obj.scope ?? 'current';
      if (rawScope !== 'current' && rawScope !== 'course') {
        throw new AgentPolicyError('笔记检索范围无效。');
      }
      const courseName = readOptionalString(obj, 'courseName', 60);
      if (rawScope === 'course' && !courseName) {
        throw new AgentPolicyError('跨课检索笔记必须指明课程名称。');
      }
      if (rawScope === 'current' && courseName) {
        throw new AgentPolicyError('指定课程名称时必须使用跨课只读范围。');
      }
      const rawLayer = obj.layer ?? 'all';
      if (!['raw', 'digest', 'knowledge', 'all'].includes(String(rawLayer))) {
        throw new AgentPolicyError('笔记层级筛选值无效。');
      }
      const limit = readOptionalInt(obj, 'limit', 1, 10) ?? 5;
      return {
        tool: 'search_notes',
        args: {
          ...(query ? { query } : {}),
          scope: rawScope,
          ...(courseName ? { courseName } : {}),
          layer: rawLayer as SearchNotesToolArgs['layer'],
          limit
        }
      };
    }

    case 'handoff_english_coach': {
      rejectExtraKeys(obj, ['mode', 'title', 'text', 'source', 'ref', 'noteId', 'pageId', 'webHandle', 'start', 'end', 'level']);
      const rawMode = readOptionalString(obj, 'mode', 24) ?? 'listening';
      if (!VALID_COACH_MODES.has(rawMode as EnglishCoachMode)) {
        throw new AgentPolicyError('不支持的英语 Coach 练习模式。');
      }
      const title = readOptionalString(obj, 'title', 80);
      const text = readOptionalString(obj, 'text', 8000);
      const rawSource = obj.source;
      if (
        rawSource !== undefined &&
        !['selection', 'quote', 'note', 'web_excerpt', 'candidate'].includes(String(rawSource))
      ) {
        throw new AgentPolicyError('转交来源类型无效。');
      }
      const ref = readOptionalString(obj, 'ref', 12);
      if (ref !== undefined && !CANDIDATE_REF_RE.test(ref)) {
        throw new AgentPolicyError('候选回答编号无效。');
      }
      const noteId = readOptionalString(obj, 'noteId', 120);
      const pageId = readOptionalString(obj, 'pageId', 120);
      const webHandle = readOptionalString(obj, 'webHandle', 120);
      const start = readOptionalInt(obj, 'start', 0, 200_000);
      const end = readOptionalInt(obj, 'end', 0, 200_000);
      if (rawSource === 'note' && !noteId) {
        throw new AgentPolicyError('从笔记转交英语 Coach 时必须提供笔记 ID。');
      }
      if (rawSource === 'web_excerpt' && (!pageId || !webHandle)) {
        throw new AgentPolicyError('从网页摘录转交英语 Coach 时必须提供页面与段落句柄。');
      }
      const rawLevel = readOptionalString(obj, 'level', 24);
      if (rawLevel !== undefined && !VALID_COACH_LEVELS.has(rawLevel as EnglishCoachLevel)) {
        throw new AgentPolicyError('英语难度等级无效。');
      }
      return {
        tool: 'handoff_english_coach',
        args: {
          mode: rawMode as EnglishCoachMode,
          ...(title ? { title } : {}),
          ...(text ? { text } : {}),
          ...(rawSource ? { source: rawSource as HandoffEnglishCoachToolArgs['source'] } : {}),
          ...(ref ? { ref } : {}),
          ...(noteId ? { noteId } : {}),
          ...(pageId ? { pageId } : {}),
          ...(webHandle ? { webHandle } : {}),
          ...(start !== undefined ? { start } : {}),
          ...(end !== undefined ? { end } : {}),
          ...(rawLevel ? { level: rawLevel as EnglishCoachLevel } : {})
        }
      };
    }

    case 'create_study_plan': {
      rejectExtraKeys(obj, ['title', 'dueDate', 'relativeDay', 'description', 'estimatedMinutes', 'priority', 'courseName']);
      const title = readRequiredString(obj, 'title', 1, 100);
      const dueDate = readOptionalString(obj, 'dueDate', 20);
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        throw new AgentPolicyError('无效日期格式，请使用 YYYY-MM-DD。');
      }
      const rawRel = obj.relativeDay;
      if (rawRel !== undefined && !VALID_RELATIVE_DAYS.has(String(rawRel))) {
        throw new AgentPolicyError('相对日期选项无效。');
      }
      const description = readOptionalString(obj, 'description', 1000);
      const estimatedMinutes = readOptionalInt(obj, 'estimatedMinutes', 5, 480);
      const priority = readOptionalInt(obj, 'priority', 1, 3) as 1 | 2 | 3 | undefined;
      const courseName = readOptionalString(obj, 'courseName', 60);
      return {
        tool: 'create_study_plan',
        args: {
          title,
          ...(dueDate ? { dueDate } : {}),
          ...(rawRel ? { relativeDay: rawRel as PlanRelativeDay } : {}),
          ...(description ? { description } : {}),
          ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
          ...(priority !== undefined ? { priority } : {}),
          ...(courseName ? { courseName } : {})
        }
      };
    }

    case 'update_study_plan': {
      rejectExtraKeys(obj, ['taskId', 'titleQuery', 'currentDate', 'dueDate', 'relativeDay', 'title', 'description', 'estimatedMinutes', 'priority', 'courseName']);
      const taskId = readOptionalString(obj, 'taskId', 120);
      const titleQuery = readOptionalString(obj, 'titleQuery', 100);
      const currentDate = readOptionalDateOrRelative(obj, 'currentDate', '原日期格式无效，请使用 YYYY-MM-DD 或相对日期（如 tomorrow/明天/周五）。');
      const dueDate = readOptionalString(obj, 'dueDate', 20);
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        throw new AgentPolicyError('无效日期格式，请使用 YYYY-MM-DD。');
      }
      const rawRel = obj.relativeDay;
      if (rawRel !== undefined && !VALID_RELATIVE_DAYS.has(String(rawRel))) {
        throw new AgentPolicyError('相对日期选项无效。');
      }
      const title = readOptionalString(obj, 'title', 100);
      const description = readOptionalString(obj, 'description', 1000);
      const estimatedMinutes = readOptionalInt(obj, 'estimatedMinutes', 5, 480);
      const priority = readOptionalInt(obj, 'priority', 1, 3) as 1 | 2 | 3 | undefined;
      const courseName = readOptionalString(obj, 'courseName', 60);
      if (!dueDate && !rawRel && !title && description === undefined && estimatedMinutes === undefined && priority === undefined) {
        throw new AgentPolicyError('修改学习任务至少需要提供一项新内容（如新日期、标题或时长）。');
      }
      return {
        tool: 'update_study_plan',
        args: {
          ...(taskId ? { taskId } : {}),
          ...(titleQuery ? { titleQuery } : {}),
          ...(currentDate ? { currentDate } : {}),
          ...(dueDate ? { dueDate } : {}),
          ...(rawRel ? { relativeDay: rawRel as PlanRelativeDay } : {}),
          ...(title ? { title } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
          ...(priority !== undefined ? { priority } : {}),
          ...(courseName ? { courseName } : {})
        }
      };
    }

    case 'cancel_study_plan': {
      rejectExtraKeys(obj, ['taskId', 'titleQuery', 'targetDate', 'relativeDay', 'courseName']);
      const taskId = readOptionalString(obj, 'taskId', 120);
      const titleQuery = readOptionalString(obj, 'titleQuery', 100);
      const targetDate = readOptionalDateOrRelative(obj, 'targetDate', '无效日期格式，请使用 YYYY-MM-DD 或相对日期（如 tomorrow/明天/周五）。');
      const rawRel = obj.relativeDay;
      if (rawRel !== undefined && !VALID_RELATIVE_DAYS.has(String(rawRel))) {
        throw new AgentPolicyError('相对日期选项无效。');
      }
      const courseName = readOptionalString(obj, 'courseName', 60);
      return {
        tool: 'cancel_study_plan',
        args: {
          ...(taskId ? { taskId } : {}),
          ...(titleQuery ? { titleQuery } : {}),
          ...(targetDate ? { targetDate } : {}),
          ...(rawRel ? { relativeDay: rawRel as PlanRelativeDay } : {}),
          ...(courseName ? { courseName } : {})
        }
      };
    }

    case 'web_browse': {
      rejectExtraKeys(obj, ['action', 'pageId', 'navKind', 'handle', 'query', 'start', 'end']);
      const rawAction = readRequiredString(obj, 'action', 4, 16);
      if (!['inspect', 'navigate', 'find', 'select'].includes(rawAction)) {
        throw new AgentPolicyError('不支持的网页受控操作。');
      }
      const pageId = readOptionalString(obj, 'pageId', 120);
      const navKind = readOptionalString(obj, 'navKind', 16);
      const handle = readOptionalString(obj, 'handle', 120);
      const query = readOptionalString(obj, 'query', 100);
      const start = readOptionalInt(obj, 'start', 0, 200_000);
      const end = readOptionalInt(obj, 'end', 0, 200_000);
      if (rawAction !== 'inspect' && !pageId) {
        throw new AgentPolicyError('网页操作缺少当前页面标识。');
      }
      if (rawAction === 'navigate') {
        if (!navKind || !['open', 'back', 'forward'].includes(navKind)) {
          throw new AgentPolicyError('网页导航动作无效。');
        }
        if (navKind === 'open' && !handle) {
          throw new AgentPolicyError('打开链接时必须提供宿主列出的链接句柄。');
        }
      }
      if (rawAction === 'find' && !query) {
        throw new AgentPolicyError('网页查找必须提供关键词。');
      }
      if (rawAction === 'select' && !handle) {
        throw new AgentPolicyError('网页摘录必须提供有效的段落句柄。');
      }
      return {
        tool: 'web_browse',
        args: {
          action: rawAction as WebBrowseToolArgs['action'],
          ...(pageId ? { pageId } : {}),
          ...(navKind ? { navKind: navKind as WebBrowseToolArgs['navKind'] } : {}),
          ...(handle ? { handle } : {}),
          ...(query ? { query } : {}),
          ...(start !== undefined ? { start } : {}),
          ...(end !== undefined ? { end } : {})
        }
      };
    }
  }
}

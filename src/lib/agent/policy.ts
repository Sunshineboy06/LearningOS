import { AiError, type BankQuestionType, type StudyTool } from '../types';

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
  tool: StudyTool;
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
  '操作已取消'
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

export interface SaveNoteToolArgs {
  target: 'last_answer' | 'quoted_answer' | 'candidate';
  ref?: string;
  title?: string;
  content?: string;
  courseName?: string;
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

export type ValidatedToolArgs =
  | { tool: 'search'; args: SearchToolArgs }
  | { tool: 'inquiries'; args: InquiriesToolArgs }
  | { tool: 'save_note'; args: SaveNoteToolArgs }
  | { tool: 'make_card'; args: MakeCardToolArgs }
  | { tool: 'outline'; args: OutlineToolArgs }
  | { tool: 'exam_overview'; args: ExamOverviewToolArgs }
  | { tool: 'drill'; args: DrillToolArgs }
  | { tool: 'questions'; args: QuestionsToolArgs };

export function validateToolArgs(tool: StudyTool, rawArgs: unknown): ValidatedToolArgs {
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
      rejectExtraKeys(obj, ['target', 'ref', 'title', 'content', 'courseName']);
      const rawTarget = obj.target ?? (obj.ref !== undefined ? 'candidate' : 'last_answer');
      if (rawTarget !== 'last_answer' && rawTarget !== 'quoted_answer' && rawTarget !== 'candidate') {
        throw new AgentPolicyError('保存笔记的目标类型无效。');
      }
      const ref = readOptionalString(obj, 'ref', 12);
      if (ref !== undefined && !CANDIDATE_REF_RE.test(ref)) {
        throw new AgentPolicyError('引用编号无效，请仅使用宿主提供的候选编号。');
      }
      if (rawTarget === 'candidate' && !ref) {
        throw new AgentPolicyError('按候选保存笔记时必须提供候选编号。');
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
          ...(courseName ? { courseName } : {})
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
  }
}

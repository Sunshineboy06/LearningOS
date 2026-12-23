import { aiConfigured, complete, getAiSettings, parseAiJson } from './ai';
import { reviewTextLocally } from './ai-review';
import { db } from './db';
import type { ScopedDiagnosticSession, ScopedMockExam } from './exam-practice';
import { questionPool } from './exam-practice/scope';
import { examplansChanged, examsChanged, knowledgeChanged, timelineChanged, trashChanged } from './events';
import { applyKnowledgeAttemptInTx, listKnowledgePoints } from './knowledge';
import { textSimilarity } from './memory';
import {
  AiError,
  type BankQuestion,
  type BankQuestionType,
  type DiagnosticAnswerRecord,
  type DiagnosticResult,
  type DiagnosticSession,
  type MockExam,
  type MockExamItem,
  type MockExamKnowledgeStat,
  type MockExamReport,
  type TimelineEvent,
  type TrashItem,
  type WrongQuestion,
  type WrongQuestionStatus
} from './types';

const TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const VALID_QUESTION_TYPES: ReadonlySet<BankQuestionType> = new Set([
  'choice',
  'true_false',
  'fill_blank',
  'short_answer'
]);

const DEFAULT_POINTS_BY_TYPE: Record<BankQuestionType, number> = {
  choice: 5,
  true_false: 4,
  fill_blank: 6,
  short_answer: 10
};

const TYPE_LABELS: Record<BankQuestionType, string> = {
  choice: '单选题',
  true_false: '判断题',
  fill_blank: '填空题',
  short_answer: '简答题'
};

const submittingExams = new Set<string>();
const submittingDiagnostics = new Set<string>();

export interface CreateQuestionInput {
  spaceId: string;
  articleId?: string;
  knowledgePointId?: string;
  type: BankQuestionType;
  prompt: string;
  options?: string[];
  answer: string;
  explanation?: string;
  difficulty?: 1 | 2 | 3 | 4 | 5;
  tags?: string[];
  sourceType?: 'manual' | 'ai' | 'import';
}

export interface GenerateSpaceQuestionsOptions {
  count?: number;
  articleId?: string;
  knowledgePointId?: string;
  signal?: AbortSignal;
}

export interface GenerateSpaceQuestionsResult {
  spaceId: string;
  source: 'ai' | 'local';
  fallbackReason?: string;
  questions: BankQuestion[];
}

export interface QuestionAttemptResult {
  questionId: string;
  userAnswer: string;
  correct: boolean;
  scoreRatio: number;
  feedback: string;
  gradedBy: 'rule' | 'ai';
  wrongQuestion?: WrongQuestion;
}

export interface AssembleMockExamOptions {
  title?: string;
  durationMinutes?: number;
  questionCount?: number;
  rangeDays?: number;
  includeWrong?: boolean;
  examType?: 'mock' | 'diagnostic' | 'practice';
}

export interface MockExamTypeStat {
  type: BankQuestionType;
  label: string;
  total: number;
  correct: number;
  accuracy: number;
  earnedPoints: number;
  totalPoints: number;
}

export interface MockExamErrorDistribution {
  unanswered: number;
  wrongObjective: number;
  lowScoreSubjective: number;
  byDifficulty: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface DetailedMockExamReport extends MockExamReport {
  knowledgePerformance: MockExamKnowledgeStat[];
  typePerformance: MockExamTypeStat[];
  errorDistribution: MockExamErrorDistribution;
  suggestions: string[];
}

export interface DiagnosticKnowledgeAccuracy {
  knowledgePointId: string;
  knowledgePointName: string;
  total: number;
  correct: number;
  accuracy: number;
}

export interface DetailedDiagnosticResult extends DiagnosticResult {
  estimatedTier: 1 | 2 | 3 | 4 | 5;
  knowledgeAccuracy: DiagnosticKnowledgeAccuracy[];
  weakAreas: Array<{ knowledgePointId: string; name: string; accuracy: number }>;
  suggestions: string[];
}

export interface StartDiagnosticOutput {
  session: DiagnosticSession;
  nextQuestion: BankQuestion;
}

export interface SubmitDiagnosticAnswerOutput {
  session: DiagnosticSession;
  graded: QuestionAttemptResult;
  completed: boolean;
  nextQuestion: BankQuestion | null;
  result?: DetailedDiagnosticResult;
}

function clampDifficulty(value?: number): 1 | 2 | 3 | 4 | 5 {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 3;
  const n = Math.max(1, Math.min(5, Math.round(value)));
  return n as 1 | 2 | 3 | 4 | 5;
}

function normalizeChoiceAnswer(raw: string, options?: string[]): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // 1. Direct text match against options first (so "A graph" matches option text, not letter "A")
  if (options && options.length > 0) {
    const lower = trimmed.toLowerCase();
    const matchedIdx = options.findIndex((opt) => {
      const cleanOpt = opt.replace(/^[A-Za-z][.)、:]\s*/, '').trim().toLowerCase();
      return opt.trim().toLowerCase() === lower || cleanOpt === lower;
    });
    if (matchedIdx >= 0) return `OPT_${matchedIdx}`;
  }
  // 2. Standalone option letter or letter with explicit label punctuation (A, B., C), D、, A: ...)
  const letterMatch = /^([A-Za-z])(?:[.)、:]|\s*$)/.exec(trimmed);
  if (letterMatch && options && options.length > 0) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      return `OPT_${idx}`;
    }
  }
  // 3. 0-based numeric index if explicitly provided
  if (/^\d+$/.test(trimmed) && options && options.length > 0) {
    const idx = Number(trimmed);
    if (idx >= 0 && idx < options.length) return `OPT_${idx}`;
  }
  return trimmed.toLowerCase();
}

function normalizeBooleanAnswer(raw: string): 'true' | 'false' | null {
  const normalized = raw.trim().toLowerCase();
  if (['true', 't', 'yes', 'y', '1', '对', '正确', '是', '√', '✓'].includes(normalized)) {
    return 'true';
  }
  if (['false', 'f', 'no', 'n', '0', '错', '错误', '否', '×', '✗'].includes(normalized)) {
    return 'false';
  }
  return null;
}

function normalizeBlankText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[，。；：、！？,.!?;:]/g, '');
}

function extractKeyTerms(text: string): string[] {
  const lower = text.toLowerCase();
  const terms = new Set<string>();
  const latin = lower.match(/[a-z0-9]{3,}/g) ?? [];
  for (const w of latin) terms.add(w);
  const cjk = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const seg of cjk) {
    if (seg.length <= 4) {
      terms.add(seg);
    } else {
      for (let i = 0; i <= seg.length - 2; i += 2) {
        terms.add(seg.slice(i, i + 2));
      }
    }
  }
  return Array.from(terms);
}

async function gradeShortAnswer(
  question: BankQuestion,
  userAnswer: string,
  opts: { useAiGrading?: boolean; signal?: AbortSignal } = {}
): Promise<{ correct: boolean; scoreRatio: number; feedback: string; gradedBy: 'rule' | 'ai' }> {
  const trimmed = userAnswer.trim();
  if (!trimmed) {
    return {
      correct: false,
      scoreRatio: 0,
      feedback: `未作答。参考答案：${question.answer}`,
      gradedBy: 'rule'
    };
  }

  // Optional AI grading when configured
  if (opts.useAiGrading !== false && aiConfigured()) {
    const settings = getAiSettings();
    if (settings) {
      try {
        const raw = await complete(
          settings,
          [
            {
              role: 'system',
              content:
                '你是严格的课程阅卷助教。根据题目、参考答案与学生回答给出评分。只输出 JSON：{"scoreRatio":0.0到1.0之间数字,"correct":true或false,"feedback":"简洁中文评语"}。'
            },
            {
              role: 'user',
              content: JSON.stringify({
                prompt: question.prompt,
                referenceAnswer: question.answer,
                explanation: question.explanation,
                userAnswer: trimmed
              })
            }
          ],
          240,
          opts.signal
        );
        const parsed = parseAiJson(raw);
        if (parsed && typeof parsed.scoreRatio === 'number' && Number.isFinite(parsed.scoreRatio)) {
          const scoreRatio = Math.max(0, Math.min(1, parsed.scoreRatio));
          const correct = typeof parsed.correct === 'boolean' ? parsed.correct : scoreRatio >= 0.6;
          const feedback = typeof parsed.feedback === 'string' && parsed.feedback.trim()
            ? parsed.feedback.trim()
            : correct
              ? '要点覆盖较完整，回答正确。'
              : `要点不够完整。参考答案：${question.answer}`;
          return { correct, scoreRatio, feedback, gradedBy: 'ai' };
        }
      } catch (error) {
        if (error instanceof AiError && error.code === 'aborted') throw error;
        // Fall through to local rule-based grading
      }
    }
  }

  // Local rule-based grading: similarity + keyword coverage + length factor
  const sim = textSimilarity(trimmed, question.answer);
  const refTerms = extractKeyTerms(question.answer);
  const lowerUser = trimmed.toLowerCase();
  const matchedTerms = refTerms.filter((t) => lowerUser.includes(t));
  const keywordCoverage = refTerms.length > 0 ? matchedTerms.length / refTerms.length : sim;
  const lengthRatio = Math.min(1, trimmed.length / Math.max(8, Math.min(40, question.answer.length * 0.5)));

  const scoreRatio = Math.max(
    0,
    Math.min(1, Number((0.45 * sim + 0.45 * keywordCoverage + 0.1 * lengthRatio).toFixed(2)))
  );
  const correct = scoreRatio >= 0.6;
  const feedback = correct
    ? `回答覆盖核心要点（匹配度 ${Math.round(scoreRatio * 100)}%）。${question.explanation ? `解析：${question.explanation}` : ''}`
    : `要点覆盖不足（匹配度 ${Math.round(scoreRatio * 100)}%）。参考答案：${question.answer}`;

  return { correct, scoreRatio, feedback, gradedBy: 'rule' };
}

async function gradeQuestion(
  question: BankQuestion,
  userAnswer: string,
  opts: { useAiGrading?: boolean; signal?: AbortSignal } = {}
): Promise<{ correct: boolean; scoreRatio: number; feedback: string; gradedBy: 'rule' | 'ai' }> {
  const trimmed = userAnswer.trim();
  if (!trimmed) {
    return {
      correct: false,
      scoreRatio: 0,
      feedback: `未作答。正确答案：${question.answer}`,
      gradedBy: 'rule'
    };
  }

  if (question.type === 'choice') {
    const expected = normalizeChoiceAnswer(question.answer, question.options);
    const actual = normalizeChoiceAnswer(trimmed, question.options);
    const correct = expected !== '' && expected === actual;
    return {
      correct,
      scoreRatio: correct ? 1 : 0,
      feedback: correct
        ? (question.explanation ? `回答正确！${question.explanation}` : '回答正确！')
        : `回答有误，正确答案是 ${question.answer}。${question.explanation ?? ''}`.trim(),
      gradedBy: 'rule'
    };
  }

  if (question.type === 'true_false') {
    const expected = normalizeBooleanAnswer(question.answer);
    const actual = normalizeBooleanAnswer(trimmed);
    const correct = expected !== null && expected === actual;
    return {
      correct,
      scoreRatio: correct ? 1 : 0,
      feedback: correct
        ? (question.explanation ? `判断正确！${question.explanation}` : '判断正确！')
        : `判断有误，正确答案是「${expected === 'true' ? '正确' : '错误'}」。${question.explanation ?? ''}`.trim(),
      gradedBy: 'rule'
    };
  }

  if (question.type === 'fill_blank') {
    const alternatives = question.answer
      .split(/[|｜/；;]+/)
      .map(normalizeBlankText)
      .filter(Boolean);
    const actual = normalizeBlankText(trimmed);
    const correct = alternatives.includes(actual) || normalizeBlankText(question.answer) === actual;
    return {
      correct,
      scoreRatio: correct ? 1 : 0,
      feedback: correct
        ? (question.explanation ? `填空正确！${question.explanation}` : '填空正确！')
        : `填空有误，参考答案：${question.answer}。${question.explanation ?? ''}`.trim(),
      gradedBy: 'rule'
    };
  }

  return gradeShortAnswer(question, trimmed, opts);
}

async function upsertWrongQuestionOnAttempt(
  question: BankQuestion,
  userAnswer: string,
  correct: boolean,
  errorReason?: string
): Promise<WrongQuestion | undefined> {
  const now = Date.now();
  const candidates = await db.wrongQuestions.where('questionId').equals(question.id).toArray();
  const existing = candidates.find((w) => w.deletedAt === undefined);
  const attempts = (existing as (WrongQuestion & { attempts?: { at: number; correct: boolean }[] }) | undefined)?.attempts ?? [];
  const history = { attempts: [...attempts, { at: now, correct }] };

  if (!correct) {
    if (existing) {
      const updated: WrongQuestion = {
        ...existing,
        questionSnapshot: question,
        lastWrongAnswer: userAnswer,
        correctAnswer: question.answer,
        errorReason: errorReason ?? existing.errorReason,
        wrongCount: existing.wrongCount + 1,
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now,
        nextReviewAt: now + DAY_MS,
        updatedAt: now
      };
      await db.wrongQuestions.put(Object.assign(updated, history));
      return updated;
    }

    const created: WrongQuestion = {
      id: crypto.randomUUID(),
      spaceId: question.spaceId,
      questionId: question.id,
      knowledgePointId: question.knowledgePointId,
      questionSnapshot: question,
      lastWrongAnswer: userAnswer,
      correctAnswer: question.answer,
      errorReason,
      wrongCount: 1,
      consecutiveCorrect: 0,
      status: 'open',
      lastAttemptAt: now,
      nextReviewAt: now + DAY_MS,
      createdAt: now,
      updatedAt: now
    };
    await db.wrongQuestions.add(Object.assign(created, history));
    return created;
  }

  // Correct answer: if this question is tracked in wrong book, advance recovery progress
  if (existing && existing.status !== 'mastered') {
    const consecutiveCorrect = existing.consecutiveCorrect + 1;
    const status: WrongQuestionStatus = consecutiveCorrect >= 2 ? 'mastered' : 'reviewing';
    const updated: WrongQuestion = {
      ...existing,
      consecutiveCorrect,
      status,
      lastAttemptAt: now,
      nextReviewAt: status === 'mastered' ? undefined : now + 3 * DAY_MS,
      updatedAt: now
    };
    await db.wrongQuestions.put(Object.assign(updated, history));
    return updated;
  }

  return existing;
}

// ---------- Question bank & wrong book ----------

export async function listQuestions(
  spaceId: string,
  opts: { type?: BankQuestionType; knowledgePointId?: string; articleId?: string } = {}
): Promise<BankQuestion[]> {
  const rows = await db.questionBank.where('spaceId').equals(spaceId).toArray();
  return rows
    .filter((q) => {
      if (q.deletedAt !== undefined) return false;
      if (opts.type && q.type !== opts.type) return false;
      if (opts.knowledgePointId && q.knowledgePointId !== opts.knowledgePointId) return false;
      if (opts.articleId && q.articleId !== opts.articleId) return false;
      return true;
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function createQuestion(input: CreateQuestionInput): Promise<BankQuestion> {
  const prompt = input.prompt.trim();
  if (!prompt) throw new Error('题目题干不能为空');
  const answer = input.answer.trim();
  if (!answer) throw new Error('题目标准答案不能为空');
  if (!VALID_QUESTION_TYPES.has(input.type)) {
    throw new Error(`不支持的题型：${String(input.type)}`);
  }

  const options = input.type === 'choice'
    ? (input.options ?? []).map((o) => o.trim()).filter(Boolean)
    : undefined;
  if (input.type === 'choice' && (!options || options.length < 2)) {
    throw new Error('单选题至少需要 2 个选项');
  }

  const now = Date.now();
  const question: BankQuestion = {
    id: crypto.randomUUID(),
    spaceId: input.spaceId.trim(),
    articleId: input.articleId,
    knowledgePointId: input.knowledgePointId,
    type: input.type,
    prompt,
    options,
    answer,
    explanation: input.explanation?.trim() || undefined,
    difficulty: clampDifficulty(input.difficulty),
    tags: input.tags?.map((t) => t.trim()).filter(Boolean),
    sourceType: input.sourceType ?? 'manual',
    createdAt: now,
    updatedAt: now
  };

  await db.questionBank.add(question);
  examsChanged.emit();
  return question;
}

export async function deleteQuestion(id: string): Promise<boolean> {
  const existing = await db.questionBank.get(id);
  if (!existing || existing.deletedAt !== undefined) return false;

  const now = Date.now();
  const updated: BankQuestion = {
    ...existing,
    deletedAt: now,
    updatedAt: now
  };
  const trashItem: TrashItem = {
    id: `question:${existing.id}`,
    entityType: 'question',
    entityId: existing.id,
    title: existing.prompt.slice(0, 60),
    spaceId: existing.spaceId,
    snapshot: existing,
    deletedAt: now,
    expiresAt: now + TRASH_TTL_MS
  };

  await db.transaction('rw', db.questionBank, db.trashItems, async () => {
    await db.questionBank.put(updated);
    await db.trashItems.put(trashItem);
  });

  examsChanged.emit();
  trashChanged.emit();
  return true;
}

export function parseAiQuestions(
  raw: string,
  spaceId: string,
  validKpIds: Set<string>,
  defaultArticleId?: string,
  defaultKpId?: string
): BankQuestion[] {
  const parsed = parseAiJson(raw);
  let list: unknown[] | undefined;
  if (parsed && Array.isArray(parsed.questions)) {
    list = parsed.questions;
  } else {
    const cleaned = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? raw;
    try {
      const arr = JSON.parse(cleaned);
      if (Array.isArray(arr)) list = arr;
    } catch {
      list = undefined;
    }
  }
  if (!list) return [];

  const now = Date.now();
  const results: BankQuestion[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawType = typeof rec.type === 'string' ? rec.type.trim() : '';
    const type: BankQuestionType = VALID_QUESTION_TYPES.has(rawType as BankQuestionType)
      ? (rawType as BankQuestionType)
      : 'short_answer';
    const prompt = typeof rec.prompt === 'string' ? rec.prompt.trim() : '';
    const answer = typeof rec.answer === 'string' ? rec.answer.trim() : '';
    if (!prompt || !answer) continue;

    const options = type === 'choice' && Array.isArray(rec.options)
      ? rec.options.filter((o): o is string => typeof o === 'string' && Boolean(o.trim())).map((o) => reviewTextLocally(o.trim()).text)
      : undefined;
    if (type === 'choice' && (!options || options.length < 2)) continue;

    const kpId = typeof rec.knowledgePointId === 'string' && validKpIds.has(rec.knowledgePointId)
      ? rec.knowledgePointId
      : defaultKpId;

    results.push({
      id: crypto.randomUUID(),
      spaceId,
      articleId: defaultArticleId,
      knowledgePointId: kpId,
      type,
      prompt: reviewTextLocally(prompt).text,
      options,
      answer: reviewTextLocally(answer).text,
      explanation: typeof rec.explanation === 'string' && rec.explanation.trim()
        ? reviewTextLocally(rec.explanation.trim()).text
        : undefined,
      difficulty: clampDifficulty(typeof rec.difficulty === 'number' ? rec.difficulty : 3),
      tags: Array.isArray(rec.tags)
        ? rec.tags.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).map((t) => t.trim())
        : undefined,
      sourceType: 'ai',
      createdAt: now + i,
      updatedAt: now + i
    });
  }
  return results;
}

function buildLocalFallbackQuestions(params: {
  spaceId: string;
  count: number;
  articleId?: string;
  knowledgePoints: Array<{ id: string; name: string; description: string }>;
  flashcards: Array<{ front: string; back: string; knowledgePointId?: string }>;
  excerpts: string[];
}): BankQuestion[] {
  const { spaceId, count, articleId, knowledgePoints, flashcards, excerpts } = params;
  const now = Date.now();
  const created: BankQuestion[] = [];

  // 1. From flashcards (convert into short_answer / fill_blank)
  for (const card of flashcards) {
    if (created.length >= count) break;
    created.push({
      id: crypto.randomUUID(),
      spaceId,
      articleId,
      knowledgePointId: card.knowledgePointId,
      type: card.back.length <= 24 ? 'fill_blank' : 'short_answer',
      prompt: card.front,
      answer: card.back,
      explanation: `源自课程闪卡复习要点：${card.back}`,
      difficulty: 2,
      sourceType: 'manual',
      createdAt: now + created.length,
      updatedAt: now + created.length
    });
  }

  // 2. From knowledge points (short answer + true/false)
  for (const kp of knowledgePoints) {
    if (created.length >= count) break;
    const answerText = kp.description || `掌握「${kp.name}」的核心定义、适用条件与常见应用场景`;
    created.push({
      id: crypto.randomUUID(),
      spaceId,
      articleId,
      knowledgePointId: kp.id,
      type: 'short_answer',
      prompt: `请简述知识点「${kp.name}」的核心内容及关键注意事项。`,
      answer: answerText,
      explanation: kp.description || `复习「${kp.name}」的基础框架与例题。`,
      difficulty: 3,
      tags: [kp.name],
      sourceType: 'manual',
      createdAt: now + created.length,
      updatedAt: now + created.length
    });
  }

  // 3. From article excerpts
  for (const excerpt of excerpts) {
    if (created.length >= count) break;
    const sentences = excerpt
      .split(/[。.!?\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 16);
    for (const sentence of sentences) {
      if (created.length >= count) break;
      created.push({
        id: crypto.randomUUID(),
        spaceId,
        articleId,
        type: 'true_false',
        prompt: `判断以下源自课程材料的表述是否正确：${sentence.slice(0, 140)}`,
        answer: 'true',
        explanation: '该表述直接摘自本课程学习材料原文。',
        difficulty: 2,
        sourceType: 'manual',
        createdAt: now + created.length,
        updatedAt: now + created.length
      });
    }
  }

  return created.slice(0, count);
}

export async function generateSpaceQuestions(
  spaceId: string,
  opts: GenerateSpaceQuestionsOptions = {}
): Promise<GenerateSpaceQuestionsResult> {
  const space = await db.spaces.get(spaceId);
  if (!space || space.deletedAt !== undefined) {
    throw new Error('未找到指定的课程');
  }

  const count = Math.max(1, Math.min(20, Math.round(opts.count ?? 6)));
  const knowledgePoints = await listKnowledgePoints(spaceId);
  const validKpIds = new Set(knowledgePoints.map((kp) => kp.id));

  // Gather material text from specified article or recent space articles
  const summaries = opts.articleId
    ? (await db.articleSummaries.get(opts.articleId) ? [await db.articleSummaries.get(opts.articleId)] : [])
    : await db.articleSummaries.where('spaceId').equals(spaceId).toArray();

  const activeSummaries = summaries
    .filter((a): a is NonNullable<typeof a> => Boolean(a && a.deletedAt === undefined))
    .slice(0, 4);

  const aiExcerpts: string[] = [];
  const localExcerpts: string[] = [];
  for (const summary of activeSummaries) {
    const content = await db.articles.get(summary.id);
    if (content && content.blocks.length > 0) {
      const text = content.blocks.map((b) => b.text).join('\n').slice(0, 2200);
      aiExcerpts.push(`【${summary.title}】\n${text}`);
      localExcerpts.push(text);
    }
  }

  const flashcards = (await db.flashcards.where('spaceId').equals(spaceId).toArray())
    .filter((c) => c.deletedAt === undefined)
    .slice(0, 12);

  let fallbackReason: string | undefined;
  const settings = getAiSettings();
  if (aiConfigured() && settings) {
    const systemPrompt = [
      '你是课程出题专家。请基于给定的课程背景、知识点与材料内容，生成覆盖多种题型的练习题。',
      '题型 type 仅限：choice（单选，必须含 4 个 options，answer 为 A/B/C/D 或选项原文）、true_false（判断，answer 为 "true" 或 "false"）、fill_blank（填空，answer 为精准词句）、short_answer（简答，answer 为参考要点）。',
      'difficulty 为 1 到 5 的整数，explanation 为简洁中文解析，knowledgePointId 仅可使用给定清单中的 ID。',
      `请生成 ${count} 道高质量题目，只输出严格 JSON：{"questions":[{"type":"choice","prompt":"...","options":["A. ...","B. ...","C. ...","D. ..."],"answer":"A","explanation":"...","difficulty":3,"knowledgePointId":"可选ID"}]}。`
    ].join('\n');

    const userPayload = {
      spaceName: space.name,
      category: space.category,
      description: space.description,
      count,
      knowledgePoints: knowledgePoints.slice(0, 15).map((kp) => ({
        id: kp.id,
        name: kp.name,
        description: kp.description
      })),
      materials: aiExcerpts.join('\n\n').slice(0, 5000) || '（暂无上传材料，请围绕课程核心知识出题）'
    };

    try {
      const raw = await complete(
        settings,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(userPayload) }
        ],
        1800,
        opts.signal
      );
      const aiQuestions = parseAiQuestions(raw, spaceId, validKpIds, opts.articleId, opts.knowledgePointId);
      if (aiQuestions.length > 0) {
        const sliced = aiQuestions.slice(0, count);
        await db.questionBank.bulkAdd(sliced);
        examsChanged.emit();
        return { spaceId, source: 'ai', questions: sliced };
      }
      fallbackReason = 'AI 返回的题目 JSON 格式不完整，已切换为本地规则生成基础练习题';
    } catch (error) {
      if (error instanceof AiError && error.code === 'aborted') throw error;
      fallbackReason = error instanceof Error
        ? `AI 出题失败（${error.message}），已降级为本地规则生成练习题`
        : 'AI 出题失败，已降级为本地规则生成练习题';
    }
  } else {
    fallbackReason = '尚未配置 AI API Key，已基于本地知识点/闪卡/材料生成基础练习题';
  }

  const localQuestions = buildLocalFallbackQuestions({
    spaceId,
    count,
    articleId: opts.articleId,
    knowledgePoints,
    flashcards,
    excerpts: localExcerpts
  });

  if (localQuestions.length > 0) {
    await db.questionBank.bulkAdd(localQuestions);
    examsChanged.emit();
  }

  return {
    spaceId,
    source: 'local',
    fallbackReason: localQuestions.length > 0
      ? fallbackReason
      : `${fallbackReason}（当前课程尚无知识点、闪卡或材料，请先添加内容或配置 AI）`,
    questions: localQuestions
  };
}

export interface AddWrongQuestionInput {
  spaceId: string;
  questionId?: string;
  articleId?: string;
  knowledgePointId?: string;
  type?: BankQuestionType;
  prompt: string;
  options?: string[];
  answer: string;
  explanation?: string;
  difficulty?: 1 | 2 | 3 | 4 | 5;
  tags?: string[];
  wrongAnswer?: string;
  errorReason?: string;
  note?: string;
}

/** Directly saves an organized mistake into the course wrong book (creating its bank question if needed). */
export async function addWrongQuestion(input: AddWrongQuestionInput): Promise<{ question: BankQuestion; wrong: WrongQuestion; created: boolean }> {
  const spaceId = input.spaceId.trim();
  if (!spaceId) throw new Error('需要指定课程');
  const prompt = input.prompt.trim();
  if (!prompt) throw new Error('错题题干不能为空');
  const now = Date.now();
  let question = input.questionId ? await db.questionBank.get(input.questionId) : undefined;
  if (input.questionId && (!question || question.deletedAt !== undefined)) throw new Error('找不到这道题');
  if (question && question.spaceId !== spaceId) throw new Error('题目不属于该课程');
  if (!question) {
    const answer = (input.answer ?? '').trim();
    if (!answer) throw new Error('错题答案不能为空');
    const type = input.type ?? 'short_answer';
    if (!VALID_QUESTION_TYPES.has(type)) throw new Error(`不支持的题型：${String(type)}`);
    const options = type === 'choice' ? (input.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined;
    if (type === 'choice' && (!options || options.length < 2)) throw new Error('单选题至少需要 2 个选项');
    question = {
      id: crypto.randomUUID(),
      spaceId,
      ...(input.articleId ? { articleId: input.articleId } : {}),
      ...(input.knowledgePointId ? { knowledgePointId: input.knowledgePointId } : {}),
      type,
      prompt,
      ...(options ? { options } : {}),
      answer,
      ...(input.explanation?.trim() ? { explanation: input.explanation.trim() } : {}),
      difficulty: clampDifficulty(input.difficulty),
      ...(input.tags?.length ? { tags: input.tags.map((t) => t.trim()).filter(Boolean) } : {}),
      sourceType: 'manual',
      createdAt: now,
      updatedAt: now
    };
  }
  const existing = (await db.wrongQuestions.where('questionId').equals(question.id).toArray())
    .find((w) => w.deletedAt === undefined);
  const wrong: WrongQuestion = existing
    ? {
        ...existing,
        questionSnapshot: question,
        lastWrongAnswer: input.wrongAnswer ?? existing.lastWrongAnswer ?? '',
        correctAnswer: question.answer,
        ...(input.errorReason !== undefined ? { errorReason: input.errorReason } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        wrongCount: Math.max(1, existing.wrongCount),
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now,
        nextReviewAt: now + DAY_MS,
        updatedAt: now
      }
    : {
        id: crypto.randomUUID(),
        spaceId,
        questionId: question.id,
        ...(question.knowledgePointId ? { knowledgePointId: question.knowledgePointId } : {}),
        questionSnapshot: question,
        lastWrongAnswer: input.wrongAnswer ?? '',
        correctAnswer: question.answer,
        ...(input.errorReason ? { errorReason: input.errorReason } : {}),
        ...(input.note ? { note: input.note } : {}),
        wrongCount: 1,
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now,
        nextReviewAt: now + DAY_MS,
        createdAt: now,
        updatedAt: now
      };
  await db.transaction('rw', [db.questionBank, db.wrongQuestions, db.timelineEvents], async () => {
    if (!await db.questionBank.get(question!.id)) await db.questionBank.add(question!);
    await db.wrongQuestions.put(wrong);
    await db.timelineEvents.add({
      id: crypto.randomUUID(), type: 'wrong_question_added', spaceId,
      title: `错题：${prompt.slice(0, 60)}`, entityId: wrong.id, createdAt: now
    }).catch(() => {});
  });
  examsChanged.emit();
  return { question, wrong, created: !existing };
}

export async function listWrongQuestions(
  spaceId?: string,
  status?: WrongQuestionStatus
): Promise<WrongQuestion[]> {
  const rows = spaceId
    ? await db.wrongQuestions.where('spaceId').equals(spaceId).toArray()
    : await db.wrongQuestions.toArray();
  return rows
    .filter((w) => w.deletedAt === undefined && (!spaceId || w.spaceId === spaceId) && (!status || w.status === status))
    .sort((a, b) => b.lastAttemptAt - a.lastAttemptAt);
}

export async function deleteWrongQuestion(id: string): Promise<boolean> {
  const existing = await db.wrongQuestions.get(id);
  if (!existing || existing.deletedAt !== undefined) return false;
  const now = Date.now();
  await db.transaction('rw', [db.wrongQuestions, db.trashItems], async () => {
    await db.wrongQuestions.put({ ...existing, deletedAt: now, updatedAt: now });
    await db.trashItems.put({
      id: `wrong:${existing.id}`, entityType: 'wrong_question', entityId: existing.id,
      title: existing.questionSnapshot?.prompt?.slice(0, 60) ?? '错题', spaceId: existing.spaceId,
      snapshot: existing, deletedAt: now, expiresAt: now + TRASH_TTL_MS
    });
  });
  examsChanged.emit();
  return true;
}

export async function resolveWrongQuestion(id: string): Promise<WrongQuestion | undefined> {
  const existing = await db.wrongQuestions.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;
  const updated: WrongQuestion = {
    ...existing,
    status: 'mastered',
    updatedAt: Date.now()
  };
  delete updated.nextReviewAt;
  await db.wrongQuestions.put(updated);
  examsChanged.emit();
  return updated;
}

export async function submitQuestionAttempt(
  questionId: string,
  answer: string,
  opts: { useAiGrading?: boolean; signal?: AbortSignal } = {}
): Promise<QuestionAttemptResult> {
  const question = await db.questionBank.get(questionId);
  if (!question || question.deletedAt !== undefined) {
    throw new Error('未找到对应的题目');
  }

  const graded = await gradeQuestion(question, answer, opts);
  // A correct first attempt never enters the wrong book. Keep a single independent record
  // for every standalone attempt. Diagnostics and exams already have their own answer rows.
  const { wrongQuestion, updated } = await db.transaction('rw',
    [db.wrongQuestions, db.knowledgePoints, db.flashcards, db.timelineEvents], async () => {
      const wrongQuestion = await upsertWrongQuestionOnAttempt(
        question, answer, graded.correct, graded.correct ? undefined : graded.feedback
      );
      const updated = question.knowledgePointId
        ? await applyKnowledgeAttemptInTx(question.knowledgePointId, graded.correct, 0.75 + question.difficulty * 0.25)
        : undefined;
      await db.timelineEvents.add({
        id: crypto.randomUUID(), type: 'exercise_completed', spaceId: question.spaceId, entityId: question.id,
        title: graded.correct ? '题库练习答对' : '题库练习答错',
        meta: { kind: 'bank_attempt', correct: graded.correct }, createdAt: Date.now()
      });
      return { wrongQuestion, updated };
    });
  if (updated) knowledgeChanged.emit();
  timelineChanged.emit();
  examsChanged.emit();

  return {
    questionId: question.id,
    userAnswer: answer,
    correct: graded.correct,
    scoreRatio: graded.scoreRatio,
    feedback: graded.feedback,
    gradedBy: graded.gradedBy,
    wrongQuestion
  };
}

// ---------- Mock exams ----------

export async function listExams(spaceId: string): Promise<MockExam[]> {
  const rows = await db.exams.where('spaceId').equals(spaceId).toArray();
  return rows
    .filter((e) => e.deletedAt === undefined)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getExam(examId: string): Promise<MockExam | undefined> {
  const exam = await db.exams.get(examId);
  if (!exam || exam.deletedAt !== undefined) return undefined;
  return exam;
}

export async function assembleMockExam(
  spaceId: string,
  opts: AssembleMockExamOptions = {}
): Promise<MockExam> {
  return assembleFromPool(spaceId, await listQuestions(spaceId), opts);
}

// Shared selection and scoring for ordinary course exams and scoped plans.
export async function assembleFromPool(
  spaceId: string, allQuestions: BankQuestion[], opts: AssembleMockExamOptions,
  scope?: { examPlanId: string; includeUnassigned?: boolean; title: string; wrongs: WrongQuestion[] }
): Promise<MockExam> {
  if (allQuestions.length === 0) {
    throw new Error('当前课程题库为空，请先添加或生成题目后再组卷');
  }

  const desiredCount = Math.max(1, Math.min(allQuestions.length, Math.round(opts.questionCount ?? 10)));
  const includeWrong = opts.includeWrong ?? true;
  const examType = opts.examType ?? 'mock';
  const durationMinutes = Math.max(
    5,
    Math.min(240, Math.round(opts.durationMinutes ?? Math.max(15, desiredCount * 3)))
  );

  const now = Date.now();
  const rangeCutoff = opts.rangeDays && opts.rangeDays > 0 ? now - opts.rangeDays * DAY_MS : null;

  const selected: BankQuestion[] = [];
  const pickedIds = new Set<string>();

  // 1. Prioritize unresolved wrong questions when includeWrong is enabled
  if (includeWrong) {
    const openWrongs = (scope?.wrongs ?? await listWrongQuestions(spaceId)).filter(w => w.status !== 'mastered');
    if (scope) openWrongs.sort((a, b) => (a.nextReviewAt ?? 0) - (b.nextReviewAt ?? 0) || b.wrongCount - a.wrongCount);
    const wrongQuota = Math.max(1, Math.ceil(desiredCount * 0.4));
    const qMap = new Map(allQuestions.map((q) => [q.id, q]));
    for (const w of openWrongs) {
      if (selected.length >= wrongQuota || selected.length >= desiredCount) break;
      const q = qMap.get(w.questionId);
      if (q && !pickedIds.has(q.id)) {
        selected.push(q);
        pickedIds.add(q.id);
      }
    }
  }

  // 2. Pool remaining questions, prioritizing recent rangeDays if specified and balancing knowledge points
  const remainingPool = allQuestions.filter((q) => !pickedIds.has(q.id));
  const inRange = rangeCutoff !== null
    ? remainingPool.filter((q) => q.createdAt >= rangeCutoff)
    : remainingPool;
  const outRange = rangeCutoff !== null
    ? remainingPool.filter((q) => q.createdAt < rangeCutoff)
    : [];

  const courseCount = new Map<string, number>();
  for (const q of selected) courseCount.set(q.spaceId, (courseCount.get(q.spaceId) ?? 0) + 1);
  const kpCount = new Map<string, number>();
  for (const q of selected) {
    if (q.knowledgePointId) kpCount.set(q.knowledgePointId, (kpCount.get(q.knowledgePointId) ?? 0) + 1);
  }

  const pickBalanced = (pool: BankQuestion[]) => {
    const candidates = [...pool];
    while (selected.length < desiredCount && candidates.length > 0) {
      // Pick the question whose knowledge point has been least covered so far
      candidates.sort((a, b) => {
        if (scope) {
          const difference = (courseCount.get(a.spaceId) ?? 0) - (courseCount.get(b.spaceId) ?? 0);
          if (difference) return difference;
        }
        const ca = a.knowledgePointId ? (kpCount.get(a.knowledgePointId) ?? 0) : 99;
        const cb = b.knowledgePointId ? (kpCount.get(b.knowledgePointId) ?? 0) : 99;
        if (ca !== cb) return ca - cb;
        return a.difficulty - b.difficulty;
      });
      const next = candidates.shift()!;
      selected.push(next);
      courseCount.set(next.spaceId, (courseCount.get(next.spaceId) ?? 0) + 1);
      pickedIds.add(next.id);
      if (next.knowledgePointId) {
        kpCount.set(next.knowledgePointId, (kpCount.get(next.knowledgePointId) ?? 0) + 1);
      }
    }
  };

  pickBalanced(inRange);
  pickBalanced(outRange);

  // Order items by type (objective first, subjective last) then difficulty ascending
  const typeOrder: Record<BankQuestionType, number> = {
    choice: 1,
    true_false: 2,
    fill_blank: 3,
    short_answer: 4
  };
  selected.sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || a.difficulty - b.difficulty);

  const items: MockExamItem[] = selected.map((q) => ({
    questionId: q.id,
    points: DEFAULT_POINTS_BY_TYPE[q.type]
  }));
  const totalPoints = items.reduce((sum, item) => sum + item.points, 0);

  const defaultPrefix = examType === 'diagnostic'
    ? '摸底诊断卷'
    : examType === 'practice'
      ? '专项练习卷'
      : '模拟考试卷';
  const name = scope?.title ?? (await db.spaces.get(spaceId))?.name ?? '课程';
  const title = opts.title?.trim() || `${name}${defaultPrefix}（${items.length}题）`;

  const exam: ScopedMockExam = {
    id: crypto.randomUUID(),
    ...(scope ? { examPlanId: scope.examPlanId, includeUnassigned: scope.includeUnassigned } : {}),
    spaceId,
    title,
    durationMinutes,
    totalPoints,
    status: 'draft',
    items,
    createdAt: now,
    updatedAt: now
  };

  await db.exams.add(exam);
  examsChanged.emit();
  return exam;
}

export async function startMockExam(examId: string): Promise<MockExam> {
  const exam = await getExam(examId);
  if (!exam) throw new Error('未找到对应的模拟考试');
  if (exam.status === 'submitted') {
    throw new Error('该模拟考试已交卷，无法重新开始');
  }
  if (exam.status === 'in_progress' && exam.startedAt) {
    return exam;
  }

  const now = Date.now();
  const updated: MockExam = {
    ...exam,
    status: 'in_progress',
    startedAt: now,
    updatedAt: now
  };
  await db.exams.put(updated);
  examsChanged.emit();
  return updated;
}

export async function saveExamDraft(
  examId: string,
  answers: Record<string, string>
): Promise<MockExam> {
  const exam = await getExam(examId);
  if (!exam) throw new Error('未找到对应的模拟考试');
  if (exam.status === 'submitted') {
    throw new Error('该模拟考试已交卷，无法修改作答草稿');
  }

  const now = Date.now();
  const items: MockExamItem[] = exam.items.map((item) => {
    if (Object.prototype.hasOwnProperty.call(answers, item.questionId)) {
      return {
        ...item,
        userAnswer: answers[item.questionId],
        answeredAt: now
      };
    }
    return item;
  });

  const updated: MockExam = {
    ...exam,
    items,
    updatedAt: now
  };
  await db.exams.put(updated);
  examsChanged.emit();
  return updated;
}

export async function submitMockExam(
  examId: string,
  answers: Record<string, string> = {},
  opts: { useAiGrading?: boolean; signal?: AbortSignal } = {}
): Promise<DetailedMockExamReport> {
  if (submittingExams.has(examId)) {
    throw new Error('该模拟考试正在交卷中，请勿重复提交');
  }
  submittingExams.add(examId);

  try {
    const exam = await getExam(examId);
    if (!exam) throw new Error('未找到对应的模拟考试');
    if (exam.status === 'submitted') {
      throw new Error('该模拟考试已交卷，请勿重复提交');
    }

    const questionIds = exam.items.map((item) => item.questionId);
    const loadedQuestions = await db.questionBank.bulkGet(questionIds);
    const questionMap = new Map<string, BankQuestion>();
    for (const q of loadedQuestions) {
      if (q) questionMap.set(q.id, q);
    }

    const kpIds = [...new Set(loadedQuestions.flatMap(q => q?.knowledgePointId ? [q.knowledgePointId] : []))];
    const spaceKps = await db.knowledgePoints.bulkGet(kpIds);
    const kpNameMap = new Map(spaceKps.flatMap(kp => kp && kp.deletedAt === undefined ? [[kp.id, kp.name] as const] : []));

    // Phase 1: Pure in-memory grading (zero DB side effects if aborted or failed mid-way)
    interface PendingItemGrade {
      item: MockExamItem;
      question?: BankQuestion;
      userAnswer: string;
      isBlank: boolean;
      graded?: { correct: boolean; scoreRatio: number; feedback: string; gradedBy: 'rule' | 'ai' };
      earnedPoints: number;
    }

    const pendingGrades: PendingItemGrade[] = [];
    for (const item of exam.items) {
      const question = questionMap.get(item.questionId);
      const userAnswer = Object.prototype.hasOwnProperty.call(answers, item.questionId)
        ? answers[item.questionId]
        : (item.userAnswer ?? '');

      if (!question) {
        pendingGrades.push({
          item,
          userAnswer,
          isBlank: true,
          earnedPoints: 0
        });
        continue;
      }

      const isBlank = !userAnswer.trim();
      const graded = await gradeQuestion(question, userAnswer, opts);
      const earnedPoints = Math.round(item.points * graded.scoreRatio * 10) / 10;
      pendingGrades.push({
        item,
        question,
        userAnswer,
        isBlank,
        graded,
        earnedPoints
      });
    }

    const now = Date.now();
    const gradedItems: MockExamItem[] = [];
    let totalScore = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;

    const kpBuckets = new Map<string, { total: number; correct: number }>();
    const typeBuckets = new Map<
      BankQuestionType,
      { total: number; correct: number; earnedPoints: number; totalPoints: number }
    >();
    const errorDistribution: MockExamErrorDistribution = {
      unanswered: 0,
      wrongObjective: 0,
      lowScoreSubjective: 0,
      byDifficulty: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    };

    for (const entry of pendingGrades) {
      const { item, question, userAnswer, isBlank, graded, earnedPoints } = entry;
      if (!question || !graded) {
        unansweredCount++;
        errorDistribution.unanswered++;
        gradedItems.push({
          ...item,
          userAnswer,
          correct: false,
          earnedPoints: 0,
          feedback: '题目已不存在',
          answeredAt: now
        });
        continue;
      }

      totalScore += earnedPoints;
      if (isBlank) {
        unansweredCount++;
        errorDistribution.unanswered++;
        errorDistribution.byDifficulty[question.difficulty]++;
      } else if (graded.correct) {
        correctCount++;
      } else {
        wrongCount++;
        if (question.type === 'short_answer') {
          errorDistribution.lowScoreSubjective++;
        } else {
          errorDistribution.wrongObjective++;
        }
        errorDistribution.byDifficulty[question.difficulty]++;
      }

      const tBucket = typeBuckets.get(question.type) ?? {
        total: 0,
        correct: 0,
        earnedPoints: 0,
        totalPoints: 0
      };
      tBucket.total++;
      if (graded.correct) tBucket.correct++;
      tBucket.earnedPoints = Math.round((tBucket.earnedPoints + earnedPoints) * 10) / 10;
      tBucket.totalPoints += item.points;
      typeBuckets.set(question.type, tBucket);

      if (question.knowledgePointId) {
        const kBucket = kpBuckets.get(question.knowledgePointId) ?? { total: 0, correct: 0 };
        kBucket.total++;
        if (graded.correct) kBucket.correct++;
        kpBuckets.set(question.knowledgePointId, kBucket);
      }

      gradedItems.push({
        ...item,
        userAnswer,
        correct: graded.correct,
        earnedPoints,
        feedback: graded.feedback,
        answeredAt: now
      });
    }

    totalScore = Math.round(totalScore * 10) / 10;
    const totalQuestions = exam.items.length;
    const accuracy = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
    const startedAt = exam.startedAt ?? exam.createdAt;
    const durationSeconds = Math.max(1, Math.round((now - startedAt) / 1000));

    const byKnowledgePoint: MockExamKnowledgeStat[] = Array.from(kpBuckets.entries()).map(
      ([kpId, stat]) => ({
        knowledgePointId: kpId,
        knowledgePointName: kpNameMap.get(kpId),
        total: stat.total,
        correct: stat.correct,
        accuracy: Math.round((stat.correct / stat.total) * 100)
      })
    ).sort((a, b) => a.accuracy - b.accuracy);

    const weakKnowledgePointIds = byKnowledgePoint
      .filter((k) => k.accuracy < 70)
      .map((k) => k.knowledgePointId);

    const typePerformance: MockExamTypeStat[] = Array.from(typeBuckets.entries()).map(
      ([type, stat]) => ({
        type,
        label: TYPE_LABELS[type],
        total: stat.total,
        correct: stat.correct,
        accuracy: Math.round((stat.correct / stat.total) * 100),
        earnedPoints: stat.earnedPoints,
        totalPoints: stat.totalPoints
      })
    );

    const suggestions: string[] = [];
    if (weakKnowledgePointIds.length > 0) {
      const names = byKnowledgePoint
        .filter((k) => k.accuracy < 70)
        .slice(0, 3)
        .map((k) => k.knowledgePointName ?? k.knowledgePointId);
      suggestions.push(`优先复习本次失分较多的知识点：${names.join('、')}。`);
    }
    if (unansweredCount > 0) {
      suggestions.push(`本次有 ${unansweredCount} 题未作答，建议加强限时做题节奏控制。`);
    }
    if (errorDistribution.lowScoreSubjective > 0) {
      suggestions.push(`简答题有 ${errorDistribution.lowScoreSubjective} 题得分偏低，建议对照参考答案提炼核心得分关键词。`);
    }
    if (wrongCount + unansweredCount > 0) {
      suggestions.push(`已自动将 ${wrongCount + unansweredCount} 道错题/未答题加入错题本，建议 24 小时内完成首轮复盘。`);
    } else {
      suggestions.push('本次模拟考试表现优秀，可适当提升难度或扩大综合题范围。');
    }

    const summary = `得分 ${totalScore}/${exam.totalPoints}（正确率 ${accuracy}%，对 ${correctCount} 题，错 ${wrongCount} 题，未答 ${unansweredCount} 题）。`;

    const updatedExam: MockExam = {
      ...exam,
      status: 'submitted',
      items: gradedItems,
      score: totalScore,
      startedAt,
      submittedAt: now,
      updatedAt: now
    };

    const event: TimelineEvent = {
      id: crypto.randomUUID(),
      type: 'exam_completed',
      title: `完成模拟考试：${exam.title}`,
      detail: summary,
      spaceId: exam.spaceId,
      entityId: exam.id,
      durationSeconds,
      meta: {
        kind: 'exam',
        score: totalScore,
        totalPoints: exam.totalPoints,
        accuracy,
        correctCount,
        wrongCount
      },
      createdAt: now
    };

    // Phase 2: Atomic transactional commit with double-check on exam status
    let updatedAnyKnowledge = false;
    await db.transaction(
      'rw',
      [db.exams, db.wrongQuestions, db.knowledgePoints, db.flashcards, db.timelineEvents],
      async () => {
        const freshExam = await db.exams.get(examId);
        if (!freshExam || freshExam.deletedAt !== undefined) {
          throw new Error('未找到对应的模拟考试');
        }
        if (freshExam.status === 'submitted') {
          throw new Error('该模拟考试已交卷，请勿重复提交');
        }

        await db.exams.put(updatedExam);

        for (const entry of pendingGrades) {
          if (!entry.question || !entry.graded) continue;
          await upsertWrongQuestionOnAttempt(
            entry.question,
            entry.userAnswer,
            entry.graded.correct,
            entry.graded.correct ? undefined : entry.graded.feedback
          );
          if (entry.question.knowledgePointId) {
            const weight = 0.75 + entry.question.difficulty * 0.25;
            const updatedKp = await applyKnowledgeAttemptInTx(
              entry.question.knowledgePointId,
              entry.graded.correct,
              weight
            );
            if (updatedKp) updatedAnyKnowledge = true;
          }
        }

        await db.timelineEvents.add(event);
      }
    );

    examsChanged.emit();
    if ((exam as ScopedMockExam).examPlanId) examplansChanged.emit();
    if (updatedAnyKnowledge) knowledgeChanged.emit();
    timelineChanged.emit();

    return {
      examId: exam.id,
      spaceId: exam.spaceId,
      title: exam.title,
      score: totalScore,
      totalPoints: exam.totalPoints,
      accuracy,
      correctCount,
      wrongCount,
      unansweredCount,
      durationSeconds,
      byKnowledgePoint,
      knowledgePerformance: byKnowledgePoint,
      weakKnowledgePointIds,
      typePerformance,
      errorDistribution,
      suggestions,
      summary,
      generatedAt: now
    };
  } finally {
    submittingExams.delete(examId);
  }
}

// ---------- Adaptive diagnostics ----------

function selectNextDiagnosticQuestion(
  pool: BankQuestion[],
  askedIds: Set<string>,
  coveredKpIds: Set<string>,
  targetDifficulty: 1 | 2 | 3 | 4 | 5
): BankQuestion | null {
  const candidates = pool.filter((q) => !askedIds.has(q.id));
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aUncovered = a.knowledgePointId && !coveredKpIds.has(a.knowledgePointId) ? 0 : 1;
    const bUncovered = b.knowledgePointId && !coveredKpIds.has(b.knowledgePointId) ? 0 : 1;
    if (aUncovered !== bUncovered) return aUncovered - bUncovered;

    const diffA = Math.abs(a.difficulty - targetDifficulty);
    const diffB = Math.abs(b.difficulty - targetDifficulty);
    if (diffA !== diffB) return diffA - diffB;

    return a.createdAt - b.createdAt;
  });

  return candidates[0];
}

export async function startDiagnostic(
  spaceId: string,
  maxQuestions = 8
): Promise<StartDiagnosticOutput> {
  return startFromPool(spaceId, await listQuestions(spaceId), maxQuestions);
}

export async function startFromPool(
  spaceId: string, pool: BankQuestion[], maxQuestions: number,
  scope?: { examPlanId: string; includeUnassigned?: boolean }
): Promise<StartDiagnosticOutput> {
  if (pool.length === 0) {
    throw new Error('当前课程题库为空，请先添加或生成题目后再开始自适应诊断');
  }

  const targetQuestionCount = Math.max(1, Math.min(pool.length, Math.round(maxQuestions)));
  const initialDifficulty: 1 | 2 | 3 | 4 | 5 = 3;
  const firstQuestion = selectNextDiagnosticQuestion(pool, new Set(), new Set(), initialDifficulty);
  if (!firstQuestion) {
    throw new Error('当前没有可用的诊断题目');
  }

  const now = Date.now();
  const session: ScopedDiagnosticSession = {
    ...scope,
    id: crypto.randomUUID(),
    spaceId,
    status: 'in_progress',
    targetQuestionCount,
    currentDifficulty: initialDifficulty,
    askedQuestionIds: [firstQuestion.id],
    answers: [],
    startedAt: now,
    updatedAt: now
  };

  await db.diagnosticSessions.add(session);
  examsChanged.emit();

  return { session, nextQuestion: firstQuestion };
}

export async function getDiagnosticSession(sessionId: string): Promise<DiagnosticSession | undefined> {
  return db.diagnosticSessions.get(sessionId);
}

export async function listDiagnosticSessions(spaceId: string): Promise<DiagnosticSession[]> {
  const rows = await db.diagnosticSessions.where('spaceId').equals(spaceId).toArray();
  return rows.sort((a, b) => b.startedAt - a.startedAt);
}

export async function submitDiagnosticAnswer(
  sessionId: string,
  answer: string,
  opts: { timeSpentMs?: number; useAiGrading?: boolean; signal?: AbortSignal } = {}
): Promise<SubmitDiagnosticAnswerOutput> {
  if (submittingDiagnostics.has(sessionId)) {
    throw new Error('正在提交当前诊断作答，请勿重复操作');
  }
  submittingDiagnostics.add(sessionId);

  try {
    const session: ScopedDiagnosticSession | undefined = await db.diagnosticSessions.get(sessionId);
    if (!session) throw new Error('未找到对应的自适应诊断会话');
    if (session.status !== 'in_progress') {
      throw new Error('该诊断会话已结束，无法继续提交答案');
    }

    const expectedAnswerIndex = session.answers.length;
    const currentQuestionId = session.askedQuestionIds[expectedAnswerIndex];
    if (!currentQuestionId) {
      throw new Error('当前诊断会话没有待回答的题目');
    }
    const scope = session.examPlanId ? await questionPool(session.examPlanId, session) : undefined;
    const question = scope ? scope.questions.find(q => q.id === currentQuestionId) : await db.questionBank.get(currentQuestionId);
    if (!question || question.deletedAt !== undefined) {
      throw new Error('诊断题目不存在或已被删除');
    }

    // Phase 1: Pure in-memory grading and next-step planning (zero DB side effects on abort)
    const graded = await gradeQuestion(question, answer, opts);
    const now = Date.now();
    const record: DiagnosticAnswerRecord = {
      questionId: question.id,
      knowledgePointId: question.knowledgePointId,
      difficulty: question.difficulty,
      userAnswer: answer,
      correct: graded.correct,
      timeSpentMs: opts.timeSpentMs,
      answeredAt: now
    };

    const nextAnswers = [...session.answers, record];
    const nextDifficulty = clampDifficulty(
      graded.correct ? session.currentDifficulty + 1 : session.currentDifficulty - 1
    );

    const [pool, spaceKps] = scope ? [scope.questions, scope.points] : await Promise.all([
      listQuestions(session.spaceId),
      listKnowledgePoints(session.spaceId)
    ]);
    const askedSet = new Set(session.askedQuestionIds);
    const coveredKps = new Set(
      nextAnswers.map((a) => a.knowledgePointId).filter((id): id is string => Boolean(id))
    );

    let nextQuestion: BankQuestion | null = null;
    if (nextAnswers.length < session.targetQuestionCount) {
      nextQuestion = selectNextDiagnosticQuestion(pool, askedSet, coveredKps, nextDifficulty);
    }

    let detailedResult: DetailedDiagnosticResult | undefined;
    let completionEvent: TimelineEvent | undefined;
    let nextSession: DiagnosticSession;

    if (nextQuestion) {
      nextSession = {
        ...session,
        currentDifficulty: nextDifficulty,
        askedQuestionIds: [...session.askedQuestionIds, nextQuestion.id],
        answers: nextAnswers,
        updatedAt: now
      };
    } else {
      const totalQuestions = nextAnswers.length;
      const correctCount = nextAnswers.filter((a) => a.correct).length;
      const accuracy = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

      let weightedEarned = 0;
      let weightedPossible = 0;
      for (const ans of nextAnswers) {
        const weight = 0.6 + ans.difficulty * 0.35;
        weightedPossible += weight;
        if (ans.correct) weightedEarned += weight;
      }
      const weightedRatio = weightedPossible > 0 ? weightedEarned / weightedPossible : 0;
      const tierRaw = 1 + weightedRatio * 3 + (nextDifficulty - 1) * 0.25;
      const estimatedTier = clampDifficulty(tierRaw);
      const estimatedLevel: DiagnosticResult['estimatedLevel'] =
        estimatedTier <= 2 ? 'beginner' : estimatedTier === 3 ? 'intermediate' : 'advanced';
      const overallScore = Math.max(
        0,
        Math.min(100, Math.round(weightedRatio * 75 + (estimatedTier / 5) * 25))
      );

      const kpNameMap = new Map(spaceKps.map((kp) => [kp.id, kp.name]));
      const kpStats = new Map<string, { total: number; correct: number }>();
      for (const ans of nextAnswers) {
        if (!ans.knowledgePointId) continue;
        const entry = kpStats.get(ans.knowledgePointId) ?? { total: 0, correct: 0 };
        entry.total++;
        if (ans.correct) entry.correct++;
        kpStats.set(ans.knowledgePointId, entry);
      }

      const masteryByKnowledgePoint: Record<string, number> = {};
      const knowledgeAccuracy: DiagnosticKnowledgeAccuracy[] = [];
      for (const [kpId, stat] of kpStats) {
        const acc = Math.round((stat.correct / stat.total) * 100);
        masteryByKnowledgePoint[kpId] = acc;
        knowledgeAccuracy.push({
          knowledgePointId: kpId,
          knowledgePointName: kpNameMap.get(kpId) ?? kpId,
          total: stat.total,
          correct: stat.correct,
          accuracy: acc
        });
      }
      knowledgeAccuracy.sort((a, b) => a.accuracy - b.accuracy);

      const weakAreas = knowledgeAccuracy
        .filter((k) => k.accuracy < 70)
        .map((k) => ({
          knowledgePointId: k.knowledgePointId,
          name: k.knowledgePointName,
          accuracy: k.accuracy
        }));
      const weakKnowledgePointIds = weakAreas.map((w) => w.knowledgePointId);
      const recommendedTopics = weakAreas.length > 0
        ? weakAreas.map((w) => w.name)
        : ['巩固高难度综合应用题'];

      const levelText = estimatedLevel === 'beginner'
        ? '基础起步阶段'
        : estimatedLevel === 'intermediate'
          ? '中等进阶阶段'
          : '高阶掌握阶段';

      const suggestions: string[] = [
        `当前估计水平为 ${estimatedTier}/5 级（${levelText}），诊断综合分 ${overallScore} 分。`
      ];
      if (weakAreas.length > 0) {
        suggestions.push(`建议优先补强以下薄弱知识点：${weakAreas.slice(0, 3).map((w) => w.name).join('、')}。`);
      } else {
        suggestions.push('本次覆盖知识点表现均衡，可进入更高难度题库与综合模拟训练。');
      }
      if (correctCount < totalQuestions) {
        suggestions.push(`已将 ${totalQuestions - correctCount} 道错题记入错题本，建议结合学习规划生成专项复习计划。`);
      }

      const summary = `自适应诊断完成：共作答 ${totalQuestions} 题，正确 ${correctCount} 题（${accuracy}%），估计水平 ${estimatedTier}/5 级。`;

      detailedResult = {
        sessionId: session.id,
        spaceId: session.spaceId,
        overallScore,
        estimatedLevel,
        estimatedTier,
        totalQuestions,
        correctCount,
        accuracy,
        masteryByKnowledgePoint,
        knowledgeAccuracy,
        weakKnowledgePointIds,
        weakAreas,
        recommendedTopics,
        suggestions,
        summary,
        completedAt: now
      };

      nextSession = {
        ...session,
        status: 'completed',
        currentDifficulty: nextDifficulty,
        answers: nextAnswers,
        result: detailedResult,
        completedAt: now,
        updatedAt: now
      };

      completionEvent = {
        id: crypto.randomUUID(),
        type: 'diagnostic_completed',
        title: '完成课程自适应诊断',
        detail: summary,
        spaceId: session.spaceId,
        entityId: session.id,
        durationSeconds: Math.max(1, Math.round((now - session.startedAt) / 1000)),
        meta: {
          kind: 'diagnostic',
          overallScore,
          estimatedTier,
          estimatedLevel,
          accuracy
        },
        createdAt: now
      };
    }

    // Phase 2: Atomic transactional commit with double-check on session progress
    let wrongQuestion: WrongQuestion | undefined;
    let updatedKnowledge = false;
    await db.transaction(
      'rw',
      [db.diagnosticSessions, db.wrongQuestions, db.knowledgePoints, db.flashcards, db.timelineEvents],
      async () => {
        const freshSession = await db.diagnosticSessions.get(sessionId);
        if (!freshSession || freshSession.status !== 'in_progress') {
          throw new Error('该诊断会话已结束，无法继续提交答案');
        }
        if (
          freshSession.answers.length !== expectedAnswerIndex ||
          freshSession.askedQuestionIds[expectedAnswerIndex] !== question.id
        ) {
          throw new Error('诊断作答进度已变更，请刷新后重试');
        }

        wrongQuestion = await upsertWrongQuestionOnAttempt(
          question,
          answer,
          graded.correct,
          graded.correct ? undefined : graded.feedback
        );

        if (question.knowledgePointId) {
          const weight = 0.75 + question.difficulty * 0.25;
          const updatedKp = await applyKnowledgeAttemptInTx(
            question.knowledgePointId,
            graded.correct,
            weight
          );
          if (updatedKp) updatedKnowledge = true;
        }

        await db.diagnosticSessions.put(nextSession);
        if (completionEvent) {
          await db.timelineEvents.add(completionEvent);
        }
      }
    );

    examsChanged.emit();
    if (session.examPlanId) examplansChanged.emit();
    if (updatedKnowledge) knowledgeChanged.emit();
    if (updatedKnowledge || completionEvent) timelineChanged.emit();

    const attemptResult: QuestionAttemptResult = {
      questionId: question.id,
      userAnswer: answer,
      correct: graded.correct,
      scoreRatio: graded.scoreRatio,
      feedback: graded.feedback,
      gradedBy: graded.gradedBy,
      wrongQuestion
    };

    if (nextQuestion) {
      return {
        session: nextSession,
        graded: attemptResult,
        completed: false,
        nextQuestion
      };
    }

    return {
      session: nextSession,
      graded: attemptResult,
      completed: true,
      nextQuestion: null,
      result: detailedResult
    };
  } finally {
    submittingDiagnostics.delete(sessionId);
  }
}

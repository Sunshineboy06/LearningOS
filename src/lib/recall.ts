import { db } from './db';
import { createSignal } from './events';
import { createFlashcard } from './flashcards';
import { parseDiagramSpec } from './diagram';
import { isMemoryEnabled } from './memory';
import type { ChatMessage, Flashcard } from './types';

// Recall practice ("试着回忆") built locally on top of existing messages, notes and FSRS cards.
// Stored as one metadata JSON record so old 319.0.1 databases upgrade without a new table.

export type RecallSourceKind = 'answer' | 'selection' | 'question';

export interface RecallSourceInput {
  kind: RecallSourceKind;
  /** Full explanation / source markdown (may include lo-diagram fences). */
  content: string;
  question?: string;
  clue?: string;
  excerpt?: string;
  articleId?: string;
  articleTitle?: string;
  lessonId?: string;
  spaceId?: string;
  examPlanId?: string;
  page?: number;
  blockIndex?: number;
  sessionId?: string;
  messageId?: string;
}

export interface RecallItem {
  id: string;
  sourceKey: string;
  kind: RecallSourceKind;
  question: string;
  clue: string;
  content: string;
  excerpt?: string;
  articleId?: string;
  articleTitle?: string;
  lessonId?: string;
  spaceId?: string;
  examPlanId?: string;
  page?: number;
  blockIndex?: number;
  sessionId?: string;
  messageId?: string;
  flashcardId?: string;
  clueEdited?: boolean;
  questionEdited?: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface RecallPracticeUnit {
  key: string;
  kind: 'text' | 'math' | 'bold' | 'code';
  /** Raw display text; math keeps delimiters so SafeMarkdown renders the formula. */
  text: string;
  maskable: boolean;
  masked: boolean;
}

export interface RecallPracticeBlock {
  key: string;
  type: 'paragraph' | 'heading' | 'diagram' | 'formula';
  text?: string;
  units?: RecallPracticeUnit[];
}

export interface RecallCheckResult {
  ok: boolean;
  missing: string[];
  hint: string;
}

const META_KEY = 'recall-items-v1';
export const recallChanged = createSignal();
export const onRecallChanged = recallChanged.subscribe;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function validItem(value: unknown): value is RecallItem {
  return isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.sourceKey === 'string' &&
    (value.kind === 'answer' || value.kind === 'selection' || value.kind === 'question') &&
    typeof value.question === 'string' &&
    typeof value.clue === 'string' &&
    typeof value.content === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.updatedAt === 'number';
}

function hashString(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

function sourceKeyFor(input: RecallSourceInput): string {
  if (input.messageId) return `${input.kind}:message:${input.messageId}`;
  if (input.articleId && input.page !== undefined && input.blockIndex !== undefined) {
    return `${input.kind}:${input.articleId}:${input.page}:${input.blockIndex}:${hashString(input.content.slice(0, 160))}`;
  }
  if (input.articleId && input.page !== undefined) {
    return `${input.kind}:${input.articleId}:${input.page}:${hashString(input.content.slice(0, 160))}`;
  }
  if (input.sessionId && input.kind === 'answer') {
    return `${input.kind}:session:${input.sessionId}:${hashString(input.content.slice(0, 160))}`;
  }
  return `${input.kind}:${hashString((input.content || input.excerpt || input.question || '').slice(0, 240))}`;
}

async function readAll(): Promise<RecallItem[]> {
  try {
    const row = await db.metadata.get(META_KEY);
    if (!row?.value) return [];
    const parsed: unknown = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed.filter(validItem) : [];
  } catch {
    return [];
  }
}

async function mutate<T>(fn: (items: RecallItem[]) => T): Promise<T> {
  let result!: T;
  await db.transaction('rw', db.metadata, async () => {
    const items = await readAll();
    result = fn(items);
    await db.metadata.put({ key: META_KEY, value: JSON.stringify(items) });
  });
  recallChanged.emit();
  return result;
}

function activeItems(items: RecallItem[]): RecallItem[] {
  return items.filter((item) => item.deletedAt === undefined);
}

// ---------- Clues, questions and local grading helpers ----------

const QUALIFIER_SOURCE = '(任意|所有|每个|存在|唯一|同一|一致(?!连续)|统一|全区间|当且仅当|至少|至多|不超过|必要|充分|恒成立|都成立)';
const qualifierRegex = (global = false) => new RegExp(QUALIFIER_SOURCE, global ? 'g' : '');
const STRONG_QUALIFIER_RE = /(任意|所有|每个|存在|唯一|同一|统一|全区间|当且仅当|恒成立|都成立)/;

function plainFromMarkdown(source: string): string {
  return source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\\\[[\s\S]*?\\\]/g, ' ')
    .replace(/\\\([\s\S]*?\\\)/g, ' ')
    .replace(/\$[^$\n]+\$/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*+\d.\s]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFormulas(source: string): string[] {
  const out: string[] = [];
  const patterns = [
    /\$\$([\s\S]+?)\$\$/g,
    /\\\[([\s\S]+?)\\\]/g,
    /\\\((.+?)\\\)/g,
    /\$([^$\n]+?)\$/g
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const raw = match[1].trim();
      if (raw && !out.includes(raw)) out.push(raw);
    }
  }
  return out;
}

function extractQualifierClauses(source: string): string[] {
  const plain = plainFromMarkdown(source);
  const out: string[] = [];
  for (const sentence of plain.split(/[。；;！？!?\n]/)) {
    const trimmedSentence = sentence.trim().replace(/^[，,：:\s]+/, '');
    if (trimmedSentence.length < 2) continue;
    let added = 0;
    let coveredUntil = -1;
    for (const match of trimmedSentence.matchAll(qualifierRegex(true))) {
      const index = match.index ?? 0;
      if (index < coveredUntil) continue;
      let start = Math.max(0, index - 10);
      for (const punct of ['：', ':', '，', ',', '；', ';']) {
        const at = trimmedSentence.lastIndexOf(punct, index);
        if (at >= 0 && index - at <= 14) start = Math.max(start, at + 1);
      }
      const end = Math.min(trimmedSentence.length, index + 28);
      let window = trimmedSentence.slice(start, end).trim();
      if (!window) continue;
      if (end < trimmedSentence.length) window += '…';
      if (!out.includes(window)) out.push(window);
      coveredUntil = end;
      added++;
      if (added >= 2) break;
    }
    if (out.length >= 10) break;
  }
  // Put the stronger logical conditions first so the first cue and key point are useful.
  return out.sort((a, b) => Number(STRONG_QUALIFIER_RE.test(b)) - Number(STRONG_QUALIFIER_RE.test(a)));
}

function firstMeaningfulSentence(source: string): string {
  const plain = plainFromMarkdown(source);
  const sentence = plain.split(/[。；;！？!?\n]/).map((s) => s.trim()).find((s) => s.length >= 4) ?? plain;
  const trimmed = sentence.trim();
  return trimmed.length > 46 ? trimmed.slice(0, 46).trimEnd() + '…' : trimmed;
}

/** One-sentence cue that evokes understanding; `variant` cycles through alternative cues. */
export function deriveRecallClue(source: string, question = '', variant = 0): string {
  const candidates: string[] = [];
  const fences = [...source.matchAll(/```lo-diagram\s*([\s\S]*?)```/g)];
  for (const fence of fences) {
    const parsed = parseDiagramSpec(fence[1]);
    if (!parsed.ok) continue;
    const { title, predict, steps, elements } = parsed.spec;
    if (title) candidates.push(`先看图的骨架：“${title}”${predict ? `——${predict}` : '，关键关系是什么？'}`);
    const stepLabels = steps.map((step) => step.label).filter(Boolean).slice(0, 3);
    if (stepLabels.length) candidates.push(`顺着图里的步骤回忆：${stepLabels.join(' → ')}。`);
    const labels = elements
      .map((el) => el.label ?? (el.kind === 'label' ? el.text : undefined))
      .filter((value): value is string => Boolean(value && value.trim()))
      .slice(0, 3);
    if (labels.length) candidates.push(`图里的关键关系：${labels.map((s) => s.replace(/[{}]/g, '')).join('、')}。`);
  }
  const formulas = extractFormulas(source);
  if (formulas.length) candidates.push(`从公式 ${formulas[0].slice(0, 32)} 出发，它描述的关系是什么？`);
  const qualifiers = extractQualifierClauses(source);
  for (const clause of qualifiers.slice(0, 2)) candidates.push(`留意关键条件：${clause}。`);
  const sentence = firstMeaningfulSentence(source);
  if (sentence) candidates.push(`核心一句话：${sentence}`);
  if (question.trim()) candidates.push(`围绕“${question.trim().slice(0, 28)}”，先回忆结论和它的依据。`);
  if (!candidates.length) return '先合上原文，用自己的话讲清它在说什么，再核对遗漏。';
  const unique = [...new Set(candidates)];
  return unique[Math.abs(variant) % unique.length];
}

/** All distinct clues for a source; used by the UI to cycle "换个记法" without repeats. */
export function recallClueOptions(source: string, question = ''): string[] {
  const out: string[] = [];
  for (let i = 0; i < 12; i++) {
    const clue = deriveRecallClue(source, question, i);
    if (out.includes(clue)) {
      if (out.length > 1) break;
      continue;
    }
    out.push(clue);
  }
  return out.length ? out : [deriveRecallClue(source, question, 0)];
}

async function previousUserQuestion(messageId?: string, content = ''): Promise<string> {
  if (!messageId) return '';
  try {
    const message = await db.chatMessages.get(messageId);
    if (!message) return '';
    const siblings = await db.chatMessages.where('sessionId').equals(message.sessionId).sortBy('createdAt');
    const index = siblings.findIndex((m) => m.id === messageId);
    for (let i = index - 1; i >= 0; i--) {
      if (siblings[i].role === 'user') {
        const text = siblings[i].content.trim();
        if (text) return text;
      }
    }
  } catch {
    // Fall through to a content-derived question.
  }
  return content ? `用自己的话说清楚：${firstMeaningfulSentence(content).slice(0, 36)}` : '';
}

/** Creates or updates a saved clue. Saving the same source twice keeps one record. */
export async function saveRecallItem(input: RecallSourceInput): Promise<RecallItem> {
  const content = (input.content || input.excerpt || '').trim();
  const sourceKey = sourceKeyFor(input);
  const question =
    input.question?.trim() ||
    (input.kind === 'answer' ? await previousUserQuestion(input.messageId, content) : '') ||
    (input.kind === 'selection' ? '这段内容的关键意思是什么？' : '请解释：' + firstMeaningfulSentence(content).slice(0, 32));
  const clue = input.clue?.trim() || deriveRecallClue(content, question);
  const now = Date.now();
  return mutate((items) => {
    const existing = items.find((item) => item.deletedAt === undefined && item.sourceKey === sourceKey);
    if (existing) {
      const next: RecallItem = {
        ...existing,
        content,
        question: input.question?.trim() ? question : existing.question,
        clue: input.clue?.trim() ? clue : existing.clue,
        ...(input.excerpt ? { excerpt: input.excerpt } : {}),
        articleId: input.articleId ?? existing.articleId,
        articleTitle: input.articleTitle ?? existing.articleTitle,
        lessonId: input.lessonId ?? existing.lessonId,
        spaceId: input.spaceId ?? existing.spaceId,
        examPlanId: input.examPlanId ?? existing.examPlanId,
        page: input.page ?? existing.page,
        blockIndex: input.blockIndex ?? existing.blockIndex,
        sessionId: input.sessionId ?? existing.sessionId,
        messageId: input.messageId ?? existing.messageId,
        updatedAt: now
      };
      items.splice(items.indexOf(existing), 1, next);
      return next;
    }
    const item: RecallItem = {
      id: crypto.randomUUID(),
      sourceKey,
      kind: input.kind,
      question,
      clue,
      content,
      createdAt: now,
      updatedAt: now
    };
    if (input.excerpt) item.excerpt = input.excerpt;
    if (input.articleId) item.articleId = input.articleId;
    if (input.articleTitle) item.articleTitle = input.articleTitle;
    if (input.lessonId) item.lessonId = input.lessonId;
    if (input.spaceId) item.spaceId = input.spaceId;
    if (input.examPlanId) item.examPlanId = input.examPlanId;
    if (input.page !== undefined) item.page = input.page;
    if (input.blockIndex !== undefined) item.blockIndex = input.blockIndex;
    if (input.sessionId) item.sessionId = input.sessionId;
    if (input.messageId) item.messageId = input.messageId;
    items.push(item);
    return item;
  });
}

/** Converts a stored clue back into a panel source so it can be practiced again. */
export function recallSourceFromItem(item: RecallItem): RecallSourceInput {
  return {
    kind: item.kind,
    content: item.content,
    question: item.question,
    clue: item.clue,
    ...(item.excerpt ? { excerpt: item.excerpt } : {}),
    ...(item.articleId ? { articleId: item.articleId } : {}),
    ...(item.articleTitle ? { articleTitle: item.articleTitle } : {}),
    ...(item.lessonId ? { lessonId: item.lessonId } : {}),
    ...(item.spaceId ? { spaceId: item.spaceId } : {}),
    ...(item.examPlanId ? { examPlanId: item.examPlanId } : {}),
    ...(item.page !== undefined ? { page: item.page } : {}),
    ...(item.blockIndex !== undefined ? { blockIndex: item.blockIndex } : {}),
    ...(item.sessionId ? { sessionId: item.sessionId } : {}),
    ...(item.messageId ? { messageId: item.messageId } : {})
  };
}

export interface ListRecallOptions {
  articleId?: string;
  lessonId?: string;
  spaceId?: string;
  messageId?: string;
  includeDeleted?: boolean;
}

export async function listRecallItems(filter: ListRecallOptions = {}): Promise<RecallItem[]> {
  const items = await readAll();
  return items
    .filter((item) => filter.includeDeleted || item.deletedAt === undefined)
    .filter((item) => {
      if (filter.articleId && item.articleId !== filter.articleId) return false;
      if (filter.lessonId && item.lessonId !== filter.lessonId) return false;
      if (filter.spaceId && item.spaceId !== filter.spaceId) return false;
      if (filter.messageId && item.messageId !== filter.messageId) return false;
      return true;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getRecallItem(id: string): Promise<RecallItem | undefined> {
  return (await readAll()).find((item) => item.id === id && item.deletedAt === undefined);
}

/** Finds an active saved clue for the same source (message, page/block or text). */
export async function getRecallItemForSource(input: RecallSourceInput): Promise<RecallItem | undefined> {
  const key = sourceKeyFor(input);
  return activeItems(await readAll()).find((item) => item.sourceKey === key);
}

export async function updateRecallItem(
  id: string,
  patch: { clue?: string; question?: string; content?: string }
): Promise<RecallItem | undefined> {
  return mutate((items) => {
    const index = items.findIndex((item) => item.id === id && item.deletedAt === undefined);
    if (index < 0) return undefined;
    const existing = items[index];
    const next: RecallItem = {
      ...existing,
      ...(patch.clue !== undefined ? { clue: patch.clue.trim(), clueEdited: true } : {}),
      ...(patch.question !== undefined ? { question: patch.question.trim(), questionEdited: true } : {}),
      ...(patch.content !== undefined ? { content: patch.content.trim() } : {}),
      updatedAt: Date.now()
    };
    items[index] = next;
    return next;
  });
}

/** Soft-removes a clue; linked FSRS cards stay in the review queue, but proactive citations stop. */
export async function removeRecallItem(id: string): Promise<void> {
  await mutate((items) => {
    const index = items.findIndex((item) => item.id === id && item.deletedAt === undefined);
    if (index >= 0) {
      items[index] = { ...items[index], deletedAt: Date.now(), updatedAt: Date.now() };
    }
  });
}

function sourceLabel(item: RecallItem): string {
  if (item.articleTitle) {
    return `${item.articleTitle}${item.page !== undefined ? ` · 第 ${item.page} 页` : ''}`;
  }
  if (item.lessonId) return '课堂笔记';
  if (item.kind === 'answer') return '伴学问答';
  return '教材选段';
}

const reviewInFlight = new Map<string, Promise<{ card: Flashcard; created: boolean; item: RecallItem }>>();

/** Confirmed-only card creation: a question front, explanation/diagram/source back, deduped. */
export function addRecallToReview(id: string): Promise<{ card: Flashcard; created: boolean; item: RecallItem }> {
  const pending = reviewInFlight.get(id);
  if (pending) return pending;
  const task = addRecallToReviewInner(id).finally(() => {
    if (reviewInFlight.get(id) === task) reviewInFlight.delete(id);
  });
  reviewInFlight.set(id, task);
  return task;
}

async function addRecallToReviewInner(id: string): Promise<{ card: Flashcard; created: boolean; item: RecallItem }> {
  const item = await getRecallItem(id);
  if (!item) throw new Error('找不到这条回忆线索');
  if (item.flashcardId) {
    const linked = await db.flashcards.get(item.flashcardId);
    if (linked && linked.deletedAt === undefined) return { card: linked, created: false, item };
  }
  const existing = (await db.flashcards.toArray()).find(
    (card) => card.deletedAt === undefined && (
      (card.sourceId === `recall:${item.id}` && card.tags?.includes('回忆')) ||
      (card.tags?.includes('回忆') && card.front === item.question.trim() &&
        (card.articleId ?? '') === (item.articleId ?? '') && (card.page ?? -1) === (item.page ?? -1))
    )
  );
  if (existing) {
    const updated = await mutate((items) => {
      const index = items.findIndex((row) => row.id === item.id);
      if (index < 0) return item;
      items[index] = { ...items[index], flashcardId: existing.id, updatedAt: Date.now() };
      return items[index];
    });
    return { card: existing, created: false, item: updated };
  }
  const front = item.question.trim() || '用自己的话说清楚这个要点。';
  const back = `${item.content.trim()}\n\n---\n来源：${sourceLabel(item)}`;
  const card = await createFlashcard({
    front,
    back,
    spaceId: item.spaceId,
    articleId: item.articleId,
    articleTitle: item.articleTitle,
    page: item.page,
    sourceType: item.kind === 'selection' ? 'manual' : 'chat',
    sourceId: `recall:${item.id}`,
    tags: ['回忆', item.kind === 'selection' ? '教材选段' : '问答要点']
  });
  const updated = await mutate((items) => {
    const index = items.findIndex((row) => row.id === item.id);
    if (index < 0) return item;
    items[index] = { ...items[index], flashcardId: card.id, updatedAt: Date.now() };
    return items[index];
  });
  return { card, created: true, item: updated };
}

// ---------- Natural recurrence (evidence-gated) ----------

export interface RecallSuggestionContext {
  articleId?: string;
  lessonId?: string;
  spaceId?: string;
  page?: number;
  blockIndex?: number;
  query?: string;
  sessionId?: string;
}

function queryTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();
  for (const match of lower.matchAll(/[a-z]{3,}/g)) tokens.add(match[0]);
  for (const match of text.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const run = match[0];
    for (let i = 0; i < run.length - 1; i++) tokens.add(run.slice(i, i + 2));
    if (run.length <= 4) tokens.add(run);
  }
  return tokens;
}

function overlapCount(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const token of a) if (b.has(token)) count++;
  return count;
}

async function sourceStillActive(item: RecallItem): Promise<boolean> {
  try {
    if (item.articleId) {
      const summary = await db.articleSummaries.get(item.articleId);
      if (summary?.deletedAt !== undefined) return false;
      if (!summary) {
        const article = await db.articles.get(item.articleId);
        if (!article) return false;
      }
    }
    if (item.lessonId) {
      const lesson = await db.lessons.get(item.lessonId);
      if (!lesson || lesson.deletedAt !== undefined) return false;
    }
    if (item.messageId) {
      const message = await db.chatMessages.get(item.messageId);
      if (!message) return false;
      const session = await db.chatSessions.get(message.sessionId);
      if (!session) return false;
    }
  } catch {
    return false;
  }
  return true;
}

/**
 * Finds a traceable old clue for a later related page/lesson. Requires strong local evidence:
 * same material and page/block, or the same lesson with topic overlap. Quiet otherwise.
 */
export async function findRecallSuggestion(ctx: RecallSuggestionContext): Promise<RecallItem | undefined> {
  if (!isMemoryEnabled()) return undefined;
  if (!ctx.articleId && !ctx.lessonId && !ctx.page && !ctx.blockIndex) return undefined;
  const query = queryTokens(ctx.query ?? '');
  const candidates: Array<{ item: RecallItem; score: number }> = [];
  for (const item of activeItems(await readAll())) {
    let score = 0;
    if (ctx.articleId && item.articleId === ctx.articleId) {
      if (ctx.page !== undefined && item.page === ctx.page) score = Math.max(score, 10);
      else if (ctx.blockIndex !== undefined && item.blockIndex === ctx.blockIndex) score = Math.max(score, 8);
      else if (query.size && overlapCount(query, queryTokens(`${item.clue} ${item.question} ${item.content}`)) >= 2) {
        score = Math.max(score, 6);
      }
    }
    if (ctx.lessonId && item.lessonId === ctx.lessonId) {
      if (query.size && overlapCount(query, queryTokens(`${item.clue} ${item.question} ${item.content}`)) >= 2) {
        score = Math.max(score, 7);
      } else if (ctx.page !== undefined && item.page === ctx.page) {
        score = Math.max(score, 5);
      }
    }
    if (score > 0) candidates.push({ item, score });
  }
  candidates.sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt);
  for (const candidate of candidates) {
    if (await sourceStillActive(candidate.item)) return candidate.item;
  }
  return undefined;
}

// ---------- Practice copy, masking, outline and local checking ----------

function tokenizeSources(text: string): Array<{ kind: 'text' | 'math' | 'bold' | 'code'; text: string }> {
  const units: Array<{ kind: 'text' | 'math' | 'bold' | 'code'; text: string }> = [];
  let buffer = '';
  const flush = () => {
    if (buffer) {
      units.push({ kind: 'text', text: buffer });
      buffer = '';
    }
  };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    let math: RegExpExecArray | null = null;
    if (rest.startsWith('$$')) math = /^\$\$[\s\S]+?\$\$/.exec(rest);
    else if (rest.startsWith('\\[')) math = /^\\\[[\s\S]+?\\\]/.exec(rest);
    else if (rest.startsWith('\\(')) math = /^\\\([\s\S]+?\\\)/.exec(rest);
    else if (rest.startsWith('$')) math = /^\$(?:\\\$|[^$\n])+\$/.exec(rest);
    if (math) {
      flush();
      units.push({ kind: 'math', text: math[0] });
      i += math[0].length;
      continue;
    }
    if (rest.startsWith('**')) {
      const end = rest.indexOf('**', 2);
      if (end > 2) {
        flush();
        units.push({ kind: 'bold', text: rest.slice(2, end) });
        i += end + 2;
        continue;
      }
    }
    if (rest.startsWith('`')) {
      const end = rest.indexOf('`', 1);
      if (end > 1) {
        flush();
        units.push({ kind: 'code', text: rest.slice(1, end) });
        i += end + 1;
        continue;
      }
    }
    const link = /^\[([^\]]+)\]\([^)]*\)/.exec(rest);
    if (link) {
      buffer += link[1];
      i += link[0].length;
      continue;
    }
    buffer += text[i];
    i++;
  }
  flush();
  return units;
}

interface TextPiece {
  text: string;
  maskable: boolean;
}

function splitPlainPiece(piece: string): TextPiece[] {
  const out: TextPiece[] = [];
  const chunks = piece.split(/([，。；：！？、,.;:!?])/g);
  for (const chunk of chunks) {
    if (!chunk) continue;
    if (/^[，。；：！？、,.;:!?]$/.test(chunk)) {
      out.push({ text: chunk, maskable: false });
      continue;
    }
    const leading = /^\s+/.exec(chunk)?.[0] ?? '';
    const trailing = /\s+$/.exec(chunk)?.[0] ?? '';
    const body = chunk.slice(leading.length, chunk.length - trailing.length);
    if (leading) out.push({ text: leading, maskable: false });
    if (!body) {
      if (trailing) out.push({ text: trailing, maskable: false });
      continue;
    }
    const match = qualifierRegex().exec(body);
    if (match) {
      const start = Math.max(0, match.index - 2);
      const end = Math.min(body.length, match.index + match[0].length + 4);
      if (start > 0) out.push({ text: body.slice(0, start), maskable: false });
      out.push({ text: body.slice(start, end), maskable: true });
      if (end < body.length) out.push({ text: body.slice(end), maskable: false });
    } else if (body.length <= 12) {
      out.push({ text: body, maskable: body.length >= 2 });
    } else {
      const tokens = [...body.matchAll(/[\u4e00-\u9fff]{2,}|[A-Za-z][A-Za-z0-9'-]{2,}/g)];
      if (tokens.length) {
        const chosen = tokens.reduce((best, item) => (item[0].length > best[0].length ? item : best), tokens[0]);
        const start = chosen.index ?? 0;
        if (start > 0) out.push({ text: body.slice(0, start), maskable: false });
        out.push({ text: chosen[0], maskable: true });
        if (start + chosen[0].length < body.length) out.push({ text: body.slice(start + chosen[0].length), maskable: false });
      } else {
        out.push({ text: body, maskable: false });
      }
    }
    if (trailing) out.push({ text: trailing, maskable: false });
  }
  return out;
}

function inlinePractice(text: string, keyPrefix: string, variant: number): RecallPracticeUnit[] {
  const pieces = tokenizeSources(text);
  const units: RecallPracticeUnit[] = [];
  let optionalOrdinal = 0;
  let anyMasked = false;
  const push = (kind: RecallPracticeUnit['kind'], value: string, maskable: boolean, forceMask: boolean) => {
    let masked = false;
    if (maskable) {
      if (forceMask) masked = true;
      else {
        masked = (optionalOrdinal + variant) % 3 === 0;
        optionalOrdinal++;
      }
    }
    if (masked) anyMasked = true;
    units.push({ key: `${keyPrefix}-u${units.length}`, kind, text: value, maskable, masked });
  };
  for (const piece of pieces) {
    if (piece.kind === 'text') {
      for (const sub of splitPlainPiece(piece.text)) push('text', sub.text, sub.maskable, false);
    } else if (piece.kind === 'bold') {
      push('bold', piece.text, true, true);
    } else if (piece.kind === 'math') {
      push('math', piece.text, true, true);
    } else {
      push('code', piece.text, false, false);
    }
  }
  if (!anyMasked) {
    const first = units.find((unit) => unit.maskable);
    if (first) first.masked = true;
  }
  return units;
}

/** Builds a masked copy for the side panel only; the original message/text is never changed. */
export function buildRecallPractice(content: string, variant = 0): RecallPracticeBlock[] {
  const blocks: RecallPracticeBlock[] = [];
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  let blockIndex = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const fenceLang = line.trim().slice(3).trim();
      const collected = [line];
      i++;
      let closed = false;
      while (i < lines.length) {
        collected.push(lines[i]);
        if (lines[i].trim().startsWith('```')) {
          closed = true;
          i++;
          break;
        }
        i++;
      }
      if (fenceLang === 'lo-diagram' && closed) {
        blocks.push({ key: `b${blockIndex++}`, type: 'diagram', text: collected.join('\n') });
      } else {
        blocks.push({
          key: `b${blockIndex++}`,
          type: 'paragraph',
          units: inlinePractice(collected.slice(1, -1).join('\n'), `b${blockIndex}`, variant)
        });
      }
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (heading) {
      blocks.push({
        key: `b${blockIndex}`,
        type: 'heading',
        units: inlinePractice(heading[2], `b${blockIndex}`, variant)
      });
      blockIndex++;
      i++;
      continue;
    }
    if (/^\s*\$\$/.test(line)) {
      const collected = [line.trim()];
      let closed = /\$\$\s*$/.test(line.trim().slice(2));
      i++;
      while (!closed && i < lines.length) {
        collected.push(lines[i].trim());
        if (lines[i].includes('$$')) closed = true;
        i++;
      }
      blocks.push({ key: `b${blockIndex}`, type: 'formula', text: collected.join('\n') });
      blockIndex++;
      continue;
    }
    const para: string[] = [line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,6}\s+/.test(lines[i].trim()) &&
      !/^\s*\$\$/.test(lines[i])
    ) {
      para.push(lines[i].replace(/^\s*(?:[-*+]|\d+\.)\s+/, ''));
      i++;
    }
    blocks.push({
      key: `b${blockIndex}`,
      type: 'paragraph',
      units: inlinePractice(para.join('\n'), `b${blockIndex}`, variant)
    });
    blockIndex++;
  }
  if (!blocks.length) {
    blocks.push({ key: 'b0', type: 'paragraph', units: inlinePractice(content, 'b0', variant) });
  }
  return blocks;
}

/** Outline-only cues for the stage between masked copy and independent recall. */
export function buildRecallOutline(content: string): string[] {
  const lines: string[] = [];
  const push = (value: string) => {
    const clean = value.trim();
    if (clean && !lines.includes(clean)) lines.push(clean);
  };
  for (const match of content.matchAll(/^#{1,6}\s+(.+)$/gm)) push(match[1]);
  for (const fence of content.matchAll(/```lo-diagram\s*([\s\S]*?)```/g)) {
    const parsed = parseDiagramSpec(fence[1]);
    if (!parsed.ok) continue;
    if (parsed.spec.title) push(`图：${parsed.spec.title}`);
    for (const step of parsed.spec.steps.slice(0, 4)) push(`步骤：${step.label}`);
  }
  const plain = plainFromMarkdown(content);
  for (const sentence of plain.split(/[。；;！？!?\n]/)) {
    const clean = sentence.trim();
    if (clean.length < 4) continue;
    const clipped = clean.length > 36 ? clean.slice(0, 36).trimEnd() + '…' : clean;
    if (!lines.includes(clipped)) lines.push(clipped);
    if (lines.length >= 7) break;
  }
  return lines.slice(0, 8);
}

/** Key points for the local gap check. Works offline; self-assessment always remains available. */
export function extractRecallKeyPoints(content: string): string[] {
  const points: string[] = [];
  const push = (value: string) => {
    const clean = value.trim().replace(/\s+/g, ' ').replace(/^[…，,：:]+|[，,：:]+$/g, '').trim();
    if (clean.length < 2 || clean.length > 48 || points.includes(clean)) return;
    if (points.some((existing) => existing.includes(clean) || clean.includes(existing))) return;
    points.push(clean);
  };
  for (const match of content.matchAll(/\*\*([^*]{2,48})\*\*/g)) push(match[1]);
  for (const match of content.matchAll(/[「“]([^」”]{2,36})[」”]/g)) push(match[1]);
  for (const clause of extractQualifierClauses(content)) push(clause.replace(/…$/, ''));
  for (const formula of extractFormulas(content).slice(0, 3)) push(formula.slice(0, 40));
  if (points.length < 2) {
    const sentence = firstMeaningfulSentence(content).replace(/…$/, '');
    if (sentence.length >= 2) push(sentence.slice(0, 40));
  }
  return points.slice(0, 5);
}

function normalizeForCompare(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '').replace(/[，。；：、,.!?！？;:（）()“”"'`]/g, '');
}

function bigrams(text: string): string[] {
  const clean = normalizeForCompare(text);
  const out: string[] = [];
  for (let i = 0; i < clean.length - 1; i++) out.push(clean.slice(i, i + 2));
  return out;
}

const ANCHOR_SYNONYMS: Record<string, string[]> = {
  全区间: ['全区间', '整个区间', '所有', '全部都', '恒成立', '都成立'],
  统一: ['统一', '一致', '同一个', '同一'],
  同一: ['同一', '同一个'],
  所有: ['所有', '任意', '每个', '全部'],
  任意: ['任意', '所有', '每个'],
  一致: ['一致', '统一', '同一个'],
  每个: ['每个', '任意', '所有'],
  存在: ['存在', '至少有一个', '能找到'],
  必要: ['必要', '必须', '离不开'],
  充分: ['充分', '足够'],
  恒成立: ['恒成立', '都对', '都成立', '全部成立'],
  都成立: ['都成立', '恒成立', '对所有', '全部成立']
};

function anchorPresent(anchor: string, answerNorm: string): boolean {
  const variants = ANCHOR_SYNONYMS[anchor] ?? [anchor];
  return variants.some((variant) => answerNorm.includes(normalizeForCompare(variant)));
}

function missingLabel(point: string, answer: string): string | null {
  const answerNorm = normalizeForCompare(answer);
  const pointNorm = normalizeForCompare(point);
  if (!pointNorm) return null;
  if (answerNorm.includes(pointNorm)) return null;
  const anchors = [...new Set(point.match(qualifierRegex(true)) ?? [])];
  if (anchors.length) {
    const missing = anchors.filter((anchor) => !anchorPresent(anchor, answerNorm));
    if (!missing.length) return null;
    const present = anchors.length - missing.length;
    if (present === 0) return `「${point}」`;
    return `「${point}」中的「${missing.join('、')}」`;
  }
  if (/[A-Za-z0-9\\^_]/u.test(point)) {
    const words = pointNorm.replace(/\\[a-z]+/g, '').match(/[a-z0-9]+/g) ?? [];
    const significant = words.filter((w) => w.length >= 1);
    if (significant.length && significant.every((w) => answerNorm.includes(w))) return null;
    return `公式 ${point}`;
  }
  const pairs = bigrams(point);
  if (!pairs.length) return pointNorm.length && answerNorm.includes(pointNorm[0]) ? null : `「${point}」`;
  const hit = pairs.filter((pair) => answerNorm.includes(pair)).length;
  if (hit / pairs.length >= 0.34) return null;
  return `「${point}」`;
}

/** Local answer check: names concrete missing key points; never calls AI or touches mastery. */
export function checkRecallAnswer(content: string, answer: string, clue = ''): RecallCheckResult {
  const cleaned = answer.trim();
  const keyPoints = extractRecallKeyPoints(content);
  if (!cleaned) {
    return {
      ok: false,
      missing: keyPoints.slice(0, 2),
      hint: clue || (keyPoints[0] ? `先想想：${keyPoints[0]}` : '先回忆原文的关键结论。')
    };
  }
  const missing: string[] = [];
  for (const point of keyPoints) {
    const label = missingLabel(point, cleaned);
    if (label) missing.push(label);
  }
  return {
    ok: missing.length === 0,
    missing,
    hint: missing.length
      ? `还差一点：${missing[0]}。先补上这一点，再试着说完整。`
      : '关键点都提到了。再换个条件或例子检验一下。'
  };
}

/** Follow-up transfer question after a correct recall. */
export function recallTransferPrompt(content: string): string {
  const qualifiers = extractQualifierClauses(content);
  if (qualifiers.length) {
    const match = qualifierRegex().exec(qualifiers[0]);
    if (match) return `换一个条件：如果去掉「${match[1]}」这个条件，结论还成立吗？为什么？`;
  }
  const formulas = extractFormulas(content);
  if (formulas.length) return '换一个条件：把公式里的一个量改一改（例如符号、范围或系数），结论会怎样变化？';
  return '换一个条件或例子，再讲一遍还成立吗？';
}

export interface RecallSessionCandidate {
  question: string;
  content: string;
  messageId?: string;
  clue: string;
}

/** Picks actual answered questions from this conversation for a voluntary 3-minute recall. */
export function recallCandidatesFromMessages(messages: ChatMessage[]): RecallSessionCandidate[] {
  const out: RecallSessionCandidate[] = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.role !== 'assistant' || !message.content.trim()) continue;
    let previousUser: ChatMessage | undefined;
    for (let j = i - 1; j >= 0; j--) {
      if (messages[j].role === 'user') {
        previousUser = messages[j];
        break;
      }
    }
    const question = previousUser?.content.trim() || '用自己的话复述刚才的要点。';
    const content = message.content.trim();
    if (out.some((item) => item.content === content)) continue;
    out.push({
      question,
      content,
      ...(message.id ? { messageId: message.id } : {}),
      clue: deriveRecallClue(content, question)
    });
  }
  return out.slice(-3).reverse();
}

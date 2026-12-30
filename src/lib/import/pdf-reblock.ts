import { db } from '../db';
import { emitArticlesChanged, getArticleBlob } from '../articles';
import { capturesChanged, englishChanged, englishCoachChanged } from '../events';
import { countWords } from '../text';
import { internalPrefix } from '../storage/api';
import type {
  ArticleSummary,
  Block,
  EnglishCoachMaterial,
  EnglishCoachPlaybackScope,
  EnglishCoachPracticeTarget,
  EnglishCoachQuizEvidence,
  EnglishCoachQuizState,
  EnglishCoachTask,
  ListeningProgress,
  MaterialPage,
  ReadingCapture
} from '../types';
import type { ExtractedPdfResult } from './pdf';

export type PdfBlockExtractor = (file: File, opts?: { allowScanned?: boolean }) => Promise<ExtractedPdfResult>;

export interface SuspectedSplit {
  index: number;
  next: number;
}

export interface PdfReblockSummary {
  articleId: string;
  status: 'updated' | 'clean' | 'skipped';
  reason?:
    | 'not-found'
    | 'not-pdf'
    | 'no-original'
    | 'page-count-changed'
    | 'content-changed'
    | 'not-improved'
    | 'extract-failed';
  beforeBlocks: number;
  afterBlocks: number;
  beforeSuspected: number;
  afterSuspected: number;
  materialsUpdated: number;
  tasksUpdated: number;
  progressUpdated: number;
  capturesUpdated: number;
}

export interface PdfBlockSelfCheckOptions {
  extract?: PdfBlockExtractor;
  limit?: number;
}

const REBLOCK_VERSION = 1;
const MARKER_PREFIX = `${internalPrefix}pdf-reblock:v${REBLOCK_VERSION}:`;
const TERMINAL_PUNCT = /[.!?。！？…:：;；"”’)\]}）】」』]$/;
const LOWER_WORD_START = /^[a-z]{2,}(?:\s|[,.;:!?])/;

function normalizeSpace(text: string): string {
  return text.replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
}

function compactBlockText(blocks: readonly Block[]): string {
  return blocks.map((block) => normalizeSpace(block.text)).join('').replace(/\s+/g, '');
}

/**
 * Finds paragraph boundaries that likely cut one English sentence in half:
 * the previous paragraph has no terminal punctuation, carries at least four
 * English words, and the next adjacent paragraph starts with a lowercase word.
 */
export function suspectedSplitPairs(blocks: readonly Block[]): SuspectedSplit[] {
  const pairs: SuspectedSplit[] = [];
  for (let i = 0; i < blocks.length - 1; i++) {
    const current = blocks[i];
    const next = blocks[i + 1];
    if (!current || !next || current.type !== 'p' || next.type !== 'p') continue;
    const before = current.text.trim();
    const after = next.text.trim();
    if (!before || !after || TERMINAL_PUNCT.test(before)) continue;
    const words = before.match(/[A-Za-z]{2,}(?:['’\u2010\u2011-][A-Za-z]+)*/g) ?? [];
    if (words.length < 4) continue;
    if (!LOWER_WORD_START.test(after)) continue;
    pairs.push({ index: i, next: i + 1 });
  }
  return pairs;
}

/** Maps each old block to the new block that still contains its text; merged lines share one target. */
export function mapBlockIndices(oldBlocks: readonly Block[], newBlocks: readonly Block[]): Array<number | undefined> {
  const news = newBlocks.map((block) => normalizeSpace(block.text).toLowerCase());
  let cursor = 0;
  return oldBlocks.map((block) => {
    const needle = normalizeSpace(block.text).toLowerCase();
    if (!needle) return undefined;
    let found = -1;
    for (let j = cursor; j < news.length; j++) {
      if (news[j] === needle || news[j].includes(needle)) {
        found = j;
        break;
      }
    }
    if (found < 0) {
      for (let j = 0; j < news.length; j++) {
        if (news[j] === needle || news[j].includes(needle)) {
          found = j;
          break;
        }
      }
    }
    if (found >= 0) cursor = found;
    return found >= 0 ? found : undefined;
  });
}

interface IndexMapContext {
  mapping: Array<number | undefined>;
  oldLast: number;
  newLast: number;
}

function clampIndex(context: IndexMapContext, value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(context.newLast, Math.trunc(value)));
}

function mapPoint(context: IndexMapContext, index: number, side: 'start' | 'end'): number {
  if (!Number.isFinite(index)) return side === 'start' ? 0 : context.newLast;
  const idx = Math.trunc(index);
  if (idx < 0) return 0;
  if (idx > context.oldLast) return context.newLast;
  const direct = context.mapping[idx];
  if (direct !== undefined) return direct;
  if (side === 'start') {
    for (let i = idx - 1; i >= 0; i--) {
      const mapped = context.mapping[i];
      if (mapped !== undefined) return mapped;
    }
    for (let i = idx + 1; i <= context.oldLast; i++) {
      const mapped = context.mapping[i];
      if (mapped !== undefined) return mapped;
    }
    return 0;
  }
  for (let i = idx + 1; i <= context.oldLast; i++) {
    const mapped = context.mapping[i];
    if (mapped !== undefined) return mapped;
  }
  for (let i = idx - 1; i >= 0; i--) {
    const mapped = context.mapping[i];
    if (mapped !== undefined) return mapped;
  }
  return context.newLast;
}

function mapRange(
  range: { startBlock: number; endBlock: number },
  context: IndexMapContext
): { startBlock: number; endBlock: number } {
  if (range.startBlock <= 0 && range.endBlock >= context.oldLast) {
    return { startBlock: 0, endBlock: context.newLast };
  }
  let start = mapPoint(context, range.startBlock, 'start');
  let end = mapPoint(context, range.endBlock, 'end');
  if (start > end) [start, end] = [end, start];
  return { startBlock: clampIndex(context, start), endBlock: clampIndex(context, end) };
}

function blockTextContains(block: Block | undefined, needle: string): boolean {
  return Boolean(needle) && normalizeSpace(block?.text ?? '').toLowerCase().includes(needle);
}

function locateBlockByText(blocks: readonly Block[], rawText: string): number {
  const needle = normalizeSpace(rawText).toLowerCase();
  if (!needle) return -1;
  for (let i = 0; i < blocks.length; i++) {
    if (blockTextContains(blocks[i], needle)) return i;
  }
  return -1;
}

function remapEvidence(
  evidence: EnglishCoachQuizEvidence,
  context: IndexMapContext,
  oldBlocks: readonly Block[],
  newBlocks: readonly Block[]
): EnglishCoachQuizEvidence | undefined {
  const quote = normalizeSpace(evidence.quote).toLowerCase();
  const mapped = evidence.blockIndex >= 0 && evidence.blockIndex <= context.oldLast
    ? context.mapping[evidence.blockIndex]
    : undefined;
  let blockIndex = -1;
  if (mapped !== undefined && blockTextContains(newBlocks[mapped], quote)) blockIndex = mapped;
  else if (evidence.blockIndex >= 0 && evidence.blockIndex < newBlocks.length && blockTextContains(newBlocks[evidence.blockIndex], quote)) {
    blockIndex = evidence.blockIndex;
  } else {
    blockIndex = locateBlockByText(newBlocks, quote);
  }
  const found = blockIndex >= 0;
  if (!found) blockIndex = mapped ?? clampIndex(context, evidence.blockIndex);
  const oldText = normalizeSpace(oldBlocks[evidence.blockIndex]?.text ?? '');
  const newText = normalizeSpace(newBlocks[blockIndex]?.text ?? '');
  if (found && blockIndex === evidence.blockIndex && oldText === newText) return undefined;
  return {
    blockIndex,
    quote: evidence.quote,
    ...(found
      ? { verified: true }
      : evidence.verified !== undefined ? { verified: evidence.verified } : {}),
    ...(found && blockIndex === evidence.blockIndex && oldText === newText ? {
      ...(evidence.sentenceIndex !== undefined ? { sentenceIndex: evidence.sentenceIndex } : {}),
      ...(evidence.charStart !== undefined ? { charStart: evidence.charStart } : {}),
      ...(evidence.charEnd !== undefined ? { charEnd: evidence.charEnd } : {})
    } : {})
  };
}

function remapQuiz(
  quiz: EnglishCoachQuizState,
  context: IndexMapContext,
  oldBlocks: readonly Block[],
  newBlocks: readonly Block[]
): EnglishCoachQuizState | undefined {
  let changed = false;
  let blockRange = quiz.blockRange;
  if (blockRange) {
    const mapped = mapRange(blockRange, context);
    if (mapped.startBlock !== blockRange.startBlock || mapped.endBlock !== blockRange.endBlock) {
      blockRange = mapped;
      changed = true;
    }
  }
  const questions = quiz.questions.map((question) => {
    if (!question.evidence) return question;
    const nextEvidence = remapEvidence(question.evidence, context, oldBlocks, newBlocks);
    if (!nextEvidence) return question;
    changed = true;
    return { ...question, evidence: nextEvidence };
  });
  if (!changed) return undefined;
  return { ...quiz, ...(blockRange ? { blockRange } : {}), questions };
}

function remapTask(
  task: EnglishCoachTask,
  materialId: string,
  oldBlocks: readonly Block[],
  newBlocks: readonly Block[],
  context: IndexMapContext,
  now: number
): EnglishCoachTask | undefined {
  const next: EnglishCoachTask = { ...task };
  let touched = false;

  if (typeof task.blockIndex === 'number') {
    const mapped = task.blockIndex >= 0 && task.blockIndex <= context.oldLast ? context.mapping[task.blockIndex] : undefined;
    if (mapped === undefined) {
      delete next.blockIndex;
      touched = true;
    } else if (mapped !== task.blockIndex) {
      next.blockIndex = mapped;
      touched = true;
    }
  }

  const scope = task.playbackScope;
  if (scope && scope.materialId === materialId) {
    const range = mapRange(scope, context);
    let replayBlockIndex = scope.replayBlockIndex;
    let replaySentenceIndex = scope.replaySentenceIndex;
    if (typeof replayBlockIndex === 'number') {
      const mappedReplay = replayBlockIndex >= 0 && replayBlockIndex <= context.oldLast
        ? context.mapping[replayBlockIndex]
        : undefined;
      if (mappedReplay === undefined) {
        replayBlockIndex = undefined;
        replaySentenceIndex = undefined;
      } else {
        if (mappedReplay !== replayBlockIndex) replayBlockIndex = mappedReplay;
        if (replaySentenceIndex !== undefined) {
          const oldText = normalizeSpace(oldBlocks[scope.replayBlockIndex!]?.text ?? '');
          const newText = normalizeSpace(newBlocks[replayBlockIndex]?.text ?? '');
          if (oldText !== newText) replaySentenceIndex = undefined;
        }
      }
    }
    const changed = range.startBlock !== scope.startBlock || range.endBlock !== scope.endBlock
      || replayBlockIndex !== scope.replayBlockIndex || replaySentenceIndex !== scope.replaySentenceIndex;
    if (changed) {
      const nextScope: EnglishCoachPlaybackScope = {
        materialId: scope.materialId,
        startBlock: range.startBlock,
        endBlock: range.endBlock,
        source: scope.source,
        updatedAt: now,
        ...(replayBlockIndex !== undefined ? { replayBlockIndex } : {}),
        ...(replaySentenceIndex !== undefined ? { replaySentenceIndex } : {})
      };
      next.playbackScope = nextScope;
      touched = true;
    }
  }

  if (task.focusRange) {
    const range = mapRange(task.focusRange, context);
    if (range.startBlock !== task.focusRange.startBlock || range.endBlock !== task.focusRange.endBlock) {
      next.focusRange = range;
      touched = true;
    }
  }

  if (task.quiz && task.quiz.materialId === materialId) {
    const quiz = remapQuiz(task.quiz, context, oldBlocks, newBlocks);
    if (quiz) {
      next.quiz = quiz;
      touched = true;
    }
  }

  if (task.lastPronunciation) {
    const located = locateBlockByText(newBlocks, task.lastPronunciation.targetText);
    const blockIndex = located >= 0 ? located : clampIndex(context, task.lastPronunciation.blockIndex);
    if (blockIndex !== task.lastPronunciation.blockIndex) {
      next.lastPronunciation = { ...task.lastPronunciation, blockIndex };
      touched = true;
    }
  }

  if (task.practiceTarget && typeof task.practiceTarget.blockIndex === 'number') {
    const located = locateBlockByText(newBlocks, task.practiceTarget.targetText);
    const mapped = task.practiceTarget.blockIndex >= 0 && task.practiceTarget.blockIndex <= context.oldLast
      ? context.mapping[task.practiceTarget.blockIndex]
      : undefined;
    const blockIndex = located >= 0 ? located : mapped;
    if (blockIndex === undefined) {
      const { blockIndex: _drop, ...rest } = task.practiceTarget;
      next.practiceTarget = rest as EnglishCoachPracticeTarget;
      touched = true;
    } else if (blockIndex !== task.practiceTarget.blockIndex) {
      next.practiceTarget = { ...task.practiceTarget, blockIndex };
      touched = true;
    }
  }

  if (!touched) return undefined;
  next.updatedAt = Math.max(now, (task.updatedAt ?? 0) + 1);
  return next;
}

function skippedSummary(
  articleId: string,
  beforeBlocks: number,
  beforeSuspected: number,
  reason: PdfReblockSummary['reason']
): PdfReblockSummary {
  return {
    articleId,
    status: 'skipped',
    reason,
    beforeBlocks,
    afterBlocks: beforeBlocks,
    beforeSuspected,
    afterSuspected: beforeSuspected,
    materialsUpdated: 0,
    tasksUpdated: 0,
    progressUpdated: 0,
    capturesUpdated: 0
  };
}

interface MaterialPlan {
  original: EnglishCoachMaterial;
  oldBlocks: Block[];
  newBlocks: Block[];
  context: IndexMapContext;
}

const emptySummary = (articleId: string, beforeBlocks: number, beforeSuspected: number): PdfReblockSummary => ({
  articleId,
  status: 'skipped',
  beforeBlocks,
  afterBlocks: beforeBlocks,
  beforeSuspected,
  afterSuspected: beforeSuspected,
  materialsUpdated: 0,
  tasksUpdated: 0,
  progressUpdated: 0,
  capturesUpdated: 0
});

export async function reblockPdfArticle(
  articleId: string,
  options: { extract?: PdfBlockExtractor } = {}
): Promise<PdfReblockSummary> {
  const summary = await db.articleSummaries.get(articleId);
  const article = await db.articles.get(articleId);
  const beforeBlocks = article?.blocks ?? [];
  const beforeSuspected = suspectedSplitPairs(beforeBlocks).length;
  if (!summary || summary.deletedAt !== undefined) return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'not-found');
  if (summary.kind !== 'pdf') return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'not-pdf');
  if (beforeSuspected === 0) return { ...emptySummary(articleId, beforeBlocks.length, beforeSuspected), status: 'clean' };

  const blob = await getArticleBlob(articleId);
  if (!blob || !blob.data) return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'no-original');
  let bytes: ArrayBuffer;
  try {
    bytes = blob.data instanceof ArrayBuffer ? blob.data : await (blob.data as unknown as Blob).arrayBuffer();
  } catch {
    return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'no-original');
  }
  const file = new File([bytes], blob.fileName || summary.source || 'document.pdf', {
    type: blob.mimeType || 'application/pdf'
  });
  const extract = options.extract
    ?? (async (input: File, opts?: { allowScanned?: boolean }) => (await import('./pdf')).extractPdfWithAssets(input, opts));
  let extracted: ExtractedPdfResult;
  try {
    extracted = await extract(file, { allowScanned: true });
  } catch {
    return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'extract-failed');
  }
  const rawBlocks = Array.isArray(extracted?.article?.blocks) ? extracted.article.blocks : [];
  const newBlocks: Block[] = rawBlocks
    .filter((block) => block && typeof block.text === 'string')
    .map(({ type, text }) => ({ type, text }));
  if (!newBlocks.length) return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'extract-failed');
  if (summary.pageCount && extracted.article.pageCount && extracted.article.pageCount !== summary.pageCount) {
    return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'page-count-changed');
  }
  if (compactBlockText(beforeBlocks) !== compactBlockText(newBlocks)) {
    return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'content-changed');
  }
  const afterSuspected = suspectedSplitPairs(newBlocks).length;
  if (afterSuspected >= beforeSuspected) {
    return {
      ...skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'not-improved'),
      afterBlocks: newBlocks.length,
      afterSuspected
    };
  }

  const now = Date.now();
  const tables = [
    db.articles,
    db.articleSummaries,
    db.materialPages,
    db.englishCoachMaterials,
    db.englishCoachTasks,
    db.listeningProgress,
    db.captures
  ];
  const result = await db.transaction('rw', tables, async (): Promise<PdfReblockSummary> => {
    const latestSummary = await db.articleSummaries.get(articleId);
    if (!latestSummary || latestSummary.deletedAt !== undefined) {
      return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'not-found');
    }
    const latestArticle = await db.articles.get(articleId);
    if (compactBlockText(latestArticle?.blocks ?? []) !== compactBlockText(beforeBlocks)) {
      return skippedSummary(articleId, beforeBlocks.length, beforeSuspected, 'content-changed');
    }

    const articleMapping = mapBlockIndices(beforeBlocks, newBlocks);
    const articleContext: IndexMapContext = {
      mapping: articleMapping,
      oldLast: beforeBlocks.length - 1,
      newLast: newBlocks.length - 1
    };
    const normalizedNew = newBlocks.map((block) => ({ type: block.type, text: block.text }));
    const newMaterialBlocks = newBlocks
      .filter((block) => block.type !== 'pre' && block.text.trim())
      .map(({ type, text }) => ({ type, text }));
    const articleBody = beforeBlocks.filter((block) => block.type !== 'pre' && block.text.trim());
    const compactArticleBody = compactBlockText(articleBody);

    const allMaterials = (await db.englishCoachMaterials.toArray())
      .filter((material) => material.sourceType === 'reading' && material.sourceId === articleId);
    const materialPlans = new Map<string, MaterialPlan>();
    const materialPuts: EnglishCoachMaterial[] = [];
    for (const material of allMaterials) {
      if (material.sourceBlockIndex === undefined && !material.selection) {
        // Only the untouched full-article copies follow the article; custom snapshots stay as authored.
        if (compactBlockText(material.blocks) !== compactArticleBody) continue;
        const mapping = mapBlockIndices(material.blocks, newMaterialBlocks);
        materialPlans.set(material.id, {
          original: material,
          oldBlocks: material.blocks,
          newBlocks: newMaterialBlocks,
          context: {
            mapping,
            oldLast: material.blocks.length - 1,
            newLast: newMaterialBlocks.length - 1
          }
        });
        materialPuts.push({
          ...material,
          blocks: newMaterialBlocks.map((block) => ({ ...block })),
          version: (material.version ?? 1) + 1
        });
      } else if (typeof material.sourceBlockIndex === 'number') {
        const mapped = material.sourceBlockIndex >= 0 && material.sourceBlockIndex < articleMapping.length
          ? articleMapping[material.sourceBlockIndex]
          : undefined;
        if (mapped !== undefined && mapped !== material.sourceBlockIndex) {
          materialPuts.push({
            ...material,
            sourceBlockIndex: mapped,
            version: (material.version ?? 1) + 1
          });
        }
      }
    }

    const taskPuts: EnglishCoachTask[] = [];
    for (const task of await db.englishCoachTasks.toArray()) {
      const plan = task.materialId ? materialPlans.get(task.materialId) : undefined;
      if (!plan) continue;
      const next = remapTask(task, plan.original.id, plan.oldBlocks, plan.newBlocks, plan.context, now);
      if (next) taskPuts.push(next);
    }

    const progressPuts: ListeningProgress[] = [];
    const remapProgress = async (id: string, mapping: Array<number | undefined>) => {
      const row = await db.listeningProgress.get(id);
      if (!row || !row.hardSentences?.length) return;
      const remapped = row.hardSentences
        .map((index) => (Number.isInteger(index) && index >= 0 && index < mapping.length ? mapping[index] : undefined))
        .filter((value): value is number => value !== undefined);
      const nextHard = [...new Set(remapped)].sort((a, b) => a - b);
      if (nextHard.length === row.hardSentences.length && nextHard.every((value, i) => value === row.hardSentences[i])) return;
      progressPuts.push({ ...row, hardSentences: nextHard, updatedAt: Math.max(now, (row.updatedAt ?? 0) + 1) });
    };
    await remapProgress(articleId, articleMapping);
    for (const plan of materialPlans.values()) await remapProgress(plan.original.id, plan.context.mapping);

    const capturePuts: ReadingCapture[] = [];
    for (const capture of await db.captures.where('articleId').equals(articleId).toArray()) {
      if (typeof capture.blockIndex !== 'number') continue;
      const needle = normalizeSpace(capture.text).toLowerCase();
      const mapped = capture.blockIndex >= 0 && capture.blockIndex < newBlocks.length
        ? articleMapping[capture.blockIndex]
        : undefined;
      let found = mapped !== undefined && blockTextContains(newBlocks[mapped], needle) ? mapped : -1;
      if (found < 0) found = locateBlockByText(newBlocks, needle);
      if (found >= 0) {
        if (found !== capture.blockIndex) {
          capturePuts.push({ ...capture, blockIndex: found, updatedAt: Math.max(now, (capture.updatedAt ?? 0) + 1) });
        }
      } else {
        const { blockIndex: _drop, ...rest } = capture;
        capturePuts.push({ ...rest, updatedAt: Math.max(now, (capture.updatedAt ?? 0) + 1) });
      }
    }

    const existingPages = await db.materialPages.where('articleId').equals(articleId).toArray();
    const pageByNumber = new Map(existingPages.map((page) => [page.page, page]));
    const pagePuts: MaterialPage[] = [];
    for (const page of Array.isArray(extracted.pages) ? extracted.pages : []) {
      if (!page || !Number.isFinite(page.page)) continue;
      const prior = pageByNumber.get(page.page);
      if (prior?.ocr) continue;
      const nextPage: MaterialPage = {
        articleId,
        page: page.page,
        text: typeof page.text === 'string' ? page.text : '',
        ...(Array.isArray(page.blocks)
          ? { blocks: page.blocks.map(({ type, text }) => ({ type, text })) }
          : {})
      };
      if (!prior || JSON.stringify(prior) !== JSON.stringify(nextPage)) pagePuts.push(nextPage);
    }

    const nextWordCount = normalizedNew.reduce((count, block) => count + countWords(block.text), 0);
    const nextSummary: ArticleSummary | undefined = nextWordCount !== latestSummary.wordCount
      ? { ...latestSummary, wordCount: nextWordCount, updatedAt: Math.max(now, (latestSummary.updatedAt ?? 0) + 1) }
      : undefined;

    await db.articles.put({ id: articleId, blocks: normalizedNew });
    if (pagePuts.length) await db.materialPages.bulkPut(pagePuts);
    if (materialPuts.length) await db.englishCoachMaterials.bulkPut(materialPuts);
    if (taskPuts.length) await db.englishCoachTasks.bulkPut(taskPuts);
    if (progressPuts.length) await db.listeningProgress.bulkPut(progressPuts);
    if (capturePuts.length) await db.captures.bulkPut(capturePuts);
    if (nextSummary) await db.articleSummaries.put(nextSummary);

    return {
      articleId,
      status: 'updated',
      beforeBlocks: beforeBlocks.length,
      afterBlocks: normalizedNew.length,
      beforeSuspected,
      afterSuspected,
      materialsUpdated: materialPuts.length,
      tasksUpdated: taskPuts.length,
      progressUpdated: progressPuts.length,
      capturesUpdated: capturePuts.length
    };
  });

  if (result.status === 'updated') {
    emitArticlesChanged();
    if (result.materialsUpdated || result.tasksUpdated) englishCoachChanged.emit();
    if (result.progressUpdated) englishChanged.emit();
    if (result.capturesUpdated) capturesChanged.emit();
  }
  return result;
}

/**
 * One-time background self-check for already imported PDF articles: only articles whose stored
 * blocks look like broken sentences are re-extracted, and the result is applied only when the
 * rebuilt text is identical ignoring whitespace and the suspected splits strictly decrease.
 */
export async function runPdfBlockSelfCheck(options: PdfBlockSelfCheckOptions = {}): Promise<PdfReblockSummary[]> {
  let summaries: ArticleSummary[];
  try {
    summaries = await db.articleSummaries.toArray();
  } catch {
    return [];
  }
  const results: PdfReblockSummary[] = [];
  let attempted = 0;
  for (const summary of summaries) {
    if (summary.kind !== 'pdf' || summary.deletedAt !== undefined || !summary.hasBlob || summary.sourceArticleId) continue;
    if (options.limit !== undefined && attempted >= options.limit) break;
    const markerKey = MARKER_PREFIX + summary.id;
    if (await db.metadata.get(markerKey)) continue;
    const article = await db.articles.get(summary.id);
    const blocks = article?.blocks ?? [];
    const suspected = suspectedSplitPairs(blocks).length;
    if (suspected === 0) {
      await db.metadata.put({ key: markerKey, value: 'clean' });
      continue;
    }
    attempted += 1;
    let result: PdfReblockSummary;
    try {
      result = await reblockPdfArticle(summary.id, { extract: options.extract });
    } catch {
      result = skippedSummary(summary.id, blocks.length, suspected, 'extract-failed');
    }
    // Missing originals or transient parser failures stay unmarked so a later launch can retry.
    if (result.reason !== 'no-original' && result.reason !== 'extract-failed') {
      await db.metadata.put({ key: markerKey, value: result.status + (result.reason ? ':' + result.reason : '') });
    }
    results.push(result);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return results;
}

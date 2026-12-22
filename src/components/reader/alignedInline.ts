// Inline page-aligned translation for the original article (no copy, no route change).
// Uses only the public lib contract and persists aligned pages through updateArticleMeta.
import {
  AiError,
  buildAlignedPageSlices,
  buildVirtualPagesFromBlocks,
  pairAlignedParagraphs,
  reconstructAlignedSourceText,
  translateBilingualStream,
  type AlignedPageRecord,
  type AlignedParagraphPair,
  type AlignedTranslationProgress,
  type Article,
  type BilingualDirection,
  type Block,
  type MaterialPage
} from '../../lib';

const VIRTUAL_PAGE_WORDS = 450;

export type { AlignedParagraphPair };

export const ALIGNED_WINDOW_RADIUS = 2;

/** Pending pages in a sliding window around the page being read, nearest first. */
export function alignedWindowPages(
  records: AlignedPageRecord[],
  centerPage: number,
  radius = ALIGNED_WINDOW_RADIUS
): number[] {
  if (records.length === 0) return [];
  const statusByPage = new Map(records.map((record) => [record.page, record.status]));
  const minPage = Math.min(...records.map((record) => record.page));
  const maxPage = Math.max(...records.map((record) => record.page));
  const pages: number[] = [];
  for (let offset = 0; offset <= radius; offset++) {
    const candidates = offset === 0 ? [centerPage] : [centerPage - offset, centerPage + offset];
    for (const page of candidates) {
      if (page < minPage || page > maxPage) continue;
      if (statusByPage.get(page) === 'pending') pages.push(page);
    }
  }
  return pages;
}

/** Normalize model translation output so paragraphs/headings/list items stay on separate lines. */
export function normalizeAlignedTranslation(text: string): string {
  let out = text.replace(/\r\n?/g, '\n').trim();
  if (!out) return '';
  out = out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  if (!/\n\s*\n/.test(out) && out.includes('\n')) {
    const lines = out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length > 1) out = lines.join('\n\n');
  }
  return out;
}

/** Paragraph-paired view of a page's original text and its translation. */
export function buildAlignedPairs(source: string, translation: string): AlignedParagraphPair[] {
  const cleaned = normalizeAlignedTranslation(translation);
  if (!cleaned) return [];
  return pairAlignedParagraphs(source, cleaned);
}

/** Map the reader's visible block position to the aligned page containing that text. */
export function alignedPageForBlock(
  records: AlignedPageRecord[],
  blocks: Block[],
  blockIndex: number
): number | null {
  if (records.length === 0 || blocks.length === 0) return null;
  const sorted = [...records].sort((a, b) => a.page - b.page);
  const totalBlocks = blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (totalBlocks <= 0) return sorted[0]?.page ?? null;
  let before = 0;
  const safeIndex = Math.min(Math.max(0, blockIndex), blocks.length - 1);
  for (let i = 0; i < safeIndex; i++) {
    before += blocks[i].text.length;
  }
  const ratio = Math.min(0.9999, (before + blocks[safeIndex].text.length / 2) / totalBlocks);
  let totalRecords = 0;
  const lengths = sorted.map((record) => {
    const len = (reconstructAlignedSourceText(record) || record.originalText || '').length;
    totalRecords += len;
    return len;
  });
  if (totalRecords <= 0) return sorted[0]?.page ?? null;
  let cursor = 0;
  for (let i = 0; i < sorted.length; i++) {
    cursor += lengths[i];
    if (ratio <= cursor / totalRecords || i === sorted.length - 1) return sorted[i].page;
  }
  return sorted[sorted.length - 1]?.page ?? null;
}

export function buildInlineAlignedRecords(
  article: Article,
  pages: MaterialPage[]
): AlignedPageRecord[] {
  const sourcePages =
    pages.length > 0
      ? pages
      : buildVirtualPagesFromBlocks(article.blocks, VIRTUAL_PAGE_WORDS, article.id);
  const usable =
    sourcePages.length > 0 ? sourcePages : [{ articleId: article.id, page: 1, text: '' }];
  const slices = buildAlignedPageSlices(usable);
  const now = Date.now();
  return slices.map((slice) => ({
    page: slice.page,
    originalText: slice.originalText,
    translatedText: '',
    ...(slice.carriedFromNext ? { carriedFromNext: slice.carriedFromNext } : {}),
    ...(slice.absorbedFromStart ? { absorbedFromStart: slice.absorbedFromStart } : {}),
    ...(slice.hyphenJoined ? { hyphenJoined: true } : {}),
    status: 'pending' as const,
    updatedAt: now
  }));
}

function isFatalInlineError(error: unknown): boolean {
  if (!(error instanceof AiError)) return false;
  if (error.code === 'no-key') return true;
  if (error.code === 'http') {
    if (error.status === 401 || error.status === 402 || error.status === 403) return true;
    if (error.status === 429 && /上限|预算|额度|余额|quota|budget|limit/i.test(error.message)) {
      return true;
    }
  }
  return false;
}

export interface InlineAlignedRunOptions {
  article: Article;
  records: AlignedPageRecord[];
  direction: BilingualDirection;
  providerId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: AlignedTranslationProgress) => void;
  onRecords?: (
    records: AlignedPageRecord[],
    progress: AlignedTranslationProgress
  ) => void | Promise<void>;
  onDelta?: (page: number, partial: string) => void;
}

export interface InlineAlignedRunResult {
  records: AlignedPageRecord[];
  stopped: 'paused' | 'error' | null;
  errorMessage?: string;
}

export async function runInlineAlignedTranslation(
  opts: InlineAlignedRunOptions
): Promise<InlineAlignedRunResult> {
  const records = opts.records.map((record) => ({ ...record }));
  const totalPages = records.length;
  const stitchedCount = records.filter((r) => Boolean(r.carriedFromNext)).length;
  let completedPages = records.filter((r) => r.status === 'done').length;
  let failedPages = records.filter((r) => r.status === 'error').length;
  let cachedPages = 0;
  let stopped: 'paused' | 'error' | null = null;
  let errorMessage: string | undefined;

  const snapshot = () => records.map((record) => ({ ...record }));
  const emit = (
    currentPage: number,
    status: AlignedTranslationProgress['status'],
    message?: string
  ): AlignedTranslationProgress => {
    const progress: AlignedTranslationProgress = {
      copyArticleId: opts.article.id,
      totalPages,
      completedPages,
      failedPages,
      currentPage,
      stitchedCount,
      cachedPages,
      status,
      ...(message ? { message } : {})
    };
    opts.onProgress?.(progress);
    return progress;
  };
  const publish = async (currentPage: number, progress: AlignedTranslationProgress) => {
    if (!opts.onRecords) return;
    await opts.onRecords(snapshot(), progress);
  };

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (record.status === 'done') continue;

    if (opts.signal?.aborted) {
      stopped = 'paused';
      errorMessage = '已暂停对齐译文生成，已完成页面已保存';
      await publish(record.page, emit(record.page, 'paused', errorMessage));
      break;
    }

    // Retrying a previously failed page: move it out of the failed counter first.
    if (record.status === 'error') {
      failedPages = Math.max(0, failedPages - 1);
    }

    emit(record.page, 'running', `正在翻译第 ${record.page} / ${totalPages} 页`);

    const sourceText = reconstructAlignedSourceText(record);
    if (!sourceText.trim()) {
      records[i] = {
        ...record,
        translatedText: '',
        status: 'done',
        error: undefined,
        updatedAt: Date.now()
      };
      completedPages++;
      await publish(record.page, emit(record.page, 'running'));
      continue;
    }

    const prevRecord = i > 0 ? records[i - 1] : undefined;
    const contextBefore = prevRecord
      ? reconstructAlignedSourceText(prevRecord).slice(-400) || undefined
      : undefined;

    let pageWasCached = false;
    try {
      const segment = await translateBilingualStream({
        articleId: opts.article.id,
        scope: `aligned-page:${record.page}`,
        sourceText,
        contextBefore,
        spaceId: opts.article.spaceId,
        direction: opts.direction,
        providerId: opts.providerId,
        signal: opts.signal,
        onDelta: opts.onDelta ? (partial) => opts.onDelta?.(record.page, partial) : undefined,
        onEvent: (ev) => {
          if ((ev.type === 'start' || ev.type === 'done' || ev.type === 'segment') && ev.cached) {
            pageWasCached = true;
          }
        }
      });
      if (pageWasCached) cachedPages++;
      records[i] = {
        ...record,
        translatedText: normalizeAlignedTranslation(segment.translatedText),
        status: 'done',
        error: undefined,
        model: segment.model,
        updatedAt: segment.updatedAt
      };
      completedPages++;
      await publish(record.page, emit(record.page, 'running'));
    } catch (error) {
      if (opts.signal?.aborted || (error instanceof AiError && error.code === 'aborted')) {
        records[i] = {
          ...record,
          status: 'pending',
          error: undefined,
          updatedAt: Date.now()
        };
        stopped = 'paused';
        errorMessage = '已暂停对齐译文生成，已完成页面已保存';
        await publish(record.page, emit(record.page, 'paused', errorMessage));
        break;
      }

      const message = error instanceof Error ? error.message : '本页翻译失败';
      records[i] = {
        ...record,
        status: 'error',
        error: message,
        updatedAt: Date.now()
      };
      failedPages++;
      if (isFatalInlineError(error)) {
        stopped = 'error';
        errorMessage = message;
        await publish(record.page, emit(record.page, 'error', message));
        break;
      }
      await publish(record.page, emit(record.page, 'running', `第 ${record.page} 页翻译失败：${message}`));
    }
  }

  if (!stopped) {
    const finalStatus: AlignedTranslationProgress['status'] =
      failedPages > 0 && completedPages === 0 ? 'error' : 'completed';
    const finalMessage =
      failedPages > 0
        ? `完成 ${completedPages}/${totalPages} 页，${failedPages} 页失败可重试`
        : `全部 ${totalPages} 页对齐译文已完成`;
    emit(records[records.length - 1]?.page ?? 1, finalStatus, finalMessage);
  }

  return { records: snapshot(), stopped, errorMessage };
}

export interface InlineRetranslateOptions {
  direction: BilingualDirection;
  providerId?: string;
  signal?: AbortSignal;
  onDelta?: (partial: string) => void;
  /** `false` reuses the locally cached translation when the source text is unchanged. */
  force?: boolean;
}

export interface InlineRetranslateResult {
  record: AlignedPageRecord;
  error?: unknown;
}

export async function retranslateInlineAlignedPage(
  article: Article,
  records: AlignedPageRecord[],
  page: number,
  opts: InlineRetranslateOptions
): Promise<InlineRetranslateResult> {
  const index = records.findIndex((record) => record.page === page);
  if (index < 0) throw new Error(`对齐译文中不存在第 ${page} 页`);
  const target = records[index];
  const sourceText = reconstructAlignedSourceText(target);
  const force = opts.force !== false;

  if (!sourceText.trim()) {
    return {
      record: {
        ...target,
        translatedText: '',
        status: 'done',
        error: undefined,
        updatedAt: Date.now()
      }
    };
  }

  const prevRecord = index > 0 ? records[index - 1] : undefined;
  const contextBefore = prevRecord
    ? reconstructAlignedSourceText(prevRecord).slice(-400) || undefined
    : undefined;

  try {
    const segment = await translateBilingualStream({
      articleId: article.id,
      scope: `aligned-page:${page}`,
      sourceText,
      contextBefore,
      spaceId: article.spaceId,
      direction: opts.direction,
      force,
      providerId: opts.providerId,
      signal: opts.signal,
      onDelta: opts.onDelta
    });
    return {
      record: {
        ...target,
        translatedText: normalizeAlignedTranslation(segment.translatedText),
        status: 'done',
        error: undefined,
        model: segment.model,
        updatedAt: segment.updatedAt
      }
    };
  } catch (error) {
    if (opts.signal?.aborted || (error instanceof AiError && error.code === 'aborted')) {
      throw error;
    }
    if (target.status === 'done') return { record: target, error };
    const message = error instanceof Error ? error.message : '单页重译失败';
    return {
      record: {
        ...target,
        status: 'error',
        error: message,
        updatedAt: Date.now()
      },
      error
    };
  }
}

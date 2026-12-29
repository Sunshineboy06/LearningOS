import type {
  Article,
  ArticleSummary,
  Block,
  MaterialBlob,
  MaterialPage,
  MaterialSourceType,
  MaterialStudyStatus,
  NewArticle
} from './types';
import { db, storeBinary } from './db';
import { createSignal, exercisesChanged, timelineChanged, trashChanged } from './events';
import { countWords } from './text';
import { getDataBackendStatus } from './data-backend';
import { isBetaBuild } from './beta-env';

const SAMPLE_SEEDED = 'sample-seeded';
const SAMPLE_PDF_SEEDED = 'sample-pdf-seeded';
const TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const changed = createSignal();
export const onArticlesChanged = changed.subscribe;
export const emitArticlesChanged = changed.emit;

export interface ListArticlesOptions {
  spaceId?: string;
  sourceType?: MaterialSourceType;
  studyStatus?: MaterialStudyStatus;
  includeDeleted?: boolean;
}

export interface CreateArticleAssets {
  blob?: Omit<MaterialBlob, 'articleId' | 'updatedAt'>;
  pages?: Array<Omit<MaterialPage, 'articleId'>>;
}

export type ArticleMetaPatch = Partial<
  Pick<
    ArticleSummary,
    | 'spaceId'
    | 'sourceType'
    | 'readingNamespace'
    | 'roleOverride'
    | 'studyStatus'
    | 'lastPage'
    | 'pageCount'
    | 'title'
    | 'sourceArticleId'
    | 'translationDirection'
    | 'alignedPages'
    | 'rawMarkdown'
    | 'rawHtml'
    | 'lastOpenedAt'
  >
> & {
  blocks?: Block[];
};

export async function listArticles(opts: ListArticlesOptions = {}): Promise<ArticleSummary[]> {
  const rows = await db.articleSummaries.orderBy('createdAt').reverse().toArray();
  const filtered = rows.filter((item) => {
    if (!opts.includeDeleted && item.deletedAt !== undefined) return false;
    if (opts.spaceId !== undefined && item.spaceId !== opts.spaceId) return false;
    if (opts.sourceType !== undefined && item.sourceType !== opts.sourceType) return false;
    if (opts.studyStatus !== undefined && item.studyStatus !== opts.studyStatus) return false;
    return true;
  });
  return (await import('./article-facts')).describe(filtered, rows);
}

export async function getArticleReadability(id: string): Promise<import('./types').ArticleReadability> {
  const summary = await db.articleSummaries.get(id);
  if (!summary) return 'missing-original';
  return (await (await import('./article-facts')).describe([summary]))[0].readability;
}

export async function getArticleSummary(id: string): Promise<ArticleSummary | undefined> {
  const summary = await db.articleSummaries.get(id);
  if (!summary || summary.deletedAt !== undefined) return undefined;
  return (await (await import('./article-facts')).describe([summary]))[0];
}

export async function findLinkedAlignedArticle(sourceArticleId: string): Promise<ArticleSummary | undefined> {
  if (!sourceArticleId) return undefined;
  let found: ArticleSummary | undefined;
  await db.articleSummaries.each((row) => {
    if (
      !found &&
      row.deletedAt === undefined &&
      row.sourceArticleId === sourceArticleId &&
      (row.alignedPages?.length ?? 0) > 0
    ) {
      found = row;
    }
  });
  return found;
}

export async function getArticle(id: string): Promise<Article | undefined> {
  // Sequential reads avoid keeping overlapping Dexie read transactions open during parallel tool calls.
  const content = await db.articles.get(id);
  if (!content) return undefined;
  const summary = await db.articleSummaries.get(id);
  if (!summary || summary.deletedAt !== undefined) return undefined;
  return { ...summary, blocks: content.blocks };
}

export async function getArticleBlob(id: string): Promise<MaterialBlob | undefined> {
  let currentId: string | undefined = id;
  const visited = new Set<string>();
  for (let depth = 0; depth < 4 && currentId && !visited.has(currentId); depth++) {
    visited.add(currentId);
    const blob = await db.materialBlobs.get(currentId);
    if (blob) {
      if (blob.data instanceof ArrayBuffer) return { ...blob, data: blob.data };
      const { resolveBinary } = await import('./storage/binary');
      return { ...blob, data:await resolveBinary('materialBlobs',currentId,blob.data) };
    }
    const summary: ArticleSummary | undefined = await db.articleSummaries.get(currentId);
    currentId = summary?.sourceArticleId;
  }
  return undefined;
}

export async function getArticlePages(id: string): Promise<MaterialPage[]> {
  const pages = await db.materialPages.where('articleId').equals(id).toArray();
  return pages.sort((a, b) => a.page - b.page);
}

export async function getArticlePage(id: string, page: number): Promise<MaterialPage | undefined> {
  return db.materialPages.get([id, page]);
}

/** Persists on-demand OCR text for an image-only page so later questions reuse it. */
export async function saveArticlePageOcr(articleId: string, page: number, text: string): Promise<void> {
  const clean = text.trim();
  if (!articleId || !Number.isInteger(page) || page < 1 || !clean) return;
  const existing = await db.materialPages.get([articleId, page]);
  const next: MaterialPage = {
    ...(existing ?? { articleId, page }),
    articleId,
    page,
    text: clean,
    blocks: [],
    ocr: true
  };
  await db.materialPages.put(next);
}

// Called inside a write transaction shared with the summary and sample marker.
async function insertArticle(a: NewArticle, assets?: CreateArticleAssets): Promise<Article> {
  const { blocks: inputBlocks, ...fields } = a;
  const blocks = inputBlocks.map(({ type, text }) => ({ type, text }));
  const now = Date.now();
  const hasBlob = assets?.blob ? true : fields.hasBlob;
  const pageCount = fields.pageCount ?? (assets?.pages?.length ? assets.pages.length : undefined);
  const summary: ArticleSummary = {
    ...fields,
    ...(hasBlob !== undefined ? { hasBlob } : {}),
    ...(pageCount !== undefined ? { pageCount } : {}),
    id: crypto.randomUUID(),
    wordCount: blocks.reduce((count, block) => count + countWords(block.text), 0),
    createdAt: now,
    updatedAt: now,
    progress: 0
  };
  await db.articles.add({ id: summary.id, blocks });
  await db.articleSummaries.add(summary);
  if (assets?.blob) {
    await db.materialBlobs.put({
      articleId: summary.id,
      mimeType: assets.blob.mimeType,
      data: storeBinary(assets.blob.data),
      size: assets.blob.size,
      ...(assets.blob.fileName ? { fileName: assets.blob.fileName } : {}),
      updatedAt: now
    });
  }
  if (assets?.pages && assets.pages.length > 0) {
    await db.materialPages.bulkPut(
      assets.pages.map((p) => ({
        articleId: summary.id,
        page: p.page,
        text: p.text,
        ...(p.blocks ? { blocks: p.blocks.map(({ type, text }) => ({ type, text })) } : {})
      }))
    );
  }
  if (summary.kind === 'sample') await db.metadata.put({ key: SAMPLE_SEEDED });
  return { ...summary, blocks };
}

export async function createArticle(a: NewArticle, assets?: CreateArticleAssets): Promise<Article> {
  const tables = assets?.blob || assets?.pages?.length
    ? [db.articles, db.articleSummaries, db.metadata, db.materialBlobs, db.materialPages]
    : [db.articles, db.articleSummaries, db.metadata];
  const article = await db.transaction('rw', tables, () => insertArticle(a, assets));
  changed.emit();
  return article;
}

export async function updateProgress(id: string, progress: number): Promise<void> {
  if (Number.isNaN(progress)) return;
  await db.articleSummaries.update(id, {
    progress: Math.min(1, Math.max(0, progress)),
    updatedAt: Date.now()
  });
}

export async function updateArticleMeta(
  id: string,
  patch: ArticleMetaPatch
): Promise<ArticleSummary | undefined> {
  const now = Date.now();
  let recordedTimeline = false;

  const updated = await db.transaction('rw', [db.articles, db.articleSummaries, db.timelineEvents], async () => {
    const existing = await db.articleSummaries.get(id);
    if (!existing || existing.deletedAt !== undefined) return undefined;

    const nextTitle = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextLastPage =
      patch.lastPage !== undefined && Number.isFinite(patch.lastPage)
        ? Math.max(1, Math.round(patch.lastPage))
        : existing.lastPage;
    const nextPageCount =
      patch.pageCount !== undefined && Number.isFinite(patch.pageCount)
        ? Math.max(1, Math.round(patch.pageCount))
        : existing.pageCount;

    const nextBlocks = patch.blocks !== undefined
      ? patch.blocks.map(({ type, text }) => ({ type, text }))
      : undefined;
    const nextWordCount = nextBlocks !== undefined
      ? nextBlocks.reduce((count, block) => count + countWords(block.text), 0)
      : existing.wordCount;

    const next: ArticleSummary = {
      ...existing,
      ...('roleOverride' in patch ? { roleOverride: patch.roleOverride } : {}),
      ...('readingNamespace' in patch ? { readingNamespace: patch.readingNamespace } : {}),
      title: nextTitle,
      wordCount: nextWordCount,
      ...(patch.spaceId !== undefined ? { spaceId: patch.spaceId || undefined } : {}),
      ...(patch.sourceType !== undefined ? { sourceType: patch.sourceType } : {}),
      ...(patch.studyStatus !== undefined ? { studyStatus: patch.studyStatus } : {}),
      ...(nextLastPage !== undefined ? { lastPage: nextLastPage } : {}),
      ...(nextPageCount !== undefined ? { pageCount: nextPageCount } : {}),
      ...(patch.sourceArticleId !== undefined ? { sourceArticleId: patch.sourceArticleId || undefined } : {}),
      ...(patch.translationDirection !== undefined ? { translationDirection: patch.translationDirection } : {}),
      ...(patch.alignedPages !== undefined
        ? { alignedPages: patch.alignedPages.map((record) => ({ ...record })) }
        : {}),
      ...(patch.rawMarkdown !== undefined ? { rawMarkdown: patch.rawMarkdown } : {}),
      ...(patch.rawHtml !== undefined ? { rawHtml: patch.rawHtml } : {}),
      ...(patch.lastOpenedAt !== undefined ? { lastOpenedAt: patch.lastOpenedAt } : {}),
      updatedAt: now
    };
    await db.articleSummaries.put(next);
    if (nextBlocks !== undefined) {
      await db.articles.put({ id, blocks: nextBlocks });
    }

    const statusChanged = patch.studyStatus !== undefined && patch.studyStatus !== existing.studyStatus;
    const pageChanged = nextLastPage !== undefined && nextLastPage !== existing.lastPage;
    if (statusChanged || pageChanged) {
      await db.timelineEvents.add({
        id: crypto.randomUUID(),
        type: 'material_read',
        title: statusChanged && patch.studyStatus === 'completed'
          ? `完成学习：《${next.title}》`
          : `阅读进度更新：《${next.title}》`,
        ...(next.spaceId ? { spaceId: next.spaceId } : {}),
        articleId: id,
        entityId: id,
        meta: {
          ...(next.studyStatus ? { studyStatus: next.studyStatus } : {}),
          ...(next.lastPage !== undefined ? { lastPage: next.lastPage } : {})
        },
        createdAt: now
      });
      recordedTimeline = true;
    }

    return next;
  });

  if (updated) changed.emit();
  if (recordedTimeline) timelineChanged.emit();
  return updated;
}

export async function deleteArticle(id: string): Promise<void> {
  const now = Date.now();
  const tables = [
    db.articles,
    db.articleSummaries,
    db.materialPages,
    db.exerciseSets,
    db.exerciseAttempts,
    db.trashItems
  ];
  const { deleted, trashed, setIds } = await db.transaction('rw', tables, async () => {
    const [summary, content, pages] = await Promise.all([
      db.articleSummaries.get(id),
      db.articles.get(id),
      db.materialPages.where('articleId').equals(id).toArray()
    ]);

    let trashed = false;
    if (summary && summary.deletedAt === undefined) {
      // Preserve full snapshot for trash restore; keep db.materialBlobs intact until purge.
      await db.trashItems.put({
        id: `article:${id}`,
        entityType: 'article',
        entityId: id,
        title: summary.title,
        ...(summary.spaceId ? { spaceId: summary.spaceId } : {}),
        snapshot: {
          summary: { ...summary, deletedAt: now },
          blocks: content?.blocks ?? [],
          pages
        },
        deletedAt: now,
        expiresAt: now + TRASH_TTL_MS
      });
      trashed = true;
    }

    const sets = db.exerciseSets.where('articleId').equals(id);
    const setIds = await sets.primaryKeys();
    if (setIds.length) {
      await db.exerciseAttempts.where('setId').anyOf(setIds).delete();
      await sets.delete();
    }
    const count = await db.articleSummaries.where('id').equals(id).delete();
    await db.articles.delete(id);
    if (pages.length) {
      await db.materialPages.where('articleId').equals(id).delete();
    }
    // Note: if `summary?.sourceArticleId` is set, deleting this aligned copy only removes
    // its own rows and never touches the source article or the shared `materialBlobs` binary.
    return { deleted: count, trashed, setIds };
  });

  if (deleted) changed.emit();
  if (trashed) trashChanged.emit();
  if (setIds.length) exercisesChanged.emit();
}

/**
 * Beta-only bundled sample PDF: fetched from the local app assets and inserted once with its
 * original blob and page text, so the PDF reader / glass sliders can be tested out of the box.
 */
export async function ensureSamplePdfArticle(): Promise<void> {
  if (!isBetaBuild()) return;
  if (await db.metadata.get(SAMPLE_PDF_SEEDED)) return;
  if (typeof document === 'undefined' || typeof fetch !== 'function') return;
  const { SAMPLE_PDF_ARTICLE, SAMPLE_PDF_PAGES, SAMPLE_PDF_URL } = await import('./sample');
  const url = new URL(SAMPLE_PDF_URL, document.baseURI).href;
  const response = await fetch(url);
  if (!response.ok) return;
  const data = await response.arrayBuffer();
  if (data.byteLength < 64) return;
  const seeded = await db.transaction(
    'rw',
    [db.articles, db.articleSummaries, db.metadata, db.materialBlobs, db.materialPages],
    async () => {
      if (await db.metadata.get(SAMPLE_PDF_SEEDED)) return false;
      await insertArticle(SAMPLE_PDF_ARTICLE, {
        blob: {
          mimeType: 'application/pdf',
          data,
          size: data.byteLength,
          fileName: SAMPLE_PDF_ARTICLE.source ?? 'Learning OS 示例.pdf'
        },
        pages: SAMPLE_PDF_PAGES
      });
      await db.metadata.put({ key: SAMPLE_PDF_SEEDED, value: '1' });
      return true;
    }
  );
  if (seeded) changed.emit();
}

export async function ensureSampleArticle(): Promise<void> {
  const localService = (await getDataBackendStatus()).kind === 'local-service';
  if (!localService && !(await db.metadata.get(SAMPLE_SEEDED))) {
    // Load the sample only for a fresh library and outside the IndexedDB transaction.
    const { SAMPLE_ARTICLE } = await import('./sample');
    const seeded = await db.transaction('rw', db.articles, db.articleSummaries, db.metadata, async () => {
      if (await db.metadata.get(SAMPLE_SEEDED)) return false;
      await insertArticle(SAMPLE_ARTICLE);
      return true;
    });
    if (seeded) changed.emit();
  }
  if (isBetaBuild()) {
    // A bundled convenience material must never block first paint or onboarding.
    await ensureSamplePdfArticle().catch(() => {});
    await (await import('./beta-demo')).ensureBetaDemoData().catch(() => {});
  }
}

export async function attachArticleOriginal(articleId: string, file: File): Promise<{ article: Article; warnings: string[] }> {
  return (await import('./import/attach')).attach(articleId, file);
}

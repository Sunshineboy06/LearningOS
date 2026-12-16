import { decodeText } from './text-file';
import type {
  Article,
  Block,
  MaterialSourceType,
  NewArticle
} from '../types';
import { createArticle } from '../articles';
import { db } from '../db';
import { timelineChanged } from '../events';
import { ImportError } from './errors';

export { ImportError } from './errors';
export type { ImportErrorCode } from './errors';
export { bookmarkletSource, listenForBookmarklet } from './bookmarklet';

const MAX_FILE_BYTES = 50 * 1024 * 1024;

export interface ImportOptions {
  spaceId?: string;
  sourceType?: MaterialSourceType;
}

function textToBlocks(text: string): Block[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((text) => ({ type: 'p', text }));
}

function textArticle(
  text: string,
  title?: string,
  source?: string,
  opts?: ImportOptions
): NewArticle {
  const blocks = textToBlocks(text);
  if (blocks.length === 0) throw new ImportError('empty', '没有可导入的文字');
  return {
    title: title?.trim() || blocks[0].text.slice(0, 60),
    kind: 'text',
    blocks,
    source,
    ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
    ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
  };
}

function normalizeMarkdownBlocks(blocks: Block[]): Block[] {
  return blocks
    .map((block) => ({
      type: block.type,
      text: block.type === 'pre' ? block.text : block.text.replace(/\s+/g, ' ').trim()
    }))
    .filter((block) => block.text.length > 0);
}

async function recordImportTimeline(article: Article): Promise<void> {
  try {
    await db.timelineEvents.add({
      id: crypto.randomUUID(),
      type: 'material_import',
      title: `导入材料：《${article.title}》`,
      ...(article.spaceId ? { spaceId: article.spaceId } : {}),
      articleId: article.id,
      entityId: article.id,
      meta: {
        kind: article.kind,
        ...(article.pageCount !== undefined ? { pageCount: article.pageCount } : {})
      },
      createdAt: Date.now()
    });
    timelineChanged.emit();
  } catch {
    // Non-critical timeline log must not fail an import.
  }
}

export async function importText(
  text: string,
  title?: string,
  opts?: ImportOptions
): Promise<Article> {
  const article = await createArticle(textArticle(text, title, undefined, opts));
  await recordImportTimeline(article);
  return article;
}

export async function importHtml(
  html: string,
  url?: string,
  opts?: ImportOptions
): Promise<Article> {
  const { extractHtml } = await import('./html');
  const extracted = await extractHtml(html, url);
  const article = await createArticle({
    ...extracted,
    ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
    ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
  });
  await recordImportTimeline(article);
  return article;
}

async function readTextFile(file: File): Promise<string> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new ImportError('parse', '无法读取文件，请重新选择文件后再试');
  }

  return decodeText(bytes);
}

export async function importFile(file: File, opts?: ImportOptions): Promise<Article> {
  if (file.size > MAX_FILE_BYTES) {
    throw new ImportError('too-large', '文件超过 50 MB，请拆分后再导入');
  }
  const extension = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase();
  const baseTitle = extension ? file.name.slice(0, -(extension.length + 1)) : file.name;

  if (extension === 'pdf') {
    const { extractPdfWithAssets } = await import('./pdf');
    const extracted = await extractPdfWithAssets(file, { allowScanned: true });
    const article = await createArticle(
      {
        ...extracted.article,
        ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
        ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
      },
      { blob: extracted.blob, pages: extracted.pages }
    );
    await recordImportTimeline(article);
    return article;
  }

  if (extension === 'docx' || extension === 'pptx' || extension === 'xlsx' || extension === 'csv') {
    const ooxml = await import('../ooxml');
    try {
      const parsed =
        extension === 'csv'
          ? ooxml.parseCsv(await readTextFile(file), baseTitle)
          : extension === 'docx'
            ? await ooxml.parseDocx(await file.arrayBuffer(), baseTitle)
            : extension === 'pptx'
              ? await ooxml.parsePptx(await file.arrayBuffer(), baseTitle)
              : await ooxml.parseXlsx(await file.arrayBuffer(), baseTitle);

      if (!parsed.blocks.length && !parsed.markdown.trim()) {
        throw new ImportError('empty', '文档中没有可提取的文字');
      }

      const defaultSourceType: MaterialSourceType | undefined =
        opts?.sourceType ?? (extension === 'pptx' ? 'slides' : undefined);

      const article = await createArticle(
        {
          title: parsed.title || baseTitle || file.name,
          kind: extension,
          source: file.name,
          blocks: parsed.blocks,
          rawMarkdown: parsed.markdown,
          studyStatus: 'not_started',
          ...(parsed.pageCount !== undefined ? { pageCount: parsed.pageCount, lastPage: 1 } : {}),
          ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
          ...(defaultSourceType ? { sourceType: defaultSourceType } : {})
        },
        parsed.pages?.length ? { pages: parsed.pages } : undefined
      );
      await recordImportTimeline(article);
      return article;
    } catch (error) {
      if (error instanceof ImportError) throw error;
      throw new ImportError('parse', `无法解析 ${extension.toUpperCase()} 文件，请检查文件是否损坏`);
    }
  }

  if (extension !== 'txt' && extension !== 'md' && extension !== 'html' && extension !== 'htm') {
    throw new ImportError('unsupported', '请导入 PDF、DOCX、PPTX、XLSX、CSV、TXT、MD 或 HTML 文件');
  }

  const text = await readTextFile(file);

  if (extension === 'md') {
    const { markdownToBlocks } = await import('../markdown');
    const blocks = normalizeMarkdownBlocks(markdownToBlocks(text));
    if (blocks.length === 0) throw new ImportError('empty', '没有可导入的文字');
    const article = await createArticle({
      title: baseTitle.trim() || blocks[0].text.slice(0, 60),
      kind: 'markdown',
      source: file.name,
      blocks,
      rawMarkdown: text,
      studyStatus: 'not_started',
      ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
      ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
    });
    await recordImportTimeline(article);
    return article;
  }

  if (extension === 'txt') {
    const article = await createArticle(textArticle(text, baseTitle, file.name, opts));
    await recordImportTimeline(article);
    return article;
  }

  const { extractHtml } = await import('./html');
  const extracted = await extractHtml(text, undefined, baseTitle);
  const article = await createArticle({
    ...extracted,
    source: file.name,
    ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
    ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
  });
  await recordImportTimeline(article);
  return article;
}

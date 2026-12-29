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
import { isDesktopShell } from '../desktop-env';
import { request, token } from '../storage/api';
import { MAX_IMPORT_BYTES, MAX_IMPORT_LABEL } from './limits';
import { ImportError } from './errors';
import { cleanImportedTitle, repairGarbledText } from '../text-garble';

export { ImportError } from './errors';
export type { ImportErrorCode } from './errors';
export { bookmarkletSource, listenForBookmarklet } from './bookmarklet';

export interface ImportOptions {
  readingNamespace?: import('../types').ReadingNamespace;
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
    title: cleanImportedTitle([title, blocks[0].text.slice(0, 60)], '未命名资料'),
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
  const article = await createArticle({
    ...textArticle(text, title, undefined, opts),
    ...(opts?.readingNamespace ? {readingNamespace:opts.readingNamespace} : {})
  });
  await recordImportTimeline(article);
  return article;
}

export async function importMarkdown(
  markdown: string,
  title?: string,
  opts?: ImportOptions & { source?: string }
): Promise<Article> {
  const text = markdown.replace(/\r\n?/g, '\n');
  if (!text.trim()) throw new ImportError('empty', '没有可导入的文字');
  const { markdownToBlocks } = await import('../markdown');
  const blocks = normalizeMarkdownBlocks(markdownToBlocks(text));
  if (blocks.length === 0) throw new ImportError('empty', '没有可导入的文字');
  const article = await createArticle({
    title: cleanImportedTitle([title, blocks[0]?.text.slice(0, 60)], '未命名资料'),
    kind: 'markdown',
    source: opts?.source ?? 'Ice 生成',
    blocks,
    rawMarkdown: text,
    studyStatus: 'not_started',
    ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
    ...(opts?.sourceType ? { sourceType: opts.sourceType } : {}),
    ...(opts?.readingNamespace ? { readingNamespace: opts.readingNamespace } : {})
  });
  await recordImportTimeline(article);
  return article;
}

export async function importReadableHtml(
  html: string,
  title?: string,
  opts?: ImportOptions & { source?: string }
): Promise<Article> {
  const { sanitizeReadableHtml, htmlToPlainBlocks } = await import('../html-reader');
  const clean = sanitizeReadableHtml(html, title);
  if (!clean.html || !clean.text.trim()) throw new ImportError('empty', '网页没有可导入的正文');
  const blocks = htmlToPlainBlocks(clean.html);
  const article = await createArticle({
    title: cleanImportedTitle([title, clean.title, clean.text.slice(0, 60)], '未命名网页'),
    kind: 'html',
    source: opts?.source ?? '网页',
    blocks: blocks.length ? blocks : textToBlocks(clean.text),
    rawHtml: clean.html,
    studyStatus: 'not_started',
    ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
    ...(opts?.sourceType ? { sourceType: opts.sourceType } : {}),
    ...(opts?.readingNamespace ? { readingNamespace: opts.readingNamespace } : {})
  });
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
    ...(opts?.readingNamespace ? {readingNamespace:opts.readingNamespace} : {}),
    ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
    ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
  });
  await recordImportTimeline(article);
  return article;
}

function decodePercentFileName(raw: string): string {
  if (!/%[0-9a-f]{2}/i.test(raw)) return raw;
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '%' && /^[0-9a-f]{2}$/i.test(raw.slice(i + 1, i + 3))) {
      bytes.push(parseInt(raw.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = raw.charCodeAt(i);
      if (code > 0xff) return raw;
      bytes.push(code);
    }
  }
  for (const encoding of ['utf-8', 'gbk']) {
    try {
      const decoded = new TextDecoder(encoding, { fatal: true }).decode(Uint8Array.from(bytes));
      if (decoded && !decoded.includes('\uFFFD')) return decoded;
    } catch {
      // Try the next encoding.
    }
  }
  return raw;
}

function cleanRemoteFileName(raw: string): string {
  if (!raw) return '';
  const check = repairGarbledText(raw);
  if (!check.remaining) return check.text.trim();
  return decodePercentFileName(raw).trim();
}

function headerValue(response: Response, name: string, fallback: string): string {
  const raw = response.headers.get(name);
  if (!raw) return fallback;
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    value = decodePercentFileName(raw);
  }
  // Response header names can arrive as percent-encoded GBK or Latin-1 mojibake.
  return cleanRemoteFileName(value) || fallback;
}

function fileNameFromUrl(url: string): string {
  try {
    const raw = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    return cleanRemoteFileName(decodePercentFileName(raw));
  } catch {
    return '';
  }
}

/**
 * Desktop / local-service webpage and file-link import: ask the local data service to fetch the
 * public URL the user typed. HTML is extracted with Readability; PDF / DOCX / PPTX / XLSX / CSV /
 * TXT / Markdown links are returned as their original bytes and go through the same file parser
 * as a local file import. Browser-only builds have no local service and keep the bookmarklet or
 * paste flow.
 */
export async function importFromUrl(url: string, opts?: ImportOptions): Promise<Article> {
  const target = url.trim();
  if (!/^https?:\/\//i.test(target)) {
    throw new ImportError('parse', '请输入以 http:// 或 https:// 开头的网页或文件链接');
  }
  if (!isDesktopShell() && !token()) {
    throw new ImportError('parse', '当前打开方式没有本地服务。请用书签导入，或复制网页正文到书架粘贴导入。');
  }
  let response: Response;
  try {
    response = await request('/web-import', {
      method: 'POST',
      body: JSON.stringify({ url: target }),
      signal: AbortSignal.timeout(70000)
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new ImportError('parse', '链接读取超时，请稍后重试');
    }
    const message = error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
      ? error.message
      : '链接读取失败，请检查链接或复制正文粘贴导入。';
    throw new ImportError('parse', message);
  }

  const responseType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (responseType.includes('application/json')) {
    const page = (await response.json()) as { url?: string; html?: string };
    if (typeof page.html !== 'string' || !page.html.trim()) {
      throw new ImportError('empty', '网页没有可导入的内容');
    }
    if (new TextEncoder().encode(page.html).byteLength > 8 * 1024 * 1024) {
      throw new ImportError('too-large', '网页超过 8 MB，请复制正文后粘贴导入');
    }
    const { extractHtml } = await import('./html');
    const extracted = await extractHtml(page.html, page.url || target);
    const article = await createArticle({
      ...extracted,
      ...(opts?.spaceId ? {spaceId:opts.spaceId} : {}),
      ...(opts?.sourceType ? {sourceType:opts.sourceType} : {}),
      ...(opts?.readingNamespace ? {readingNamespace:opts.readingNamespace} : {})
    });
    await recordImportTimeline(article);
    return article;
  }

  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    throw new ImportError('too-large', `文件超过 ${MAX_IMPORT_LABEL}，请压缩或拆分后再导入`);
  }
  if (bytes.byteLength === 0) {
    throw new ImportError('empty', '链接没有可导入的内容');
  }
  const finalUrl = headerValue(response, 'x-lo-web-url', target);
  const fileName =
    headerValue(response, 'x-lo-file-name', '') || fileNameFromUrl(finalUrl) || 'web-import.txt';
  const sourceType = headerValue(response, 'x-lo-source-type', 'application/octet-stream');
  const file = new File([bytes], fileName, { type: sourceType });
  const { article, assets } = await parseFile(file, opts);
  let host = '';
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./, '');
  } catch {
    // Keep the parsed article fields when the URL cannot be parsed.
  }
  const saved = await createArticle(
    {
      ...article,
      source: finalUrl,
      ...(opts?.readingNamespace ? {readingNamespace:opts.readingNamespace} : {}),
      ...(article.kind === 'pdf' && host ? { siteName: host } : {})
    },
    assets
  );
  await recordImportTimeline(saved);
  return saved;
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
  const { article, assets } = await parseFile(file, opts);
  const saved = await createArticle(opts?.readingNamespace ? {...article,readingNamespace:opts.readingNamespace} : article, assets);
  await recordImportTimeline(saved);
  return saved;
}

function prepared(article: NewArticle, assets?: import('../articles').CreateArticleAssets) {
  return { article, assets };
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif'
};

function resolveImageMime(extension: string | undefined, fileType: string): string | null {
  const byExt = extension ? IMAGE_MIME_BY_EXT[extension] : undefined;
  if (byExt) return byExt;
  const cleanType = fileType.split(';')[0].trim().toLowerCase();
  if (cleanType.startsWith('image/')) return cleanType;
  return null;
}

export async function parseFile(file: File, opts?: ImportOptions) {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new ImportError('too-large', `文件超过 ${MAX_IMPORT_LABEL}，请压缩或拆分后再导入`);
  }
  const cleanedFileName = cleanImportedTitle([file.name], file.name);
  const extension = cleanedFileName.match(/\.([^.]+)$/)?.[1].toLowerCase();
  const rawBaseTitle = extension ? cleanedFileName.slice(0, -(extension.length + 1)) : cleanedFileName;
  const baseTitle = cleanImportedTitle([rawBaseTitle], rawBaseTitle);

  const imageMime = resolveImageMime(extension, file.type ?? '');
  if (imageMime) {
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch {
      throw new ImportError('parse', '无法读取图片文件，请重新选择后再试');
    }
    if (bytes.byteLength === 0) {
      throw new ImportError('empty', '图片文件为空');
    }
    const title = cleanImportedTitle([baseTitle, cleanedFileName], '未命名图片');
    return prepared(
      {
        title,
        kind: 'image',
        source: cleanedFileName,
        blocks: [{ type: 'p', text: `图片资料：${cleanedFileName}` }],
        studyStatus: 'not_started',
        hasBlob: true,
        ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
        ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
      },
      {
        blob: {
          data: bytes,
          mimeType: imageMime,
          fileName: cleanedFileName,
          size: bytes.byteLength
        }
      }
    );
  }

  if (extension === 'pdf') {
    const { extractPdfWithAssets } = await import('./pdf');
    const extracted = await extractPdfWithAssets(file, { allowScanned: true });
    return prepared(
      {
        ...extracted.article,
        ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
        ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
      },
      { blob: extracted.blob, pages: extracted.pages }
    );
  }

  if (extension === 'docx' || extension === 'pptx' || extension === 'ppt' || extension === 'xlsx' || extension === 'csv') {
    const ooxml = await import('../ooxml');
    try {
      const parsed =
        extension === 'csv'
          ? ooxml.parseCsv(await readTextFile(file), baseTitle)
          : extension === 'docx'
            ? await ooxml.parseDocx(await file.arrayBuffer(), baseTitle)
            : extension === 'pptx'
              ? await ooxml.parsePptx(await file.arrayBuffer(), baseTitle)
              : extension === 'ppt'
                ? (await import('../legacy-ppt')).parsePpt(await file.arrayBuffer(), baseTitle)
                : await ooxml.parseXlsx(await file.arrayBuffer(), baseTitle);

      if (!parsed.blocks.length && !parsed.markdown.trim()) {
        throw new ImportError('empty', '文档中没有可提取的文字');
      }

      const defaultSourceType: MaterialSourceType | undefined =
        opts?.sourceType ?? (extension === 'pptx' || extension === 'ppt' ? 'slides' : undefined);

      return prepared(
        {
          title: cleanImportedTitle([parsed.title, baseTitle, cleanedFileName], '未命名资料'),
          kind: extension === 'ppt' ? 'pptx' : extension,
          source: cleanedFileName,
          blocks: parsed.blocks,
          rawMarkdown: parsed.markdown,
          studyStatus: 'not_started',
          ...(parsed.pageCount !== undefined ? { pageCount: parsed.pageCount, lastPage: 1 } : {}),
          ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
          ...(defaultSourceType ? { sourceType: defaultSourceType } : {})
        },
        parsed.pages?.length ? { pages: parsed.pages } : undefined
      );
    } catch (error) {
      if (error instanceof ImportError) throw error;
      if (error instanceof ooxml.OoxmlSizeError) throw new ImportError('too-large', error.message);
      if (extension === 'ppt' && error instanceof ooxml.OoxmlError && error.code === 'empty') {
        throw new ImportError('empty', error.message);
      }
      throw new ImportError('parse', `无法解析 ${extension.toUpperCase()} 文件，请检查文件是否损坏`);
    }
  }

  if (extension !== 'txt' && extension !== 'md' && extension !== 'html' && extension !== 'htm') {
    throw new ImportError('unsupported', '请导入 PDF、图片（JPG/PNG/WebP 等）、PPT、PPTX、DOCX、XLSX、CSV、TXT、MD 或 HTML 文件');
  }

  const text = await readTextFile(file);

  if (extension === 'md') {
    const { markdownToBlocks } = await import('../markdown');
    const blocks = normalizeMarkdownBlocks(markdownToBlocks(text));
    if (blocks.length === 0) throw new ImportError('empty', '没有可导入的文字');
    return prepared({
      title: cleanImportedTitle([baseTitle, blocks[0].text.slice(0, 60)], '未命名资料'),
      kind: 'markdown',
      source: cleanedFileName,
      blocks,
      rawMarkdown: text,
      studyStatus: 'not_started',
      ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
      ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
    });
  }

  if (extension === 'txt') {
    return prepared(textArticle(text, baseTitle, cleanedFileName, opts));
  }

  const { sanitizeReadableHtml, htmlToPlainBlocks } = await import('../html-reader');
  const clean = sanitizeReadableHtml(text, baseTitle);
  const blocks = htmlToPlainBlocks(clean.html);
  return prepared({
    title: cleanImportedTitle([clean.title, baseTitle, clean.text.slice(0, 60)], '未命名网页'),
    kind: 'html',
    source: cleanedFileName,
    blocks: blocks.length ? blocks : textToBlocks(clean.text),
    ...(clean.html ? { rawHtml: clean.html } : {}),
    ...(opts?.spaceId ? { spaceId: opts.spaceId } : {}),
    ...(opts?.sourceType ? { sourceType: opts.sourceType } : {})
  });
}

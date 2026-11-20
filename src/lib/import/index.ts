import type { Article, Block, NewArticle } from '../types';
import { createArticle } from '../articles';
import { ImportError } from './errors';

export { ImportError } from './errors';
export type { ImportErrorCode } from './errors';
export { bookmarkletSource, listenForBookmarklet } from './bookmarklet';

const MAX_FILE_BYTES = 50 * 1024 * 1024;

function textToBlocks(text: string): Block[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((text) => ({ type: 'p', text }));
}

function textArticle(text: string, title?: string, source?: string): NewArticle {
  const blocks = textToBlocks(text);
  if (blocks.length === 0) throw new ImportError('empty', '没有可导入的文字');
  return { title: title?.trim() || blocks[0].text.slice(0, 60), kind: 'text', blocks, source };
}

export async function importText(text: string, title?: string): Promise<Article> {
  return createArticle(textArticle(text, title));
}

export async function importHtml(html: string, url?: string): Promise<Article> {
  const { extractHtml } = await import('./html');
  return createArticle(await extractHtml(html, url));
}

export async function importFile(file: File): Promise<Article> {
  if (file.size > MAX_FILE_BYTES) {
    throw new ImportError('too-large', '文件超过 50 MB，请拆分后再导入');
  }
  const extension = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase();
  if (extension === 'pdf') {
    const { extractPdf } = await import('./pdf');
    return createArticle(await extractPdf(file));
  }
  if (extension !== 'txt' && extension !== 'md' && extension !== 'html' && extension !== 'htm') {
    throw new ImportError('unsupported', '请导入 PDF、TXT、MD 或 HTML 文件');
  }

  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new ImportError('parse', '无法读取文件，请重新选择文件后再试');
  }
  const title = file.name.slice(0, -(extension.length + 1));
  if (extension === 'txt' || extension === 'md') {
    return createArticle(textArticle(text, title, file.name));
  }
  const { extractHtml } = await import('./html');
  const article = await extractHtml(text, undefined, title);
  return createArticle({ ...article, source: file.name });
}

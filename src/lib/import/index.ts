import type { Article, Block } from '../types';
import { createArticle } from '../articles';

// STUB: plain-text import works; HTML/PDF/bookmarklet are placeholders.
// Codex implements: Readability (lazy import), pdf.js text extraction with paragraph
// reconstruction (lazy import), the bookmarklet postMessage protocol, size limits.

export type ImportErrorCode = 'empty' | 'unsupported' | 'parse' | 'too-large';

export class ImportError extends Error {
  constructor(
    public code: ImportErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

function textToBlocks(text: string): Block[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((t) => ({ type: 'p' as const, text: t }));
}

export async function importText(text: string, title?: string): Promise<Article> {
  const blocks = textToBlocks(text);
  if (blocks.length === 0) throw new ImportError('empty', '没有可导入的文字');
  return createArticle({ title: title?.trim() || blocks[0].text.slice(0, 60), kind: 'text', blocks });
}

export async function importHtml(_html: string, _url?: string): Promise<Article> {
  throw new ImportError('unsupported', '网页导入尚未实现（桩）');
}

export async function importFile(file: File): Promise<Article> {
  if (/\.(txt|md)$/i.test(file.name)) {
    return importText(await file.text(), file.name.replace(/\.[^.]+$/, ''));
  }
  throw new ImportError('unsupported', `暂不支持 ${file.name}（桩）`);
}

export function listenForBookmarklet(
  _onArticle: (a: Article) => void,
  _onError?: (e: ImportError) => void
): () => void {
  return () => {};
}

export function bookmarkletSource(appUrl: string): string {
  return `javascript:void(alert(${JSON.stringify('书签导入尚未实现：' + appUrl)}))`;
}

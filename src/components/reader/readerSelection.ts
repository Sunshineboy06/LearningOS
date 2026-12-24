import { countWords } from '../../lib';
import { countHanChars } from './materialText';

export interface MaterialSelectionQuote {
  /** Unique id for this selection so dismissing one does not hide a new selection of the same text. */
  id: string;
  text: string;
  page?: number;
  blockIndex?: number;
  /** Paragraph or block context captured by the reader, trimmed again in chat context. */
  context?: string;
}

export function materialSelectionKey(selection: MaterialSelectionQuote | null | undefined): string {
  if (!selection) return '';
  return selection.id || `${selection.page ?? ''}:${selection.blockIndex ?? ''}:${selection.text}`;
}

const BLOCK_TAGS = new Set([
  'ARTICLE',
  'BLOCKQUOTE',
  'DIV',
  'FIGCAPTION',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'OL',
  'P',
  'SECTION',
  'TABLE',
  'TD',
  'TH',
  'TR',
  'UL'
]);

function collectText(node: Node, parts: string[]) {
  if (node.nodeType === Node.TEXT_NODE) {
    parts.push(node.textContent ?? '');
    return;
  }
  if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE || node.nodeType === Node.DOCUMENT_NODE) {
    for (const child of Array.from(node.childNodes)) collectText(child, parts);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const tag = (node as Element).tagName.toUpperCase();
  if (tag === 'BR') {
    parts.push('\n');
    return;
  }
  const block = BLOCK_TAGS.has(tag);
  if (block) parts.push('\n');
  for (const child of Array.from(node.childNodes)) collectText(child, parts);
  if (block) parts.push('\n');
}

/** Clean selected text for display and prompts: MathML italic codepoints become normal letters. */
export function selectionTextFromRange(range: Range): string {
  const fragment = range.cloneContents();
  const parts: string[] = [];
  collectText(fragment, parts);
  return parts.join('').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function normalizeSelectionText(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

/**
 * A real passage rather than a single click-to-lookup word. MathML selection strings often use
 * mathematical-italic codepoints (e.g. 𝑥, 𝐿), so NFKC normalization is required before counting.
 */
export function hasSelectableText(text: string): boolean {
  const normalized = normalizeSelectionText(text);
  if (!normalized) return false;
  return countWords(normalized) + countHanChars(normalized) > 1;
}

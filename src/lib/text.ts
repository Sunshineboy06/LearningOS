import type { WordHit } from './types';

// STUB-QUALITY but functional. Codex: harden and test (hyphenation, apostrophes,
// caretPositionFromPoint vs caretRangeFromPoint, clicks between words).

const WORD = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?(x: number, y: number): Range | null;
  };
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  return null;
}

export function wordAtPoint(x: number, y: number, root: HTMLElement): WordHit | null {
  const caret = caretAt(x, y);
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE || !root.contains(caret.node)) return null;
  const node = caret.node as Text;
  const text = node.data;
  for (const m of text.matchAll(WORD)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (caret.offset >= start && caret.offset <= end) return { node, start, end, word: m[0] };
  }
  return null;
}

export function sentenceAt(text: string, index: number): string {
  const before = text.slice(0, index);
  const startMatch = before.match(/.*[.!?]["”’)]?\s+/s);
  const start = startMatch ? startMatch[0].length : 0;
  const rest = text.slice(index);
  const endMatch = rest.match(/[.!?]["”’)]?(\s|$)/);
  const end = endMatch && endMatch.index !== undefined ? index + endMatch.index + endMatch[0].trimEnd().length : text.length;
  return text.slice(start, end).trim();
}

export function countWords(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

export function findFormRanges(root: HTMLElement, forms: Set<string>): Range[] {
  const ranges: Range[] = [];
  if (forms.size === 0) return ranges;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    for (const m of node.data.matchAll(WORD)) {
      if (!forms.has(m[0].toLowerCase())) continue;
      const r = document.createRange();
      r.setStart(node, m.index ?? 0);
      r.setEnd(node, (m.index ?? 0) + m[0].length);
      ranges.push(r);
    }
  }
  return ranges;
}

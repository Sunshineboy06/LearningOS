import type { WordHit } from './types';

const WORD = /[A-Za-z]+(?:['’\u2010\u2011-][A-Za-z]+)*/g;
const ABBREVIATION =
  /(?:\b(?:e\.g|i\.e|et\s+al|figs?|dr|mr|mrs|ms|prof|no|vs|inc|ltd|corp|jr|sr|st|etc|vol|pp|eq|sen|rep|gov|jan|feb|mar|apr|aug|sept?|oct|nov|dec|a\.m|p\.m|u\.s|u\.k|ph\.d)\.$|\b(?:[A-Za-z]\.){2,}$)/i;
const SENTENCE_END = /[.!?]+["'”’\])}]*(?=\s|$)/g;

function caretAt(document: Document, x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?(x: number, y: number): Range | null;
  };
  const position = doc.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = doc.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

export function wordAtPoint(x: number, y: number, root: HTMLElement): WordHit | null {
  const doc = root.ownerDocument;
  const caret = caretAt(doc, x, y);
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE || !root.contains(caret.node)) return null;
  const node = caret.node as Text;
  const text = node.data;
  for (const m of text.matchAll(WORD)) {
    const start = m.index;
    const end = start + m[0].length;
    if (caret.offset < start) break;
    if (caret.offset > end) continue;
    const range = doc.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    // The browser can return the nearest caret even when the click is in a margin.
    if (Array.from(range.getClientRects?.() ?? []).some((rect) =>
      rect.width > 0 && rect.height > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    )) {
      return { node, start, end, word: m[0] };
    }
  }
  return null;
}

export function* sentenceRanges(text: string): IterableIterator<{ start: number; end: number }> {
  let start = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    if (match[0] === '.' && ABBREVIATION.test(text.slice(Math.max(start, end - 16), end))) continue;
    const leading = text.slice(start, end).search(/\S/);
    if (leading >= 0) yield { start: start + leading, end };
    start = end;
  }
  const rest = text.slice(start);
  const leading = rest.search(/\S/);
  if (leading >= 0) yield { start: start + leading, end: start + rest.trimEnd().length };
}

export function sentenceAt(text: string, index: number): string {
  let sentence = '';
  for (const { start, end } of sentenceRanges(text)) {
    sentence = text.slice(start, end);
    if (index < end) break;
  }
  return sentence;
}

/** Sentence list that keeps closing quotes and abbreviations inside the sentence. */
export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = Array.from(sentenceRanges(clean), ({ start, end }) => clean.slice(start, end).trim()).filter(Boolean);
  return parts.length > 0 ? parts : [clean];
}

// espeak-ng (en-us) has no Chinese voice: it reads every Han character as "Chinese letter",
// which turns Chinese annotations into minutes of looping gibberish ("卡死循环") and long
// synthesis waits. Pause markers, arrows and fullwidth symbols are also spoken literally.
// Normalize typography, drop what the English voice cannot speak, and skip chunks that leave
// no speakable word; the displayed article text stays untouched.
const UNSPEAKABLE_FOR_ENGLISH =
  /[\u2E80-\u2EFF\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/g;
const ARROW_SYMBOLS = /[\u2190-\u21FF\u27F0-\u27FF\u2900-\u297F]/g;

/** English text ready for an English-only TTS voice; returns '' when nothing is speakable. */
export function speechText(text: string): string {
  const cleaned = text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2013\u2014]/g, ', ')
    .replace(ARROW_SYMBOLS, ', ')
    .replace(/\s*\/\s*/g, ', ')
    .replace(/[·•｜|]/g, ', ')
    .replace(/~(?=\d)/g, '')
    .replace(UNSPEAKABLE_FOR_ENGLISH, ' ')
    .replace(/(^|\s)[+~=]+(?=\s|$)/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/^[\s,;:]+/, '')
    .trim();
  return /[A-Za-z]{2,}/.test(cleaned) ? cleaned : '';
}

export function countWords(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

export function findFormRanges(root: HTMLElement, forms: Set<string>): Range[] {
  const ranges: Range[] = [];
  if (forms.size === 0) return ranges;
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    for (const m of node.data.matchAll(WORD)) {
      const form = m[0].toLowerCase().replace(/’/g, "'").replace(/[\u2010\u2011]/g, '-');
      if (!forms.has(form)) continue;
      const r = doc.createRange();
      r.setStart(node, m.index);
      r.setEnd(node, m.index + m[0].length);
      ranges.push(r);
    }
  }
  return ranges;
}

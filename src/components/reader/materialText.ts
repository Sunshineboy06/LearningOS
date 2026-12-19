import { countWords, getArticle, type ArticleSummary, type Block } from '../../lib';

const HAN_PATTERN = '[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]';
const HAN_RE = new RegExp(HAN_PATTERN, 'g');
const HAN_TEST_RE = new RegExp(HAN_PATTERN);

export interface DisplayCount {
  value: number;
  unit: '字' | '词';
}

export function countHanChars(text: string): number {
  return text.match(HAN_RE)?.length ?? 0;
}

export function hasHanText(text: string | undefined): boolean {
  return !!text && HAN_TEST_RE.test(text);
}

/**
 * A scrollable article needs a real scroll before first-screen blocks count as read;
 * a short article that fits one screen has no scroll to make and can count after dwell.
 */
export function canRecordDwellRead(params: { hasUserScrolled: boolean; scrollable: boolean }): boolean {
  return params.hasUserScrolled || !params.scrollable;
}

const READ_RATIO_V2_PREFIX = 'lo.readRatio.v2.';

/** v2 dwell-reading ratio; legacy `lo.readRatio.*` values could include an un-scrolled first screen. */
export function getReadRatioV2(articleId: string): number {
  try {
    const n = Number(localStorage.getItem(`${READ_RATIO_V2_PREFIX}${articleId}`));
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
  } catch {
    return 0;
  }
}

export function setReadRatioV2(articleId: string, ratio: number): void {
  try {
    localStorage.setItem(
      `${READ_RATIO_V2_PREFIX}${articleId}`,
      String(Math.min(1, Math.max(0, ratio)))
    );
  } catch {
    // Storage can be unavailable; reading position then falls back to scroll progress.
  }
}

/** Display reading position: stored scroll progress or the v2 dwell ratio, never legacy false positives. */
export function readingProgressForDisplay(article: { id: string; progress: number }): number {
  return Math.max(article.progress, getReadRatioV2(article.id));
}

/** Per-block reading units: Chinese materials count characters, others count English words. */
export function readingUnitsFromBlocks(blocks: Pick<Block, 'text'>[]): number[] {
  const hanCounts = blocks.map((block) => countHanChars(block.text));
  const hanTotal = hanCounts.reduce((sum, count) => sum + count, 0);
  const wordCounts = blocks.map((block) => countWords(block.text));
  const wordTotal = wordCounts.reduce((sum, count) => sum + count, 0);
  return hanTotal > 0 && (wordTotal === 0 || hanTotal >= wordTotal) ? hanCounts : wordCounts;
}

/** Display-only count. Never writes back to the stored wordCount. */
export function displayCountFromBlocks(
  wordCount: number,
  blocks: Pick<Block, 'text'>[]
): DisplayCount {
  const han = blocks.reduce((sum, block) => sum + countHanChars(block.text), 0);
  if (han > 0 && (wordCount === 0 || han >= wordCount)) return { value: han, unit: '字' };
  return { value: wordCount, unit: '词' };
}

export function fallbackDisplayCount(wordCount: number): DisplayCount {
  return { value: wordCount, unit: '词' };
}

export function formatDisplayCount(count: DisplayCount): string {
  return `${count.value.toLocaleString()} ${count.unit}`;
}

export interface FormulaSegment {
  type: 'text' | 'math';
  text: string;
  display?: boolean;
}

const CJK_BOUNDARY_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const MATH_CHAR_RE = /[A-Za-z0-9+\-*/=<>^_|()[\]{}.,;:'!\\α-ωΑ-Ω∫ΣΠ∑∏√∞∂∇≤≥≠≈±×÷∪∩∈∉⊂⊃⊆⊇→←↔⇒⇔·⋅]/;
const LATEX_COMMAND_RE = /\\[A-Za-z]+/g;
const SCRIPT_TRIGGER_RE = /[_^]/g;

function isExplicitMathOpen(text: string, index: number): { close: string; display: boolean; start: number } | null {
  if (text.startsWith('$$', index)) return { close: '$$', display: true, start: index + 2 };
  if (text.startsWith('\\[', index)) return { close: '\\]', display: true, start: index + 2 };
  if (text.startsWith('\\(', index)) return { close: '\\)', display: false, start: index + 2 };
  if (text[index] === '$' && text[index + 1] && !/\s/.test(text[index + 1])) {
    return { close: '$', display: false, start: index + 1 };
  }
  return null;
}

function findExplicitClose(text: string, from: number, close: string): number {
  let i = from;
  while (i < text.length) {
    if (text[i] === '\\' && close === '$') {
      i += 2;
      continue;
    }
    if (text.startsWith(close, i)) {
      if (close === '$') {
        const before = text[i - 1] ?? '';
        const after = text[i + 1] ?? '';
        if (i === from || /\s/.test(before) || /[0-9]/.test(after)) return -1;
      }
      return i;
    }
    if (close === '$' && text[i] === '\n' && text[i + 1] === '\n') return -1;
    i++;
  }
  return -1;
}

function scanExplicitMath(text: string): FormulaSegment[] | null {
  const out: FormulaSegment[] = [];
  let i = 0;
  let last = 0;
  let found = false;
  const pushText = (value: string) => {
    if (value) out.push({ type: 'text', text: value });
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === '(' || next === '[') {
        const close = next === '(' ? '\\)' : '\\]';
        const end = findExplicitClose(text, i + 2, close);
        if (end > i + 2) {
          pushText(text.slice(last, i));
          out.push({ type: 'math', text: text.slice(i + 2, end).trim(), display: next === '[' });
          i = end + 2;
          last = i;
          found = true;
          continue;
        }
      }
      i += 2;
      continue;
    }
    if (ch === '$') {
      const open = isExplicitMathOpen(text, i);
      if (open) {
        const end = findExplicitClose(text, open.start, open.close);
        if (end > open.start) {
          pushText(text.slice(last, i));
          out.push({ type: 'math', text: text.slice(open.start, end).trim(), display: open.display });
          i = end + open.close.length;
          last = i;
          found = true;
          continue;
        }
      }
    }
    i++;
  }
  if (!found) return null;
  pushText(text.slice(last));
  return out;
}

function includeMathCharBefore(text: string, index: number): number {
  let i = index;
  while (i > 0) {
    const ch = text[i - 1];
    if (MATH_CHAR_RE.test(ch)) {
      i--;
      continue;
    }
    if (/[ \t]/.test(ch)) {
      let j = i - 1;
      while (j >= 0 && /[ \t]/.test(text[j])) j--;
      if (j < 0) break;
      const prev = text[j];
      if (/[=+\-*/<>({\[,|^_\\]/.test(prev)) {
        i = j;
        continue;
      }
      let k = j;
      while (k >= 0 && /[A-Za-z0-9α-ωΑ-Ω]/.test(text[k])) k--;
      const token = text.slice(k + 1, j + 1);
      if (token.length === 1) {
        i = k + 1;
        continue;
      }
      break;
    }
    break;
  }
  return i;
}

function includeMathCharAfter(text: string, index: number): number {
  let i = index;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n' || CJK_BOUNDARY_RE.test(ch)) break;
    if (text.startsWith(' | ', i)) break;
    if (/[ \t]/.test(ch)) {
      let j = i;
      while (j < text.length && /[ \t]/.test(text[j])) j++;
      if (j >= text.length) break;
      const next = text[j];
      if (CJK_BOUNDARY_RE.test(next)) break;
      if (/[=+\-*/<>({\[,|^_\\]/.test(next)) {
        i = j;
        continue;
      }
      let k = j;
      while (k < text.length && !/[ \t\n]/.test(text[k]) && !CJK_BOUNDARY_RE.test(text[k])) k++;
      const chunk = text.slice(j, k);
      if (/\\[A-Za-z]+|[_^=+\-*/(){}[\]]|\d/.test(chunk)) {
        i = j;
        continue;
      }
      break;
    }
    if (MATH_CHAR_RE.test(ch)) {
      i++;
      continue;
    }
    break;
  }
  return i;
}

function scanDetachedMath(text: string): FormulaSegment[] | null {
  const triggers: Array<{ start: number; end: number }> = [];
  for (const match of text.matchAll(LATEX_COMMAND_RE)) {
    const start = match.index ?? 0;
    triggers.push({ start, end: start + match[0].length });
  }
  for (const match of text.matchAll(SCRIPT_TRIGGER_RE)) {
    const idx = match.index ?? 0;
    const prev = text[idx - 1] ?? '';
    const next = text[idx + 1] ?? '';
    const afterNext = text[idx + 2] ?? '';
    if (!next || /\s/.test(next)) continue;
    if (!/[A-Za-z0-9α-ωΑ-Ω∫ΣΠ∑∏√)}\]|]/.test(prev)) continue;
    // Subscripts/superscripts look like B_1, x_i, a_{ij}; avoid snake_case identifiers.
    const subscriptLike =
      next === '{' ||
      /[0-9]/.test(next) ||
      (/[A-Za-zα-ωΑ-Ω]/.test(next) && !/[A-Za-z0-9_]/.test(afterNext));
    if (!subscriptLike) continue;
    triggers.push({ start: idx, end: idx + 1 });
  }
  if (triggers.length === 0) return null;
  triggers.sort((a, b) => a.start - b.start);

  const spans: Array<{ start: number; end: number }> = [];
  for (const trigger of triggers) {
    if (spans.some((span) => trigger.start >= span.start && trigger.start < span.end)) continue;
    const start = includeMathCharBefore(text, trigger.start);
    let end = includeMathCharAfter(text, trigger.end);
    while (end > trigger.end && /[.,;:]/.test(text[end - 1] ?? '')) end--;
    if (end > start) spans.push({ start, end });
  }
  if (spans.length === 0) return null;

  const out: FormulaSegment[] = [];
  let last = 0;
  for (const span of spans) {
    if (span.start > last) out.push({ type: 'text', text: text.slice(last, span.start) });
    out.push({ type: 'math', text: text.slice(span.start, span.end).trim() });
    last = span.end;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });

  const meaningful = out.filter((segment) => segment.type === 'math' || segment.text.trim().length > 0);
  if (meaningful.length === 1 && meaningful[0].type === 'math') meaningful[0].display = true;
  return meaningful;
}

/** Split a stored plain-text block into text and LaTeX math (with or without delimiters). */
export function splitFormulaSegments(text: string): FormulaSegment[] {
  if (!text) return [];
  const explicit = scanExplicitMath(text);
  if (explicit) return explicit;
  const detached = scanDetachedMath(text);
  if (detached) return detached;
  return [{ type: 'text', text }];
}

/** True when a plain-text block carries LaTeX math (inline or display) that should be typeset. */
export function hasFormulaText(text: string): boolean {
  return splitFormulaSegments(text).some((segment) => segment.type === 'math');
}

function needsCharacterCount(summary: ArticleSummary): boolean {
  if (summary.wordCount === 0) return true;
  return (
    hasHanText(summary.title) ||
    hasHanText(summary.source) ||
    hasHanText(summary.rawMarkdown)
  );
}

/**
 * Resolve display counts for summaries. Only summaries that may contain Chinese load their
 * blocks; English cards keep the stored wordCount. Stored data is never modified.
 */
export async function resolveDisplayCounts(
  summaries: ArticleSummary[]
): Promise<Record<string, DisplayCount>> {
  const entries = await Promise.all(
    summaries.map(async (summary) => {
      if (!needsCharacterCount(summary)) {
        return [summary.id, fallbackDisplayCount(summary.wordCount)] as const;
      }
      try {
        const article = await getArticle(summary.id);
        const count = article
          ? displayCountFromBlocks(article.wordCount, article.blocks)
          : fallbackDisplayCount(summary.wordCount);
        return [summary.id, count] as const;
      } catch {
        return [summary.id, fallbackDisplayCount(summary.wordCount)] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

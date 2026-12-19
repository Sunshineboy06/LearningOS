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

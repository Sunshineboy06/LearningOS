import type { ExamTag } from '../lib';

export const EXAM_LABELS: Record<ExamTag, string> = {
  zk: '中考',
  gk: '高考',
  cet4: '四级',
  cet6: '六级',
  ky: '考研',
  toefl: '托福',
  ielts: '雅思',
  gre: 'GRE'
};

// Share of an article actually read (paragraphs that dwelt in view), written by the reader and
// shown on the home page. Scroll progress is only for restoring the position: a short article
// that fits on one screen never scrolls but can still be fully read.
const READ_RATIO_KEY_PREFIX = 'lo.readRatio.';

export function getReadRatio(articleId: string): number {
  try {
    const n = Number(localStorage.getItem(`${READ_RATIO_KEY_PREFIX}${articleId}`));
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
  } catch {
    return 0;
  }
}

export function setReadRatio(articleId: string, ratio: number): void {
  try {
    localStorage.setItem(`${READ_RATIO_KEY_PREFIX}${articleId}`, String(Math.min(1, Math.max(0, ratio))));
  } catch {
    // Storage can be unavailable (private mode); the home page then falls back to scroll progress.
  }
}

/** Reading progress for display: whichever is further, paragraphs read or scroll position. */
export function readingProgress(article: { id: string; progress: number }): number {
  return Math.max(article.progress, getReadRatio(article.id));
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  const days = Math.floor(diff / day);
  if (days === 1) return '昨天';
  if (days < 30) return `${days} 天前`;

  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const dayStr = String(date.getDate()).padStart(2, '0');
  if (year === new Date(now).getFullYear()) {
    return `${month}-${dayStr}`;
  }
  return `${year}-${month}-${dayStr}`;
}

export function formatDueDelta(dueTimestamp: number, now = Date.now()): string {
  const diff = dueTimestamp - now;
  if (diff <= 0) return '现在';
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return '不到 1 分钟后';
  if (diff < hour) return `${Math.round(diff / minute)} 分钟后`;
  if (diff < day) return `${Math.round(diff / hour)} 小时后`;
  return `${Math.round(diff / day)} 天后`;
}

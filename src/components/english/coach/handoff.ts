// Reader → English Coach handoff. The payload travels through sessionStorage so the reader and
// the English view stay decoupled; it is consumed once and cleared.

export const ENGLISH_COACH_HANDOFF_KEY = 'lo.english.handoff';

export interface EnglishCoachHandoff {
  articleId: string;
  articleTitle: string;
  text: string;
  blockIndex?: number;
  page?: number;
}

function validNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function writeEnglishCoachHandoff(payload: EnglishCoachHandoff): void {
  try {
    sessionStorage.setItem(ENGLISH_COACH_HANDOFF_KEY, JSON.stringify(payload));
  } catch {
    // Storage can be unavailable (private mode / restricted webview). Navigation still happens.
  }
}

export function readEnglishCoachHandoff(): EnglishCoachHandoff | null {
  try {
    const raw = sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EnglishCoachHandoff> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.articleId !== 'string' || !parsed.articleId.trim()) return null;
    if (typeof parsed.text !== 'string' || !parsed.text.trim()) return null;
    const title =
      typeof parsed.articleTitle === 'string' && parsed.articleTitle.trim()
        ? parsed.articleTitle
        : '未命名文章';
    return {
      articleId: parsed.articleId,
      articleTitle: title,
      text: parsed.text,
      ...(validNumber(parsed.blockIndex) ? { blockIndex: parsed.blockIndex } : {}),
      ...(validNumber(parsed.page) ? { page: parsed.page } : {})
    };
  } catch {
    return null;
  }
}

export function clearEnglishCoachHandoff(): void {
  try {
    sessionStorage.removeItem(ENGLISH_COACH_HANDOFF_KEY);
  } catch {
    // Ignore storage failures.
  }
}

// Reader → English Coach handoff. The payload travels through sessionStorage so the reader and
// the English view stay decoupled; it is consumed once and cleared.

import type { EnglishCoachMode } from '../../../lib';

export const ENGLISH_COACH_HANDOFF_KEY = 'lo.english.handoff';

const HANDOFF_MODES: readonly EnglishCoachMode[] = ['listening', 'speaking', 'writing', 'translation', 'expressions'];

export interface EnglishCoachHandoffReturn {
  /** Internal hash route to return to (e.g. '#/lessons/<id>?session=<id>'). */
  hash: string;
  /** Button label shown in the Coach workspace (e.g. '← 返回课堂'). */
  label: string;
}

export interface EnglishCoachHandoff {
  articleId: string;
  articleTitle: string;
  text: string;
  blockIndex?: number;
  page?: number;
  /** Optional prompt sent to Coach right after the material is attached (e.g. a word from the dictionary card). */
  prompt?: string;
  word?: string;
  sentence?: string;
  /** Target Coach mode for a new session; defaults to translation (intensive reading/translation). */
  mode?: EnglishCoachMode;
  /** Existing Coach record to open instead of creating a new session/material (used by cross-module handoff). */
  sessionId?: string;
  materialId?: string;
  taskId?: string;
  /** Where the Coach workspace should return after the learner finishes; preserves the caller's hash route. */
  returnTo?: EnglishCoachHandoffReturn;
}

function validNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function cleanId(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 160) : undefined;
}

function cleanReturnTo(value: unknown): EnglishCoachHandoffReturn | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const rec = value as Record<string, unknown>;
  if (typeof rec.hash !== 'string') return undefined;
  const rawHash = rec.hash.trim();
  if (!rawHash || rawHash.length > 600) return undefined;
  // Internal hash navigation only: never accept external URLs or script schemes.
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(rawHash)) return undefined;
  const hash = rawHash.startsWith('#') ? rawHash : `#${rawHash.startsWith('/') ? rawHash : `/${rawHash}`}`;
  const label =
    typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim().slice(0, 40) : '返回原页面';
  return { hash, label };
}

function cleanHandoff(payload: Partial<EnglishCoachHandoff>): EnglishCoachHandoff | null {
  if (typeof payload.articleId !== 'string' || !payload.articleId.trim()) return null;
  if (typeof payload.text !== 'string' || !payload.text.trim()) return null;
  const title =
    typeof payload.articleTitle === 'string' && payload.articleTitle.trim()
      ? payload.articleTitle.trim().slice(0, 200)
      : '未命名文章';
  const mode =
    typeof payload.mode === 'string' && (HANDOFF_MODES as readonly string[]).includes(payload.mode)
      ? (payload.mode as EnglishCoachMode)
      : undefined;
  const sessionId = cleanId(payload.sessionId);
  const materialId = cleanId(payload.materialId);
  const taskId = cleanId(payload.taskId);
  const returnTo = cleanReturnTo(payload.returnTo);
  return {
    articleId: payload.articleId.trim().slice(0, 240),
    articleTitle: title,
    text: payload.text,
    ...(validNumber(payload.blockIndex) ? { blockIndex: payload.blockIndex } : {}),
    ...(validNumber(payload.page) ? { page: payload.page } : {}),
    ...(typeof payload.prompt === 'string' && payload.prompt.trim() ? { prompt: payload.prompt.trim().slice(0, 600) } : {}),
    ...(typeof payload.word === 'string' && payload.word.trim() ? { word: payload.word.trim().slice(0, 80) } : {}),
    ...(typeof payload.sentence === 'string' && payload.sentence.trim() ? { sentence: payload.sentence.trim().slice(0, 2000) } : {}),
    ...(mode ? { mode } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(materialId ? { materialId } : {}),
    ...(taskId ? { taskId } : {}),
    ...(returnTo ? { returnTo } : {})
  };
}

export function writeEnglishCoachHandoff(payload: EnglishCoachHandoff): void {
  const clean = cleanHandoff(payload);
  if (!clean) return;
  try {
    sessionStorage.setItem(ENGLISH_COACH_HANDOFF_KEY, JSON.stringify(clean));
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
    return cleanHandoff(parsed);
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

/**
 * Hand a selected passage (from the reader, classroom, exam or companion) to English Coach.
 * A caller that owns a returnable route can pass `returnTo` to get a "return" button in Coach.
 */
export function openEnglishCoachHandoff(payload: EnglishCoachHandoff): void {
  writeEnglishCoachHandoff(payload);
  window.location.hash = '#/english?from=read';
}

/**
 * Send a word (and its source sentence when available) from the dictionary, vocabulary
 * book or saved-word list into a fresh Coach conversation.
 */
export function openWordInCoach(
  word: string,
  opts: { sentence?: string; articleId?: string; articleTitle?: string; defaultTitle?: string } = {}
): void {
  const targetWord = word.trim();
  if (!targetWord) return;
  const contextSentence = (opts.sentence ?? '').trim();
  openEnglishCoachHandoff({
    articleId: opts.articleId || `word:${targetWord}`,
    articleTitle: opts.articleTitle || opts.defaultTitle || '词本',
    text: contextSentence || targetWord,
    ...(contextSentence ? { sentence: contextSentence } : {}),
    word: targetWord,
    prompt: contextSentence
      ? `请结合当前句子解释「${targetWord}」在这里的意思和用法，并给出一个可以马上用起来的表达。`
      : `请解释「${targetWord}」的常见用法和搭配，并给出一个可以马上用起来的表达。`
  });
}

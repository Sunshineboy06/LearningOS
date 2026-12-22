import type { EnglishCoachMaterial, EnglishCoachQuizEvidence } from '../../../lib';

export type QuizEvidenceCheck =
  | { ok: true }
  | { ok: false; reason: string };

function normalizeQuote(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Defensive UI check before showing or locating quoted evidence.
 * The core host validates generated questions; the UI never renders a fabricated or out-of-scope quote.
 */
export function validateQuizEvidence(
  material: EnglishCoachMaterial | null | undefined,
  blockRange: { startBlock: number; endBlock: number } | undefined | null,
  evidence: EnglishCoachQuizEvidence | undefined | null
): QuizEvidenceCheck {
  if (!evidence || typeof evidence !== 'object') return { ok: false, reason: '缺少原文依据。' };
  if (evidence.verified === false) return { ok: false, reason: '核心校验未通过这条证据。' };
  const blocks = material?.blocks ?? [];
  if (!blocks.length) return { ok: false, reason: '当前没有可核验的素材。' };
  const blockIndex = evidence.blockIndex;
  if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex >= blocks.length) {
    return { ok: false, reason: '依据段落超出当前素材范围。' };
  }
  if (blockRange) {
    const min = Math.max(0, Math.min(blocks.length - 1, Math.trunc(blockRange.startBlock)));
    const max = Math.max(min, Math.min(blocks.length - 1, Math.trunc(blockRange.endBlock)));
    if (blockIndex < min || blockIndex > max) {
      return { ok: false, reason: '依据段落不在本次听力范围内。' };
    }
  }
  const quote = normalizeQuote(typeof evidence.quote === 'string' ? evidence.quote : '');
  if (!quote) return { ok: false, reason: '缺少原文引句。' };
  const blockText = normalizeQuote(blocks[blockIndex]?.text ?? '');
  if (!blockText || !blockText.includes(quote)) {
    return { ok: false, reason: '引句未在对应段落原文中找到。' };
  }
  return { ok: true };
}

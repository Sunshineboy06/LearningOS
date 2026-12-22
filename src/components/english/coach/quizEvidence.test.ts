import { describe, expect, it } from 'vitest';
import type { EnglishCoachMaterial } from '../../../lib';
import { validateQuizEvidence } from './quizEvidence';

const material: EnglishCoachMaterial = {
  id: 'material-1',
  sessionId: 'session-1',
  title: 'Long passage',
  sourceType: 'text',
  blocks: [
    { type: 'p', text: 'PRIVATE FIRST block must not be used as evidence outside the listened range.' },
    { type: 'p', text: 'The launch was postponed for a safety review. Second sentence here.' },
    {
      type: 'p',
      text: `${'The quiet discipline of daily review matters. '.repeat(35)}Unique fact after fourteen hundred characters: the key was hidden in the appendix.`
    }
  ],
  createdAt: 1
};

describe('validateQuizEvidence', () => {
  it('accepts a real quote in the listened range and tolerates whitespace differences', () => {
    expect(
      validateQuizEvidence(material, { startBlock: 1, endBlock: 2 }, {
        blockIndex: 1,
        quote: 'The launch was postponed\n for a safety review.'
      })
    ).toEqual({ ok: true });
  });

  it('rejects out-of-range blocks, fabricated quotes and empty quotes', () => {
    const range = { startBlock: 1, endBlock: 2 };
    expect(validateQuizEvidence(material, range, { blockIndex: 0, quote: 'PRIVATE FIRST block' }).ok).toBe(false);
    expect(validateQuizEvidence(material, range, { blockIndex: 99, quote: 'anything' }).ok).toBe(false);
    expect(validateQuizEvidence(material, range, { blockIndex: 1, quote: 'Invented quote.' }).ok).toBe(false);
    expect(validateQuizEvidence(material, range, { blockIndex: 1, quote: '   ' }).ok).toBe(false);
    expect(validateQuizEvidence(material, null, { blockIndex: 1, quote: 'The launch was postponed for a safety review.', verified: false }).ok).toBe(false);
    expect(validateQuizEvidence(null, range, { blockIndex: 1, quote: 'x' }).ok).toBe(false);
  });

  it('accepts an exact quote located after character 1400 in a long block', () => {
    const longText = material.blocks[2].text;
    const quote = 'Unique fact after fourteen hundred characters: the key was hidden in the appendix.';
    expect(longText.indexOf(quote)).toBeGreaterThan(1400);
    expect(validateQuizEvidence(material, { startBlock: 1, endBlock: 2 }, { blockIndex: 2, quote }).ok).toBe(true);
  });
});

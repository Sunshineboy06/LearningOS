import type { VocabDifficulty, VocabWordMeta } from '../lib';

export const VOCAB_DIFFICULTY_LABELS: Record<VocabDifficulty, string> = {
  basic: '基础',
  core: '核心',
  advanced: '进阶',
  hard: '高阶'
};

export interface VocabMetaBadge {
  key: string;
  label: string;
  tone: string;
}

/** Lightweight badges for a word book entry: exam frequency, difficulty, CEFR and rank. */
export function vocabMetaBadges(meta?: VocabWordMeta | null): VocabMetaBadge[] {
  if (!meta) return [];
  const badges: VocabMetaBadge[] = [];

  if (meta.examFrequency !== undefined && meta.examFrequency !== null) {
    badges.push({ key: 'exam', label: `真题 ${meta.examFrequency} 次`, tone: 'exam' });
  }
  if (meta.difficulty) {
    badges.push({
      key: 'difficulty',
      label: VOCAB_DIFFICULTY_LABELS[meta.difficulty] ?? meta.difficulty,
      tone: `diff-${meta.difficulty}`
    });
  }
  if (meta.cefr) {
    badges.push({ key: 'cefr', label: `CEFR ${meta.cefr}`, tone: 'cefr' });
  }
  if (meta.rank !== undefined && meta.rank !== null) {
    badges.push({ key: 'rank', label: `词频 #${meta.rank}`, tone: 'rank' });
  }

  return badges;
}

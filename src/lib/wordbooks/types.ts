import type { VocabDifficulty } from '../types';

/** One generated row of a vocabulary book. Dictionary entries are resolved at runtime. */
export interface WordBookWordRow {
  word: string;
  order: number;
  /** Occurrences in the exam corpus (only for exam-frequency books). */
  examFrequency?: number;
  /** Plain-text exam example sentence (only when the source provides one). */
  example?: string;
  /** ECDICT general frequency rank, lower is more frequent. */
  rank?: number;
  /** CEFR reference level (A1–C2), when available. */
  cefr?: string;
  difficulty: VocabDifficulty;
}

export interface WordBookDataFile {
  id: string;
  builtAt: string;
  source: string;
  sourceNote: string;
  /** 1-based shard number and shard count for large books; omitted on single-file books. */
  part?: number;
  parts?: number;
  words: WordBookWordRow[];
}

/** Book id -> ordered lower-case words; a compact index for progress without loading full data. */
export type WordBookWordIndex = Record<string, string[]>;

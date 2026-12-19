// Shared constants and message types for the pronunciation scorer (main thread and worker).
import type { PronunciationProgress, PronunciationResult } from '../types';

export const PRONUNCIATION_PACK = 'pronunciation-en' as const;

export const PRONUNCIATION_FILE_SIZES = {
  'pronunciada-model-q4.onnx': 52323977,
  'pronunciada-en.bin': 9588704,
  'pronunciada-module.wasm': 13202365,
  'pronunciada-en-words.json.gz': 1134347,
  'pronunciada-en-lts.tsv.gz': 88142
} as const;

export type PronunciationCoreFile = keyof typeof PRONUNCIATION_FILE_SIZES;

export const PRONUNCIATION_CORE_FILES: readonly PronunciationCoreFile[] = [
  'pronunciada-model-q4.onnx',
  'pronunciada-en.bin',
  'pronunciada-module.wasm',
  'pronunciada-en-words.json.gz',
  'pronunciada-en-lts.tsv.gz'
];

export const PRONUNCIATION_CORE_BYTES = PRONUNCIATION_CORE_FILES.reduce(
  (sum, name) => sum + PRONUNCIATION_FILE_SIZES[name], 0
);

export type PronunciationStorage = { cache: string } | { origin: string; token: string };

export interface PronunciationWorkerRequest {
  id: number;
  text: string;
  samples: Float32Array;
  storage: PronunciationStorage;
}

export interface PronunciationWorkerResponse {
  id: number;
  progress?: PronunciationProgress;
  result?: PronunciationResult;
  error?: string;
}

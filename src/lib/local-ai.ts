// V3b / V3c public facade: optional local model packs (semantic search, speech-to-text).
//
// PLACEHOLDER written by the coordinator on 2026-12-17 so the UI can be built against the agreed
// contract while Core implements it. Core (Codex) owns this file from now on and replaces the
// bodies; the exported names and signatures are the contract (docs/tasks/core-V3bc.md).
//
// This module is imported by src/lib/index.ts, so it is part of the first-load bundle: keep it a
// thin facade and load transformers.js, onnxruntime and model code with `await import()` inside a
// Web Worker.
import type {
  LessonAsset,
  LocalModelPack,
  LocalModelStatus,
  ModelDownloadSource,
  ModelInstallProgress,
  SemanticIndexStatus,
  TranscribeOptions
} from './types';

const NOT_READY = '本地功能包还在开发中，暂时不能安装。';

const PACKS: Omit<LocalModelStatus, 'state'>[] = [
  { pack: 'embedding', modelId: 'Xenova/multilingual-e5-small', sizeBytes: 118_000_000 },
  { pack: 'asr-base', modelId: 'Xenova/whisper-base', sizeBytes: 80_000_000 },
  { pack: 'asr-small', modelId: 'Xenova/whisper-small', sizeBytes: 250_000_000 }
];

const SOURCE_KEY = 'lo.modelDownloadSource';

/** Status of every pack, in display order: embedding, asr-base, asr-small. */
export async function listLocalModels(): Promise<LocalModelStatus[]> {
  return PACKS.map((p) => ({ ...p, state: 'not-installed' }));
}

/** Downloads a pack from the chosen source. Only ever called from an explicit user click. */
export async function installLocalModel(
  _pack: LocalModelPack,
  _opts?: { signal?: AbortSignal; onProgress?: (p: ModelInstallProgress) => void }
): Promise<LocalModelStatus> {
  throw new Error(NOT_READY);
}

/** Deletes the pack's files. Indexes built with it are kept but unused until reinstalled. */
export async function removeLocalModel(_pack: LocalModelPack): Promise<void> {}

export function getModelDownloadSource(): ModelDownloadSource {
  try {
    return localStorage.getItem(SOURCE_KEY) === 'official' ? 'official' : 'mirror';
  } catch {
    return 'mirror';
  }
}

export function setModelDownloadSource(source: ModelDownloadSource): void {
  try {
    localStorage.setItem(SOURCE_KEY, source);
  } catch {
    // Storage unavailable: keep the default.
  }
}

/** Fires after install, removal, failure or a source change. Returns an unsubscribe function. */
export function onLocalModelsChanged(_cb: () => void): () => void {
  return () => {};
}

export async function getSemanticIndexStatus(): Promise<SemanticIndexStatus> {
  return { available: false, indexed: 0, pending: 0, running: false };
}

/** Re-embeds everything now (the normal path is incremental, during idle time). */
export async function rebuildSemanticIndex(_opts?: { signal?: AbortSignal }): Promise<SemanticIndexStatus> {
  return getSemanticIndexStatus();
}

/** Fires when indexing starts, makes progress or finishes. Returns an unsubscribe function. */
export function onSemanticIndexChanged(_cb: () => void): () => void {
  return () => {};
}

/**
 * Transcribes a lesson's audio asset locally and saves the result as a new 'transcript' asset in
 * the same lesson (text in the `[mm:ss] text` line format, `sourceAssetId` = the recording).
 * Rejects with a Chinese message when no ASR pack is installed, the asset is not audio, the
 * recording already has a local transcript (unless `replace`), or the signal aborts.
 */
export async function transcribeLessonAudio(_assetId: string, _opts?: TranscribeOptions): Promise<LessonAsset> {
  throw new Error(NOT_READY);
}

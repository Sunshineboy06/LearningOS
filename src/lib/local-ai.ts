// V3b / V3c public facade: optional local model packs (semantic search, speech-to-text).
import { modelsChanged, indexChanged } from './local/signals';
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
  TranscribeOptions,
  TranscriptionProgress
} from './types';

const SOURCE_KEY = 'lo.modelDownloadSource';
const VOICE_PACKS = new Set<LocalModelPack>(['tts-std-female', 'tts-std-male', 'tts-natural']);

async function resetVoiceRuntime(clearSelectedVoiceFor?: LocalModelPack): Promise<void> {
  try {
    (await import('./piper')).resetPiper();
  } catch {
    // Worker unavailable; nothing to reset.
  }
  try {
    const {
      PIPER_FEMALE_VOICE_ID,
      PIPER_MALE_VOICE_ID,
      KOKORO_US_FEMALE_VOICE_ID,
      KOKORO_GB_FEMALE_VOICE_ID,
      KOKORO_GB_MALE_VOICE_ID,
      clearWordAudioCache
    } = await import('./tts');
    clearWordAudioCache();
    if (clearSelectedVoiceFor) {
      const affected =
        clearSelectedVoiceFor === 'tts-std-female'
          ? [PIPER_FEMALE_VOICE_ID]
          : clearSelectedVoiceFor === 'tts-std-male'
            ? [PIPER_MALE_VOICE_ID]
            : [KOKORO_US_FEMALE_VOICE_ID, KOKORO_GB_FEMALE_VOICE_ID, KOKORO_GB_MALE_VOICE_ID];
      const stored = localStorage.getItem('lo.voice');
      if (stored && affected.includes(stored)) localStorage.removeItem('lo.voice');
    }
  } catch {
    // Storage unavailable: the worker falls back to browser voices until the next reload.
  }
}

/** Status of every pack, in display order: embedding, asr-base, asr-small, pronunciation-en, tts-std-female, tts-std-male, tts-natural. */
export async function listLocalModels(): Promise<LocalModelStatus[]> {
  return (await import('./local/packs')).list();
}

/** Downloads a pack from the chosen source. Only ever called from an explicit user click. */
export async function installLocalModel(
  _pack: LocalModelPack,
  _opts?: { signal?: AbortSignal; onProgress?: (p: ModelInstallProgress) => void }
): Promise<LocalModelStatus> {
  const result = await (await import('./local/packs')).install(_pack, getModelDownloadSource(), _opts);
  if (VOICE_PACKS.has(_pack)) await resetVoiceRuntime();
  if (_pack === 'embedding') await (await import('./local/semantic')).refresh();
  return result;
}

/** Deletes the pack's files. Indexes built with it are kept but unused until reinstalled. */
export async function removeLocalModel(_pack: LocalModelPack): Promise<void> {
  if (_pack === 'pronunciation-en') (await import('./pronunciation')).releasePronunciation();
  await (await import('./local/packs')).remove(_pack);
  if (VOICE_PACKS.has(_pack)) await resetVoiceRuntime(_pack);
  if (_pack === 'embedding') await (await import('./local/semantic')).refresh();
}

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
  modelsChanged.emit();
}

/** Fires after install, removal, failure or a source change. Returns an unsubscribe function. */
export function onLocalModelsChanged(_cb: () => void): () => void {
  return modelsChanged.subscribe(_cb);
}

export async function getSemanticIndexStatus(): Promise<SemanticIndexStatus> {
  return (await import('./local/semantic')).getStatus();
}

/** Re-embeds everything now (the normal path is incremental, during idle time). */
export async function rebuildSemanticIndex(_opts?: { signal?: AbortSignal }): Promise<SemanticIndexStatus> {
  return (await import('./local/semantic')).rebuild(_opts?.signal);
}

/** Fires when indexing starts, makes progress or finishes. Returns an unsubscribe function. */
export function onSemanticIndexChanged(_cb: () => void): () => void {
  return indexChanged.subscribe(_cb);
}

/**
 * Transcribes a lesson's audio asset locally and saves the result as a new 'transcript' asset in
 * the same lesson (text in the `[mm:ss] text` line format, `sourceAssetId` = the recording).
 * Rejects with a Chinese message when no ASR pack is installed, the asset is not audio, the
 * recording already has a local transcript (unless `replace`), or the signal aborts.
 */
export async function transcribeLessonAudio(_assetId: string, _opts?: TranscribeOptions): Promise<LessonAsset> {
  return (await import('./local/transcription')).transcribeLessonAudio(_assetId,_opts);
}

/**
 * Starts loading the installed speech pack into the inference worker ahead of the next recording
 * (for example while the microphone is opening). Resolves to false when no ASR pack is installed.
 */
export async function warmLocalSpeech(): Promise<boolean> {
  try {
    const installed = (await (await import('./local/packs')).list())
      .filter((p) => p.state === 'installed').map((p) => p.pack);
    const pack = installed.includes('asr-small') ? 'asr-small' : installed.includes('asr-base') ? 'asr-base' : null;
    if (!pack) return false;
    return await (await import('./local/runner')).warm(pack);
  } catch {
    return false;
  }
}

/**
 * Transcribes a short audio clip (e.g. microphone dictation) locally with the installed ASR pack
 * and returns plain text without timestamps. Nothing is saved to the database or uploaded; with
 * `proofread`, the recognized text is optionally corrected by the configured AI.
 */
export async function transcribeAudioBlob(
  blob: Blob,
  opts?: {
    language?: TranscribeOptions['language'];
    signal?: AbortSignal;
    onProgress?: (p: TranscriptionProgress) => void;
    proofread?: boolean;
  }
): Promise<string> {
  return (await import('./local/transcription')).transcribeAudioBlob(blob, opts);
}

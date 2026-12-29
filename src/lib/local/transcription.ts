import { db } from '../db';
import { lessonsChanged, trashChanged } from '../events';
import { getLessonAssetBlob } from '../lessons-store';
import { request } from '../storage/api';
import { active, sha256Hex } from '../study-utils';
import { DEFAULT_TRASH_RETENTION_DAYS } from '../trash';
import type { LessonAsset, TranscribeOptions, TranscriptionProgress } from '../types';
import { checkDuration, decodedSource, nativeDecode, transcribe, wavSource } from './audio';
import { list, service } from './packs';
import { beginSpeechJob, endSpeechJob } from './runner';

const ASR_PACK = 'asr-sensevoice' as const;
const CHUNK_TIMEOUT_MS = 180_000;
const busy = new Set<string>();
const duplicate = '这段录音已有本地转写，请确认替换后再试。';
const abort = () => new DOMException('已取消转写', 'AbortError');

function previous(audio: LessonAsset) {
  return db.lessonAssets.where('lessonId').equals(audio.lessonId)
    .and((a) => active(a) && a.kind === 'transcript' && a.sourceAssetId === audio.id).first();
}

export function float32ToInt16Le(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(i * 2, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
  }
  return bytes;
}

function requestSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(CHUNK_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function warmSenseVoice(signal?: AbortSignal): Promise<boolean> {
  if (!service()) return false;
  try {
    const installed = (await list()).some((p) => p.pack === ASR_PACK && p.state === 'installed');
    if (!installed) return false;
    await request('/asr/sensevoice/warm', {
      method: 'POST',
      signal: requestSignal(signal)
    });
    return true;
  } catch {
    return false;
  }
}

async function recognizeChunk(
  samples: Float32Array,
  language: string | undefined,
  signal?: AbortSignal
): Promise<string> {
  if (signal?.aborted) throw abort();
  const pcm = float32ToInt16Le(samples);
  const query = new URLSearchParams({
    language: language || 'auto',
    itn: '1'
  });
  let res: Response;
  try {
    res = await request('/asr/sensevoice/transcribe?' + query.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: pcm.buffer as ArrayBuffer,
      signal: requestSignal(signal)
    });
  } catch (e) {
    if (signal?.aborted) throw abort();
    throw e;
  }
  if (signal?.aborted) throw abort();
  const data = (await res.json()) as { text?: string };
  return typeof data?.text === 'string' ? data.text : '';
}

async function save(audio: LessonAsset, text: string, original?: LessonAsset, signal?: AbortSignal) {
  const blob = new TextEncoder().encode(text).buffer;
  const sha256 = await sha256Hex(blob);
  const now = Date.now();
  const asset: LessonAsset = {
    id: crypto.randomUUID(),
    kind: 'transcript',
    name: audio.name + ' · 本地转写',
    lessonId: audio.lessonId,
    spaceId: audio.spaceId,
    mime: 'text/plain',
    size: blob.byteLength,
    sha256,
    text,
    sourceAssetId: audio.id,
    verified: false,
    processState: 'done',
    createdAt: now,
    updatedAt: now
  };
  let stop: (() => void) | undefined;
  try {
    await db.transaction('rw', [db.lessons, db.objects, db.lessonAssets, db.trashItems], async (tx) => {
      signal?.throwIfAborted();
      stop = () => tx.abort();
      signal?.addEventListener('abort', stop, { once: true });
      const current = await db.lessonAssets.get(audio.id);
      if (!active(current) || current.sha256 !== audio.sha256 || !active(await db.lessons.get(audio.lessonId))) {
        throw new Error('录音已变更或课堂已删除。');
      }
      const existing = await previous(audio);
      if (existing?.id !== original?.id || existing?.updatedAt !== original?.updatedAt) {
        throw new Error('原转写在处理期间有变更，请重新确认。');
      }
      if (existing) {
        await db.lessonAssets.update(existing.id, { deletedAt: now, updatedAt: now });
        await db.trashItems.add({
          id: 'transcript:' + existing.id,
          entityType: 'lesson',
          entityId: existing.id,
          spaceId: audio.spaceId,
          title: existing.name,
          deletedAt: now,
          expiresAt: now + DEFAULT_TRASH_RETENTION_DAYS * 86400000
        });
      }
      const refCount = await db.lessonAssets.where('sha256').equals(sha256).count() + 1;
      await db.objects.put({ sha256, blob, size: blob.byteLength, mime: asset.mime, refCount });
      await db.lessonAssets.add(asset);
      await db.lessonAssets.update(audio.id, { processState: 'done', processError: undefined, updatedAt: now });
      await db.lessons.update(audio.lessonId, { updatedAt: now });
    });
  } finally {
    if (stop) signal?.removeEventListener('abort', stop);
  }
  if (original) trashChanged.emit();
  return asset;
}

// Check compressed media duration before allocating a decoded buffer. WAV is also checked
// from its header. Unsupported metadata falls back to a decoded length check.
async function checkMetadata(blob: Blob, signal?: AbortSignal) {
  if (typeof Audio === 'undefined' || /wav/i.test(blob.type)) return;
  const audio = new Audio();
  const url = URL.createObjectURL(blob);
  const stop = () => audio.dispatchEvent(new Event('error'));
  try {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(stop, 5000);
      audio.onloadedmetadata = audio.onerror = () => { clearTimeout(timer); resolve(); };
      signal?.addEventListener('abort', stop, { once: true });
      audio.preload = 'metadata';
      audio.src = url;
    });
    signal?.throwIfAborted();
    if (Number.isFinite(audio.duration) && audio.duration > 0) checkDuration(audio.duration);
  } finally {
    signal?.removeEventListener('abort', stop);
    audio.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

async function openAudioSource(blob: Blob, signal?: AbortSignal) {
  const wav = await wavSource(blob);
  if (wav) return wav;
  signal?.throwIfAborted();
  try {
    return decodedSource(await nativeDecode(blob));
  } catch (e) {
    if (e instanceof Error && e.message.includes('2 小时')) throw e;
    throw new Error('无法解码录音，请检查文件格式。');
  }
}

async function ensureReady(signal?: AbortSignal) {
  if (!service()) {
    throw new Error('本地语音转写仅支持桌面版，请在桌面端使用。');
  }
  const installed = (await list()).some((p) => p.pack === ASR_PACK && p.state === 'installed');
  if (!installed) {
    throw new Error('请先在设置 › 数据 › 本地功能包 安装 SenseVoiceSmall 语音转写功能包。');
  }
  signal?.throwIfAborted();
}

async function runTranscription(
  blob: Blob,
  language: TranscribeOptions['language'],
  signal?: AbortSignal,
  onProgress?: (p: TranscriptionProgress) => void
): Promise<{ text: string; total: number }> {
  beginSpeechJob();
  try {
    onProgress?.({ stage: 'loading-model', done: 0, total: 0 });
    try {
      await request('/asr/sensevoice/warm', { method: 'POST', signal: requestSignal(signal) });
    } catch (e) {
      if (signal?.aborted) throw abort();
      throw e;
    }
    signal?.throwIfAborted();
    onProgress?.({ stage: 'decoding', done: 0, total: 0 });
    const source = await openAudioSource(blob, signal);
    signal?.throwIfAborted();
    let total = source.seconds;
    const text = await transcribe(
      source,
      language ?? 'auto',
      (pcm, opts) => recognizeChunk(pcm, opts.language, signal),
      (done, all) => {
        total = all;
        onProgress?.({ stage: 'transcribing', done, total: all });
      }
    );
    signal?.throwIfAborted();
    return { text, total };
  } finally {
    endSpeechJob();
  }
}

export async function transcribeAudioBlob(
  blob: Blob,
  opts: {
    language?: TranscribeOptions['language'];
    signal?: AbortSignal;
    onProgress?: (p: TranscriptionProgress) => void;
    proofread?: boolean;
  } = {}
): Promise<string> {
  const { signal, onProgress } = opts;
  if (signal?.aborted) throw abort();
  await ensureReady(signal);
  if (!blob.size) throw new Error('没有录到声音，请重试。');
  const { text, total } = await runTranscription(blob, opts.language ?? 'auto', signal, onProgress);
  const plain = text
    .split('\n')
    .map((line) => line.replace(/^\[\d{2}:\d{2}\]\s*/, '').trim())
    .filter(Boolean)
    .join(' ');
  if (!plain) throw new Error('没有识别到语音，请靠近麦克风再试一次。');
  let result = plain;
  if (opts.proofread) {
    const { proofreadDictation } = await import('../dictation-proofread');
    const polished = await proofreadDictation(result, { language: opts.language, signal });
    signal?.throwIfAborted();
    if (polished.text) result = polished.text.trim();
  }
  onProgress?.({ stage: 'saving', done: total, total });
  return result;
}

export async function transcribeLessonAudio(id: string, opts: TranscribeOptions = {}) {
  if (navigator.locks) {
    return navigator.locks.request('lo-asr-' + id, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error('这段录音正在处理。');
      return processAudio(id, opts);
    });
  }
  return processAudio(id, opts);
}

async function processAudio(id: string, opts: TranscribeOptions) {
  const { signal, onProgress } = opts;
  if (signal?.aborted) throw abort();
  const audio = await db.lessonAssets.get(id);
  if (!active(audio) || audio.kind !== 'audio') throw new Error('仅支持课堂录音素材。');
  const original = await previous(audio);
  if (original && !opts.replace) throw new Error(duplicate);
  await ensureReady(signal);
  if (busy.has(id)) throw new Error('这段录音正在处理。');
  if (signal?.aborted) throw abort();
  busy.add(id);
  try {
    await db.lessonAssets.update(id, { processState: 'processing', processError: undefined, updatedAt: Date.now() });
    lessonsChanged.emit();
    signal?.throwIfAborted();
    const blob = await getLessonAssetBlob(id);
    if (!blob) throw new Error('缺少录音原件。');
    await checkMetadata(blob, signal);
    signal?.throwIfAborted();
    const { text, total } = await runTranscription(blob, opts.language ?? 'auto', signal, onProgress);
    signal?.throwIfAborted();
    onProgress?.({ stage: 'saving', done: total, total });
    signal?.throwIfAborted();
    return await save(audio, text, original, signal);
  } catch (e) {
    const canceled = signal?.aborted || (e instanceof Error && e.name === 'AbortError');
    const message = e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
      ? e.message
      : '本地转写失败，请检查录音与模型。';
    await db.lessonAssets.update(id, {
      updatedAt: Date.now(),
      ...(canceled
        ? { processState: audio.processState === 'processing' ? 'none' : audio.processState, processError: audio.processError }
        : { processState: 'failed', processError: message })
    });
    if (canceled) throw abort();
    throw new Error(message);
  } finally {
    busy.delete(id);
    lessonsChanged.emit();
  }
}

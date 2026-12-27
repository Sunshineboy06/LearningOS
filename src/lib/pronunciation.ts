// Public pronunciation scoring facade. Decodes audio on the main thread, then runs Pronunciada
// in a dedicated worker created only on demand. releasePronunciation() terminates that worker.
import { desktopServiceOrigin } from './desktop-env';
import { RATE } from './local/audio';
import { cacheName, list, service } from './local/packs';
import { PRONUNCIATION_PACK, type PronunciationStorage, type PronunciationWorkerRequest, type PronunciationWorkerResponse } from './pronunciation/protocol';
import { token } from './storage/api';
import type { PronunciationProgress, PronunciationResult } from './types';

const MIN_SECONDS = 0.25;
const MAX_SECONDS = 120;

const abortError = () => new DOMException('已取消', 'AbortError');

/** Decode a recording to mono 16 kHz Float32 samples and apply basic duration/silence checks. */
export async function decodePronunciationAudio(audio: Blob): Promise<Float32Array> {
  if (!audio || !(audio.size > 0)) throw new Error('没有录到声音，请重试');
  if (typeof OfflineAudioContext === 'undefined') throw new Error('无法解码录音，请检查文件格式');
  let buffer: AudioBuffer;
  try {
    const context = new OfflineAudioContext(1, 1, RATE);
    buffer = await context.decodeAudioData(await audio.arrayBuffer());
  } catch {
    throw new Error('无法解码录音，请检查文件格式');
  }
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
  const frames = channels[0]?.length ?? 0;
  if (!channels.length || frames <= 0) throw new Error('无法解码录音，请检查文件格式');
  const seconds = Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : frames / RATE;
  if (seconds < MIN_SECONDS) throw new Error('录音太短，请至少说满 0.25 秒');
  if (seconds > MAX_SECONDS) throw new Error('单次评测音频过长，请分段录制');
  const mono = new Float32Array(frames);
  if (channels.length === 1) {
    mono.set(channels[0]);
  } else {
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (const channel of channels) sum += channel[i] ?? 0;
      mono[i] = sum / channels.length;
    }
  }
  let audible = false;
  for (let i = 0; i < mono.length; i++) {
    if (Math.abs(mono[i]) > 0.0001) { audible = true; break; }
  }
  if (!audible) throw new Error('没有录到清晰的声音');
  return mono;
}

interface Job {
  id: number;
  text: string;
  samples: Float32Array;
  durationSec: number;
  signal?: AbortSignal;
  onProgress?: (progress: PronunciationProgress) => void;
  resolve: (result: PronunciationResult) => void;
  reject: (error: unknown) => void;
  done: boolean;
  abortHandler?: () => void;
}

let worker: Worker | undefined;
let current: Job | undefined;
const pending: Job[] = [];
let nextId = 1;

function pronunciationStorage(): PronunciationStorage {
  return service()
    ? { origin: desktopServiceOrigin(), token: token() ?? '' }
    : { cache: cacheName(PRONUNCIATION_PACK) };
}

function finishJob(job: Job, error?: unknown, result?: PronunciationResult): void {
  if (job.done) return;
  job.done = true;
  if (job.abortHandler && job.signal) job.signal.removeEventListener('abort', job.abortHandler);
  if (error !== undefined) job.reject(error);
  else job.resolve(result!);
}

function terminateWorker(): void {
  if (!worker) return;
  const active = worker;
  worker = undefined;
  active.onmessage = null;
  active.onerror = null;
  try {
    active.terminate();
  } catch {
    // Terminating an already dead worker is harmless.
  }
}

function ensureWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./local/pronunciation.worker.ts', import.meta.url), { type: 'module' });
  }
  return worker;
}

function handleMessage(job: Job, data: PronunciationWorkerResponse): void {
  if (job.done || !data || data.id !== job.id) return;
  if (data.progress) {
    try {
      job.onProgress?.(data.progress);
    } catch {
      // UI callbacks must not break the queue.
    }
    return;
  }
  if (data.error) {
    finishJob(job, new Error(String(data.error)));
    current = undefined;
    startNext();
    return;
  }
  if (data.result) {
    const result: PronunciationResult = { ...data.result, durationSec: job.durationSec };
    finishJob(job, undefined, result);
    current = undefined;
    startNext();
  }
}

function startNext(): void {
  if (current) return;
  const job = pending.shift();
  if (!job) return;
  if (job.done) { startNext(); return; }
  if (job.signal?.aborted) { finishJob(job, abortError()); startNext(); return; }
  current = job;
  let active: Worker;
  try {
    active = ensureWorker();
  } catch {
    current = undefined;
    finishJob(job, new Error('无法启动英语发音评分，请检查本地功能包是否完整'));
    startNext();
    return;
  }
  active.onmessage = (event: MessageEvent) => handleMessage(job, event.data as PronunciationWorkerResponse);
  active.onerror = () => {
    if (current !== job) return;
    terminateWorker();
    current = undefined;
    finishJob(job, new Error('无法启动英语发音评分，请检查本地功能包是否完整'));
    startNext();
  };
  try {
    const request: PronunciationWorkerRequest = {
      id: job.id,
      text: job.text,
      samples: job.samples,
      storage: pronunciationStorage()
    };
    active.postMessage(request, [job.samples.buffer]);
  } catch {
    terminateWorker();
    current = undefined;
    finishJob(job, new Error('无法启动英语发音评分，请检查本地功能包是否完整'));
    startNext();
  }
}

function enqueue(job: Job): void {
  job.abortHandler = () => {
    if (job.done) return;
    if (current === job) {
      terminateWorker();
      current = undefined;
      finishJob(job, abortError());
      startNext();
    } else {
      const index = pending.indexOf(job);
      if (index >= 0) pending.splice(index, 1);
      finishJob(job, abortError());
    }
  };
  job.signal?.addEventListener('abort', job.abortHandler, { once: true });
  pending.push(job);
  startNext();
}

/**
 * Scores a recording against English text using the installed pronunciation-en pack.
 * Requests are queued and run one at a time in a single dedicated worker; playback/recording is
 * never started here. Call releasePronunciation() when leaving the workbench to free memory.
 */
export async function scorePronunciation(
  audio: Blob,
  text: string,
  opts: { signal?: AbortSignal; onProgress?: (p: PronunciationProgress) => void } = {}
): Promise<PronunciationResult> {
  const { signal, onProgress } = opts;
  if (signal?.aborted) throw abortError();
  const installed = (await list()).find((pack) => pack.pack === PRONUNCIATION_PACK);
  if (!installed || installed.state !== 'installed') {
    throw new Error('请先在 设置 › AI 与模型 › 本地功能包 安装英语发音评分包');
  }
  const cleanText = typeof text === 'string' ? text.trim() : '';
  if (!cleanText) throw new Error('请输入要评测的英文文本');
  if (!audio || !(audio.size > 0)) throw new Error('没有录到声音，请重试');
  if (signal?.aborted) throw abortError();
  onProgress?.({ stage: 'decoding' });
  const samples = await decodePronunciationAudio(audio);
  if (signal?.aborted) throw abortError();
  const durationSec = samples.length / RATE;
  return new Promise<PronunciationResult>((resolve, reject) => {
    enqueue({
      id: nextId++,
      text: cleanText,
      samples,
      durationSec,
      signal,
      onProgress,
      resolve,
      reject,
      done: false
    });
  });
}

/** Terminates the dedicated worker and rejects any queued scoring requests. */
export function releasePronunciation(): void {
  terminateWorker();
  if (current) {
    const job = current;
    current = undefined;
    finishJob(job, abortError());
  }
  for (const job of pending.splice(0)) finishJob(job, abortError());
}

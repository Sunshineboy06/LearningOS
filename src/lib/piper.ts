/**
 * Offline Piper English TTS bridge.
 * The worker (public/tts/piper-worker.js) owns the ONNX session and phonemizer; this module
 * keeps a single worker for the active voice, serializes requests, and exposes a tiny promise API.
 * LJSpeech is bundled in every build; Joe and other packs are read through the local data service
 * when bundled files are absent. Only one voice engine is kept in memory at a time; switching
 * voices terminates the old worker so we never retain two ONNX sessions.
 */
import { desktopServiceOrigin, getDesktopConfig, isDesktopDevOrigin, isDesktopShell } from './desktop-env';
import { token } from './storage/api';

export type PiperVoice = 'tts-std-female' | 'tts-std-male';

export interface PiperAudio {
  wav: ArrayBuffer;
  duration: number;
}

interface Pending {
  resolve: (value: PiperAudio) => void;
  reject: (reason: Error) => void;
  voice: PiperVoice;
}

const MISSING_VOICE_RE = /未安装|未找到|内置语音文件|需要在桌面版|没有可用语音|HTTP\s*404|not found/i;
/** Release the WASM/ONNX worker after this long without TTS activity so idle memory stays low. */
const IDLE_RELEASE_MS = 45_000;

let worker: Worker | null = null;
let workerVoice: PiperVoice | null = null;
let requestSeq = 0;
let failed = false;
let prewarmed: PiperVoice | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const unavailable = new Set<PiperVoice>();
const pending = new Map<number, Pending>();

function clearIdleTimer(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function releaseIdleWorker(): void {
  idleTimer = null;
  if (pending.size > 0 || !worker) return;
  teardownWorker();
}

function scheduleIdleRelease(): void {
  clearIdleTimer();
  if (!worker || pending.size > 0) return;
  idleTimer = setTimeout(releaseIdleWorker, IDLE_RELEASE_MS);
}

export function piperSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof Audio !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    typeof fetch === 'function'
  );
}

export function piperUsable(): boolean {
  return piperSupported() && !failed;
}

/** Drops the worker and all cached failures so a newly installed pack works without a reload. */
export function resetPiper(): void {
  failed = false;
  unavailable.clear();
  prewarmed = null;
  clearIdleTimer();
  const current = worker;
  worker = null;
  workerVoice = null;
  if (current) {
    try {
      current.terminate();
    } catch {
      // ignore
    }
  }
  rejectPending('Piper reset');
}

function workerUrl(): string {
  return new URL('tts/piper-worker.js', document.baseURI).href;
}

function rejectPending(message: string) {
  for (const item of pending.values()) item.reject(new Error(message));
  pending.clear();
}

function teardownWorker(target?: Worker | null) {
  if (target && target !== worker) {
    try {
      target.terminate();
    } catch {
      // ignore
    }
    return;
  }
  clearIdleTimer();
  const current = worker;
  worker = null;
  workerVoice = null;
  prewarmed = null;
  if (current) {
    try {
      current.terminate();
    } catch {
      // ignore
    }
  }
  rejectPending('Piper worker stopped');
}

async function piperStorage(): Promise<{ origin: string; token: string } | undefined> {
  if (!isDesktopShell()) return undefined;
  await getDesktopConfig();
  const origin = desktopServiceOrigin();
  const base = origin || (isDesktopDevOrigin() ? '' : null);
  const key = token();
  if (base === null || !key) return undefined;
  return { origin: base, token: key };
}

function ensureWorker(voice: PiperVoice): Worker {
  clearIdleTimer();
  if (worker && workerVoice === voice) return worker;
  if (worker) teardownWorker();
  const created = new Worker(workerUrl());
  worker = created;
  workerVoice = voice;
  prewarmed = null;
  created.onerror = (event) => {
    if (worker !== created) return;
    failed = true;
    worker = null;
    workerVoice = null;
    prewarmed = null;
    rejectPending(event.message || 'Piper worker failed');
    try {
      created.terminate();
    } catch {
      // ignore
    }
  };
  created.onmessage = (event: MessageEvent) => {
    const msg = event.data || {};
    if (msg.type === 'result' && typeof msg.id === 'number') {
      const item = pending.get(msg.id);
      if (!item) return;
      pending.delete(msg.id);
      item.resolve({ wav: msg.wav as ArrayBuffer, duration: Number(msg.duration) || 0 });
      scheduleIdleRelease();
      return;
    }
    if (msg.type === 'error' && typeof msg.id === 'number') {
      const item = pending.get(msg.id);
      if (!item) return;
      pending.delete(msg.id);
      const message = String(msg.error || 'Piper synthesis failed');
      if (MISSING_VOICE_RE.test(message)) {
        unavailable.add(item.voice);
        if (worker === created) teardownWorker(created);
      } else {
        scheduleIdleRelease();
      }
      item.reject(new Error(message));
      return;
    }
    if (msg.type === 'prewarmed') {
      if (worker !== created) return;
      if (!msg.ok) {
        const message = String(msg.error || '');
        if (workerVoice && MISSING_VOICE_RE.test(message)) unavailable.add(workerVoice);
        // Never keep a worker (and its WASM/ORT memory) alive after a failed prewarm; a later
        // pack install calls resetPiper() so reading can start without restarting the app.
        teardownWorker(created);
      } else if (workerVoice) {
        prewarmed = workerVoice;
        scheduleIdleRelease();
      }
    }
  };
  return created;
}

export function prewarmPiper(voice: PiperVoice = 'tts-std-female'): void {
  if (!piperUsable() || unavailable.has(voice)) return;
  if (prewarmed === voice && worker && workerVoice === voice) return;
  if (worker && workerVoice !== voice) teardownWorker();
  void piperStorage().then((storage) => {
    if (!piperUsable() || unavailable.has(voice)) return;
    try {
      const created = ensureWorker(voice);
      created.postMessage({ type: 'prewarm', voice, storage });
    } catch {
      failed = true;
    }
  }).catch(() => {
    // Desktop storage unavailable; reading can still retry on a later user gesture.
  });
}

export function synthesizePiper(text: string, rate: number, voice: PiperVoice = 'tts-std-female'): Promise<PiperAudio> {
  if (!piperUsable()) return Promise.reject(new Error('Piper unavailable'));
  if (unavailable.has(voice)) return Promise.reject(new Error('Piper voice unavailable'));
  clearIdleTimer();
  return new Promise<PiperAudio>((resolve, reject) => {
    void piperStorage().then((storage) => {
      if (!piperUsable()) {
        reject(new Error('Piper unavailable'));
        return;
      }
      let id = 0;
      try {
        // Switching voice stops the previous worker before this request is registered, so a
        // voice change does not reject the request that triggered it.
        const created = ensureWorker(voice);
        id = ++requestSeq;
        pending.set(id, { resolve, reject, voice });
        created.postMessage({ type: 'synthesize', id, text, rate, voice, storage });
      } catch (err) {
        if (id) pending.delete(id);
        scheduleIdleRelease();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }).catch((err) => {
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  });
}

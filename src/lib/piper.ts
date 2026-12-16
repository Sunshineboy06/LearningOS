/**
 * Offline Piper English TTS bridge.
 * The worker (public/tts/piper-worker.js) owns the ONNX session and phonemizer; this module
 * keeps one worker per page, serializes requests, and exposes a tiny promise API.
 */

export interface PiperAudio {
  wav: ArrayBuffer;
  duration: number;
}

interface Pending {
  resolve: (value: PiperAudio) => void;
  reject: (reason: Error) => void;
}

let worker: Worker | null = null;
let requestSeq = 0;
let failed = false;
let prewarmed = false;
const pending = new Map<number, Pending>();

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

export function disablePiper(): void {
  failed = true;
  if (worker) {
    worker.terminate();
    worker = null;
  }
  for (const item of pending.values()) item.reject(new Error('Piper disabled'));
  pending.clear();
  prewarmed = false;
}

function workerUrl(): string {
  return new URL('tts/piper-worker.js', document.baseURI).href;
}

function rejectPending(message: string) {
  for (const item of pending.values()) item.reject(new Error(message));
  pending.clear();
}

function ensureWorker(): Worker {
  if (worker) return worker;
  const created = new Worker(workerUrl());
  created.onerror = (event) => {
    failed = true;
    rejectPending(event.message || 'Piper worker failed');
    created.terminate();
    if (worker === created) worker = null;
  };
  created.onmessage = (event: MessageEvent) => {
    const msg = event.data || {};
    if (msg.type === 'result' && typeof msg.id === 'number') {
      const item = pending.get(msg.id);
      if (!item) return;
      pending.delete(msg.id);
      item.resolve({ wav: msg.wav as ArrayBuffer, duration: Number(msg.duration) || 0 });
      return;
    }
    if (msg.type === 'error' && typeof msg.id === 'number') {
      const item = pending.get(msg.id);
      if (!item) return;
      pending.delete(msg.id);
      item.reject(new Error(String(msg.error || 'Piper synthesis failed')));
      return;
    }
    if (msg.type === 'prewarmed') {
      prewarmed = false;
      if (!msg.ok) {
        // Missing/corrupt local assets: fall back to browser voices for this session.
        failed = true;
      }
    }
  };
  worker = created;
  return created;
}

export function prewarmPiper(): void {
  if (!piperUsable() || prewarmed) return;
  prewarmed = true;
  try {
    ensureWorker().postMessage({ type: 'prewarm' });
  } catch {
    prewarmed = false;
    failed = true;
  }
}

export function synthesizePiper(text: string, rate: number): Promise<PiperAudio> {
  if (!piperUsable()) return Promise.reject(new Error('Piper unavailable'));
  return new Promise<PiperAudio>((resolve, reject) => {
    const id = ++requestSeq;
    pending.set(id, { resolve, reject });
    try {
      ensureWorker().postMessage({ type: 'synthesize', id, text, rate });
    } catch (err) {
      pending.delete(id);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

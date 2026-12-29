import { db, storeBinary, type StoredBinary } from '../db';
import { sha256Hex } from '../study-utils';
import { api, request } from './api';
import { mute } from './outbox';
import type { MigrationReport } from '../types';

export interface BinaryTransferProgress {
  loadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  elapsedMs: number;
}

export interface BinaryDownloadOptions {
  signal?: AbortSignal;
  onProgress?: (p: BinaryTransferProgress) => void;
  inactivityTimeoutMs?: number;
  maxRetries?: number;
  /** Minimum object size to activate parallel HTTP Range chunking (default 8 MB). */
  parallelThresholdBytes?: number;
  /** Number of concurrent Range workers for large files (default 3). */
  parallelConcurrency?: number;
  /** Size of each Range chunk (default 4 MB). */
  chunkSizeBytes?: number;
}

export const PARALLEL_RANGE_THRESHOLD_BYTES = 8 * 1024 * 1024;
export const PARALLEL_RANGE_CONCURRENCY = 3;
export const PARALLEL_RANGE_CHUNK_BYTES = 4 * 1024 * 1024;

export function binaryField(tbl: string) {
  return tbl === 'objects' ? 'blob' : tbl === 'materialBlobs' ? 'data' : undefined;
}
export async function digest(value: ArrayBuffer | Blob) {
  return sha256Hex(value instanceof Blob ? await value.arrayBuffer() : value);
}

function parseContentRangeTotal(header: string | null): number {
  if (!header) return 0;
  const m = header.match(/\/(\d+)$/);
  return m ? Number(m[1]) : 0;
}

async function fetchRangeIntoBuffer(
  sha: string,
  start: number,
  end: number,
  target: Uint8Array,
  opts: {
    externalSignal?: AbortSignal;
    inactivityTimeoutMs: number;
    maxRetries: number;
    onChunkBytes: (delta: number) => void;
  }
): Promise<void> {
  let cursor = start;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    opts.externalSignal?.throwIfAborted();
    const ctrl = new AbortController();
    const onExternalAbort = () => ctrl.abort(opts.externalSignal?.reason);
    opts.externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(
        () => ctrl.abort(new DOMException('传输空闲超时', 'TimeoutError')),
        opts.inactivityTimeoutMs
      );
    };
    resetIdleTimer();

    try {
      const res = await request('/objects/' + sha, {
        cache: 'no-store',
        headers: { Range: `bytes=${cursor}-${end}` },
        signal: ctrl.signal
      });
      resetIdleTimer();
      if (res.status !== 206) {
        throw new Error('服务端未返回分段数据');
      }
      const reader = res.body?.getReader();
      if (!reader) {
        const buf = new Uint8Array(await res.arrayBuffer());
        resetIdleTimer();
        const writable = Math.min(buf.byteLength, end - cursor + 1);
        target.set(buf.subarray(0, writable), cursor);
        cursor += writable;
        opts.onChunkBytes(writable);
      } else {
        while (true) {
          const { done, value } = await reader.read();
          resetIdleTimer();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          const remaining = end - cursor + 1;
          if (remaining <= 0) break;
          const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
          target.set(slice, cursor);
          cursor += slice.byteLength;
          opts.onChunkBytes(slice.byteLength);
        }
      }
      if (cursor > end) return;
      throw new Error(`分段传输中断（${cursor - start}/${end - start + 1} 字节）`);
    } catch (err) {
      if (opts.externalSignal?.aborted) throw err;
      if (attempt >= opts.maxRetries) throw err;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
      opts.externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Streaming object download with:
 * - Zero-copy preallocation + 3-way parallel HTTP Range chunking for large files (>= 8 MB)
 *   to bypass single-connection campus/5G QoS caps without extra traffic overhead;
 * - 45s inactivity timeout (never aborts while bytes are actively arriving);
 * - Automatic Range resume on transient drops + strict SHA-256 verification.
 */
export async function download(
  sha: string,
  signalOrOpts?: AbortSignal | BinaryDownloadOptions
): Promise<ArrayBuffer> {
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('附件引用无效');
  const opts: BinaryDownloadOptions =
    signalOrOpts && typeof (signalOrOpts as AbortSignal).aborted === 'boolean'
      ? { signal: signalOrOpts as AbortSignal }
      : (signalOrOpts as BinaryDownloadOptions | undefined) ?? {};

  const externalSignal = opts.signal;
  const onProgress = opts.onProgress;
  const inactivityTimeoutMs = opts.inactivityTimeoutMs ?? 45_000;
  const maxRetries = opts.maxRetries ?? 3;
  const parallelThreshold = opts.parallelThresholdBytes ?? PARALLEL_RANGE_THRESHOLD_BYTES;
  const concurrency = Math.max(1, Math.min(4, opts.parallelConcurrency ?? PARALLEL_RANGE_CONCURRENCY));
  const chunkSize = Math.max(64 * 1024, opts.chunkSizeBytes ?? PARALLEL_RANGE_CHUNK_BYTES);

  const startedAt = Date.now();
  let totalBytes = 0;
  let loadedBytes = 0;
  let lastEmitAt = 0;
  let lastSampleAt = startedAt;
  let lastSampleBytes = 0;
  let smoothedSpeed = 0;

  const emitProgress = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmitAt < 200) return;
    const dt = Math.max(0.05, (now - lastSampleAt) / 1000);
    const instant = (loadedBytes - lastSampleBytes) / dt;
    smoothedSpeed = smoothedSpeed > 0 ? smoothedSpeed * 0.55 + instant * 0.45 : instant;
    lastEmitAt = now;
    lastSampleAt = now;
    lastSampleBytes = loadedBytes;
    onProgress({
      loadedBytes,
      totalBytes,
      speedBytesPerSec: Math.max(0, smoothedSpeed),
      elapsedMs: Math.max(1, now - startedAt)
    });
  };

  // Probe Range support with a 1-byte request for parallel-eligible downloads
  if (concurrency > 1 && parallelThreshold > 0) {
    try {
      externalSignal?.throwIfAborted();
      const probeRes = await request('/objects/' + sha, {
        cache: 'no-store',
        headers: { Range: 'bytes=0-0' },
        signal: externalSignal
      });
      if (probeRes.status === 206) {
        const probedTotal = parseContentRangeTotal(probeRes.headers.get('content-range'));
        const firstByte = new Uint8Array(await probeRes.arrayBuffer());
        if (probedTotal >= parallelThreshold && firstByte.byteLength === 1) {
          totalBytes = probedTotal;
          const target = new Uint8Array(totalBytes);
          target[0] = firstByte[0];
          loadedBytes = 1;
          emitProgress(true);

          const chunks: Array<{ start: number; end: number }> = [];
          for (let pos = 1; pos < totalBytes; pos += chunkSize) {
            chunks.push({ start: pos, end: Math.min(totalBytes - 1, pos + chunkSize - 1) });
          }

          let nextIndex = 0;
          const workerCount = Math.min(concurrency, chunks.length);
          const workers = Array.from({ length: workerCount }, async () => {
            while (true) {
              const idx = nextIndex++;
              if (idx >= chunks.length) break;
              const { start, end } = chunks[idx];
              await fetchRangeIntoBuffer(sha, start, end, target, {
                externalSignal,
                inactivityTimeoutMs,
                maxRetries,
                onChunkBytes: (delta) => {
                  loadedBytes += delta;
                  emitProgress(false);
                }
              });
            }
          });
          await Promise.all(workers);
          emitProgress(true);

          const resultBytes = target.buffer;
          if ((await digest(resultBytes)) !== sha) throw new Error('本地附件校验失败');
          return resultBytes;
        }
        // Small file (< parallelThreshold): fall through to single-stream download cleanly
      } else if (probeRes.status === 200) {
        // Server returned full body directly (Range unsupported); consume without a second request
        const buf = await probeRes.arrayBuffer();
        loadedBytes = buf.byteLength;
        totalBytes = buf.byteLength;
        emitProgress(true);
        if ((await digest(buf)) !== sha) throw new Error('本地附件校验失败');
        return buf;
      }
    } catch (err) {
      if (externalSignal?.aborted) throw err;
      // Fall back to single-stream download on probe/parallel failure
      loadedBytes = 0;
      totalBytes = 0;
      smoothedSpeed = 0;
      lastSampleBytes = 0;
      lastSampleAt = Date.now();
    }
  }

  let preallocated: Uint8Array | null = null;
  const fallbackChunks: Uint8Array[] = [];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    externalSignal?.throwIfAborted();
    const ctrl = new AbortController();
    const onExternalAbort = () => ctrl.abort(externalSignal?.reason);
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => ctrl.abort(new DOMException('传输空闲超时', 'TimeoutError')), inactivityTimeoutMs);
    };
    resetIdleTimer();

    try {
      const headers: Record<string, string> = {};
      if (loadedBytes > 0) {
        headers.Range = `bytes=${loadedBytes}-`;
      }
      const res = await request('/objects/' + sha, {
        cache: 'no-store',
        headers,
        signal: ctrl.signal
      });
      resetIdleTimer();

      if (loadedBytes > 0 && res.status === 200) {
        loadedBytes = 0;
        preallocated = null;
        fallbackChunks.length = 0;
      }

      const contentLength = Number(res.headers.get('content-length') ?? 0);
      const rangeTotal = parseContentRangeTotal(res.headers.get('content-range'));
      if (rangeTotal > 0) {
        totalBytes = rangeTotal;
      } else if (contentLength > 0 && totalBytes === 0) {
        totalBytes = loadedBytes + contentLength;
      }

      if (totalBytes > 0 && !preallocated) {
        preallocated = new Uint8Array(totalBytes);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const buf = new Uint8Array(await res.arrayBuffer());
        resetIdleTimer();
        if (preallocated && loadedBytes + buf.byteLength <= preallocated.byteLength) {
          preallocated.set(buf, loadedBytes);
        } else {
          fallbackChunks.push(buf);
          preallocated = null;
        }
        loadedBytes += buf.byteLength;
        if (totalBytes === 0) totalBytes = loadedBytes;
        emitProgress(true);
        break;
      }

      while (true) {
        const { done, value } = await reader.read();
        resetIdleTimer();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        if (preallocated && loadedBytes + value.byteLength <= preallocated.byteLength) {
          preallocated.set(value, loadedBytes);
        } else {
          if (preallocated) {
            if (loadedBytes > 0) fallbackChunks.push(preallocated.slice(0, loadedBytes));
            preallocated = null;
          }
          fallbackChunks.push(value);
        }
        loadedBytes += value.byteLength;
        emitProgress(false);
      }

      if (totalBytes > 0 && loadedBytes < totalBytes) {
        throw new Error(`文件传输中断（已接收 ${loadedBytes}/${totalBytes} 字节）`);
      }
      emitProgress(true);
      break;
    } catch (err) {
      if (externalSignal?.aborted) throw err;
      if (attempt >= maxRetries) {
        throw err instanceof Error ? err : new Error('附件下载失败，请检查网络连接后重试');
      }
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  let resultBytes: ArrayBuffer;
  if (preallocated && loadedBytes === preallocated.byteLength) {
    resultBytes = preallocated.buffer as ArrayBuffer;
  } else if (preallocated) {
    resultBytes = preallocated.slice(0, loadedBytes).buffer;
  } else {
    const merged = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of fallbackChunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    resultBytes = merged.buffer;
  }

  if ((await digest(resultBytes)) !== sha) throw new Error('本地附件校验失败');
  return resultBytes;
}

export async function resolveBinary(tbl: string, key: string, data: StoredBinary) {
  if (data instanceof Blob) return data.arrayBuffer();
  if (!isReference(data)) return data;
  const field = binaryField(tbl)!;
  const bytes = await download(data.$blob);
  const table = db.table(tbl);
  await db.transaction('rw',table,async tx => {
    mute(tx);
    const row = await table.get(key);
    if (row?.[field]?.$blob === data.$blob) await table.put({ ...row, [field]:storeBinary(bytes) });
  });
  return bytes;
}
function isReference(data: unknown): data is { $blob: string } {
  return !!data && typeof data === 'object' && '$blob' in data;
}

export async function upload(tbl: string, row: Record<string,unknown>, signal?: AbortSignal,
  stats?: MigrationReport['objects'], hashes?: Set<string>) {
  const field = binaryField(tbl);
  if (!field) return row;
  const value = row[field];
  if (isReference(value)) {
    hashes?.add(value.$blob);
    return row;
  }
  if (!(value instanceof ArrayBuffer || value instanceof Blob)) throw new Error('无法读取附件原件');
  const sha = await digest(value);
  const mime = String(row.mime ?? row.mimeType ?? '').split(';')[0].trim() || 'application/octet-stream';
  const kind = mime.startsWith('image/') ? 'images' : mime.startsWith('audio/') ? 'audio' : 'documents';
  const result = await api<{ deduplicated: boolean }>('/objects/'+sha+'?'+new URLSearchParams({ kind,mime }),
    { method:'PUT',body:value,signal });
  hashes?.add(sha);
  if (stats) {
    stats.files++;
    stats.bytes += value instanceof Blob ? value.size : value.byteLength;
    if (result.deduplicated) stats.deduplicated++;
  }
  return { ...row, [field]:{ $blob:sha } };
}

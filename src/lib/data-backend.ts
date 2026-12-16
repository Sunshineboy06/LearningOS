// V2 contract stub (coordinator-written). Codex replaces the insides in core-V2 without changing
// any exported signature. Real version: probes the local data service (server/), migrates every
// IndexedDB table and blob into LearningOS-Data/, verifies counts, then switches the backend.
import { createSignal } from './events';
import type { DataBackendKind, DataBackendStatus, MigrationProgress, MigrationReport } from './types';

const changed = createSignal();
export const onDataBackendChanged = changed.subscribe;

/** Default port of the local data service (same origin as the app when served by it). */
export const LOCAL_SERVICE_PORT = 5181;

export async function getDataBackendStatus(): Promise<DataBackendStatus> {
  return { kind: 'indexeddb', serviceAvailable: false };
}

export interface MigrateOptions {
  signal?: AbortSignal;
  onProgress?: (p: MigrationProgress) => void;
}

/** Copies everything into the local service. IndexedDB is left untouched (a safe fallback). */
export async function migrateToLocalService(opts: MigrateOptions = {}): Promise<MigrationReport> {
  opts.signal?.throwIfAborted();
  const now = Date.now();
  return { ok: false, tables: {}, objects: { files: 0, deduplicated: 0, bytes: 0 }, startedAt: now, finishedAt: now, error: '本地数据服务未运行' };
}

/** Switches which backend the app reads and writes. Throws if the service is unavailable. */
export async function setDataBackend(kind: DataBackendKind): Promise<DataBackendStatus> {
  if (kind === 'local-service') throw new Error('本地数据服务未运行');
  changed.emit();
  return getDataBackendStatus();
}

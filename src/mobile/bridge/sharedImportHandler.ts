/**
 * Android v2 Stage 3 Z3：系统分享接收 + 板书拍照原图异步回传电脑伴侣。
 *
 * 设计要点：
 * - 原生 Kotlin 壳 (`SharedImports.kt`) 通过 `window.__LO_ANDROID__` 暴露
 *   `getPendingSharedFilesJson` / `getPendingSharedFiles` 与 `acknowledgeSharedFile`，并在页面就绪后
 *   派发 `lo:shared-files` 自定义事件；
 * - 分享文件在本地书架（或当前课堂资产）导入成功后才调用 `acknowledgeSharedFile`，并按记录 id
 *   去重，避免重复事件导致二次导入；
 * - 板书拍照回执先同步返回低成本预览（直接复用原生 `localUrl`，不把原图读进内存转 Base64），
 *   再由后台异步把原图上传到电脑伴侣；伴侣离线或上传失败时写入本地持久队列，联网/伴侣恢复后补传。
 */
import { mobileToast } from '../theme/toast.svelte';

export interface SharedFileRecord {
  id: string;
  name: string;
  localUrl: string;
  bytes?: number;
  mimeType?: string;
}

export interface NativeSharedFilesBridge {
  getPendingSharedFilesJson?: () => string;
  getPendingSharedFiles?: () =>
    | string
    | SharedFileRecord[]
    | Promise<string | SharedFileRecord[]>;
  acknowledgeSharedFile?: (id: string) => void | Promise<void>;
}

export interface SharedImportContext {
  lessonId?: string;
  spaceId?: string;
  sessionId?: string;
  /** 1-based board photo index used for the default caption. */
  photoIndex?: number;
}

export interface SharedImportSummary {
  imported: number;
  skipped: number;
  failed: number;
  items: Array<{ id: string; name: string; ok: boolean; title?: string; error?: string }>;
}

export interface BoardPhotoCaptureInput {
  id?: string;
  localUrl?: string;
  filePath?: string;
  bytes?: number;
  name?: string;
  mimeType?: string;
  timeMs?: number;
  caption?: string;
  sessionId?: string;
}

export interface BoardPhotoPreview {
  id: string;
  timeMs: number;
  src?: string;
  caption?: string;
}

export interface BoardPhotoUploadJob {
  id: string;
  localUrl: string;
  name: string;
  mimeType: string;
  lessonId?: string;
  spaceId?: string;
  sessionId?: string;
  timeMs?: number;
  createdAt: number;
  attempts: number;
  lastError?: string;
}

export type BoardPhotoUploadStatus = 'uploaded' | 'queued' | 'skipped' | 'busy';

export interface BoardPhotoUploadResult {
  status: BoardPhotoUploadStatus;
  error?: string;
}

export interface BoardPhotoCaptureOutcome {
  photo: BoardPhotoPreview;
  upload: Promise<BoardPhotoUploadResult>;
}

export interface FlushBoardUploadsResult {
  uploaded: number;
  remaining: number;
}

export interface SharedImportToast {
  info(message: string, detail?: string): void;
  success(message: string, detail?: string): void;
  warning(message: string, detail?: string): void;
  error(message: string, detail?: string): void;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SharedImportHandlerOptions {
  native?: NativeSharedFilesBridge | (() => NativeSharedFilesBridge | null) | null;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  importFile?: (
    file: File,
    opts?: { spaceId?: string; readingNamespace?: 'reading' | 'english' }
  ) => Promise<unknown>;
  addLessonAssets?: (lessonId: string, files: File[]) => Promise<unknown>;
  sendFileToCompanion?: (file: File) => Promise<unknown>;
  isCompanionOnline?: () => boolean | Promise<boolean>;
  subscribeCompanionChange?: (listener: () => void) => () => void;
  toast?: SharedImportToast;
  storage?: StorageLike | null;
  now?: () => number;
  log?: (message: string, error?: unknown) => void;
  onBoardUpload?: (job: BoardPhotoUploadJob, result: BoardPhotoUploadResult) => void;
}

export interface StartSharedImportReceiverOptions {
  getContext?: () => SharedImportContext | undefined;
  window?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  onSharedImport?: (summary: SharedImportSummary) => void;
  onBoardUpload?: (job: BoardPhotoUploadJob, result: BoardPhotoUploadResult) => void;
}

export const SHARED_IMPORT_PROCESSED_KEY = 'lo.mobile.shared-import.processed.v1';
export const BOARD_UPLOAD_QUEUE_KEY = 'lo.mobile.board-upload-queue.v1';
const MAX_PROCESSED_IDS = 120;

function safeLocalStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // storage unavailable (private mode / sandbox)
  }
  return null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error || '未知错误');
}

function guessMimeType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  return 'image/jpeg';
}

function normalizeSharedRecords(value: unknown): SharedFileRecord[] {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      return normalizeSharedRecords(JSON.parse(trimmed));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const out: SharedFileRecord[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const localUrl = typeof raw.localUrl === 'string' ? raw.localUrl : '';
    const id = typeof raw.id === 'string' && raw.id ? raw.id : localUrl;
    if (!id || !localUrl) continue;
    const name =
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : `分享文件 ${out.length + 1}`;
    out.push({
      id,
      name,
      localUrl,
      bytes: typeof raw.bytes === 'number' ? raw.bytes : undefined,
      mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : undefined
    });
  }
  return out;
}

function isValidUploadJob(value: unknown): value is BoardPhotoUploadJob {
  if (!value || typeof value !== 'object') return false;
  const job = value as Partial<BoardPhotoUploadJob>;
  return (
    typeof job.id === 'string' &&
    job.id.length > 0 &&
    typeof job.localUrl === 'string' &&
    job.localUrl.length > 0
  );
}

export function createSharedImportHandler(options: SharedImportHandlerOptions = {}) {
  const storage = options.storage === undefined ? safeLocalStorage() : options.storage;
  const now = options.now ?? (() => Date.now());
  const log = options.log ?? (() => {});
  const toast: SharedImportToast = options.toast ?? mobileToast;

  const resolveNative = (): NativeSharedFilesBridge | null => {
    if (typeof options.native === 'function') {
      try {
        return options.native();
      } catch {
        return null;
      }
    }
    if (options.native !== undefined) return options.native;
    if (typeof window === 'undefined') return null;
    return (window.__LO_ANDROID__ as unknown as NativeSharedFilesBridge | undefined) ?? null;
  };

  const fetchImpl: (input: string, init?: RequestInit) => Promise<Response> =
    options.fetch ??
    ((input, init) => {
      if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
        return window.fetch(input, init);
      }
      return fetch(input, init);
    });

  const importFile: SharedImportHandlerOptions['importFile'] = async (file, opts) => {
    if (options.importFile) return options.importFile(file, opts);
    const lib = await import('../../lib');
    return lib.importFile(file, opts);
  };

  const addLessonAssets: SharedImportHandlerOptions['addLessonAssets'] = async (
    lessonId,
    files
  ) => {
    if (options.addLessonAssets) return options.addLessonAssets(lessonId, files);
    const lib = await import('../../lib');
    return lib.addLessonAssets(lessonId, files);
  };

  const sendFileToCompanion: SharedImportHandlerOptions['sendFileToCompanion'] = async (file) => {
    if (options.sendFileToCompanion) return options.sendFileToCompanion(file);
    const lib = await import('../../lib');
    return lib.sendFileToCompanion(file);
  };

  const isCompanionOnline: () => Promise<boolean> = async () => {
    if (options.isCompanionOnline) return Boolean(await options.isCompanionOnline());
    try {
      const lib = await import('../../lib');
      if (!lib.getCompanionConfig()) return false;
      const ping = await lib.refreshCompanionConnection();
      return Boolean(ping);
    } catch {
      return false;
    }
  };

  const subscribeCompanionChange =
    options.subscribeCompanionChange ??
    ((listener: () => void) => {
      if (typeof window === 'undefined') return () => {};
      let disposed = false;
      let off: (() => void) | undefined;
      void import('../../lib')
        .then((lib) => {
          if (disposed) return;
          off = lib.onCompanionChanged(listener);
        })
        .catch(() => {});
      return () => {
        disposed = true;
        off?.();
      };
    });

  const processedIds = new Set<string>();
  const inFlightSharedIds = new Set<string>();
  const uploadingJobIds = new Set<string>();
  let activeBoardUploadListener = options.onBoardUpload;
  let photoSeq = 0;
  let flushInFlight: Promise<FlushBoardUploadsResult> | null = null;

  // ---- processed shared ids (dedupe across repeated events / reloads) ----

  const loadProcessedIds = () => {
    if (!storage) return;
    try {
      const raw = storage.getItem(SHARED_IMPORT_PROCESSED_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const id of parsed) {
        if (typeof id === 'string' && id) processedIds.add(id);
      }
    } catch {
      // ignore malformed cache
    }
  };

  const persistProcessedIds = () => {
    if (!storage) return;
    try {
      const list = [...processedIds].slice(-MAX_PROCESSED_IDS);
      storage.setItem(SHARED_IMPORT_PROCESSED_KEY, JSON.stringify(list));
    } catch {
      // ignore storage quota errors
    }
  };

  loadProcessedIds();

  // ---- board upload offline queue ----

  const loadQueue = (): BoardPhotoUploadJob[] => {
    if (!storage) return [];
    try {
      const raw = storage.getItem(BOARD_UPLOAD_QUEUE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isValidUploadJob).map((job) => ({
        ...job,
        name: job.name || `board-${job.id}.jpg`,
        mimeType: job.mimeType || 'image/jpeg',
        attempts: Number.isFinite(job.attempts) ? job.attempts : 0,
        createdAt: Number.isFinite(job.createdAt) ? job.createdAt : now()
      }));
    } catch {
      return [];
    }
  };

  const saveQueue = (jobs: BoardPhotoUploadJob[]) => {
    if (!storage) return;
    try {
      if (jobs.length === 0) storage.removeItem(BOARD_UPLOAD_QUEUE_KEY);
      else storage.setItem(BOARD_UPLOAD_QUEUE_KEY, JSON.stringify(jobs));
    } catch {
      // ignore storage quota errors
    }
  };

  const enqueueJob = (job: BoardPhotoUploadJob) => {
    const list = loadQueue();
    const index = list.findIndex((item) => item.id === job.id || item.localUrl === job.localUrl);
    if (index >= 0) {
      const existing = list[index];
      list[index] = {
        ...existing,
        ...job,
        createdAt: existing.createdAt,
        attempts: Math.max(existing.attempts ?? 0, job.attempts ?? 0)
      };
    } else {
      list.push(job);
    }
    saveQueue(list);
  };

  const dequeueJob = (job: BoardPhotoUploadJob) => {
    saveQueue(loadQueue().filter((item) => item.id !== job.id && item.localUrl !== job.localUrl));
  };

  // ---- shared file import ----

  const fileFromSharedRecord = async (record: SharedFileRecord): Promise<File> => {
    const response = await fetchImpl(record.localUrl);
    if (!response || response.ok === false) {
      const status = response?.status ?? 0;
      throw new Error(`读取分享文件失败（${status || '网络错误'}）`);
    }
    const blob = await response.blob();
    if (!blob || blob.size === 0) throw new Error('分享文件为空');
    const mimeType = record.mimeType || blob.type || guessMimeType(record.name);
    return new File([blob], record.name, { type: mimeType });
  };

  const importSharedFile = async (file: File, context: SharedImportContext) => {
    if (context.lessonId) {
      try {
        await addLessonAssets(context.lessonId, [file]);
        return;
      } catch (err) {
        log('shared import to lesson failed, fallback to shelf', err);
      }
    }
    await importFile(
      file,
      context.spaceId ? { spaceId: context.spaceId } : { readingNamespace: 'reading' }
    );
  };

  const acknowledgeSharedFile = async (id: string) => {
    const native = resolveNative();
    if (!native?.acknowledgeSharedFile) return;
    await Promise.resolve(native.acknowledgeSharedFile(id));
  };

  const processSharedRecords = async (
    records: SharedFileRecord[],
    context: SharedImportContext = {}
  ): Promise<SharedImportSummary> => {
    const summary: SharedImportSummary = { imported: 0, skipped: 0, failed: 0, items: [] };
    const batchSeen = new Set<string>();
    let singleName = '';

    for (const record of records) {
      if (!record.id || !record.localUrl) {
        summary.failed += 1;
        continue;
      }
      if (
        batchSeen.has(record.id) ||
        processedIds.has(record.id) ||
        inFlightSharedIds.has(record.id)
      ) {
        summary.skipped += 1;
        continue;
      }
      batchSeen.add(record.id);
      inFlightSharedIds.add(record.id);
      try {
        const file = await fileFromSharedRecord(record);
        await importSharedFile(file, context);
        await acknowledgeSharedFile(record.id);
        processedIds.add(record.id);
        persistProcessedIds();
        summary.imported += 1;
        singleName = record.name;
        summary.items.push({ id: record.id, name: record.name, ok: true });
      } catch (err) {
        summary.failed += 1;
        const message = errorMessage(err);
        log('shared import failed', err);
        summary.items.push({ id: record.id, name: record.name, ok: false, error: message });
      } finally {
        inFlightSharedIds.delete(record.id);
      }
    }

    if (summary.imported > 0) {
      if (summary.imported === 1) {
        const item = summary.items.find((entry) => entry.ok);
          toast.success(`已导入「${item?.name ?? (singleName || '分享文件')}」`);
      } else {
        toast.success(`已导入 ${summary.imported} 份资料`);
      }
    }
    if (summary.failed > 0) {
      toast.warning(`${summary.failed} 份文件导入失败，可稍后重新分享`);
    }
    return summary;
  };

  const readPendingFromNative = async (): Promise<SharedFileRecord[]> => {
    const native = resolveNative();
    if (!native) return [];
    try {
      let raw: unknown;
      if (typeof native.getPendingSharedFilesJson === 'function') {
        raw = native.getPendingSharedFilesJson();
      } else if (typeof native.getPendingSharedFiles === 'function') {
        raw = native.getPendingSharedFiles();
      } else {
        return [];
      }
      raw = await Promise.resolve(raw);
      return normalizeSharedRecords(raw);
    } catch (err) {
      log('read pending shared files failed', err);
      return [];
    }
  };

  const processPendingSharedFiles = async (
    context: SharedImportContext = {}
  ): Promise<SharedImportSummary> => {
    const records = await readPendingFromNative();
    if (records.length === 0) return { imported: 0, skipped: 0, failed: 0, items: [] };
    return processSharedRecords(records, context);
  };

  // ---- board photo capture & async companion upload ----

  const fileFromBoardJob = async (job: BoardPhotoUploadJob): Promise<File> => {
    const response = await fetchImpl(job.localUrl);
    if (!response || response.ok === false) {
      const status = response?.status ?? 0;
      throw new Error(`读取板书原图失败（${status || '网络错误'}）`);
    }
    const blob = await response.blob();
    if (!blob || blob.size === 0) throw new Error('板书原图为空');
    const mimeType = job.mimeType || blob.type || 'image/jpeg';
    return new File([blob], job.name, { type: mimeType });
  };

  const runBoardUpload = async (job: BoardPhotoUploadJob): Promise<BoardPhotoUploadResult> => {
    if (uploadingJobIds.has(job.id)) return { status: 'busy' };
    uploadingJobIds.add(job.id);
    try {
      let online = false;
      try {
        online = await isCompanionOnline();
      } catch {
        online = false;
      }
      if (!online) {
        enqueueJob(job);
        activeBoardUploadListener?.(job, { status: 'queued' });
        return { status: 'queued' };
      }

      let file: File;
      try {
        file = await fileFromBoardJob(job);
      } catch (err) {
        const message = errorMessage(err);
        const failedJob = { ...job, attempts: job.attempts + 1, lastError: message };
        enqueueJob(failedJob);
        log('board photo fetch failed', err);
        activeBoardUploadListener?.(failedJob, { status: 'queued', error: message });
        return { status: 'queued', error: message };
      }

      if (job.lessonId) {
        try {
          await addLessonAssets(job.lessonId, [file]);
        } catch (err) {
          log('board photo local lesson save failed', err);
        }
      }

      try {
        await sendFileToCompanion(file);
        dequeueJob(job);
        activeBoardUploadListener?.(job, { status: 'uploaded' });
        return { status: 'uploaded' };
      } catch (err) {
        const message = errorMessage(err);
        const failedJob = { ...job, attempts: job.attempts + 1, lastError: message };
        enqueueJob(failedJob);
        log('board photo companion upload failed', err);
        activeBoardUploadListener?.(failedJob, { status: 'queued', error: message });
        return { status: 'queued', error: message };
      }
    } finally {
      uploadingJobIds.delete(job.id);
    }
  };

  const handleBoardPhotoCapture = (
    capture: BoardPhotoCaptureInput,
    context: SharedImportContext = {}
  ): BoardPhotoCaptureOutcome => {
    const timeMs = capture.timeMs ?? now();
    const id = capture.id ?? `board-${timeMs}-${++photoSeq}`;
    const caption =
      capture.caption ??
      (typeof context.photoIndex === 'number' ? `板书 ${context.photoIndex}` : '板书照片');
    // 低内存预览：直接复用原生本地 URL，绝不在同步路径读取/转码整张原图。
    const photo: BoardPhotoPreview = {
      id,
      timeMs,
      ...(capture.localUrl ? { src: capture.localUrl } : {}),
      caption
    };

    if (!capture.localUrl) {
      return { photo, upload: Promise.resolve({ status: 'skipped' }) };
    }

    const job: BoardPhotoUploadJob = {
      id,
      localUrl: capture.localUrl,
      name: capture.name || `board-${id}.jpg`,
      mimeType: capture.mimeType || 'image/jpeg',
      lessonId: context.lessonId,
      spaceId: context.spaceId,
      sessionId: capture.sessionId ?? context.sessionId,
      timeMs,
      createdAt: now(),
      attempts: 0
    };
    const upload = runBoardUpload(job);
    return { photo, upload };
  };

  const flushBoardUploads = async (): Promise<FlushBoardUploadsResult> => {
    if (flushInFlight) return flushInFlight;
    const task = (async () => {
      const queue = loadQueue();
      let uploaded = 0;
      for (const job of queue) {
        if (uploadingJobIds.has(job.id)) continue;
        const result = await runBoardUpload(job);
        if (result.status === 'uploaded') uploaded += 1;
      }
      return { uploaded, remaining: loadQueue().length };
    })();
    flushInFlight = task;
    try {
      return await task;
    } finally {
      if (flushInFlight === task) flushInFlight = null;
    }
  };

  const startReceiver = (
    receiverOptions: StartSharedImportReceiverOptions = {}
  ): (() => void) => {
    const win =
      receiverOptions.window ??
      (typeof window !== 'undefined'
        ? (window as Pick<Window, 'addEventListener' | 'removeEventListener'>)
        : null);
    let stopped = false;
    const previousListener = activeBoardUploadListener;
    if (receiverOptions.onBoardUpload) activeBoardUploadListener = receiverOptions.onBoardUpload;

    const onSharedFilesEvent = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      const fromEvent = normalizeSharedRecords(detail);
      const context = receiverOptions.getContext?.();
      if (fromEvent.length > 0) {
        void processSharedRecords(fromEvent, context).then((summary) => {
          receiverOptions.onSharedImport?.(summary);
        });
      } else {
        void processPendingSharedFiles(context).then((summary) => {
          receiverOptions.onSharedImport?.(summary);
        });
      }
    };

    const onOnline = () => {
      void flushBoardUploads();
    };

    win?.addEventListener('lo:shared-files', onSharedFilesEvent as EventListener);
    win?.addEventListener('online', onOnline);
    const unsubscribeCompanion = subscribeCompanionChange(() => {
      void flushBoardUploads();
    });

    if (!stopped) {
      void processPendingSharedFiles(receiverOptions.getContext?.()).then((summary) => {
        receiverOptions.onSharedImport?.(summary);
      });
      void flushBoardUploads();
    }

    return () => {
      stopped = true;
      win?.removeEventListener('lo:shared-files', onSharedFilesEvent as EventListener);
      win?.removeEventListener('online', onOnline);
      unsubscribeCompanion();
      if (activeBoardUploadListener === receiverOptions.onBoardUpload) {
        activeBoardUploadListener = previousListener;
      }
    };
  };

  return {
    processPendingSharedFiles,
    processSharedRecords,
    handleBoardPhotoCapture,
    flushBoardUploads,
    startReceiver,
    getPendingBoardUploads: () => loadQueue()
  };
}

export type SharedImportHandler = ReturnType<typeof createSharedImportHandler>;

let defaultHandler: SharedImportHandler | null = null;

export function getSharedImportHandler(): SharedImportHandler {
  if (!defaultHandler) defaultHandler = createSharedImportHandler();
  return defaultHandler;
}

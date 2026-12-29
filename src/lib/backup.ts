import { internalPrefix } from './storage/api';
import { indexSegments } from './translation-paragraphs';
import { trimMeanings } from './context-cache';
import type { ArticleSummary, BilingualSegment, LessonAsset } from './types';
import { mergeExpressions, mergeNotes } from './backup-merge';
import { sha256Hex } from './study-utils';
import type { Table } from 'dexie';
import { emitArticlesChanged } from './articles';
import { fillKind } from './inquiry-kind';
import { db, fillMarked, storeBinary } from './db';
import {
  capturesChanged,
  chatChanged,
  exercisesChanged,
  examsChanged,
  flashcardsChanged,
  knowledgeChanged,
  memoryChanged,
  notificationsChanged,
  plannerChanged,
  providersChanged,
  reviewCompleted,
  spacesChanged,
  timelineChanged,
  trashChanged
} from './events';
import type { BackupRetentionPreview, LocalBackupSnapshot, MaterialBlob } from './types';

export const BACKUP_FORMAT = 'learningos-backup';
export const BACKUP_SCHEMA_VERSION = 11;

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_KEEP_COUNT = 10;
const DEFAULT_KEEP_DAYS = 30;

const DATA_TABLE_NAMES = [
  'articles',
  'articleSummaries',
  'words',
  'metadata',
  'readingRecords',
  'readingDays',
  'translations',
  'wordTombstones',
  'deviceReadingDays',
  'syncCheckpoints',
  'syncAcknowledgements',
  'exerciseSets',
  'exerciseAttempts',
  'materialBlobs',
  'materialPages',
  'bilingualTranslations',
  'chatSessions',
  'chatMessages',
  'captures',
  'flashcards',
  'spaces',
  'knowledgePoints',
  'studyTasks',
  'questionBank',
  'wrongQuestions',
  'exams',
  'diagnosticSessions',
  'memories',
  'timelineEvents',
  'aiUsageLogs',
  'notifications',
  'trashItems',
  'pageViews',
  'dictEnCache',
  'lessons',
  'lessonAssets',
  'objects',
  'lessonMarks',
  'inquiries',
  'insights',
  'knowledgeNotes',
  'noteProposals',
  'examPlans',
  'examSheets',
  'listeningProgress',
  'writingAttempts',
  'expressions',
  'skillEvidence',
  'speakingReviews',
  'translationParagraphs',
  'contextMeanings',
  'vocabPlans',
  'vocabBooks',
  'englishCoachSessions',
  'englishCoachMaterials',
  'englishCoachTasks',
  'englishCoachDrafts',
  'englishCoachMessages',
  'chatFolders'
] as const;

type DataTableName = (typeof DATA_TABLE_NAMES)[number];

interface SerializedMaterialBlob {
  articleId: string;
  mimeType: string;
  dataBase64: string;
  size: number;
  updatedAt: number;
  fileName?: string;
}

interface BackupPayloadEnvelope {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  exportedAt: number;
  includeBlobs: boolean;
  counts: Record<string, number>;
  tables: Record<string, unknown[]>;
}

type SkippedOriginal = { articleId?: string; title: string; size: number };

export interface ExportBackupResult {
  skippedOriginals?: SkippedOriginal[];
  json: string;
  schemaVersion: number;
  counts: Record<string, number>;
  sizeBytes: number;
  exportedAt: number;
}

export interface ImportBackupOptions {
  mode?: 'merge' | 'replace';
  /** Internal escape hatch; defaults to false so a pre_restore snapshot is always taken. */
  skipPreRestoreSnapshot?: boolean;
}

export interface ImportBackupResult {
  mode: 'merge' | 'replace';
  restoredCounts: Record<string, number>;
  safetySnapshotId?: string;
}

export interface CreateSnapshotOptions {
  reason?: LocalBackupSnapshot['reason'];
  includeBlobs?: boolean;
  createdAt?: number;
}

export interface RetentionOptions {
  keepCount?: number;
  keepDays?: number;
  now?: number;
}

export interface ApplyRetentionOptions extends RetentionOptions {
  pruneIds?: string[];
}

export interface ApplyRetentionResult {
  deletedIds: string[];
  reclaimedBytes: number;
  remainingCount: number;
}

function getTable(name: DataTableName): Table<unknown, unknown> {
  return db.table(name);
}

function utf8ByteLength(text: string): number {
  const encoder = new TextEncoder();
  let bytes = 0;
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 1024 * 1024, text.length);
    // Don't split a surrogate pair across encoder calls.
    if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--;
    bytes += encoder.encode(text.slice(start, end)).length;
    start = end;
  }
  return bytes;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer) as Uint8Array & { toBase64?: () => string };
  if (bytes.toBase64) return bytes.toBase64();
  // Only the last chunk may need padding. Avoid a binary string as large as the PDF.
  const chunkSize = 3 * 8192;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + chunkSize))));
  }
  return chunks.join('');
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const native = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> };
  if (native.fromBase64) return native.fromBase64(base64).buffer;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function deserializeBlob(raw: unknown): MaterialBlob | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SerializedMaterialBlob & MaterialBlob>;
  if (typeof obj.articleId !== 'string' || typeof obj.mimeType !== 'string') return null;
  let data: ArrayBuffer;
  if (typeof obj.dataBase64 === 'string') {
    try {
      data = base64ToArrayBuffer(obj.dataBase64);
    } catch {
      return null;
    }
  } else if (obj.data instanceof ArrayBuffer) {
    data = obj.data;
  } else {
    return null;
  }
  return {
    articleId: obj.articleId,
    mimeType: obj.mimeType,
    data,
    size: typeof obj.size === 'number' && Number.isFinite(obj.size) ? obj.size : data.byteLength,
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
    ...(typeof obj.fileName === 'string' && obj.fileName ? { fileName: obj.fileName } : {})
  };
}

function isProtectedSnapshot(snapshot: LocalBackupSnapshot): boolean {
  const reason = snapshot.reason as string;
  return reason === 'pre_restore' || reason === 'safety';
}

import { lessonsChanged, notesChanged, inquiriesChanged, insightsChanged, englishChanged, englishCoachChanged, examplansChanged } from './events';
import { emitWordsChanged } from './words';
import { emitVocabChanged } from './vocab';
import { recallChanged } from './recall';

export function emitAllDataSignals(): void {
  emitArticlesChanged();
  emitWordsChanged();
  emitVocabChanged();
  recallChanged.emit();
  reviewCompleted.emit();
  exercisesChanged.emit();
  spacesChanged.emit();
  flashcardsChanged.emit();
  capturesChanged.emit();
  chatChanged.emit();
  knowledgeChanged.emit();
  plannerChanged.emit();
  examsChanged.emit();
  memoryChanged.emit();
  timelineChanged.emit();
  notificationsChanged.emit();
  trashChanged.emit();
  providersChanged.emit();
  for (const signal of [lessonsChanged, notesChanged, inquiriesChanged, insightsChanged, englishChanged, englishCoachChanged, examplansChanged]) signal.emit();
}

async function exportOriginals(envelope: BackupPayloadEnvelope): Promise<SkippedOriginal[]> {
  const { tables, counts } = envelope;
  const titles = new Map((tables.articleSummaries as ArticleSummary[]).map(a => [a.id, a.title]));
  const names = new Map((tables.lessonAssets as LessonAsset[]).map(a => [a.sha256, a.name]));
  const candidates: { table: 'materialBlobs' | 'objects'; key: string; title: string; size: number; chars: number }[] = [];
  // Keep only metadata during selection. A skipped service reference must never be downloaded.
  await db.materialBlobs.each(({ articleId, fileName, size, mimeType, updatedAt }) => {
    const chars = JSON.stringify({ articleId, fileName, size, mimeType, updatedAt, dataBase64: '' }).length + 1;
    candidates.push({ table: 'materialBlobs', key: articleId, size, chars,
      title: titles.get(articleId) || fileName || '资料原件' });
  });
  await db.objects.each(({ blob: _blob, ...meta }) => {
    if (meta.refCount <= 0) return;
    const chars = JSON.stringify({ ...meta, dataBase64: '' }).length + 1;
    candidates.push({ table: 'objects', key: meta.sha256, size: meta.size, chars,
      title: names.get(meta.sha256) || '课堂原件（' + meta.mime + '）' });
  });

  // Bound both the Base64 portion and the full JSON, including large text collections.
  const maxJson = 512 * 1024 * 1024 - 1024;
  let remaining = maxJson - JSON.stringify(envelope).length;
  let encoded = 0;
  for (const item of candidates) {
    encoded += 4 * Math.ceil(item.size / 3);
    remaining -= item.chars;
  }
  const skipped: SkippedOriginal[] = [];
  candidates.sort((a, b) => a.size - b.size);
  while (candidates.length && encoded > Math.min(remaining, 500_000_000)) {
    const { table, key, size, chars, title } = candidates.pop()!;
    encoded -= 4 * Math.ceil(size / 3);
    remaining += chars;
    skipped.push({ ...(table === 'materialBlobs' ? { articleId: key } : {}), title, size });
  }

  for (const { table, key, size } of candidates) {
    const row = await db[table].get(key);
    if (!row) continue;
    const value = 'data' in row ? row.data : row.blob;
    const data = value instanceof ArrayBuffer ? value :
      await (await import('./storage/binary')).resolveBinary(table, key, value);
    if (data.byteLength !== size || row.size !== size) throw new Error('原件大小已变化，请重新备份');
    const dataBase64 = arrayBufferToBase64(data);
    if ('data' in row) {
      const { articleId, fileName, mimeType, updatedAt } = row;
      tables.materialBlobs.push({ articleId, fileName, mimeType, updatedAt, size, dataBase64 });
    } else {
      const { blob: _blob, ...meta } = row;
      tables.objects.push({ ...meta, dataBase64 });
    }
    counts[table]++;
  }
  return skipped;
}

export async function exportBackupJson(opts: { includeBlobs?: boolean } = {}): Promise<ExportBackupResult> {
  const includeBlobs = Boolean(opts.includeBlobs);
  const exportedAt = Date.now();
  const tables: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};
  for (const name of DATA_TABLE_NAMES) {
    if (name === 'materialBlobs' || name === 'objects') {
      tables[name] = [];
    } else {
      tables[name] = name === 'metadata' ? await db.metadata.filter(r=>!r.key.startsWith(internalPrefix)).toArray() :
        await getTable(name).toArray();
    }
    counts[name] = tables[name].length;
  }

  const envelope: BackupPayloadEnvelope = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    includeBlobs,
    counts,
    tables
  };

  const skippedOriginals = includeBlobs ? await exportOriginals(envelope) : [];
  const json = JSON.stringify(envelope);
  return {
    ...(skippedOriginals.length ? { skippedOriginals } : {}),
    json,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    counts,
    sizeBytes: utf8ByteLength(json),
    exportedAt
  };
}

function parseBackupEnvelope(rawJson: string): BackupPayloadEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('备份文件结构无效：根节点必须是对象');
  }
  const obj = parsed as Partial<BackupPayloadEnvelope>;
  if (obj.format !== BACKUP_FORMAT || ![6,7,8,9,10,11].includes(obj.schemaVersion ?? 0)) {
    throw new Error('无法识别的备份格式或版本');
  }
  const { tables, counts, schemaVersion } = obj;
  if (!tables || !counts || typeof tables !== 'object' || typeof counts !== 'object' ||
      Array.isArray(tables) || Array.isArray(counts) || !Object.keys(tables).length ||
      typeof obj.includeBlobs !== 'boolean' || !Number.isFinite(obj.exportedAt)) {
    throw new Error('备份缺少表、计数或导出信息');
  }
  // Keep compatibility with existing partial v6 fixtures. Omitted tables are never cleared.
  const firstUnsupported = schemaVersion === 6 ? DATA_TABLE_NAMES.indexOf('dictEnCache')
    : schemaVersion === 7 ? DATA_TABLE_NAMES.indexOf('lessons')
    : schemaVersion === 8 ? DATA_TABLE_NAMES.indexOf('translationParagraphs')
    : schemaVersion === 9 ? DATA_TABLE_NAMES.indexOf('vocabPlans') : DATA_TABLE_NAMES.length;
  // vocabBooks was added after schema version 10 and chatFolders after version 11: older
  // backups may omit them (they are still accepted and validated when present), while older
  // partial fixtures keep their existing required tables.
  const required = schemaVersion === 6 ? []
    : schemaVersion === 11 ? DATA_TABLE_NAMES
    : schemaVersion === 10 ? DATA_TABLE_NAMES.slice(0, DATA_TABLE_NAMES.indexOf('vocabBooks'))
    : DATA_TABLE_NAMES.slice(0, firstUnsupported);
  for (const name of new Set([...required, ...Object.keys(counts), ...Object.keys(tables)])) {
    const rows = tables[name];
    const position = DATA_TABLE_NAMES.indexOf(name as DataTableName);
    if (position < 0 || position >= firstUnsupported || !Array.isArray(rows) || counts[name] !== rows.length ||
        rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new Error('备份缺表、内容无效或行数不符 · ' + name);
    }
    if (!obj.includeBlobs && (name === 'objects' || name === 'materialBlobs') && rows.length) {
      throw new Error('备份的附件标记与内容不符');
    }
  }
  return obj as BackupPayloadEnvelope;
}

async function checkAttachments(envelope: BackupPayloadEnvelope) {
  if (envelope.schemaVersion < 8) return;
  for (const raw of envelope.tables.materialBlobs) {
    const file = deserializeBlob(raw);
    if (!file || file.data.byteLength !== file.size) throw new Error('备份中的资料附件损坏');
  }
  for (const raw of envelope.tables.objects) {
    const row = raw as { dataBase64: string; sha256: string; size: number };
    let bytes: ArrayBuffer;
    try {
      bytes = base64ToArrayBuffer(row.dataBase64);
    } catch {
      throw new Error('备份中的课堂原件编码错误');
    }
    if (bytes.byteLength !== row.size || await sha256Hex(bytes) !== row.sha256) {
      throw new Error('备份中的课堂原件校验失败');
    }
  }
}

export async function createLocalBackupSnapshot(
  label: string,
  opts: CreateSnapshotOptions = {}
): Promise<LocalBackupSnapshot> {
  const exported = await exportBackupJson({ includeBlobs: opts.includeBlobs });
  const snapshot: LocalBackupSnapshot = {
    id: crypto.randomUUID(),
    label: label.trim() || '本地备份快照',
    reason: opts.reason ?? 'manual',
    schemaVersion: exported.schemaVersion,
    payload: exported.json,
    sizeBytes: exported.sizeBytes,
    counts: exported.counts,
    createdAt: opts.createdAt !== undefined && Number.isFinite(opts.createdAt) ? opts.createdAt : exported.exportedAt
  };
  await db.backups.put(snapshot);
  return snapshot;
}

export async function listBackupSnapshots(): Promise<LocalBackupSnapshot[]> {
  return db.backups.orderBy('createdAt').reverse().toArray();
}

export async function deleteBackupSnapshot(id: string): Promise<boolean> {
  const existing = await db.backups.get(id);
  if (!existing) return false;
  await db.backups.delete(id);
  return true;
}

export async function importBackupJson(
  rawJson: string,
  opts: ImportBackupOptions = {}
): Promise<ImportBackupResult> {
  const mode: 'merge' | 'replace' = opts.mode ?? 'merge';
  const envelope = parseBackupEnvelope(rawJson);
  await checkAttachments(envelope);

  let safetySnapshotId: string | undefined;
  if (!opts.skipPreRestoreSnapshot) {
    const safety = await createLocalBackupSnapshot('恢复前自动安全快照', {
      reason: 'pre_restore',
      includeBlobs: mode === 'replace' && envelope.includeBlobs
    });
    safetySnapshotId = safety.id;
  }

  const restoredCounts: Record<string, number> = {};
  const dexieTables = DATA_TABLE_NAMES.map((name) => getTable(name));

  await db.transaction('rw', dexieTables, async () => {
    for (const name of DATA_TABLE_NAMES) {
      const table = getTable(name);
      const input = envelope.tables[name];
      const rawRows = name === 'metadata' && Array.isArray(input) ?
        input.filter(r=>!String((r as {key?:string})?.key).startsWith(internalPrefix)) : input;
      const hasRowsField = Array.isArray(rawRows);

      if (!hasRowsField) {
        restoredCounts[name] = 0;
        continue;
      }
      if (mode === 'replace') {
        // In replace mode, preserve existing blobs if the backup did not include blobs.
        if ((name === 'materialBlobs' || name === 'objects') && !envelope.includeBlobs && rawRows.length === 0) {
          restoredCounts[name] = 0;
          continue;
        }
        if (name === 'objects') {
          // Originals retained for earlier light snapshots must survive replacement.
          await db.objects.toCollection().modify({ refCount: 0 });
        } else if (name === 'metadata') {
          await db.metadata.filter(r=>!r.key.startsWith(internalPrefix)).delete();
        } else await table.clear();
      }

      if (rawRows.length === 0) {
        restoredCounts[name] = 0;
        continue;
      }

      if (envelope.schemaVersion < 10) {
        if (name === 'inquiries') (rawRows as import('./types').Inquiry[]).forEach(fillKind);
        if (name === 'words') (rawRows as import('./db').StoredWord[]).forEach(fillMarked);
      }
      if (name === 'materialBlobs') {
        const blobs = rawRows
          .map(deserializeBlob)
          .filter((b): b is MaterialBlob => b !== null);
        if (blobs.length > 0) await db.materialBlobs.bulkPut(blobs.map(blob => ({ ...blob, data: storeBinary(blob.data) })));
        restoredCounts[name] = blobs.length;
      } else {
        if (mode === 'merge' && name === 'knowledgeNotes') {
          await mergeNotes(rawRows);
        } else if (mode === 'merge' && name === 'expressions') {
          await mergeExpressions(rawRows);
        } else if (name === 'objects') {
          await table.bulkPut(rawRows.map((row) => {
            const { dataBase64, ...meta } = row as Record<string, string>;
            return { ...meta, blob: storeBinary(base64ToArrayBuffer(dataBase64)) };
          }));
        } else await table.bulkPut(rawRows);
        restoredCounts[name] = rawRows.length;
      }
    }
    if (envelope.schemaVersion < 9 && envelope.tables.bilingualTranslations) {
      if (mode === 'replace') await db.translationParagraphs.clear();
      await indexSegments(db.translationParagraphs, envelope.tables.bilingualTranslations as BilingualSegment[]);
    }
    if (envelope.tables.contextMeanings) await trimMeanings();
    const refs = new Map<string, number>();
    await db.lessonAssets.each(({ sha256 }) => { refs.set(sha256, (refs.get(sha256) ?? 0) + 1); });
    await db.objects.toCollection().modify((obj) => { obj.refCount = refs.get(obj.sha256) ?? 0; });
  });

  emitAllDataSignals();
  return { mode, restoredCounts, safetySnapshotId };
}

export async function restoreBackupSnapshot(
  id: string,
  opts: { mode?: 'merge' | 'replace' } = {}
): Promise<ImportBackupResult> {
  const snapshot = await db.backups.get(id);
  if (!snapshot) {
    throw new Error('未找到指定的本地备份快照');
  }
  return importBackupJson(snapshot.payload, {
    mode: opts.mode ?? 'replace',
    skipPreRestoreSnapshot: false
  });
}

export async function previewBackupRetention(opts: RetentionOptions = {}): Promise<BackupRetentionPreview> {
  const maxSnapshots = Math.max(1, Math.floor(opts.keepCount ?? DEFAULT_KEEP_COUNT));
  const maxAgeDays = Math.max(1, Math.floor(opts.keepDays ?? DEFAULT_KEEP_DAYS));
  const now = opts.now ?? Date.now();
  const ageCutoff = now - maxAgeDays * DAY_MS;

  const all = await listBackupSnapshots();
  const regular = all.filter((s) => !isProtectedSnapshot(s));

  const pruneIds: string[] = [];
  let reclaimBytes = 0;

  // Rule: ONLY prune non-protected snapshots that BOTH exceed the latest `maxSnapshots`
  // AND are strictly older than `maxAgeDays` days. Protected (`pre_restore`/`safety`) snapshots are never pruned.
  for (let idx = 0; idx < regular.length; idx++) {
    const snap = regular[idx];
    const exceedsCount = idx >= maxSnapshots;
    const exceedsAge = snap.createdAt < ageCutoff;
    if (exceedsCount && exceedsAge) {
      pruneIds.push(snap.id);
      reclaimBytes += Math.max(0, snap.sizeBytes || 0);
    }
  }

  return {
    totalCount: all.length,
    keepCount: all.length - pruneIds.length,
    pruneIds,
    reclaimBytes,
    maxSnapshots,
    maxAgeDays
  };
}

export async function applyBackupRetention(opts: ApplyRetentionOptions = {}): Promise<ApplyRetentionResult> {
  const preview = await previewBackupRetention(opts);
  const allowedSet = new Set(preview.pruneIds);
  const targetIds = opts.pruneIds
    ? opts.pruneIds.filter((id) => allowedSet.has(id))
    : preview.pruneIds;

  if (targetIds.length === 0) {
    return {
      deletedIds: [],
      reclaimedBytes: 0,
      remainingCount: preview.totalCount
    };
  }

  const targets = (await db.backups.bulkGet(targetIds)).filter(
    (s): s is LocalBackupSnapshot => Boolean(s && !isProtectedSnapshot(s))
  );
  const deletedIds = targets.map((s) => s.id);
  const reclaimedBytes = targets.reduce((sum, s) => sum + Math.max(0, s.sizeBytes || 0), 0);

  if (deletedIds.length > 0) {
    await db.backups.bulkDelete(deletedIds);
  }

  const remainingCount = await db.backups.count();
  return { deletedIds, reclaimedBytes, remainingCount };
}

import { isDesktopShell } from '../desktop-env';
import { db } from '../db';
import { parseFile } from '../import';
import { decodeText } from '../import/text-file';
import type { IceFileBackend } from '../types';
import type { IceWorkspaceSource, LocalWorkspaceFs } from './workspace-local';

export const ICE_WORKSPACE_PREFIX = 'ice.workspace:';
export const ICE_WORKSPACE_MIGRATION_KEY = 'ice.workspace.migratedToLocal';
export const ICE_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export const ICE_WORKSPACE_MAX_CHARS = 1_000_000;

export interface IceWorkspaceFile {
  path: string;
  size: number;
  updatedAt: number;
  kind?: 'text' | 'binary';
  mime?: string;
  source?: 'upload' | 'generated';
}

export interface IceUploadedFile {
  path: string;
  name: string;
  mime: string;
  size: number;
  text: string;
  totalChars: number;
  truncated: boolean;
  pages?: number;
  blocks?: number;
}

export interface IceWorkspaceMigrationReport {
  version: 1;
  migratedAt: number;
  total: number;
  copied: number;
  skipped: number;
  failed: number;
}

type StoredWorkspaceFile = { content?: string; base64?: string; mime?: string; source?: 'upload' | 'generated'; updatedAt: number };

const WORKSPACE_EXTENSIONS = new Set([
  'md', 'txt', 'json', 'csv', 'tsv', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'tsx', 'jsx',
  'py', 'sql', 'xml', 'yml', 'yaml', 'log', 'tex', 'pdf'
]);
const TEXT_EXTENSIONS = new Set([...WORKSPACE_EXTENSIONS, 'c', 'cpp', 'h', 'java', 'go', 'rs', 'sh', 'toml', 'ini', 'conf']);
TEXT_EXTENSIONS.delete('pdf');
const PARSED_EXTENSIONS = new Set(['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'html', 'htm']);
const RESERVED_NAME = /^(con|aux|prn|nul|com\d|lpt\d)\./i;

function extensionOf(path: string): string {
  const match = /\.([^.]+)$/.exec(path);
  return match ? match[1].toLowerCase() : '';
}

export function normalizeIceWorkspacePath(path: string): string | null {
  if (typeof path !== 'string') return null;
  const clean = path.replace(/\\/g, '/').replace(/^\.\/+/, '').trim();
  if (!clean || clean.length > 200 || clean.startsWith('/') || clean.endsWith('/') || clean.includes('//')) return null;
  const segments = clean.split('/');
  if (segments.length > 6) return null;
  for (const segment of segments) {
    if (!segment || segment.length > 80 || segment === '.' || segment === '..') return null;
    if (segment.startsWith('.') || segment.startsWith(' ') || /[. ]$/.test(segment)) return null;
    if (/[\\:*?"<>|\u0000-\u001f]/.test(segment)) return null;
    if (RESERVED_NAME.test(segment + '.')) return null;
  }
  return clean;
}

export function safeIceWorkspacePath(path: string): boolean {
  const clean = normalizeIceWorkspacePath(path);
  if (!clean) return false;
  return WORKSPACE_EXTENSIONS.has(extensionOf(clean));
}

export function isIceWorkspaceBinaryPath(path: string): boolean {
  return extensionOf(path).toLowerCase() === 'pdf';
}

function cleanFileName(raw: string): string {
  let leaf = String(raw || '').replace(/\\/g, '/').split('/').pop() || '';
  leaf = leaf.replace(/[\u0000-\u001f\u007f\u202a-\u202e]/g, '').replace(/[\\/:*?"<>|]/g, '_').trim();
  leaf = leaf.replace(/^\.+/, '').replace(/[. ]+$/, '');
  return leaf;
}

function safeUniqueBase(raw: string, textOnly = false): { base: string; ext: string } {
  let leaf = cleanFileName(raw);
  if (!leaf) leaf = '上传文件.txt';
  if (textOnly && isIceWorkspaceBinaryPath(leaf)) {
    leaf = leaf.replace(/\.pdf$/i, '') || '上传文件';
  }
  let ext = extensionOf(leaf);
  if (!textOnly && !WORKSPACE_EXTENSIONS.has(ext)) {
    if (!TEXT_EXTENSIONS.has(ext)) ext = 'txt';
    if (!leaf.toLowerCase().endsWith('.' + ext)) leaf = `${leaf}.${ext}`;
  } else if (textOnly && !WORKSPACE_EXTENSIONS.has(ext)) {
    if (!TEXT_EXTENSIONS.has(ext)) ext = 'txt';
    if (!leaf.toLowerCase().endsWith('.' + ext)) leaf = `${leaf}.${ext}`;
  }
  const stem = leaf.slice(0, -(ext.length + 1)) || '文件';
  return { base: stem.slice(0, 90), ext };
}

function keyFor(path: string): string {
  return ICE_WORKSPACE_PREFIX + encodeURIComponent(path);
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function parseStoredFile(raw: string | undefined): StoredWorkspaceFile | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredWorkspaceFile>;
    if (typeof parsed.content !== 'string' && typeof parsed.base64 !== 'string') return null;
    return {
      ...(typeof parsed.content === 'string' ? { content: parsed.content } : {}),
      ...(typeof parsed.base64 === 'string' ? { base64: parsed.base64 } : {}),
      ...(typeof parsed.mime === 'string' ? { mime: parsed.mime } : {}),
      ...(parsed.source === 'upload' || parsed.source === 'generated' ? { source: parsed.source } : {}),
      updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : Date.now()
    };
  } catch {
    return null;
  }
}

async function readRecord(path: string): Promise<StoredWorkspaceFile | null> {
  if (!safeIceWorkspacePath(path)) return null;
  return parseStoredFile((await db.metadata.get(keyFor(path)))?.value);
}

async function listIceWorkspaceFilesFromIdb(): Promise<IceWorkspaceFile[]> {
  const rows = await db.metadata.where('key').startsWith(ICE_WORKSPACE_PREFIX).toArray();
  const files: IceWorkspaceFile[] = [];
  for (const row of rows) {
    let path = '';
    try {
      path = decodeURIComponent(row.key.slice(ICE_WORKSPACE_PREFIX.length));
    } catch {
      continue;
    }
    if (!safeIceWorkspacePath(path) || typeof row.value !== 'string') continue;
    const parsed = parseStoredFile(row.value);
    if (!parsed) continue;
    const binary = typeof parsed.base64 === 'string';
    files.push({
      path,
      size: binary ? Math.floor(parsed.base64!.length * 0.75) : new TextEncoder().encode(parsed.content!).byteLength,
      updatedAt: parsed.updatedAt,
      kind: binary ? 'binary' : 'text',
      ...(binary && parsed.mime ? { mime: parsed.mime } : {}),
      source: parsed.source === 'upload' ? 'upload' : 'generated'
    });
  }
  return files.sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path));
}

async function readIceWorkspaceFileFromIdb(clean: string): Promise<string | null> {
  return (await readRecord(clean))?.content ?? null;
}

async function readIceWorkspaceBinaryFromIdb(clean: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const record = await readRecord(clean);
  if (!record?.base64) return null;
  try {
    return { bytes: decodeBase64Bytes(record.base64), mime: record.mime ?? 'application/octet-stream' };
  } catch {
    return null;
  }
}

async function writeIceWorkspaceFileToIdb(clean: string, content: string, source: IceWorkspaceSource): Promise<IceWorkspaceFile> {
  const updatedAt = Date.now();
  await db.metadata.put({ key: keyFor(clean), value: JSON.stringify({ content, source, updatedAt }) });
  return { path: clean, size: new TextEncoder().encode(content).byteLength, updatedAt, kind: 'text', source };
}

async function writeIceWorkspaceBinaryToIdb(clean: string, bytes: Uint8Array, mime: string, source: IceWorkspaceSource): Promise<IceWorkspaceFile> {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  const updatedAt = Date.now();
  await db.metadata.put({ key: keyFor(clean), value: JSON.stringify({ base64: btoa(binary), mime, source, updatedAt }) });
  return { path: clean, size: bytes.byteLength, updatedAt, kind: 'binary', mime, source };
}

async function deleteIceWorkspaceFileFromIdb(clean: string): Promise<boolean> {
  const existing = await db.metadata.get(keyFor(clean));
  if (!existing) return false;
  await db.metadata.delete(keyFor(clean));
  return true;
}

async function hasMigrationMarker(): Promise<boolean> {
  try {
    return Boolean((await db.metadata.get(ICE_WORKSPACE_MIGRATION_KEY))?.value);
  } catch {
    return false;
  }
}

let migrationInFlight: Promise<IceWorkspaceMigrationReport> | null = null;

function isExistsConflict(error: unknown): boolean {
  return error instanceof Error && /已存在|EXISTS/.test(error.message);
}

async function runMigration(local: LocalWorkspaceFs): Promise<IceWorkspaceMigrationReport> {
  const rows = await db.metadata.where('key').startsWith(ICE_WORKSPACE_PREFIX).toArray();
  const report: IceWorkspaceMigrationReport = {
    version: 1, migratedAt: 0, total: 0, copied: 0, skipped: 0, failed: 0
  };
  const existing = new Set((await local.list()).map((file) => file.path));
  if (!rows.length) {
    report.migratedAt = Date.now();
    await db.metadata.put({ key: ICE_WORKSPACE_MIGRATION_KEY, value: JSON.stringify(report) });
    return report;
  }
  for (const row of rows) {
    let path = '';
    try {
      path = decodeURIComponent(row.key.slice(ICE_WORKSPACE_PREFIX.length));
    } catch {
      continue;
    }
    if (!safeIceWorkspacePath(path) || typeof row.value !== 'string') continue;
    const parsed = parseStoredFile(row.value);
    if (!parsed) continue;
    report.total++;
    if (existing.has(path)) {
      report.skipped++;
      continue;
    }
    try {
      const source: IceWorkspaceSource = parsed.source === 'upload' ? 'upload' : 'generated';
      if (typeof parsed.base64 === 'string') {
        await local.writeBinary(
          path,
          decodeBase64Bytes(parsed.base64),
          parsed.mime ?? (isIceWorkspaceBinaryPath(path) ? 'application/pdf' : 'application/octet-stream'),
          source,
          'create'
        );
      } else if (typeof parsed.content === 'string') {
        await local.writeText(path, parsed.content, source, 'create');
      } else {
        continue;
      }
      existing.add(path);
      report.copied++;
    } catch (error) {
      if (isExistsConflict(error)) {
        existing.add(path);
        report.skipped++;
      } else {
        report.failed++;
      }
    }
  }
  if (report.failed === 0) {
    report.migratedAt = Date.now();
    await db.metadata.put({ key: ICE_WORKSPACE_MIGRATION_KEY, value: JSON.stringify(report) });
  }
  return report;
}

async function ensureLocalWorkspaceMigrated(local: LocalWorkspaceFs): Promise<void> {
  if (await hasMigrationMarker()) return;
  if (!migrationInFlight) {
    migrationInFlight = runMigration(local).finally(() => { migrationInFlight = null; });
  }
  try {
    await migrationInFlight;
  } catch {
    // A failed migration must never block local workspace reads or writes.
  }
}

type LocalResult<T> = { ok: true; value: T } | { ok: false };

async function runLocal<T>(run: (local: LocalWorkspaceFs) => Promise<T>): Promise<LocalResult<T>> {
  if (!isDesktopShell()) return { ok: false };
  let mod: typeof import('./workspace-local');
  try {
    mod = await import('./workspace-local');
  } catch {
    return { ok: false };
  }
  try {
    const local = mod.localWorkspaceFs();
    await ensureLocalWorkspaceMigrated(local);
    return { ok: true, value: await run(local) };
  } catch (error) {
    if (mod.isLocalWorkspaceUnavailable(error)) return { ok: false };
    throw error;
  }
}

export async function migrateIceWorkspaceToLocal(): Promise<IceWorkspaceMigrationReport | null> {
  if (!isDesktopShell()) return null;
  let mod: typeof import('./workspace-local');
  try {
    mod = await import('./workspace-local');
  } catch {
    return null;
  }
  try {
    return await runMigration(mod.localWorkspaceFs());
  } catch (error) {
    if (mod.isLocalWorkspaceUnavailable(error)) return null;
    throw error;
  }
}

export async function listIceWorkspaceFiles(): Promise<IceWorkspaceFile[]> {
  const local = await runLocal((fs) => fs.list());
  if (!local.ok) return listIceWorkspaceFilesFromIdb();
  if (await hasMigrationMarker()) return local.value;
  const localPaths = new Set(local.value.map((file) => file.path));
  const idb = await listIceWorkspaceFilesFromIdb();
  return [...local.value, ...idb.filter((file) => !localPaths.has(file.path))]
    .sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path));
}

export async function readIceWorkspaceFile(path: string): Promise<string | null> {
  const clean = normalizeIceWorkspacePath(path) ?? path;
  if (!safeIceWorkspacePath(clean)) return null;
  const local = await runLocal((fs) => fs.readText(clean));
  if (local.ok) {
    if (local.value !== null) return local.value;
    if (await hasMigrationMarker()) return null;
    return readIceWorkspaceFileFromIdb(clean);
  }
  return readIceWorkspaceFileFromIdb(clean);
}

export async function readIceWorkspaceBinary(path: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const clean = normalizeIceWorkspacePath(path) ?? path;
  if (!safeIceWorkspacePath(clean)) return null;
  const local = await runLocal((fs) => fs.readBinary(clean));
  if (local.ok) {
    if (local.value) return local.value;
    if (await hasMigrationMarker()) return null;
    return readIceWorkspaceBinaryFromIdb(clean);
  }
  return readIceWorkspaceBinaryFromIdb(clean);
}

/** Extracts readable text from a PDF stored in the workspace, for files.read on binary documents. */
export async function readIceWorkspaceBinaryText(path: string): Promise<string | null> {
  const binary = await readIceWorkspaceBinary(path);
  if (!binary) return null;
  try {
    const { parseFile } = await import('../import');
    const name = path.split('/').pop() || 'document.pdf';
    const file = new File([binary.bytes.slice().buffer], name, { type: binary.mime || 'application/pdf' });
    const parsed = await parseFile(file);
    const text = parsed.article.rawMarkdown?.trim() || parsed.article.blocks.map((block) => block.text).filter(Boolean).join('\n\n');
    return text || null;
  } catch {
    return null;
  }
}

export async function writeIceWorkspaceFile(path: string, content: string, source: 'upload' | 'generated' = 'generated'): Promise<IceWorkspaceFile> {
  const clean = normalizeIceWorkspacePath(path);
  if (!clean || !safeIceWorkspacePath(clean)) throw new Error('文件名或扩展名不允许');
  if (isIceWorkspaceBinaryPath(clean)) throw new Error('PDF 等二进制文件请使用对应导出工具');
  if (typeof content !== 'string') throw new Error('文件内容必须是文本');
  if (content.length > ICE_WORKSPACE_MAX_CHARS) throw new Error(`文件内容过长，超过了工作区单文件上限（${ICE_WORKSPACE_MAX_CHARS} 字）`);
  const local = await runLocal((fs) => fs.writeText(clean, content, source));
  if (local.ok) return local.value;
  return writeIceWorkspaceFileToIdb(clean, content, source);
}

export async function writeIceWorkspaceBinary(path: string, bytes: Uint8Array, mime: string): Promise<IceWorkspaceFile> {
  const clean = normalizeIceWorkspacePath(path);
  if (!clean || !safeIceWorkspacePath(clean)) throw new Error('文件名或扩展名不允许');
  if (bytes.byteLength > ICE_UPLOAD_MAX_BYTES) throw new Error('文件超过 25 MB 限制');
  const local = await runLocal((fs) => fs.writeBinary(clean, bytes, mime, 'generated'));
  if (local.ok) return local.value;
  return writeIceWorkspaceBinaryToIdb(clean, bytes, mime, 'generated');
}

export async function updateIceWorkspaceFile(path: string, rawName: string, text: string): Promise<IceWorkspaceFile> {
  return writeIceWorkspaceFile(path || rawName, text);
}

export async function deleteIceWorkspaceFile(path: string): Promise<boolean> {
  const clean = normalizeIceWorkspacePath(path) ?? path;
  if (!safeIceWorkspacePath(clean)) return false;
  const local = await runLocal((fs) => fs.delete(clean));
  if (local.ok) {
    if (local.value) return true;
    if (await hasMigrationMarker()) return false;
    return deleteIceWorkspaceFileFromIdb(clean);
  }
  return deleteIceWorkspaceFileFromIdb(clean);
}

async function availablePath(name: string, textOnly = false): Promise<string> {
  const { base, ext } = safeUniqueBase(name, textOnly);
  const existing = new Set((await listIceWorkspaceFiles()).map(file => file.path));
  let candidate = `${base}.${ext}`;
  for (let i = 2; existing.has(candidate) && i < 1000; i++) {
    candidate = `${base.slice(0, 86)}-${i}.${ext}`;
  }
  return candidate;
}

async function extractUploadText(file: File, extension: string): Promise<{ text: string; pages?: number; blocks?: number }> {
  if (extension === 'txt' || extension === 'md' || (TEXT_EXTENSIONS.has(extension) && !PARSED_EXTENSIONS.has(extension))) {
    return { text: decodeText(new Uint8Array(await file.arrayBuffer())) };
  }
  if (PARSED_EXTENSIONS.has(extension)) {
    const parsed = await parseFile(file);
    const raw = parsed.article.rawMarkdown?.trim();
    const text = raw || parsed.article.blocks.map(block => block.text).filter(Boolean).join('\n\n');
    return {
      text,
      ...(parsed.article.pageCount ? { pages: parsed.article.pageCount } : {}),
      blocks: parsed.article.blocks.length
    };
  }
  if (file.type.startsWith('text/')) {
    return { text: decodeText(new Uint8Array(await file.arrayBuffer())) };
  }
  throw new Error('暂不支持这种文件，请上传 PDF、DOCX、PPTX、XLSX、CSV、TXT、MD、HTML 或常见代码文本');
}

export async function saveIceWorkspaceText(rawName: string, text: string): Promise<IceWorkspaceFile> {
  if (typeof text !== 'string' || !text.trim()) throw new Error('文件内容不能为空');
  const path = await availablePath(rawName || '上传文件.txt');
  return writeIceWorkspaceFile(path, text.slice(0, ICE_WORKSPACE_MAX_CHARS), 'upload');
}

export async function importIceWorkspaceFile(file: File): Promise<IceUploadedFile> {
  if (!file || !file.name) throw new Error('请选择要上传的文件');
  if (file.size > ICE_UPLOAD_MAX_BYTES) throw new Error('单个文件不能超过 25 MB，请压缩或拆分后再上传');
  const original = cleanFileName(file.name) || '上传文件.txt';
  const extension = extensionOf(original);
  let extracted: { text: string; pages?: number; blocks?: number };
  try {
    extracted = await extractUploadText(file, extension);
  } catch (error) {
    if (error instanceof Error && error.message.trim()) throw error;
    throw new Error('无法读取这个文件，请确认文件未损坏');
  }
  let fullText = extracted.text;
  fullText = fullText.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  if (!fullText.trim()) throw new Error('文件里没有可读取的文字');
  const truncated = fullText.length > ICE_WORKSPACE_MAX_CHARS;
  const text = truncated ? fullText.slice(0, ICE_WORKSPACE_MAX_CHARS) : fullText;
  const path = await availablePath(original, true);
  await writeIceWorkspaceFile(path, text, 'upload');
  return {
    path,
    name: original,
    mime: file.type || 'text/plain',
    size: file.size,
    text,
    totalChars: fullText.length,
    truncated,
    ...(extracted.pages ? { pages: extracted.pages } : {}),
    ...(extracted.blocks !== undefined ? { blocks: extracted.blocks } : {})
  };
}

export const iceWorkspaceBackend: IceFileBackend = {
  async read(path) {
    return readIceWorkspaceFile(path);
  },
  async compareAndWrite(path, expected, next) {
    const clean = normalizeIceWorkspacePath(path) ?? path;
    if (!safeIceWorkspacePath(clean)) return false;
    const current = await readIceWorkspaceFile(clean);
    if (current !== expected) return false;
    if (next === null) return deleteIceWorkspaceFile(clean);
    await writeIceWorkspaceFile(clean, next);
    return true;
  },
  async list() {
    return listIceWorkspaceFiles();
  }
};
import { db } from '../db';
import { parseFile } from '../import';
import { decodeText } from '../import/text-file';
import type { IceFileBackend } from '../types';

export const ICE_WORKSPACE_PREFIX = 'ice.workspace:';
export const ICE_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export const ICE_WORKSPACE_MAX_CHARS = 300_000;

export interface IceWorkspaceFile {
  path: string;
  size: number;
  updatedAt: number;
}

export interface IceUploadedFile {
  path: string;
  name: string;
  mime: string;
  size: number;
  text: string;
  totalChars: number;
  truncated: boolean;
}

type StoredWorkspaceFile = { content: string; updatedAt: number };

const WORKSPACE_EXTENSIONS = new Set([
  'md', 'txt', 'json', 'csv', 'tsv', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'tsx', 'jsx',
  'py', 'sql', 'xml', 'yml', 'yaml', 'log', 'tex'
]);
const TEXT_EXTENSIONS = new Set([...WORKSPACE_EXTENSIONS, 'c', 'cpp', 'h', 'java', 'go', 'rs', 'sh', 'toml', 'ini', 'conf']);
const PARSED_EXTENSIONS = new Set(['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'html', 'htm']);
const RESERVED_NAME = /^(con|aux|prn|nul|com\d|lpt\d)\./i;

function extensionOf(path: string): string {
  const match = /\.([^.]+)$/.exec(path);
  return match ? match[1].toLowerCase() : '';
}

export function safeIceWorkspacePath(path: string): boolean {
  if (typeof path !== 'string' || path.length > 120) return false;
  if (!/^[\p{L}\p{N}_ -][\p{L}\p{N}_ .-]{0,119}$/u.test(path)) return false;
  if (path.includes('..') || path.startsWith('.') || /[\\/:*?"<>|]/.test(path) || /[\u0000-\u001f]/.test(path)) return false;
  if (RESERVED_NAME.test(path)) return false;
  return WORKSPACE_EXTENSIONS.has(extensionOf(path));
}

function cleanFileName(raw: string): string {
  let leaf = String(raw || '').replace(/\\/g, '/').split('/').pop() || '';
  leaf = leaf.replace(/[\u0000-\u001f\u007f\u202a-\u202e]/g, '').replace(/[\\/:*?"<>|]/g, '_').trim();
  leaf = leaf.replace(/^\.+/, '').replace(/[. ]+$/, '');
  return leaf;
}

function safeUniqueBase(raw: string): { base: string; ext: string } {
  let leaf = cleanFileName(raw);
  if (!leaf) leaf = '上传文件.txt';
  let ext = extensionOf(leaf);
  if (!WORKSPACE_EXTENSIONS.has(ext)) {
    if (!TEXT_EXTENSIONS.has(ext)) ext = 'txt';
    if (!leaf.toLowerCase().endsWith('.' + ext)) leaf = `${leaf}.${ext}`;
  }
  const stem = leaf.slice(0, -(ext.length + 1)) || '文件';
  return { base: stem.slice(0, 90), ext };
}

function keyFor(path: string): string {
  return ICE_WORKSPACE_PREFIX + encodeURIComponent(path);
}

async function readRecord(path: string): Promise<StoredWorkspaceFile | null> {
  if (!safeIceWorkspacePath(path)) return null;
  const raw = (await db.metadata.get(keyFor(path)))?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredWorkspaceFile>;
    if (typeof parsed.content !== 'string') return null;
    return { content: parsed.content, updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : Date.now() };
  } catch {
    return null;
  }
}

export async function listIceWorkspaceFiles(): Promise<IceWorkspaceFile[]> {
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
    try {
      const parsed = JSON.parse(row.value) as Partial<StoredWorkspaceFile>;
      if (typeof parsed.content !== 'string') continue;
      files.push({
        path,
        size: new TextEncoder().encode(parsed.content).byteLength,
        updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : 0
      });
    } catch {
      // Ignore malformed rows from older builds.
    }
  }
  return files.sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path));
}

export async function readIceWorkspaceFile(path: string): Promise<string | null> {
  return (await readRecord(path))?.content ?? null;
}

export async function writeIceWorkspaceFile(path: string, content: string): Promise<IceWorkspaceFile> {
  if (!safeIceWorkspacePath(path)) throw new Error('文件名或扩展名不允许');
  if (typeof content !== 'string') throw new Error('文件内容必须是文本');
  if (content.length > ICE_WORKSPACE_MAX_CHARS) throw new Error('文件内容过长，超过了工作区单文件限制');
  const updatedAt = Date.now();
  await db.metadata.put({ key: keyFor(path), value: JSON.stringify({ content, updatedAt }) });
  return { path, size: new TextEncoder().encode(content).byteLength, updatedAt };
}

export async function deleteIceWorkspaceFile(path: string): Promise<boolean> {
  if (!safeIceWorkspacePath(path)) return false;
  const existing = await db.metadata.get(keyFor(path));
  if (!existing) return false;
  await db.metadata.delete(keyFor(path));
  return true;
}

async function availablePath(name: string): Promise<string> {
  const { base, ext } = safeUniqueBase(name);
  const existing = new Set((await listIceWorkspaceFiles()).map(file => file.path));
  let candidate = `${base}.${ext}`;
  for (let i = 2; existing.has(candidate) && i < 1000; i++) {
    candidate = `${base.slice(0, 86)}-${i}.${ext}`;
  }
  return candidate;
}

async function extractUploadText(file: File, extension: string): Promise<string> {
  if (extension === 'txt' || extension === 'md' || (TEXT_EXTENSIONS.has(extension) && !PARSED_EXTENSIONS.has(extension))) {
    return decodeText(new Uint8Array(await file.arrayBuffer()));
  }
  if (PARSED_EXTENSIONS.has(extension)) {
    const parsed = await parseFile(file);
    const raw = parsed.article.rawMarkdown?.trim();
    if (raw) return raw;
    return parsed.article.blocks.map(block => block.text).filter(Boolean).join('\n\n');
  }
  if (file.type.startsWith('text/')) {
    return decodeText(new Uint8Array(await file.arrayBuffer()));
  }
  throw new Error('暂不支持这种文件，请上传 PDF、DOCX、PPTX、XLSX、CSV、TXT、MD、HTML 或常见代码文本');
}

export async function saveIceWorkspaceText(rawName: string, text: string): Promise<IceWorkspaceFile> {
  if (typeof text !== 'string' || !text.trim()) throw new Error('文件内容不能为空');
  const path = await availablePath(rawName || '上传文件.txt');
  return writeIceWorkspaceFile(path, text.slice(0, ICE_WORKSPACE_MAX_CHARS));
}

export async function importIceWorkspaceFile(file: File): Promise<IceUploadedFile> {
  if (!file || !file.name) throw new Error('请选择要上传的文件');
  if (file.size > ICE_UPLOAD_MAX_BYTES) throw new Error('单个文件不能超过 25 MB，请压缩或拆分后再上传');
  const original = cleanFileName(file.name) || '上传文件.txt';
  const extension = extensionOf(original);
  let fullText: string;
  try {
    fullText = await extractUploadText(file, extension);
  } catch (error) {
    if (error instanceof Error && error.message.trim()) throw error;
    throw new Error('无法读取这个文件，请确认文件未损坏');
  }
  fullText = fullText.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  if (!fullText.trim()) throw new Error('文件里没有可读取的文字');
  const truncated = fullText.length > ICE_WORKSPACE_MAX_CHARS;
  const text = truncated ? fullText.slice(0, ICE_WORKSPACE_MAX_CHARS) : fullText;
  const path = await availablePath(original);
  await writeIceWorkspaceFile(path, text);
  return {
    path,
    name: original,
    mime: file.type || 'text/plain',
    size: file.size,
    text,
    totalChars: fullText.length,
    truncated
  };
}

export const iceWorkspaceBackend: IceFileBackend = {
  async read(path) {
    return readIceWorkspaceFile(path);
  },
  async compareAndWrite(path, expected, next) {
    if (!safeIceWorkspacePath(path)) return false;
    const current = await readIceWorkspaceFile(path);
    if (current !== expected) return false;
    if (next === null) return deleteIceWorkspaceFile(path);
    await writeIceWorkspaceFile(path, next);
    return true;
  },
  async list() {
    return listIceWorkspaceFiles();
  }
};
import { api } from '../storage/api';
import {
  isIceWorkspaceBinaryPath,
  safeIceWorkspacePath,
  type IceWorkspaceFile
} from './workspace';

export type IceWorkspaceSource = 'upload' | 'generated';
export type IceWorkspaceWriteMode = 'create' | 'overwrite';

export class LocalWorkspaceUnavailableError extends Error {
  constructor(message = '本地服务不可用') {
    super(message);
    this.name = 'LocalWorkspaceUnavailableError';
  }
}

export function isLocalWorkspaceUnavailable(error: unknown): boolean {
  if (error instanceof LocalWorkspaceUnavailableError) return true;
  if (typeof DOMException !== 'undefined' && error instanceof DOMException &&
    (error.name === 'TimeoutError' || error.name === 'AbortError')) return true;
  if (error instanceof TypeError) return true;
  const message = error instanceof Error ? error.message : '';
  return /缺少本地服务令牌|本地服务令牌无效|请求来源无效|Failed to fetch|fetch failed|NetworkError|Load failed/i.test(message);
}

export interface LocalWorkspaceFs {
  list(): Promise<IceWorkspaceFile[]>;
  readText(path: string): Promise<string | null>;
  readBinary(path: string): Promise<{ bytes: Uint8Array; mime: string } | null>;
  writeText(path: string, content: string, source: IceWorkspaceSource, mode?: IceWorkspaceWriteMode): Promise<IceWorkspaceFile>;
  writeBinary(path: string, bytes: Uint8Array, mime: string, source: IceWorkspaceSource, mode?: IceWorkspaceWriteMode): Promise<IceWorkspaceFile>;
  delete(path: string): Promise<boolean>;
}

interface ServerListEntry {
  path: string;
  type?: string;
  size?: number;
  mtimeMs?: number;
  updatedAt?: number;
  kind?: string;
  mime?: string;
  source?: string;
}

interface ServerWriteResult {
  path?: string;
  bytes?: number;
  updatedAt?: number;
  kind?: string;
  mime?: string;
  source?: string;
}

interface ServerReadTextResult {
  content?: string;
  hasMore?: boolean;
  nextOffset?: number;
}

interface ServerReadBinaryResult {
  base64?: string;
  mime?: string;
  source?: string;
}

function mimeForPath(path: string): string {
  return /\.pdf$/i.test(path) ? 'application/pdf' : 'application/octet-stream';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function call<T>(op: string, body: Record<string, unknown>): Promise<T> {
  try {
    return await api<T>('/file-tools/' + op, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch (error) {
    if (isLocalWorkspaceUnavailable(error) && !(error instanceof LocalWorkspaceUnavailableError)) {
      throw new LocalWorkspaceUnavailableError(error instanceof Error ? error.message : undefined);
    }
    throw error;
  }
}

function timestampOf(entry: { updatedAt?: number; mtimeMs?: number }): number {
  if (Number.isFinite(entry.updatedAt)) return Number(entry.updatedAt);
  if (Number.isFinite(entry.mtimeMs)) return Number(entry.mtimeMs);
  return 0;
}

async function list(): Promise<IceWorkspaceFile[]> {
  const files: IceWorkspaceFile[] = [];
  let offset = 0;
  for (let page = 0; page < 100; page++) {
    const result = await call<{ entries?: ServerListEntry[]; hasMore?: boolean }>('list', {
      recursive: true, limit: 1000, offset
    });
    const entries = Array.isArray(result?.entries) ? result.entries : [];
    for (const entry of entries) {
      if (entry.type !== 'file' || typeof entry.path !== 'string' || !safeIceWorkspacePath(entry.path)) continue;
      const binary = entry.kind === 'binary' || isIceWorkspaceBinaryPath(entry.path);
      files.push({
        path: entry.path,
        size: typeof entry.size === 'number' ? entry.size : 0,
        updatedAt: timestampOf(entry),
        kind: binary ? 'binary' : 'text',
        ...(binary ? { mime: entry.mime || mimeForPath(entry.path) } : {}),
        source: entry.source === 'upload' ? 'upload' : 'generated'
      });
    }
    if (!result?.hasMore || !entries.length) break;
    offset += entries.length;
  }
  return files.sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path));
}

async function readText(path: string): Promise<string | null> {
  if (isIceWorkspaceBinaryPath(path)) return null;
  let offset = 0;
  let out = '';
  try {
    for (let page = 0; page < 100; page++) {
      const result = await call<ServerReadTextResult | null>('read', {
        path, offset, limit: 200000, optional: true
      });
      if (result === null) return null;
      const content = typeof result?.content === 'string' ? result.content : '';
      out += content;
      if (!result?.hasMore) return out;
      const next = Number.isFinite(result.nextOffset) ? Number(result.nextOffset) : offset + content.length;
      if (next <= offset) return out;
      offset = next;
    }
    return out;
  } catch (error) {
    if (error instanceof Error && /不是纯文本|请使用 extract/.test(error.message)) return null;
    throw error;
  }
}

async function readBinary(path: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!isIceWorkspaceBinaryPath(path)) return null;
  const result = await call<ServerReadBinaryResult | null>('read', {
    path, encoding: 'base64', optional: true
  });
  if (!result || typeof result.base64 !== 'string') return null;
  try {
    return {
      bytes: base64ToBytes(result.base64),
      mime: typeof result.mime === 'string' && result.mime ? result.mime : mimeForPath(path)
    };
  } catch {
    return null;
  }
}

async function writeText(
  path: string, content: string, source: IceWorkspaceSource, mode: IceWorkspaceWriteMode = 'overwrite'
): Promise<IceWorkspaceFile> {
  const result = await call<ServerWriteResult>('write', { path, content, encoding: 'utf8', mode, source });
  return {
    path: result?.path || path,
    size: Number.isFinite(result?.bytes) ? Number(result.bytes) : new TextEncoder().encode(content).byteLength,
    updatedAt: Number.isFinite(result?.updatedAt) ? Number(result.updatedAt) : Date.now(),
    kind: 'text',
    source: result?.source === 'upload' ? 'upload' : source
  };
}

async function writeBinary(
  path: string, bytes: Uint8Array, mime: string, source: IceWorkspaceSource, mode: IceWorkspaceWriteMode = 'overwrite'
): Promise<IceWorkspaceFile> {
  const result = await call<ServerWriteResult>('write', {
    path, content: bytesToBase64(bytes), encoding: 'base64', mode, source, mime
  });
  return {
    path: result?.path || path,
    size: Number.isFinite(result?.bytes) ? Number(result.bytes) : bytes.byteLength,
    updatedAt: Number.isFinite(result?.updatedAt) ? Number(result.updatedAt) : Date.now(),
    kind: 'binary',
    mime: typeof result?.mime === 'string' && result.mime ? result.mime : mime || mimeForPath(path),
    source: result?.source === 'upload' ? 'upload' : source
  };
}

async function remove(path: string): Promise<boolean> {
  const result = await call<{ deleted?: boolean } | null>('delete', { path, optional: true });
  return result?.deleted === true;
}

const fs: LocalWorkspaceFs = {
  list,
  readText,
  readBinary,
  writeText,
  writeBinary,
  delete: remove
};

export function localWorkspaceFs(): LocalWorkspaceFs {
  return fs;
}

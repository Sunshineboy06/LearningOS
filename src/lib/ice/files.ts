import type { IceExecutionOptions, IceFileBackend, IceFileGrant, IceFileListItem, IceToolResult } from '../types';
import { effectResult, success } from './gateway';
import { fail } from './manifest';
import { iceWorkspaceBackend, safeIceWorkspacePath } from './workspace';

type Grant = IceFileGrant & { content: string; before: string | null; };
const grants = new Map<string, Grant>();
const edits = new Map<string, Grant>();
let backend: IceFileBackend | undefined;
const busy = new Set<string>();
const pending = new Set<{ sessionId: string; }>();
const audit: Array<{ sessionId: string; path: string; action: string; at: number; ok: boolean; }> = [];
export function setIceFileBackend(next?: IceFileBackend) {
  backend = next;
  pending.clear();
  grants.clear();
  edits.clear();
  audit.length = 0;
}
export function revokeIceFileSession(id: string) {
  for (const p of pending) if (p.sessionId === id) pending.delete(p);
  for (const store of [grants, edits]) for (const [key, g] of store) if (g.sessionId === id) store.delete(key);
}

// Only leaf names inside a directory explicitly selected by the host are accepted.
function safeDirectoryPath(path: string) {
  return /^[\p{L}\p{N}_ -][\p{L}\p{N}_ .-]{0,119}\.(md|txt|json)$/iu.test(path)
    && !/^(con|aux|prn|nul|com\d|lpt\d)\./i.test(path) && !path.includes('..');
}

export async function fileTool(name: string, args: Record<string, unknown>, opts: IceExecutionOptions): Promise<IceToolResult> {
  const sessionId = opts.sessionId;
  if (!sessionId) return fail('denied', '需要当前会话');
  if (name === 'files.list_operations') return success(audit.filter(e => e.sessionId === sessionId));
  const directoryMode = backend !== undefined;
  const fs = backend ?? iceWorkspaceBackend;
  const allowedPath = (path: string) => directoryMode ? safeDirectoryPath(path) : safeIceWorkspacePath(path);
  const a = args as Record<string, string>;
  if (name === 'files.list') {
    const list = fs.list ? await fs.list() : [];
    return success({ files: list.slice(0, 100), source: directoryMode ? 'folder' : 'workspace' });
  }
  if (name === 'files.read') {
    if (!a.path || !allowedPath(a.path)) return fail('denied', '文件名不允许');
    const content = await fs.read(a.path);
    if (content === null) return fail('not_found', '工作区中没有这个文件');
    const truncated = content.length > 20000;
    return success({
      path: a.path,
      content: truncated ? content.slice(0, 20000) : content,
      totalChars: content.length,
      truncated
    });
  }
  const undo = name === 'files.undo';
  const permission = name === 'files.request_permission';
  const store = undo ? edits : grants;
  const key = undo ? a.undoToken : a.grantId;
  const grant = store.get(key);
  const path = undo ? grant?.path : a.path;
  if (!path || !allowedPath(path) || busy.has(path)) return fail('denied', '文件名不允许或正在操作');
  const entry = { sessionId, path, action: name, at: Date.now(), ok: false };
  const ticket = { sessionId };
  pending.add(ticket);
  busy.add(path);
  try {
    if (permission) {
      if (a.operation === 'edit' && !a.diff?.trim()) return fail('invalid_input', '编辑前需要提供差异说明', ['diff']);
      const reply = await effectResult({ type: 'request_authorization', target: name, params: { ...args, preview: a.content }, stepLabel: '确认文件操作' }, opts);
      if (!reply.ok) return reply;
      if (!pending.has(ticket)) return fail('expired', '会话已结束');
      const approved = reply.data as { scope?: string; };
      const scope = approved.scope === 'session' && a.scope === 'session' ? 'session' : 'once';
      const before = await fs.read(path).catch(() => null);
      if ((a.operation === 'create') !== (before === null)) return fail('conflict', '文件存在状态与操作不匹配');
      if (fs !== (backend ?? iceWorkspaceBackend) || !pending.has(ticket) || opts.signal?.aborted) return fail('cancelled', '已停止');
      const grantId = crypto.randomUUID();
      const expiresAt = Date.now() + (scope === 'once' ? 60_000 : 900_000);
      grants.set(grantId, { operation: a.operation as Grant['operation'], purpose: a.purpose, preview: a.content, scope, path, sessionId, grantId, expiresAt, before, content: a.content });
      entry.ok = true;
      return success({ grantId, scope, expiresAt });
    }
    if (!grant || grant.sessionId !== sessionId || grant.path !== path ||
      (!undo && (name !== 'files.' + grant.operation || grant.content !== a.content))) return fail('denied', '授权不匹配');
    if (grant.expiresAt <= Date.now()) { store.delete(key); return fail('expired', '授权已过期'); }
    if (undo) {
      const reply = await effectResult({ type: 'request_authorization', target: name, params: { path, operation: 'undo' }, stepLabel: '撤销文件修改' }, opts);
      if (!reply.ok) return reply;
    }
    if (fs !== (backend ?? iceWorkspaceBackend) || store.get(key) !== grant || grant.expiresAt <= Date.now()) return fail('expired', '授权已失效');
    opts.signal?.throwIfAborted();
    if (undo || grant.scope === 'once') store.delete(key);
    if (!await fs.compareAndWrite(path, undo ? grant.content : grant.before, undo ? grant.before : grant.content)) return fail('conflict', '文件已变化，请重新确认');
    entry.ok = true;
    if (undo) return { ok: true, data: { path, undone: true }, summary: `已撤销 ${path}` };
    const undoToken = crypto.randomUUID();
    if (fs === (backend ?? iceWorkspaceBackend) && pending.has(ticket)) edits.set(undoToken, { ...grant, expiresAt: Date.now() + 900_000 });
    return {
      ok: true,
      data: { path, ...(directoryMode ? {} : { workspace: true }) },
      summary: `${name === 'files.create' ? '已生成' : '已保存'} ${path}`,
      undoToken
    };
  } finally {
    pending.delete(ticket);
    busy.delete(path);
    if (fs === (backend ?? iceWorkspaceBackend)) audit.push(entry);
    if (audit.length > 100) audit.shift();
    for (const cache of [grants, edits]) for (const [id, g] of cache) if (g.expiresAt <= Date.now()) cache.delete(id);
  }
}


// The UI passes an already selected directory handle. Never request or enumerate a directory here.
export function createIceDirectoryBackend(directory: FileSystemDirectoryHandle): IceFileBackend {
  async function read(path: string) {
    if (!safeDirectoryPath(path)) throw new Error('文件名不允许');
    try {
      const handle = await directory.getFileHandle(path);
      const file = await handle.getFile();
      if (file.size > 1024 * 1024) throw new Error('文件过大');
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      if (text.includes('\0')) throw new Error('仅支持文本文件');
      return text;
    } catch (error) {
      if ((error as Error).name === 'NotFoundError') return null;
      throw error;
    }
  }
  return {
    read,
    async list(): Promise<IceFileListItem[]> {
      const out: IceFileListItem[] = [];
      const iterator = (directory as unknown as { values?: () => AsyncIterable<FileSystemHandle> }).values?.();
      if (!iterator) return out;
      for await (const handle of iterator) {
        if (handle.kind !== 'file' || !safeDirectoryPath(handle.name)) continue;
        try {
          const file = await (handle as FileSystemFileHandle).getFile();
          if (file.size > 1024 * 1024) continue;
          out.push({ path: handle.name, size: file.size, updatedAt: file.lastModified });
        } catch {
          // Skip unreadable entries.
        }
        if (out.length >= 100) break;
      }
      return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.path.localeCompare(b.path));
    },
    async compareAndWrite(path, expected, next) {
      if (!safeDirectoryPath(path) || await read(path) !== expected) return false;
      if (next === null) {
        if (expected === null) return false;
        await directory.removeEntry(path);
        return true;
      }
      const handle = await directory.getFileHandle(path, { create: expected === null });
      const writer = await handle.createWritable();
      try {
        if (await read(path) !== (expected ?? '')) {
          await writer.abort();
          return false;
        }
        await writer.write(next);
        await writer.close();
        return true;
      } catch (error) {
        await writer.abort().catch(() => { });
        throw error;
      }
    }
  };
}

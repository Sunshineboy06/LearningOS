import type { IceExecutionOptions, IceFileBackend, IceFileGrant, IceFileListItem, IceToolResult } from '../types';
import { effectResult, success } from './gateway';
import { capability, fail } from './manifest';
import {
  deleteIceWorkspaceFile,
  iceWorkspaceBackend,
  isIceWorkspaceBinaryPath,
  normalizeIceWorkspacePath,
  readIceWorkspaceBinary,
  readIceWorkspaceBinaryText,
  readIceWorkspaceFile,
  safeIceWorkspacePath,
  writeIceWorkspaceBinary
} from './workspace';

type Grant = IceFileGrant & { content: string; before: string | null; };
type UndoRecord = {
  sessionId: string; path: string; afterPath?: string; before: string | null; after: string | null;
  kind: 'write' | 'move' | 'delete'; createdAt: number; expiresAt: number; direct: boolean;
  binary?: { bytes: Uint8Array; mime: string } | null;
};
let undoSeq = 0;
function rememberUndo(token: string, record: Omit<UndoRecord, 'createdAt' | 'expiresAt'>) {
  undoRecords.set(token, { ...record, createdAt: Date.now() + (++undoSeq) * 0.001, expiresAt: Number.POSITIVE_INFINITY });
}
const grants = new Map<string, Grant>();
const undoRecords = new Map<string, UndoRecord>();
const sessionWrites = new Set<string>();
const sessionDeletes = new Set<string>();
let backend: IceFileBackend | undefined;
const busy = new Set<string>();
const pending = new Set<{ sessionId: string; }>();
const audit: Array<{ sessionId: string; path: string; action: string; at: number; ok: boolean; }> = [];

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

export function setIceFileBackend(next?: IceFileBackend) {
  backend = next;
  pending.clear();
  grants.clear();
  undoRecords.clear();
  sessionWrites.clear();
  sessionDeletes.clear();
  audit.length = 0;
}
export function revokeIceFileSession(id: string) {
  for (const p of pending) if (p.sessionId === id) pending.delete(p);
  sessionWrites.delete(id);
  sessionDeletes.delete(id);
  for (const store of [grants, undoRecords]) for (const [key, g] of store) if (g.sessionId === id) store.delete(key);
}

// Only leaf names inside a directory explicitly selected by the host are accepted.
function safeDirectoryPath(path: string) {
  return /^[\p{L}\p{N}_ -][\p{L}\p{N}_ .-]{0,119}\.(md|txt|json)$/iu.test(path)
    && !/^(con|aux|prn|nul|com\d|lpt\d)\./i.test(path) && !path.includes('..');
}

const DEFAULT_READ_LIMIT = 80_000;
const MAX_READ_LIMIT = 300_000;

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineNumberAt(starts: number[], offset: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

function readChunk(content: string, args: Record<string, unknown>, defaultLimit = DEFAULT_READ_LIMIT) {
  const starts = lineStarts(content);
  const totalLines = starts.length;
  let start = 0;
  let end = content.length;
  let startLine = 1;
  let endLine = totalLines;
  const sLine = Number.isInteger(args.startLine) ? Math.max(1, args.startLine as number) : undefined;
  const eLine = Number.isInteger(args.endLine) ? Math.max(1, args.endLine as number) : undefined;
  if (sLine !== undefined || eLine !== undefined) {
    startLine = Math.min(Math.max(sLine ?? 1, 1), totalLines);
    endLine = Math.min(Math.max(eLine ?? totalLines, startLine), totalLines);
    start = starts[startLine - 1];
    const endPos = starts[endLine];
    end = endPos === undefined ? content.length : endPos;
  } else {
    const offset = Math.max(0, Number.isInteger(args.offset) ? args.offset as number : 0);
    const limit = Math.min(MAX_READ_LIMIT, Math.max(200, Number.isInteger(args.limit) ? args.limit as number : defaultLimit));
    start = Math.min(offset, content.length);
    end = Math.min(content.length, start + limit);
    startLine = lineNumberAt(starts, start);
    endLine = lineNumberAt(starts, Math.max(start, end - 1));
  }
  const slice = content.slice(start, end);
  return {
    content: slice, offset: start, startLine, endLine, totalLines, totalChars: content.length,
    nextOffset: end, hasMore: end < content.length, truncated: end < content.length
  };
}

function diffSummary(before: string, after: string): string {
  const lines = before.split('\n');
  const next = after.split('\n');
  let removed = 0, added = 0;
  const max = Math.max(lines.length, next.length);
  for (let i = 0; i < max; i++) {
    if (lines[i] === next[i]) continue;
    if (lines[i] !== undefined) removed++;
    if (next[i] !== undefined) added++;
  }
  return `-${removed} +${added} 行`;
}

export async function fileTool(name: string, args: Record<string, unknown>, opts: IceExecutionOptions): Promise<IceToolResult> {
  const sessionId = opts.sessionId;
  if (!sessionId) return fail('denied', '需要当前会话');
  if (name === 'files.list_operations') return success(audit.filter(e => e.sessionId === sessionId));
  const directoryMode = backend !== undefined;
  const fs = backend ?? iceWorkspaceBackend;
  const allowedPath = (path: string) => directoryMode ? safeDirectoryPath(path) : safeIceWorkspacePath(path);
  const normalize = (path: string) => directoryMode ? path : normalizeIceWorkspacePath(path) ?? path;
  const a = args as Record<string, string>;
  const pathArg = a.path ? normalize(a.path) : '';

  if (name === 'files.list') {
    let list = fs.list ? await fs.list() : [];
    const rawPath = typeof args.path === 'string' ? args.path.trim() : '';
    const extMatch = /\.([a-z0-9]+)$/i.exec(rawPath);
    if (rawPath && !rawPath.endsWith('/') && extMatch) {
      list = list.filter((file) => file.path.toLowerCase().endsWith('.' + extMatch[1].toLowerCase()));
    } else {
      const prefix = rawPath ? rawPath.replace(/\/+$/, '') + '/' : '';
      if (prefix) list = list.filter((file) => file.path.startsWith(prefix));
      if (args.recursive === false) list = list.filter((file) => !file.path.slice(prefix.length).includes('/'));
    }
    const extFilter = (a.ext ?? '').trim().replace(/^\./, '').toLowerCase();
    if (extFilter) list = list.filter((file) => file.path.toLowerCase().endsWith('.' + extFilter));
    const sortBy = a.sort === 'name' || a.sort === 'size' ? a.sort : 'mtime';
    const factor = a.order === 'asc' ? 1 : -1;
    list = [...list].sort((x, y) => {
      if (sortBy === 'name') return x.path.localeCompare(y.path) * factor;
      if (sortBy === 'size') return (x.size - y.size) * factor || x.path.localeCompare(y.path);
      return ((x.updatedAt ?? 0) - (y.updatedAt ?? 0)) * factor || x.path.localeCompare(y.path);
    });
    return success({ files: list.slice(0, 300).map((f) => ({
      path: f.path, size: f.size, updatedAt: f.updatedAt ?? 0,
      ...((f as { kind?: string }).kind ? { kind: (f as { kind?: string }).kind } : {}),
      ...((f as { mime?: string }).mime ? { mime: (f as { mime?: string }).mime } : {}),
      source: (f as { source?: string }).source === 'upload' ? 'upload' : 'generated'
    })), total: list.length, source: directoryMode ? 'folder' : 'workspace' });
  }

  if (name === 'files.read') {
    if (!pathArg || !allowedPath(pathArg)) return fail('denied', '文件名不允许');
    opts.onProgress?.({ label: `正在读取 ${pathArg}` });
    let content = await fs.read(pathArg);
    if (content === null && !directoryMode && isIceWorkspaceBinaryPath(pathArg)) {
      content = await readIceWorkspaceBinaryText(pathArg);
      if (content === null) {
        const listed = (await fs.list?.().catch(() => []))?.find((f) => f.path === pathArg);
        if (listed) return fail('not_supported', '该文件是 PDF 等二进制文档，未能提取出文字（可能为扫描件或加密文件）');
      }
    }
    if (content === null) return fail('not_found', '工作区中没有这个文件');
    return success({ path: pathArg, ...readChunk(content, args) });
  }

  if (name === 'files.read_many') {
    const paths = Array.isArray(args.paths) ? (args.paths as string[]).slice(0, 16) : [];
    if (!paths.length) return fail('invalid_input', '请提供 paths', ['paths']);
    const results = [];
    let index = 0;
    for (const rawPath of paths) {
      index++;
      opts.onProgress?.({ label: `正在读取 ${normalize(rawPath)}`, current: index, total: paths.length });
      const p = normalize(rawPath);
      if (!p || !allowedPath(p)) { results.push({ path: rawPath, ok: false, error: '文件名不允许' }); continue; }
      let content = await fs.read(p).catch(() => null);
      if (content === null && !directoryMode && isIceWorkspaceBinaryPath(p)) content = await readIceWorkspaceBinaryText(p);
      if (content === null) {
        const exists = Boolean((await fs.list?.().catch(() => []))?.find((f) => f.path === p));
        results.push({ path: p, ok: false, error: exists ? '二进制文档未能提取文字' : '文件不存在' });
        continue;
      }
      results.push({ path: p, ok: true, ...readChunk(content, args) });
    }
    return success({ files: results });
  }

  if (name === 'files.stat') {
    if (!pathArg || !allowedPath(pathArg)) return fail('denied', '文件名不允许');
    const content = await fs.read(pathArg);
    const listed = (await fs.list?.().catch(() => []))?.find((f) => f.path === pathArg);
    if (content === null && !listed) return fail('not_found', '工作区中没有这个文件');
    const binary = isIceWorkspaceBinaryPath(pathArg);
    return success({
      path: pathArg, exists: true, chars: content?.length ?? 0, lines: content ? lineStarts(content).length : 0,
      size: listed?.size ?? new TextEncoder().encode(content ?? '').byteLength,
      updatedAt: listed?.updatedAt ?? 0, kind: binary ? 'binary' : 'text',
      ...(content === null && binary ? { note: '二进制文档，可用 files.read 提取文字' } : {})
    });
  }

  if (name === 'files.search') {
    const query = typeof args.query === 'string' ? args.query : '';
    if (!query.trim()) return fail('invalid_input', '请提供搜索关键词', ['query']);
    const limit = Math.min(200, Math.max(1, Number.isInteger(args.limit) ? args.limit as number : 50));
    const offset = Math.max(0, Number.isInteger(args.offset) ? args.offset as number : 0);
    const useRegex = args.regex === true && !directoryMode;
    let matcher: (line: string) => boolean;
    if (useRegex) {
      let re: RegExp;
      try { re = new RegExp(query, 'i'); } catch { return fail('invalid_input', '正则表达式无效', ['query']); }
      matcher = (line) => re.test(line);
    } else {
      const lower = query.toLowerCase();
      matcher = (line) => line.toLowerCase().includes(lower);
    }
    const list = (await fs.list?.() ?? []).filter((f) => !prefixFilter(pathArg)(f));
    const hits: Array<{ path: string; line: number; text: string; context: string }> = [];
    let total = 0;
    let scanned = 0;
    for (const file of list) {
      scanned++;
      if (scanned % 3 === 0 || scanned === list.length) opts.onProgress?.({ label: `正在搜索 ${query}`, current: scanned, total: list.length });
      if (hits.length >= limit) break;
      if (!allowedPath(file.path)) continue;
      if (file.path.toLowerCase().endsWith('.pdf')) continue;
      const content = await fs.read(file.path).catch(() => null);
      if (content === null) continue;
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (!matcher(lines[i])) continue;
        if (total < offset) { total++; continue; }
        total++;
        if (hits.length >= limit) continue;
        hits.push({
          path: file.path, line: i + 1, text: lines[i].slice(0, 240),
          context: lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 2)).join('\n').slice(0, 600)
        });
      }
    }
    return success({
      query, matches: hits, total, offset, limit, scannedFiles: scanned, truncated: hits.length >= limit || total > offset + hits.length
    });
  }

  if (name === 'files.export_pdf') {
    return exportPdfTool(args, opts, pathArg, allowedPath);
  }

  if (name === 'files.write' || name === 'files.patch' || name === 'files.move' || name === 'files.delete') {
    return directWriteTool(name, args, opts, fs, directoryMode, allowedPath, normalize, pathArg);
  }

  const undo = name === 'files.undo';
  const permission = name === 'files.request_permission';
  let undoEntry: [string, UndoRecord] | undefined;
  if (undo) {
    if (a.undoToken) {
      const found = undoRecords.get(a.undoToken);
      if (found) undoEntry = [a.undoToken, found];
    } else {
      undoEntry = [...undoRecords.entries()]
        .filter(([, item]) => item.sessionId === sessionId && (!Number.isFinite(item.expiresAt) || item.expiresAt > Date.now()))
        .sort((x, y) => y[1].createdAt - x[1].createdAt)[0];
    }
  }
  const key = undo ? undoEntry?.[0] ?? '' : a.grantId;
  const record = undo ? undoEntry?.[1] : grants.get(a.grantId);
  const grant = undo ? undefined : record as Grant | undefined;
  const path = undo ? (record as UndoRecord | undefined)?.path : pathArg;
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
      const expiresAt = Date.now() + (scope === 'once' ? 15 * 60_000 : 60 * 60_000);
      grants.set(grantId, { operation: a.operation as Grant['operation'], purpose: a.purpose, preview: a.content, scope, path, sessionId, grantId, expiresAt, before, content: a.content });
      entry.ok = true;
      return success({ grantId, scope, expiresAt });
    }
    if (undo) {
      const u = record as UndoRecord | undefined;
      if (!u || u.sessionId !== sessionId) return fail('denied', '授权不匹配');
      if (Number.isFinite(u.expiresAt) && u.expiresAt <= Date.now()) { undoRecords.delete(key); return fail('expired', '撤销凭证已过期'); }
      if (!u.direct) {
        const reply = await effectResult({ type: 'request_authorization', target: name, params: { path: u.path, operation: 'undo' }, stepLabel: '撤销文件修改' }, opts);
        if (!reply.ok) return reply;
      }
      opts.signal?.throwIfAborted();
      if (u.binary) {
        if (fs !== iceWorkspaceBackend) return fail('not_supported', '当前文件来源不支持撤销二进制文件');
        if (u.kind === 'move' && u.afterPath) {
          const moved = await readIceWorkspaceBinary(u.afterPath);
          if (!moved) return fail('conflict', '文件已变化，无法撤销');
          await writeIceWorkspaceBinary(u.path, moved.bytes, moved.mime);
          await deleteIceWorkspaceFile(u.afterPath);
        } else {
          await writeIceWorkspaceBinary(u.path, u.binary.bytes, u.binary.mime);
        }
      } else if (u.kind === 'move' && u.afterPath) {
        const moved = await fs.read(u.afterPath).catch(() => null);
        if (moved === null || !await fs.compareAndWrite(u.path, u.before, moved)) return fail('conflict', '文件已变化，无法撤销');
        await fs.compareAndWrite(u.afterPath, moved, null);
      } else {
        if (!await fs.compareAndWrite(u.path, u.after, u.before)) return fail('conflict', '文件已变化，无法撤销');
      }
      undoRecords.delete(key);
      entry.ok = true;
      return { ok: true, data: { path: u.path, undone: true, undoToken: key }, summary: `已撤销 ${u.path}` };
    }
    if (!grant || grant.sessionId !== sessionId || grant.path !== path ||
      (name !== 'files.' + grant.operation || grant.content !== a.content)) return fail('denied', '授权不匹配');
    if (grant.expiresAt <= Date.now()) { grants.delete(key); return fail('expired', '授权已过期'); }
    if (fs !== (backend ?? iceWorkspaceBackend) || grants.get(key) !== grant || grant.expiresAt <= Date.now()) return fail('expired', '授权已失效');
    opts.signal?.throwIfAborted();
    if (grant.scope === 'once') grants.delete(key);
    if (!await fs.compareAndWrite(path, grant.before, grant.content)) return fail('conflict', '文件已变化，请重新确认');
    entry.ok = true;
    const undoToken = crypto.randomUUID();
    if (fs === (backend ?? iceWorkspaceBackend) && pending.has(ticket)) {
      rememberUndo(undoToken, { sessionId, path, before: grant.before, after: grant.content, kind: 'write', direct: false });
    }
    return {
      ok: true, data: { path, ...(directoryMode ? {} : { workspace: true }) },
      summary: `${name === 'files.create' ? '已生成' : '已保存'} ${path}`, undoToken
    };
  } finally {
    pending.delete(ticket);
    busy.delete(path);
    if (fs === (backend ?? iceWorkspaceBackend)) audit.push(entry);
    if (audit.length > 100) audit.shift();
    for (const cache of [grants, undoRecords]) for (const [id, g] of cache) if (Number.isFinite(g.expiresAt) && g.expiresAt <= Date.now()) cache.delete(id);
  }
}

function prefixFilter(pathPrefix: string) {
  if (!pathPrefix) return () => false;
  const prefix = pathPrefix.endsWith('/') ? pathPrefix : pathPrefix + '/';
  return (file: IceFileListItem) => !file.path.startsWith(prefix) && file.path !== pathPrefix;
}

async function ensureSessionWrite(sessionId: string, opts: IceExecutionOptions, params: Record<string, unknown>): Promise<IceToolResult | null> {
  if (sessionWrites.has(sessionId)) return null;
  const reply = await effectResult({ type: 'request_authorization', target: 'files.write', params, stepLabel: '确认写入工作区文件' }, opts);
  if (!reply.ok) return reply;
  const scope = (reply.data as { scope?: string }).scope;
  if (scope === 'session') sessionWrites.add(sessionId);
  return null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findPatchMatches(text: string, needle: string): Array<{ index: number; length: number; }> {
  if (!needle) return [];
  const exact: Array<{ index: number; length: number; }> = [];
  let from = 0;
  while (exact.length < 50) {
    const index = text.indexOf(needle, from);
    if (index < 0) break;
    exact.push({ index, length: needle.length });
    from = index + Math.max(1, needle.length);
  }
  if (exact.length) return exact;
  const normalized = needle.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const parts = normalized.split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (!parts.length || normalized.length > 20000) return [];
  const pattern = new RegExp(parts.join('\\s+'), 'g');
  const loose: Array<{ index: number; length: number; }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (!match[0].length) {
      pattern.lastIndex++;
      continue;
    }
    loose.push({ index: match.index, length: match[0].length });
    if (loose.length >= 50) break;
  }
  return loose;
}

function patchNotFoundMessage(text: string, needle: string, prefix = ''): string {
  const probe = needle.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).find((line) => line.length >= 6);
  let nearby = '';
  if (probe) {
    const line = text.split(/\r?\n/).find((candidate) => candidate.includes(probe.slice(0, 24)) || candidate.includes(probe.slice(0, 12)));
    if (line) nearby = ` 当前相近原文：${line.trim().slice(0, 180)}`;
  }
  return `${prefix}没有找到要替换的原文，请先 files.read 核对；如果段落已整体重排，请用 files.write mode:"overwrite" 直接写入完整内容。${nearby}`;
}

async function directWriteTool(
  name: string, args: Record<string, unknown>, opts: IceExecutionOptions, fs: IceFileBackend,
  directoryMode: boolean, allowedPath: (path: string) => boolean, normalize: (path: string) => string, pathArg: string
): Promise<IceToolResult> {
  const sessionId = opts.sessionId!;
  const a = args as Record<string, string>;
  if (!pathArg || !allowedPath(pathArg)) return fail('denied', '文件名不允许');
  if (busy.has(pathArg)) return fail('denied', '文件正在操作中，请稍后重试');
  busy.add(pathArg);
  const entry = { sessionId, path: pathArg, action: name, at: Date.now(), ok: false };
  try {
    const before = await fs.read(pathArg).catch(() => null);
    const binaryPath = !directoryMode && isIceWorkspaceBinaryPath(pathArg);
    const listed = before === null ? (await fs.list?.().catch(() => []))?.find((f) => f.path === pathArg) : undefined;
    const binary = binaryPath && Boolean(listed);
    const exists = before !== null || Boolean(listed);
    const binaryInfo = binary ? await readIceWorkspaceBinary(pathArg).catch(() => null) : null;
    if (name === 'files.write') {
      const content = typeof args.content === 'string' ? args.content : '';
      if (!content.trim() && args.mode !== 'overwrite') return fail('invalid_input', '请填写文件内容', ['content']);
      if (typeof args.content !== 'string') return fail('invalid_input', '请填写文件内容', ['content']);
      {
        const { diagramFenceIssues } = await import('../ai-review');
        const issues = diagramFenceIssues(content);
        if (issues.length) return fail('invalid_input', `图示校验失败：${issues.join('；')}。请修正图示 JSON 后重试。`, ['content']);
      }
      if (binary) return fail('conflict', '同名文件是 PDF 等二进制文档，不能用文本写入覆盖；请换一个文件名（例如 .html/.md）或使用 files.export_pdf');
      const mode = a.mode === 'overwrite' || args.overwrite === true ? 'overwrite' : a.mode === 'append' ? 'append' : 'create';
      if (mode === 'create' && exists) {
        if (before === content) return { ok: true, data: { path: pathArg, skipped: true, duplicate: true, existed: true }, summary: `文件已存在且内容相同，已跳过重复写入 ${pathArg}` };
        return fail('conflict', `文件已存在（当前 ${before?.length ?? 0} 字），请改用 mode:"append" 追加或 mode:"overwrite" 覆盖；不要重复 create`);
      }
      const next = mode === 'append' ? (before ?? '') + content : content;
      if (next.length > 1_000_000) return fail('invalid_input', '文件内容超过 100 万字上限，请分文件保存', ['content']);
      opts.onProgress?.({ label: `${mode === 'append' ? '正在追加写入' : '正在写入'} ${pathArg} · ${next.length} 字` });
      const preview = content.length > 800 ? `${content.slice(0, 800)}\n…（共 ${content.length} 字）` : content;
      const approved = await ensureSessionWrite(sessionId, opts, { operation: mode, path: pathArg, preview, chars: next.length });
      if (approved) return approved;
      opts.signal?.throwIfAborted();
      if (!await fs.compareAndWrite(pathArg, before, next)) return fail('conflict', '文件已变化，请重读后再写');
      const undoToken = crypto.randomUUID();
      if (fs === (backend ?? iceWorkspaceBackend)) rememberUndo(undoToken, { sessionId, path: pathArg, before, after: next, kind: 'write', direct: true });
      entry.ok = true;
      return {
        ok: true, data: { path: pathArg, mode, chars: next.length, totalChars: next.length, created: before === null, ...(directoryMode ? {} : { workspace: true }) },
        summary: `${before === null ? '已生成' : '已保存'} ${pathArg}${mode === 'append' ? '（追加）' : ''} · ${next.length} 字`, undoToken
      };
    }
    if (name === 'files.patch') {
      if (binary) return fail('invalid_input', 'PDF 等二进制文档不支持文本编辑；请重新生成源文件或导出新文件');
      if (!exists || before === null) return fail('not_found', '工作区中没有这个文件');
      const editsInput = Array.isArray(args.edits) ? args.edits.slice(0, 50) : [];
      const lineMode = Number.isInteger(args.startLine) || Number.isInteger(args.endLine);
      const oldText = typeof args.oldText === 'string' ? args.oldText : '';
      if (!editsInput.length && !lineMode && !oldText) {
        return fail('invalid_input', '请提供 oldText、edits 或 startLine/endLine', ['oldText']);
      }
      if (lineMode && typeof args.newText !== 'string') return fail('invalid_input', '行范围替换需要 newText', ['newText']);
      let next = before;
      let replaced = 0;
      if (lineMode) {
        const starts = lineStarts(before);
        const totalLines = starts.length;
        const startLine = Math.min(Math.max(Number.isInteger(args.startLine) ? args.startLine as number : 1, 1), totalLines);
        const endLine = Math.min(Math.max(Number.isInteger(args.endLine) ? args.endLine as number : totalLines, startLine), totalLines);
        const startPos = starts[startLine - 1];
        const endPos = starts[endLine] ?? before.length;
        const replacement = typeof args.newText === 'string' ? args.newText : '';
        next = before.slice(0, startPos) + replacement + (endPos < before.length && replacement && !replacement.endsWith('\n') ? '\n' : '') + before.slice(endPos);
        replaced = endLine - startLine + 1;
      } else if (editsInput.length) {
        for (let index = 0; index < editsInput.length; index++) {
          const raw = editsInput[index];
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('invalid_input', `第 ${index + 1} 处修改格式不正确`, ['edits']);
          const edit = raw as Record<string, unknown>;
          const findText = typeof edit.oldText === 'string' ? edit.oldText : '';
          if (!findText) return fail('invalid_input', `第 ${index + 1} 处修改缺少 oldText`, ['edits']);
          const replaceText = typeof edit.newText === 'string' ? edit.newText : '';
          const matches = findPatchMatches(next, findText);
          if (!matches.length) return fail('conflict', patchNotFoundMessage(next, findText, `第 ${index + 1} 处修改：`));
          if (matches.length > 1 && edit.replaceAll !== true) {
            return fail('conflict', `第 ${index + 1} 处修改匹配到 ${matches.length} 处，请提供更长的唯一片段或传 replaceAll:true`);
          }
          const targets = edit.replaceAll === true ? matches : matches.slice(0, 1);
          for (let m = targets.length - 1; m >= 0; m--) {
            const target = targets[m];
            next = next.slice(0, target.index) + replaceText + next.slice(target.index + target.length);
          }
          replaced += targets.length;
        }
      } else {
        const newText = typeof args.newText === 'string' ? args.newText : '';
        const matches = findPatchMatches(before, oldText);
        if (!matches.length) return fail('conflict', patchNotFoundMessage(before, oldText));
        if (matches.length > 1 && args.replaceAll !== true) {
          return fail('conflict', `匹配到 ${matches.length} 处，请提供更长的唯一片段或传 replaceAll:true`);
        }
        const targets = args.replaceAll === true ? matches : matches.slice(0, 1);
        for (let m = targets.length - 1; m >= 0; m--) {
          const target = targets[m];
          next = next.slice(0, target.index) + newText + next.slice(target.index + target.length);
        }
        replaced = matches.length;
      }
      if (next === before) {
        return fail('invalid_input', '这次修改不会改变文件内容（新旧文本相同）；请提供实际要新增或替换的内容，不要重复提交相同修改');
      }
      opts.onProgress?.({ label: `正在修改 ${pathArg} · ${next.length} 字` });
      const preview = diffSummary(before, next);
      const approved = await ensureSessionWrite(sessionId, opts, { operation: 'edit', path: pathArg, preview, summary: preview });
      if (approved) return approved;
      opts.signal?.throwIfAborted();
      if (!await fs.compareAndWrite(pathArg, before, next)) return fail('conflict', '文件已变化，请重读后再试');
      const undoToken = crypto.randomUUID();
      if (fs === (backend ?? iceWorkspaceBackend)) rememberUndo(undoToken, { sessionId, path: pathArg, before, after: next, kind: 'write', direct: true });
      entry.ok = true;
      return {
        ok: true,
        data: { path: pathArg, replaced, edits: editsInput.length || 1, summary: preview, totalChars: next.length, ...(directoryMode ? {} : { workspace: true }) },
        summary: `已修改 ${pathArg}（${preview}）`,
        undoToken
      };
    }
    if (name === 'files.move') {
      if (!exists) return fail('not_found', '工作区中没有这个文件');
      const destination = normalize(a.destination || '');
      if (!destination || !allowedPath(destination)) return fail('denied', '目标文件名不允许');
      if (destination === pathArg) return success({ path: pathArg, moved: false });
      const destListed = (await fs.list?.().catch(() => []))?.find((f) => f.path === destination);
      if (destListed || await fs.read(destination).catch(() => null) !== null) return fail('conflict', '目标文件已存在');
      opts.onProgress?.({ label: `正在移动 ${pathArg} → ${destination}` });
      const approved = await ensureSessionWrite(sessionId, opts, { operation: 'move', path: pathArg, destination });
      if (approved) return approved;
      opts.signal?.throwIfAborted();
      if (binary) {
        if (fs !== iceWorkspaceBackend || !binaryInfo) return fail('not_supported', '不支持移动这个二进制文件');
        await writeIceWorkspaceBinary(destination, binaryInfo.bytes, binaryInfo.mime);
        if (!await deleteIceWorkspaceFile(pathArg)) {
          await deleteIceWorkspaceFile(destination).catch(() => undefined);
          return fail('conflict', '原文件删除失败，已回滚');
        }
        const undoToken = crypto.randomUUID();
        rememberUndo(undoToken, { sessionId, path: pathArg, afterPath: destination, before: null, after: null, binary: binaryInfo, kind: 'move', direct: true });
        entry.ok = true;
        return { ok: true, data: { path: destination, from: pathArg, moved: true, binary: true }, summary: `已重命名/移动为 ${destination}`, undoToken };
      }
      if (before === null) return fail('not_found', '工作区中没有这个文件');
      if (!await fs.compareAndWrite(destination, null, before)) return fail('conflict', '目标文件写入失败');
      if (!await fs.compareAndWrite(pathArg, before, null)) {
        await fs.compareAndWrite(destination, before, null).catch(() => undefined);
        return fail('conflict', '原文件删除失败，已回滚');
      }
      const undoToken = crypto.randomUUID();
      if (fs === (backend ?? iceWorkspaceBackend)) rememberUndo(undoToken, { sessionId, path: pathArg, afterPath: destination, before, after: before, kind: 'move', direct: true });
      entry.ok = true;
      return { ok: true, data: { path: destination, from: pathArg, moved: true }, summary: `已重命名/移动为 ${destination}`, undoToken };
    }
    if (name === 'files.delete') {
      if (!exists) return fail('not_found', '工作区中没有这个文件');
      opts.onProgress?.({ label: `正在删除 ${pathArg}` });
      if (!sessionDeletes.has(sessionId)) {
        const preview = binary
          ? `二进制文档 ${pathArg}（${binaryInfo?.bytes.byteLength ?? listed?.size ?? 0} 字节）`
          : (before ?? '').slice(0, 300);
        const reply = await effectResult({ type: 'request_authorization', target: 'files.delete', params: { path: pathArg, preview }, stepLabel: '确认删除文件' }, opts);
        if (!reply.ok) return reply;
        if ((reply.data as { scope?: string }).scope === 'session') sessionDeletes.add(sessionId);
      }
      opts.signal?.throwIfAborted();
      let deleted = false;
      if (binary) {
        if (fs !== iceWorkspaceBackend) return fail('not_supported', '不支持删除这个二进制文件');
        deleted = await deleteIceWorkspaceFile(pathArg);
      } else {
        deleted = await fs.compareAndWrite(pathArg, before, null);
      }
      if (!deleted) return fail('conflict', '文件已变化，删除取消');
      const undoToken = binary && !binaryInfo ? undefined : crypto.randomUUID();
      if (undoToken && fs === (backend ?? iceWorkspaceBackend)) rememberUndo(undoToken, {
        sessionId, path: pathArg, before: binary ? null : before, after: null, kind: 'delete', direct: true,
        ...(binaryInfo ? { binary: binaryInfo } : {})
      });
      entry.ok = true;
      return {
        ok: true, data: { path: pathArg, deleted: true }, summary: `已删除 ${pathArg}`,
        ...(undoToken ? { undoToken } : {})
      };
    }
    return fail('not_supported', '当前没有这个文件操作');
  } catch (err) {
    return fail('execution_failed', err instanceof Error ? err.message : '文件操作失败');
  } finally {
    busy.delete(pathArg);
    if (fs === (backend ?? iceWorkspaceBackend)) audit.push(entry);
    if (audit.length > 100) audit.shift();
  }
}

async function exportPdfTool(
  args: Record<string, unknown>, opts: IceExecutionOptions, pathArg: string, allowedPath: (path: string) => boolean
): Promise<IceToolResult> {
  const sessionId = opts.sessionId!;
  const sourcePath = pathArg || (typeof args.sourcePath === 'string' ? normalizeIceWorkspacePath(args.sourcePath) ?? args.sourcePath : '');
  if (sourcePath && !allowedPath(sourcePath)) return fail('denied', '文件名不允许');
  let markdown = typeof args.markdown === 'string' ? args.markdown : '';
  let html = typeof args.html === 'string' ? args.html : '';
  let title = typeof args.title === 'string' ? args.title.trim() : '';
  if (!markdown && !html && sourcePath) {
    const binary = await readIceWorkspaceBinary(sourcePath);
    if (binary) return fail('invalid_input', '源文件已经是二进制文件，请选择 Markdown/HTML/TXT 文件');
    const text = await readIceWorkspaceFile(sourcePath);
    if (text === null) return fail('not_found', '工作区中没有这个文件');
    if (/\.html?$/i.test(sourcePath)) html = text; else markdown = text;
    title = title || sourcePath.replace(/\.[^.]+$/, '');
  }
  if (!markdown.trim() && !html.trim()) return fail('invalid_input', '请提供 sourcePath、markdown 或 html', ['sourcePath']);
  title = title || '文档';
  const rawOutput = typeof args.outputPath === 'string' && args.outputPath.trim()
    ? normalizeIceWorkspacePath(args.outputPath) ?? args.outputPath
    : `${title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)}.pdf`;
  const outputPath = /\.pdf$/i.test(rawOutput) ? rawOutput : `${rawOutput}.pdf`;
  if (!safeIceWorkspacePath(outputPath)) return fail('denied', '输出文件名不允许');

  const approved = await ensureSessionWrite(sessionId, opts, { operation: 'create', path: outputPath, preview: `导出 PDF：${title}（${outputPath}）` });
  if (approved) return approved;
  opts.signal?.throwIfAborted();

  const { renderPrintableHtml, exportPdfBytes } = await import('../print-html');
  opts.onProgress?.({ label: `正在排版 ${title}`, current: 1, total: 3 });
  const printable = await renderPrintableHtml(markdown, html, title);
  let pdf: { bytes: Uint8Array; engine: string } | null = null;
  try {
    opts.onProgress?.({ label: `正在生成 PDF ${outputPath}`, current: 2, total: 3 });
    pdf = await exportPdfBytes(printable, { title, signal: opts.signal });
  } catch (err) {
    return fail('execution_failed', err instanceof Error ? err.message : 'PDF 生成失败');
  }
  if (!pdf) {
    return fail('not_supported', '当前环境不能直接生成 PDF（浏览器构建），请用文档转换页的打印预览另存为 PDF');
  }
  opts.onProgress?.({ label: `正在保存 PDF ${outputPath}`, current: 3, total: 3 });
  await writeIceWorkspaceBinary(outputPath, pdf.bytes, 'application/pdf');
  let savedArticle: { id: string; title: string; url: string } | undefined;
  if (args.saveToLibrary === true) {
    const lib = await import('../index');
    const file = new File([pdf.bytes.slice().buffer], outputPath.split('/').pop() || `${title}.pdf`, { type: 'application/pdf' });
    const article = await lib.importFile(file, typeof args.spaceId === 'string' && args.spaceId ? { spaceId: args.spaceId } : undefined);
    savedArticle = { id: article.id, title: article.title, url: `#/read/${encodeURIComponent(article.id)}` };
  }
  return {
    ok: true,
    data: {
      path: outputPath, title, size: pdf.bytes.byteLength, engine: pdf.engine,
      ...(savedArticle ? { articleId: savedArticle.id, articleTitle: savedArticle.title, url: savedArticle.url } : {})
    },
    summary: `已生成 PDF：${outputPath}（${Math.max(1, Math.round(pdf.bytes.byteLength / 1024))} KB）`
  };
}

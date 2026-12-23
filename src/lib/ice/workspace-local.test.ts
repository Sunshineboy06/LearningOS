import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db } from '../db';
import { setIceFileBackend } from './files';
import { executeIceTool } from './gateway';
import * as workspace from './workspace';

const env = vi.hoisted(() => ({ desktop: false }));

vi.mock('../desktop-env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../desktop-env')>();
  const config = () => ({
    dataPort: 5181, gatewayPort: 5180, token: 'test-token', dataDir: '', shortcutRegistered: false
  });
  return {
    ...actual,
    isDesktopShell: () => env.desktop,
    getDesktopConfig: async () => (env.desktop ? config() : null),
    getCachedDesktopConfig: () => (env.desktop ? config() : null),
    desktopServiceOrigin: () => ''
  };
});

type LocalFile = { bytes: Uint8Array; mime?: string; source: 'upload' | 'generated'; updatedAt: number };

let files: Map<string, LocalFile>;
let requests: Array<{ op: string; body: Record<string, any> }>;
let fetchMode: 'ok' | 'network' | 'fail-write';
let clock = 0;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const op = url.split('/api/v1/file-tools/')[1] ?? '';
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, any> : {};
  requests.push({ op, body });
  if (fetchMode === 'network') throw new TypeError('Failed to fetch');

  if (op === 'list') {
    const limit = Math.min(1000, Math.max(1, Number(body.limit ?? 1000)));
    const offset = Math.max(0, Number(body.offset ?? 0));
    const all = [...files.entries()].map(([path, file]) => ({
      path,
      name: path.split('/').pop(),
      type: 'file',
      size: file.bytes.length,
      mtimeMs: file.updatedAt,
      updatedAt: file.updatedAt,
      ext: path.split('.').pop(),
      kind: /\.pdf$/i.test(path) ? 'binary' : 'text',
      ...(file.mime ? { mime: file.mime } : {}),
      source: file.source
    }));
    const entries = all.slice(offset, offset + limit);
    return json({
      path: '', entries, total: all.length, offset, limit,
      hasMore: offset + entries.length < all.length, truncated: false
    });
  }

  if (op === 'read') {
    const file = files.get(body.path);
    if (!file) {
      if (body.optional === true) return json(null);
      return json({ error: { code: 'NOT_FOUND', message: '目标不存在或不是文件' } }, 404);
    }
    if (body.encoding === 'base64') {
      return json({
        path: body.path, encoding: 'base64', base64: bytesToBase64(file.bytes),
        bytes: file.bytes.length, kind: 'binary', mime: file.mime ?? 'application/octet-stream',
        source: file.source
      });
    }
    const text = new TextDecoder().decode(file.bytes).replace(/\r\n?/g, '\n');
    const offset = Math.max(0, Math.min(Number(body.offset ?? 0), text.length));
    const limit = Math.min(200000, Math.max(1, Number(body.limit ?? 200000)));
    const content = text.slice(offset, offset + limit);
    return json({
      path: body.path, content, offset, nextOffset: offset + content.length,
      hasMore: offset + content.length < text.length, totalChars: text.length, totalLines: text.split('\n').length
    });
  }

  if (op === 'write') {
    if (fetchMode === 'fail-write') return json({ error: { code: 'SERVICE', message: '写入失败' } }, 500);
    const path = String(body.path ?? '');
    const incoming = body.encoding === 'base64'
      ? base64ToBytes(String(body.content ?? ''))
      : new TextEncoder().encode(String(body.content ?? ''));
    const existing = files.get(path);
    const mode = body.mode ?? (body.overwrite === true ? 'overwrite' : 'create');
    if (mode === 'create' && existing) {
      return json({ error: { code: 'EXISTS', message: '文件已存在，如需覆盖请使用 overwrite 或 mode=overwrite' } }, 409);
    }
    let bytes = incoming;
    if (mode === 'append' && existing) {
      bytes = new Uint8Array(existing.bytes.length + incoming.length);
      bytes.set(existing.bytes);
      bytes.set(incoming, existing.bytes.length);
    }
    const source = body.source === 'upload' || body.source === 'generated'
      ? body.source : existing?.source ?? 'generated';
    const mime = body.mime ?? existing?.mime ?? (/\.pdf$/i.test(path) ? 'application/pdf' : undefined);
    const updatedAt = Date.now() + (++clock);
    files.set(path, { bytes, mime, source, updatedAt });
    return json({
      path, bytes: bytes.length,
      ...(body.encoding === 'base64' ? {} : { chars: incoming.length }),
      encoding: body.encoding ?? 'utf8', mode, created: !existing, updatedAt,
      kind: /\.pdf$/i.test(path) ? 'binary' : 'text', source, ...(mime ? { mime } : {})
    });
  }

  if (op === 'delete') {
    if (!files.has(body.path)) {
      if (body.optional === true) return json({ path: body.path, deleted: false });
      return json({ error: { code: 'NOT_FOUND', message: '目标不存在' } }, 404);
    }
    files.delete(body.path);
    return json({ path: body.path, deleted: true });
  }

  return json({ error: { code: 'NOT_FOUND', message: '未知操作' } }, 404);
}

beforeEach(async () => {
  env.desktop = false;
  files = new Map();
  requests = [];
  fetchMode = 'ok';
  clock = 0;
  localStorage.clear();
  await Promise.all([db.metadata.clear(), db.chatSessions.clear(), db.chatMessages.clear()]);
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});

afterEach(() => {
  env.desktop = false;
  setIceFileBackend();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps IndexedDB workspace behavior in the browser without touching the local service', async () => {
  env.desktop = false;
  const text = await workspace.writeIceWorkspaceFile('浏览器.md', '浏览器内容', 'upload');
  expect(text).toMatchObject({ path: '浏览器.md', kind: 'text', source: 'upload' });
  expect(await workspace.readIceWorkspaceFile('浏览器.md')).toBe('浏览器内容');
  expect(await workspace.listIceWorkspaceFiles()).toEqual([
    expect.objectContaining({ path: '浏览器.md', kind: 'text', source: 'upload' })
  ]);
  expect(await db.metadata.get(workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('浏览器.md'))).toBeTruthy();

  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
  const binary = await workspace.writeIceWorkspaceBinary('浏览器.pdf', pdf, 'application/pdf');
  expect(binary).toMatchObject({ path: '浏览器.pdf', kind: 'binary', mime: 'application/pdf', source: 'generated' });
  const back = await workspace.readIceWorkspaceBinary('浏览器.pdf');
  expect(back?.mime).toBe('application/pdf');
  expect(Array.from(back!.bytes)).toEqual(Array.from(pdf));
  expect(await workspace.deleteIceWorkspaceFile('浏览器.md')).toBe(true);
  expect(await workspace.deleteIceWorkspaceFile('浏览器.md')).toBe(false);
  expect(await workspace.readIceWorkspaceFile('浏览器.md')).toBeNull();
  expect(requests).toHaveLength(0);
});

it('falls back to IndexedDB when the desktop local service is unreachable', async () => {
  env.desktop = true;
  fetchMode = 'network';
  const written = await workspace.writeIceWorkspaceFile('离线.md', '离线内容', 'upload');
  expect(written).toMatchObject({ path: '离线.md', source: 'upload' });
  expect(await workspace.readIceWorkspaceFile('离线.md')).toBe('离线内容');
  expect((await workspace.listIceWorkspaceFiles()).find((file) => file.path === '离线.md'))
    .toMatchObject({ source: 'upload' });
  expect(await db.metadata.get(workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('离线.md'))).toBeTruthy();
  expect(await workspace.deleteIceWorkspaceFile('离线.md')).toBe(true);
  expect(await db.metadata.get(workspace.ICE_WORKSPACE_MIGRATION_KEY)).toBeUndefined();
  expect(requests.length).toBeGreaterThan(0);
});

it('routes desktop workspace operations through local file-tools with binary and metadata support', async () => {
  env.desktop = true;
  const long = 'A'.repeat(250_000) + '\n结尾';
  const text = await workspace.writeIceWorkspaceFile('讲义/长文.md', long, 'upload');
  expect(text).toMatchObject({ path: '讲义/长文.md', kind: 'text', source: 'upload' });
  expect(text.size).toBe(new TextEncoder().encode(long).byteLength);
  expect(files.get('讲义/长文.md')?.source).toBe('upload');
  expect(await workspace.readIceWorkspaceFile('讲义/长文.md')).toBe(long);
  expect(await workspace.readIceWorkspaceBinary('讲义/长文.md')).toBeNull();
  expect(await db.metadata.get(workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('讲义/长文.md'))).toBeUndefined();

  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const pdf = await workspace.writeIceWorkspaceBinary('导出.pdf', pdfBytes, 'application/pdf');
  expect(pdf).toMatchObject({ path: '导出.pdf', kind: 'binary', mime: 'application/pdf', source: 'generated' });
  const read = await workspace.readIceWorkspaceBinary('导出.pdf');
  expect(read?.mime).toBe('application/pdf');
  expect(Array.from(read!.bytes)).toEqual(Array.from(pdfBytes));
  expect(await workspace.readIceWorkspaceFile('导出.pdf')).toBeNull();

  const listed = await workspace.listIceWorkspaceFiles();
  expect(listed).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: '讲义/长文.md', kind: 'text', source: 'upload', size: text.size }),
    expect.objectContaining({ path: '导出.pdf', kind: 'binary', mime: 'application/pdf', source: 'generated' })
  ]));
  expect(listed.every((file) => file.updatedAt > 0)).toBe(true);

  expect(await workspace.deleteIceWorkspaceFile('导出.pdf')).toBe(true);
  expect(await workspace.readIceWorkspaceBinary('导出.pdf')).toBeNull();
  expect(await workspace.deleteIceWorkspaceFile('导出.pdf')).toBe(false);

  expect(await workspace.iceWorkspaceBackend.compareAndWrite('比较.md', null, '一')).toBe(true);
  expect(await workspace.iceWorkspaceBackend.compareAndWrite('比较.md', '错', '二')).toBe(false);
  expect(await workspace.iceWorkspaceBackend.compareAndWrite('比较.md', '一', '二')).toBe(true);
  expect(await workspace.iceWorkspaceBackend.read('比较.md')).toBe('二');
  expect(await workspace.iceWorkspaceBackend.compareAndWrite('比较.md', '二', null)).toBe(true);
  expect(await workspace.iceWorkspaceBackend.read('比较.md')).toBeNull();
});

it('migrates existing IndexedDB workspace files once without overwriting local files or deleting backups', async () => {
  env.desktop = true;
  const oldPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x61]);
  await db.metadata.put({
    key: workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('旧笔记.md'),
    value: JSON.stringify({ content: '旧内容', source: 'upload', updatedAt: 1000 })
  });
  await db.metadata.put({
    key: workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('旧报告.pdf'),
    value: JSON.stringify({ base64: bytesToBase64(oldPdf), mime: 'application/pdf', source: 'upload', updatedAt: 2000 })
  });
  await db.metadata.put({
    key: workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('已有.md'),
    value: JSON.stringify({ content: '旧备份', source: 'upload', updatedAt: 3000 })
  });
  files.set('已有.md', { bytes: new TextEncoder().encode('本地新版本'), source: 'generated', updatedAt: 4000 });

  const listed = await workspace.listIceWorkspaceFiles();
  expect(requests.some((request) =>
    request.op === 'write' && request.body.path === '旧笔记.md' &&
    request.body.mode === 'create' && request.body.source === 'upload'
  )).toBe(true);
  expect(requests.some((request) =>
    request.op === 'write' && request.body.path === '旧报告.pdf' &&
    request.body.encoding === 'base64' && request.body.mime === 'application/pdf' && request.body.source === 'upload'
  )).toBe(true);
  expect(new TextDecoder().decode(files.get('已有.md')!.bytes)).toBe('本地新版本');
  expect(await workspace.readIceWorkspaceFile('已有.md')).toBe('本地新版本');
  expect(await workspace.readIceWorkspaceFile('旧笔记.md')).toBe('旧内容');
  expect(await workspace.readIceWorkspaceBinary('旧报告.pdf')).toMatchObject({ mime: 'application/pdf' });
  expect(listed.map((file) => file.path)).toEqual(expect.arrayContaining(['旧笔记.md', '旧报告.pdf', '已有.md']));

  expect(await db.metadata.get(workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('旧笔记.md'))).toBeTruthy();
  expect(await db.metadata.get(workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('旧报告.pdf'))).toBeTruthy();
  const marker = await db.metadata.get(workspace.ICE_WORKSPACE_MIGRATION_KEY);
  expect(marker?.value).toBeTruthy();
  expect(JSON.parse(marker!.value!)).toMatchObject({ version: 1, total: 3, copied: 2, skipped: 1, failed: 0 });

  const writes = requests.filter((request) => request.op === 'write').length;
  await workspace.listIceWorkspaceFiles();
  expect(requests.filter((request) => request.op === 'write').length).toBe(writes);
});

it('does not block reading existing files when migration fails and retries later', async () => {
  env.desktop = true;
  await db.metadata.put({
    key: workspace.ICE_WORKSPACE_PREFIX + encodeURIComponent('未迁移.md'),
    value: JSON.stringify({ content: '备份内容', source: 'upload', updatedAt: 100 })
  });
  fetchMode = 'fail-write';
  expect(await workspace.readIceWorkspaceFile('未迁移.md')).toBe('备份内容');
  expect(files.has('未迁移.md')).toBe(false);
  expect(await db.metadata.get(workspace.ICE_WORKSPACE_MIGRATION_KEY)).toBeUndefined();
  const listed = await workspace.listIceWorkspaceFiles();
  expect(listed.find((file) => file.path === '未迁移.md')).toMatchObject({ source: 'upload', kind: 'text' });

  fetchMode = 'ok';
  const migrated = await workspace.listIceWorkspaceFiles();
  expect(files.get('未迁移.md')).toBeTruthy();
  expect(migrated.find((file) => file.path === '未迁移.md')).toMatchObject({ source: 'upload' });
  expect(await db.metadata.get(workspace.ICE_WORKSPACE_MIGRATION_KEY)).toBeTruthy();
});

it('keeps an explicitly set directory backend ahead of the desktop local service', async () => {
  env.desktop = true;
  const store = new Map<string, string>();
  const read = vi.fn(async (path: string) => store.get(path) ?? null);
  const compareAndWrite = vi.fn(async (path: string, expected: string | null, next: string | null) => {
    if ((store.get(path) ?? null) !== expected) return false;
    if (next === null) store.delete(path); else store.set(path, next);
    return true;
  });
  setIceFileBackend({
    read,
    compareAndWrite,
    async list() {
      return [...store.keys()].map((path) => ({ path, size: 1, updatedAt: 1 }));
    }
  });
  const result = await executeIceTool(
    { name: 'files.write', args: { path: '目录.md', content: '目录内容' } },
    { sessionId: 'desktop-directory', ui: async () => ({ ok: true, approved: true, scope: 'session' }) }
  );
  expect(result.ok).toBe(true);
  expect(store.get('目录.md')).toBe('目录内容');
  expect(requests).toHaveLength(0);
});
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

const approveOnce = async () => ({ ok: true, approved: true, scope: 'once' as const });

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.metadata.clear(), db.chatSessions.clear(), db.chatMessages.clear()]);
  lib.setIceFileBackend();
});

afterEach(() => {
  lib.setIceFileBackend();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('local file permission and undo protocol', () => {
  it('accepts differing execution content and reuses session-scoped grants for the same file', async () => {
    await lib.importIceWorkspaceFile(new File(['初稿'], '自适应.md', { type: 'text/markdown' }));
    const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
    const grant = await lib.executeIceTool({
      name: 'files.request_permission',
      args: {
        operation: 'edit', path: '自适应.md', purpose: '修订正文',
        preview: '初稿', scope: 'session', content: '初稿', diff: '改写第一版'
      }
    }, { sessionId: 'perm-flex', ui });
    expect(grant.ok).toBe(true);
    if (!grant.ok) throw new Error(grant.message);
    const grantId = (grant.data as { grantId: string }).grantId;

    const first = await lib.executeIceTool({
      name: 'files.edit',
      args: { grantId, path: '自适应.md', content: '第一版（执行时内容）' }
    }, { sessionId: 'perm-flex', ui });
    expect(first.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('自适应.md')).toBe('第一版（执行时内容）');

    const second = await lib.executeIceTool({
      name: 'files.edit',
      args: { grantId, path: '自适应.md', content: '第二版' }
    }, { sessionId: 'perm-flex', ui });
    expect(second.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('自适应.md')).toBe('第二版');
    expect(ui).toHaveBeenCalledTimes(1);
  });

  it('does not lock the target path while waiting for an authorization card', async () => {
    let release: ((decision: { ok: true; approved: true; scope: 'once' }) => void) | undefined;
    let cardSeen = false;
    const pendingWrite = lib.executeIceTool(
      { name: 'files.write', args: { path: '等待授权.md', content: '第一版' } },
      {
        sessionId: 'lock-wait',
        ui: async () => {
          cardSeen = true;
          return await new Promise((resolve) => {
            release = resolve;
          });
        }
      }
    );
    await vi.waitFor(() => expect(cardSeen).toBe(true));

    const grant = await lib.executeIceTool({
      name: 'files.request_permission',
      args: {
        operation: 'create', path: '等待授权.md', purpose: '后续更新',
        preview: 'x', scope: 'once', content: 'x'
      }
    }, { sessionId: 'lock-wait', ui: approveOnce });
    expect(grant.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('等待授权.md')).toBeNull();

    release?.({ ok: true, approved: true, scope: 'once' });
    const written = await pendingWrite;
    expect(written.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('等待授权.md')).toBe('第一版');
  });

  it('requires explicit confirmation for every files.undo, including one-step writes', async () => {
    let allow = true;
    const ui = vi.fn(async (effect: lib.IceUiEffect) => {
      expect(effect.type).toBe('request_authorization');
      return { ok: true, approved: allow, scope: 'session' as const };
    });
    const written = await lib.executeIceTool(
      { name: 'files.write', args: { path: '撤销确认.md', content: '初稿' } },
      { sessionId: 'undo-confirm', ui }
    );
    expect(written.ok).toBe(true);
    if (!written.ok) throw new Error(written.message);
    const undoToken = written.undoToken!;

    allow = false;
    const denied = await lib.executeIceTool(
      { name: 'files.undo', args: { undoToken } },
      { sessionId: 'undo-confirm', ui }
    );
    expect(denied.ok).toBe(false);
    expect(await lib.readIceWorkspaceFile('撤销确认.md')).toBe('初稿');

    allow = true;
    const undone = await lib.executeIceTool(
      { name: 'files.undo', args: { undoToken } },
      { sessionId: 'undo-confirm', ui }
    );
    expect(undone.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('撤销确认.md')).toBeNull();
    expect(ui.mock.calls.filter(([effect]) => (effect as lib.IceUiEffect).target === 'files.undo')).toHaveLength(2);
  });

  it('sends the full preview and operation to the one-step write confirmation card', async () => {
    const content = '长内容'.repeat(400);
    const effects: lib.IceUiEffect[] = [];
    const ui = async (effect: lib.IceUiEffect) => {
      effects.push(effect);
      return { ok: true, approved: true, scope: 'once' as const };
    };
    const written = await lib.executeIceTool(
      { name: 'files.write', args: { path: '完整预览.md', content } },
      { sessionId: 'preview-align', ui }
    );
    expect(written.ok).toBe(true);
    expect(effects[0]).toMatchObject({
      type: 'request_authorization',
      target: 'files.write',
      params: { operation: 'create', path: '完整预览.md', preview: content, chars: content.length }
    });
  });

  it('persists binary undo records across a simulated page reload', async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0xff]);
    await lib.writeIceWorkspaceBinary('重载二进制.pdf', pdf, 'application/pdf');
    const removed = await lib.executeIceTool(
      { name: 'files.delete', args: { path: '重载二进制.pdf' } },
      { sessionId: 'reload-pdf', ui: approveOnce }
    );
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error(removed.message);
    const undoToken = removed.undoToken!;
    expect(await lib.readIceWorkspaceBinary('重载二进制.pdf')).toBeNull();

    vi.resetModules();
    const fresh = await import('./files');
    const undone = await fresh.fileTool(
      'files.undo',
      { undoToken },
      { sessionId: 'reload-pdf', ui: approveOnce }
    );
    if (!undone.ok) throw new Error(JSON.stringify(undone));
    expect(undone.ok).toBe(true);
    expect(await lib.readIceWorkspaceBinary('重载二进制.pdf')).toMatchObject({ mime: 'application/pdf' });
  });

  it('persists grants and undo records across a simulated page reload', async () => {
    const grant = await lib.executeIceTool({
      name: 'files.request_permission',
      args: {
        operation: 'create', path: '重载授权.md', purpose: '重载测试',
        preview: '内容', scope: 'once', content: '内容'
      }
    }, { sessionId: 'reload-grant', ui: approveOnce });
    expect(grant.ok).toBe(true);
    if (!grant.ok) throw new Error(grant.message);
    const grantId = (grant.data as { grantId: string }).grantId;

    const written = await lib.executeIceTool(
      { name: 'files.write', args: { path: '重载撤销.md', content: '可撤销内容' } },
      { sessionId: 'reload-undo', ui: approveOnce }
    );
    expect(written.ok).toBe(true);
    if (!written.ok) throw new Error(written.message);
    const undoToken = written.undoToken!;

    vi.resetModules();
    const fresh = await import('./files');
    const created = await fresh.fileTool(
      'files.create',
      { grantId, path: '重载授权.md', content: '内容' },
      { sessionId: 'reload-grant', ui: approveOnce }
    );
    expect(created.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('重载授权.md')).toBe('内容');

    const undone = await fresh.fileTool(
      'files.undo',
      { undoToken },
      { sessionId: 'reload-undo', ui: approveOnce }
    );
    expect(undone.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('重载撤销.md')).toBeNull();
  });
});

// @vitest-environment node
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { startService } from '../server/index.mjs';
import { db } from '../src/lib/db';
import { synchronize, stop } from '../src/lib/storage/replicate';

let service, temp, base;
let realFetch;

beforeEach(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-sync-hardening-'));
  service = await startService({ data: temp, port: 0 });
  base = 'http://127.0.0.1:' + service.port;
  const token = fs.readFileSync(path.join(temp, '.token'), 'utf8');
  const storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key)
  });
  vi.stubGlobal('document', { querySelector: () => ({ content: token }) });
  realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn((url, init) => realFetch(base + url, { ...init, headers: { ...init.headers, origin: base } })));
  await db.open();
  localStorage.setItem('lo.dataBackend', 'local-service');
});

afterEach(async () => {
  stop();
  await db.delete();
  vi.unstubAllGlobals();
  await service.close();
  if (path.dirname(path.resolve(temp)) === path.resolve(os.tmpdir()) && /^lo-sync-hardening-\w+$/.test(path.basename(temp))) {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

it('D1: resets a table cursor when the server revision moves backwards', async () => {
  await db.lessons.put({ id: 'a', title: '旧标题', updatedAt: 100 });
  service.store.upsert('lessons', [{ id: 'a', title: '服务端旧', updatedAt: 100 }]);
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('服务端旧');

  // A restored/rebuilt server revision is lower than the local cursor.
  await db.metadata.put({ key: 'lo:v2:cursor:lessons', value: String(Date.now() + 10_000_000) });
  service.store.upsert('lessons', [{ id: 'a', title: '服务端恢复版本', updatedAt: 500 }]);
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('服务端恢复版本');
});

it('D1b: resets all pull cursors when the server dataset epoch changes', async () => {
  service.store.upsert('lessons', [{ id: 'a', title: '旧库', updatedAt: 100 }]);
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('旧库');
  expect((await db.metadata.get('lo:v2:sync:epoch'))?.value).toBe(service.store.dataEpoch());

  // Simulate a restored database: new epoch while local cursors point high.
  await db.metadata.put({ key: 'lo:v2:cursor:lessons', value: String(Date.now() + 10_000_000) });
  service.store.setMeta('dataEpoch', 'lo_ep_rotated');
  service.store.upsert('lessons', [{ id: 'a', title: '新库版本', updatedAt: 800 }]);
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('新库版本');
  expect((await db.metadata.get('lo:v2:sync:epoch'))?.value).toBe('lo_ep_rotated');
});

it('D1c: keeps a newer local edit and re-queues it when a remote row would overwrite it', async () => {
  service.store.upsert('lessons', [{ id: 'a', title: '远端较旧', updatedAt: 100 }]);
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('远端较旧');

  // Local edit newer than the remote revision without going through the outbox hooks, while a
  // fresh remote version (still older by timestamp) arrives from the server.
  await db.lessons.put({ id: 'a', title: '本地较新', updatedAt: 300 });
  service.store.upsert('lessons', [{ id: 'a', title: '远端较旧2', updatedAt: 100 }]);
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('本地较新');
  expect(service.store.row('lessons', 'a').title).toBe('远端较旧2');
  await synchronize();
  expect(service.store.row('lessons', 'a').title).toBe('本地较新');
});

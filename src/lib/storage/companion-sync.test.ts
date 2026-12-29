import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db';
import {
  clearCompanionConfig,
  saveCompanionConfig,
  startAndroidRealtimeSync,
  stopAndroidRealtimeSync,
  syncLightweightWithCompanion
} from './companion';

interface FakeEntry {
  record?: Record<string, unknown>;
  changedAt: number;
  revision: number;
  removed?: boolean;
}

interface RecordedRequest {
  url: string;
  method: string;
  body?: { rows?: Array<{ record: Record<string, unknown>; changedAt?: number }> };
}

function rowKey(table: string, record: Record<string, unknown>): string {
  if (table === 'metadata') return String(record.key);
  if (table === 'readingDays') return String(record.date);
  if (table === 'readingRecords') return JSON.stringify([record.date, record.articleId]);
  return String(record.id);
}

/**
 * Minimal in-memory mimic of the PC local service: /changes, /tables pages,
 * LWW PUT with stale/unchanged reporting, ping with dataEpoch and sync report.
 */
class FakeSyncServer {
  epoch = 'ep-1';
  serverId = 'pc-1';
  revision = 0;
  tables = new Map<string, Map<string, FakeEntry>>();
  requests: RecordedRequest[] = [];
  rejectAllWritesAsStale = false;

  private table(name: string): Map<string, FakeEntry> {
    let map = this.tables.get(name);
    if (!map) {
      map = new Map();
      this.tables.set(name, map);
    }
    return map;
  }

  seed(table: string, id: string, record: Record<string, unknown>, changedAt = Date.now()) {
    this.revision += 1;
    this.table(table).set(id, { record, changedAt, revision: this.revision });
  }

  revisions(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [name, map] of this.tables) {
      let max = 0;
      for (const entry of map.values()) max = Math.max(max, entry.revision);
      if (max > 0) out[name] = max;
    }
    return out;
  }

  getRow(table: string, id: string): FakeEntry | undefined {
    return this.tables.get(table)?.get(id);
  }

  handler: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const bodyText = typeof init?.body === 'string' ? init.body : undefined;
    const parsedBody = bodyText ? JSON.parse(bodyText) : undefined;
    this.requests.push({ url: url.pathname + url.search, method, body: parsedBody });
    const ok = (value: unknown) =>
      new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });

    if (url.pathname === '/api/v1/companion/ping') {
      return ok({
        ok: true,
        serverId: this.serverId,
        serverName: 'Study-PC',
        serverNow: Date.now(),
        dataEpoch: this.epoch,
        gatewayOnline: false,
        endpoints: []
      });
    }
    if (url.pathname === '/api/v1/companion/sync/report') {
      return ok({ ok: true });
    }
    if (url.pathname === '/api/v1/changes') {
      return ok(this.revisions());
    }
    const deleteMatch = url.pathname.match(/^\/api\/v1\/tables\/([^/]+)\/([^/]+)$/);
    if (deleteMatch && method === 'DELETE') {
      const tableName = decodeURIComponent(deleteMatch[1]);
      const id = decodeURIComponent(deleteMatch[2]);
      const changedAt = Number(url.searchParams.get('changedAt') ?? Date.now());
      this.revision += 1;
      this.table(tableName).set(id, { removed: true, changedAt, revision: this.revision });
      return ok({ deleted: true, stale: false, unchanged: false });
    }
    const tableMatch = url.pathname.match(/^\/api\/v1\/tables\/([^/]+)$/);
    if (tableMatch && method === 'GET') {
      const tableName = decodeURIComponent(tableMatch[1]);
      const since = Number(url.searchParams.get('since') ?? 0);
      const entries = [...this.table(tableName).entries()]
        .filter(([, entry]) => entry.revision > since)
        .sort((a, b) => a[1].revision - b[1].revision);
      const rows = entries.map(([id, entry]) => ({
        id,
        updatedAt: entry.revision,
        changedAt: entry.changedAt,
        ...(entry.removed ? { removed: true } : { record: entry.record })
      }));
      const cursor = entries.at(-1)?.[1].revision ?? since;
      return ok({ rows, cursor, more: false });
    }
    if (tableMatch && method === 'PUT') {
      const tableName = decodeURIComponent(tableMatch[1]);
      const rows = parsedBody?.rows ?? [];
      let written = 0;
      let stale = 0;
      let unchanged = 0;
      for (const item of rows) {
        const record = item.record;
        const id = rowKey(tableName, record);
        const changedAt = Number(item.changedAt ?? record.updatedAt ?? Date.now());
        const existing = this.table(tableName).get(id);
        if (this.rejectAllWritesAsStale || (existing && !existing.removed && changedAt < existing.changedAt)) {
          stale += 1;
          continue;
        }
        if (existing && JSON.stringify(existing.record) === JSON.stringify(record) && existing.changedAt === changedAt) {
          unchanged += 1;
          continue;
        }
        this.revision += 1;
        this.table(tableName).set(id, { record, changedAt, revision: this.revision });
        written += 1;
      }
      return ok({ written, unchanged, stale, skipped: unchanged + stale });
    }
    return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
  };
}

function saveConfig(overrides: Partial<Parameters<typeof saveCompanionConfig>[0]> = {}) {
  saveCompanionConfig({
    serverId: 'pc-1',
    serverName: 'Study-PC',
    deviceId: 'and_test_1',
    deviceName: 'Android 手机',
    platform: 'android-phone',
    deviceToken: 'lo_dev_test',
    endpoints: [{ kind: 'lan', url: 'http://127.0.0.1:5202' }],
    activeEndpoint: { kind: 'lan', url: 'http://127.0.0.1:5202' },
    wifiOnlyLargeFiles: true,
    autoRealtimeSync: true,
    clockOffsetMs: 0,
    serverEpoch: 'ep-1',
    ...overrides
  });
}

let server: FakeSyncServer;

beforeEach(async () => {
  clearCompanionConfig();
  await db.lessons.clear();
  await db.metadata.clear();
  localStorage.removeItem('lo.companion.v1');
  localStorage.removeItem('lo.companion.dirty.v1');
  server = new FakeSyncServer();
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => server.handler(input, init));
  saveConfig();
});

afterEach(() => {
  stopAndroidRealtimeSync();
  clearCompanionConfig();
  vi.restoreAllMocks();
});

describe('Three-end lightweight sync engine hardening (C1-C4)', () => {
  it('C2: pushes only changed timestampless keys instead of re-sending the whole metadata table', async () => {
    await db.metadata.bulkPut([
      { key: 'vocab.activeBook', value: 'book-old' },
      { key: 'vocab.dailyNew', value: '10' }
    ]);

    const first = await syncLightweightWithCompanion({ quiet: false });
    expect(first).not.toBeNull();
    const firstMetaPush = server.requests.find(
      (req) => req.method === 'PUT' && req.url === '/api/v1/tables/metadata'
    );
    expect(firstMetaPush?.body?.rows?.map((row) => row.record.key).sort()).toEqual([
      'vocab.activeBook',
      'vocab.dailyNew'
    ]);

    // Simulate another device updating activeBook on the PC, then a local hooks-inactive edit
    // of dailyNew on this phone.
    server.seed('metadata', 'vocab.activeBook', { key: 'vocab.activeBook', value: 'book-new' });
    await db.metadata.put({ key: 'vocab.dailyNew', value: '20' });
    server.requests = [];

    const second = await syncLightweightWithCompanion({ quiet: false });
    expect(second).not.toBeNull();
    const metaPushes = server.requests.filter(
      (req) => req.method === 'PUT' && req.url === '/api/v1/tables/metadata'
    );
    const pushedKeys = metaPushes.flatMap((req) => req.body?.rows?.map((row) => row.record.key) ?? []);
    expect(pushedKeys).toEqual(['vocab.dailyNew']);
    expect(server.getRow('metadata', 'vocab.activeBook')?.record?.value).toBe('book-new');
    expect(server.getRow('metadata', 'vocab.dailyNew')?.record?.value).toBe('20');
    expect((await db.metadata.get('vocab.activeBook'))?.value).toBe('book-new');
    expect((await db.metadata.get('vocab.dailyNew'))?.value).toBe('20');
  });

  it('C2b: propagates timestampless deletions via per-key snapshot diff', async () => {
    await db.metadata.bulkPut([
      { key: 'vocab.activeBook', value: 'book-a' },
      { key: 'vocab.dailyNew', value: '15' }
    ]);
    await syncLightweightWithCompanion({ quiet: false });

    await db.metadata.delete('vocab.dailyNew');
    server.requests = [];
    await syncLightweightWithCompanion({ quiet: false });

    expect(
      server.requests.some(
        (req) => req.method === 'DELETE' && req.url.startsWith('/api/v1/tables/metadata/vocab.dailyNew')
      )
    ).toBe(true);
    expect(server.getRow('metadata', 'vocab.dailyNew')?.removed).toBe(true);
    expect(server.getRow('metadata', 'vocab.activeBook')?.record?.value).toBe('book-a');
  });

  it('C3: resets local cursors when the PC data epoch changes and re-pulls from revision 0', async () => {
    server.seed('lessons', 'b', { id: 'b', title: '新库课程', updatedAt: Date.now() }, Date.now());
    // Local cursor points high into the old dataset; without an epoch reset it would skip row b.
    await db.metadata.put({ key: 'lo:v2:companion:cursor:lessons', value: '9999' });
    server.epoch = 'ep-2';

    const summary = await syncLightweightWithCompanion({ quiet: false });
    expect(summary?.epochReset).toBe(true);
    expect(
      server.requests.some(
        (req) => req.method === 'GET' && req.url.startsWith('/api/v1/tables/lessons?since=0')
      )
    ).toBe(true);
    expect((await db.lessons.get('b'))?.title).toBe('新库课程');
  });

  it('C1/C4: treats stale server rejections as conflicts, clears the cursor and converges from remote', async () => {
    // Seed a local lesson edit through the realtime hook queue, then stop the background loop.
    saveConfig({ autoRealtimeSync: false });
    const stop = startAndroidRealtimeSync();
    await db.lessons.put({ id: 'old', title: '本地旧版本', updatedAt: 100 } as never);
    stop();
    stopAndroidRealtimeSync();
    saveConfig({ autoRealtimeSync: true });

    // Server already has a future/newer version of the same lesson.
    server.seed('lessons', 'old', { id: 'old', title: '电脑新版本', updatedAt: 1e15 }, 1e15);
    // Cursor sits mid-table; stale rejection must delete it so the pull starts from 0 and converges.
    await db.metadata.put({ key: 'lo:v2:companion:cursor:lessons', value: '5' });
    server.requests = [];

    const summary = await syncLightweightWithCompanion({ quiet: false });
    expect(summary?.conflicts ?? 0).toBeGreaterThanOrEqual(1);
    expect(
      server.requests.some(
        (req) => req.method === 'GET' && req.url.startsWith('/api/v1/tables/lessons?since=0')
      )
    ).toBe(true);
    expect((await db.lessons.get('old'))?.title).toBe('电脑新版本');
    expect(
      server.requests.some((req) => req.url === '/api/v1/companion/sync/report' && req.method === 'POST')
    ).toBe(true);
  });
});

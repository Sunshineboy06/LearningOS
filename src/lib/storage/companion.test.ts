import { describe, expect, it, vi } from 'vitest';
import { db } from '../db';
import { digest, download } from './binary';
import {
  ANDROID_LOCAL_ONLY_TABLES,
  ANDROID_MANUAL_HEAVY_TABLES,
  ANDROID_REALTIME_RO_TABLES,
  ANDROID_REALTIME_RW_TABLES,
  ANDROID_SYNC_POLICY,
  addCompanionEndpoint,
  approveCompanionPairRequest,
  clearCompanionConfig,
  computeAndroidP2pVirtualIp,
  evictAllLocalArticleCaches,
  evictLocalArticleCache,
  getAndroidStorageSummary,
  getCompanionConfig,
  listCompanionPairRequests,
  pairWithCompanionApproval,
  parseCompanionPairInput,
  pollCompanionPairRequest,
  probeCompanionEndpoints,
  refreshCompanionConnection,
  rejectCompanionPairRequest,
  removeCompanionEndpoint,
  repairAndroidLocalCache,
  requestCompanionPairing,
  saveCompanionConfig
} from './companion';

describe('Companion dual-endpoint probing & pairing input (T6)', () => {
  it('switches to VPN endpoint when LAN endpoint times out within 800ms budget', async () => {
    const endpoints = [
      { kind: 'lan' as const, url: 'http://192.168.1.9:5182' },
      { kind: 'vpn' as const, url: 'http://100.64.0.5:5182' }
    ];
    const fakeFetch: typeof fetch = (input, init) => {
      const url = String(input);
      if (url.startsWith('http://192.168.1.9')) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            serverId: 'lo_pc',
            serverName: 'Study-PC',
            serverNow: Date.now() + 250,
            gatewayOnline: true
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    };

    const result = await probeCompanionEndpoints(endpoints, 'lo_dev_abc', 'tab-1', {
      fetchImpl: fakeFetch,
      lanTimeoutMs: 60,
      vpnTimeoutMs: 300
    });
    expect(result).not.toBeNull();
    expect(result?.endpoint.kind).toBe('vpn');
    expect(result?.gatewayOnline).toBe(true);
    expect(Math.abs((result?.clockOffsetMs ?? 0) - 250)).toBeLessThan(100);
  });

  it('prefers LAN endpoint when both LAN and VPN respond', async () => {
    const endpoints = [
      { kind: 'lan' as const, url: 'http://192.168.1.9:5182' },
      { kind: 'vpn' as const, url: 'http://100.64.0.5:5182' }
    ];
    const fakeFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ ok: true, serverId: 'lo_pc', serverName: 'Study-PC', serverNow: Date.now(), gatewayOnline: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const result = await probeCompanionEndpoints(endpoints, 'lo_dev_abc', 'tab-1', {
      fetchImpl: fakeFetch
    });
    expect(result?.endpoint.kind).toBe('lan');
  });

  it('returns null cleanly when both LAN and VPN are unreachable so caller can fall back offline', async () => {
    const endpoints = [
      { kind: 'lan' as const, url: 'http://192.168.1.9:5182' },
      { kind: 'vpn' as const, url: 'http://100.64.0.5:5182' }
    ];
    const fakeFetch: typeof fetch = () => Promise.reject(new Error('Network down'));

    const result = await probeCompanionEndpoints(endpoints, 'lo_dev_abc', 'tab-1', {
      fetchImpl: fakeFetch,
      lanTimeoutMs: 30,
      vpnTimeoutMs: 50
    });
    expect(result).toBeNull();
  });

  it('parses both JSON pairing payload and manual IP:port + 6-digit PIN', () => {
    const fromJson = parseCompanionPairInput(
      JSON.stringify({
        v: 1,
        serverId: 's1',
        serverName: 'PC',
        endpoints: [{ kind: 'lan', url: 'http://192.168.31.10:5182' }],
        pin: '482910',
        nonce: 'abcd',
        expiresAt: Date.now() + 60_000
      })
    );
    expect(fromJson.pin).toBe('482910');
    expect(fromJson.nonce).toBe('abcd');
    expect(fromJson.endpoints[0].url).toBe('http://192.168.31.10:5182');

    const fromManual = parseCompanionPairInput('100.88.2.5:5182', '123456');
    expect(fromManual.endpoints[0]).toEqual({ kind: 'vpn', url: 'http://100.88.2.5:5182' });
    expect(fromManual.pin).toBe('123456');
  });

  it('adds and removes Wi-Fi / USB / VPN channels without re-pairing', () => {
    clearCompanionConfig();
    saveCompanionConfig({
      serverId: 's1',
      serverName: 'PC',
      deviceId: 'tab-1',
      deviceName: 'vivo Pad3',
      platform: 'android-tablet',
      deviceToken: 'lo_dev_xyz',
      endpoints: [{ kind: 'lan', url: 'http://192.168.137.1:5202' }],
      activeEndpoint: { kind: 'lan', url: 'http://192.168.137.1:5202' },
      wifiOnlyLargeFiles: true,
      clockOffsetMs: 0
    });
    addCompanionEndpoint('127.0.0.1:5202');
    addCompanionEndpoint('100.77.1.2:5202');
    const afterAdd = getCompanionConfig();
    expect(afterAdd?.endpoints.map((e) => `${e.kind}:${e.url}`)).toEqual([
      'vpn:http://100.77.1.2:5202',
      'lan:http://127.0.0.1:5202',
      'lan:http://192.168.137.1:5202'
    ]);
    removeCompanionEndpoint('http://100.77.1.2:5202');
    expect(getCompanionConfig()?.endpoints.length).toBe(2);
    clearCompanionConfig();
  });

  it('derives deterministic non-colliding P2P virtual IPs and falls back from LAN to built-in P2P channel', async () => {
    const ipPhone = computeAndroidP2pVirtualIp('and_phone_01');
    const ipTablet = computeAndroidP2pVirtualIp('and_tablet_02');
    expect(ipPhone).toMatch(/^10\.144\.144\.\d+$/);
    expect(ipTablet).toMatch(/^10\.144\.144\.\d+$/);
    expect(ipPhone).not.toBe('10.144.144.1');
    expect(ipPhone).toBe(computeAndroidP2pVirtualIp('and_phone_01'));
    expect(ipPhone).not.toBe(ipTablet);

    const endpoints = [
      { kind: 'lan' as const, url: 'http://10.88.122.115:5202' },
      { kind: 'p2p' as const, url: 'http://127.0.0.1:5212' }
    ];
    const fakeFetch: typeof fetch = (input, init) => {
      const url = String(input);
      if (url.startsWith('http://10.88.122.115')) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            serverId: 'lo_pc',
            serverName: 'Study-PC',
            serverNow: Date.now(),
            gatewayOnline: true,
            p2p: {
              enabled: true,
              networkName: 'lo-p2p-abc123',
              networkSecret: '0123456789abcdef',
              pcVirtualIp: '10.144.144.1',
              pcCompanionPort: 5202,
              localForwardPort: 5212,
              peers: ['udp://225284.xyz:11010']
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    };

    const result = await probeCompanionEndpoints(endpoints, 'lo_dev_abc', 'tab-1', {
      fetchImpl: fakeFetch,
      lanTimeoutMs: 50,
      vpnTimeoutMs: 300
    });
    expect(result?.endpoint).toEqual({ kind: 'p2p', url: 'http://127.0.0.1:5212' });
    expect(result?.p2p?.networkName).toBe('lo-p2p-abc123');
  });

  it('T14: classifies every Dexie table into mutually exclusive sync tiers and cleans orphan caches without losing lightweight data', async () => {
    // 1. Every table in db.tables must be classified into exactly one tier (zero unclassified or overlapping tables)
    const allBuckets = [
      ...ANDROID_REALTIME_RW_TABLES,
      ...ANDROID_REALTIME_RO_TABLES,
      ...ANDROID_MANUAL_HEAVY_TABLES,
      ...ANDROID_LOCAL_ONLY_TABLES
    ];
    expect(new Set(allBuckets).size).toBe(allBuckets.length);
    const dbTableNames = db.tables.map((t) => t.name).sort();
    expect([...allBuckets].sort()).toEqual(dbTableNames);
    expect(ANDROID_SYNC_POLICY.map((g) => g.tier)).toEqual([
      'realtime-rw',
      'realtime-ro',
      'manual-heavy',
      'local-only'
    ]);

    // 2. Seed lightweight word + 1 real cached article + orphan heavy records
    const shaOrphan = 'a'.repeat(64);
    const shaLive = 'b'.repeat(64);
    await db.articles.clear();
    await db.articleSummaries.clear();
    await db.materialBlobs.clear();
    await db.materialPages.clear();
    await db.objects.clear();
    await db.words.clear();

    await db.words.put({
      word: 'clarity',
      entry: { word: 'clarity', senses: [{ pos: 'n.', meaning: '清晰' }], tags: [], collins: 3, oxford: true, forms: ['clarity'] },
      contexts: [],
      savedAt: Date.now(),
      srs: { due: Date.now(), stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 1, lapses: 0, state: 1 }
    });
    await db.articles.put({ id: 'art-1', blocks: [{ type: 'p', text: 'hello' }] });
    await db.articleSummaries.bulkPut([
      { id: 'art-1', title: 'Live PDF', kind: 'pdf', createdAt: 1, progress: 0 } as never,
      { id: 'art-orphan', title: 'Orphan Summary', kind: 'pdf', createdAt: 1, progress: 0 } as never
    ]);
    await db.materialBlobs.bulkPut([
      { articleId: 'art-1', mime: 'application/pdf', data: new ArrayBuffer(1024), updatedAt: 1 } as never,
      { articleId: 'art-orphan', mime: 'application/pdf', data: new ArrayBuffer(2048), updatedAt: 1 } as never
    ]);
    await db.objects.bulkPut([
      { sha256: shaLive, blob: new ArrayBuffer(512), size: 512, mime: 'image/png', refCount: 1 },
      { sha256: shaOrphan, blob: new ArrayBuffer(4096), size: 4096, mime: 'image/png', refCount: 1 }
    ]);
    await db.articles.put({ id: 'art-1', blocks: [{ type: 'p', text: 'hello' }], originalSha256: shaLive } as never);

    const before = await getAndroidStorageSummary();
    expect(before.cachedArticleCount).toBe(1);
    expect(before.lightweightWordCount).toBe(1);
    expect(before.orphanRecordCount).toBe(3); // orphan summary + orphan blob + orphan object

    // Repair removes ONLY orphan records
    const health = await repairAndroidLocalCache();
    expect(health.removedOrphanSummaries).toBe(1);
    expect(health.removedOrphanBlobs).toBe(1);
    expect(health.removedOrphanObjects).toBe(1);
    expect(health.reclaimedBytes).toBe(2048 + 4096);

    const afterRepair = await getAndroidStorageSummary();
    expect(afterRepair.orphanRecordCount).toBe(0);
    expect(afterRepair.cachedArticleCount).toBe(1);
    expect(await db.objects.get(shaLive)).toBeTruthy();

    // Evicting art-1 clears art-1 + its exclusive object, while preserving lightweight words
    await evictLocalArticleCache('art-1');
    const afterEvict = await getAndroidStorageSummary();
    expect(afterEvict.cachedArticleCount).toBe(0);
    expect(afterEvict.cachedObjectCount).toBe(0);
    expect(afterEvict.lightweightWordCount).toBe(1);

    // Re-add and verify evictAllLocalArticleCaches
    await db.articles.put({ id: 'art-2', blocks: [{ type: 'p', text: 'world' }] });
    await db.materialBlobs.put({ articleId: 'art-2', mime: 'application/pdf', data: new ArrayBuffer(3000), updatedAt: 2 } as never);
    const evictedAll = await evictAllLocalArticleCaches();
    expect(evictedAll.evictedArticles).toBe(1);
    expect(evictedAll.reclaimedBytes).toBe(3000);
    expect((await getAndroidStorageSummary()).lightweightWordCount).toBe(1);
  });

  it('T15: downloads large objects via 3-way parallel HTTP Range chunking with transient retry and SHA-256 verification', async () => {
    // Prepare a deterministic 300 KB buffer and lower threshold to 200 KB in test
    const payload = new Uint8Array(300 * 1024);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + 17) & 0xff;
    const sha = await digest(payload.buffer);

    saveCompanionConfig({
      serverId: 's1',
      serverName: 'PC',
      deviceId: 'tab-range',
      deviceName: 'vivo Pad3',
      platform: 'android-tablet',
      deviceToken: 'lo_dev_range',
      endpoints: [{ kind: 'p2p', url: 'http://127.0.0.1:5212' }],
      activeEndpoint: { kind: 'p2p', url: 'http://127.0.0.1:5212' },
      wifiOnlyLargeFiles: true,
      clockOffsetMs: 0
    });

    const rangesRequested: string[] = [];
    let failOnce = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const range = headers.Range ?? headers.range ?? '';
      rangesRequested.push(range);
      const m = range.match(/^bytes=(\d+)-(\d*)$/);
      if (!m) {
        return new Response(payload, {
          status: 200,
          headers: { 'Content-Length': String(payload.byteLength), 'Accept-Ranges': 'bytes' }
        });
      }
      const start = Number(m[1]);
      const end = m[2] ? Math.min(payload.byteLength - 1, Number(m[2])) : payload.byteLength - 1;
      // Inject a transient drop on the second chunk to verify per-chunk Range retry
      if (start > 1 && failOnce) {
        failOnce = false;
        throw new Error('simulated transient 5G drop');
      }
      const slice = payload.slice(start, end + 1);
      return new Response(slice, {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end}/${payload.byteLength}`,
          'Content-Length': String(slice.byteLength),
          'Accept-Ranges': 'bytes'
        }
      });
    });

    try {
      let maxLoaded = 0;
      const result = await download(sha, {
        parallelThresholdBytes: 200 * 1024,
        parallelConcurrency: 3,
        chunkSizeBytes: 80 * 1024,
        onProgress: (p) => {
          maxLoaded = Math.max(maxLoaded, p.loadedBytes);
        }
      });
      const out = new Uint8Array(result);
      expect(out.byteLength).toBe(payload.byteLength);
      expect(await digest(result)).toBe(sha);
      expect(maxLoaded).toBe(payload.byteLength);
      // 1-byte probe + 4 parallel Range chunks + 1 retry = 6 Range calls
      expect(rangesRequested[0]).toBe('bytes=0-0');
      expect(rangesRequested.length).toBeGreaterThanOrEqual(6);
    } finally {
      fetchSpy.mockRestore();
      clearCompanionConfig();
    }
  });

  it('T17: imports phone photos (including extensionless image/*) and uploads them as kind=images objects', async () => {
    const { importFile } = await import('../import');
    const { upload, digest } = await import('./binary');

    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

    const photo = new File([jpegBytes], '板书笔记_20261229.jpg', { type: 'image/jpeg' });
    const extensionlessPhoto = new File([pngBytes], 'IMG_20261229_1725', { type: 'image/png' });

    const importedJpg = await importFile(photo);
    const importedPng = await importFile(extensionlessPhoto);

    expect(importedJpg.kind).toBe('image');
    expect(importedJpg.hasBlob).toBe(true);
    expect(importedPng.kind).toBe('image');
    expect(importedPng.hasBlob).toBe(true);

    const jpgBlobRow = await db.materialBlobs.get(importedJpg.id);
    const pngBlobRow = await db.materialBlobs.get(importedPng.id);
    expect(jpgBlobRow?.mimeType).toBe('image/jpeg');
    expect(pngBlobRow?.mimeType).toBe('image/png');

    saveCompanionConfig({
      serverId: 'srv-img',
      serverName: 'PC',
      deviceId: 'and_phone_img',
      deviceToken: 'tok-img',
      deviceName: 'Phone',
      platform: 'android-phone',
      endpoints: [{ kind: 'p2p', url: 'http://127.0.0.1:5212' }],
      activeEndpoint: { kind: 'p2p', url: 'http://127.0.0.1:5212' },
      clockOffsetMs: 0,
      autoRealtimeSync: true,
      wifiOnlyLargeFiles: true
    });

    const uploadedUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      uploadedUrls.push(String(input));
      return new Response(JSON.stringify({ deduplicated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    try {
      const prepared = await upload('materialBlobs', jpgBlobRow as unknown as Record<string, unknown>);
      const expectedSha = await digest(jpegBytes.buffer);
      expect(prepared.data).toEqual({ $blob: expectedSha });
      expect(uploadedUrls[0]).toContain(`/api/v1/objects/${expectedSha}`);
      expect(uploadedUrls[0]).toContain('kind=images');
      expect(uploadedUrls[0]).toContain('mime=image%2Fjpeg');
    } finally {
      fetchSpy.mockRestore();
      clearCompanionConfig();
    }
  });
});

describe('Companion approval pairing & endpoint refresh (P5/P6)', () => {
  const P2P = {
    enabled: true,
    networkName: 'lo-p2p-abc123',
    networkSecret: '0123456789abcdef',
    pcVirtualIp: '10.144.144.1',
    pcCompanionPort: 5202,
    localForwardPort: 5212,
    peers: ['udp://225284.xyz:11010']
  };

  it('P5: creates a request, polls until desktop approval and saves the paired config', async () => {
    clearCompanionConfig();
    localStorage.removeItem('lo.android.deviceId');
    const calls: Array<{ url: string; method?: string; body?: string }> = [];
    let polls = 0;
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.endsWith('/api/v1/companion/pair/request')) {
        return new Response(
          JSON.stringify({ requestId: 'a'.repeat(24), pollToken: 'b'.repeat(32), expiresAt: Date.now() + 60_000 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes(`/api/v1/companion/pair/request/${'a'.repeat(24)}?token=${'b'.repeat(32)}`)) {
        polls += 1;
        if (polls < 2) {
          return new Response(JSON.stringify({ status: 'pending', expiresAt: Date.now() + 60_000 }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            status: 'approved',
            deviceToken: 'lo_dev_abc123',
            serverId: 'lo_pc_1',
            serverName: '宿舍电脑',
            serverNow: Date.now() + 100,
            p2p: P2P
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const phases: string[] = [];
    const cfg = await pairWithCompanionApproval({
      url: '127.0.0.1:5202',
      deviceName: '测试手机',
      via: 'usb',
      fetchImpl: fakeFetch,
      pollIntervalMs: 1,
      onProgress: (phase) => phases.push(phase)
    });

    expect(calls[0].url).toBe('http://127.0.0.1:5202/api/v1/companion/pair/request');
    expect(calls[0].method).toBe('POST');
    expect(JSON.parse(calls[0].body!)).toMatchObject({
      deviceName: '测试手机',
      platform: expect.stringMatching(/^android-(phone|tablet)$/),
      via: 'usb'
    });
    expect(phases).toEqual(['waiting', 'approved']);
    expect(polls).toBe(2);
    expect(cfg.deviceToken).toBe('lo_dev_abc123');
    expect(cfg.serverName).toBe('宿舍电脑');
    expect(cfg.activeEndpoint).toEqual({ kind: 'lan', url: 'http://127.0.0.1:5202' });
    expect(cfg.endpoints.map((e) => e.kind)).toEqual(['lan', 'p2p']);
    expect(cfg.endpoints[1].url).toBe('http://127.0.0.1:5212');
    expect(getCompanionConfig()?.serverName).toBe('宿舍电脑');
    clearCompanionConfig();
  });

  it('P5: retries transient poll failures instead of aborting an approved pairing', async () => {
    clearCompanionConfig();
    localStorage.removeItem('lo.android.deviceId');
    let posts = 0;
    let polls = 0;
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/pair/request')) {
        posts += 1;
        return new Response(
          JSON.stringify({ requestId: '1'.repeat(24), pollToken: '2'.repeat(32), expiresAt: Date.now() + 60_000 }),
          { status: 200 }
        );
      }
      polls += 1;
      if (polls === 1) throw new TypeError('Failed to fetch');
      if (polls === 2) return new Response('', { status: 502 });
      if (polls === 3) {
        return new Response(JSON.stringify({ status: 'pending', expiresAt: Date.now() + 60_000 }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          status: 'approved',
          deviceToken: 'lo_dev_retry_ok',
          serverId: 'lo_pc_retry',
          serverName: '宿舍电脑',
          serverNow: Date.now()
        }),
        { status: 200 }
      );
    };

    const cfg = await pairWithCompanionApproval({
      url: 'http://192.168.1.8:5202',
      fetchImpl: fakeFetch,
      pollIntervalMs: 1,
      timeoutMs: 5000
    });

    expect(posts).toBe(1);
    expect(polls).toBe(4);
    expect(cfg.deviceToken).toBe('lo_dev_retry_ok');
    expect(getCompanionConfig()?.deviceToken).toBe('lo_dev_retry_ok');
    clearCompanionConfig();
  });

  it('P5: re-registers the pairing request when the desktop forgot it (restart or companion toggle)', async () => {
    clearCompanionConfig();
    localStorage.removeItem('lo.android.deviceId');
    let posts = 0;
    let polls = 0;
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/pair/request')) {
        posts += 1;
        return new Response(
          JSON.stringify({
            requestId: posts === 1 ? '3'.repeat(24) : '4'.repeat(24),
            pollToken: posts === 1 ? '5'.repeat(32) : '6'.repeat(32),
            expiresAt: Date.now() + 60_000
          }),
          { status: 200 }
        );
      }
      polls += 1;
      if (polls === 1) {
        return new Response(
          JSON.stringify({ error: { code: 'PAIR_REQUEST', message: '配对请求无效或已过期' } }),
          { status: 404 }
        );
      }
      if (polls === 2) {
        return new Response(JSON.stringify({ status: 'pending', expiresAt: Date.now() + 60_000 }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          status: 'approved',
          deviceToken: 'lo_dev_reregistered',
          serverId: 'lo_pc_retry',
          serverName: '宿舍电脑',
          serverNow: Date.now()
        }),
        { status: 200 }
      );
    };

    const cfg = await pairWithCompanionApproval({
      url: 'http://192.168.1.8:5202',
      fetchImpl: fakeFetch,
      pollIntervalMs: 1,
      timeoutMs: 5000
    });

    expect(posts).toBe(2);
    expect(polls).toBe(3);
    expect(cfg.deviceToken).toBe('lo_dev_reregistered');
    clearCompanionConfig();
  });

  it('P5: reports desktop rejection, expiry and timeout without saving config', async () => {
    clearCompanionConfig();
    const makeFetch = (pollResponse: () => Response): typeof fetch => async (input) => {
      if (String(input).endsWith('/pair/request')) {
        return new Response(
          JSON.stringify({ requestId: 'c'.repeat(24), pollToken: 'd'.repeat(32), expiresAt: Date.now() + 60_000 }),
          { status: 200 }
        );
      }
      return pollResponse();
    };
    await expect(pairWithCompanionApproval({
      url: 'http://192.168.43.9:5202',
      fetchImpl: makeFetch(() => new Response(JSON.stringify({ status: 'rejected' }), { status: 200 })),
      pollIntervalMs: 1
    })).rejects.toThrow('拒绝');
    await expect(pairWithCompanionApproval({
      url: 'http://192.168.43.9:5202',
      fetchImpl: makeFetch(() => new Response(
        JSON.stringify({ error: { code: 'PAIR_EXPIRED', message: '配对请求已过期，请在手机上重新发起' } }),
        { status: 410 }
      )),
      pollIntervalMs: 1
    })).rejects.toThrow('过期');
    await expect(pairWithCompanionApproval({
      url: 'http://192.168.43.9:5202',
      fetchImpl: makeFetch(() => new Response(
        JSON.stringify({ status: 'pending', expiresAt: Date.now() + 60_000 }),
        { status: 200 }
      )),
      pollIntervalMs: 1,
      timeoutMs: 20
    })).rejects.toThrow('超时');
    expect(getCompanionConfig()).toBeNull();
  });

  it('P5: surfaces request errors and supports single poll / cancellation', async () => {
    const disabledFetch: typeof fetch = async () => new Response(
      JSON.stringify({ error: { code: 'COMPANION_DISABLED', message: '电脑端尚未开启局域网伴侣' } }),
      { status: 403 }
    );
    await expect(requestCompanionPairing({ url: 'http://192.168.1.9:5202', fetchImpl: disabledFetch }))
      .rejects.toThrow('尚未开启局域网伴侣');

    const pendingFetch: typeof fetch = async () => new Response(
      JSON.stringify({ status: 'pending', expiresAt: 123 }),
      { status: 200 }
    );
    await expect(pollCompanionPairRequest({
      url: '192.168.1.9:5202',
      requestId: 'e'.repeat(24),
      pollToken: 'f'.repeat(32),
      fetchImpl: pendingFetch
    })).resolves.toEqual({ status: 'pending', expiresAt: 123 });

    const controller = new AbortController();
    controller.abort();
    await expect(pairWithCompanionApproval({
      url: '192.168.1.9:5202',
      fetchImpl: async (input) => String(input).endsWith('/pair/request')
        ? new Response(JSON.stringify({ requestId: 'a'.repeat(24), pollToken: 'b'.repeat(32), expiresAt: Date.now() + 60_000 }), { status: 200 })
        : new Response(JSON.stringify({ status: 'pending', expiresAt: Date.now() + 60_000 }), { status: 200 }),
      pollIntervalMs: 1,
      signal: controller.signal
    })).rejects.toThrow('取消');
  });

  it('P5: desktop helpers list, approve and reject requests via the loopback api', async () => {
    const meta = document.createElement('meta');
    meta.name = 'lo-service-token';
    meta.content = 'master-token';
    document.head.appendChild(meta);
    const seen: Array<{ url: string; method: string; auth?: string }> = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seen.push({ url: String(input), method: init?.method ?? 'GET', auth: headers.Authorization });
      if (String(input).endsWith('/approve')) {
        return new Response(JSON.stringify({ id: 'x'.repeat(24), deviceName: 'Phone', status: 'approved' }), { status: 200 });
      }
      if (String(input).endsWith('/reject')) {
        return new Response(JSON.stringify({ id: 'y'.repeat(24), deviceName: 'Pad', status: 'rejected' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ requests: [{ id: 'x'.repeat(24), deviceName: 'Phone' }] }),
        { status: 200 }
      );
    });
    try {
      const list = await listCompanionPairRequests();
      expect(list).toHaveLength(1);
      expect((await approveCompanionPairRequest('x'.repeat(24))).status).toBe('approved');
      expect((await rejectCompanionPairRequest('y'.repeat(24))).status).toBe('rejected');
      expect(seen.map((s) => s.method)).toEqual(['GET', 'POST', 'POST']);
      expect(seen[0].url).toBe('/api/v1/companion/pair/requests');
      expect(seen[1].url).toBe(`/api/v1/companion/pair/requests/${'x'.repeat(24)}/approve`);
      expect(seen[2].url).toBe(`/api/v1/companion/pair/requests/${'y'.repeat(24)}/reject`);
      expect(seen.every((s) => s.auth === 'Bearer master-token')).toBe(true);
    } finally {
      spy.mockRestore();
      meta.remove();
    }
  });

  it('P6: ping reports current endpoints and refresh merges valid new addresses into saved config', async () => {
    clearCompanionConfig();
    saveCompanionConfig({
      serverId: 's-pc',
      serverName: 'PC',
      deviceId: 'and_probe',
      deviceName: 'Phone',
      platform: 'android-phone',
      deviceToken: 'lo_dev_probe',
      endpoints: [{ kind: 'lan', url: 'http://192.168.1.9:5202' }],
      activeEndpoint: { kind: 'lan', url: 'http://192.168.1.9:5202' },
      wifiOnlyLargeFiles: true,
      clockOffsetMs: 0,
      autoRealtimeSync: true
    });
    const pingBody = {
      ok: true,
      serverId: 's-pc',
      serverName: 'PC',
      serverNow: Date.now(),
      gatewayOnline: false,
      endpoints: [
        { kind: 'lan', url: 'http://192.168.43.9:5202' },
        { kind: 'lan', url: 'http://192.168.1.9:5202' },
        { kind: 'lan', url: 'https://evil.example/x' },
        { kind: 'vpn', url: 'http://100.64.0.5:5202' }
      ]
    };
    const fakeFetch: typeof fetch = async (input) => {
      if (String(input).endsWith('/api/v1/companion/ping')) {
        return new Response(JSON.stringify(pingBody), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
    try {
      const ping = await probeCompanionEndpoints(
        [{ kind: 'lan', url: 'http://192.168.1.9:5202' }],
        'lo_dev_probe',
        'and_probe',
        { fetchImpl: fakeFetch, lanTimeoutMs: 100 }
      );
      expect(ping?.endpoints?.map((e) => e.url)).toEqual([
        'http://192.168.43.9:5202',
        'http://192.168.1.9:5202',
        'http://100.64.0.5:5202'
      ]);

      const refreshed = await refreshCompanionConnection({ force: true, allowRestart: false });
      expect(refreshed).not.toBeNull();
      const saved = getCompanionConfig();
      expect(saved?.endpoints.map((e) => e.url)).toEqual(
        expect.arrayContaining([
          'http://192.168.1.9:5202',
          'http://192.168.43.9:5202',
          'http://100.64.0.5:5202'
        ])
      );
      expect(saved?.endpoints.some((e) => e.url.includes('evil'))).toBe(false);
    } finally {
      spy.mockRestore();
      clearCompanionConfig();
    }
  });

  it('P7: refresh prunes stale automatic endpoints while keeping the active endpoint and manual backups', async () => {
    clearCompanionConfig();
    saveCompanionConfig({
      serverId: 's-pc',
      serverName: 'PC',
      deviceId: 'and_prune',
      deviceName: 'Tablet',
      platform: 'android-tablet',
      deviceToken: 'lo_dev_prune',
      endpoints: [
        { kind: 'lan', url: 'http://10.4.66.225:5202' },
        { kind: 'lan', url: 'http://192.168.43.9:5202' },
        { kind: 'vpn', url: 'http://100.76.140.56:5202' },
        { kind: 'lan', url: 'http://127.0.0.1:5202', source: 'manual' }
      ],
      activeEndpoint: { kind: 'lan', url: 'http://192.168.43.9:5202' },
      wifiOnlyLargeFiles: true,
      clockOffsetMs: 0,
      autoRealtimeSync: true
    });
    const pingBody = {
      ok: true,
      serverId: 's-pc',
      serverName: 'PC',
      serverNow: Date.now(),
      gatewayOnline: false,
      endpoints: [{ kind: 'vpn', url: 'http://100.76.129.64:5202' }]
    };
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (!url.startsWith('http://192.168.43.9:5202/')) {
        throw new TypeError('unreachable');
      }
      if (url.endsWith('/api/v1/companion/ping')) {
        return new Response(JSON.stringify(pingBody), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
    try {
      const refreshed = await refreshCompanionConnection({ force: true, allowRestart: false });
      expect(refreshed).not.toBeNull();
      const saved = getCompanionConfig();
      expect(saved?.endpoints.map((e) => e.url)).toEqual([
        'http://192.168.43.9:5202',
        'http://127.0.0.1:5202',
        'http://100.76.129.64:5202'
      ]);
      expect(saved?.endpoints.find((e) => e.url === 'http://127.0.0.1:5202')?.source).toBe('manual');
      expect(saved?.activeEndpoint?.url).toBe('http://192.168.43.9:5202');
    } finally {
      spy.mockRestore();
      clearCompanionConfig();
    }
  });
});

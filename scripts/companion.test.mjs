// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { startService } from '../server/index.mjs';
import { isPrivateOrVpnHost } from '../server/companion.mjs';
import { buildPcEasytierArgs, p2pLocalForwardPort, sanitizeP2pPeers } from '../server/p2p.mjs';

const cleanups = [];
afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop();
    await fn();
  }
});

async function createTestServer(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-companion-'));
  const svc = await startService({ data: dir, port: 0, companionPort: 0, ...opts });
  const masterToken = fs.readFileSync(path.join(dir, '.token'), 'utf8').trim();
  cleanups.push(async () => {
    await svc.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    svc,
    masterToken,
    masterBase: `http://127.0.0.1:${svc.port}`,
    lanBase: () => `http://127.0.0.1:${svc.companionPort}`
  };
}

function masterHeaders(base, token) {
  return {
    Authorization: `Bearer ${token}`,
    Origin: base,
    'Content-Type': 'application/json'
  };
}

function deviceHeaders(token, deviceId) {
  return {
    Authorization: `Bearer ${token}`,
    'X-LO-Device-Id': deviceId,
    Origin: 'http://tauri.localhost',
    'Content-Type': 'application/json'
  };
}

describe('LAN Companion & Multi-Device Sync (T1–T5)', () => {
  it('T1 & T2: pairs phone + tablet with hashed tokens, isolates forbidden routes (403), and revokes individually (401 TOKEN_REVOKED)', async () => {
    const { svc, masterToken, masterBase, lanBase } = await createTestServer();

    // Start pairing for phone
    const start1 = await fetch(`${masterBase}/api/v1/companion/pair/start`, {
      method: 'POST',
      headers: masterHeaders(masterBase, masterToken)
    });
    expect(start1.status).toBe(200);
    const pair1 = await start1.json();
    expect(pair1.pin).toMatch(/^\d{6}$/);
    expect(svc.companionPort).toBeGreaterThan(0);

    const complete1 = await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
      method: 'POST',
      headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: pair1.pin,
        nonce: pair1.nonce,
        deviceId: 'phone-001',
        deviceName: 'Xiaomi 15',
        platform: 'android-phone'
      })
    });
    expect(complete1.status).toBe(200);
    const phoneAuth = await complete1.json();
    expect(phoneAuth.deviceToken.startsWith('lo_dev_')).toBe(true);

    // Pair a second device (tablet)
    const pair2 = await (
      await fetch(`${masterBase}/api/v1/companion/pair/start`, {
        method: 'POST',
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    const tabletAuth = await (
      await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
        method: 'POST',
        headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: pair2.pin,
          nonce: pair2.nonce,
          deviceId: 'tablet-001',
          deviceName: 'vivo Pad3',
          platform: 'android-tablet'
        })
      })
    ).json();
    expect(tabletAuth.deviceToken.startsWith('lo_dev_')).toBe(true);
    expect(tabletAuth.deviceToken).not.toBe(phoneAuth.deviceToken);

    // Raw token must never be stored in plaintext in SQLite
    const rawRows = svc.store.db.prepare('SELECT token_hash FROM paired_devices').all();
    expect(rawRows.length).toBe(2);
    for (const r of rawRows) {
      expect(r.token_hash).not.toContain('lo_dev_');
      expect(r.token_hash).toMatch(/^[a-f0-9]{64}$/);
    }

    // Both devices can ping and fetch android changes
    const p1 = await fetch(`${lanBase()}/api/v1/companion/ping`, {
      headers: deviceHeaders(phoneAuth.deviceToken, 'phone-001')
    });
    expect(p1.status).toBe(200);
    const c2 = await fetch(`${lanBase()}/api/v1/changes?scope=android`, {
      headers: deviceHeaders(tabletAuth.deviceToken, 'tablet-001')
    });
    expect(c2.status).toBe(200);

    // T2: Forbidden routes must return 403
    const forbiddenWorkspace = await fetch(`${lanBase()}/api/v1/file-tools/list`, {
      method: 'POST',
      headers: deviceHeaders(phoneAuth.deviceToken, 'phone-001'),
      body: JSON.stringify({})
    });
    expect(forbiddenWorkspace.status).toBe(403);

    const forbiddenAiForward = await fetch(`${lanBase()}/api/v1/ai-forward`, {
      method: 'POST',
      headers: deviceHeaders(phoneAuth.deviceToken, 'phone-001'),
      body: JSON.stringify({})
    });
    expect(forbiddenAiForward.status).toBe(403);

    // Revoke phone only
    const rev = await fetch(`${masterBase}/api/v1/companion/devices/phone-001`, {
      method: 'DELETE',
      headers: masterHeaders(masterBase, masterToken)
    });
    expect(rev.status).toBe(200);

    const phoneAfter = await fetch(`${lanBase()}/api/v1/changes?scope=android`, {
      headers: deviceHeaders(phoneAuth.deviceToken, 'phone-001')
    });
    expect(phoneAfter.status).toBe(401);
    expect((await phoneAfter.json()).error.code).toBe('TOKEN_REVOKED');

    // Tablet still works
    const tabletAfter = await fetch(`${lanBase()}/api/v1/changes?scope=android`, {
      headers: deviceHeaders(tabletAuth.deviceToken, 'tablet-001')
    });
    expect(tabletAfter.status).toBe(200);
  });

  it('T3: allows gateway chat proxy for paired device while blocking login and logs with 403', async () => {
    // Fake local launcher gateway
    const gw = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, route: req.url }));
    });
    await new Promise((r) => gw.listen(0, '127.0.0.1', r));
    cleanups.push(() => new Promise((r) => gw.close(r)));
    const gwPort = gw.address().port;

    const { masterToken, masterBase, lanBase } = await createTestServer({ gatewayPort: gwPort });
    const pair = await (
      await fetch(`${masterBase}/api/v1/companion/pair/start`, {
        method: 'POST',
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    const dev = await (
      await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
        method: 'POST',
        headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pair.pin, nonce: pair.nonce, deviceId: 'tab-gw', platform: 'android-tablet' })
      })
    ).json();

    const chatRes = await fetch(`${lanBase()}/gw/workbuddy/v1/chat/completions`, {
      method: 'POST',
      headers: deviceHeaders(dev.deviceToken, 'tab-gw'),
      body: JSON.stringify({ model: 'gpt', messages: [] })
    });
    expect(chatRes.status).toBe(200);
    expect((await chatRes.json()).ok).toBe(true);

    const loginRes = await fetch(`${lanBase()}/gw/workbuddy/login`, {
      method: 'POST',
      headers: deviceHeaders(dev.deviceToken, 'tab-gw'),
      body: JSON.stringify({})
    });
    expect(loginRes.status).toBe(403);

    const logsRes = await fetch(`${lanBase()}/gw/logs`, {
      headers: deviceHeaders(dev.deviceToken, 'tab-gw')
    });
    expect(logsRes.status).toBe(403);
  });

  it('T4 & T5 & File Transfer: filters oversized daily PDFs, merges FSRS word progress, and transfers binary objects with SHA-256 verification', async () => {
    const { masterToken, masterBase, lanBase } = await createTestServer();
    const pair = await (
      await fetch(`${masterBase}/api/v1/companion/pair/start`, {
        method: 'POST',
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    const dev = await (
      await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
        method: 'POST',
        headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pair.pin, nonce: pair.nonce, deviceId: 'tab-sync', platform: 'android-tablet' })
      })
    ).json();

    // T4: Seed 2 lightweight English daily articles + 1 15MB People's Daily PDF on PC
    await fetch(`${masterBase}/api/v1/tables/articles`, {
      method: 'PUT',
      headers: masterHeaders(masterBase, masterToken),
      body: JSON.stringify({
        rows: [
          { id: 'en-1', title: 'Economist Daily 1', source: 'daily-push', size: 12000, updatedAt: 1000 },
          { id: 'en-2', title: 'Guardian Daily 2', source: 'daily-push', size: 18000, updatedAt: 1001 },
          { id: 'rmrb-1', title: '人民日报 2026-12-29', source: 'peoples-daily', mime: 'application/pdf', size: 15 * 1024 * 1024, updatedAt: 1002 }
        ]
      })
    });

    const pulled = await (
      await fetch(`${lanBase()}/api/v1/tables/articles?since=0&scope=android`, {
        headers: deviceHeaders(dev.deviceToken, 'tab-sync')
      })
    ).json();
    expect(pulled.rows.map((r) => r.id)).toEqual(['en-1', 'en-2']);

    // T5: FSRS merge keeps higher reps and unions contexts even if older reps has a slightly newer timestamp
    await fetch(`${lanBase()}/api/v1/tables/words`, {
      method: 'PUT',
      headers: deviceHeaders(dev.deviceToken, 'tab-sync'),
      body: JSON.stringify({
        rows: [
          {
            word: 'ubiquitous',
            reps: 5,
            fsrs: { reps: 5, last_review: 5000 },
            contexts: [{ articleId: 'a1', sentence: 'Smartphones are ubiquitous.' }],
            updatedAt: 5000
          }
        ]
      })
    });
    await fetch(`${masterBase}/api/v1/tables/words`, {
      method: 'PUT',
      headers: masterHeaders(masterBase, masterToken),
      body: JSON.stringify({
        rows: [
          {
            word: 'ubiquitous',
            reps: 3,
            fsrs: { reps: 3, last_review: 4000 },
            contexts: [{ articleId: 'a2', sentence: 'Coffee shops are ubiquitous here.' }],
            updatedAt: 6000
          }
        ]
      })
    });
    const wordPage = await (
      await fetch(`${lanBase()}/api/v1/tables/words?since=0`, {
        headers: deviceHeaders(dev.deviceToken, 'tab-sync')
      })
    ).json();
    expect(wordPage.rows.length).toBe(1);
    expect(wordPage.rows[0].record.fsrs.reps).toBe(5);
    expect(wordPage.rows[0].record.contexts.length).toBe(2);

    // Binary file upload from tablet -> download from PC with SHA-256 integrity
    const pdfBytes = Buffer.from('%PDF-1.7 Learning OS Tablet Transfer Test\n');
    const sha = createHash('sha256').update(pdfBytes).digest('hex');
    const up = await fetch(`${lanBase()}/api/v1/objects/${sha}?kind=documents&mime=application/pdf`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${dev.deviceToken}`,
        'X-LO-Device-Id': 'tab-sync',
        Origin: 'http://tauri.localhost'
      },
      body: pdfBytes
    });
    expect(up.status).toBe(200);

    const down = await fetch(`${masterBase}/api/v1/objects/${sha}`, {
      headers: { Authorization: `Bearer ${masterToken}` }
    });
    expect(down.status).toBe(200);
    expect(down.headers.get('accept-ranges')).toBe('bytes');
    expect(Number(down.headers.get('content-length'))).toBe(pdfBytes.length);
    const received = Buffer.from(await down.arrayBuffer());
    expect(received.equals(pdfBytes)).toBe(true);

    // HTTP Range partial resume (206 Partial Content) for large cross-network files
    const partial = await fetch(`${lanBase()}/api/v1/objects/${sha}`, {
      headers: {
        Authorization: `Bearer ${dev.deviceToken}`,
        'X-LO-Device-Id': 'tab-sync',
        Range: 'bytes=10-'
      }
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe(`bytes 10-${pdfBytes.length - 1}/${pdfBytes.length}`);
    const tail = Buffer.from(await partial.arrayBuffer());
    expect(tail.equals(pdfBytes.subarray(10))).toBe(true);
  });

  it('T11: selective sync catalog returns lightweight sizes and pull-selected fetches ONLY checked articles', async () => {
    const { masterToken, masterBase, lanBase } = await createTestServer();
    const pair = await (
      await fetch(`${masterBase}/api/v1/companion/pair/start`, {
        method: 'POST',
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    const dev = await (
      await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
        method: 'POST',
        headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pair.pin, nonce: pair.nonce, deviceId: 'tab-sel', platform: 'android-tablet' })
      })
    ).json();

    await fetch(`${masterBase}/api/v1/tables/spaces`, {
      method: 'PUT',
      headers: masterHeaders(masterBase, masterToken),
      body: JSON.stringify({
        rows: [{ id: 'sp-math', name: '高等数学', updatedAt: 1000 }]
      })
    });
    await fetch(`${masterBase}/api/v1/tables/articles`, {
      method: 'PUT',
      headers: masterHeaders(masterBase, masterToken),
      body: JSON.stringify({
        rows: [
          { id: 'art-keep', title: '高数第1章讲义', spaceId: 'sp-math', kind: 'pdf', updatedAt: 2000 },
          { id: 'art-skip', title: '大部头教材500MB', spaceId: 'sp-math', kind: 'pdf', updatedAt: 2001 },
          { id: 'rmrb-big', title: '人民日报 2026-12-29', source: 'peoples-daily', mime: 'application/pdf', size: 20 * 1024 * 1024, updatedAt: 2002 }
        ]
      })
    });

    const catRes = await fetch(`${lanBase()}/api/v1/companion/catalog`, {
      headers: deviceHeaders(dev.deviceToken, 'tab-sel')
    });
    expect(catRes.status).toBe(200);
    const catalog = await catRes.json();
    expect(catalog.items.map((i) => i.id).sort()).toEqual(['art-keep', 'art-skip']);
    expect(catalog.courses).toEqual([{ id: 'sp-math', name: '高等数学', articleCount: 2 }]);

    // Pull ONLY art-keep; art-skip must NOT be returned
    const pullRes = await fetch(`${lanBase()}/api/v1/companion/pull-selected`, {
      method: 'POST',
      headers: deviceHeaders(dev.deviceToken, 'tab-sel'),
      body: JSON.stringify({ articleIds: ['art-keep'] })
    });
    expect(pullRes.status).toBe(200);
    const bundle = await pullRes.json();
    expect(bundle.articles.map((a) => a.id)).toEqual(['art-keep']);
  });

  it('T12: embedded EasyTier P2P config is issued to paired devices, allows loopback forward port, and isolates toggle route', async () => {
    expect(isPrivateOrVpnHost('127.0.0.1:5212', 5202)).toBe(true);
    expect(isPrivateOrVpnHost('localhost:5192', 5182)).toBe(true);
    expect(isPrivateOrVpnHost('10.88.122.115:5212', 5202)).toBe(false);
    expect(isPrivateOrVpnHost('127.0.0.1:5999', 5202)).toBe(false);
    expect(p2pLocalForwardPort(5202)).toBe(5212);
    expect(sanitizeP2pPeers(['udp://225284.xyz:11010', 'http://bad.example', 'tcp://a.b:11010'])).toEqual([
      'udp://225284.xyz:11010',
      'tcp://a.b:11010'
    ]);
    const args = buildPcEasytierArgs({
      networkName: 'lo-p2p-abc123',
      networkSecret: '0123456789abcdef',
      peers: ['udp://225284.xyz:11010'],
      rpcPort: 15880
    });
    expect(args).toContain('--no-tun');
    expect(args).toContain('--bind-device');
    expect(args).toContain('10.144.144.1/24');

    const { masterToken, masterBase, lanBase } = await createTestServer();
    const pair = await (
      await fetch(`${masterBase}/api/v1/companion/pair/start`, {
        method: 'POST',
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    const dev = await (
      await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
        method: 'POST',
        headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pair.pin, nonce: pair.nonce, deviceId: 'tab-p2p', platform: 'android-tablet' })
      })
    ).json();
    expect(dev.p2p).toBeTruthy();
    expect(dev.p2p.networkName).toMatch(/^lo-p2p-/);
    expect(dev.p2p.networkSecret.length).toBeGreaterThanOrEqual(16);
    expect(dev.p2p.pcVirtualIp).toBe('10.144.144.1');
    expect(dev.p2p.localForwardPort).toBe(p2pLocalForwardPort(dev.p2p.pcCompanionPort));

    const forbidden = await fetch(`${lanBase()}/api/v1/companion/p2p/toggle`, {
      method: 'POST',
      headers: deviceHeaders(dev.deviceToken, 'tab-p2p'),
      body: JSON.stringify({ enabled: false })
    });
    expect(forbidden.status).toBe(403);

    const updated = await (
      await fetch(`${masterBase}/api/v1/companion/p2p/toggle`, {
        method: 'POST',
        headers: masterHeaders(masterBase, masterToken),
        body: JSON.stringify({ enabled: true, peers: ['udp://225284.xyz:11010'] })
      })
    ).json();
    expect(updated.p2p.peers).toEqual(['udp://225284.xyz:11010']);

    const ping = await (
      await fetch(`${lanBase()}/api/v1/companion/ping`, {
        headers: deviceHeaders(dev.deviceToken, 'tab-p2p')
      })
    ).json();
    expect(ping.p2p.networkName).toBe(dev.p2p.networkName);
    expect(ping.p2p.peers).toEqual(['udp://225284.xyz:11010']);
  });

  it('T13: merges srs words & monotonic readingRecords safely and blocks device writes to metadata or read-only tables', async () => {
    const { masterToken, masterBase, lanBase } = await createTestServer();
    const pair = await (
      await fetch(`${masterBase}/api/v1/companion/pair/start`, {
        method: 'POST',
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    const dev = await (
      await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
        method: 'POST',
        headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pair.pin, nonce: pair.nonce, deviceId: 'tab-merge', platform: 'android-tablet' })
      })
    ).json();

    // readingRecords monotonic max merge even when older timestamp arrives later
    await fetch(`${lanBase()}/api/v1/tables/readingRecords`, {
      method: 'PUT',
      headers: deviceHeaders(dev.deviceToken, 'tab-merge'),
      body: JSON.stringify({
        rows: [{ record: { date: '2026-12-29', articleId: 'a1', words: 420 }, changedAt: 20000 }]
      })
    });
    await fetch(`${masterBase}/api/v1/tables/readingRecords`, {
      method: 'PUT',
      headers: masterHeaders(masterBase, masterToken),
      body: JSON.stringify({
        rows: [{ record: { date: '2026-12-29', articleId: 'a1', words: 180 }, changedAt: 10000 }]
      })
    });
    const recPage = await (
      await fetch(`${masterBase}/api/v1/tables/readingRecords?since=0`, {
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    expect(recPage.rows.length).toBe(1);
    expect(recPage.rows[0].record.words).toBe(420);

    // Real SavedWord srs.reps + memorized flag merge
    await fetch(`${lanBase()}/api/v1/tables/words`, {
      method: 'PUT',
      headers: deviceHeaders(dev.deviceToken, 'tab-merge'),
      body: JSON.stringify({
        rows: [
          {
            word: 'resilient',
            srs: { reps: 4, lastReview: 9000, due: 19000, stability: 5, difficulty: 4, elapsedDays: 2, scheduledDays: 4, lapses: 0, state: 2 },
            memorized: true,
            memorizedAt: 9000,
            contexts: [{ articleId: 'a1', articleTitle: 'T1', sentence: 'Be resilient.', addedAt: 9000 }],
            updatedAt: 9000
          }
        ]
      })
    });
    await fetch(`${masterBase}/api/v1/tables/words`, {
      method: 'PUT',
      headers: masterHeaders(masterBase, masterToken),
      body: JSON.stringify({
        rows: [
          {
            word: 'resilient',
            srs: { reps: 1, lastReview: 5000, due: 12000, stability: 2, difficulty: 5, elapsedDays: 1, scheduledDays: 1, lapses: 0, state: 1 },
            contexts: [{ articleId: 'a2', articleTitle: 'T2', sentence: 'A resilient system.', addedAt: 10000 }],
            updatedAt: 10000
          }
        ]
      })
    });
    const wPage = await (
      await fetch(`${masterBase}/api/v1/tables/words?since=0`, {
        headers: masterHeaders(masterBase, masterToken)
      })
    ).json();
    expect(wPage.rows[0].record.srs.reps).toBe(4);
    expect(wPage.rows[0].record.memorized).toBe(true);
    expect(wPage.rows[0].record.contexts.length).toBe(2);

    // Device token must NOT write local-only metadata (e.g. device-id) or PC read-only spaces,
    // while explicitly whitelisted lightweight user prefs (vocab.goalState / vocab.activeBook) ARE allowed.
    const metaWrite = await fetch(`${lanBase()}/api/v1/tables/metadata`, {
      method: 'PUT',
      headers: deviceHeaders(dev.deviceToken, 'tab-merge'),
      body: JSON.stringify({ rows: [{ key: 'device-id', value: 'hacked' }] })
    });
    expect(metaWrite.status).toBe(403);

    const vocabMetaWrite = await fetch(`${lanBase()}/api/v1/tables/metadata`, {
      method: 'PUT',
      headers: deviceHeaders(dev.deviceToken, 'tab-merge'),
      body: JSON.stringify({
        rows: [
          { key: 'vocab.goalState', value: JSON.stringify({ onboarded: true, goals: ['kaoyan'] }) },
          { key: 'vocab.activeBook', value: 'kaoyan-frequency' },
          { key: 'vocab.dailyNew', value: '20' }
        ]
      })
    });
    expect(vocabMetaWrite.status).toBe(200);

    // Seed an oversized desktop-only metadata blob on PC; scope=android must filter it out!
    await fetch(`${masterBase}/api/v1/tables/metadata`, {
      method: 'PUT',
      headers: masterHeaders(masterBase, masterToken),
      body: JSON.stringify({
        rows: [
          { key: 'ice-file-undo-v1', value: 'huge-desktop-undo-payload' },
          { key: 'device-id', value: 'pc-only-id' }
        ]
      })
    });
    const androidMetaPage = await (
      await fetch(`${lanBase()}/api/v1/tables/metadata?since=0&scope=android`, {
        headers: deviceHeaders(dev.deviceToken, 'tab-merge')
      })
    ).json();
    expect(androidMetaPage.rows.map((r) => r.id).sort()).toEqual([
      'vocab.activeBook',
      'vocab.dailyNew',
      'vocab.goalState'
    ]);

    const spaceWrite = await fetch(`${lanBase()}/api/v1/tables/spaces`, {
      method: 'PUT',
      headers: deviceHeaders(dev.deviceToken, 'tab-merge'),
      body: JSON.stringify({ rows: [{ id: 's1', name: 'overwrite' }] })
    });
    expect(spaceWrite.status).toBe(403);
  });
});

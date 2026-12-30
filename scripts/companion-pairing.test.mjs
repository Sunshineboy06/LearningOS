// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startService } from '../server/index.mjs';

const cleanups = [];
afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop();
    await fn();
  }
});

async function createEnabledServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-pairing-'));
  const svc = await startService({ data: dir, port: 0, companionPort: 0, autoP2p: false });
  const masterToken = fs.readFileSync(path.join(dir, '.token'), 'utf8').trim();
  cleanups.push(async () => {
    await svc.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const masterBase = `http://127.0.0.1:${svc.port}`;
  const masterHeaders = {
    Authorization: `Bearer ${masterToken}`,
    Origin: masterBase,
    'Content-Type': 'application/json'
  };
  const toggle = await fetch(`${masterBase}/api/v1/companion/toggle`, {
    method: 'POST',
    headers: masterHeaders,
    body: JSON.stringify({ enabled: true })
  });
  expect(toggle.status).toBe(200);
  const lanBase = `http://127.0.0.1:${svc.companionPort}`;
  return { svc, masterBase, masterHeaders, lanBase };
}

function requestPairing(lanBase, body, headers = {}) {
  return fetch(`${lanBase}/api/v1/companion/pair/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
}

function pollPairing(lanBase, requestId, pollToken) {
  return fetch(`${lanBase}/api/v1/companion/pair/request/${requestId}?token=${pollToken}`);
}

describe('Companion approval pairing (免地址 / 验证码配对)', () => {
  it('P0: pairing payload includes a loopback endpoint so a scanned QR works over USB forwarding', async () => {
    const { svc, masterBase, masterHeaders } = await createEnabledServer();
    const startRes = await fetch(`${masterBase}/api/v1/companion/pair/start`, {
      method: 'POST',
      headers: masterHeaders,
      body: '{}'
    });
    expect(startRes.status).toBe(200);
    const pairStart = await startRes.json();
    const loopback = { kind: 'lan', url: `http://127.0.0.1:${svc.companionPort}` };
    expect(pairStart.endpoints).toContainEqual(loopback);
    const loopbackIndex = pairStart.endpoints.findIndex((ep) => ep.url === loopback.url);
    for (let i = 0; i < pairStart.endpoints.length; i += 1) {
      if (pairStart.endpoints[i].kind === 'vpn') expect(i).toBeGreaterThan(loopbackIndex);
    }

    // Complete pairing through that loopback endpoint with the QR nonce.
    const completeRes = await fetch(`${loopback.url}/api/v1/companion/pair/complete`, {
      method: 'POST',
      headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: pairStart.pin,
        nonce: pairStart.nonce,
        deviceId: 'qr-phone-001',
        deviceName: 'QR Phone',
        platform: 'android-phone'
      })
    });
    expect(completeRes.status).toBe(200);
    const completed = await completeRes.json();
    expect(completed.deviceToken).toMatch(/^lo_dev_/);
    // The session is one-time and a wrong nonce is rejected.
    const replay = await fetch(`${loopback.url}/api/v1/companion/pair/complete`, {
      method: 'POST',
      headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: pairStart.pin,
        nonce: pairStart.nonce,
        deviceId: 'qr-phone-002',
        deviceName: 'QR Phone 2',
        platform: 'android-phone'
      })
    });
    expect(replay.status).toBe(401);
  });

  it('P1: request → desktop approve → phone receives device token exactly once', async () => {
    const { svc, masterBase, masterHeaders, lanBase } = await createEnabledServer();

    const requestRes = await requestPairing(lanBase, {
      deviceId: 'phone-001',
      deviceName: 'Xiaomi 15',
      platform: 'android-phone',
      via: 'lan'
    });
    expect(requestRes.status).toBe(200);
    const req = await requestRes.json();
    expect(req.requestId).toMatch(/^[a-f0-9]{24}$/);
    expect(req.pollToken).toMatch(/^[a-f0-9]{32}$/);
    expect(req.expiresAt).toBeGreaterThan(Date.now() + 60_000);

    const pending = await pollPairing(lanBase, req.requestId, req.pollToken);
    expect(pending.status).toBe(200);
    expect((await pending.json()).status).toBe('pending');

    const listedRes = await fetch(`${masterBase}/api/v1/companion/pair/requests`, {
      headers: masterHeaders
    });
    expect(listedRes.status).toBe(200);
    const listed = await listedRes.json();
    expect(listed.requests).toHaveLength(1);
    expect(listed.requests[0]).toMatchObject({
      id: req.requestId,
      deviceId: 'phone-001',
      deviceName: 'Xiaomi 15',
      platform: 'android-phone',
      via: 'lan'
    });
    expect(listed.requests[0].pollToken).toBeUndefined();

    const approveRes = await fetch(
      `${masterBase}/api/v1/companion/pair/requests/${req.requestId}/approve`,
      { method: 'POST', headers: masterHeaders, body: '{}' }
    );
    expect(approveRes.status).toBe(200);
    expect((await approveRes.json()).status).toBe('approved');

    const approvedRes = await pollPairing(lanBase, req.requestId, req.pollToken);
    expect(approvedRes.status).toBe(200);
    const approved = await approvedRes.json();
    expect(approved.status).toBe('approved');
    expect(approved.deviceToken).toMatch(/^lo_dev_[a-f0-9]+$/);
    expect(approved.serverId).toMatch(/^lo_/);
    expect(approved.serverName).toBeTruthy();
    expect(approved.p2p).toBeTruthy();

    // Approved result stays retrievable with the same poll token until expiry so a lost
    // response or a phone retry never strands an already-issued device token.
    const again = await pollPairing(lanBase, req.requestId, req.pollToken);
    expect(again.status).toBe(200);
    expect((await again.json()).deviceToken).toBe(approved.deviceToken);
    // A wrong token is still rejected while the approved result is retained.
    expect((await pollPairing(lanBase, req.requestId, 'deadbeef')).status).toBe(404);
    // After expiry the approved result is gone.
    svc.companion.pairRequests.get(req.requestId).expiresAt = Date.now() - 1;
    expect((await pollPairing(lanBase, req.requestId, req.pollToken)).status).toBe(410);

    // Raw device token is never stored in SQLite.
    const rows = svc.store.db.prepare('SELECT token_hash FROM paired_devices').all();
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[0].token_hash).not.toContain(approved.deviceToken.slice(7));

    // Issued token works for ping and ping now reports current LAN endpoints.
    const pingRes = await fetch(`${lanBase}/api/v1/companion/ping`, {
      headers: {
        Authorization: `Bearer ${approved.deviceToken}`,
        'X-LO-Device-Id': 'phone-001'
      }
    });
    expect(pingRes.status).toBe(200);
    const ping = await pingRes.json();
    expect(ping.ok).toBe(true);
    expect(Array.isArray(ping.endpoints)).toBe(true);
  });

  it('P2: gates disabled companion, missing master auth, device tokens and wrong poll token', async () => {
    const { svc, masterBase, masterHeaders, lanBase } = await createEnabledServer();

    // Without master token.
    const noAuth = await fetch(`${masterBase}/api/v1/companion/pair/requests`);
    expect(noAuth.status).toBe(401);

    await requestPairing(lanBase, {
      deviceId: 'phone-002',
      deviceName: 'Phone',
      platform: 'android-phone'
    });

    // A paired device token must never read or approve pairing requests.
    const pairStart = await (await fetch(`${masterBase}/api/v1/companion/pair/start`, {
      method: 'POST',
      headers: masterHeaders,
      body: '{}'
    })).json();
    const completed = await (await fetch(`${lanBase}/api/v1/companion/pair/complete`, {
      method: 'POST',
      headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: pairStart.pin,
        nonce: pairStart.nonce,
        deviceId: 'tablet-002',
        deviceName: 'Pad',
        platform: 'android-tablet'
      })
    })).json();
    const deviceHeaders = { Authorization: `Bearer ${completed.deviceToken}`, 'X-LO-Device-Id': 'tablet-002' };
    expect((await fetch(`${masterBase}/api/v1/companion/pair/requests`, { headers: deviceHeaders })).status).toBe(403);
    const listed = await (await fetch(`${masterBase}/api/v1/companion/pair/requests`, { headers: masterHeaders })).json();
    const requestId = listed.requests[0].id;
    expect((await fetch(`${masterBase}/api/v1/companion/pair/requests/${requestId}/approve`, {
      method: 'POST', headers: deviceHeaders, body: '{}'
    })).status).toBe(403);

    // Wrong poll token or unknown id.
    expect((await pollPairing(lanBase, requestId, 'deadbeef')).status).toBe(404);
    expect((await pollPairing(lanBase, 'a'.repeat(24), 'deadbeef')).status).toBe(404);

    // Invalid device identity rejected at request time.
    expect((await requestPairing(lanBase, { deviceId: 'x', deviceName: 'Bad' })).status).toBe(400);

    // Disabled companion rejects both new requests and polls (LAN listener is closed).
    await fetch(`${masterBase}/api/v1/companion/toggle`, {
      method: 'POST', headers: masterHeaders, body: JSON.stringify({ enabled: false })
    });
    await expect(requestPairing(lanBase, {
      deviceId: 'phone-003', deviceName: 'Phone', platform: 'android-phone'
    })).rejects.toThrow();
    expect(svc.companion.listPairingRequests()).toEqual([]);
  });

  it('P3: desktop reject, expiry, pending cap and per-IP rate limit', async () => {
    const { svc, masterBase, masterHeaders, lanBase } = await createEnabledServer();

    // Reject consumes the poll result once.
    const first = await (await requestPairing(lanBase, {
      deviceId: 'phone-010', deviceName: 'Phone A', platform: 'android-phone', via: 'usb'
    })).json();
    const rejectRes = await fetch(
      `${masterBase}/api/v1/companion/pair/requests/${first.requestId}/reject`,
      { method: 'POST', headers: masterHeaders, body: '{}' }
    );
    expect(rejectRes.status).toBe(200);
    expect((await rejectRes.json()).status).toBe('rejected');
    const rejectedPoll = await pollPairing(lanBase, first.requestId, first.pollToken);
    expect(rejectedPoll.status).toBe(200);
    expect((await rejectedPoll.json()).status).toBe('rejected');
    // Rejected result is also repeatable until expiry (lost response must not look like 404).
    const rejectedAgain = await pollPairing(lanBase, first.requestId, first.pollToken);
    expect(rejectedAgain.status).toBe(200);
    expect((await rejectedAgain.json()).status).toBe('rejected');
    svc.companion.pairRequests.get(first.requestId).expiresAt = Date.now() - 1;
    expect((await pollPairing(lanBase, first.requestId, first.pollToken)).status).toBe(410);

    // Expired request is pruned from the desktop list and returns 410 on poll.
    const second = await (await requestPairing(lanBase, {
      deviceId: 'phone-011', deviceName: 'Phone B', platform: 'android-phone'
    })).json();
    svc.companion.pairRequests.get(second.requestId).expiresAt = Date.now() - 1;
    const expiredPoll = await pollPairing(lanBase, second.requestId, second.pollToken);
    expect(expiredPoll.status).toBe(410);
    expect((await expiredPoll.json()).error.code).toBe('PAIR_EXPIRED');
    expect(svc.companion.listPairingRequests()).toEqual([]);

    // Pending cap: five open requests are allowed, the sixth is rejected with BUSY.
    for (let i = 0; i < 5; i += 1) {
      expect((await requestPairing(lanBase, {
        deviceId: `cap-device-${i}`, deviceName: `Phone ${i}`, platform: 'android-phone'
      })).status).toBe(200);
    }
    const overCap = await requestPairing(lanBase, {
      deviceId: 'cap-device-5', deviceName: 'Phone 5', platform: 'android-phone'
    });
    expect(overCap.status).toBe(429);
    expect((await overCap.json()).error.code).toBe('BUSY');
    expect(svc.companion.listPairingRequests()).toHaveLength(5);

    // Clear pending, then hit the per-IP requests-per-minute limit.
    for (const item of svc.companion.listPairingRequests()) svc.companion.rejectPairingRequest(item.id);
    svc.companion.pairRequests.clear();
    svc.companion.pairRequestRate.clear();
    for (let i = 0; i < 12; i += 1) {
      const created = await requestPairing(lanBase, {
        deviceId: `rate-device-${i}`, deviceName: `Rate ${i}`, platform: 'android-phone'
      });
      expect(created.status).toBe(200);
      const { requestId } = await created.json();
      await fetch(`${masterBase}/api/v1/companion/pair/requests/${requestId}/reject`, {
        method: 'POST', headers: masterHeaders, body: '{}'
      });
    }
    const limited = await requestPairing(lanBase, {
      deviceId: 'rate-device-over', deviceName: 'Rate over', platform: 'android-phone'
    });
    expect(limited.status).toBe(429);
    expect((await limited.json()).error.code).toBe('RATE_LIMIT');
  });

  it('resends the same pending request for the same device and IP (idempotent retry)', async () => {
    const { lanBase } = await createEnabledServer();
    const body = { deviceId: 'retry-device', deviceName: 'Retry', platform: 'android-phone', via: 'usb' };
    const a = await (await requestPairing(lanBase, body)).json();
    const b = await (await requestPairing(lanBase, body)).json();
    expect(b.requestId).toBe(a.requestId);
    expect(b.pollToken).toBe(a.pollToken);
    expect(b.expiresAt).toBe(a.expiresAt);
  });
});

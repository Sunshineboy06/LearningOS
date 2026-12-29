// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startService } from '../server/index.mjs';
import { ANDROID_SYNC_TABLES } from '../server/companion.mjs';

const cleanups = [];
afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop();
    await fn();
  }
});

async function createServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-sync-'));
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

async function pairDevice(masterBase, masterHeaders, lanBase, deviceId, deviceName = 'Xiaomi 15') {
  const pair = await (
    await fetch(`${masterBase}/api/v1/companion/pair/start`, {
      method: 'POST',
      headers: masterHeaders,
      body: '{}'
    })
  ).json();
  const complete = await (
    await fetch(`${lanBase}/api/v1/companion/pair/complete`, {
      method: 'POST',
      headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: pair.pin,
        nonce: pair.nonce,
        deviceId,
        deviceName,
        platform: 'android-phone'
      })
    })
  ).json();
  return {
    deviceId,
    token: complete.deviceToken,
    headers: {
      Authorization: `Bearer ${complete.deviceToken}`,
      'X-LO-Device-Id': deviceId,
      Origin: 'http://tauri.localhost',
      'Content-Type': 'application/json'
    }
  };
}

describe('Three-end sync hardening protocol (S1-S3)', () => {
  it('S1: exposes dataset epoch, filtered sync state for devices, and reports epoch through ping', async () => {
    const { masterBase, masterHeaders, lanBase, svc } = await createServer();
    const phone = await pairDevice(masterBase, masterHeaders, lanBase, 'phone-s1');

    // Seed a syncable table and a local-only table on the PC.
    await fetch(`${masterBase}/api/v1/tables/lessons`, {
      method: 'PUT',
      headers: masterHeaders,
      body: JSON.stringify({ rows: [{ id: 'lesson-1', title: '极限', updatedAt: 1000 }] })
    });
    await fetch(`${masterBase}/api/v1/tables/dictEnCache`, {
      method: 'PUT',
      headers: masterHeaders,
      body: JSON.stringify({ rows: [{ word: 'local-only', entry: {}, updatedAt: 1000 }] })
    });

    const masterStateRes = await fetch(`${masterBase}/api/v1/sync/state`, { headers: masterHeaders });
    expect(masterStateRes.status).toBe(200);
    const masterState = await masterStateRes.json();
    expect(masterState.epoch).toMatch(/^lo_ep_[a-f0-9]+$/);
    expect(masterState.tables.lessons).toBeGreaterThan(0);
    expect(masterState.tables.dictEnCache).toBeGreaterThan(0);
    expect(masterState.counts.lessons).toBe(1);

    const deviceStateRes = await fetch(`${lanBase}/api/v1/sync/state`, { headers: phone.headers });
    expect(deviceStateRes.status).toBe(200);
    const deviceState = await deviceStateRes.json();
    expect(deviceState.epoch).toBe(masterState.epoch);
    expect(deviceState.tables.lessons).toBeGreaterThan(0);
    expect(deviceState.tables.dictEnCache).toBeUndefined();
    expect(deviceState.counts.dictEnCache).toBeUndefined();
    expect(Object.keys(deviceState.tables).every((name) => ANDROID_SYNC_TABLES.has(name))).toBe(true);

    const ping = await (
      await fetch(`${lanBase}/api/v1/companion/ping`, { headers: phone.headers })
    ).json();
    expect(ping.dataEpoch).toBe(masterState.epoch);

    // Device pull access is reflected in companion status telemetry.
    const status = await (
      await fetch(`${masterBase}/api/v1/companion/status`, { headers: masterHeaders })
    ).json();
    const device = status.devices.find((item) => item.deviceId === 'phone-s1');
    expect(device.lastSyncAt).toBeTypeOf('number');
    expect(device.lastPullAt).toBeTypeOf('number');

    // A recreated database produces a new epoch.
    const second = await createServer();
    const secondState = await (
      await fetch(`${second.masterBase}/api/v1/sync/state`, { headers: second.masterHeaders })
    ).json();
    expect(secondState.epoch).not.toBe(masterState.epoch);
    expect(secondState.epoch).toMatch(/^lo_ep_[a-f0-9]+$/);
    expect(svc.store.dataEpoch()).toBe(masterState.epoch);
  });

  it('S2: records per-device sync reports and exposes them in status for the desktop overview', async () => {
    const { masterBase, masterHeaders, lanBase } = await createServer();
    const phone = await pairDevice(masterBase, masterHeaders, lanBase, 'phone-s2', 'Pixel 9');

    const forbidden = await fetch(`${lanBase}/api/v1/companion/sync/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://tauri.localhost' },
      body: JSON.stringify({ pushedRows: 1 })
    });
    expect(forbidden.status).toBe(401);

    const reportRes = await fetch(`${lanBase}/api/v1/companion/sync/report`, {
      method: 'POST',
      headers: phone.headers,
      body: JSON.stringify({
        pushedRows: 7,
        pulledRows: 11,
        conflicts: 2,
        epochReset: false,
        durationMs: 640
      })
    });
    expect(reportRes.status).toBe(200);
    expect(await reportRes.json()).toEqual({ ok: true });

    const status = await (
      await fetch(`${masterBase}/api/v1/companion/status`, { headers: masterHeaders })
    ).json();
    const device = status.devices.find((item) => item.deviceId === 'phone-s2');
    expect(device).toMatchObject({
      deviceName: 'Pixel 9',
      lastPushedRows: 7,
      lastPulledRows: 11,
      lastConflicts: 2,
      lastSyncMs: 640
    });
    expect(device.lastSyncAt).toBeTypeOf('number');
  });

  it('S3: reports stale LWW rejections distinctly from unchanged writes', async () => {
    const { masterBase, masterHeaders, lanBase } = await createServer();
    const phone = await pairDevice(masterBase, masterHeaders, lanBase, 'phone-s3');

    const newer = await fetch(`${lanBase}/api/v1/tables/lessons`, {
      method: 'PUT',
      headers: phone.headers,
      body: JSON.stringify({
        rows: [{ record: { id: 'lesson-1', title: '新版本', updatedAt: 500 }, changedAt: 500 }]
      })
    });
    expect(newer.status).toBe(200);
    expect(await newer.json()).toMatchObject({ written: 1, stale: 0, unchanged: 0 });

    const duplicate = await fetch(`${lanBase}/api/v1/tables/lessons`, {
      method: 'PUT',
      headers: phone.headers,
      body: JSON.stringify({
        rows: [{ record: { id: 'lesson-1', title: '新版本', updatedAt: 500 }, changedAt: 500 }]
      })
    });
    expect(await duplicate.json()).toMatchObject({ written: 0, stale: 0, unchanged: 1, skipped: 1 });

    const stale = await fetch(`${lanBase}/api/v1/tables/lessons`, {
      method: 'PUT',
      headers: phone.headers,
      body: JSON.stringify({
        rows: [{ record: { id: 'lesson-1', title: '旧版本', updatedAt: 200 }, changedAt: 200 }]
      })
    });
    expect(await stale.json()).toMatchObject({ written: 0, stale: 1, unchanged: 0, skipped: 1 });
    expect(
      await (
        await fetch(`${masterBase}/api/v1/tables/lessons`, { headers: masterHeaders })
      ).json()
    ).toMatchObject({
      rows: [expect.objectContaining({ record: expect.objectContaining({ title: '新版本' }) })]
    });
  });
});

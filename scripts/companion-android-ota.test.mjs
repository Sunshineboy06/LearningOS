// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { startService } from '../server/index.mjs';
import { companionReadiness, isCompanionAllowedRoute } from '../server/companion.mjs';
import { createAndroidBundle } from '../server/android-bundle.mjs';

const cleanups = [];
const savedEnv = {
  LO_PUBLIC_DIR: process.env.LO_PUBLIC_DIR,
  LO_ANDROID_BUNDLE_DIR: process.env.LO_ANDROID_BUNDLE_DIR
};

function restoreEnv(key, value) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(async () => {
  restoreEnv('LO_PUBLIC_DIR', savedEnv.LO_PUBLIC_DIR);
  restoreEnv('LO_ANDROID_BUNDLE_DIR', savedEnv.LO_ANDROID_BUNDLE_DIR);
  while (cleanups.length) {
    const fn = cleanups.pop();
    await fn();
  }
});

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function masterHeaders(base, token) {
  return {
    Authorization: `Bearer ${token}`,
    Origin: base,
    'Content-Type': 'application/json'
  };
}

function deviceHeaders(token, deviceId, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    'X-LO-Device-Id': deviceId,
    Origin: 'http://tauri.localhost',
    ...extra
  };
}

async function createTestServer(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-android-ota-'));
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

async function pairDevice({ masterBase, masterToken, lanBase, deviceId = 'ota-phone' }) {
  const pair = await (
    await fetch(`${masterBase}/api/v1/companion/pair/start`, {
      method: 'POST',
      headers: masterHeaders(masterBase, masterToken)
    })
  ).json();
  const auth = await (
    await fetch(`${lanBase()}/api/v1/companion/pair/complete`, {
      method: 'POST',
      headers: { Origin: 'http://tauri.localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: pair.pin,
        nonce: pair.nonce,
        deviceId,
        deviceName: 'OTA Test Phone',
        platform: 'android-phone'
      })
    })
  ).json();
  return auth.deviceToken;
}

function prepareFixtures(dir) {
  const bundleDir = path.join(dir, 'android-bundle');
  const bundleBytes = Buffer.from('console.log("learning-os android bundle");\n');
  const manifest = {
    schemaVersion: 1,
    bundleVersion: '319.1.5-m.20261229.1',
    minShellVersionCode: 1,
    builtAt: 1790000000000,
    notes: 'OTA fixture',
    files: [
      { path: 'assets/main.js', size: bundleBytes.length, sha256: sha256(bundleBytes) }
    ]
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2));
  const sigBytes = Buffer.from('fixture-ed25519-signature-base64');
  const nestedBytes = Buffer.from('nested bundle asset\n');
  fs.mkdirSync(path.join(bundleDir, 'assets', 'nested'), { recursive: true });
  fs.writeFileSync(path.join(bundleDir, 'manifest.json'), manifestBytes);
  fs.writeFileSync(path.join(bundleDir, 'manifest.sig'), sigBytes);
  fs.writeFileSync(path.join(bundleDir, 'assets', 'main.js'), bundleBytes);
  fs.writeFileSync(path.join(bundleDir, 'assets', 'nested', 'data.txt'), nestedBytes);

  const pronunciationDir = path.join(dir, 'models', 'pronunciation-en');
  const pronunciationBytes = Buffer.from(Array.from({ length: 64 }, (_, i) => (i * 3) & 0xff));
  fs.mkdirSync(pronunciationDir, { recursive: true });
  fs.writeFileSync(path.join(pronunciationDir, 'pronunciada-en.bin'), pronunciationBytes);
  fs.writeFileSync(path.join(pronunciationDir, 'manifest.json'), '{"version":1}\n');

  const sensevoiceDir = path.join(dir, 'models', 'asr-sensevoice');
  fs.mkdirSync(sensevoiceDir, { recursive: true });
  fs.writeFileSync(path.join(sensevoiceDir, 'tokens.txt'), 'tok-0 0\n');

  const publicTtsDir = path.join(dir, 'public', 'tts');
  const joeBytes = Buffer.from(Array.from({ length: 64 }, (_, i) => i));
  fs.mkdirSync(publicTtsDir, { recursive: true });
  fs.writeFileSync(path.join(publicTtsDir, 'en_US-joe-medium.onnx'), joeBytes);
  fs.writeFileSync(path.join(publicTtsDir, 'en_US-joe-medium.onnx.json'), '{"model":"joe"}\n');
  fs.writeFileSync(path.join(publicTtsDir, 'MODEL_CARD-joe.txt'), 'joe model card\n');

  return {
    bundleDir,
    bundleBytes,
    manifest,
    manifestBytes,
    sigBytes,
    nestedBytes,
    pronunciationBytes,
    sensevoiceBytes: Buffer.from('tok-0 0\n'),
    publicTtsDir,
    joeBytes
  };
}

function rawLanGet(port, rawPath, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: rawPath,
        method: 'GET',
        headers
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('Android Companion OTA bundle & external packs (T19 companion half)', () => {
  it('allows only whitelisted GET routes for paired device tokens', () => {
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/android-bundle/manifest.json')).toBe(true);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/android-bundle/manifest.sig')).toBe(true);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/android-bundle/files/assets/main.js')).toBe(true);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx')).toBe(true);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/packs/pronunciation-en/pronunciada-en.bin')).toBe(true);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/packs/sensevoice-small-int8/tokens.txt')).toBe(true);

    expect(isCompanionAllowedRoute('POST', '/api/v1/companion/android-bundle/manifest.json')).toBe(false);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/packs/tts-ljspeech/en_US-ljspeech-medium.onnx')).toBe(false);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/packs/tts-joe/..%2Fsecret.txt')).toBe(false);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/android-bundle/files/..%2Fsecret.txt')).toBe(false);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/android-bundle/files/..%5Csecret.txt')).toBe(false);
    expect(isCompanionAllowedRoute('GET', '/api/v1/companion/ping')).toBe(false);
  });

  it('rejects missing tokens, invalid tokens and revoked tokens with 401', async () => {
    const { dir, masterToken, masterBase, lanBase } = await createTestServer();
    prepareFixtures(dir);
    // Starting pairing opens the LAN companion listener before a device token exists.
    await fetch(`${masterBase}/api/v1/companion/pair/start`, {
      method: 'POST',
      headers: masterHeaders(masterBase, masterToken)
    });

    const noTokenManifest = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.json`);
    expect(noTokenManifest.status).toBe(401);
    const noTokenPack = await fetch(`${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx`);
    expect(noTokenPack.status).toBe(401);

    const invalidToken = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.json`, {
      headers: deviceHeaders(`lo_dev_${'0'.repeat(48)}`, 'ota-invalid')
    });
    expect(invalidToken.status).toBe(401);

    const token = await pairDevice({ masterBase, masterToken, lanBase, deviceId: 'ota-revoked' });
    const beforeRevoke = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.json`, {
      headers: deviceHeaders(token, 'ota-revoked')
    });
    expect(beforeRevoke.status).toBe(200);

    const revoke = await fetch(`${masterBase}/api/v1/companion/devices/ota-revoked`, {
      method: 'DELETE',
      headers: masterHeaders(masterBase, masterToken)
    });
    expect(revoke.status).toBe(200);

    const revoked = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.json`, {
      headers: deviceHeaders(token, 'ota-revoked')
    });
    expect(revoked.status).toBe(401);
    expect((await revoked.json()).error.code).toBe('TOKEN_REVOKED');

    const revokedPack = await fetch(
      `${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx`,
      { headers: deviceHeaders(token, 'ota-revoked') }
    );
    expect(revokedPack.status).toBe(401);
  });

  it('serves manifest.json, manifest.sig and files/* with ETag, Cache-Control, 304 and 404', async () => {
    const { dir, svc, masterToken, masterBase, lanBase } = await createTestServer();
    const fixtures = prepareFixtures(dir);
    const token = await pairDevice({ masterBase, masterToken, lanBase });

    const manifestRes = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.json`, {
      headers: deviceHeaders(token, 'ota-phone')
    });
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get('content-type')).toContain('application/json');
    expect(manifestRes.headers.get('cache-control')).toContain('no-cache');
    const manifestEtag = `"${sha256(fixtures.manifestBytes)}"`;
    expect(manifestRes.headers.get('etag')).toBe(manifestEtag);
    expect(Buffer.from(await manifestRes.arrayBuffer()).equals(fixtures.manifestBytes)).toBe(true);

    const notModified = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.json`, {
      headers: deviceHeaders(token, 'ota-phone', { 'If-None-Match': manifestEtag })
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get('etag')).toBe(manifestEtag);
    expect((await notModified.arrayBuffer()).byteLength).toBe(0);

    const sigRes = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.sig`, {
      headers: deviceHeaders(token, 'ota-phone')
    });
    expect(sigRes.status).toBe(200);
    expect(Buffer.from(await sigRes.arrayBuffer()).equals(fixtures.sigBytes)).toBe(true);

    const fileRes = await fetch(
      `${lanBase()}/api/v1/companion/android-bundle/files/assets/main.js`,
      { headers: deviceHeaders(token, 'ota-phone') }
    );
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get('content-type')).toContain('text/javascript');
    expect(fileRes.headers.get('accept-ranges')).toBe('bytes');
    expect(fileRes.headers.get('etag')).toBe(`"${sha256(fixtures.bundleBytes)}"`);
    expect(fileRes.headers.get('cache-control')).toBeTruthy();
    expect(Buffer.from(await fileRes.arrayBuffer()).equals(fixtures.bundleBytes)).toBe(true);

    const nestedRes = await fetch(
      `${lanBase()}/api/v1/companion/android-bundle/files/assets/nested/data.txt`,
      { headers: deviceHeaders(token, 'ota-phone') }
    );
    expect(nestedRes.status).toBe(200);
    expect(Buffer.from(await nestedRes.arrayBuffer()).equals(fixtures.nestedBytes)).toBe(true);

    const missingFile = await fetch(
      `${lanBase()}/api/v1/companion/android-bundle/files/assets/nope.js`,
      { headers: deviceHeaders(token, 'ota-phone') }
    );
    expect(missingFile.status).toBe(404);
    expect(await missingFile.json()).toEqual({ ok: false, error: 'NOT_FOUND' });

    // Master token may also read the bundle on loopback.
    const masterRes = await fetch(`${masterBase}/api/v1/companion/android-bundle/manifest.json`, {
      headers: { Authorization: `Bearer ${masterToken}` }
    });
    expect(masterRes.status).toBe(200);
    expect(svc.companionPort).toBeGreaterThan(0);
  });

  it('refuses to serve an unsigned manifest with BUNDLE_UNSIGNED', async () => {
    const { dir, masterToken, masterBase, lanBase } = await createTestServer();
    prepareFixtures(dir);
    fs.rmSync(path.join(dir, 'android-bundle', 'manifest.sig'));
    const token = await pairDevice({ masterBase, masterToken, lanBase });

    const res = await fetch(`${lanBase()}/api/v1/companion/android-bundle/manifest.json`, {
      headers: deviceHeaders(token, 'ota-phone')
    });
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ ok: false, error: 'BUNDLE_UNSIGNED' });
  });

  it('returns JSON 404 BUNDLE_NOT_READY when the android bundle directory is absent', async () => {
    const { dir, masterToken, masterBase, lanBase } = await createTestServer();
    process.env.LO_ANDROID_BUNDLE_DIR = path.join(dir, 'missing-android-bundle');
    const token = await pairDevice({ masterBase, masterToken, lanBase });

    for (const route of [
      '/api/v1/companion/android-bundle/manifest.json',
      '/api/v1/companion/android-bundle/manifest.sig',
      '/api/v1/companion/android-bundle/files/assets/main.js'
    ]) {
      const res = await fetch(`${lanBase()}${route}`, {
        headers: deviceHeaders(token, 'ota-phone')
      });
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toEqual({ ok: false, error: 'BUNDLE_NOT_READY' });
    }
  });

  it('blocks traversal, backslash, unknown packs and symlink escapes while never leaking files', async () => {
    const { dir, svc, masterToken, masterBase, lanBase } = await createTestServer();
    prepareFixtures(dir);
    const secret = path.join(dir, 'secret.txt');
    fs.writeFileSync(secret, 'TOP-SECRET-OUTSIDE-BUNDLE');
    const token = await pairDevice({ masterBase, masterToken, lanBase });
    const headers = deviceHeaders(token, 'ota-phone');

    const traversalUrls = [
      `${lanBase()}/api/v1/companion/android-bundle/files/%2e%2e%2fsecret.txt`,
      `${lanBase()}/api/v1/companion/android-bundle/files/..%2Fsecret.txt`,
      `${lanBase()}/api/v1/companion/android-bundle/files/..%5Csecret.txt`,
      `${lanBase()}/api/v1/companion/packs/tts-joe/..%2Fsecret.txt`,
      `${lanBase()}/api/v1/companion/packs/tts-joe/..%5Cen_US-joe-medium.onnx`
    ];
    for (const url of traversalUrls) {
      const res = await fetch(url, { headers });
      expect([400, 403]).toContain(res.status);
      expect(await res.text()).not.toContain('TOP-SECRET-OUTSIDE-BUNDLE');
    }

    const unknownPack = await fetch(
      `${lanBase()}/api/v1/companion/packs/evil-pack/en_US-joe-medium.onnx`,
      { headers }
    );
    expect(unknownPack.status).toBe(403);

    const unlistedPackFile = await fetch(
      `${lanBase()}/api/v1/companion/packs/tts-joe/en_US-ljspeech-medium.onnx`,
      { headers }
    );
    expect(unlistedPackFile.status).toBe(404);
    expect(await unlistedPackFile.text()).not.toContain('TOP-SECRET');

    // Raw request path `..` (not percent-encoded) must also fail without leaking.
    const raw = await rawLanGet(
      svc.companionPort,
      '/api/v1/companion/android-bundle/files/../../secret.txt',
      headers
    );
    expect([400, 403, 404]).toContain(raw.status);
    expect(raw.body.toString('utf8')).not.toContain('TOP-SECRET-OUTSIDE-BUNDLE');

    // Symlink inside the bundle pointing outside must be rejected (skip if OS denies symlink).
    const link = path.join(dir, 'android-bundle', 'assets', 'escape.txt');
    try {
      fs.symlinkSync(secret, link);
    } catch {
      return;
    }
    const symlinkRes = await fetch(
      `${lanBase()}/api/v1/companion/android-bundle/files/assets/escape.txt`,
      { headers }
    );
    expect([400, 403]).toContain(symlinkRes.status);
  });

  it('serves whitelisted external packs from PC files with Range 206, 416 and missing 404', async () => {
    const { dir, masterToken, masterBase, lanBase } = await createTestServer();
    const fixtures = prepareFixtures(dir);
    const token = await pairDevice({ masterBase, masterToken, lanBase });
    const headers = deviceHeaders(token, 'ota-phone');

    const joeRes = await fetch(`${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx`, {
      headers
    });
    expect(joeRes.status).toBe(200);
    expect(joeRes.headers.get('accept-ranges')).toBe('bytes');
    expect(joeRes.headers.get('content-type')).toBe('application/octet-stream');
    expect(joeRes.headers.get('etag')).toBe(`"${sha256(fixtures.joeBytes)}"`);
    expect(joeRes.headers.get('cache-control')).toBeTruthy();
    expect(Buffer.from(await joeRes.arrayBuffer()).equals(fixtures.joeBytes)).toBe(true);

    const partial = await fetch(`${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx`, {
      headers: deviceHeaders(token, 'ota-phone', { Range: 'bytes=5-15' })
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe('bytes 5-15/64');
    expect(partial.headers.get('content-length')).toBe('11');
    expect(Buffer.from(await partial.arrayBuffer()).equals(fixtures.joeBytes.subarray(5, 16))).toBe(true);

    const openEnded = await fetch(`${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx`, {
      headers: deviceHeaders(token, 'ota-phone', { Range: 'bytes=60-' })
    });
    expect(openEnded.status).toBe(206);
    expect(openEnded.headers.get('content-range')).toBe('bytes 60-63/64');
    expect(Buffer.from(await openEnded.arrayBuffer()).equals(fixtures.joeBytes.subarray(60))).toBe(true);

    const suffix = await fetch(`${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx`, {
      headers: deviceHeaders(token, 'ota-phone', { Range: 'bytes=-8' })
    });
    expect(suffix.status).toBe(206);
    expect(Buffer.from(await suffix.arrayBuffer()).equals(fixtures.joeBytes.subarray(56))).toBe(true);

    const invalidRange = await fetch(
      `${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx`,
      { headers: deviceHeaders(token, 'ota-phone', { Range: 'bytes=999-' }) }
    );
    expect(invalidRange.status).toBe(416);
    expect(invalidRange.headers.get('content-range')).toBe('bytes */64');

    const joeJson = await fetch(
      `${lanBase()}/api/v1/companion/packs/tts-joe/en_US-joe-medium.onnx.json`,
      { headers }
    );
    expect(joeJson.status).toBe(200);
    expect(joeJson.headers.get('content-type')).toContain('application/json');

    const pronunciation = await fetch(
      `${lanBase()}/api/v1/companion/packs/pronunciation-en/pronunciada-en.bin`,
      { headers }
    );
    expect(pronunciation.status).toBe(200);
    expect(
      Buffer.from(await pronunciation.arrayBuffer()).equals(fixtures.pronunciationBytes)
    ).toBe(true);

    const sensevoice = await fetch(
      `${lanBase()}/api/v1/companion/packs/sensevoice-small-int8/tokens.txt`,
      { headers }
    );
    expect(sensevoice.status).toBe(200);
    expect(Buffer.from(await sensevoice.arrayBuffer()).equals(fixtures.sensevoiceBytes)).toBe(true);

    const missingPackFile = await fetch(
      `${lanBase()}/api/v1/companion/packs/tts-joe/not-a-pack-file.onnx`,
      { headers }
    );
    expect(missingPackFile.status).toBe(404);
    expect(await missingPackFile.json()).toEqual({ ok: false, error: 'NOT_FOUND' });

    const missingPronunciationFile = await fetch(
      `${lanBase()}/api/v1/companion/packs/pronunciation-en/pronunciada-model-q4.onnx`,
      { headers }
    );
    expect(missingPronunciationFile.status).toBe(404);
  });

  it('resolves repo dist-android from Tauri Dev sidecar path and includes pronunciation-worker in prepare-tauri', () => {
    const repoTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-tauri-dev-bundle-'));
    cleanups.push(async () => {
      fs.rmSync(repoTmp, { recursive: true, force: true });
    });

    const dataRoot = path.join(repoTmp, 'dev-data');
    const debugServer = path.join(repoTmp, 'src-tauri', 'target', 'debug', 'server');
    const distAndroid = path.join(repoTmp, 'dist-android');
    fs.mkdirSync(dataRoot, { recursive: true });
    fs.mkdirSync(debugServer, { recursive: true });
    fs.mkdirSync(distAndroid, { recursive: true });
    fs.writeFileSync(
      path.join(distAndroid, 'manifest.json'),
      JSON.stringify({ bundleVersion: '319.1.5-dev', files: [] })
    );

    delete process.env.LO_ANDROID_BUNDLE_DIR;
    const bundle = createAndroidBundle({ dataRoot, baseDir: debugServer });
    expect(bundle.resolveBundleRoot()).toBe(distAndroid);
    expect(companionReadiness(dataRoot, bundle.resolveBundleRoot()).otaBundle).toBe(true);

    const prepareSrc = fs.readFileSync(
      path.resolve('scripts', 'prepare-tauri.mjs'),
      'utf8'
    );
    expect(prepareSrc).toContain("'pronunciation-worker.mjs'");
  });
});

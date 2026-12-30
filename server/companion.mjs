import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import { systemProxyEnv } from './proxy.mjs';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { inside, requireValid } from './files.mjs';

export const DEVICE_TOKEN_PREFIX = 'lo_dev_';
export const PAIR_TTL_MS = 120_000;
export const PAIR_MAX_ATTEMPTS = 5;
export const PAIR_REQUEST_TTL_MS = 120_000;
export const PAIR_REQUEST_MAX_PENDING = 5;
export const PAIR_REQUEST_MAX_PER_MINUTE = 12;
export const COMPANION_PORT_OFFSET = 1; // e.g. 5181 -> 5182 (or custom port)

// Tier 1a: Default realtime bidirectional lightweight tables (KB-level text/progress/state).
export const ANDROID_REALTIME_RW_TABLES = new Set([
  // English & vocabulary
  'words',
  'wordTombstones',
  'vocabPlans',
  'vocabBooks',
  'listeningProgress',
  'skillEvidence',
  'expressions',
  'writingAttempts',
  'speakingReviews',
  'englishCoachSessions',
  'englishCoachMaterials',
  'englishCoachTasks',
  'englishCoachDrafts',
  'englishCoachMessages',
  // Reading stats, captures & translations (lightweight metadata, never raw PDFs)
  'readingDays',
  'deviceReadingDays',
  'readingRecords',
  'captures',
  'translations',
  'bilingualTranslations',
  // Q&A, lessons, flashcards, tasks & wrong questions
  'inquiries',
  'chatSessions',
  'chatMessages',
  'chatFolders',
  'lessons',
  'lessonMarks',
  'flashcards',
  'studyTasks',
  'wrongQuestions',
  // Syncable lightweight user preference metadata keys ONLY (filtered by isSyncableMetadataKey)
  'metadata'
]);

export const ANDROID_SYNC_METADATA_EXACT_KEYS = new Set([
  'vocab.goalState',
  'vocab.activeBook',
  'vocab.dailyNew',
  'exam-outline-materials-v1',
  'recall-items-v1',
  'ice.bookshelf.settings.v1'
]);

export const ANDROID_SYNC_METADATA_PREFIXES = [
  'lesson-index:',
  'sync:'
];

/**
 * Only explicitly whitelisted lightweight user preference keys in `metadata` may sync
 * between PC and Android. Local device IDs, sync cursors (lo:v2:*), demo markers, and
 * large desktop undo blobs (e.g. ice-file-undo-v1) are strictly blocked.
 */
export function isSyncableMetadataKey(key) {
  if (typeof key !== 'string' || !key) return false;
  if (ANDROID_SYNC_METADATA_EXACT_KEYS.has(key)) return true;
  return ANDROID_SYNC_METADATA_PREFIXES.some((prefix) => key.startsWith(prefix));
}

// Tier 1b: Default realtime PC -> Android read-only lightweight tables (structure, notes, memories, exam reminders).
export const ANDROID_REALTIME_RO_TABLES = new Set([
  'spaces',
  'knowledgePoints',
  'knowledgeNotes',
  'memories',
  'examPlans',
  'examSheets',
  'exams',
  'insights',
  'noteProposals'
]);

// Tier 2: Manual selective heavy tables (ONLY pulled on explicit checkbox selection or pushed on explicit file transfer).
export const ANDROID_MANUAL_HEAVY_TABLES = new Set([
  'articles',
  'articleSummaries',
  'materialBlobs',
  'materialPages',
  'objects',
  'lessonAssets'
]);

export const ANDROID_RW_TABLES = new Set([
  ...ANDROID_REALTIME_RW_TABLES,
  ...ANDROID_MANUAL_HEAVY_TABLES
]);

export const ANDROID_RO_TABLES = new Set([
  ...ANDROID_REALTIME_RO_TABLES
]);

export const ANDROID_SYNC_TABLES = new Set([...ANDROID_RW_TABLES, ...ANDROID_RO_TABLES]);

const PRIVATE_IPV4_RE = /^(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})$/;
const CGNAT_IPV4_RE = /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;

export function hashDeviceToken(rawToken) {
  return createHash('sha256').update(String(rawToken ?? '')).digest('hex');
}

export function isPrivateOrVpnHost(hostHeader, expectedPort) {
  if (typeof hostHeader !== 'string') return false;
  const idx = hostHeader.lastIndexOf(':');
  if (idx <= 0) return false;
  const hostname = hostHeader.slice(0, idx).toLowerCase();
  const port = Number(hostHeader.slice(idx + 1));
  if (!Number.isInteger(port)) return false;
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1';
  const p2pForwardPort = expectedPort + 10 <= 65535 ? expectedPort + 10 : expectedPort;
  if (port !== expectedPort) {
    // Allow Android EasyTier --no-tun --port-forward local loopback port (companionPort + 10)
    if (!(isLoopback && port === p2pForwardPort)) return false;
  }
  if (hostname === 'localhost') return true;
  return PRIVATE_IPV4_RE.test(hostname);
}

export function isAllowedCompanionOrigin(origin) {
  if (!origin) return true; // native clients / curl / Tauri fetch without browser Origin
  if (typeof origin !== 'string') return false;
  if (
    origin === 'http://tauri.localhost' ||
    origin === 'https://tauri.localhost' ||
    origin === 'tauri://localhost' ||
    origin === 'null'
  ) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    return h === 'localhost' || PRIVATE_IPV4_RE.test(h);
  } catch {
    return false;
  }
}

export function discoverEndpoints(port) {
  const ifaces = os.networkInterfaces();
  const lan = [];
  const vpn = [];
  const seen = new Set();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ip = info.address;
      if (seen.has(ip) || !PRIVATE_IPV4_RE.test(ip)) continue;
      seen.add(ip);
      const url = `http://${ip}:${port}`;
      if (CGNAT_IPV4_RE.test(ip)) vpn.push({ kind: 'vpn', url });
      else lan.push({ kind: 'lan', url });
    }
  }
  return [...lan, ...vpn];
}

export function isAllowedDeviceGatewayRoute(method, route) {
  if (method === 'GET' && route === '/gw/health') return true;
  if (method === 'GET' && /^\/gw\/[a-z0-9_-]+\/(?:status|models)$/i.test(route)) return true;
  if (method === 'POST' && /^\/gw\/[a-z0-9_-]+\/v1\/chat\/completions$/i.test(route)) return true;
  return false;
}

export const ANDROID_COMPANION_PACK_IDS = Object.freeze([
  'tts-joe',
  'pronunciation-en',
  'sensevoice-small-int8'
]);
const ANDROID_COMPANION_PACK_ID_SET = new Set(ANDROID_COMPANION_PACK_IDS);

function isSafeCompanionRouteSuffix(value, allowNested) {
  if (typeof value !== 'string' || !value || value.length > 2048) return false;
  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return false;
  }
  if (
    !decoded ||
    decoded.startsWith('/') ||
    decoded.includes('\\') ||
    decoded.includes('\0') ||
    /[<>:"|?*\x00-\x1f]/.test(decoded)
  ) {
    return false;
  }
  const parts = decoded.split('/');
  if (!allowNested && parts.length !== 1) return false;
  return parts.every(
    (part) =>
      part &&
      part !== '.' &&
      part !== '..' &&
      !/[. ]$/.test(part) &&
      !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
  );
}

/**
 * Whitelist for paired Android device tokens (lo_dev_*) on companion-only read routes.
 * Routes are full `/api/v1/...` pathnames; traversal/backslash/encoded-escape attempts
 * and every packId outside the three external pack allowlist are rejected here.
 */
export function isCompanionAllowedRoute(method, route) {
  if (method !== 'GET' || typeof route !== 'string') return false;
  if (route === '/api/v1/companion/android-bundle/manifest.json') return true;
  if (route === '/api/v1/companion/android-bundle/manifest.sig') return true;
  const bundlePrefix = '/api/v1/companion/android-bundle/files/';
  if (route.startsWith(bundlePrefix)) {
    return isSafeCompanionRouteSuffix(route.slice(bundlePrefix.length), true);
  }
  const packPrefix = '/api/v1/companion/packs/';
  if (route.startsWith(packPrefix)) {
    const rest = route.slice(packPrefix.length);
    const slash = rest.indexOf('/');
    if (slash <= 0 || slash !== rest.lastIndexOf('/')) return false;
    const packId = rest.slice(0, slash);
    const file = rest.slice(slash + 1);
    return (
      ANDROID_COMPANION_PACK_ID_SET.has(packId) &&
      isSafeCompanionRouteSuffix(file, false)
    );
  }
  return false;
}

/**
 * Filter daily-push oversized PDFs (e.g. People's Daily PDF > 2 MB) out of Android sync.
 * Regular user-imported books/course PDFs remain unaffected.
 */
export function isExcludedAndroidArticle(record) {
  if (!record || typeof record !== 'object') return false;
  const source = String(record.source ?? record.sourceType ?? record.origin ?? record.feedId ?? '').toLowerCase();
  const title = String(record.title ?? '');
  const mime = String(record.mime ?? record.mimeType ?? '').toLowerCase();
  const format = String(record.format ?? record.fileType ?? '').toLowerCase();
  const byteSize = Number(record.size ?? record.byteSize ?? record.fileSize ?? 0);
  const isDailyPush =
    Boolean(record.isDailyPush) ||
    Boolean(record.dailyPush) ||
    source.includes('daily') ||
    source.includes('bookshelf') ||
    source.includes('peoples-daily') ||
    source.includes('rmrb');
  const isPdf = mime.includes('pdf') || format === 'pdf' || /\.pdf$/i.test(String(record.fileName ?? ''));
  const isPeoplesDaily =
    title.includes('人民日报') || source.includes('peoples-daily') || source.includes('rmrb');

  if (isPeoplesDaily && isPdf) return true;
  if (isDailyPush && isPdf && (byteSize >= 2 * 1024 * 1024 || isPeoplesDaily)) return true;
  if (isDailyPush && byteSize >= 2 * 1024 * 1024) return true;
  return false;
}

export function mergeWordRecords(prevRow, nextRow) {
  if (!prevRow || typeof prevRow !== 'object') return nextRow;
  if (!nextRow || typeof nextRow !== 'object') return prevRow;

  const readReps = (r) => Number(r.srs?.reps ?? r.fsrs?.reps ?? r.reps ?? 0);
  const readReview = (r) => {
    const raw = r.srs?.lastReview ?? r.fsrs?.last_review ?? r.fsrs?.lastReview ?? 0;
    return typeof raw === 'number' ? raw : Date.parse(String(raw ?? '')) || 0;
  };

  const prevReps = readReps(prevRow);
  const nextReps = readReps(nextRow);
  const prevReview = readReview(prevRow);
  const nextReview = readReview(nextRow);

  const keepPrevSchedule =
    prevReps > nextReps || (prevReps === nextReps && prevReview > nextReview);

  const base = keepPrevSchedule ? { ...nextRow, ...prevRow } : { ...prevRow, ...nextRow };
  if (keepPrevSchedule) {
    if (prevRow.srs !== undefined) base.srs = prevRow.srs;
    if (prevRow.fsrs !== undefined) base.fsrs = prevRow.fsrs;
    if (prevRow.reps !== undefined) base.reps = prevRow.reps;
    if (prevRow.due !== undefined) base.due = prevRow.due;
    if (prevRow.state !== undefined) base.state = prevRow.state;
  }

  // Preserve global memorized flag across devices
  if (prevRow.memorized || nextRow.memorized) {
    base.memorized = true;
    const memAt = Math.max(Number(prevRow.memorizedAt ?? 0), Number(nextRow.memorizedAt ?? 0));
    if (memAt > 0) base.memorizedAt = memAt;
  }

  // Union contexts deduplicated by source + sentence
  const prevCtx = Array.isArray(prevRow.contexts) ? prevRow.contexts : [];
  const nextCtx = Array.isArray(nextRow.contexts) ? nextRow.contexts : [];
  if (prevCtx.length || nextCtx.length) {
    const merged = [];
    const seen = new Set();
    for (const ctx of [...prevCtx, ...nextCtx]) {
      if (!ctx || typeof ctx !== 'object') continue;
      const key = `${ctx.articleId ?? ctx.source ?? ''}::${ctx.sentence ?? ctx.text ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(ctx);
    }
    base.contexts = merged;
  }

  base.updatedAt = Math.max(Number(prevRow.updatedAt ?? 0), Number(nextRow.updatedAt ?? 0), Date.now());
  return base;
}

/**
 * Monotonic merge for daily reading counters (readingDays / readingRecords):
 * never lose reading word counts when two devices sync out-of-order.
 */
export function mergeReadingCountRecords(prevRow, nextRow) {
  if (!prevRow || typeof prevRow !== 'object') return nextRow;
  if (!nextRow || typeof nextRow !== 'object') return prevRow;
  const prevWords = Number(prevRow.words ?? 0);
  const nextWords = Number(nextRow.words ?? 0);
  const words = Math.max(
    Number.isFinite(prevWords) ? prevWords : 0,
    Number.isFinite(nextWords) ? nextWords : 0
  );
  return { ...prevRow, ...nextRow, words };
}

export class CompanionManager {
  constructor(store) {
    this.store = store;
    this.activePair = null;
    this.pairFailuresByIp = new Map();
    this.pairRequests = new Map();
    this.pairRequestRate = new Map();
    this.ensureServerId();
  }

  ensureServerId() {
    let id = this.store.meta('serverId');
    if (!id) {
      id = 'lo_' + randomBytes(8).toString('hex');
      this.store.setMeta('serverId', id);
    }
    return id;
  }

  serverName() {
    return this.store.meta('serverName') || os.hostname() || 'Learning OS PC';
  }

  isEnabled() {
    return this.store.meta('companionEnabled') === '1';
  }

  setEnabled(enabled) {
    this.store.setMeta('companionEnabled', enabled ? '1' : '0');
    if (!enabled) {
      this.activePair = null;
      this.pairRequests.clear();
    }
  }

  issueDeviceToken({ deviceId, deviceName, platform }) {
    const rawToken = DEVICE_TOKEN_PREFIX + randomBytes(24).toString('hex');
    const tokenHash = hashDeviceToken(rawToken);
    const scopes = ['sync', 'objects', 'gateway:chat'];
    this.store.upsertPairedDevice({ deviceId, deviceName, platform, tokenHash, scopes, now: Date.now() });
    return {
      deviceToken: rawToken,
      serverId: this.ensureServerId(),
      serverName: this.serverName(),
      scopes,
      serverNow: Date.now()
    };
  }

  startPairing(port) {
    const pin = String(100000 + (randomBytes(4).readUInt32BE(0) % 900000));
    const nonce = randomBytes(16).toString('hex');
    const expiresAt = Date.now() + PAIR_TTL_MS;
    this.activePair = { pin, nonce, expiresAt, attempts: 0 };
    const discovered = discoverEndpoints(port);
    // 回环地址排在局域网地址之后、VPN 之前：手机扫码后既能在同一 Wi-Fi 直连，
    // 也能在仅插 USB（adb reverse）时立即连通，而不会先等不可达的 VPN 地址超时。
    const endpoints = [
      ...discovered.filter((ep) => ep.kind === 'lan'),
      { kind: 'lan', url: `http://127.0.0.1:${port}` },
      ...discovered.filter((ep) => ep.kind === 'vpn')
    ];
    return {
      v: 1,
      serverId: this.ensureServerId(),
      serverName: this.serverName(),
      endpoints,
      pin,
      nonce,
      expiresAt
    };
  }

  completePairing(payload, remoteIp = '') {
    requireValid(payload && typeof payload === 'object', '配对参数无效');
    const session = this.activePair;
    requireValid(session && Date.now() <= session.expiresAt, '配对码已过期，请在电脑端重新生成', 401, 'PAIR_EXPIRED');

    // Rate limit per remote IP
    const now = Date.now();
    const bucket = this.pairFailuresByIp.get(remoteIp) ?? { count: 0, resetAt: now + 60_000 };
    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + 60_000;
    }
    requireValid(bucket.count < 10, '尝试次数过多，请稍后再试', 429, 'RATE_LIMIT');

    const pin = String(payload.pin ?? '').trim();
    const nonce = String(payload.nonce ?? '').trim();
    const pinMatch =
      pin.length === session.pin.length &&
      timingSafeEqual(Buffer.from(pin), Buffer.from(session.pin));
    // Nonce is required when scanning QR; manual 6-digit PIN entry may omit nonce if empty
    const nonceMatch =
      !nonce ||
      (nonce.length === session.nonce.length &&
        timingSafeEqual(Buffer.from(nonce), Buffer.from(session.nonce)));

    if (!pinMatch || !nonceMatch) {
      session.attempts += 1;
      bucket.count += 1;
      this.pairFailuresByIp.set(remoteIp, bucket);
      if (session.attempts >= PAIR_MAX_ATTEMPTS) {
        this.activePair = null;
      }
      requireValid(false, '配对码不正确', 401, 'PAIR_INVALID');
    }

    const deviceId = String(payload.deviceId ?? '').trim();
    const deviceName = String(payload.deviceName ?? 'Android 设备').trim().slice(0, 64) || 'Android 设备';
    const platform =
      payload.platform === 'android-tablet' || payload.platform === 'android-phone'
        ? payload.platform
        : 'android-tablet';
    requireValid(/^[a-zA-Z0-9._-]{4,64}$/.test(deviceId), '设备标识无效');

    // Consume one-time session
    this.activePair = null;

    return this.issueDeviceToken({ deviceId, deviceName, platform });
  }

  prunePairRequests(now = Date.now()) {
    for (const [id, request] of this.pairRequests) {
      if (now > request.expiresAt) this.pairRequests.delete(id);
    }
    for (const [ip, bucket] of this.pairRequestRate) {
      if (now > bucket.resetAt) this.pairRequestRate.delete(ip);
    }
  }

  publicPairRequest(request) {
    return {
      id: request.id,
      deviceId: request.deviceId,
      deviceName: request.deviceName,
      platform: request.platform,
      via: request.via,
      remoteIp: request.remoteIp,
      createdAt: request.createdAt,
      expiresAt: request.expiresAt,
      status: request.status
    };
  }

  requestPairing(payload, remoteIp = '') {
    requireValid(payload && typeof payload === 'object' && !Array.isArray(payload),
      '配对请求无效', 400, 'INPUT');
    const deviceId = String(payload.deviceId ?? '').trim();
    const deviceName = String(payload.deviceName ?? '').trim().slice(0, 64) || 'Android 设备';
    const platform = payload.platform === 'android-tablet' || payload.platform === 'android-phone'
      ? payload.platform
      : 'android-tablet';
    const via = payload.via === 'usb' ? 'usb' : 'lan';
    requireValid(/^[a-zA-Z0-9._-]{4,64}$/.test(deviceId), '设备标识无效', 400, 'INPUT');

    const now = Date.now();
    this.prunePairRequests(now);
    for (const existing of this.pairRequests.values()) {
      if (existing.status === 'pending' && existing.deviceId === deviceId && existing.remoteIp === remoteIp) {
        return { requestId: existing.id, pollToken: existing.pollToken, expiresAt: existing.expiresAt };
      }
    }

    const bucket = this.pairRequestRate.get(remoteIp) ?? { count: 0, resetAt: now + 60_000 };
    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + 60_000;
    }
    requireValid(bucket.count < PAIR_REQUEST_MAX_PER_MINUTE,
      '配对请求过于频繁，请稍后再试', 429, 'RATE_LIMIT');
    let pending = 0;
    for (const request of this.pairRequests.values()) {
      if (request.status === 'pending') pending += 1;
    }
    requireValid(pending < PAIR_REQUEST_MAX_PENDING,
      '待确认的配对请求过多，请在电脑端处理后重试', 429, 'BUSY');
    bucket.count += 1;
    this.pairRequestRate.set(remoteIp, bucket);

    const id = randomBytes(12).toString('hex');
    const pollToken = randomBytes(16).toString('hex');
    const request = {
      id,
      pollToken,
      deviceId,
      deviceName,
      platform,
      via,
      remoteIp,
      createdAt: now,
      expiresAt: now + PAIR_REQUEST_TTL_MS,
      status: 'pending',
      result: null
    };
    this.pairRequests.set(id, request);
    return { requestId: id, pollToken, expiresAt: request.expiresAt };
  }

  listPairingRequests() {
    const now = Date.now();
    this.prunePairRequests(now);
    return [...this.pairRequests.values()]
      .filter((request) => request.status === 'pending')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((request) => this.publicPairRequest(request));
  }

  approvePairingRequest(id) {
    const request = this.pairRequests.get(id);
    requireValid(request && Date.now() <= request.expiresAt, '配对请求不存在或已过期', 404, 'PAIR_REQUEST');
    requireValid(request.status === 'pending', '该配对请求已处理', 409, 'PAIR_REQUEST');
    request.result = this.issueDeviceToken({
      deviceId: request.deviceId,
      deviceName: request.deviceName,
      platform: request.platform
    });
    request.status = 'approved';
    request.decidedAt = Date.now();
    return this.publicPairRequest(request);
  }

  rejectPairingRequest(id) {
    const request = this.pairRequests.get(id);
    requireValid(request && Date.now() <= request.expiresAt, '配对请求不存在或已过期', 404, 'PAIR_REQUEST');
    requireValid(request.status === 'pending', '该配对请求已处理', 409, 'PAIR_REQUEST');
    request.status = 'rejected';
    request.decidedAt = Date.now();
    return this.publicPairRequest(request);
  }

  pollPairingRequest(id, token) {
    const request = this.pairRequests.get(id);
    const validToken = request &&
      typeof token === 'string' &&
      token.length === request.pollToken.length &&
      timingSafeEqual(Buffer.from(token), Buffer.from(request.pollToken));
    requireValid(validToken, '配对请求无效或已过期', 404, 'PAIR_REQUEST');
    if (Date.now() > request.expiresAt) {
      this.pairRequests.delete(id);
      requireValid(false, '配对请求已过期，请在手机上重新发起', 410, 'PAIR_EXPIRED');
    }
    if (request.status === 'pending') {
      return { status: 'pending', expiresAt: request.expiresAt };
    }
    // Approved / rejected results stay readable with the same poll token until expiry:
    // a dropped response or a phone retry must not strand an already-issued device token.
    if (request.status === 'rejected') {
      return { status: 'rejected' };
    }
    return { status: 'approved', ...request.result };
  }

  authenticateDevice(authHeader, deviceIdHeader) {
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ' + DEVICE_TOKEN_PREFIX)) {
      return null;
    }
    const rawToken = authHeader.slice('Bearer '.length).trim();
    const tokenHash = hashDeviceToken(rawToken);
    const device = this.store.findPairedDeviceByHash(tokenHash);
    if (!device) {
      return { valid: false, code: 'TOKEN', message: '设备令牌无效' };
    }
    if (device.revokedAt != null) {
      return { valid: false, code: 'TOKEN_REVOKED', message: '该设备连接已被电脑端吊销，请重新配对' };
    }
    if (deviceIdHeader && deviceIdHeader !== device.deviceId) {
      return { valid: false, code: 'TOKEN', message: '设备标识不匹配' };
    }
    this.store.touchPairedDevice(device.deviceId);
    return { valid: true, device };
  }

  listDevices() {
    return this.store.listPairedDevices();
  }

  revokeDevice(deviceId) {
    return this.store.revokePairedDevice(deviceId);
  }

  buildAndroidCatalog() {
    const spaceRows = this.store.db
      .prepare('SELECT id, json FROM records WHERE tbl=? AND deleted_at IS NULL')
      .all('spaces');
    const spaceNames = new Map();
    const spaceCounts = new Map();
    for (const r of spaceRows) {
      try {
        const s = JSON.parse(r.json);
        if (s?.id && s?.name) spaceNames.set(s.id, String(s.name));
      } catch { /* ignore */ }
    }

    // Index blob sizes by sha256
    const blobSizes = new Map();
    for (const b of this.store.db.prepare('SELECT sha256, size, mime FROM blobs').all()) {
      blobSizes.set(b.sha256, { size: Number(b.size ?? 0), mime: String(b.mime ?? '') });
    }

    // Map articleId -> binary size from materialBlobs
    const materialInfo = new Map();
    for (const r of this.store.db
      .prepare('SELECT id, json FROM records WHERE tbl=? AND deleted_at IS NULL')
      .all('materialBlobs')) {
      try {
        const row = JSON.parse(r.json);
        const sha = row?.data?.$blob;
        const meta = sha ? blobSizes.get(sha) : null;
        materialInfo.set(r.id, {
          hasBinary: Boolean(sha),
          sizeBytes: meta?.size ?? Number(row?.size ?? 0),
          mime: meta?.mime || String(row?.mime ?? row?.mimeType ?? '')
        });
      } catch { /* ignore */ }
    }

    // Read summaries and fallback to articles for any article lacking a summary row
    const summaryMap = new Map();
    for (const r of this.store.db
      .prepare('SELECT id, json, updated_at FROM records WHERE tbl=? AND deleted_at IS NULL')
      .all('articleSummaries')) {
      try {
        summaryMap.set(r.id, { row: JSON.parse(r.json), updatedAt: r.updated_at });
      } catch { /* ignore */ }
    }
    const articleRows = this.store.db
      .prepare('SELECT id, json, updated_at FROM records WHERE tbl=? AND deleted_at IS NULL')
      .all('articles');

    const items = [];
    const seen = new Set();
    for (const r of articleRows) {
      seen.add(r.id);
      let art;
      try { art = JSON.parse(r.json); } catch { continue; }
      const sum = summaryMap.get(r.id)?.row;
      const merged = sum ? { ...art, ...sum } : art;
      if (merged.deletedAt != null || isExcludedAndroidArticle(merged)) continue;
      const mat = materialInfo.get(r.id);
      const textBytes = Buffer.byteLength(r.json, 'utf8');
      const spaceId = typeof merged.spaceId === 'string' && merged.spaceId ? merged.spaceId : undefined;
      if (spaceId) spaceCounts.set(spaceId, (spaceCounts.get(spaceId) ?? 0) + 1);
      items.push({
        id: r.id,
        title: String(merged.title ?? '未命名资料'),
        kind: String(merged.kind ?? 'text'),
        ...(spaceId ? { spaceId, spaceName: spaceNames.get(spaceId) ?? '课程资料' } : {}),
        ...(mat?.mime ? { mime: mat.mime } : merged.mime ? { mime: String(merged.mime) } : {}),
        hasBinary: Boolean(mat?.hasBinary),
        sizeBytes: (mat?.sizeBytes ?? 0) + textBytes,
        updatedAt: Number(merged.updatedAt ?? merged.createdAt ?? r.updated_at ?? 0),
        ...(merged.dailyPush && typeof merged.dailyPush === 'object'
          ? { dailyPush: merged.dailyPush }
          : {})
      });
    }
    // Include summary-only records if any exist
    for (const [id, entry] of summaryMap) {
      if (seen.has(id)) continue;
      const s = entry.row;
      if (s.deletedAt != null || isExcludedAndroidArticle(s)) continue;
      const mat = materialInfo.get(id);
      const spaceId = typeof s.spaceId === 'string' && s.spaceId ? s.spaceId : undefined;
      if (spaceId) spaceCounts.set(spaceId, (spaceCounts.get(spaceId) ?? 0) + 1);
      items.push({
        id,
        title: String(s.title ?? '未命名资料'),
        kind: String(s.kind ?? 'text'),
        ...(spaceId ? { spaceId, spaceName: spaceNames.get(spaceId) ?? '课程资料' } : {}),
        ...(mat?.mime ? { mime: mat.mime } : {}),
        hasBinary: Boolean(mat?.hasBinary),
        sizeBytes: mat?.sizeBytes ?? 0,
        updatedAt: Number(s.updatedAt ?? s.createdAt ?? entry.updatedAt ?? 0),
        ...(s.dailyPush && typeof s.dailyPush === 'object' ? { dailyPush: s.dailyPush } : {})
      });
    }

    items.sort((a, b) => b.updatedAt - a.updatedAt);
    const courses = [...spaceNames.entries()].map(([id, name]) => ({
      id,
      name,
      articleCount: spaceCounts.get(id) ?? 0
    }));

    const wordsCount = Number(
      this.store.db.prepare('SELECT count(*) AS n FROM records WHERE tbl=? AND deleted_at IS NULL').get('words')?.n ?? 0
    );
    const notesCount = Number(
      this.store.db.prepare('SELECT count(*) AS n FROM records WHERE tbl=? AND deleted_at IS NULL').get('knowledgeNotes')?.n ?? 0
    );

    return {
      serverId: this.ensureServerId(),
      serverName: this.serverName(),
      pcMigrated: Boolean(this.store.meta('migratedAt')),
      generatedAt: Date.now(),
      courses,
      items,
      counts: {
        articles: items.length,
        words: wordsCount,
        notes: notesCount
      }
    };
  }

  pullSelectedArticles(articleIds) {
    requireValid(Array.isArray(articleIds) && articleIds.length <= 200, '勾选资料数量无效');
    const cleanIds = [...new Set(articleIds.map((id) => String(id ?? '').trim()).filter(Boolean))];
    const articles = [];
    const articleSummaries = [];
    const materialBlobs = [];
    const materialPages = [];
    const objects = [];
    const neededShas = new Set();

    const collectBlobRef = (row) => {
      if (!row || typeof row !== 'object') return;
      if (typeof row.data?.$blob === 'string') neededShas.add(row.data.$blob);
      if (typeof row.blob?.$blob === 'string') neededShas.add(row.blob.$blob);
      if (typeof row.originalSha256 === 'string') neededShas.add(row.originalSha256);
    };

    for (const id of cleanIds) {
      const art = this.store.row('articles', id);
      const sum = this.store.row('articleSummaries', id);
      if (art && !isExcludedAndroidArticle(art)) {
        articles.push(art);
        collectBlobRef(art);
      }
      if (sum && !isExcludedAndroidArticle(sum)) {
        articleSummaries.push(sum);
        collectBlobRef(sum);
      }
      const mat = this.store.row('materialBlobs', id);
      if (mat) {
        materialBlobs.push(mat);
        collectBlobRef(mat);
      }
    }

    if (cleanIds.length > 0) {
      const idSet = new Set(cleanIds);
      for (const r of this.store.db
        .prepare('SELECT json FROM records WHERE tbl=? AND deleted_at IS NULL')
        .all('materialPages')) {
        try {
          const row = JSON.parse(r.json);
          if (row?.articleId && idSet.has(row.articleId)) {
            materialPages.push(row);
          }
        } catch { /* ignore */ }
      }
    }

    for (const sha of neededShas) {
      const obj = this.store.row('objects', sha);
      if (obj) objects.push(obj);
    }

    return {
      articles,
      articleSummaries,
      materialBlobs,
      materialPages,
      objects
    };
  }
}

const MAX_AUDIO = 8 * 1024 * 1024;
const MAX_ENVELOPE = 12 * 1024 * 1024;

async function readSlice(req, params) {
  const type = req.headers['content-type'] || 'audio/pcm';
  const chunks = [];
  let size = 0;
  requireValid(Number(req.headers['content-length'] || 0) <= MAX_ENVELOPE, '音频切片过大', 413, 'TOO_LARGE');
  for await (const part of req) {
    size += part.length;
    requireValid(size <= MAX_ENVELOPE, '音频切片过大', 413, 'TOO_LARGE');
    chunks.push(part);
  }
  const bytes = Buffer.concat(chunks);
  if (/^multipart\/form-data\b/i.test(type)) {
    const form = await new Response(bytes, { headers: { 'content-type': type } }).formData()
      .catch(() => requireValid(false, '音频表单格式无效'));
    const file = form.get('file');
    requireValid(file instanceof Blob, '缺少音频文件');
    if (form.has('language')) params.set('language', form.get('language'));
    return { bytes: Buffer.from(await file.arrayBuffer()), type: file.type, text: form.get('text') };
  }
  if (/^application\/json\b/i.test(type)) {
    let payload;
    try { payload = JSON.parse(bytes.toString('utf8')); }
    catch { requireValid(false, '音频请求不是有效 JSON'); }
    const encoded = payload?.audioBase64;
    requireValid(typeof encoded === 'string' && encoded.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(encoded), '音频编码无效');
    return { bytes: Buffer.from(encoded, 'base64'), type: payload.mimeType, text: payload.text };
  }
  return { bytes, type, text: params.get('text') };
}

// Only accept media on stdin. No playlists, paths, URLs or caller-supplied ffmpeg flags.
async function decodeSlice({ bytes, type }) {
  requireValid(bytes.length <= MAX_AUDIO, '音频切片过大', 413, 'TOO_LARGE');
  requireValid(bytes.length > 0 && typeof type === 'string', '音频数据无效');
  const mime = type.split(';')[0].trim().toLowerCase();
  const magic = bytes.toString('hex', 0, 4);
  const format = new Map([['4f676753','ogg'], ['1a45dfa3','matroska'], ['52494646','wav'],
    ['664c6143','flac']]).get(magic) ?? (bytes.toString('ascii', 4, 8) === 'ftyp' ? 'mov' : undefined);
  if (!format && ['audio/pcm', 'audio/s16le', 'application/octet-stream'].includes(mime)) {
    requireValid(bytes.length % 2 === 0, '请使用 16 kHz 单声道 PCM16LE');
    return bytes;
  }
  requireValid(format, '请使用 PCM、WAV、Ogg、WebM、FLAC 或 M4A 音频');
  return new Promise((resolve, reject) => {
    const child = execFile('ffmpeg', ['-v','error','-nostdin','-protocol_whitelist','pipe',
      '-f',format,'-i','pipe:0','-vn','-ac','1','-ar','16000','-f','s16le','pipe:1'],
    { encoding: 'buffer', windowsHide: true, maxBuffer: MAX_AUDIO, timeout: 15000 }, (err, pcm) => {
      try {
        requireValid(err?.code !== 'ENOENT', '电脑缺少 FFmpeg，请安装后重试或发送 PCM 音频', 503, 'DECODER_MISSING');
        requireValid(err?.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', '音频切片过长', 413, 'TOO_LARGE');
        requireValid(!err && pcm.length >= 2, '无法解码音频，请重新录音', 400, 'INPUT');
        resolve(pcm);
      } catch (error) { reject(error); }
    });
    child.stdin.on('error', () => { /* process exit reports decode errors */ });
    child.stdin.end(bytes);
  });
}

async function scoreOnDesktop(root, text, pcm) {
  const dir = inside(root, 'models/pronunciation-en');
  const { files } = audioPacks['pronunciation-en'];
  requireValid(fs.existsSync(inside(dir, 'installed.json')) &&
    files.filter(f => !f.name.endsWith('.txt')).every(f => fs.existsSync(inside(dir, f.name))),
    '请在电脑安装英语发音评分包，或在手机上下载离线评分包', 409, 'MODEL_MISSING');
  const entry = new URL('./pronunciation-worker.mjs', import.meta.url);
  requireValid(fs.existsSync(entry), '电脑端缺少评分组件，请更新电脑端', 503, 'SCORER_MISSING');
  const buffer = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length);
  const worker = new Worker(entry, { workerData: { dir, files, text, pcm: buffer }, transferList: [buffer] });
  let timer;
  try {
    const result = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), 60000);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('exit')));
      worker.on('message', msg => {
        if (msg.error) reject(new Error('score'));
        else if (msg.result) resolve(msg.result);
      });
    });
    requireValid(Number.isFinite(result.prob) && result.words?.length, '未获得有效评分，请重新录音', 422, 'NO_SCORE');
    return result;
  } catch (error) {
    if (error.apiCode) throw error;
    requireValid(false, '英语发音评分失败，请检查电脑评分包或重新录音', 503, 'SCORER');
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

export function createCompanionAudio(root, sensevoice) {
  const active = new Set();
  return {
    async handle(req, res, params, json, scoring) {
      requireValid(!active.has(scoring), '电脑正在处理上一段音频，请稍后重试', 429, 'BUSY');
      active.add(scoring);
      try {
        const slice = await readSlice(req, params);
        if (scoring) requireValid(typeof slice.text === 'string' && /[a-z]/i.test(slice.text) &&
          slice.text.length <= 4096, '请提供本段对应的英文文本');
        const pcm = await decodeSlice(slice);
        if (scoring) return json({ result: await scoreOnDesktop(root, slice.text.trim(), pcm) });
        const input = Readable.from([pcm]);
        input.headers = { 'content-length': String(pcm.length) };
        return await sensevoice.handleTranscribe(input, res, params, json);
      } finally {
        active.delete(scoring);
      }
    }
  };
}

const audioPacks = JSON.parse(fs.readFileSync(new URL('./packs.json', import.meta.url), 'utf8'));

export function companionReadiness(root, bundleRoot) {
  function installed(pack) {
    try {
      const dir = inside(root, 'models/' + pack);
      return fs.statSync(inside(dir, 'installed.json')).isFile() &&
        audioPacks[pack].files.filter(f => !f.name.endsWith('.txt')).every(f => {
          const stat = fs.statSync(inside(dir, f.name));
          return stat.isFile() && stat.size === f.size;
        });
    } catch { return false; }
  }
  let otaBundle = false;
  try {
    const file = inside(bundleRoot, 'manifest.json');
    const stat = fs.statSync(file);
    if (stat.isFile() && stat.size <= 4 * 1024 * 1024) {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      otaBundle = Boolean(manifest.bundleVersion && Array.isArray(manifest.files));
    }
  } catch { /* Missing or incomplete OTA directory. */ }
  return {
    asr: installed('asr-sensevoice'),
    pronunciation: installed('pronunciation-en') && fs.existsSync(new URL('./pronunciation-worker.mjs', import.meta.url)),
    otaBundle
  };
}

const validModel = model => typeof model === 'string' && model.trim() && model.length <= 256 && !/[\x00-\x1f\x7f]/.test(model);
const onlyFields = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => keys.includes(key));

function chatInput(input) {
  requireValid(onlyFields(input, ['messages', 'stream', 'temperature', 'maxTokens', 'model', 'activity']),
    '对话仅支持消息、模型及生成参数', 400, 'INPUT');
  const { messages, stream = false, temperature, maxTokens, model, activity: rawActivity } = input;
  requireValid(Array.isArray(messages) && messages.length && messages.every(m =>
    onlyFields(m, ['role', 'content']) && ['system', 'user', 'assistant'].includes(m.role) &&
    typeof m.content === 'string' && m.content.trim()), '请提供有效的文字对话消息', 400, 'INPUT');
  requireValid(typeof stream === 'boolean' && (model === undefined || validModel(model)) &&
    (temperature === undefined || (Number.isFinite(temperature) && temperature >= 0 && temperature <= 2)) &&
    (maxTokens === undefined || (Number.isSafeInteger(maxTokens) && maxTokens > 0 && maxTokens <= 2147483647)),
    '请检查对话模型、流式选项、温度和输出长度', 400, 'INPUT');
  let activity;
  if (rawActivity !== undefined) {
    requireValid(onlyFields(rawActivity, ['kind', 'label', 'articleId', 'articleTitle', 'excerpt']),
      '对话上下文无效', 400, 'INPUT');
    const text = (value, max, label) => {
      if (value === undefined) return '';
      requireValid(typeof value === 'string', `对话上下文${label}无效`, 400, 'INPUT');
      return value.trim().slice(0, max);
    };
    const kind = text(rawActivity.kind, 24, '类型');
    requireValid(!kind || ['reading', 'lesson', 'english', 'other'].includes(kind), '对话上下文类型无效', 400, 'INPUT');
    const label = text(rawActivity.label, 200, '标题');
    const articleId = text(rawActivity.articleId, 256, '资料编号');
    const articleTitle = text(rawActivity.articleTitle, 200, '资料标题');
    const excerpt = text(rawActivity.excerpt, 8000, '节选');
    requireValid(!articleId || !/[\x00-\x1f\x7f]/.test(articleId), '资料编号无效', 400, 'INPUT');
    if (kind || label || articleId || articleTitle || excerpt) {
      activity = { ...(kind ? { kind } : {}), ...(label ? { label } : {}),
        ...(articleId ? { articleId } : {}), ...(articleTitle ? { articleTitle } : {}),
        ...(excerpt ? { excerpt } : {}) };
    }
  }
  return { messages, stream, temperature, max_tokens: maxTokens, model: model?.trim(),
    ...(activity ? { activity } : {}) };
}

const MAX_ACTIVITY_ARTICLE_CHARS = 24000;

function activityArticleText(row) {
  if (!row || typeof row !== 'object' || row.deletedAt != null) return '';
  if (Array.isArray(row.blocks)) {
    const text = row.blocks.map(b => typeof b?.text === 'string' ? b.text.trim() : '')
      .filter(Boolean).join('\n');
    if (text) return text;
  }
  if (typeof row.rawMarkdown === 'string' && row.rawMarkdown.trim()) return row.rawMarkdown.trim();
  if (typeof row.rawHtml === 'string' && row.rawHtml.trim()) {
    return row.rawHtml.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

/** Injects the reading context (preferring the desktop library copy) without leaking activity to upstream. */
function injectActivityContext(payload, store) {
  const { activity, ...rest } = payload;
  if (!activity) return rest;
  const articleId = typeof activity.articleId === 'string' ? activity.articleId : '';
  let row;
  if (articleId) {
    try { row = store.row('articles', articleId); } catch { row = undefined; }
  }
  const desktopText = activityArticleText(row);
  const excerpt = typeof activity.excerpt === 'string' ? activity.excerpt.trim() : '';
  const body = desktopText || excerpt;
  const title = [activity.articleTitle, row?.title, activity.label]
    .map(value => typeof value === 'string' ? value.trim() : '').find(Boolean) ?? '';
  if (!title && !body) return rest;
  const header = desktopText
    ? `电脑端资料库中的当前阅读资料《${title || '未命名资料'}》全文${articleId ? `（articleId: ${articleId}）` : ''}：`
    : `手机端正在阅读《${title || '当前资料'}》的内容节选：`;
  const clipped = body.length > MAX_ACTIVITY_ARTICLE_CHARS
    ? `${body.slice(0, MAX_ACTIVITY_ARTICLE_CHARS)}…` : body;
  const messages = Array.isArray(rest.messages) ? rest.messages.slice() : [];
  let index = 0;
  while (index < messages.length && messages[index]?.role === 'system') index += 1;
  messages.splice(index, 0, { role: 'system', content: `${header}\n${clipped}` });
  return { ...rest, messages };
}

function manualTarget(config, servicePorts) {
  if (!config || config.enabled === false || config.gateway || !validModel(config.model) ||
      typeof config.apiKey !== 'string' || !/^[!-~]+$/.test(config.apiKey.trim()) ||
      typeof config.baseUrl !== 'string') return null;
  let url;
  try { url = new URL(config.baseUrl.trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (local && servicePorts.includes(Number(url.port || (url.protocol === 'https:' ? 443 : 80)))) return null;
  url.pathname = url.pathname.replace(/\/+$/, '');
  if (!url.pathname.endsWith('/chat/completions')) url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  return { url, local, key: config.apiKey.trim(), model: config.model.trim() };
}

function desktopSetting(store, name) {
  const record = store.row('metadata', name);
  const value = record?.deletedAt ? null : record?.value ?? store.meta(name);
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return null; }
}

const gatewayProviders = ['workbuddy', 'workbuddy-intl', 'trae', 'codearts'];
async function gatewayInfo(port, route, timeout) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  try {
    const origin = 'http://127.0.0.1:' + port;
    const res = await fetch(origin + '/gw/' + route, {
      headers: { origin, 'x-lo-gateway': '1', 'sec-fetch-site': 'same-origin' },
      redirect: 'error', signal: AbortSignal.timeout(timeout)
    });
    if (!res.ok) { await res.body?.cancel(); return null; }
    return await res.json();
  } catch { return null; }
}

async function gatewayTarget(port, requested) {
  const health = await gatewayInfo(port, 'health', 1000);
  requireValid(health?.ok === true, '请在电脑端配置 AI 接口或启动本地网关', 503, 'AI_NOT_CONFIGURED');
  const supported = gatewayProviders.filter(id => health.providers?.includes(id));
  const accounts = await Promise.all(supported.map(id => gatewayInfo(port, id + '/account', 1500)));
  const loggedIn = supported.filter((id, i) => accounts[i]?.loggedIn === true);
  requireValid(loggedIn.length, '请在电脑端登录可用的模型账号', 503, 'GATEWAY_LOGIN');
  for (const id of loggedIn) {
    const catalog = await gatewayInfo(port, id + '/v1/models', 5000);
    if (!Array.isArray(catalog?.data)) continue;
    const models = catalog.data.map(item => item?.id).filter(validModel);
    const model = requested ? models.find(m => m === requested) :
      models.find(m => /^deepseek-v4\.1-flash(?:-\d+)?$/i.test(m)) ?? models[0];
    if (model) return { url: new URL('http://127.0.0.1:' + port + '/gw/' + id + '/v1/chat/completions'),
      local: true, model };
  }
  requireValid(false, '电脑端网关没有可用的对应模型，请检查账号和模型权限', 503, 'GATEWAY_MODEL');
}

export function createCompanionChat({ store, companion, gatewayPort, servicePorts }) {
  let session;
  let generation = 0;
  const active = new Map();
  function disconnect(id) {
    for (const [res, deviceId] of active) {
      if (id !== undefined && deviceId !== id) continue;
      if (res.destroyed || res.writableEnded) continue;
      const error = JSON.stringify({ error: { code: 'TOKEN_REVOKED', message: '设备连接已失效，请重新配对' } });
      if (res.headersSent) res.end('data: ' + error + '\n\n');
      else {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(error);
      }
    }
  }

  function configured() {
    const providers = desktopSetting(store, 'lo.ai.providers');
    const legacy = desktopSetting(store, 'lo.ai');
    if (providers === undefined && legacy === undefined) return session;
    const list = Array.isArray(providers) ? providers : [legacy];
    const usable = item => manualTarget(item, servicePorts());
    return usable(list.find(p => p?.isDefault && usable(p)) ?? list.find(usable));
  }

  async function probeGatewayOnline() {
    return (await gatewayInfo(gatewayPort, 'health', 600))?.ok === true;
  }

  return {
    probeGatewayOnline,
    disconnect,
    clear() { generation++; session = undefined; disconnect(); },
    // The desktop keeps manual settings in WebView localStorage. Reuse only a successful,
    // master-authenticated desktop request in this enabled session. Never persist its key.
    observeDesktopRequest(req, target, auth) {
      if (!companion.isEnabled() || !auth?.startsWith('Bearer ')) return;
      const current = generation;
      let model, size = 0;
      const parts = [];
      req.on('data', part => {
        size += part.length;
        if (size <= 1024 * 1024) parts.push(part);
      });
      req.once('end', () => {
        try {
          if (size <= 1024 * 1024) model = JSON.parse(Buffer.concat(parts)).model;
        } catch { /* leave the desktop forwarder untouched */ }
        parts.length = 0;
      });
      return status => {
        if (generation !== current || !companion.isEnabled()) return;
        if (status === 401 || status === 403) {
          if (session?.url.href === target.href) session = undefined;
        } else if (status === 200 && validModel(model)) {
          session = manualTarget({ baseUrl: target.href, apiKey: auth.slice(7), model }, servicePorts());
        }
      };
    },
    async capabilities() {
      const gatewayOnline = await probeGatewayOnline();
      const saved = configured();
      return { aiChat: Boolean(saved || gatewayOnline), gatewayOnline,
        aiLabel: saved ? '电脑端已配 AI' : gatewayOnline ? '本地网关' : '', desktopTasks: true };
    },
    async complete(input, res, json, deviceId) {
      const payload = chatInput(input);
      active.set(res, deviceId);
      try {
        const target = configured() ?? await gatewayTarget(gatewayPort, payload.model);
        const outgoing = injectActivityContext(
          { ...payload, model: payload.model ?? target.model },
          store
        );
        if (!res.destroyed && !res.writableEnded) await relayChat(target, outgoing, res, json);
      } catch (error) {
        if (!res.destroyed && !res.writableEnded) throw error;
      } finally {
        active.delete(res);
      }
    }
  };
}

// Only serialize chat fields. Never forward response headers, debug metadata or provider error text.
function publicCompletion(raw, key, pending) {
  const invalid = '电脑端 AI 返回了无效的对话内容';
  let data;
  try { data = JSON.parse(raw); } catch { requireValid(false, invalid, 502, 'AI_RESPONSE'); }
  requireValid(!data?.error && Array.isArray(data?.choices), invalid, 502, 'AI_RESPONSE');
  function clean(value) {
    if (typeof value === 'string') return key ? value.replaceAll(key, '[已隐藏]') : value;
    return value === null ? null : undefined;
  }
  const choices = data.choices.map((choice, i) => {
    const index = Number.isInteger(choice?.index) ? choice.index : i;
    const field = choice?.delta ? 'delta' : 'message';
    const part = choice?.[field] ?? {};
    function text(name) {
      const value = part[name];
      if (!key || !pending || typeof value !== 'string') return clean(value);
      // A provider may split an echoed key between consecutive SSE deltas.
      const channel = index + ':' + name;
      const combined = clean((pending.get(channel)?.tail ?? '') + value);
      pending.delete(channel);
      for (let n = Math.min(key.length - 1, combined.length); n > 0; n--) {
        if (!combined.endsWith(key.slice(0, n))) continue;
        pending.set(channel, { index, name, tail: combined.slice(-n) });
        return combined.slice(0, -n);
      }
      return combined;
    }
    return {
      index,
      [field]: { role: clean(part.role), content: text('content'), reasoning_content: text('reasoning_content') },
      finish_reason: clean(choice?.finish_reason)
    };
  });
  const result = { choices };
  if (data.usage) result.usage = Object.fromEntries(['prompt_tokens', 'completion_tokens', 'total_tokens']
    .filter(k => Number.isFinite(data.usage[k])).map(k => [k, data.usage[k]]));
  return result;
}

async function relayChat(target, payload, res, json) {
  const { url, key } = target;
  const transport = url.protocol === 'https:' ? https : http;
  const proxyEnv = target.local ? undefined : await systemProxyEnv();
  const agent = proxyEnv ? new transport.Agent({ keepAlive: false, proxyEnv }) : undefined;
  const body = JSON.stringify(payload);
  const headers = {
    'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
    accept: payload.stream ? 'text/event-stream, application/json' : 'application/json',
    ...(key ? { authorization: 'Bearer ' + key } :
      { origin: url.origin, 'sec-fetch-site': 'same-origin', 'x-lo-gateway': '1' })
  };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 180_000);
  res.once('close', cancel);
  try {
    if (res.destroyed || res.writableEnded) return;
    const upstream = await new Promise((resolve, reject) => {
      const req = transport.request(url, { agent, method: 'POST', headers, signal: controller.signal }, resolve);
      req.setTimeout(60_000, cancel);
      req.once('error', reject);
      req.end(body);
    });
    const status = upstream.statusCode;
    if (status !== 200) {
      upstream.destroy();
      if (status === 429) requireValid(false, '电脑端 AI 请求过于频繁，请稍后重试', 429, 'AI_RATE_LIMIT');
      if (status === 408 || status === 504) requireValid(false, '电脑端 AI 响应超时，请稍后重试', 504, 'AI_TIMEOUT');
      if (status === 401 || status === 403) requireValid(false, '电脑端 AI 授权失效，请检查接口或重新登录', 502, 'AI_AUTH');
      requireValid(false, '电脑端 AI 请求失败，请检查模型和服务状态', 502, 'AI_UPSTREAM');
    }
    const type = upstream.headers['content-type']?.split(';')[0].trim().toLowerCase();
    const stream = type === 'text/event-stream';
    if (!stream && type !== 'application/json') {
      upstream.destroy();
      requireValid(false, '电脑端 AI 响应格式不受支持', 502, 'AI_RESPONSE');
    }
    upstream.setEncoding('utf8');
    let buffer = '';
    let received = false;
    const pending = new Map();
    function finishStream() {
      requireValid(received, '电脑端 AI 未返回对话内容', 502, 'AI_RESPONSE');
      for (const { index, name, tail } of pending.values()) {
        const frame = { choices: [{ index, delta: { [name]: tail } }] };
        res.write('data: ' + JSON.stringify(frame) + '\n\n');
      }
      res.end('data: [DONE]\n\n');
    }
    for await (const chunk of upstream) {
      buffer += chunk;
      requireValid(buffer.length <= 8 * 1024 * 1024, '电脑端 AI 单次响应过大', 502, 'AI_RESPONSE');
      if (!stream) continue;
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n').trim();
        if (!data) continue;
        if (data === '[DONE]') return finishStream();
        const result = publicCompletion(data, key, pending);
        if (!received) res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        received = true;
        if (!res.write('data: ' + JSON.stringify(result) + '\n\n')) await once(res, 'drain', { signal: controller.signal });
      }
    }
    if (!stream) return json(publicCompletion(buffer, key));
    requireValid(!buffer.trim(), '电脑端 AI 流式响应不完整', 502, 'AI_RESPONSE');
    finishStream();
  } catch (error) {
    if (res.destroyed || res.writableEnded) return;
    const timeout = controller.signal.aborted;
    const code = timeout ? 'AI_TIMEOUT' : error.apiCode ?? 'AI_OFFLINE';
    const message = timeout ? '电脑端 AI 响应超时，请稍后再试' :
      error.apiCode ? error.message : '无法连接电脑端 AI，请检查网络和接口配置';
    if (res.headersSent) {
      res.end('data: ' + JSON.stringify({ error: { code, message } }) + '\n\n');
    } else requireValid(false, message, timeout ? 504 : error.status ?? 502, code);
  } finally {
    clearTimeout(timer);
    res.off('close', cancel);
    agent?.destroy();
  }
}

const TASK_KINDS = new Set(['text', 'local']);
const TASK_STATUSES = new Set(['pending', 'running', 'done', 'error', 'cancelled']);
const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const TASK_MAX_PROMPT = 20_000;
const TASK_MAX_CONTENT = 200_000;
const TASK_MAX_PENDING_PER_DEVICE = 20;

function taskText(value, max, label, allowEmpty = false) {
  const text = String(value ?? '').trim();
  if (!allowEmpty) requireValid(text.length > 0, `请提供${label}`, 400, 'INPUT');
  requireValid(text.length <= max, `${label}过长`, 400, 'INPUT');
  return text;
}

/**
 * Persistent queue for mobile-delegated desktop tasks (text generation / local instructions).
 * Device tokens can only create, read and cancel their own tasks; the desktop master token
 * claims and updates them on loopback.
 */
export function createCompanionTasks(store) {
  store.db.exec(`CREATE TABLE IF NOT EXISTS companion_tasks(
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    json TEXT NOT NULL
  )`);
  store.db.exec('CREATE INDEX IF NOT EXISTS companion_task_status ON companion_tasks(status, created_at)');

  function publicTask(row) {
    if (!row) return null;
    const data = JSON.parse(row.json);
    return {
      id: row.id,
      ...(row.device_id ? { deviceId: row.device_id } : {}),
      prompt: data.prompt,
      kind: data.kind,
      ...(data.title ? { title: data.title } : {}),
      ...(data.sessionId ? { sessionId: data.sessionId } : {}),
      ...(data.context ? { context: data.context } : {}),
      status: row.status,
      ...(data.progress ? { progress: data.progress } : {}),
      ...(data.content !== undefined ? { content: data.content } : {}),
      ...(data.error ? { error: data.error } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function rowById(id) {
    return store.db.prepare('SELECT * FROM companion_tasks WHERE id=?').get(id);
  }

  function create(deviceId, input) {
    requireValid(input && typeof input === 'object' && !Array.isArray(input), '委托参数无效', 400, 'INPUT');
    requireValid(onlyFields(input, ['id', 'prompt', 'kind', 'title', 'sessionId', 'context']),
      '委托仅支持任务内容、类型与上下文', 400, 'INPUT');
    const prompt = taskText(input.prompt, TASK_MAX_PROMPT, '任务内容');
    requireValid(TASK_KINDS.has(input.kind), '委托类型无效', 400, 'INPUT');
    const id = input.id === undefined ? randomUUID() : String(input.id);
    requireValid(TASK_ID_PATTERN.test(id), '任务编号无效', 400, 'INPUT');
    let title;
    if (input.title !== undefined) title = taskText(input.title, 80, '任务标题');
    let sessionId;
    if (input.sessionId !== undefined) {
      sessionId = String(input.sessionId);
      requireValid(TASK_ID_PATTERN.test(sessionId), '会话编号无效', 400, 'INPUT');
    }
    let context;
    if (input.context !== undefined) {
      requireValid(onlyFields(input.context, ['label', 'detail', 'articleId', 'articleTitle']), '任务上下文无效', 400, 'INPUT');
      const label = typeof input.context.label === 'string' ? input.context.label.trim().slice(0, 200) : '';
      const detail = typeof input.context.detail === 'string' ? input.context.detail.trim().slice(0, 1000) : '';
      const articleId = typeof input.context.articleId === 'string' ? input.context.articleId.trim().slice(0, 256) : '';
      const articleTitle = typeof input.context.articleTitle === 'string' ? input.context.articleTitle.trim().slice(0, 200) : '';
      requireValid(!articleId || !/[\x00-\x1f\x7f]/.test(articleId), '资料编号无效', 400, 'INPUT');
      context = { ...(label ? { label } : {}), ...(detail ? { detail } : {}), ...(articleId ? { articleId } : {}), ...(articleTitle ? { articleTitle } : {}) };
    }
    const existing = rowById(id);
    if (existing) {
      requireValid(existing.device_id === deviceId, '任务编号已被占用', 409, 'CONFLICT');
      return publicTask(existing);
    }
    const pending = store.db.prepare(
      "SELECT count(*) AS n FROM companion_tasks WHERE device_id=? AND status IN ('pending','running')"
    ).get(deviceId)?.n ?? 0;
    requireValid(pending < TASK_MAX_PENDING_PER_DEVICE, '委托任务过多，请等待电脑端处理后再试', 429, 'TASK_LIMIT');
    const now = Date.now();
    const data = { prompt, kind: input.kind, ...(title ? { title } : {}), ...(sessionId ? { sessionId } : {}), ...(context ? { context } : {}) };
    store.db.prepare('INSERT INTO companion_tasks(id,device_id,status,created_at,updated_at,json) VALUES (?,?,?,?,?,?)')
      .run(id, deviceId, 'pending', now, now, JSON.stringify(data));
    return publicTask(rowById(id));
  }

  function get(id, deviceId) {
    const row = rowById(String(id));
    if (!row) return null;
    if (deviceId !== undefined && row.device_id !== deviceId) return null;
    return publicTask(row);
  }

  function list({ status, deviceId, limit = 50 } = {}) {
    const conditions = [];
    const args = [];
    if (status !== undefined) {
      requireValid(TASK_STATUSES.has(status), '任务状态无效', 400, 'INPUT');
      conditions.push('status=?');
      args.push(status);
    }
    if (deviceId !== undefined) {
      conditions.push('device_id=?');
      args.push(deviceId);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const max = Math.max(1, Math.min(100, Number.isSafeInteger(limit) ? limit : 50));
    return store.db.prepare(`SELECT * FROM companion_tasks ${where} ORDER BY created_at ASC LIMIT ?`)
      .all(...args, max)
      .map(publicTask);
  }

  function claim(id) {
    const now = Date.now();
    const row = rowById(String(id));
    requireValid(row, '找不到该委托任务', 404, 'NOT_FOUND');
    const result = store.db.prepare(
      "UPDATE companion_tasks SET status='running', updated_at=? WHERE id=? AND status='pending'"
    ).run(now, row.id);
    requireValid(result.changes > 0, '任务已被领取或已取消', 409, 'TASK_STATE');
    return publicTask(rowById(row.id));
  }

  function update(id, patch) {
    requireValid(patch && typeof patch === 'object' && !Array.isArray(patch), '回报参数无效', 400, 'INPUT');
    requireValid(onlyFields(patch, ['status', 'progress', 'content', 'error', 'sessionId']),
      '回报仅支持状态、进度与结果', 400, 'INPUT');
    const row = rowById(String(id));
    requireValid(row, '找不到该委托任务', 404, 'NOT_FOUND');
    if (row.status === 'cancelled' || row.status === 'done' || row.status === 'error') {
      return publicTask(row);
    }
    const data = JSON.parse(row.json);
    let status = row.status;
    if (patch.status !== undefined) {
      requireValid(['running', 'done', 'error'].includes(patch.status), '回报状态无效', 400, 'INPUT');
      status = patch.status;
    }
    if (patch.progress !== undefined) {
      const progress = taskText(patch.progress, 2000, '进度', true);
      if (progress) data.progress = progress;
      else delete data.progress;
    }
    if (patch.content !== undefined) {
      requireValid(typeof patch.content === 'string', '结果内容无效', 400, 'INPUT');
      data.content = taskText(patch.content, TASK_MAX_CONTENT, '结果内容', true);
    }
    if (patch.error !== undefined) {
      const error = taskText(patch.error, 2000, '错误信息', true);
      if (error) data.error = error;
      else delete data.error;
    }
    if (patch.sessionId !== undefined) {
      const sessionId = String(patch.sessionId);
      requireValid(TASK_ID_PATTERN.test(sessionId), '会话编号无效', 400, 'INPUT');
      data.sessionId = sessionId;
    }
    const now = Math.max(Date.now(), row.updated_at + 1);
    store.db.prepare('UPDATE companion_tasks SET status=?, updated_at=?, json=? WHERE id=?')
      .run(status, now, JSON.stringify(data), row.id);
    return publicTask(rowById(row.id));
  }

  function cancel(id, deviceId) {
    const row = rowById(String(id));
    requireValid(row, '找不到该委托任务', 404, 'NOT_FOUND');
    if (deviceId !== undefined) {
      requireValid(row.device_id === deviceId, '该设备无权操作此任务', 403, 'FORBIDDEN');
    }
    if (row.status === 'done' || row.status === 'error' || row.status === 'cancelled') {
      return publicTask(row);
    }
    const now = Math.max(Date.now(), row.updated_at + 1);
    store.db.prepare("UPDATE companion_tasks SET status='cancelled', updated_at=? WHERE id=?").run(now, row.id);
    return publicTask(rowById(row.id));
  }

  return { create, get, list, claim, update, cancel };
}

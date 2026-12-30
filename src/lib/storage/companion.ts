import { type IndexableType } from 'dexie';
import { db, fillMarked, storeBinary } from '../db';
import { fillKind } from '../inquiry-kind';
import { indexSegments } from '../translation-paragraphs';
import type {
  AndroidP2pTunnelStatus,
  AndroidRealtimeSyncState,
  AndroidStorageSummary,
  AndroidSyncPolicyGroup,
  BilingualSegment,
  CompanionCatalog,
  CompanionClientConfig,
  CompanionDataHealthReport,
  CompanionEndpoint,
  CompanionP2pConfig,
  CompanionPairQrPayload,
  CompanionPairRequestPayload,
  CompanionPairRequestStatus,
  CompanionPendingPairRequest,
  CompanionPingResult,
  CompanionSelectiveSyncOptions,
  CompanionServerStatus,
  CompanionSyncSummary
} from '../types';
import { isAndroidTauriShell } from '../desktop-env';
import { api, internalPrefix } from './api';
import { digest, download, upload } from './binary';
import { isMuted, localCache, mute } from './outbox';

export const COMPANION_CONFIG_KEY = 'lo.companion.v1';
export const COMPANION_DIRTY_KEY = 'lo.companion.dirty.v1';
export const COMPANION_LAN_TIMEOUT_MS = 800;
export const COMPANION_VPN_TIMEOUT_MS = 2500;

const COMPANION_CURSOR_PREFIX = internalPrefix + 'companion:cursor:';
const COMPANION_PUSH_PREFIX = internalPrefix + 'companion:pushed:';
const COMPANION_HASH_PREFIX = internalPrefix + 'companion:hash:';
const COMPANION_SNAPSHOT_PREFIX = internalPrefix + 'companion:snap:';
const COMPANION_EPOCH_KEY = internalPrefix + 'companion:epoch';

// ---------------------------------------------------------------------------
// Unified 3-Tier Sync Manifest (strict mirror of server/companion.mjs)
// ---------------------------------------------------------------------------

/** Tier 1a: Default realtime bidirectional lightweight tables (KB-level text/progress/state). */
export const ANDROID_REALTIME_RW_TABLES = [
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
  // Only whitelisted lightweight user preference keys (vocab.goalState, vocab.activeBook, etc.)
  'metadata'
] as const;

export const ANDROID_SYNC_METADATA_EXACT_KEYS = new Set<string>([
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
] as const;

export function isSyncableMetadataKey(key: unknown): boolean {
  if (typeof key !== 'string' || !key) return false;
  if (ANDROID_SYNC_METADATA_EXACT_KEYS.has(key)) return true;
  return ANDROID_SYNC_METADATA_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Tier 1b: Default realtime PC -> Android read-only lightweight tables. */
export const ANDROID_REALTIME_RO_TABLES = [
  'spaces',
  'knowledgePoints',
  'knowledgeNotes',
  'memories',
  'examPlans',
  'examSheets',
  'exams',
  'insights',
  'noteProposals'
] as const;

/** Tier 2: Manual selective heavy tables (NEVER auto-pulled; user checks explicitly). */
export const ANDROID_MANUAL_HEAVY_TABLES = [
  'articles',
  'articleSummaries',
  'materialBlobs',
  'materialPages',
  'objects',
  'lessonAssets'
] as const;

/** Tier 3: Strictly local-only tables (never synced across devices). */
export const ANDROID_LOCAL_ONLY_TABLES = [
  'backups',
  'trashItems',
  'syncCheckpoints',
  'syncAcknowledgements',
  'dictEnCache',
  'semanticVectors',
  'translationParagraphs',
  'contextMeanings',
  'pageViews',
  'timelineEvents',
  'aiUsageLogs',
  'notifications',
  'exerciseSets',
  'exerciseAttempts',
  'questionBank',
  'diagnosticSessions'
] as const;

export const ANDROID_SYNC_POLICY: readonly AndroidSyncPolicyGroup[] = [
  {
    tier: 'realtime-rw',
    title: '默认实时双向同步（轻量学习数据）',
    summary: '生词本与 FSRS 进度、已选词书/当前词书/每日新词目标、听说与 Coach 记录、阅读打卡、试着回忆、摘录译文、AI 问答、闪卡、任务与错题本。',
    tables: ANDROID_REALTIME_RW_TABLES
  },
  {
    tier: 'realtime-ro',
    title: '默认实时单向同步（电脑 → 安卓）',
    summary: '课程目录、知识点结构、知识库笔记、个人学习记忆、备考计划与复习讲义（手机/平板只读查阅，防误改电脑主库）。',
    tables: ANDROID_REALTIME_RO_TABLES
  },
  {
    tier: 'manual-heavy',
    title: '手动勾选按需同步（重型文档与原件）',
    summary: 'PDF / DOCX / PPTX / 课件原件、书架正文与大附件。绝不自动下载，仅同步你勾选的资料，清缓存不删电脑原件。',
    tables: ANDROID_MANUAL_HEAVY_TABLES
  },
  {
    tier: 'local-only',
    title: '仅本机保存（永不跨端同步）',
    summary: '本地同步游标、设备标识、离线词典缓存、向量索引、浏览日志、AI 用量日志与本地备份快照。',
    tables: ANDROID_LOCAL_ONLY_TABLES
  }
];

const ANDROID_REALTIME_RW_SET = new Set<string>(ANDROID_REALTIME_RW_TABLES);
const ANDROID_REALTIME_SYNC_SET = new Set<string>([
  ...ANDROID_REALTIME_RW_TABLES,
  ...ANDROID_REALTIME_RO_TABLES
]);

// Tables that lack updatedAt/createdAt timestamps and rely on dirty-queue or content digest
const TIMESTAMPLESS_TABLES = new Set<string>(['readingDays', 'readingRecords', 'metadata']);

// Serial queue lock to prevent concurrent sync/evict/transfer races
let companionTail: Promise<unknown> = Promise.resolve();
function serialCompanionJob<T>(job: () => Promise<T>): Promise<T> {
  const promise = companionTail.then(job, job);
  companionTail = promise.catch(() => {});
  return promise;
}

const companionListeners = new Set<() => void>();
function emitCompanionChanged() {
  for (const fn of companionListeners) {
    try { fn(); } catch { /* ignore listener errors */ }
  }
}

export function onCompanionChanged(fn: () => void): () => void {
  companionListeners.add(fn);
  return () => companionListeners.delete(fn);
}

// ---------------------------------------------------------------------------
// Desktop-side management (loopback master token via api.ts)
// ---------------------------------------------------------------------------

export async function getCompanionServerStatus(): Promise<CompanionServerStatus> {
  return api<CompanionServerStatus>('/companion/status');
}

export async function toggleCompanionServer(enabled: boolean): Promise<CompanionServerStatus> {
  return api<CompanionServerStatus>('/companion/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled })
  });
}

export async function toggleCompanionP2p(input: {
  enabled?: boolean;
  peers?: string[];
}): Promise<CompanionServerStatus> {
  return api<CompanionServerStatus>('/companion/p2p/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input)
  });
}

export async function startCompanionPairing(): Promise<CompanionPairQrPayload> {
  return api<CompanionPairQrPayload>('/companion/pair/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
}

export async function revokeCompanionDevice(deviceId: string): Promise<{ revoked: boolean }> {
  return api<{ revoked: boolean }>('/companion/devices/' + encodeURIComponent(deviceId), {
    method: 'DELETE'
  });
}

export async function listCompanionPairRequests(): Promise<CompanionPendingPairRequest[]> {
  const res = await api<{ requests?: CompanionPendingPairRequest[] }>('/companion/pair/requests');
  return Array.isArray(res.requests) ? res.requests : [];
}

export async function approveCompanionPairRequest(id: string): Promise<CompanionPendingPairRequest> {
  return api<CompanionPendingPairRequest>(
    '/companion/pair/requests/' + encodeURIComponent(id) + '/approve',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
  );
}

export async function rejectCompanionPairRequest(id: string): Promise<CompanionPendingPairRequest> {
  return api<CompanionPendingPairRequest>(
    '/companion/pair/requests/' + encodeURIComponent(id) + '/reject',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
  );
}

// ---------------------------------------------------------------------------
// Client-side (Android) config persistence & endpoint selection
// ---------------------------------------------------------------------------

export function getCompanionConfig(): CompanionClientConfig | null {
  try {
    const raw = localStorage.getItem(COMPANION_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CompanionClientConfig;
    if (!parsed?.deviceToken || !parsed?.deviceId || !Array.isArray(parsed.endpoints)) return null;
    if (parsed.autoRealtimeSync === undefined) parsed.autoRealtimeSync = true;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCompanionConfig(config: CompanionClientConfig): void {
  const normalized: CompanionClientConfig = {
    ...config,
    autoRealtimeSync: config.autoRealtimeSync ?? true
  };
  try {
    localStorage.setItem(COMPANION_CONFIG_KEY, JSON.stringify(normalized));
  } catch {
    // storage unavailable
  }
  emitCompanionChanged();
  publishRealtimeState({
    enabled: normalized.autoRealtimeSync !== false,
    lastSyncAt: normalized.lastSyncAt ?? realtimeState.lastSyncAt,
    lastEndpoint: normalized.activeEndpoint ?? realtimeState.lastEndpoint
  });
}

export function clearCompanionConfig(): void {
  try {
    localStorage.removeItem(COMPANION_CONFIG_KEY);
    localStorage.removeItem(COMPANION_DIRTY_KEY);
  } catch {
    // ignore
  }
  dirtyRealtimeMap.clear();
  lastSuccessfulPing = null;
  lastP2pRestartAt = 0;
  consecutiveQuietFailures = 0;
  emitCompanionChanged();
  publishRealtimeState({
    enabled: false,
    status: 'idle',
    pendingChanges: 0,
    lastError: null,
    lastSummary: null,
    lastSyncAt: null,
    lastEndpoint: undefined
  });
}

export function updateCompanionPrefs(
  patch: Partial<Pick<CompanionClientConfig, 'wifiOnlyLargeFiles' | 'deviceName' | 'autoRealtimeSync'>>
): CompanionClientConfig | null {
  const cur = getCompanionConfig();
  if (!cur) return null;
  const next: CompanionClientConfig = { ...cur, ...patch };
  saveCompanionConfig(next);
  publishRealtimeState({ enabled: next.autoRealtimeSync !== false });
  return next;
}

export function classifyEndpointKind(url: string): 'lan' | 'vpn' | 'p2p' {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    if (/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return 'vpn';
  } catch {
    // ignore
  }
  return 'lan';
}

export function addCompanionEndpoint(rawUrl: string, kind?: 'lan' | 'vpn' | 'p2p'): CompanionClientConfig | null {
  const cur = getCompanionConfig();
  if (!cur) return null;
  const url = normalizeEndpointUrl(rawUrl);
  const resolvedKind = kind ?? classifyEndpointKind(url);
  const exists = cur.endpoints.some((ep) => ep.url === url);
  const endpoints = exists
    ? cur.endpoints.map((ep) => (ep.url === url ? { kind: resolvedKind, url, source: 'manual' as const } : ep))
    : [{ kind: resolvedKind, url, source: 'manual' as const }, ...cur.endpoints];
  const next: CompanionClientConfig = { ...cur, endpoints };
  saveCompanionConfig(next);
  return next;
}

/**
 * Deterministic virtual IPv4 in 10.144.144.2..250 so multiple paired Android devices
 * (e.g., phone + tablet) never collide inside the same EasyTier private mesh.
 */
export function computeAndroidP2pVirtualIp(deviceId: string): string {
  let hash = 2166136261;
  const input = String(deviceId || 'android');
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const lastOctet = 2 + (Math.abs(hash) % 249);
  return `10.144.144.${lastOctet}`;
}

interface NativeAndroidP2pBridge {
  getP2pTunnelStatusJson?: () => string;
  startP2pTunnelAsync?: (requestId: string, configJson: string) => void;
  stopP2pTunnelAsync?: (requestId: string) => void;
}

function getNativeAndroidP2pBridge(): NativeAndroidP2pBridge | null {
  if (typeof window === 'undefined') return null;
  const raw = (window as unknown as { __LO_ANDROID__?: NativeAndroidP2pBridge }).__LO_ANDROID__;
  return raw && typeof raw.getP2pTunnelStatusJson === 'function' ? raw : null;
}

function hasAndroidP2pRuntime(): boolean {
  return Boolean(getNativeAndroidP2pBridge()) || isAndroidTauriShell();
}

function invokeNativeAndroidP2p<T>(
  invoker: (requestId: string) => void,
  timeoutMs = 20_000
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const win = window as unknown as {
      __LO_ANDROID_RESOLVE__?: (id: string, ok: boolean, payload: string) => void;
    };
    const prevResolver = win.__LO_ANDROID_RESOLVE__;
    const requestId = `p2p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      finish(() => reject(new Error('内置 P2P 原生调用超时')));
    }, timeoutMs);
    win.__LO_ANDROID_RESOLVE__ = (id: string, ok: boolean, payloadJson: string) => {
      if (id !== requestId) {
        prevResolver?.(id, ok, payloadJson);
        return;
      }
      finish(() => {
        try {
          const parsed = payloadJson ? JSON.parse(payloadJson) : undefined;
          if (ok) resolve(parsed as T);
          else reject(new Error(typeof parsed?.error === 'string' ? parsed.error : '内置 P2P 启动失败'));
        } catch (err) {
          if (ok) resolve(payloadJson as unknown as T);
          else reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    };
    try {
      invoker(requestId);
    } catch (err) {
      finish(() => reject(err instanceof Error ? err : new Error(String(err))));
    }
  });
}

export async function getAndroidP2pTunnelStatus(): Promise<AndroidP2pTunnelStatus | null> {
  const nativeBridge = getNativeAndroidP2pBridge();
  if (nativeBridge?.getP2pTunnelStatusJson) {
    try {
      return JSON.parse(nativeBridge.getP2pTunnelStatusJson()) as AndroidP2pTunnelStatus;
    } catch {
      return null;
    }
  }
  if (!isAndroidTauriShell()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<AndroidP2pTunnelStatus>('get_p2p_tunnel_status');
  } catch {
    return null;
  }
}

export async function stopAndroidP2pTunnel(): Promise<AndroidP2pTunnelStatus | null> {
  const nativeBridge = getNativeAndroidP2pBridge();
  if (nativeBridge?.stopP2pTunnelAsync) {
    try {
      return await invokeNativeAndroidP2p<AndroidP2pTunnelStatus>((id) => {
        nativeBridge.stopP2pTunnelAsync!(id);
      }, 10_000);
    } catch {
      return null;
    }
  }
  if (!isAndroidTauriShell()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<AndroidP2pTunnelStatus>('stop_p2p_tunnel');
  } catch {
    return null;
  }
}

export async function ensureAndroidP2pTunnel(
  p2p: CompanionP2pConfig,
  deviceId: string,
  opts?: { forceRestart?: boolean }
): Promise<AndroidP2pTunnelStatus | null> {
  if (!p2p?.enabled || !hasAndroidP2pRuntime()) return null;
  const clientVirtualIp = computeAndroidP2pVirtualIp(deviceId);
  const tunnelConfig = {
    networkName: p2p.networkName,
    networkSecret: p2p.networkSecret,
    clientVirtualIp,
    pcVirtualIp: p2p.pcVirtualIp || '10.144.144.1',
    pcCompanionPort: p2p.pcCompanionPort,
    localForwardPort: p2p.localForwardPort,
    peers: p2p.peers,
    hostname: deviceId,
    forceRestart: opts?.forceRestart ?? false
  };
  const nativeBridge = getNativeAndroidP2pBridge();
  if (nativeBridge?.startP2pTunnelAsync) {
    try {
      return await invokeNativeAndroidP2p<AndroidP2pTunnelStatus>((id) => {
        nativeBridge.startP2pTunnelAsync!(id, JSON.stringify(tunnelConfig));
      }, 20_000);
    } catch (err) {
      return {
        available: false,
        running: false,
        connected: false,
        forwardReady: false,
        lastError: err instanceof Error ? err.message : '无法启动内置 P2P 隧道'
      };
    }
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const status = await invoke<AndroidP2pTunnelStatus>('start_p2p_tunnel', {
      config: tunnelConfig
    });
    return status;
  } catch (err) {
    return {
      available: false,
      running: false,
      connected: false,
      forwardReady: false,
      lastError: err instanceof Error ? err.message : '无法启动内置 P2P 隧道'
    };
  }
}

function mergeP2pIntoEndpoints(
  endpoints: CompanionEndpoint[],
  p2p?: CompanionP2pConfig
): CompanionEndpoint[] {
  const withoutOldP2p = endpoints.filter((ep) => ep.kind !== 'p2p');
  if (!p2p?.enabled || !p2p.localForwardPort) return withoutOldP2p;
  const p2pUrl = `http://127.0.0.1:${p2p.localForwardPort}`;
  return [...withoutOldP2p, { kind: 'p2p', url: p2pUrl }];
}

const PRIVATE_COMPANION_HOST_RE =
  /^(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})$/;

function sanitizeDiscoveredEndpoints(raw: unknown): CompanionEndpoint[] {
  if (!Array.isArray(raw)) return [];
  const result: CompanionEndpoint[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { kind?: unknown; url?: unknown };
    if (typeof rec.url !== 'string') continue;
    let url: string;
    try {
      url = normalizeEndpointUrl(rec.url);
    } catch {
      continue;
    }
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      continue;
    }
    if (host !== 'localhost' && !PRIVATE_COMPANION_HOST_RE.test(host)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    result.push({
      kind: rec.kind === 'vpn' || /^100\./.test(host) ? 'vpn' : 'lan',
      url
    });
    if (result.length >= 6) break;
  }
  return result;
}

function mergeRefreshEndpoints(
  endpoints: CompanionEndpoint[],
  result: Pick<CompanionPingResult, 'p2p' | 'endpoints' | 'endpoint'> | undefined,
  p2p?: CompanionP2pConfig
): CompanionEndpoint[] {
  const merged = mergeP2pIntoEndpoints(endpoints, p2p ?? result?.p2p);
  const discovered = result?.endpoints;
  if (!discovered?.length) return merged;
  const activeUrl = result?.endpoint?.url;
  const discoveredUrls = new Set(discovered.map((ep) => ep.url));
  // 只保留当前活动通道、用户手动追加的备用通道与电脑端仍然广播的地址；
  // 旧的自动发现/配对地址（换了 Wi-Fi 或 VPN 后失效）直接剔除，避免每次探测都打到失效地址。
  const kept = merged.filter(
    (ep) =>
      ep.kind === 'p2p' ||
      ep.source === 'manual' ||
      ep.url === activeUrl ||
      discoveredUrls.has(ep.url)
  );
  const p2pEp = kept.find((ep) => ep.kind === 'p2p');
  const others = kept.filter((ep) => ep.kind !== 'p2p');
  const seen = new Set(others.map((ep) => ep.url));
  for (const ep of discovered) {
    if (!ep?.url || ep.kind === 'p2p' || seen.has(ep.url)) continue;
    seen.add(ep.url);
    others.push(ep);
  }
  return p2pEp ? [...others, p2pEp] : others;
}

/**
 * Persist a successful ping/switch result into the saved client config and detect a PC dataset
 * reset (new epoch or server id). On reset, sync cursors/snapshots are cleared so the next sync
 * pushes local lightweight data again and performs a full incremental pull from revision 0.
 */
async function adoptCompanionPing(
  cfg: CompanionClientConfig,
  result: CompanionPingResult
): Promise<{ cfg: CompanionClientConfig; epochReset: boolean }> {
  // The epoch also lives in local metadata so an unpair/re-pair against another PC is detected
  // even after the client config (and its serverId/serverEpoch) was cleared.
  const storedEpoch = (await db.metadata.get(COMPANION_EPOCH_KEY))?.value;
  const previousEpoch =
    typeof storedEpoch === 'string' && storedEpoch ? storedEpoch : cfg.serverEpoch;
  const epochChanged = Boolean(result.dataEpoch && previousEpoch && result.dataEpoch !== previousEpoch);
  const serverChanged = Boolean(result.serverId && cfg.serverId && result.serverId !== cfg.serverId);
  const epochReset = epochChanged || serverChanged;
  if (epochReset) await resetCompanionSyncState();
  if (result.dataEpoch && storedEpoch !== result.dataEpoch) {
    await db.metadata.put({ key: COMPANION_EPOCH_KEY, value: result.dataEpoch });
  }
  const nextP2p = result.p2p ?? cfg.p2p;
  const next: CompanionClientConfig = {
    ...cfg,
    serverId: result.serverId || cfg.serverId,
    serverName: result.serverName || cfg.serverName,
    endpoints: mergeRefreshEndpoints(cfg.endpoints, result, nextP2p),
    activeEndpoint: result.endpoint,
    clockOffsetMs: result.clockOffsetMs,
    gatewayOnline: result.gatewayOnline,
    ...(result.dataEpoch ? { serverEpoch: result.dataEpoch } : {}),
    ...(nextP2p ? { p2p: nextP2p } : {})
  };
  saveCompanionConfig(next);
  if (nextP2p?.enabled) {
    void ensureAndroidP2pTunnel(nextP2p, next.deviceId);
  }
  return { cfg: next, epochReset };
}

export function removeCompanionEndpoint(url: string): CompanionClientConfig | null {
  const cur = getCompanionConfig();
  if (!cur) return null;
  const endpoints = cur.endpoints.filter((ep) => ep.url !== url);
  if (!endpoints.length) return cur;
  const activeEndpoint =
    cur.activeEndpoint?.url === url ? endpoints[0] : cur.activeEndpoint;
  const next: CompanionClientConfig = { ...cur, endpoints, activeEndpoint };
  saveCompanionConfig(next);
  return next;
}

export function getOrCreateAndroidDeviceId(): string {
  const existing = getCompanionConfig()?.deviceId;
  if (existing) return existing;
  try {
    const saved = localStorage.getItem('lo.android.deviceId');
    if (saved) return saved;
    const id = 'and_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem('lo.android.deviceId', id);
    return id;
  } catch {
    return 'and_' + Math.random().toString(36).slice(2, 10);
  }
}

export function detectAndroidPlatform(): 'android-phone' | 'android-tablet' {
  if (typeof window !== 'undefined' && Math.max(window.innerWidth, window.innerHeight) >= 840) {
    return 'android-tablet';
  }
  return 'android-phone';
}

export interface ParsedPairInput {
  endpoints: CompanionEndpoint[];
  pin: string;
  nonce?: string;
}

export function normalizeEndpointUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('请输入电脑局域网地址');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : 'http://' + trimmed;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('电脑地址格式无效，例如 192.168.1.8:5182');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http 或 https 地址');
  }
  return parsed.origin;
}

export function parseCompanionPairInput(rawOrUrl: string, manualPin?: string): ParsedPairInput {
  const trimmed = rawOrUrl.trim();
  const jsonCandidate = trimmed.startsWith('lo-pair://')
    ? decodeURIComponent(trimmed.slice('lo-pair://'.length))
    : trimmed;
  if (jsonCandidate.startsWith('{')) {
    try {
      const obj = JSON.parse(jsonCandidate) as Partial<CompanionPairQrPayload>;
      if (obj.v === 1 && Array.isArray(obj.endpoints) && obj.endpoints.length > 0 && obj.pin) {
        return {
          endpoints: obj.endpoints
            .filter((e): e is CompanionEndpoint => Boolean(e?.url) && (e.kind === 'lan' || e.kind === 'vpn'))
            .map((e) => ({ kind: e.kind, url: normalizeEndpointUrl(e.url) })),
          pin: String(obj.pin).trim(),
          ...(obj.nonce ? { nonce: String(obj.nonce).trim() } : {})
        };
      }
    } catch {
      // fall through to manual address mode
    }
  }
  const url = normalizeEndpointUrl(trimmed);
  const pin = String(manualPin ?? '').trim();
  if (!/^\d{6}$/.test(pin)) {
    throw new Error('请输入电脑端显示的 6 位配对码');
  }
  const host = new URL(url).hostname;
  const isVpn = /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host);
  return {
    endpoints: [{ kind: isVpn ? 'vpn' : 'lan', url }],
    pin
  };
}

export async function probeCompanionEndpoints(
  endpoints: CompanionEndpoint[],
  deviceToken: string,
  deviceId: string,
  opts?: {
    fetchImpl?: typeof fetch;
    lanTimeoutMs?: number;
    vpnTimeoutMs?: number;
  }
): Promise<CompanionPingResult | null> {
  const doFetch = opts?.fetchImpl ?? fetch;
  const lanMs = opts?.lanTimeoutMs ?? COMPANION_LAN_TIMEOUT_MS;
  const vpnMs = opts?.vpnTimeoutMs ?? COMPANION_VPN_TIMEOUT_MS;

  const probeOne = async (ep: CompanionEndpoint, timeoutMs: number): Promise<CompanionPingResult> => {
    const start = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(ep.url + '/api/v1/companion/ping', {
        method: 'GET',
        credentials: 'omit',
        headers: {
          Authorization: 'Bearer ' + deviceToken,
          'X-LO-Device-Id': deviceId
        },
        signal: ctrl.signal
      });
      if (res.status === 401) {
        const errBody = await res.json().catch(() => null);
        if (errBody?.error?.code === 'TOKEN_REVOKED') {
          clearCompanionConfig();
          throw Object.assign(new Error('该设备连接已被电脑端吊销，请重新配对'), { revoked: true });
        }
        throw new Error('设备令牌无效');
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = (await res.json()) as {
        ok?: boolean;
        serverId?: string;
        serverName?: string;
        serverNow?: number;
        gatewayOnline?: boolean;
        p2p?: CompanionP2pConfig;
        endpoints?: unknown;
        dataEpoch?: unknown;
      };
      if (!data?.ok) throw new Error('invalid ping');
      const now = Date.now();
      const discoveredEndpoints = sanitizeDiscoveredEndpoints(data.endpoints);
      const dataEpoch = typeof data.dataEpoch === 'string' && data.dataEpoch ? data.dataEpoch : undefined;
      return {
        ok: true,
        endpoint: ep,
        latencyMs: Math.max(1, now - start),
        serverId: String(data.serverId ?? ''),
        serverName: String(data.serverName ?? ''),
        serverNow: Number(data.serverNow ?? now),
        clockOffsetMs: Number(data.serverNow ?? now) - now,
        gatewayOnline: Boolean(data.gatewayOnline),
        ...(data.p2p ? { p2p: data.p2p } : {}),
        ...(discoveredEndpoints.length ? { endpoints: discoveredEndpoints } : {}),
        ...(dataEpoch ? { dataEpoch } : {})
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const lanEps = endpoints.filter((e) => e.kind === 'lan');
  const remoteEps = endpoints.filter((e) => e.kind === 'vpn' || e.kind === 'p2p');

  const remotePromise = remoteEps.length
    ? Promise.any(remoteEps.map((ep) => probeOne(ep, vpnMs))).catch(() => null)
    : Promise.resolve(null);

  if (lanEps.length) {
    try {
      const lanWinner = await Promise.any(lanEps.map((ep) => probeOne(ep, lanMs)));
      return lanWinner;
    } catch (err) {
      if ((err as AggregateError)?.errors?.some((e) => (e as { revoked?: boolean })?.revoked)) {
        throw new Error('该设备连接已被电脑端吊销，请重新配对');
      }
    }
  }

  return await remotePromise;
}

let inFlightRefresh: Promise<CompanionPingResult | null> | null = null;
let lastSuccessfulPing: { at: number; result: CompanionPingResult } | null = null;
let lastP2pRestartAt = 0;
let consecutiveQuietFailures = 0;

export async function refreshCompanionConnection(opts?: {
  force?: boolean;
  allowRestart?: boolean;
}): Promise<CompanionPingResult | null> {
  const cfg0 = getCompanionConfig();
  if (!cfg0) {
    lastSuccessfulPing = null;
    consecutiveQuietFailures = 0;
    return null;
  }
  if (!opts?.force && lastSuccessfulPing && Date.now() - lastSuccessfulPing.at < 5000) {
    return lastSuccessfulPing.result;
  }
  if (!opts?.force && inFlightRefresh) {
    return inFlightRefresh;
  }
  const allowRestart = opts?.allowRestart ?? true;
  const run = refreshCompanionConnectionInner(allowRestart);
  inFlightRefresh = run;
  try {
    const res = await run;
    if (res) {
      // Only the first caller should observe epochReset; cached pings stay quiet.
      lastSuccessfulPing = {
        at: Date.now(),
        result: res.epochReset ? { ...res, epochReset: undefined } : res
      };
      consecutiveQuietFailures = 0;
    } else {
      lastSuccessfulPing = null;
    }
    return res;
  } finally {
    if (inFlightRefresh === run) inFlightRefresh = null;
  }
}

async function refreshCompanionConnectionInner(allowRestart: boolean): Promise<CompanionPingResult | null> {
  let cfg = getCompanionConfig();
  if (!cfg) return null;

  const p2pBoot = cfg.p2p?.enabled ? ensureAndroidP2pTunnel(cfg.p2p, cfg.deviceId) : Promise.resolve(null);

  let result = await probeCompanionEndpoints(cfg.endpoints, cfg.deviceToken, cfg.deviceId, {
    lanTimeoutMs: COMPANION_LAN_TIMEOUT_MS,
    vpnTimeoutMs: 3000
  });

  if (!result && cfg.p2p?.enabled) {
    await p2pBoot;
    const p2pEp = cfg.endpoints.find((ep) => ep.kind === 'p2p');
    if (p2pEp) {
      const st = hasAndroidP2pRuntime() ? await getAndroidP2pTunnelStatus() : null;
      const now = Date.now();
      const ageMs = st?.startedAtMs ? Math.max(0, now - st.startedAtMs) : 999_999;

      // Give EasyTier enough headroom to complete two-stage UDP + TCP NAT hole punching (~25-35s)
      const waitAttempts = allowRestart ? 2 : 1;
      for (let attempt = 0; attempt < waitAttempts && !result; attempt++) {
        await new Promise((r) => setTimeout(r, 1500));
        result = await probeCompanionEndpoints([p2pEp], cfg.deviceToken, cfg.deviceId, {
          lanTimeoutMs: 2500,
          vpnTimeoutMs: 3500
        });
      }

      if (!result && hasAndroidP2pRuntime()) {
        const latestSt = await getAndroidP2pTunnelStatus();
        const cooledDown = now - lastP2pRestartAt >= 45_000;
        const processDead = !latestSt?.running;
        const staleInteractive = allowRestart && ageMs >= 35_000 && cooledDown;
        const staleBackground = !allowRestart && consecutiveQuietFailures >= 3 && ageMs >= 90_000 && cooledDown;

        if (processDead || staleInteractive || staleBackground) {
          lastP2pRestartAt = Date.now();
          consecutiveQuietFailures = 0;
          await ensureAndroidP2pTunnel(cfg.p2p, cfg.deviceId, { forceRestart: true });
          const postAttempts = allowRestart ? 3 : 1;
          for (let attempt = 0; attempt < postAttempts && !result; attempt++) {
            await new Promise((r) => setTimeout(r, 2000));
            result = await probeCompanionEndpoints([p2pEp], cfg.deviceToken, cfg.deviceId, {
              lanTimeoutMs: 2500,
              vpnTimeoutMs: 3500
            });
          }
        } else if (!allowRestart) {
          consecutiveQuietFailures += 1;
        }
      }
    }
  }

  if (result) {
    const adopted = await adoptCompanionPing(cfg, result);
    cfg = adopted.cfg;
    if (adopted.epochReset) result = { ...result, epochReset: true };
  }
  return result;
}

export async function switchCompanionEndpoint(endpointUrl: string): Promise<CompanionPingResult> {
  const cfg = getCompanionConfig();
  if (!cfg) throw new Error('尚未配对电脑端');
  const target = cfg.endpoints.find((ep) => ep.url === endpointUrl);
  if (!target) throw new Error('未找到指定通道地址');

  if (target.kind === 'p2p' && cfg.p2p?.enabled) {
    const st = await ensureAndroidP2pTunnel(cfg.p2p, cfg.deviceId);
    if (st && !st.available) {
      throw new Error(st.lastError || '当前安装包未内置 EasyTier P2P 核心组件');
    }
    let result: CompanionPingResult | null = null;
    for (let attempt = 0; attempt < 5 && !result; attempt++) {
      if (attempt === 2) {
        // Mid-way force restart if network switched after pairing
        await ensureAndroidP2pTunnel(cfg.p2p, cfg.deviceId, { forceRestart: true });
      }
      if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
      result = await probeCompanionEndpoints([target], cfg.deviceToken, cfg.deviceId, {
        lanTimeoutMs: 2500,
        vpnTimeoutMs: 3500
      });
    }
    if (!result) {
      const latest = await getAndroidP2pTunnelStatus();
      throw new Error(
        latest?.lastError
          ? `内置 P2P 暂未连通：${latest.lastError}`
          : '内置 P2P 正在打洞握手，请确认电脑端已开启「跨网段 P2P」后重试'
      );
    }
    await adoptCompanionPing(cfg, result);
    return result;
  }

  const result = await probeCompanionEndpoints([target], cfg.deviceToken, cfg.deviceId, {
    lanTimeoutMs: 2000,
    vpnTimeoutMs: 3500
  });
  if (!result) {
    throw new Error(`通道 ${target.url} 当前不可达，请检查对应网络连接`);
  }
  await adoptCompanionPing(cfg, result);
  return result;
}

export async function pairWithCompanion(input: {
  rawOrUrl: string;
  pin?: string;
  deviceName?: string;
}): Promise<CompanionClientConfig> {
  const parsed = parseCompanionPairInput(input.rawOrUrl, input.pin);
  const deviceId = getOrCreateAndroidDeviceId();
  const platform = detectAndroidPlatform();
  const deviceName = (input.deviceName?.trim() || (platform === 'android-tablet' ? 'Android 平板' : 'Android 手机')).slice(0, 64);

  let lastError: Error | null = null;
  for (const ep of parsed.endpoints) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ep.kind === 'lan' ? 3500 : 5000);
    try {
      const res = await fetch(ep.url + '/api/v1/companion/pair/complete', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: parsed.pin,
          ...(parsed.nonce ? { nonce: parsed.nonce } : {}),
          deviceId,
          deviceName,
          platform
        }),
        signal: ctrl.signal
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(body?.error?.message ?? `配对失败（HTTP ${res.status}）`);
      }
      const serverNow = Number(body.serverNow ?? Date.now());
      const p2pCfg = body.p2p as CompanionP2pConfig | undefined;
      const cfg: CompanionClientConfig = {
        serverId: String(body.serverId ?? ''),
        serverName: String(body.serverName ?? 'Learning OS 电脑端'),
        deviceId,
        deviceName,
        platform,
        deviceToken: String(body.deviceToken),
        endpoints: mergeP2pIntoEndpoints(parsed.endpoints, p2pCfg),
        activeEndpoint: ep,
        wifiOnlyLargeFiles: true,
        autoRealtimeSync: true,
        clockOffsetMs: serverNow - Date.now(),
        gatewayOnline: false,
        ...(p2pCfg ? { p2p: p2pCfg } : {})
      };
      saveCompanionConfig(cfg);
      if (p2pCfg?.enabled) {
        void ensureAndroidP2pTunnel(p2pCfg, deviceId);
      }
      return cfg;
    } catch (error) {
      if ((error instanceof DOMException && error.name === 'AbortError') || (error instanceof Error && /aborted/i.test(error.message))) {
        lastError = new Error(
          `连接 ${ep.url} 超时：两台设备可能被校园网隔离（不同网段）。可插 USB 用 127.0.0.1:${new URL(ep.url).port || '5202'}、开电脑热点，或开启电脑端内置 P2P 跨网段穿透`
        );
      } else {
        lastError = error instanceof Error ? error : new Error('无法连接电脑端地址');
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error('无法连接电脑端，请确认两台设备在同一局域网且电脑端已开启伴侣开关');
}

const COMPANION_PAIR_REQUEST_PATH = '/api/v1/companion/pair/request';
const COMPANION_PAIR_REQUEST_DEFAULT_TIMEOUT_MS = 120_000;

type CompanionHttpError = Error & { status?: number; code?: string };

function companionHttpError(message: string, status?: number, code?: string): CompanionHttpError {
  const error = new Error(message) as CompanionHttpError;
  if (status !== undefined) error.status = status;
  if (code) error.code = code;
  return error;
}

function isAbortError(error: unknown): boolean {
  return (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && /abort/i.test(error.message));
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

function pairingDeviceIdentity(deviceName?: string) {
  const deviceId = getOrCreateAndroidDeviceId();
  const platform = detectAndroidPlatform();
  const name = (deviceName?.trim() || (platform === 'android-tablet' ? 'Android 平板' : 'Android 手机')).slice(0, 64);
  return { deviceId, platform, deviceName: name };
}

/**
 * Starts a phone-initiated pairing request. The desktop user must approve it in Settings
 * before the phone polls the device token.
 */
export async function requestCompanionPairing(input: {
  url: string;
  deviceName?: string;
  via?: 'lan' | 'usb';
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<CompanionPairRequestPayload> {
  const url = normalizeEndpointUrl(input.url);
  const identity = pairingDeviceIdentity(input.deviceName);
  const doFetch = input.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) throw new Error('当前环境不支持网络请求');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(500, input.timeoutMs ?? 5000));
  try {
    let res: Response;
    try {
      res = await doFetch(url + COMPANION_PAIR_REQUEST_PATH, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: identity.deviceId,
          deviceName: identity.deviceName,
          platform: identity.platform,
          via: input.via === 'usb' ? 'usb' : 'lan'
        }),
        signal: controller.signal
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new Error('无法连接电脑端：请确认电脑端已开启伴侣开关，并与手机处于同一 Wi-Fi / 热点，或 USB 转发已建立');
      }
      throw error instanceof Error ? error : new Error('无法连接电脑端');
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw companionHttpError(
        body?.error?.message ?? `发送配对请求失败（HTTP ${res.status}）`,
        res.status,
        body?.error?.code
      );
    }
    if (typeof body?.requestId !== 'string' || typeof body?.pollToken !== 'string') {
      throw new Error('电脑端返回的配对请求无效');
    }
    return {
      requestId: body.requestId,
      pollToken: body.pollToken,
      expiresAt: Number(body.expiresAt ?? (Date.now() + COMPANION_PAIR_REQUEST_DEFAULT_TIMEOUT_MS))
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function pollCompanionPairRequest(input: {
  url: string;
  requestId: string;
  pollToken: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<CompanionPairRequestStatus> {
  const url = normalizeEndpointUrl(input.url);
  const doFetch = input.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) throw new Error('当前环境不支持网络请求');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(500, input.timeoutMs ?? 5000));
  try {
    const res = await doFetch(
      `${url}${COMPANION_PAIR_REQUEST_PATH}/${encodeURIComponent(input.requestId)}?token=${encodeURIComponent(input.pollToken)}`,
      { method: 'GET', credentials: 'omit', redirect: 'error', signal: controller.signal }
    );
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (body?.error?.code === 'PAIR_EXPIRED' || res.status === 410) return { status: 'expired' };
      throw companionHttpError(
        body?.error?.message ?? `查询配对状态失败（HTTP ${res.status}）`,
        res.status,
        body?.error?.code
      );
    }
    if (body?.status === 'approved') {
      return {
        status: 'approved',
        deviceToken: typeof body.deviceToken === 'string' ? body.deviceToken : undefined,
        serverId: typeof body.serverId === 'string' ? body.serverId : undefined,
        serverName: typeof body.serverName === 'string' ? body.serverName : undefined,
        scopes: Array.isArray(body.scopes) ? body.scopes : undefined,
        serverNow: Number.isFinite(Number(body.serverNow)) ? Number(body.serverNow) : undefined,
        ...(body.p2p ? { p2p: body.p2p as CompanionP2pConfig } : {})
      };
    }
    if (body?.status === 'rejected') return { status: 'rejected' };
    return {
      status: 'pending',
      expiresAt: Number.isFinite(Number(body?.expiresAt)) ? Number(body.expiresAt) : undefined
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Request pairing and poll until the desktop user approves (or rejects / expires). On approval
 * the device token is saved exactly like the QR/PIN flow.
 */
export async function pairWithCompanionApproval(input: {
  url: string;
  deviceName?: string;
  via?: 'lan' | 'usb';
  timeoutMs?: number;
  pollIntervalMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onProgress?: (phase: 'waiting' | 'approved', info: { url: string; expiresAt: number }) => void;
}): Promise<CompanionClientConfig> {
  if (input.signal?.aborted) throw new Error('已取消配对请求');
  const endpointUrl = normalizeEndpointUrl(input.url);
  const identity = pairingDeviceIdentity(input.deviceName);
  const overallDeadline = Date.now() + (input.timeoutMs ?? COMPANION_PAIR_REQUEST_DEFAULT_TIMEOUT_MS);
  let request = await requestCompanionPairing({
    url: endpointUrl,
    deviceName: identity.deviceName,
    via: input.via,
    fetchImpl: input.fetchImpl
  });
  input.onProgress?.('waiting', { url: endpointUrl, expiresAt: request.expiresAt });
  let deadline = Math.min(request.expiresAt, overallDeadline);
  const interval = Math.max(1, input.pollIntervalMs ?? 1500);
  while (Date.now() < deadline) {
    if (input.signal?.aborted) throw new Error('已取消配对请求');
    let state: CompanionPairRequestStatus | null = null;
    try {
      state = await pollCompanionPairRequest({
        url: endpointUrl,
        requestId: request.requestId,
        pollToken: request.pollToken,
        fetchImpl: input.fetchImpl
      });
    } catch (error) {
      if (input.signal?.aborted) throw new Error('已取消配对请求');
      const status = (error as CompanionHttpError | undefined)?.status;
      const code = (error as CompanionHttpError | undefined)?.code;
      // Desktop restarted or companion was toggled off/on, clearing its in-memory request
      // queue: re-register with the same device identity instead of failing the pairing.
      if (status === 404 && (code === 'PAIR_REQUEST' || !code)) {
        try {
          request = await requestCompanionPairing({
            url: endpointUrl,
            deviceName: identity.deviceName,
            via: input.via,
            fetchImpl: input.fetchImpl
          });
          deadline = Math.min(request.expiresAt, overallDeadline);
          input.onProgress?.('waiting', { url: endpointUrl, expiresAt: request.expiresAt });
        } catch {
          // Keep retrying until the deadline; a transient error must not abort pairing.
        }
      } else {
        // Transient network / timeout / 5xx while waiting for desktop approval: keep polling.
      }
      await abortableDelay(Math.min(interval, Math.max(0, deadline - Date.now())), input.signal);
      continue;
    }
    if (state.status === 'approved') {
      if (!state.deviceToken) throw new Error('电脑端未能签发设备令牌');
      const endpoint: CompanionEndpoint = { kind: classifyEndpointKind(endpointUrl), url: endpointUrl };
      const p2pCfg = state.p2p;
      const serverNow = Number(state.serverNow ?? Date.now());
      const cfg: CompanionClientConfig = {
        serverId: String(state.serverId ?? ''),
        serverName: String(state.serverName ?? 'Learning OS 电脑端'),
        deviceId: identity.deviceId,
        deviceName: identity.deviceName,
        platform: identity.platform,
        deviceToken: String(state.deviceToken),
        endpoints: mergeP2pIntoEndpoints([endpoint], p2pCfg),
        activeEndpoint: endpoint,
        wifiOnlyLargeFiles: true,
        autoRealtimeSync: true,
        clockOffsetMs: serverNow - Date.now(),
        gatewayOnline: false,
        ...(p2pCfg ? { p2p: p2pCfg } : {})
      };
      saveCompanionConfig(cfg);
      if (p2pCfg?.enabled) {
        void ensureAndroidP2pTunnel(p2pCfg, identity.deviceId);
      }
      input.onProgress?.('approved', { url: endpointUrl, expiresAt: request.expiresAt });
      return cfg;
    }
    if (state.status === 'rejected') throw new Error('电脑端已拒绝本次配对请求');
    if (state.status === 'expired') throw new Error('配对请求已过期，请在手机上重新发起');
    await abortableDelay(Math.min(interval, Math.max(0, deadline - Date.now())), input.signal);
  }
  if (input.signal?.aborted) throw new Error('已取消配对请求');
  throw new Error('等待电脑端确认超时：请确认电脑端已打开 Learning OS 并点击「允许」');
}

// ---------------------------------------------------------------------------
// Tier 1: Realtime Lightweight Sync Engine (dirty tracker + debounced push + incremental pull)
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
type Change = { id: string; changedAt: number; record?: Row; removed?: boolean };
type Page = { rows: Change[]; more: boolean; cursor: number };

interface DirtyRealtimeItem {
  table: string;
  key: IndexableType;
  deleted: boolean;
  time: number;
}

const dirtyRealtimeMap = new Map<string, DirtyRealtimeItem>();
let dirtyLoaded = false;

function serializeKey(key: unknown): string {
  return Array.isArray(key) ? JSON.stringify(key) : String(key);
}

function dirtyEntryId(table: string, key: unknown): string {
  return `${table}::${serializeKey(key)}`;
}

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof ArrayBuffer) return `{"$ab":${value.byteLength}}`;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return `{"$blob":${value.size}}`;
  if (Array.isArray(value)) return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort();
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonicalJson(obj[key])).join(',') + '}';
}

/** Deterministic content fingerprint for rows in timestampless tables (metadata/readingDays/readingRecords). */
function rowContentHash(row: Row): string {
  const text = canonicalJson(row);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function loadRowSnapshot(table: string): Promise<{ exists: boolean; map: Record<string, string> }> {
  const raw = (await db.metadata.get(COMPANION_SNAPSHOT_PREFIX + table))?.value;
  if (typeof raw !== 'string') return { exists: false, map: {} };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const map: Record<string, string> = {};
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string') map[key] = value;
      }
      return { exists: true, map };
    }
  } catch {
    // corrupted snapshot is treated as present-but-empty so it rebuilds on this sync
  }
  return { exists: true, map: {} };
}

async function saveRowSnapshot(table: string, map: Record<string, string>): Promise<void> {
  await db.metadata.put({ key: COMPANION_SNAPSHOT_PREFIX + table, value: JSON.stringify(map) });
}

/** Clear pull/push watermarks and row snapshots while preserving local business rows & dirty queue. */
async function resetCompanionSyncState(): Promise<void> {
  const prefixes = [
    COMPANION_CURSOR_PREFIX,
    COMPANION_PUSH_PREFIX,
    COMPANION_HASH_PREFIX,
    COMPANION_SNAPSHOT_PREFIX
  ];
  await db.transaction('rw', db.metadata, async (tx) => {
    mute(tx);
    const keys: string[] = [];
    for (const prefix of prefixes) {
      const found = await db.metadata.where('key').startsWith(prefix).primaryKeys();
      for (const key of found) keys.push(String(key));
    }
    if (keys.length) await db.metadata.bulkDelete(keys);
  });
}

function loadDirtyMap(): void {
  if (dirtyLoaded) return;
  dirtyLoaded = true;
  try {
    const raw = localStorage.getItem(COMPANION_DIRTY_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as DirtyRealtimeItem[];
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item?.table || !ANDROID_REALTIME_RW_SET.has(item.table)) continue;
      dirtyRealtimeMap.set(dirtyEntryId(item.table, item.key), item);
    }
  } catch {
    // ignore corrupted local dirty cache
  }
}

function persistDirtyMap(): void {
  try {
    localStorage.setItem(COMPANION_DIRTY_KEY, JSON.stringify([...dirtyRealtimeMap.values()]));
  } catch {
    // storage unavailable
  }
}

function recordDirtyRealtimeChange(table: string, key: IndexableType, deleted: boolean): void {
  if (!ANDROID_REALTIME_RW_SET.has(table)) return;
  if (table === 'metadata' && !isSyncableMetadataKey(key)) return;
  loadDirtyMap();
  dirtyRealtimeMap.set(dirtyEntryId(table, key), {
    table,
    key,
    deleted,
    time: Date.now()
  });
  persistDirtyMap();
  publishRealtimeState({ pendingChanges: dirtyRealtimeMap.size });
  scheduleRealtimeSync(1500);
}

let realtimeState: AndroidRealtimeSyncState = {
  enabled: true,
  running: false,
  status: 'idle',
  pendingChanges: 0,
  lastSyncAt: null,
  lastError: null
};
const realtimeListeners = new Set<(state: AndroidRealtimeSyncState) => void>();

function publishRealtimeState(patch: Partial<AndroidRealtimeSyncState>): void {
  realtimeState = { ...realtimeState, ...patch };
  for (const fn of realtimeListeners) {
    try { fn(realtimeState); } catch { /* ignore */ }
  }
}

export function getAndroidRealtimeSyncState(): AndroidRealtimeSyncState {
  loadDirtyMap();
  const cfg = getCompanionConfig();
  return {
    ...realtimeState,
    enabled: cfg ? cfg.autoRealtimeSync !== false : false,
    pendingChanges: dirtyRealtimeMap.size,
    lastSyncAt: realtimeState.lastSyncAt ?? cfg?.lastSyncAt ?? null,
    lastEndpoint: realtimeState.lastEndpoint ?? cfg?.activeEndpoint
  };
}

export function onAndroidRealtimeSyncState(fn: (state: AndroidRealtimeSyncState) => void): () => void {
  realtimeListeners.add(fn);
  try { fn(getAndroidRealtimeSyncState()); } catch { /* ignore */ }
  return () => realtimeListeners.delete(fn);
}

let hooksInstalled = false;
let realtimeActive = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let cleanupEvents: (() => void) | null = null;

function installRealtimeHooksOnce(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  for (const name of ANDROID_REALTIME_RW_TABLES) {
    let table;
    try {
      table = db.table(name);
    } catch {
      continue;
    }
    table.hook('creating', function (_key, _obj, tx) {
      if (!realtimeActive || isMuted(tx)) return;
      this.onsuccess = (key) => {
        if (realtimeActive) recordDirtyRealtimeChange(name, key as IndexableType, false);
      };
    });
    table.hook('updating', function (_mods, key, _obj, tx) {
      if (!realtimeActive || isMuted(tx)) return;
      this.onsuccess = () => {
        if (realtimeActive) recordDirtyRealtimeChange(name, key as IndexableType, false);
      };
    });
    table.hook('deleting', function (key, _obj, tx) {
      if (!realtimeActive || isMuted(tx)) return;
      this.onsuccess = () => {
        if (realtimeActive) recordDirtyRealtimeChange(name, key as IndexableType, true);
      };
    });
  }
}

function scheduleRealtimeSync(delayMs = 1500): void {
  if (!realtimeActive) return;
  const cfg = getCompanionConfig();
  if (!cfg || cfg.autoRealtimeSync === false) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void syncLightweightWithCompanion({ quiet: true }).catch(() => {});
  }, delayMs);
}

/**
 * Start Android Tier 1 realtime lightweight sync loop.
 * Strictly ONLY syncs Tier 1 lightweight tables; NEVER auto-pulls heavy PDFs/articles.
 */
export function startAndroidRealtimeSync(): () => void {
  loadDirtyMap();
  installRealtimeHooksOnce();
  realtimeActive = true;
  const cfg = getCompanionConfig();
  publishRealtimeState({
    enabled: cfg ? cfg.autoRealtimeSync !== false : false,
    running: true,
    pendingChanges: dirtyRealtimeMap.size,
    lastSyncAt: cfg?.lastSyncAt ?? realtimeState.lastSyncAt,
    lastEndpoint: cfg?.activeEndpoint ?? realtimeState.lastEndpoint
  });

  if (typeof window !== 'undefined' && !cleanupEvents) {
    const onResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      scheduleRealtimeSync(1200);
    };
    const onOnline = () => scheduleRealtimeSync(800);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('online', onOnline);
    cleanupEvents = () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('online', onOnline);
    };
  }

  if (!pollTimer) {
    let tickCount = 0;
    pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const cur = getCompanionConfig();
      if (!cur || cur.autoRealtimeSync === false) return;
      tickCount += 1;
      // When offline (e.g. right after cold start or Wi-Fi/5G handoff), retry every 10s so
      // UI recovers automatically as soon as P2P finishes punching; once connected, poll every 30s.
      const isDisconnected = realtimeState.status === 'offline' || realtimeState.status === 'error';
      if (!isDisconnected && tickCount % 3 !== 0) return;
      void syncLightweightWithCompanion({ quiet: true }).catch(() => {});
    }, 10_000);
  }

  if (cfg && cfg.autoRealtimeSync !== false) {
    scheduleRealtimeSync(600);
  }

  return () => stopAndroidRealtimeSync();
}

export function stopAndroidRealtimeSync(): void {
  realtimeActive = false;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (cleanupEvents) {
    cleanupEvents();
    cleanupEvents = null;
  }
  publishRealtimeState({ running: false, status: 'idle' });
}

function primaryKeyFor(name: string, id: string): IndexableType {
  if (db.table(name).schema.primKey.compound) return JSON.parse(id);
  return name === 'exerciseAttempts' ? Number(id) : id;
}

function rowTimestamp(row: Row, fallback: number): number {
  const raw = row.updatedAt ?? row.deletedAt ?? row.lastUsed ?? row.createdAt;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

interface SyncTableStat {
  table: string;
  pushedRows: number;
  pulledRows: number;
  conflicts: number;
}

/**
 * Push Tier 1 lightweight local changes (both dirty-hook queue & unsynced watermark rows),
 * then pull incremental Tier 1 lightweight changes from PC.
 * NEVER touches Tier 2 heavy tables (articles / materialBlobs / materialPages / objects / lessonAssets).
 */
async function runLightweightSyncInner(
  cfg: CompanionClientConfig,
  ping: CompanionPingResult,
  onProgress?: (progress: { stage: string; done: number; total: number; label?: string }) => void
): Promise<CompanionSyncSummary> {
  loadDirtyMap();
  const startedAt = Date.now();
  let pushedTables = 0;
  let pushedRows = 0;
  let pulledRows = 0;
  let conflicts = 0;
  let dirty = false;
  const stats = new Map<string, SyncTableStat>();
  const statFor = (table: string): SyncTableStat => {
    let stat = stats.get(table);
    if (!stat) {
      stat = { table, pushedRows: 0, pulledRows: 0, conflicts: 0 };
      stats.set(table, stat);
    }
    return stat;
  };
  const addConflict = (table: string, count = 1) => {
    conflicts += count;
    statFor(table).conflicts += count;
  };
  const nowServer = () => Math.max(0, Math.round(Date.now() + cfg.clockOffsetMs));

  onProgress?.({ stage: 'learning', done: 0, total: 2, label: '同步轻量学习数据（推送本机更改）…' });

  // 1a. Push precision dirty queue captured by Dexie hooks (including deletions & timestampless tables)
  const dirtyByTable = new Map<string, DirtyRealtimeItem[]>();
  for (const item of dirtyRealtimeMap.values()) {
    if (!ANDROID_REALTIME_RW_SET.has(item.table)) continue;
    const list = dirtyByTable.get(item.table) ?? [];
    list.push(item);
    dirtyByTable.set(item.table, list);
  }

  for (const [name, items] of dirtyByTable) {
    if (localCache(name)) continue;
    const table = db.table(name);
    const writes: Array<{ record: Row; changedAt: number }> = [];
    const acked: DirtyRealtimeItem[] = [];
    for (const item of items) {
      const adjusted = Math.max(0, Math.round(item.time + cfg.clockOffsetMs));
      const row = (await table.get(item.key)) as Row | undefined;
      if (row && !item.deleted) {
        writes.push({
          record: row,
          changedAt: Math.max(adjusted, Math.round(rowTimestamp(row, item.time) + cfg.clockOffsetMs))
        });
        acked.push(item);
      } else {
        const encodedId = encodeURIComponent(serializeKey(item.key));
        const res = await api<{ deleted: boolean; stale?: boolean }>(
          `/tables/${name}/${encodedId}?changedAt=${adjusted}`,
          { method: 'DELETE' }
        );
        if (res?.stale) {
          addConflict(name);
          await db.metadata.delete(COMPANION_CURSOR_PREFIX + name);
        }
        pushedRows += 1;
        statFor(name).pushedRows += 1;
        acked.push(item);
      }
    }
    if (writes.length) {
      for (let i = 0; i < writes.length; i += 80) {
        const chunk = writes.slice(i, i + 80);
        const res = await api<{ written?: number; stale?: number }>('/tables/' + name, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: chunk })
        });
        const stale = Math.max(0, Number(res?.stale ?? 0));
        if (stale > 0) {
          addConflict(name, stale);
          await db.metadata.delete(COMPANION_CURSOR_PREFIX + name);
        }
      }
      pushedRows += writes.length;
      statFor(name).pushedRows += writes.length;
    }
    if (acked.length) {
      pushedTables += 1;
      for (const item of acked) {
        const id = dirtyEntryId(item.table, item.key);
        const latest = dirtyRealtimeMap.get(id);
        // Only clear if no newer edit happened while pushing
        if (latest && latest.time === item.time && latest.deleted === item.deleted) {
          dirtyRealtimeMap.delete(id);
        }
      }
      if (TIMESTAMPLESS_TABLES.has(name)) {
        const snap = await loadRowSnapshot(name);
        for (const item of acked) {
          const keyId = serializeKey(item.key);
          const row = (await table.get(item.key)) as Row | undefined;
          if (row && !item.deleted) snap.map[keyId] = rowContentHash(row);
          else delete snap.map[keyId];
        }
        await saveRowSnapshot(name, snap.map);
      }
      persistDirtyMap();
      publishRealtimeState({ pendingChanges: dirtyRealtimeMap.size });
    }
  }

  // 1b. Fallback sweep for edits made while realtime hooks were inactive
  for (const name of ANDROID_REALTIME_RW_TABLES) {
    if (localCache(name)) continue;
    let table;
    try {
      table = db.table(name);
    } catch {
      continue;
    }
    const rawRows = (await table.toArray()) as Row[];
    const allRows =
      name === 'metadata' ? rawRows.filter((row) => isSyncableMetadataKey(row.key)) : rawRows;

    if (TIMESTAMPLESS_TABLES.has(name)) {
      // Per-key snapshot diff: only push rows/keys that changed locally since the last sync so
      // one metadata edit never overwrites unrelated keys updated on another device.
      const snap = await loadRowSnapshot(name);
      const current = new Map<string, { row: Row; hash: string }>();
      for (const row of allRows) {
        let key: IndexableType;
        if (name === 'metadata') key = String(row.key);
        else if (name === 'readingDays') key = String(row.date);
        else if (name === 'readingRecords') key = JSON.stringify([row.date, row.articleId]);
        else key = row.id as IndexableType;
        current.set(serializeKey(key), { row, hash: rowContentHash(row) });
      }
      const changedRows: Row[] = [];
      for (const [id, entry] of current) {
        // First sync (no snapshot yet) seeds the PC with existing local rows, matching legacy behavior.
        if (!snap.exists || snap.map[id] !== entry.hash) changedRows.push(entry.row);
      }
      const removedIds = snap.exists ? Object.keys(snap.map).filter((id) => !current.has(id)) : [];
      if (changedRows.length || removedIds.length) {
        const now = nowServer();
        for (let i = 0; i < changedRows.length; i += 80) {
          const chunk = changedRows.slice(i, i + 80);
          const res = await api<{ written?: number; stale?: number }>('/tables/' + name, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rows: chunk.map((record) => ({ record, changedAt: now })) })
          });
          const stale = Math.max(0, Number(res?.stale ?? 0));
          if (stale > 0) {
            addConflict(name, stale);
            await db.metadata.delete(COMPANION_CURSOR_PREFIX + name);
          }
        }
        for (const id of removedIds) {
          const res = await api<{ deleted: boolean; stale?: boolean }>(
            `/tables/${name}/${encodeURIComponent(id)}?changedAt=${now}`,
            { method: 'DELETE' }
          );
          if (res?.stale) {
            addConflict(name);
            await db.metadata.delete(COMPANION_CURSOR_PREFIX + name);
          }
        }
        pushedTables += 1;
        pushedRows += changedRows.length + removedIds.length;
        statFor(name).pushedRows += changedRows.length + removedIds.length;
      }
      if (!snap.exists || changedRows.length || removedIds.length) {
        const nextSnap: Record<string, string> = {};
        for (const [id, entry] of current) nextSnap[id] = entry.hash;
        await saveRowSnapshot(name, nextSnap);
      }
      continue;
    }

    if (!allRows.length) continue;
    const pushKey = COMPANION_PUSH_PREFIX + name;
    const lastPushed = Number((await db.metadata.get(pushKey))?.value ?? 0);
    const dirtyRows = allRows.filter((row) => {
      const ts = rowTimestamp(row, 0);
      return ts > lastPushed;
    });
    if (!dirtyRows.length) continue;

    const writes = dirtyRows.map((row) => ({
      record: row,
      changedAt: Math.max(0, Math.round(rowTimestamp(row, Date.now()) + cfg.clockOffsetMs))
    }));
    for (let i = 0; i < writes.length; i += 80) {
      const chunk = writes.slice(i, i + 80);
      const res = await api<{ written?: number; stale?: number }>('/tables/' + name, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: chunk })
      });
      const stale = Math.max(0, Number(res?.stale ?? 0));
      if (stale > 0) {
        addConflict(name, stale);
        await db.metadata.delete(COMPANION_CURSOR_PREFIX + name);
      }
    }
    const maxTs = allRows.reduce((max, row) => Math.max(max, rowTimestamp(row, 0)), lastPushed);
    await db.metadata.put({ key: pushKey, value: String(Math.max(Date.now(), maxTs)) });
    pushedTables += 1;
    pushedRows += writes.length;
    statFor(name).pushedRows += writes.length;
  }

  // 2. Pull incremental Tier 1 lightweight changes from PC (strictly excluding Tier 2 heavy tables)
  onProgress?.({ stage: 'learning', done: 1, total: 2, label: '同步轻量学习数据（拉取电脑增量）…' });
  const revisions = await api<Record<string, number>>('/changes?scope=android');
  for (const table of db.tables) {
    const name = table.name;
    if (localCache(name) || !ANDROID_REALTIME_SYNC_SET.has(name) || !revisions[name]) continue;
    const cursorKey = COMPANION_CURSOR_PREFIX + name;
    let since = Number((await db.metadata.get(cursorKey))?.value ?? 0);
    if (revisions[name] < since) {
      // PC dataset was recreated/restored: a stale cursor would silently skip every new row.
      since = 0;
      await db.metadata.delete(cursorKey);
    }
    let tablePulled = 0;
    while (since < revisions[name]) {
      const data = await api<Page>(`/tables/${name}?since=${since}&limit=100&scope=android`);
      const bilingual = name === 'bilingualTranslations';
      const txTables = bilingual ? [table, db.metadata, db.translationParagraphs] : [table, db.metadata];
      await db.transaction('rw', txTables, async (tx) => {
        mute(tx);
        const keys = data.rows.map((change) => primaryKeyFor(name, change.id));
        const current = await table.bulkGet(keys);
        const writes: Row[] = [];
        const deletes: IndexableType[] = [];
        for (let i = 0; i < data.rows.length; i++) {
          const change = data.rows[i];
          const key = keys[i];
          if (name === 'metadata' && !isSyncableMetadataKey(key)) continue;
          // Skip overwriting a key that was edited locally while this pull was in flight
          if (dirtyRealtimeMap.has(dirtyEntryId(name, key))) continue;
          const local = current[i] as Row | undefined;
          const row = change.record;
          if (change.removed) {
            if (local) deletes.push(key);
          } else if (row) {
            if (name === 'inquiries') fillKind(row as unknown as import('../types').Inquiry);
            if (name === 'words') fillMarked(row as unknown as import('../db').StoredWord);
            if ((name === 'readingDays' || name === 'readingRecords') && local) {
              const mergedWords = Math.max(Number(local.words ?? 0), Number(row.words ?? 0));
              row.words = mergedWords;
            }
            if (!local || JSON.stringify(local) !== JSON.stringify(row)) writes.push(row);
          }
        }
        if (deletes.length) await table.bulkDelete(deletes);
        if (writes.length) await table.bulkPut(writes);
        if (bilingual) {
          await indexSegments(
            db.translationParagraphs,
            writes as unknown as BilingualSegment[],
            deletes as string[]
          );
        }
        if (writes.length || deletes.length) {
          dirty = true;
          pulledRows += writes.length + deletes.length;
          tablePulled += writes.length + deletes.length;
        }
        if (data.cursor > since) {
          await db.metadata.put({ key: cursorKey, value: String(data.cursor) });
        }
      });
      if (TIMESTAMPLESS_TABLES.has(name) && data.rows.length) {
        const snap = await loadRowSnapshot(name);
        let snapChanged = false;
        const keys = data.rows.map((change) => primaryKeyFor(name, change.id));
        const latestRows = await table.bulkGet(keys);
        for (let i = 0; i < data.rows.length; i++) {
          const key = keys[i];
          if (name === 'metadata' && !isSyncableMetadataKey(key)) continue;
          const id = serializeKey(key);
          const row = latestRows[i] as Row | undefined;
          const nextHash = row && !data.rows[i].removed ? rowContentHash(row) : undefined;
          if (nextHash === undefined) {
            if (id in snap.map) {
              delete snap.map[id];
              snapChanged = true;
            }
          } else if (snap.map[id] !== nextHash) {
            snap.map[id] = nextHash;
            snapChanged = true;
          }
        }
        if (snapChanged || !snap.exists) await saveRowSnapshot(name, snap.map);
      }
      since = data.cursor;
      if (!data.more) break;
    }
    if (tablePulled > 0) statFor(name).pulledRows += tablePulled;
    if (!TIMESTAMPLESS_TABLES.has(name)) {
      // Keep the watermark fallback at or above rows pulled from other devices so remote rows
      // aren't re-uploaded when a device clock runs slightly ahead.
      const rowsNow = (await table.toArray()) as Row[];
      if (rowsNow.length) {
        const maxTs = rowsNow.reduce((max, row) => Math.max(max, rowTimestamp(row, 0)), 0);
        const pushKey = COMPANION_PUSH_PREFIX + name;
        const prevPush = Number((await db.metadata.get(pushKey))?.value ?? 0);
        if (maxTs > prevPush) await db.metadata.put({ key: pushKey, value: String(maxTs) });
      }
    }
  }

  if (dirty) {
    (await import('../backup')).emitAllDataSignals();
  }

  const syncedAt = Date.now();
  const latest = getCompanionConfig();
  if (latest) {
    saveCompanionConfig({ ...latest, lastSyncAt: syncedAt });
  }
  const durationMs = Math.max(1, syncedAt - startedAt);
  const tableSummaries = [...stats.values()].filter(
    (stat) => stat.pushedRows > 0 || stat.pulledRows > 0 || stat.conflicts > 0
  );
  const summary: CompanionSyncSummary = {
    pushedTables,
    pushedRows,
    pulledRows,
    endpoint: ping.endpoint,
    syncedAt,
    durationMs,
    conflicts,
    ...(ping.epochReset ? { epochReset: true } : {}),
    ...(tableSummaries.length ? { tables: tableSummaries } : {})
  };
  // Best-effort device sync report so the PC companion settings can show three-way status.
  try {
    await api('/companion/sync/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pushedRows,
        pulledRows,
        conflicts,
        epochReset: Boolean(ping.epochReset),
        durationMs
      })
    });
  } catch {
    // Older PC service or transient report failure must never fail the sync itself.
  }
  return summary;
}

export async function syncLightweightWithCompanion(opts?: {
  quiet?: boolean;
  onProgress?: (progress: { stage: string; done: number; total: number; label?: string }) => void;
}): Promise<CompanionSyncSummary | null> {
  return serialCompanionJob(async () => {
    const cfg0 = getCompanionConfig();
    if (!cfg0) return null;
    publishRealtimeState({ status: 'syncing', lastError: null });
    try {
      const ping = await refreshCompanionConnection({ allowRestart: !opts?.quiet });
      const cfg = getCompanionConfig();
      if (!cfg || !ping) {
        publishRealtimeState({ status: 'offline' });
        if (opts?.quiet) return null;
        throw new Error('暂时无法连接电脑端，请检查局域网 Wi-Fi、USB 或跨网段 P2P 连接');
      }
      const summary = await runLightweightSyncInner(cfg, ping, opts?.onProgress);
      publishRealtimeState({
        status: 'idle',
        lastSyncAt: summary.syncedAt,
        lastEndpoint: summary.endpoint,
        pendingChanges: dirtyRealtimeMap.size,
        lastError: null,
        lastSummary: summary
      });
      return summary;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '轻量同步失败';
      publishRealtimeState({ status: 'error', lastError: msg });
      if (opts?.quiet) return null;
      throw err;
    }
  });
}

/**
 * Safe default sync entry: strictly syncs ONLY Tier 1 lightweight learning data.
 * Heavy PDFs/articles are NEVER auto-pulled here (use syncSelectedFromCompanion instead).
 */
export async function syncWithCompanionNow(): Promise<CompanionSyncSummary> {
  const res = await syncLightweightWithCompanion({ quiet: false });
  if (!res) throw new Error('尚未配对电脑端');
  return res;
}

// ---------------------------------------------------------------------------
// Tier 2: Selective Heavy Material Sync, Direct Transfer & Local Storage Hygiene
// ---------------------------------------------------------------------------

export async function fetchCompanionCatalog(): Promise<CompanionCatalog> {
  const ping = await refreshCompanionConnection();
  if (!ping) {
    throw new Error('暂时无法连接电脑端，请检查 Wi-Fi、USB 转发或内置 P2P 跨网段连接');
  }
  return api<CompanionCatalog>('/companion/catalog');
}

export async function listLocalArticleIds(): Promise<Set<string>> {
  const keys = await db.articles.toCollection().primaryKeys();
  return new Set(keys.map((k) => String(k)));
}

function collectReferencedObjectShas(rows: Row[]): Set<string> {
  const shas = new Set<string>();
  const scan = (val: unknown) => {
    if (!val || typeof val !== 'object') return;
    const obj = val as Record<string, unknown>;
    if (typeof obj.$blob === 'string' && /^[0-9a-f]{64}$/.test(obj.$blob)) shas.add(obj.$blob);
    if (typeof obj.sha256 === 'string' && /^[0-9a-f]{64}$/.test(obj.sha256)) shas.add(obj.sha256);
    if (typeof obj.originalSha256 === 'string' && /^[0-9a-f]{64}$/.test(obj.originalSha256)) shas.add(obj.originalSha256);
    for (const child of Object.values(obj)) {
      if (child && typeof child === 'object' && !(child instanceof ArrayBuffer) && !(child instanceof Blob)) {
        scan(child);
      }
    }
  };
  for (const row of rows) scan(row);
  return shas;
}

function binaryByteLength(val: unknown): number {
  if (val instanceof ArrayBuffer) return val.byteLength;
  if (val instanceof Blob) return val.size;
  return 0;
}

/**
 * Inspect Android local storage usage and detect orphan heavy caches.
 */
export async function getAndroidStorageSummary(): Promise<AndroidStorageSummary> {
  loadDirtyMap();
  const [
    articles,
    summaries,
    blobs,
    pages,
    objects,
    lessonAssets,
    wordsCount,
    notesCount,
    inquiriesCount,
    coursesCount
  ] = await Promise.all([
    db.articles.toArray(),
    db.articleSummaries.toArray(),
    db.materialBlobs.toArray(),
    db.materialPages.toArray(),
    db.objects.toArray(),
    db.lessonAssets.toArray(),
    db.words.count(),
    db.knowledgeNotes.count(),
    db.inquiries.count(),
    db.spaces.count()
  ]);

  const articleIds = new Set(articles.map((a) => a.id));
  let cachedMediaBytes = 0;
  let orphanBlobs = 0;
  for (const b of blobs) {
    cachedMediaBytes += binaryByteLength(b.data);
    if (!articleIds.has(b.articleId)) orphanBlobs += 1;
  }

  const referencedShas = collectReferencedObjectShas([
    ...(articles as unknown as Row[]),
    ...(summaries as unknown as Row[]),
    ...(blobs as unknown as Row[]),
    ...(lessonAssets as unknown as Row[])
  ]);
  let orphanObjects = 0;
  for (const o of objects) {
    cachedMediaBytes += binaryByteLength(o.blob);
    if (!referencedShas.has(o.sha256)) orphanObjects += 1;
  }

  const orphanSummaries = summaries.filter((s) => !articleIds.has(s.id)).length;
  const orphanPages = pages.filter((p) => !articleIds.has(p.articleId)).length;

  return {
    cachedArticleCount: articles.length,
    cachedBlobCount: blobs.length,
    cachedObjectCount: objects.length,
    cachedMediaBytes,
    lightweightWordCount: wordsCount,
    lightweightNoteCount: notesCount,
    lightweightInquiryCount: inquiriesCount,
    lightweightCourseCount: coursesCount,
    orphanRecordCount: orphanSummaries + orphanBlobs + orphanPages + orphanObjects,
    pendingRealtimePushCount: dirtyRealtimeMap.size
  };
}

/**
 * Scan and remove orphan heavy records (summaries/blobs/pages/objects whose parent article
 * was evicted or partially interrupted). Never deletes PC data or Tier 1 learning records.
 */
export async function repairAndroidLocalCache(): Promise<CompanionDataHealthReport> {
  return serialCompanionJob(async () => {
    const [articles, summaries, blobs, pages, objects, lessonAssets] = await Promise.all([
      db.articles.toArray(),
      db.articleSummaries.toArray(),
      db.materialBlobs.toArray(),
      db.materialPages.toArray(),
      db.objects.toArray(),
      db.lessonAssets.toArray()
    ]);
    const articleIds = new Set(articles.map((a) => a.id));
    const orphanSummaryIds = summaries.filter((s) => !articleIds.has(s.id)).map((s) => s.id);
    const orphanBlobRows = blobs.filter((b) => !articleIds.has(b.articleId));
    const orphanPageKeys = pages
      .filter((p) => !articleIds.has(p.articleId))
      .map((p) => [p.articleId, p.page] as [string, number]);

    const survivingSummaries = summaries.filter((s) => articleIds.has(s.id));
    const survivingBlobs = blobs.filter((b) => articleIds.has(b.articleId));
    const referencedShas = collectReferencedObjectShas([
      ...(articles as unknown as Row[]),
      ...(survivingSummaries as unknown as Row[]),
      ...(survivingBlobs as unknown as Row[]),
      ...(lessonAssets as unknown as Row[])
    ]);
    const orphanObjectRows = objects.filter((o) => !referencedShas.has(o.sha256));

    let reclaimedBytes = 0;
    for (const b of orphanBlobRows) reclaimedBytes += binaryByteLength(b.data);
    for (const o of orphanObjectRows) reclaimedBytes += binaryByteLength(o.blob);

    if (
      orphanSummaryIds.length ||
      orphanBlobRows.length ||
      orphanPageKeys.length ||
      orphanObjectRows.length
    ) {
      await db.transaction(
        'rw',
        [db.articleSummaries, db.materialBlobs, db.materialPages, db.objects],
        async (tx) => {
          mute(tx);
          if (orphanSummaryIds.length) await db.articleSummaries.bulkDelete(orphanSummaryIds);
          if (orphanBlobRows.length) await db.materialBlobs.bulkDelete(orphanBlobRows.map((b) => b.articleId));
          if (orphanPageKeys.length) await db.materialPages.bulkDelete(orphanPageKeys);
          if (orphanObjectRows.length) await db.objects.bulkDelete(orphanObjectRows.map((o) => o.sha256));
        }
      );
      (await import('../backup')).emitAllDataSignals();
    }

    return {
      removedOrphanSummaries: orphanSummaryIds.length,
      removedOrphanBlobs: orphanBlobRows.length,
      removedOrphanPages: orphanPageKeys.length,
      removedOrphanObjects: orphanObjectRows.length,
      reclaimedBytes
    };
  });
}

/**
 * Remove a locally cached article & its binary blob on mobile/tablet to reclaim storage.
 * Uses mute(tx) so it NEVER deletes the original file on PC, and preserves all Tier 1
 * learning assets (words, captures, inquiries, reading stats).
 */
export async function evictLocalArticleCache(articleId: string): Promise<void> {
  await serialCompanionJob(async () => {
    await db.transaction(
      'rw',
      [db.articles, db.articleSummaries, db.materialBlobs, db.materialPages],
      async (tx) => {
        mute(tx);
        await db.articles.delete(articleId);
        await db.articleSummaries.delete(articleId);
        await db.materialBlobs.delete(articleId);
        await db.materialPages.where('articleId').equals(articleId).delete();
      }
    );
    (await import('../backup')).emitAllDataSignals();
  });
  // Clean up any objects exclusively referenced by the evicted article
  await repairAndroidLocalCache();
}

/**
 * Clear ALL locally cached heavy documents/PDF blobs on Android to free storage instantly.
 * Preserves 100% of Tier 1 lightweight learning data and never touches PC originals.
 */
export async function evictAllLocalArticleCaches(): Promise<{ evictedArticles: number; reclaimedBytes: number }> {
  return serialCompanionJob(async () => {
    const [articles, blobs, objects, lessonAssets] = await Promise.all([
      db.articles.toArray(),
      db.materialBlobs.toArray(),
      db.objects.toArray(),
      db.lessonAssets.toArray()
    ]);
    const lessonShas = collectReferencedObjectShas(lessonAssets as unknown as Row[]);
    const removableObjects = objects.filter((o) => !lessonShas.has(o.sha256));
    let reclaimedBytes = 0;
    for (const b of blobs) reclaimedBytes += binaryByteLength(b.data);
    for (const o of removableObjects) reclaimedBytes += binaryByteLength(o.blob);

    await db.transaction(
      'rw',
      [db.articles, db.articleSummaries, db.materialBlobs, db.materialPages, db.objects],
      async (tx) => {
        mute(tx);
        await db.articles.clear();
        await db.articleSummaries.clear();
        await db.materialBlobs.clear();
        await db.materialPages.clear();
        if (removableObjects.length) {
          await db.objects.bulkDelete(removableObjects.map((o) => o.sha256));
        }
      }
    );
    (await import('../backup')).emitAllDataSignals();
    return { evictedArticles: articles.length, reclaimedBytes };
  });
}

/**
 * Selective sync: ONLY pulls manually checked articleIds (+ their binaries when enabled) and
 * optionally runs Tier 1 lightweight bidirectional sync without flooding storage.
 */
export async function syncSelectedFromCompanion(
  options: CompanionSelectiveSyncOptions
): Promise<CompanionSyncSummary> {
  return serialCompanionJob(async () => {
    publishRealtimeState({ status: 'syncing', lastError: null });
    try {
      const ping = await refreshCompanionConnection({ allowRestart: true });
      const cfg = getCompanionConfig();
      if (!cfg || !ping) {
        publishRealtimeState({ status: 'offline' });
        throw new Error('暂时无法连接电脑端，请检查局域网、USB 或内置 P2P 跨网段连接');
      }

      const articleIds = [...new Set(options.articleIds.map((id) => id.trim()).filter(Boolean))];
      const syncLearningData = options.syncLearningData ?? true;
      const downloadBinaries = options.downloadBinaries ?? true;
      const report = options.onProgress;

      let pushedTables = 0;
      let pushedRows = 0;
      let pulledRows = 0;
      let dirty = false;

      // 1. Optional Tier 1 lightweight bidirectional sync
      if (syncLearningData) {
        const lw = await runLightweightSyncInner(cfg, ping, report);
        pushedTables += lw.pushedTables;
        pushedRows += lw.pushedRows;
        pulledRows += lw.pulledRows;
      }

      // 2. Pull ONLY the explicitly checked Tier 2 articles and their attachments
      if (articleIds.length > 0) {
        report?.({
          stage: 'articles',
          done: 0,
          total: articleIds.length,
          label: `正在拉取已勾选的 ${articleIds.length} 份资料…`
        });
        const bundle = await api<{
          articles: Row[];
          articleSummaries: Row[];
          materialBlobs: Row[];
          materialPages: Row[];
          objects: Row[];
        }>('/companion/pull-selected', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ articleIds })
        });

        const resolvedBlobs: Row[] = [];
        const blobTotal = bundle.materialBlobs.length + bundle.objects.length;
        let blobDone = 0;
        let totalTransferredBytes = 0;
        const transferStartedAt = Date.now();

        const formatMb = (b: number) => `${(b / (1024 * 1024)).toFixed(1)} MB`;
        const formatSpeed = (bps: number) =>
          bps >= 1024 * 1024
            ? `${(bps / (1024 * 1024)).toFixed(2)} MB/s`
            : `${Math.max(1, Math.round(bps / 1024))} KB/s`;

        for (const mat of bundle.materialBlobs) {
          const ref = mat.data as { $blob?: string } | undefined;
          if (downloadBinaries && ref?.$blob) {
            const existing = (await db.materialBlobs.get(String(mat.articleId))) as Row | undefined;
            let reuseLocal = false;
            if (existing?.data instanceof ArrayBuffer || existing?.data instanceof Blob) {
              if ((await digest(existing.data as ArrayBuffer | Blob)) === ref.$blob) {
                resolvedBlobs.push({ ...mat, data: existing.data });
                reuseLocal = true;
              }
            }
            if (!reuseLocal) {
              report?.({
                stage: 'binaries',
                done: blobDone,
                total: Math.max(1, blobTotal),
                label: `正在连接并传输原件 (${blobDone + 1}/${blobTotal})…`
              });
              const bytes = await download(ref.$blob, {
                onProgress: (p) => {
                  const pct = p.totalBytes > 0 ? Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100)) : 0;
                  const sizePart =
                    p.totalBytes > 0 ? `${formatMb(p.loadedBytes)} / ${formatMb(p.totalBytes)} (${pct}%)` : formatMb(p.loadedBytes);
                  report?.({
                    stage: 'binaries',
                    done: blobDone,
                    total: Math.max(1, blobTotal),
                    loadedBytes: p.loadedBytes,
                    totalBytes: p.totalBytes,
                    speedBytesPerSec: p.speedBytesPerSec,
                    label: `传输原件 ${sizePart} · ${formatSpeed(p.speedBytesPerSec)}`
                  });
                }
              });
              totalTransferredBytes += bytes.byteLength;
              resolvedBlobs.push({ ...mat, data: storeBinary(bytes) });
            }
          } else {
            resolvedBlobs.push(mat);
          }
          blobDone += 1;
        }

        const resolvedObjects: Row[] = [];
        for (const obj of bundle.objects) {
          const ref = obj.blob as { $blob?: string } | undefined;
          if (downloadBinaries && ref?.$blob) {
            const existing = (await db.objects.get(String(obj.sha256))) as Row | undefined;
            if (existing?.blob instanceof ArrayBuffer || existing?.blob instanceof Blob) {
              resolvedObjects.push({ ...obj, blob: existing.blob });
            } else {
              report?.({
                stage: 'binaries',
                done: blobDone,
                total: Math.max(1, blobTotal),
                label: `正在传输附件 (${blobDone + 1}/${blobTotal})…`
              });
              const bytes = await download(ref.$blob, {
                onProgress: (p) => {
                  const pct = p.totalBytes > 0 ? Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100)) : 0;
                  const sizePart =
                    p.totalBytes > 0 ? `${formatMb(p.loadedBytes)} / ${formatMb(p.totalBytes)} (${pct}%)` : formatMb(p.loadedBytes);
                  report?.({
                    stage: 'binaries',
                    done: blobDone,
                    total: Math.max(1, blobTotal),
                    loadedBytes: p.loadedBytes,
                    totalBytes: p.totalBytes,
                    speedBytesPerSec: p.speedBytesPerSec,
                    label: `传输附件 ${sizePart} · ${formatSpeed(p.speedBytesPerSec)}`
                  });
                }
              });
              totalTransferredBytes += bytes.byteLength;
              resolvedObjects.push({ ...obj, blob: storeBinary(bytes) });
            }
          } else {
            resolvedObjects.push(obj);
          }
          blobDone += 1;
        }
        const transferDurationMs = Math.max(1, Date.now() - transferStartedAt);

        await db.transaction(
          'rw',
          [db.articles, db.articleSummaries, db.materialBlobs, db.materialPages, db.objects],
          async (tx) => {
            mute(tx);
            if (bundle.articles.length) await db.articles.bulkPut(bundle.articles as never[]);
            if (bundle.articleSummaries.length) await db.articleSummaries.bulkPut(bundle.articleSummaries as never[]);
            if (resolvedBlobs.length) await db.materialBlobs.bulkPut(resolvedBlobs as never[]);
            if (bundle.materialPages.length) await db.materialPages.bulkPut(bundle.materialPages as never[]);
            if (resolvedObjects.length) await db.objects.bulkPut(resolvedObjects as never[]);
          }
        );

        const addedCount =
          bundle.articles.length +
          bundle.articleSummaries.length +
          resolvedBlobs.length +
          bundle.materialPages.length +
          resolvedObjects.length;
        if (addedCount > 0) {
          dirty = true;
          pulledRows += addedCount;
        }
        report?.({
          stage: 'done',
          done: articleIds.length,
          total: articleIds.length,
          loadedBytes: totalTransferredBytes,
          totalBytes: totalTransferredBytes,
          speedBytesPerSec: totalTransferredBytes > 0 ? (totalTransferredBytes * 1000) / transferDurationMs : 0,
          label: '已同步所选资料'
        });

        if (dirty) {
          (await import('../backup')).emitAllDataSignals();
        }

        const syncedAt = Date.now();
        const latest = getCompanionConfig();
        if (latest) {
          saveCompanionConfig({ ...latest, lastSyncAt: syncedAt });
        }

        publishRealtimeState({
          status: 'idle',
          lastSyncAt: syncedAt,
          lastEndpoint: ping.endpoint,
          pendingChanges: dirtyRealtimeMap.size,
          lastError: null
        });

        return {
          pushedTables,
          pushedRows,
          pulledRows,
          endpoint: ping.endpoint,
          syncedAt,
          ...(totalTransferredBytes > 0
            ? {
                transferredBytes: totalTransferredBytes,
                transferDurationMs,
                avgSpeedBytesPerSec: (totalTransferredBytes * 1000) / transferDurationMs
              }
            : {})
        };
      }

      if (dirty) {
        (await import('../backup')).emitAllDataSignals();
      }

      const syncedAt = Date.now();
      const latest = getCompanionConfig();
      if (latest) {
        saveCompanionConfig({ ...latest, lastSyncAt: syncedAt });
      }

      publishRealtimeState({
        status: 'idle',
        lastSyncAt: syncedAt,
        lastEndpoint: ping.endpoint,
        pendingChanges: dirtyRealtimeMap.size,
        lastError: null
      });

      return {
        pushedTables,
        pushedRows,
        pulledRows,
        endpoint: ping.endpoint,
        syncedAt
      };
    } catch (err) {
      publishRealtimeState({
        status: 'error',
        lastError: err instanceof Error ? err.message : '同步失败'
      });
      throw err;
    }
  });
}

/**
 * Import a local file (PDF / DOCX / PPTX / MD / TXT / image) into the tablet shelf and immediately
 * push ONLY that file's metadata and SHA-256 deduplicated binary bytes to the paired PC.
 */
export async function sendFileToCompanion(file: File): Promise<{
  articleId: string;
  title: string;
  synced: CompanionSyncSummary;
}> {
  if (!getCompanionConfig()) {
    throw new Error('尚未配对电脑端，请先配对后再传文件');
  }
  // Parse & save locally first so the user never loses the file and we don't hold the sync lock while parsing
  const { importFile } = await import('../import');
  const imported = await importFile(file, { readingNamespace: 'reading' });

  return serialCompanionJob(async () => {
    const ping = await refreshCompanionConnection();
    const cfg = getCompanionConfig();
    if (!cfg || !ping) {
      throw new Error('暂时无法连接电脑端，文件已保存在本地书架；请点击「测速切换」恢复连接后重试');
    }

    let pushedRows = 0;
    const now = Math.max(0, Math.round(Date.now() + cfg.clockOffsetMs));
    const pushOne = async (tbl: string, row: Row | undefined) => {
      if (!row) return;
      const prepared = await upload(tbl, row);
      await api<{ written: number }>('/tables/' + tbl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: [{ record: prepared, changedAt: now }] })
      });
      pushedRows += 1;
    };

    const artRow = (await db.articles.get(imported.id)) as unknown as Row | undefined;
    const sumRow = (await db.articleSummaries.get(imported.id)) as unknown as Row | undefined;
    const matRow = (await db.materialBlobs.get(imported.id)) as unknown as Row | undefined;
    const pages = (await db.materialPages.where('articleId').equals(imported.id).toArray()) as unknown as Row[];

    if (matRow) await pushOne('materialBlobs', matRow);
    if (artRow) await pushOne('articles', artRow);
    if (sumRow) await pushOne('articleSummaries', sumRow);
    if (pages.length) {
      await api<{ written: number }>('/tables/materialPages', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: pages.map((p) => ({ record: p, changedAt: now })) })
      });
      pushedRows += pages.length;
    }

    const syncedAt = Date.now();
    const latest = getCompanionConfig();
    if (latest) saveCompanionConfig({ ...latest, lastSyncAt: syncedAt });

    return {
      articleId: imported.id,
      title: imported.title,
      synced: {
        pushedTables: pushedRows > 0 ? 1 : 0,
        pushedRows,
        pulledRows: 0,
        endpoint: ping.endpoint,
        syncedAt
      }
    };
  });
}

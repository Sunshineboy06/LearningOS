/**
 * 电脑伴侣能力握手（Android v2 Stage 5 · 泳道 C1）
 *
 * 已配对电脑伴侣后查询 `GET /api/v1/companion/capabilities`，拿到电脑端已就绪的
 * AI 对话 / 转写 / 口语代评 / 书架热更能力；带 15s 内存缓存，避免每次提问重复握手。
 */

import type { CompanionClientConfig } from '../../lib';

export const COMPANION_CAPABILITIES_PATH = '/api/v1/companion/capabilities';
export const COMPANION_CAPABILITIES_TTL_MS = 15_000;
const DEFAULT_TIMEOUT_MS = 8_000;

export interface CompanionCapabilities {
  ok: boolean;
  aiChat: boolean;
  aiLabel: string;
  gatewayOnline: boolean;
  asr: boolean;
  pronunciation: boolean;
  otaBundle: boolean;
  /** Desktop supports receiving delegated tasks executed on the paired computer. */
  desktopTasks: boolean;
}

export interface CompanionCapabilitiesRequest {
  url: string;
  init: RequestInit;
}

export interface FetchCompanionCapabilitiesOptions {
  config?: CompanionClientConfig | null;
  /** 忽略 15s 缓存强制重新握手 */
  force?: boolean;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  now?: number;
  timeoutMs?: number;
}

interface CacheEntry {
  key: string;
  value: CompanionCapabilities;
  at: number;
}

let cache: CacheEntry | null = null;

export function clearCompanionCapabilitiesCache(): void {
  cache = null;
}

export function getCachedCompanionCapabilities(
  config?: CompanionClientConfig | null,
  now = Date.now()
): CompanionCapabilities | null {
  if (!cache || now - cache.at >= COMPANION_CAPABILITIES_TTL_MS) return null;
  if (config) {
    const baseUrl = selectCompanionBaseUrl(config);
    if (!baseUrl) return null;
    const key = `${baseUrl}${COMPANION_CAPABILITIES_PATH}|${config.deviceId}`;
    if (cache.key !== key) return null;
  }
  return { ...cache.value };
}

export function selectCompanionBaseUrl(
  config: CompanionClientConfig | null | undefined
): string | null {
  if (!config || !config.deviceToken) return null;
  if (config.activeEndpoint?.url) return config.activeEndpoint.url.replace(/\/+$/, '');
  const endpoints = Array.isArray(config.endpoints) ? config.endpoints : [];
  const fallback = endpoints.find((endpoint) => Boolean(endpoint?.url));
  return fallback ? fallback.url.replace(/\/+$/, '') : null;
}

export function buildCompanionCapabilitiesRequest(
  config: CompanionClientConfig | null | undefined,
  signal?: AbortSignal
): CompanionCapabilitiesRequest | null {
  const baseUrl = selectCompanionBaseUrl(config);
  if (!baseUrl || !config) return null;
  return {
    url: `${baseUrl}${COMPANION_CAPABILITIES_PATH}`,
    init: {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${config.deviceToken}`,
        'X-LO-Device-Id': config.deviceId
      },
      signal
    }
  };
}

function normalizeCapabilities(raw: unknown): CompanionCapabilities {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    ok: rec.ok !== false,
    aiChat: rec.aiChat === true,
    aiLabel: typeof rec.aiLabel === 'string' ? rec.aiLabel : '',
    gatewayOnline: rec.gatewayOnline === true,
    asr: rec.asr === true,
    pronunciation: rec.pronunciation === true,
    otaBundle: rec.otaBundle === true,
    desktopTasks: rec.desktopTasks === true
  };
}

export async function fetchCompanionCapabilities(
  opts: FetchCompanionCapabilitiesOptions = {}
): Promise<CompanionCapabilities | null> {
  const config = opts.config ?? null;
  const request = buildCompanionCapabilitiesRequest(config);
  if (!request || !config) return null;

  const now = opts.now ?? Date.now();
  const cacheKey = `${selectCompanionBaseUrl(config)}${COMPANION_CAPABILITIES_PATH}|${config.deviceId}`;
  if (
    !opts.force &&
    cache &&
    cache.key === cacheKey &&
    now - cache.at < COMPANION_CAPABILITIES_TTL_MS
  ) {
    return { ...cache.value };
  }

  const doFetch =
    opts.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onExternalAbort: (() => void) | undefined;
  if (controller) {
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (timeoutMs > 0) timer = setTimeout(() => controller.abort(), timeoutMs);
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else {
        onExternalAbort = () => controller.abort();
        opts.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
  }

  try {
    const response = await doFetch(request.url, {
      ...request.init,
      signal: controller?.signal ?? opts.signal
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as unknown;
    const value = normalizeCapabilities(payload);
    cache = { key: cacheKey, value, at: now };
    return { ...value };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    if (onExternalAbort) opts.signal?.removeEventListener('abort', onExternalAbort);
  }
}

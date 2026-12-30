/**
 * 将移动端 WebView 中发往电脑伴侣的局域网 HTTP 请求透明桥接到原生 `window.__LO_LAN__`
 * （`CompanionFetch.kt` + `https://appassets.androidplatform.net/__companion/<id>`）：
 * - 保持 WebView 严格 MIXED_CONTENT_NEVER_ALLOW 与 HTTPS 主源隔离；
 * - 仅拦截 `http://<私网 IP / 127.0.0.1 / localhost / 100.64-127.*>[:port]/api/v1/...`；
 * - 支持大文件分块 Base64 上传、3 并发 Range 流式下载与 AbortSignal 取消清理；
 * - 对原生通道拒绝、HTTP 502、AbortError 给出可诊断的中文排查指引；
 * - 提供配对串自动识别 / 端口校验与配对失败排查信息。
 */

interface RawCompanionLanBridge {
  prepare: (url: string, method: string, headersJson: string) => string;
  chunk: (id: string, base64Chunk: string) => boolean;
  cancel: (id: string) => void;
}

import type { CompanionDiscoveryItem } from './types';

declare global {
  interface Window {
    __LO_LAN__?: RawCompanionLanBridge;
    __LO_LAN_FETCH_INSTALLED__?: boolean;
  }
}

const COMPANION_PROXY_PREFIX = '/__companion/';
const UPLOAD_CHUNK_BYTES = 192 * 1024; // 192 KB (divisible by 3 for clean Base64)
export const DEFAULT_COMPANION_PORT = 5202;

export function isPrivateCompanionHost(host: string): boolean {
  const lower = host.toLowerCase();
  if (lower === 'localhost') return true;
  const parts = lower.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function normalizeCompanionRequestUrl(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, typeof location !== 'undefined' ? location.href : 'https://appassets.androidplatform.net/');
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:') return null;
  if (!isPrivateCompanionHost(parsed.hostname)) return null;
  if (!parsed.pathname.startsWith('/api/v1/')) return null;
  if (parsed.hostname.toLowerCase() === 'localhost') {
    parsed.hostname = '127.0.0.1';
  }
  return parsed.toString();
}

export function sanitizeCompanionDiscoveryItems(raw: unknown): CompanionDiscoveryItem[] {
  if (!Array.isArray(raw)) return [];
  const items: CompanionDiscoveryItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const urlText = typeof record.url === 'string' ? record.url.trim() : '';
    if (!urlText) continue;
    let parsed: URL;
    try {
      parsed = new URL(urlText);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'http:' || parsed.username || parsed.password || parsed.search || parsed.hash) continue;
    if (parsed.pathname !== '/' || !parsed.port) continue;
    if (!isPrivateCompanionHost(parsed.hostname)) continue;
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
    const serverId = typeof record.serverId === 'string' ? record.serverId.trim().slice(0, 64) : '';
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(serverId)) continue;
    const key = `${serverId}|${parsed.origin}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const rawName = typeof record.serverName === 'string' ? record.serverName.trim() : '';
    items.push({
      serverId,
      serverName: (rawName || 'Learning OS 电脑端').slice(0, 80),
      url: parsed.origin,
      ...(typeof record.address === 'string' && isPrivateCompanionHost(record.address)
        ? { address: record.address }
        : {}),
      port
    });
  }
  return items;
}

// ---------------------------------------------------------------------------
// Companion transport diagnostics
// ---------------------------------------------------------------------------

export type CompanionTransportErrorCode =
  | 'COMPANION_PREPARE_REJECTED'
  | 'COMPANION_UNREACHABLE'
  | 'COMPANION_TIMEOUT';

export type CompanionFailureKind = 'prepare-rejected' | 'http-502' | 'abort';

export interface CompanionFailureDescription {
  code: CompanionTransportErrorCode;
  message: string;
  hints: string[];
}

export class CompanionDiagnosticError extends Error {
  readonly code: CompanionTransportErrorCode;
  readonly url: string;
  readonly status?: number;
  readonly hints: readonly string[];

  constructor(init: {
    code: CompanionTransportErrorCode;
    url: string;
    message: string;
    hints: readonly string[];
    status?: number;
    cause?: unknown;
  }) {
    super(init.message);
    this.name = 'CompanionDiagnosticError';
    this.code = init.code;
    this.url = init.url;
    this.hints = init.hints;
    if (init.status !== undefined) this.status = init.status;
    if (init.cause !== undefined) (this as Error & { cause?: unknown }).cause = init.cause;
  }
}

function uniqueStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const v = value.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function isLoopbackCompanionHost(host: string): boolean {
  const lower = host.toLowerCase().replace(/^\[|\]$/g, '');
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1';
}

function describeCompanionUrl(url: string): { host: string; port: number; path: string; isLoopback: boolean } {
  try {
    const parsed = new URL(url);
    const explicitPort = parsed.port ? Number(parsed.port) : 0;
    const port = explicitPort > 0 ? explicitPort : DEFAULT_COMPANION_PORT;
    return {
      host: parsed.hostname.toLowerCase(),
      port,
      path: parsed.pathname || '/',
      isLoopback: isLoopbackCompanionHost(parsed.hostname)
    };
  } catch {
    return { host: '', port: DEFAULT_COMPANION_PORT, path: '', isLoopback: false };
  }
}

export function describeCompanionFailure(kind: CompanionFailureKind, rawUrl: string): CompanionFailureDescription {
  const info = describeCompanionUrl(rawUrl);
  const reversePort = info.port || DEFAULT_COMPANION_PORT;
  const reverseCmd = `adb reverse tcp:${reversePort} tcp:${reversePort}`;
  const isPairPath = info.path.includes('/pair/complete');

  const hints: string[] = [
    '确认电脑端 Learning OS 正在运行，且「设置 › 数据 › 局域网伴侣」开关已开启'
  ];
  if (info.isLoopback) {
    hints.push(
      `USB 直连请在电脑端执行 ${reverseCmd}（或运行 node scripts/android-dev.mjs reverse），并确认 USB 调试已授权`
    );
  } else {
    hints.push(
      '确认手机与电脑连接同一 Wi-Fi 且在同一网段；校园网/宿舍网常存在跨网段隔离，可改插 USB 并执行 adb reverse tcp:5202 tcp:5202，或开电脑热点 / 开启电脑端内置 P2P 跨网段'
    );
    hints.push(
      '如需改用 USB 直连：在电脑端执行 adb reverse tcp:5202 tcp:5202，地址填写 127.0.0.1:5202'
    );
  }
  if (isPairPath) {
    hints.push('6 位配对码有效期很短：若提示 6 位配对码已过期或核对不一致，请在电脑端「局域网伴侣」重新生成后再试');
  }

  const lead =
    kind === 'abort'
      ? `连接电脑伴侣超时（${rawUrl}）`
      : kind === 'http-502'
        ? `连接电脑伴侣失败（${rawUrl}，HTTP 502 / 连接被拒或超时）`
        : `伴侣原生通道无法初始化请求（${rawUrl}）`;

  let primary: string;
  if (info.isLoopback) {
    primary =
      kind === 'abort'
        ? `请确认已在电脑端执行 ${reverseCmd}、USB 调试已授权，且电脑端「局域网伴侣」开关已开启`
        : `USB 直连未打通：请在电脑端执行 ${reverseCmd}，并确认电脑端 Learning OS 与「局域网伴侣」开关已开启`;
  } else if (kind === 'prepare-rejected') {
    primary =
      '地址未被电脑伴侣通道接受：请填写电脑局域网私网地址（如 192.168.1.8:5202，勿填公网地址）且确认电脑端「局域网伴侣」开关已开启；若手机与电脑跨网段隔离，请改插 USB 并在电脑端执行 adb reverse tcp:5202 tcp:5202（地址填 127.0.0.1:5202）';
  } else {
    primary =
      '电脑端「局域网伴侣」开关可能未开启或电脑端未启动；若两台设备被 Wi-Fi 跨网段隔离，请改插 USB 执行 adb reverse tcp:5202 tcp:5202，或开启电脑端内置 P2P 跨网段';
  }

  if (isPairPath && kind !== 'prepare-rejected') {
    primary += '；若地址可通仍失败，6 位配对码可能已过期，请在电脑端重新生成';
  }

  const code: CompanionTransportErrorCode =
    kind === 'abort'
      ? 'COMPANION_TIMEOUT'
      : kind === 'http-502'
        ? 'COMPANION_UNREACHABLE'
        : 'COMPANION_PREPARE_REJECTED';

  return {
    code,
    message: `${lead}：${primary}`,
    hints: uniqueStrings(hints)
  };
}

function buildCompanionFailureError(
  kind: CompanionFailureKind,
  url: string,
  cause?: unknown
): CompanionDiagnosticError {
  const desc = describeCompanionFailure(kind, url);
  return new CompanionDiagnosticError({
    ...desc,
    url,
    status: kind === 'http-502' ? 502 : undefined,
    cause
  });
}

function isAbortLikeError(error: unknown): boolean {
  if (!error) return false;
  if (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  if (error instanceof Error) {
    if (error.name === 'AbortError') return true;
    if (/aborted|abort/i.test(error.message)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Pairing input inspection & failure diagnostics
// ---------------------------------------------------------------------------

export interface CompanionEndpointInspection {
  kind: 'lan' | 'vpn' | 'p2p';
  url: string;
  host: string;
  port: number;
  explicitPort: boolean;
  portWarning: string;
}

export interface CompanionPairInputInspection {
  kind: 'empty' | 'pair-json' | 'pair-uri' | 'address' | 'invalid';
  recognized: boolean;
  pin: string;
  pinValid: boolean;
  endpoints: CompanionEndpointInspection[];
  attemptedUrls: string[];
  normalizedInput: string;
  expired: boolean;
  portWarning: string;
  error: string;
  hints: string[];
}

export interface CompanionPairFailureDiagnostics {
  code: string;
  rawError: string;
  attemptedUrls: string[];
  hints: string[];
  expired: boolean;
}

interface ParsedCompanionAddress {
  ok: boolean;
  url: string;
  host: string;
  port: number;
  explicitPort: boolean;
  isLoopback: boolean;
  portWarning: string;
  autoPortHint: string;
  error: string;
}

function failCompanionAddress(error: string): ParsedCompanionAddress {
  return {
    ok: false,
    url: '',
    host: '',
    port: DEFAULT_COMPANION_PORT,
    explicitPort: false,
    isLoopback: false,
    portWarning: '',
    autoPortHint: '',
    error
  };
}

function parseCompanionAddress(raw: string): ParsedCompanionAddress {
  const trimmed = raw.trim();
  if (!trimmed) return failCompanionAddress('请输入电脑地址或粘贴配对串');
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  if (hasScheme && !/^https?:\/\//i.test(trimmed)) {
    return failCompanionAddress('仅支持 http 或 https 地址，例如 192.168.1.8:5202 或 127.0.0.1:5202');
  }
  const withScheme = hasScheme ? trimmed : `http://${trimmed}`;
  const afterScheme = withScheme.replace(/^https?:\/\//i, '');
  const authority = afterScheme.split(/[/?#]/)[0] ?? '';
  if (!authority) {
    return failCompanionAddress('电脑地址格式无效，例如 192.168.1.8:5202 或 127.0.0.1:5202');
  }

  let explicitPort = '';
  if (authority.startsWith('[')) {
    const bracketEnd = authority.lastIndexOf(']');
    if (bracketEnd >= 0 && authority[bracketEnd + 1] === ':') {
      explicitPort = authority.slice(bracketEnd + 2);
    }
  } else {
    const colon = authority.lastIndexOf(':');
    if (colon >= 0) explicitPort = authority.slice(colon + 1);
  }
  if (explicitPort && !/^\d+$/.test(explicitPort)) {
    return failCompanionAddress('电脑地址端口格式无效，请填写 1–65535 的端口号（电脑伴侣默认端口 5202）');
  }
  if (explicitPort) {
    const n = Number(explicitPort);
    if (n < 1 || n > 65535) {
      return failCompanionAddress(
        `电脑地址端口 ${explicitPort} 超出范围，请填写 1–65535 的端口号（电脑伴侣默认端口 5202）`
      );
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return failCompanionAddress('电脑地址格式无效，例如 192.168.1.8:5202 或 127.0.0.1:5202');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return failCompanionAddress('仅支持 http 或 https 地址');
  }
  if (!parsed.hostname) {
    return failCompanionAddress('电脑地址缺少主机名');
  }

  const isHttp = parsed.protocol === 'http:';
  if (isHttp && !explicitPort) {
    parsed.port = String(DEFAULT_COMPANION_PORT);
  }
  const port = explicitPort ? Number(explicitPort) : isHttp ? DEFAULT_COMPANION_PORT : 443;
  const portWarning =
    port !== DEFAULT_COMPANION_PORT
      ? `检测到端口 ${port}（电脑伴侣默认端口为 ${DEFAULT_COMPANION_PORT}），请确认电脑端设置一致`
      : '';
  const autoPortHint =
    isHttp && !explicitPort
      ? `未填写端口，已自动补全电脑伴侣默认端口 ${DEFAULT_COMPANION_PORT}`
      : '';
  return {
    ok: true,
    url: parsed.origin,
    host: parsed.hostname,
    port,
    explicitPort: Boolean(explicitPort),
    isLoopback: isLoopbackCompanionHost(parsed.hostname),
    portWarning,
    autoPortHint,
    error: ''
  };
}

function isVpnCompanionHost(host: string): boolean {
  return /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host);
}

function emptyPairInspection(overrides: Partial<CompanionPairInputInspection> = {}): CompanionPairInputInspection {
  return {
    kind: 'empty',
    recognized: false,
    pin: '',
    pinValid: false,
    endpoints: [],
    attemptedUrls: [],
    normalizedInput: '',
    expired: false,
    portWarning: '',
    error: '',
    hints: [],
    ...overrides
  };
}

function inspectPairingPayload(
  obj: Record<string, unknown>,
  kind: 'pair-json' | 'pair-uri',
  opts?: { now?: number }
): CompanionPairInputInspection {
  const now = opts?.now ?? Date.now();
  const rawPin = obj.pin;
  const pin = typeof rawPin === 'string' || typeof rawPin === 'number' ? String(rawPin).trim() : '';
  const pinValid = /^\d{6}$/.test(pin);
  const expiresAt = Number(obj.expiresAt ?? 0);
  const expired = Number.isFinite(expiresAt) && expiresAt > 0 && now >= expiresAt;

  const rawEndpoints = Array.isArray(obj.endpoints) ? obj.endpoints : [];
  const endpoints: CompanionEndpointInspection[] = [];
  const normalizedEndpoints: Array<{ kind: 'lan' | 'vpn' | 'p2p'; url: string }> = [];
  const errors: string[] = [];
  const portWarnings: string[] = [];
  const hints: string[] = [];

  for (const item of rawEndpoints) {
    if (!item || typeof item !== 'object') continue;
    const ep = item as { kind?: unknown; url?: unknown };
    if (typeof ep.url !== 'string' || !ep.url.trim()) continue;
    const parsed = parseCompanionAddress(ep.url);
    if (!parsed.ok) {
      errors.push(parsed.error);
      continue;
    }
    const epKind: 'lan' | 'vpn' | 'p2p' = ep.kind === 'vpn' || ep.kind === 'p2p' ? ep.kind : 'lan';
    endpoints.push({
      kind: epKind,
      url: parsed.url,
      host: parsed.host,
      port: parsed.port,
      explicitPort: parsed.explicitPort,
      portWarning: parsed.portWarning
    });
    normalizedEndpoints.push({ kind: epKind, url: parsed.url });
    if (parsed.portWarning) portWarnings.push(parsed.portWarning);
    if (parsed.autoPortHint) hints.push(parsed.autoPortHint);
    if (parsed.isLoopback) {
      hints.push(
        `USB 直连需先在电脑端执行 adb reverse tcp:${parsed.port} tcp:${parsed.port}，并确认 USB 调试已授权`
      );
    }
  }

  if (rawEndpoints.length === 0 || endpoints.length === 0) {
    errors.push('配对串缺少可用的电脑地址，请在电脑端重新复制配对串');
  }
  if (!pinValid) {
    errors.push('配对串中的 6 位配对码格式不正确，请在电脑端重新生成配对串');
  }
  if (expired) {
    errors.unshift('配对串已过期：6 位配对码已失效，请在电脑端「局域网伴侣」重新生成后再试');
  }

  const normalizedInput = errors.length
    ? ''
    : JSON.stringify({ ...obj, endpoints: normalizedEndpoints });

  return {
    kind,
    recognized: true,
    pin,
    pinValid,
    endpoints,
    attemptedUrls: endpoints.map((e) => e.url),
    normalizedInput,
    expired,
    portWarning: portWarnings[0] ?? '',
    error: errors[0] ?? '',
    hints: uniqueStrings(hints)
  };
}

export function inspectCompanionPairingInput(
  rawOrUrl: string,
  opts?: { pin?: string; requirePin?: boolean; now?: number }
): CompanionPairInputInspection {
  const trimmed = String(rawOrUrl ?? '').trim();
  if (!trimmed) return emptyPairInspection();

  if (trimmed.startsWith('lo-pair://') || trimmed.startsWith('{')) {
    const kind: 'pair-json' | 'pair-uri' = trimmed.startsWith('lo-pair://') ? 'pair-uri' : 'pair-json';
    let jsonCandidate = trimmed;
    if (kind === 'pair-uri') {
      try {
        jsonCandidate = decodeURIComponent(trimmed.slice('lo-pair://'.length));
      } catch {
        return emptyPairInspection({
          kind: 'invalid',
          error: '配对串编码无效，请重新扫描二维码或从电脑端重新复制配对串'
        });
      }
    }
    let obj: Record<string, unknown>;
    try {
      const parsed = JSON.parse(jsonCandidate) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not-object');
      obj = parsed as Record<string, unknown>;
    } catch {
      return emptyPairInspection({
        kind: 'invalid',
        error: '配对串格式无效，请重新从电脑端复制配对串，或直接填写电脑地址和 6 位配对码'
      });
    }
    if (obj.v !== 1 || !Array.isArray(obj.endpoints) || !obj.pin) {
      return emptyPairInspection({
        kind: 'invalid',
        error: '配对串内容不完整或版本不支持，请在电脑端重新生成配对串'
      });
    }
    return inspectPairingPayload(obj, kind, opts);
  }

  const parsed = parseCompanionAddress(trimmed);
  const manualPin = String(opts?.pin ?? '').trim();
  const pinValid = /^\d{6}$/.test(manualPin);
  if (!parsed.ok) {
    return emptyPairInspection({
      kind: 'invalid',
      pin: manualPin,
      pinValid,
      error: parsed.error
    });
  }

  let error = '';
  if (opts?.requirePin && !pinValid) {
    error = '请输入电脑端显示的 6 位配对码';
  }
  const epKind: 'lan' | 'vpn' = isVpnCompanionHost(parsed.host) ? 'vpn' : 'lan';
  const hints: string[] = [];
  if (parsed.autoPortHint) hints.push(parsed.autoPortHint);
  return {
    kind: 'address',
    recognized: false,
    pin: manualPin,
    pinValid,
    endpoints: [
      {
        kind: epKind,
        url: parsed.url,
        host: parsed.host,
        port: parsed.port,
        explicitPort: parsed.explicitPort,
        portWarning: parsed.portWarning
      }
    ],
    attemptedUrls: [parsed.url],
    normalizedInput: parsed.url,
    expired: false,
    portWarning: parsed.portWarning,
    error,
    hints
  };
}

export function diagnoseCompanionPairFailure(
  error: unknown,
  context?: { input?: string; pin?: string; attemptedUrls?: string[] }
): CompanionPairFailureDiagnostics {
  const rawError =
    error instanceof Error && error.message
      ? error.message
      : typeof error === 'string' && error.trim()
        ? error.trim()
        : '未知错误';

  const inspection = context?.input
    ? inspectCompanionPairingInput(context.input, { pin: context.pin })
    : null;

  const attemptedUrls = uniqueStrings([
    ...(context?.attemptedUrls ?? []),
    ...(error instanceof CompanionDiagnosticError ? [error.url] : []),
    ...(inspection?.attemptedUrls ?? [])
  ]);

  const hints: string[] = [];
  if (error instanceof CompanionDiagnosticError) {
    hints.push(...error.hints);
  } else if (inspection?.hints) {
    hints.push(...inspection.hints);
  }
  if (inspection?.portWarning) hints.push(inspection.portWarning);

  const transportCode = error instanceof CompanionDiagnosticError ? error.code : '';
  const expired =
    Boolean(inspection?.expired) ||
    /pair_expired/i.test(rawError) ||
    (!transportCode && /已过期|过期|expired/i.test(rawError));
  let code = error instanceof CompanionDiagnosticError ? error.code : 'PAIR_FAILED';

  if (expired) {
    code = 'PAIR_EXPIRED';
    hints.push(
      '6 位配对码有效期很短：请在电脑端「设置 › 数据 › 局域网伴侣」重新生成后再复制配对串或输入新配对码'
    );
  } else if (/配对码不正确|配对码无效|pair_invalid/i.test(rawError)) {
    code = 'PAIR_INVALID';
    hints.push('核对电脑端当前显示的 6 位配对码；直接粘贴完整配对串可自动识别配对码，避免手输错误');
    hints.push('若配对码生成已超过有效期，请重新生成 6 位配对码');
  } else if (/尝试次数过多|rate_limit/i.test(rawError)) {
    code = 'PAIR_RATE_LIMITED';
    hints.push('连续输错次数过多已触发保护，请等待约 60 秒后在电脑端重新生成配对码再试');
  } else if (code === 'COMPANION_TIMEOUT' || /abort|timeout|超时/i.test(rawError)) {
    code = 'COMPANION_TIMEOUT';
  } else if (code === 'COMPANION_UNREACHABLE' || /http 502|连接被拒|unreachable|无法连接/i.test(rawError)) {
    code = 'COMPANION_UNREACHABLE';
  } else if (
    inspection?.error &&
    /6 位配对码|电脑地址|端口|配对串无效|配对串格式|配对串内容/.test(rawError)
  ) {
    code = 'PAIR_INPUT_INVALID';
    hints.push('请直接粘贴电脑端复制的完整配对串，自动识别地址、端口与 6 位配对码');
  } else if (code === 'PAIR_FAILED') {
    hints.push('确认电脑端 Learning OS 正在运行且「设置 › 数据 › 局域网伴侣」开关已开启');
    hints.push('确认地址与端口正确（默认 5202）：Wi-Fi 填电脑局域网 IP，USB 填 127.0.0.1:5202');
    hints.push(
      '校园网常见 Wi-Fi 跨网段隔离：可插 USB 并在电脑端执行 adb reverse tcp:5202 tcp:5202；若配对码过期请在电脑端重新生成'
    );
  }

  if (
    !(error instanceof CompanionDiagnosticError) &&
    (code === 'COMPANION_TIMEOUT' || code === 'COMPANION_UNREACHABLE')
  ) {
    hints.push('确认电脑端 Learning OS 正在运行，且「设置 › 数据 › 局域网伴侣」开关已开启');
    hints.push(
      '确认手机与电脑连接同一 Wi-Fi 同一网段；校园网跨网段隔离时请改插 USB 执行 adb reverse tcp:5202 tcp:5202，或开启电脑端内置 P2P 跨网段'
    );
    hints.push('USB 直连地址请填写 127.0.0.1:5202，并确认已在电脑端执行 adb reverse tcp:5202 tcp:5202');
    hints.push('若地址可通仍失败，6 位配对码可能已过期，请在电脑端重新生成');
  }

  return {
    code,
    rawError,
    attemptedUrls,
    hints: uniqueStrings(hints),
    expired
  };
}

// ---------------------------------------------------------------------------
// Bridged fetch
// ---------------------------------------------------------------------------

function normalizeHeadersToLowerRecord(headersInit?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;
  const h = new Headers(headersInit);
  h.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function readBodyBytes(body: BodyInit): Promise<{ bytes: Uint8Array; inferredContentType?: string }> {
  if (typeof body === 'string') {
    return { bytes: new TextEncoder().encode(body), inferredContentType: 'text/plain;charset=UTF-8' };
  }
  if (body instanceof Uint8Array) {
    return { bytes: body };
  }
  if (ArrayBuffer.isView(body)) {
    return { bytes: new Uint8Array(body.buffer, body.byteOffset, body.byteLength) };
  }
  if (body instanceof ArrayBuffer) {
    return { bytes: new Uint8Array(body) };
  }
  if (body instanceof Blob) {
    const buf = await body.arrayBuffer();
    return { bytes: new Uint8Array(buf), inferredContentType: body.type || undefined };
  }
  if (body instanceof URLSearchParams) {
    return {
      bytes: new TextEncoder().encode(body.toString()),
      inferredContentType: 'application/x-www-form-urlencoded;charset=UTF-8'
    };
  }
  // Fallback for FormData / ReadableStream via Response
  const tempRes = new Response(body);
  const contentType = tempRes.headers.get('content-type') || undefined;
  const buf = await tempRes.arrayBuffer();
  return { bytes: new Uint8Array(buf), inferredContentType: contentType };
}

export function createCompanionFetch(
  nativeFetch: typeof fetch,
  lan: RawCompanionLanBridge
): typeof fetch {
  return async function companionBridgedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const targetUrl = normalizeCompanionRequestUrl(rawUrl);
    if (!targetUrl) {
      return nativeFetch(input, init);
    }

    const requestObj = input instanceof Request ? input : null;
    const method = (init?.method ?? requestObj?.method ?? 'GET').toUpperCase();
    const signal = init?.signal ?? requestObj?.signal;

    const mergedHeaders: Record<string, string> = {
      ...(requestObj ? normalizeHeadersToLowerRecord(requestObj.headers) : {}),
      ...(init?.headers ? normalizeHeadersToLowerRecord(init.headers) : {})
    };

    let bodyBytes: Uint8Array | null = null;
    if (init?.body !== undefined && init?.body !== null) {
      const parsedBody = await readBodyBytes(init.body);
      bodyBytes = parsedBody.bytes;
      if (!mergedHeaders['content-type'] && parsedBody.inferredContentType) {
        mergedHeaders['content-type'] = parsedBody.inferredContentType;
      }
    } else if (requestObj && method !== 'GET' && method !== 'HEAD') {
      const cloned = requestObj.clone();
      const buf = await cloned.arrayBuffer();
      if (buf.byteLength > 0) bodyBytes = new Uint8Array(buf);
    }

    if (signal?.aborted) {
      throw buildCompanionFailureError('abort', targetUrl, signal.reason);
    }

    let handleId = '';
    try {
      handleId = lan.prepare(targetUrl, method, JSON.stringify(mergedHeaders)) || '';
    } catch {
      handleId = '';
    }
    if (!handleId) {
      throw buildCompanionFailureError('prepare-rejected', targetUrl);
    }

    const onAbort = () => {
      try {
        lan.cancel(handleId);
      } catch {
        // ignore cancel errors
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      if (bodyBytes && bodyBytes.byteLength > 0) {
        for (let offset = 0; offset < bodyBytes.byteLength; offset += UPLOAD_CHUNK_BYTES) {
          if (signal?.aborted) {
            throw buildCompanionFailureError('abort', targetUrl, signal.reason);
          }
          const slice = bodyBytes.subarray(offset, Math.min(offset + UPLOAD_CHUNK_BYTES, bodyBytes.byteLength));
          const ok = lan.chunk(handleId, bytesToBase64(slice));
          if (!ok) {
            throw new TypeError('写入伴侣原生请求体失败');
          }
        }
      }

      const proxyUrl = `${COMPANION_PROXY_PREFIX}${encodeURIComponent(handleId)}`;
      let response: Response;
      try {
        response = await nativeFetch(proxyUrl, {
          method: 'GET',
          credentials: 'omit',
          cache: 'no-store',
          signal
        });
      } catch (err) {
        if (signal?.aborted || isAbortLikeError(err)) {
          throw buildCompanionFailureError('abort', targetUrl, err);
        }
        throw err;
      }
      if (response.status === 502) {
        const native = (await response.json().catch(() => null)) as
          | { error?: { code?: unknown; message?: unknown } }
          | null;
        const nativeCode = typeof native?.error?.code === 'string' ? native.error.code : '';
        if (nativeCode === 'TIMEOUT') {
          throw buildCompanionFailureError('abort', targetUrl);
        }
        const failure = buildCompanionFailureError('http-502', targetUrl);
        const nativeMessage = typeof native?.error?.message === 'string' ? native.error.message.trim() : '';
        if (nativeMessage && !failure.message.includes(nativeMessage)) {
          failure.message = `${failure.message}（${nativeMessage}）`;
        }
        throw failure;
      }
      return response;
    } catch (err) {
      onAbort();
      throw err;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  };
}

export function installAndroidCompanionFetch(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.__LO_LAN_FETCH_INSTALLED__) return true;
  const lan = window.__LO_LAN__;
  if (!lan || typeof lan.prepare !== 'function' || typeof lan.chunk !== 'function') {
    return false;
  }
  const nativeFetch = window.fetch.bind(window);
  window.fetch = createCompanionFetch(nativeFetch, lan);
  window.__LO_LAN_FETCH_INSTALLED__ = true;
  return true;
}

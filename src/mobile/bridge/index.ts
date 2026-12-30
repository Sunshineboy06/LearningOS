import type {
  AndroidBridgeApi,
  CompanionDiscoveryItem,
  ExternalPackStatus,
  HapticPattern,
  HotUpdateApplyResult,
  HotUpdateCheckResult,
  MobileHapticLevel,
  MobileShellInfo,
  NotificationPermissionResult,
  NotificationPostResult,
  P2pTunnelConfig,
  P2pTunnelStatus
} from './types';
import { sanitizeCompanionDiscoveryItems } from './companionTransport';
import { sanitizeExternalLinkUrl } from './externalLink';

export * from './types';

const HAPTIC_LEVEL_KEY = 'lo.mobile.haptic.level.v1';
const STREAM_PULSE_MIN_INTERVAL_MS = 95;
const KEY_ONLY_PATTERNS = new Set<HapticPattern>([
  'tap',
  'toggle',
  'snap',
  'holdStart',
  'holdCancel',
  'streamFirstToken',
  'toolDone',
  'streamDone',
  'error'
]);

interface RawNativeAndroidBridge {
  getShellInfoJson?: () => string;
  markAppReady?: () => void;
  haptic?: (pattern: string) => void;
  setStatusBar?: (style: string, colorHex: string) => void;
  setImmersiveMode?: (enabled: boolean) => void;
  setSystemGestureExclusion?: (rectsJson: string) => void;
  setOrientationLock?: (mode: string) => void;
  startP2pTunnelAsync?: (requestId: string, configJson: string) => void;
  stopP2pTunnelAsync?: (requestId: string) => void;
  getP2pTunnelStatusJson?: () => string;
  discoverCompanionsAsync?: (requestId: string, timeoutMs: number) => void;
  checkBundleUpdateAsync?: (requestId: string, manifestUrl: string, headersJson: string) => void;
  applyBundleUpdateAsync?: (
    requestId: string,
    manifestUrl: string,
    filesBaseUrl: string,
    headersJson: string
  ) => void;
  restartToPendingBundle?: () => void;
  rollbackToBuiltinBundle?: () => void;
  listExternalPacksJson?: () => string;
  speakEnglishAsync?: (requestId: string, text: string, optsJson: string) => void;
  localAsrAvailable?: () => boolean;
  transcribeLocalRecordingAsync?: (
    requestId: string,
    sessionKey: string,
    fileName: string,
    language: string
  ) => void;
  stopSpeaking?: () => void;
  warmEnglishTts?: () => void;
  startClassRecordingAsync?: (requestId: string, sessionId: string, optsJson: string) => void;
  pauseClassRecordingAsync?: (requestId: string) => void;
  resumeClassRecordingAsync?: (requestId: string) => void;
  stopClassRecordingAsync?: (requestId: string) => void;
  getClassRecordingStateAsync?: (requestId: string) => void;
  listClassAssetsJson?: () => string;
  captureBoardPhotoAsync?: (requestId: string, sessionId: string) => void;
  requestNotificationPermissionAsync?: (requestId: string) => void;
  notifyAsync?: (requestId: string, title: string, body: string, tag: string) => void;
  openExternalUrl?: (url: string) => boolean;
}

declare global {
  interface Window {
    __LO_ANDROID__?: RawNativeAndroidBridge;
    __LO_ANDROID_RESOLVE__?: (requestId: string, ok: boolean, payloadJson: string) => void;
    __LO_ANDROID_BACK__?: () => boolean;
  }
}

const pendingCalls = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const backHandlers = new Set<() => boolean>();
let callSeq = 0;
let cachedShellInfo: MobileShellInfo | null = null;
let lastStreamPulseAt = 0;

function ensureGlobalCallbacks() {
  if (typeof window === 'undefined') return;
  if (!window.__LO_ANDROID_RESOLVE__) {
    window.__LO_ANDROID_RESOLVE__ = (requestId: string, ok: boolean, payloadJson: string) => {
      const pending = pendingCalls.get(requestId);
      if (!pending) return;
      pendingCalls.delete(requestId);
      try {
        const parsed = payloadJson ? JSON.parse(payloadJson) : undefined;
        if (ok) pending.resolve(parsed);
        else pending.reject(new Error(typeof parsed?.error === 'string' ? parsed.error : String(payloadJson || '原生调用失败')));
      } catch (err) {
        if (ok) pending.resolve(payloadJson);
        else pending.reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
  }
  if (!window.__LO_ANDROID_BACK__) {
    window.__LO_ANDROID_BACK__ = () => {
      const list = [...backHandlers].reverse();
      for (const fn of list) {
        try {
          if (fn()) return true;
        } catch {
          // ignore handler errors
        }
      }
      return false;
    };
  }
}

function getRawBridge(): RawNativeAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  return window.__LO_ANDROID__ ?? null;
}

function invokeNativeAsync<T>(
  invoker: (requestId: string) => void,
  timeoutMs = 30000
): Promise<T> {
  ensureGlobalCallbacks();
  const requestId = `req_${Date.now()}_${++callSeq}`;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingCalls.delete(requestId);
      reject(new Error('原生桥接调用超时'));
    }, timeoutMs);
    pendingCalls.set(requestId, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val as T);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      }
    });
    try {
      invoker(requestId);
    } catch (err) {
      clearTimeout(timer);
      pendingCalls.delete(requestId);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export function getMobileHapticLevel(): MobileHapticLevel {
  try {
    const raw = localStorage.getItem(HAPTIC_LEVEL_KEY);
    if (raw === 'full' || raw === 'key-only' || raw === 'off') return raw;
  } catch {
    // ignore
  }
  return 'full';
}

export function setMobileHapticLevel(level: MobileHapticLevel): void {
  try {
    localStorage.setItem(HAPTIC_LEVEL_KEY, level);
  } catch {
    // ignore
  }
}

/**
 * 判断本次触觉是否应触发（纯函数，便于 T20 单元测试）：
 * - off 档位全静默；
 * - key-only 档位仅触发关键节点；
 * - streamPulse 在无线性马达（转子马达）机型强制静默，且严格节流 >= 95ms。
 */
export function shouldFireHaptic(
  pattern: HapticPattern,
  opts: {
    level: MobileHapticLevel;
    hasLinearMotor: boolean;
    now: number;
    lastStreamPulseAt: number;
    documentHidden?: boolean;
  }
): boolean {
  if (opts.documentHidden) return false;
  if (opts.level === 'off') return false;
  if (pattern === 'streamPulse') {
    if (!opts.hasLinearMotor) return false;
    if (opts.level !== 'full') return false;
    if (opts.now - opts.lastStreamPulseAt < STREAM_PULSE_MIN_INTERVAL_MS) return false;
    return true;
  }
  if (opts.level === 'key-only' && !KEY_ONLY_PATTERNS.has(pattern)) {
    return false;
  }
  return true;
}

const DEFAULT_BROWSER_SHELL_INFO: MobileShellInfo = {
  isNativeAndroid: false,
  shellVersion: '0.0.0-web',
  shellVersionCode: 1,
  bundleVersion: 'dev-local',
  activeSlot: 'builtin',
  hasLinearMotor: true,
  sdkInt: 0,
  safeArea: { top: 0, bottom: 0, left: 0, right: 0 }
};

export const androidBridge: AndroidBridgeApi = {
  async getShellInfo(): Promise<MobileShellInfo> {
    const raw = getRawBridge();
    if (!raw?.getShellInfoJson) {
      cachedShellInfo = DEFAULT_BROWSER_SHELL_INFO;
      return DEFAULT_BROWSER_SHELL_INFO;
    }
    try {
      const parsed = JSON.parse(raw.getShellInfoJson()) as MobileShellInfo;
      cachedShellInfo = parsed;
      return parsed;
    } catch {
      cachedShellInfo = DEFAULT_BROWSER_SHELL_INFO;
      return DEFAULT_BROWSER_SHELL_INFO;
    }
  },

  async markAppReady(): Promise<void> {
    ensureGlobalCallbacks();
    getRawBridge()?.markAppReady?.();
  },

  haptic(pattern: HapticPattern): void {
    const now = Date.now();
    const level = getMobileHapticLevel();
    const hasLinearMotor = cachedShellInfo ? cachedShellInfo.hasLinearMotor : true;
    const documentHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!shouldFireHaptic(pattern, { level, hasLinearMotor, now, lastStreamPulseAt, documentHidden })) {
      return;
    }
    if (pattern === 'streamPulse') {
      lastStreamPulseAt = now;
    }
    const raw = getRawBridge();
    if (raw?.haptic) {
      raw.haptic(pattern);
      return;
    }
    // Web browser fallback (gentle short pulse where Vibration API exists)
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const fallbackMap: Record<HapticPattern, number | number[]> = {
        selection: 6,
        toggle: 10,
        snap: 12,
        toast: 8,
        press: 8,
        tap: 14,
        holdStart: [0, 10, 28, 14],
        holdCancel: 18,
        streamFirstToken: 10,
        streamPulse: 5,
        toolDone: [0, 10, 36, 12],
        streamDone: [0, 10, 44, 18],
        error: [0, 22, 40, 22]
      };
      try {
        navigator.vibrate(fallbackMap[pattern]);
      } catch {
        // ignore browser vibrate restrictions
      }
    }
  },

  setStatusBar(style: 'light' | 'dark', colorHex = ''): void {
    getRawBridge()?.setStatusBar?.(style, colorHex);
  },

  setImmersiveMode(enabled: boolean): void {
    getRawBridge()?.setImmersiveMode?.(enabled);
  },

  setSystemGestureExclusion(rects: Array<{ x: number; y: number; width: number; height: number }>): void {
    getRawBridge()?.setSystemGestureExclusion?.(JSON.stringify(rects));
  },

  setOrientationLock(mode: 'portrait' | 'landscape' | 'auto'): void {
    getRawBridge()?.setOrientationLock?.(mode);
  },

  onSystemBack(handler: () => boolean): () => void {
    ensureGlobalCallbacks();
    backHandlers.add(handler);
    return () => {
      backHandlers.delete(handler);
    };
  },

  async startP2pTunnel(config: P2pTunnelConfig): Promise<P2pTunnelStatus> {
    const raw = getRawBridge();
    if (!raw?.startP2pTunnelAsync) {
      return { available: false, running: false, connected: false, forwardReady: false };
    }
    return invokeNativeAsync<P2pTunnelStatus>((id) => {
      raw.startP2pTunnelAsync!(id, JSON.stringify(config));
    }, 20000);
  },

  async stopP2pTunnel(): Promise<P2pTunnelStatus> {
    const raw = getRawBridge();
    if (!raw?.stopP2pTunnelAsync) {
      return { available: false, running: false, connected: false, forwardReady: false };
    }
    return invokeNativeAsync<P2pTunnelStatus>((id) => {
      raw.stopP2pTunnelAsync!(id);
    }, 10000);
  },

  async getP2pTunnelStatus(): Promise<P2pTunnelStatus> {
    const raw = getRawBridge();
    if (!raw?.getP2pTunnelStatusJson) {
      return { available: false, running: false, connected: false, forwardReady: false };
    }
    try {
      return JSON.parse(raw.getP2pTunnelStatusJson()) as P2pTunnelStatus;
    } catch {
      return { available: false, running: false, connected: false, forwardReady: false };
    }
  },

  async discoverCompanions(timeoutMs = 2500): Promise<CompanionDiscoveryItem[]> {
    const raw = getRawBridge();
    if (!raw?.discoverCompanionsAsync) return [];
    const waitMs = Math.min(Math.max(Number(timeoutMs) || 2500, 500), 10_000);
    try {
      const result = await invokeNativeAsync<{ items?: unknown } | unknown>(
        (id) => raw.discoverCompanionsAsync!(id, waitMs),
        waitMs + 8000
      );
      const list = Array.isArray(result) ? result : (result as { items?: unknown } | null)?.items;
      return sanitizeCompanionDiscoveryItems(list);
    } catch {
      return [];
    }
  },

  openExternal(url: string): boolean {
    const safe = sanitizeExternalLinkUrl(url);
    if (!safe) return false;
    const raw = getRawBridge();
    if (!raw?.openExternalUrl) return false;
    try {
      return Boolean(raw.openExternalUrl(safe));
    } catch {
      return false;
    }
  },

  async checkBundleUpdate(
    manifestUrl: string,
    headers: Record<string, string> = {}
  ): Promise<HotUpdateCheckResult> {
    const raw = getRawBridge();
    if (!raw?.checkBundleUpdateAsync) {
      return {
        hasUpdate: false,
        requiresShellUpgrade: false,
        currentBundleVersion: cachedShellInfo?.bundleVersion ?? 'dev-local',
        diffFileCount: 0,
        diffBytes: 0,
        error: '当前运行在浏览器预览态，热更新仅在安卓原生壳内生效'
      };
    }
    return invokeNativeAsync<HotUpdateCheckResult>((id) => {
      raw.checkBundleUpdateAsync!(id, manifestUrl, JSON.stringify(headers));
    }, 20000);
  },

  async applyBundleUpdate(
    manifestUrl: string,
    filesBaseUrl: string,
    headers: Record<string, string> = {}
  ): Promise<HotUpdateApplyResult> {
    const raw = getRawBridge();
    if (!raw?.applyBundleUpdateAsync) {
      return { ok: false, error: '仅安卓原生壳支持应用增量热更新' };
    }
    return invokeNativeAsync<HotUpdateApplyResult>((id) => {
      raw.applyBundleUpdateAsync!(id, manifestUrl, filesBaseUrl, JSON.stringify(headers));
    }, 120000);
  },

  async restartToPendingBundle(): Promise<void> {
    const raw = getRawBridge();
    if (raw?.restartToPendingBundle) {
      raw.restartToPendingBundle();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  },

  async rollbackToBuiltinBundle(): Promise<void> {
    getRawBridge()?.rollbackToBuiltinBundle?.();
  },

  async listExternalPacks(): Promise<ExternalPackStatus[]> {
    const raw = getRawBridge();
    if (!raw?.listExternalPacksJson) {
      return [
        { id: 'tts-joe', installed: false, bytes: 0 },
        { id: 'pronunciation-en', installed: false, bytes: 0 },
        { id: 'sensevoice-small-int8', installed: false, bytes: 0 }
      ];
    }
    try {
      return JSON.parse(raw.listExternalPacksJson()) as ExternalPackStatus[];
    } catch {
      return [];
    }
  },

  async speakEnglish(
    text: string,
    opts: { voiceId?: 'ljspeech' | 'joe'; rate?: number; prefetch?: string } = {}
  ): Promise<{ ok: boolean; error?: string }> {
    const raw = getRawBridge();
    if (raw?.speakEnglishAsync) {
      return invokeNativeAsync<{ ok: boolean; error?: string }>((id) => {
        raw.speakEnglishAsync!(id, text, JSON.stringify(opts));
      }, 120000);
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US';
        u.rate = opts.rate ?? 1;
        window.speechSynthesis.speak(u);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '朗读失败' };
      }
    }
    return { ok: false, error: '当前环境暂不支持离线语音合成' };
  },

  stopSpeaking(): void {
    const raw = getRawBridge();
    if (raw?.stopSpeaking) {
      raw.stopSpeaking();
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  },

  warmEnglishTts(): void {
    getRawBridge()?.warmEnglishTts?.();
  },

  localAsrAvailable(): boolean {
    const raw = getRawBridge();
    if (!raw?.localAsrAvailable) return false;
    try {
      return Boolean(raw.localAsrAvailable());
    } catch {
      return false;
    }
  },

  async transcribeLocalRecording(
    sessionKey: string,
    fileName: string,
    language = 'auto'
  ): Promise<{ text: string }> {
    const raw = getRawBridge();
    if (!raw?.transcribeLocalRecordingAsync) {
      throw new Error('当前环境不支持本地转写引擎');
    }
    const result = await invokeNativeAsync<{ text?: string }>((id) => {
      raw.transcribeLocalRecordingAsync!(id, sessionKey, fileName, language);
    }, 180000);
    return { text: typeof result?.text === 'string' ? result.text : '' };
  },

  async startClassRecording(sessionId: string, opts: { bitrateKbps?: 16 | 24 } = {}) {
    const raw = getRawBridge();
    if (!raw?.startClassRecordingAsync) {
      return { recording: true, paused: false, elapsedSec: 0 };
    }
    return invokeNativeAsync((id) => {
      raw.startClassRecordingAsync!(id, sessionId, JSON.stringify(opts));
    }, 15000);
  },

  async pauseClassRecording() {
    const raw = getRawBridge();
    if (!raw?.pauseClassRecordingAsync) {
      return { recording: true, paused: true, elapsedSec: 0 };
    }
    return invokeNativeAsync((id) => raw.pauseClassRecordingAsync!(id), 10000);
  },

  async resumeClassRecording() {
    const raw = getRawBridge();
    if (!raw?.resumeClassRecordingAsync) {
      return { recording: true, paused: false, elapsedSec: 0 };
    }
    return invokeNativeAsync((id) => raw.resumeClassRecordingAsync!(id), 10000);
  },

  async stopClassRecording() {
    const raw = getRawBridge();
    if (!raw?.stopClassRecordingAsync) {
      return { recording: false, paused: false, elapsedSec: 0 };
    }
    return invokeNativeAsync((id) => raw.stopClassRecordingAsync!(id), 15000);
  },

  async getClassRecordingState() {
    const raw = getRawBridge();
    if (!raw?.getClassRecordingStateAsync) {
      return { recording: false, paused: false, elapsedSec: 0, segments: [] };
    }
    return invokeNativeAsync((id) => raw.getClassRecordingStateAsync!(id), 8000);
  },

  async listClassAssets() {
    const raw = getRawBridge();
    if (!raw?.listClassAssetsJson) return [];
    try {
      const parsed = JSON.parse(raw.listClassAssetsJson()) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          sessionId: typeof item.sessionId === 'string' ? item.sessionId : '',
          recordings: Array.isArray(item.recordings)
            ? item.recordings.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object')).map((entry) => ({
                fileName: typeof entry.fileName === 'string' ? entry.fileName : '',
                url: typeof entry.url === 'string' ? entry.url : '',
                bytes: typeof entry.bytes === 'number' ? entry.bytes : 0,
                modifiedAt: typeof entry.modifiedAt === 'number' ? entry.modifiedAt : 0,
                ...(typeof entry.durationMs === 'number' && Number.isFinite(entry.durationMs) && entry.durationMs > 0
                  ? { durationMs: Math.round(entry.durationMs) }
                  : {})
              })).filter((entry) => entry.fileName && entry.url)
            : [],
          photos: Array.isArray(item.photos)
            ? item.photos.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object')).map((entry) => ({
                fileName: typeof entry.fileName === 'string' ? entry.fileName : '',
                url: typeof entry.url === 'string' ? entry.url : '',
                bytes: typeof entry.bytes === 'number' ? entry.bytes : 0,
                modifiedAt: typeof entry.modifiedAt === 'number' ? entry.modifiedAt : 0
              })).filter((entry) => entry.fileName && entry.url)
            : []
        }))
        .filter((item) => item.sessionId && (item.recordings.length > 0 || item.photos.length > 0));
    } catch {
      return [];
    }
  },

  async captureBoardPhoto(sessionId: string) {
    const raw = getRawBridge();
    if (!raw?.captureBoardPhotoAsync) {
      return { ok: false, error: '原生相机拍照仅在安卓 App 内可用' };
    }
    return invokeNativeAsync((id) => raw.captureBoardPhotoAsync!(id, sessionId), 60000);
  },

  async requestNotificationPermission(): Promise<NotificationPermissionResult> {
    const raw = getRawBridge();
    if (!raw?.requestNotificationPermissionAsync) return { granted: false };
    try {
      const result = await invokeNativeAsync<NotificationPermissionResult>(
        (id) => raw.requestNotificationPermissionAsync!(id),
        120000
      );
      return { granted: Boolean(result?.granted) };
    } catch {
      return { granted: false };
    }
  },

  async notify(title: string, body: string, tag = 'daily_push'): Promise<NotificationPostResult> {
    const raw = getRawBridge();
    if (!raw?.notifyAsync) return { ok: false, granted: false };
    try {
      const result = await invokeNativeAsync<NotificationPostResult>(
        (id) => raw.notifyAsync!(id, title, body, tag),
        10000
      );
      return {
        ok: Boolean(result?.ok),
        granted: Boolean(result?.granted),
        ...(typeof result?.error === 'string' ? { error: result.error } : {})
      };
    } catch {
      return { ok: false, granted: false };
    }
  }
};

export function isNativeAndroidShell(): boolean {
  return Boolean(getRawBridge());
}

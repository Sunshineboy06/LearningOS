/**
 * Learning OS Android v2 唯一前后端/原生桥接契约（Stage 1 真源）
 *
 * 约定：
 * 1. Kotlin 原生壳（android-shell/）通过 `@JavascriptInterface` 挂载 `window.__LO_ANDROID__`
 *    （所有异步调用通过 Promise callback 桥接，或同步返回 JSON 字符串）。
 * 2. 前端 `src/mobile/**` 一律通过 `src/mobile/bridge/index.ts` 调用，严禁直接碰底层全局对象。
 * 3. 本文件同时约束 `vite.android.config.ts` / `server/android-bundle.mjs` / `HotUpdater.kt`
 *    的热更新清单格式，修改必须由总指导（Antigravity）统一评审。
 */

export type MobileFormFactor = 'phone' | 'tablet-portrait' | 'tablet-landscape';

export type MobileThemeMode = 'light' | 'dark' | 'auto';

export type MobileHapticLevel = 'full' | 'key-only' | 'off';

/**
 * 全站组件 & AI 生成全链路触觉编排原语：
 * - selection: Tab 切换 / 分段滑块 / 列表轻选（极轻 6-8ms 颗粒轻拨）
 * - toggle: 开关 Switch / 复选框 / 锚点收藏（清脆拨片感）
 * - snap: BottomSheet 段位吸附 / 下拉刷新过阈值 / 侧滑返回过临界（磁吸“嗒”一下）
 * - toast: Sonner 风格轻提示弹出或滑走确认（温和轻触）
 * - press: 按钮/卡片/Ice 球按下蓄力（TICK 极短颗粒）
 * - tap: 主操作确认 / Ice 球轻点弹起 / 发送消息（CLICK 清脆）
 * - holdStart: 长按语音蓄力（LOW_TICK 渐进）
 * - holdCancel: 上滑取消语音（低沉单震）
 * - streamFirstToken: AI 首字破冰（轻盈上升）
 * - streamPulse: AI 流式输出节流微脉搏（~15% 低振幅，仅线性马达开启，转子马达静默）
 * - toolDone: 工具动作保存完成（柔和轻双拍）
 * - streamDone: 回复全部完成（轻→脆 SUCCESS 落定双震）
 * - error: 生成失败 / 校验错误 / 中止（低频轻顿）
 */
export type HapticPattern =
  | 'selection'
  | 'toggle'
  | 'snap'
  | 'toast'
  | 'press'
  | 'tap'
  | 'holdStart'
  | 'holdCancel'
  | 'streamFirstToken'
  | 'streamPulse'
  | 'toolDone'
  | 'streamDone'
  | 'error';

export type IceOrbScene = 'base' | 'reading' | 'english';

export type IceOrbMood = 'idle' | 'listen' | 'think' | 'talk' | 'nod' | 'jump';

export interface MobileShellInfo {
  isNativeAndroid: boolean;
  shellVersion: string;
  shellVersionCode: number;
  bundleVersion: string;
  activeSlot: 'builtin' | 'slot-a' | 'slot-b';
  hasLinearMotor: boolean;
  sdkInt: number;
  safeArea: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };
}

/**
 * 文件级差分热更新清单（dist-android/manifest.json），由构建脚本生成并附带 Ed25519 签名
 * 文件 `manifest.sig`（Base64 编码的 64 字节签名，签发对象为 manifest.json 原始 UTF-8 字节）。
 */
export interface AndroidBundleFileEntry {
  /** 相对于 bundle 根目录的路径，使用正斜杠且不含前导斜杠，例如 "assets/main-abc.js" */
  path: string;
  /** 字节大小 */
  size: number;
  /** 小写十六进制 SHA-256 */
  sha256: string;
}

export interface AndroidBundleManifest {
  /** 协议版本，固定为 1 */
  schemaVersion: 1;
  /** 语义版本 + 构建戳，例如 "319.1.5-m.20261229.1" */
  bundleVersion: string;
  /** 要求原生壳最低 versionCode；高于当前壳时提示用户更新 APK */
  minShellVersionCode: number;
  /** 构建时间戳（毫秒） */
  builtAt: number;
  /** 简要更新说明 */
  notes?: string;
  /** 全量文件清单（入口必须含 index.html） */
  files: AndroidBundleFileEntry[];
}

export interface HotUpdateCheckResult {
  hasUpdate: boolean;
  requiresShellUpgrade: boolean;
  currentBundleVersion: string;
  latestBundleVersion?: string;
  minShellVersionCode?: number;
  /** 需要实际下载的差异文件数与总字节 */
  diffFileCount: number;
  diffBytes: number;
  notes?: string;
  source?: 'companion' | 'public';
  error?: string;
}

export interface HotUpdateApplyResult {
  ok: boolean;
  targetSlot?: 'slot-a' | 'slot-b';
  bundleVersion?: string;
  downloadedFiles?: number;
  downloadedBytes?: number;
  reusedFiles?: number;
  error?: string;
}

export interface P2pTunnelConfig {
  networkName: string;
  networkSecret: string;
  clientVirtualIp: string;
  pcVirtualIp: string;
  pcCompanionPort: number;
  localForwardPort: number;
  peers: string[];
  hostname?: string;
  forceRestart?: boolean;
}

export interface P2pTunnelStatus {
  available: boolean;
  running: boolean;
  connected: boolean;
  forwardReady: boolean;
  localUrl?: string | null;
  clientVirtualIp?: string | null;
  networkName?: string | null;
  lastError?: string | null;
  recentLogs?: string[];
  startedAtMs?: number | null;
}

export type ExternalPackId = 'tts-joe' | 'pronunciation-en' | 'sensevoice-small-int8';

export interface CompanionDiscoveryItem {
  serverId: string;
  serverName: string;
  url: string;
  address?: string;
  port?: number;
}

export interface ExternalPackStatus {
  id: ExternalPackId;
  installed: boolean;
  bytes: number;
  version?: string;
  localBaseUrl?: string;
}

export interface ClassRecordingSegment {
  id: string;
  fileName: string;
  url: string;
  startMs: number;
  durationMs: number;
  bytes: number;
  complete: boolean;
}

export interface ClassRecordingStatus {
  recording: boolean;
  paused: boolean;
  elapsedSec: number;
  key?: string;
  audioPath?: string;
  audioBytes?: number;
  segments?: ClassRecordingSegment[];
}

export interface ClassAssetFile {
  fileName: string;
  url: string;
  bytes: number;
  modifiedAt: number;
  durationMs?: number;
}

export interface ClassAssetSession {
  sessionId: string;
  recordings: ClassAssetFile[];
  photos: ClassAssetFile[];
}

export interface CapturedPhotoResult {
  ok: boolean;
  localUrl?: string;
  filePath?: string;
  bytes?: number;
  error?: string;
}

export interface NotificationPermissionResult {
  granted: boolean;
}

export interface NotificationPostResult {
  ok: boolean;
  granted?: boolean;
  error?: string;
}

export interface AndroidBridgeApi {
  getShellInfo(): Promise<MobileShellInfo>;
  markAppReady(): Promise<void>;

  // Haptics & Device
  haptic(pattern: HapticPattern): void;
  setStatusBar(style: 'light' | 'dark', colorHex?: string): void;
  setImmersiveMode(enabled: boolean): void;
  setSystemGestureExclusion(rects: Array<{ x: number; y: number; width: number; height: number }>): void;
  setOrientationLock(mode: 'portrait' | 'landscape' | 'auto'): void;
  onSystemBack(handler: () => boolean): () => void;

  // Built-in no-TUN EasyTier P2P
  startP2pTunnel(config: P2pTunnelConfig): Promise<P2pTunnelStatus>;
  stopP2pTunnel(): Promise<P2pTunnelStatus>;
  getP2pTunnelStatus(): Promise<P2pTunnelStatus>;

  // LAN companion discovery (UDP broadcast beacons)
  discoverCompanions(timeoutMs?: number): Promise<CompanionDiscoveryItem[]>;

  // Open a sanitized http/https/mailto link in the system browser (false when unsupported)
  openExternal(url: string): boolean;

  // Dual-slot Ed25519 Hot Updater
  checkBundleUpdate(manifestUrl: string, headers?: Record<string, string>): Promise<HotUpdateCheckResult>;
  applyBundleUpdate(manifestUrl: string, filesBaseUrl: string, headers?: Record<string, string>): Promise<HotUpdateApplyResult>;
  restartToPendingBundle(): Promise<void>;
  rollbackToBuiltinBundle(): Promise<void>;

  // Stage 2 Native Audio / TTS / Camera / Packs
  listExternalPacks(): Promise<ExternalPackStatus[]>;
  speakEnglish(text: string, opts?: { voiceId?: 'ljspeech' | 'joe'; rate?: number; prefetch?: string }): Promise<{ ok: boolean; error?: string }>;
  stopSpeaking(): void;
  warmEnglishTts(): void;
  localAsrAvailable(): boolean;
  transcribeLocalRecording(
    sessionKey: string,
    fileName: string,
    language?: string
  ): Promise<{ text: string }>;
  startClassRecording(sessionId: string, opts?: { bitrateKbps?: 16 | 24 }): Promise<ClassRecordingStatus>;
  pauseClassRecording(): Promise<ClassRecordingStatus>;
  resumeClassRecording(): Promise<ClassRecordingStatus>;
  stopClassRecording(): Promise<ClassRecordingStatus>;
  getClassRecordingState(): Promise<ClassRecordingStatus>;
  listClassAssets(): Promise<ClassAssetSession[]>;
  captureBoardPhoto(sessionId: string): Promise<CapturedPhotoResult>;

  // System notifications (today's daily push)
  requestNotificationPermission(): Promise<NotificationPermissionResult>;
  notify(title: string, body: string, tag?: string): Promise<NotificationPostResult>;
}

/**
 * 零费用课堂实时转写三级调度 + 下课 AI 知识概览生成（纯逻辑模块，无 UI 依赖）：
 * 1. 免费标准 `/v1/audio/transcriptions` 接口（如硅基流动 FunAudioLLM/SenseVoiceSmall）；
 * 2. 电脑伴侣在线代算 `POST /api/v1/companion/asr/transcribe`；
 * 3. 纯断网自动切换超省电纯录音（16kHz Opus 落盘排队，连回电脑后一键补转）。
 * 下课后聚合转写段、3 锚点与板书图片，调用 AI 生成结构化概览并写入本地课程记录。
 */
import type { LessonTranscriptChannel } from './MobileClassRecorderBar.svelte';
import type { CompanionClientConfig } from '../../../lib';
import type {
  LessonEndPayload,
  LessonOverview,
  LessonOverviewConfusion,
  LessonOverviewTopic
} from './MobileClassOverviewCard.svelte';
import type {
  LessonAnchor,
  LessonBoardPhoto,
  LessonTranscriptSegment
} from './MobileLiveTranscript.svelte';

export const FREE_ASR_CONFIG_STORAGE_KEY = 'lo.mobile.asr.freeApi.v1';
export const DEFAULT_FREE_ASR_MODEL = 'FunAudioLLM/SenseVoiceSmall';

const COMPANION_ASR_PATH = '/api/v1/companion/asr/transcribe';
const COMPANION_AI_CHAT_PATH = '/api/v1/companion/ai/chat';
const CAPABILITIES_CACHE_TTL_MS = 15_000;
const COMPANION_CONFIG_STORAGE_KEY = 'lo.companion.v1';
const RECORDER_ONLY_SAMPLE_RATE = 16000;
const RECORDER_ONLY_MIME = 'audio/ogg; codecs=opus';
const RECORDER_ONLY_CODEC = 'opus';
const OVERVIEW_MAX_TOKENS = 1800;
const PENDING_DB_NAME = 'lo-mobile-lesson-asr';
const PENDING_STORE_NAME = 'pendingRecordings';

const LESSON_MARK_LABELS: Record<LessonAnchor['tag'], string> = {
  confused: '没听懂',
  important: '老师强调',
  revisit: '回头看'
};

export type LessonAsrTier = 'free-api' | 'companion' | 'recorder-only';

export interface LessonFreeAsrConfig {
  /** 形如 https://api.siliconflow.cn/v1，也接受完整 /v1/audio/transcriptions 地址 */
  baseUrl: string;
  apiKey?: string;
  model?: string;
  language?: string;
}

export interface LessonCompanionConfig {
  baseUrl: string;
  deviceToken?: string;
  deviceId?: string;
}

export interface LessonCompanionCapabilities {
  ok?: boolean;
  aiChat: boolean;
  aiLabel?: string;
  gatewayOnline?: boolean;
  asr: boolean;
  pronunciation?: boolean;
  otaBundle?: boolean;
}

export interface LessonAsrChunk {
  id?: string;
  timeMs: number;
  durationMs?: number;
  blob: Blob;
  mime?: string;
  fileName?: string;
}

export interface LessonAsrSegment {
  id: string;
  timeMs: number;
  durationMs?: number;
  text: string;
  tier: LessonAsrTier;
}

export interface PendingLessonRecording {
  id: string;
  sessionId?: string;
  timeMs: number;
  durationMs?: number;
  mime: string;
  fileName: string;
  /** 纯录音模式固定 16kHz 单声道 Opus */
  sampleRate: number;
  channels: number;
  codec: typeof RECORDER_ONLY_CODEC;
  blob?: Blob;
  createdAt: number;
  status: 'pending' | 'failed';
  lastError?: string;
}

export interface LessonAsrState {
  tier: LessonAsrTier;
  preferredChannel: LessonTranscriptChannel;
  freeApiConfigured: boolean;
  companionConfigured: boolean;
  online: boolean;
  pendingCount: number;
  /** 电脑伴侣在线且 SenseVoice 代转能力就绪（自动默认启用）。 */
  companionAsr: boolean;
  /** 电脑伴侣在线且已配 AI / 本地网关，可用于免 Key 生成概览。 */
  companionAiChat: boolean;
  lastError?: string;
}

export interface LessonAsrTranscribeResult {
  segment: LessonAsrSegment | null;
  tier: LessonAsrTier;
  text?: string;
  queued?: PendingLessonRecording;
  degraded?: boolean;
  reason?: string;
}

export interface LessonAsrFlushResult {
  transcribed: LessonAsrSegment[];
  remaining: number;
  failed: number;
  tier: LessonAsrTier;
}

export interface LessonOverviewInput extends LessonEndPayload {
  spaceId?: string;
  lessonId?: string;
  sessionId?: string;
}

export interface LessonOverviewSavePayload {
  input: LessonOverviewInput;
  overview: LessonOverview;
  markdown: string;
  source: 'ai' | 'local';
}

export interface AiPromptMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LessonAsrPipelineOptions {
  sessionId?: string;
  spaceId?: string;
  lessonId?: string;
  preferredChannel?: LessonTranscriptChannel;
  fetch?: typeof fetch;
  now?: () => number;
  isOnline?: () => boolean;
  getFreeApiConfig?: () => LessonFreeAsrConfig | null | Promise<LessonFreeAsrConfig | null>;
  getCompanionConfig?: () =>
    | LessonCompanionConfig
    | null
    | Promise<LessonCompanionConfig | null>;
  /** 电脑伴侣失联时刷新连接（探测 LAN / VPN / P2P 跨网端点）并返回最新配置。 */
  refreshCompanionConfig?: () =>
    | LessonCompanionConfig
    | null
    | Promise<LessonCompanionConfig | null>;
  isCompanionOnline?: (config: LessonCompanionConfig) => boolean | Promise<boolean>;
  /** 电脑伴侣能力握手（默认复用 bridge/companionCapabilities 的 fetchCompanionCapabilities）。 */
  getCompanionCapabilities?: () =>
    | LessonCompanionCapabilities
    | null
    | Promise<LessonCompanionCapabilities | null>;
  savePendingRecording?: (recording: PendingLessonRecording) => Promise<void> | void;
  listPendingRecordings?: () => Promise<PendingLessonRecording[]> | PendingLessonRecording[];
  removePendingRecording?: (id: string) => Promise<void> | void;
  prepareRecorderOnlyChunk?: (
    chunk: LessonAsrChunk,
    meta: { sessionId?: string; reason?: string; now: number }
  ) => PendingLessonRecording | Promise<PendingLessonRecording>;
  completeAi?: (
    messages: AiPromptMessage[],
    opts: { signal?: AbortSignal; maxTokens?: number; spaceId?: string }
  ) => Promise<string>;
  buildLocalOverview?: (payload: LessonEndPayload) => LessonOverview | Promise<LessonOverview>;
  saveLessonOverview?: (
    payload: LessonOverviewSavePayload
  ) => Promise<string | void> | string | void;
  onStateChange?: (state: LessonAsrState) => void;
}

interface RemoteContext {
  online: boolean;
  freeApi: LessonFreeAsrConfig | null;
  companion: LessonCompanionConfig | null;
  companionOnline: boolean;
  capabilities: LessonCompanionCapabilities | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  return typeof error === 'string' && error.trim() ? error.trim() : '请求失败';
}

function createAbortError(message: string): Error {
  if (typeof DOMException !== 'undefined') return new DOMException(message, 'AbortError');
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function isAbortLike(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!error || typeof error !== 'object') return false;
  return (error as { name?: unknown }).name === 'AbortError';
}

function throwIfAborted(signal: AbortSignal | undefined, message = '已取消转写'): void {
  if (signal?.aborted) throw createAbortError(message);
}

function mergeSignals(
  external: AbortSignal | undefined,
  internal: AbortSignal | undefined
): AbortSignal | undefined {
  const signals = [external, internal].filter((item): item is AbortSignal => Boolean(item));
  if (signals.length === 0) return undefined;
  if (signals.length === 1) return signals[0];
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    try {
      return AbortSignal.any(signals);
    } catch {
      // fall through to manual merge
    }
  }
  const controller = new AbortController();
  const aborting = signals.find((signal) => signal.aborted);
  if (aborting) {
    controller.abort(aborting.reason);
    return controller.signal;
  }
  const listeners: Array<{ signal: AbortSignal; handler: () => void }> = [];
  const cleanup = () => {
    for (const entry of listeners) entry.signal.removeEventListener('abort', entry.handler);
  };
  for (const signal of signals) {
    const handler = () => {
      cleanup();
      controller.abort(signal.reason);
    };
    listeners.push({ signal, handler });
    signal.addEventListener('abort', handler, { once: true });
  }
  return controller.signal;
}

export function transcriptionEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (/\/audio\/transcriptions$/i.test(clean)) return clean;
  try {
    const parsed = new URL(clean);
    const path = parsed.pathname.replace(/\/+$/, '');
    return path ? `${clean}/audio/transcriptions` : `${clean}/v1/audio/transcriptions`;
  } catch {
    return `${clean}/audio/transcriptions`;
  }
}

function normalizeFreeConfig(value: unknown): LessonFreeAsrConfig | null {
  const record = asRecord(value);
  if (!record) return null;
  const baseUrl = readString(record.baseUrl ?? record.base_url ?? record.url);
  if (!baseUrl) return null;
  const apiKey = readString(record.apiKey ?? record.api_key ?? record.key);
  const model = readString(record.model);
  const language = readString(record.language);
  return {
    baseUrl,
    ...(apiKey ? { apiKey } : {}),
    ...(model ? { model } : {}),
    ...(language ? { language } : {})
  };
}

function normalizeCompanionConfig(value: unknown): LessonCompanionConfig | null {
  const record = asRecord(value);
  if (!record) return null;
  let baseUrl = readString(record.baseUrl ?? record.url);
  if (!baseUrl) {
    const active = asRecord(record.activeEndpoint);
    const endpoints = Array.isArray(record.endpoints) ? record.endpoints : [];
    baseUrl = readString(active?.url) || readString(asRecord(endpoints[0])?.url);
  }
  if (!baseUrl) return null;
  const deviceToken = readString(record.deviceToken ?? record.device_token);
  const deviceId = readString(record.deviceId ?? record.device_id);
  return {
    baseUrl,
    ...(deviceToken ? { deviceToken } : {}),
    ...(deviceId ? { deviceId } : {})
  };
}

function normalizeCapabilities(value: unknown): LessonCompanionCapabilities | null {
  const record = asRecord(value);
  if (!record) return null;
  if (record.ok === false) return null;
  return {
    ok: true,
    aiChat: record.aiChat === true,
    ...(typeof record.aiLabel === 'string' ? { aiLabel: record.aiLabel } : {}),
    gatewayOnline: record.gatewayOnline === true,
    asr: record.asr === true,
    pronunciation: record.pronunciation === true,
    otaBundle: record.otaBundle === true
  };
}

function buildCapabilitiesClientConfig(companion: LessonCompanionConfig): CompanionClientConfig {
  const endpoint = { url: companion.baseUrl.trim().replace(/\/+$/, ''), kind: 'lan' as const };
  return {
    activeEndpoint: endpoint,
    endpoints: [endpoint],
    deviceToken: companion.deviceToken ?? '',
    deviceId: companion.deviceId ?? ''
  } as unknown as CompanionClientConfig;
}

function companionAllowsAsr(ctx: RemoteContext): boolean {
  if (!ctx.companion || !ctx.companionOnline) return false;
  if (ctx.capabilities) return ctx.capabilities.asr === true;
  return true;
}

function companionAutoPrefersAsr(ctx: RemoteContext): boolean {
  return ctx.companionOnline && ctx.capabilities?.asr === true;
}

export function readStoredFreeAsrConfig(): LessonFreeAsrConfig | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(FREE_ASR_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    return normalizeFreeConfig(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function writeStoredFreeAsrConfig(config: LessonFreeAsrConfig | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const normalized = config ? normalizeFreeConfig(config) : null;
    if (!normalized) {
      localStorage.removeItem(FREE_ASR_CONFIG_STORAGE_KEY);
      return;
    }
    localStorage.setItem(FREE_ASR_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage restrictions
  }
}

function defaultOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

async function defaultCompanionConfig(): Promise<LessonCompanionConfig | null> {
  try {
    if (typeof localStorage !== 'undefined' && !localStorage.getItem(COMPANION_CONFIG_STORAGE_KEY)) {
      return null;
    }
    const lib = await import('../../../lib');
    const getter = (lib as { getCompanionConfig?: () => unknown }).getCompanionConfig;
    if (typeof getter !== 'function') return null;
    return normalizeCompanionConfig(getter());
  } catch {
    return null;
  }
}

async function defaultRefreshCompanionConfig(): Promise<LessonCompanionConfig | null> {
  try {
    const lib = await import('../../../lib');
    const refresh = (
      lib as {
        refreshCompanionConnection?: (opts?: {
          force?: boolean;
          allowRestart?: boolean;
        }) => Promise<unknown>;
      }
    ).refreshCompanionConnection;
    if (typeof refresh !== 'function') return null;
    const result = await refresh({ force: true, allowRestart: true });
    if (!result) return null;
    const getter = (lib as { getCompanionConfig?: () => unknown }).getCompanionConfig;
    if (typeof getter !== 'function') return null;
    return normalizeCompanionConfig(getter());
  } catch {
    return null;
  }
}

const memoryPending = new Map<string, PendingLessonRecording>();
let pendingDbPromise: Promise<IDBDatabase | null> | null = null;

function openPendingDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!pendingDbPromise) {
    pendingDbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(PENDING_DB_NAME, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(PENDING_STORE_NAME)) {
            db.createObjectStore(PENDING_STORE_NAME, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return pendingDbPromise;
}

async function defaultSavePendingRecording(recording: PendingLessonRecording): Promise<void> {
  memoryPending.set(recording.id, recording);
  const db = await openPendingDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PENDING_STORE_NAME, 'readwrite');
      tx.objectStore(PENDING_STORE_NAME).put(recording);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function defaultListPendingRecordings(): Promise<PendingLessonRecording[]> {
  const records = new Map(memoryPending);
  const db = await openPendingDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(PENDING_STORE_NAME, 'readonly');
        const request = tx.objectStore(PENDING_STORE_NAME).getAll();
        request.onsuccess = () => {
          for (const item of request.result as PendingLessonRecording[]) {
            if (item?.id) records.set(item.id, item);
          }
          resolve();
        };
        request.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return [...records.values()].sort(
    (a, b) => a.timeMs - b.timeMs || a.createdAt - b.createdAt
  );
}

async function defaultRemovePendingRecording(id: string): Promise<void> {
  memoryPending.delete(id);
  const db = await openPendingDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PENDING_STORE_NAME, 'readwrite');
      tx.objectStore(PENDING_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function guessAudioExtension(mime: string): string {
  if (/opus|ogg/i.test(mime)) return 'ogg';
  if (/mpeg|mp3/i.test(mime)) return 'mp3';
  if (/wav/i.test(mime)) return 'wav';
  if (/webm/i.test(mime)) return 'webm';
  if (/mp4|m4a|aac/i.test(mime)) return 'm4a';
  return 'ogg';
}

function buildAudioFormData(chunk: LessonAsrChunk): FormData {
  const mime = chunk.mime?.trim() || chunk.blob.type || RECORDER_ONLY_MIME;
  const fileName =
    chunk.fileName?.trim() ||
    `lesson-${Math.max(0, Math.round(chunk.timeMs))}.${guessAudioExtension(mime)}`;
  const form = new FormData();
  form.append('file', chunk.blob, fileName);
  return form;
}

function readTranscriptField(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const record = asRecord(value);
  if (!record) return null;
  for (const key of ['text', 'transcript', 'transcription', 'result']) {
    const field = record[key];
    if (typeof field === 'string') return field;
    const nested = readTranscriptField(field);
    if (nested !== null) return nested;
  }
  if (Array.isArray(record.segments)) {
    const parts = record.segments
      .map((segment) => readTranscriptField(segment)?.trim() ?? '')
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
  }
  return null;
}

async function parseTranscriptResponse(res: Response): Promise<string> {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
  const text = readTranscriptField(parsed);
  if (text === null) throw new Error('转写接口返回了无法识别的数据');
  return text.trim();
}

function extractErrorDetail(value: unknown): string {
  const record = asRecord(value);
  if (!record) return '';
  const error = record.error;
  if (typeof error === 'string') return error.trim();
  const errorRecord = asRecord(error);
  if (errorRecord && typeof errorRecord.message === 'string') return errorRecord.message.trim();
  if (typeof record.message === 'string') return record.message.trim();
  return '';
}

async function httpErrorMessage(res: Response): Promise<string> {
  let detail = '';
  try {
    const raw = (await res.text()).trim();
    if (raw) {
      try {
        detail = extractErrorDetail(JSON.parse(raw) as unknown) || raw.slice(0, 160);
      } catch {
        detail = raw.slice(0, 160);
      }
    }
  } catch {
    // ignore body read failure
  }
  return `HTTP ${res.status}${detail ? `：${detail}` : ''}`;
}

function extractCompanionAiContent(value: unknown): string {
  if (typeof value === 'string') return value;
  const record = asRecord(value);
  if (!record) return '';
  if (typeof record.content === 'string' && record.content) return record.content;
  if (Array.isArray(record.choices)) {
    const choice = asRecord(record.choices[0]);
    if (choice) {
      const message = asRecord(choice.message);
      const delta = asRecord(choice.delta);
      if (typeof message?.content === 'string' && message.content) return message.content;
      if (typeof delta?.content === 'string' && delta.content) return delta.content;
      if (typeof choice.text === 'string' && choice.text) return choice.text;
    }
  }
  const message = asRecord(record.message);
  if (typeof message?.content === 'string' && message.content) return message.content;
  if (typeof record.text === 'string' && record.text) return record.text;
  const delta = asRecord(record.delta);
  if (typeof delta?.content === 'string' && delta.content) return delta.content;
  if (typeof record.delta === 'string' && record.delta) return record.delta;
  if (record.data) return extractCompanionAiContent(record.data);
  return '';
}

function parseCompanionAiSse(raw: string): string {
  let out = '';
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      out += extractCompanionAiContent(JSON.parse(payload) as unknown);
    } catch {
      // ignore malformed SSE chunk
    }
  }
  return out;
}

async function parseCompanionAiChatResponse(res: Response): Promise<string> {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('电脑伴侣 AI 返回了空内容');
  const contentType = (res.headers?.get?.('content-type') ?? '').toLowerCase();
  if (contentType.includes('text/event-stream') || /^data:/m.test(trimmed)) {
    const streamed = parseCompanionAiSse(raw).trim();
    if (streamed) return streamed;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
  const content = extractCompanionAiContent(parsed).trim();
  if (content) return content;
  const detail = extractErrorDetail(parsed);
  if (detail) throw new Error(detail);
  throw new Error('电脑伴侣 AI 返回了无法识别的数据');
}

async function defaultCompleteAi(
  messages: AiPromptMessage[],
  opts: { signal?: AbortSignal; maxTokens?: number; spaceId?: string }
): Promise<string> {
  const lib = await import('../../../lib');
  const getter = (lib as { getAiSettings?: () => unknown }).getAiSettings;
  const settings = typeof getter === 'function' ? getter() : null;
  if (!settings) throw new Error('尚未配置 AI 接口');
  const streamComplete = lib.streamComplete;
  if (typeof streamComplete !== 'function') throw new Error('AI 接口不可用');
  return streamComplete(settings as Parameters<typeof streamComplete>[0], messages, {
    maxTokens: opts.maxTokens ?? OVERVIEW_MAX_TOKENS,
    temperature: 0.2,
    signal: opts.signal,
    feature: 'lesson',
    spaceId: opts.spaceId
  });
}

async function defaultLocalOverview(payload: LessonEndPayload): Promise<LessonOverview> {
  const { buildLocalLessonOverview } = await import('./MobileClassOverviewCard.svelte');
  return buildLocalLessonOverview(payload);
}

async function defaultSaveLessonOverview(payload: LessonOverviewSavePayload): Promise<string | void> {
  const { input, overview, markdown } = payload;
  let lessonId = input.lessonId;
  try {
    const lib = await import('../../../lib');
    const createLesson = (lib as { createLesson?: (value: unknown) => Promise<unknown> }).createLesson;
    const updateLesson = (
      lib as { updateLesson?: (id: string, patch: unknown) => Promise<unknown> }
    ).updateLesson;
    if (typeof createLesson === 'function' && typeof updateLesson === 'function') {
      if (!lessonId && input.spaceId) {
        const created = asRecord(
          await createLesson({
            spaceId: input.spaceId,
            title: input.title?.trim() || '课堂记录',
            status: 'pending'
          })
        );
        lessonId = readString(created?.id) || undefined;
      }
      if (lessonId) {
        await updateLesson(lessonId, { draftMarkdown: markdown });
      }
    }
  } catch {
    // Dexie 不可用时仍保留下面的本机快照
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const key = `lo.mobile.lesson.overview.v1.${lessonId ?? input.sessionId ?? 'latest'}`;
      localStorage.setItem(
        key,
        JSON.stringify({
          title: input.title,
          spaceId: input.spaceId,
          lessonId,
          sessionId: input.sessionId,
          overview,
          markdown,
          savedAt: Date.now()
        })
      );
    }
  } catch {
    // ignore storage restrictions
  }
  return lessonId;
}

const OVERVIEW_SYSTEM_PROMPT = `你是 Learning OS 的课堂整理助手。根据学生提供的课堂实时转写、速记锚点和板书清单，整理本课知识概览，只输出一个 JSON 对象。字段：
- topics：数组，每项 {"timeMs": 毫秒时间, "title": "简短主题", "summary": "一句话要点", "segmentId": "对应转写段落 id"}
- confusions：数组，每项 {"timeMs": 毫秒时间, "text": "没听懂的内容", "segmentId": "对应段落 id", "hint": "如何回看或弄懂"}
- examPoints：字符串数组，提炼考点、重点和老师强调
- homework：字符串数组，提炼作业、习题、预习和待办
内容依据提供的课堂材料整理，timeMs 使用输入中的毫秒时间。`;

export function buildLessonOverviewPrompt(input: LessonOverviewInput): AiPromptMessage[] {
  const segments = [...input.segments]
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((segment) => ({ id: segment.id, timeMs: segment.timeMs, text: segment.text }));
  const anchors = [...input.anchors]
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((anchor) => ({
      timeMs: anchor.timeMs,
      tag: anchor.tag,
      label: LESSON_MARK_LABELS[anchor.tag],
      text: anchor.text ?? '',
      segmentId: anchor.segmentId ?? ''
    }));
  const boardPhotos = [...input.photos]
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((photo) => ({
      id: photo.id,
      timeMs: photo.timeMs,
      caption: photo.caption ?? '',
      hasImage: Boolean(photo.src)
    }));
  return [
    { role: 'system', content: OVERVIEW_SYSTEM_PROMPT },
    {
      role: 'user',
      content: JSON.stringify(
        {
          title: input.title ?? '',
          durationMs: input.durationMs,
          anchors,
          segments,
          boardPhotos
        },
        null,
        2
      )
    }
  ];
}

function parseJsonObjectFromAi(raw: string): Record<string, unknown> | null {
  const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!stripped) return null;
  const candidates: string[] = [];
  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1];
  if (fenced) candidates.push(fenced.trim());
  const start = stripped.indexOf('{');
  if (start >= 0) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < stripped.length; i += 1) {
      const ch = stripped[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          candidates.push(stripped.slice(start, i + 1));
          break;
        }
      }
    }
  }
  candidates.push(stripped);
  for (const candidate of candidates) {
    try {
      const record = asRecord(JSON.parse(candidate));
      if (record) return record;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    let text = '';
    if (typeof item === 'string') text = item.trim();
    else {
      const record = asRecord(item);
      if (record) {
        text = readString(
          record.text ?? record.title ?? record.content ?? record.summary ?? record.label
        );
      }
    }
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function normalizeTimeMs(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.round(value));
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Math.max(0, Math.round(Number(trimmed)));
    const clock = trimmed.match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
    if (clock) {
      const hours = clock[1] ? Number(clock[1]) : 0;
      const minutes = Number(clock[2]);
      const seconds = Number(clock[3]);
      return Math.max(0, Math.round((hours * 3600 + minutes * 60 + seconds) * 1000));
    }
  }
  return Math.max(0, Math.round(fallback));
}

function mergeAnchorMarks(
  base: {
    confusions: LessonOverviewConfusion[];
    examPoints: string[];
    homework: string[];
  },
  input: LessonOverviewInput,
  segmentById: Map<string, LessonTranscriptSegment>
): { confusions: LessonOverviewConfusion[]; examPoints: string[]; homework: string[] } {
  const confusions = base.confusions.map((item) => ({ ...item }));
  const examPoints = [...base.examPoints];
  const homework = [...base.homework];
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  const anchors = [...input.anchors].sort((a, b) => a.timeMs - b.timeMs);
  for (const anchor of anchors) {
    const anchorText = normalize(
      anchor.text ?? (anchor.segmentId ? segmentById.get(anchor.segmentId)?.text ?? '' : '')
    );
    if (anchor.tag === 'confused') {
      const covered = confusions.some(
        (item) =>
          Boolean(anchor.segmentId && item.segmentId === anchor.segmentId) ||
          Boolean(anchorText && normalize(item.text).includes(anchorText))
      );
      if (!covered) {
        confusions.push({
          id: `anchor-confusion-${anchor.id}`,
          timeMs: anchor.timeMs,
          text: anchorText || '此处标记为没听懂',
          ...(anchor.segmentId ? { segmentId: anchor.segmentId } : {}),
          hint: '可向 Ice 定向拆解这个卡点'
        });
      }
    } else if (anchor.tag === 'important') {
      const keyword = anchorText || '老师强调';
      if (!examPoints.some((item) => normalize(item).includes(keyword))) {
        examPoints.push(anchorText ? `老师强调：${anchorText}` : '老师强调的重点');
      }
    } else if (anchor.tag === 'revisit') {
      const keyword = anchorText || '回头再看';
      if (!homework.some((item) => normalize(item).includes(keyword))) {
        homework.push(anchorText ? `回头再看：${anchorText}` : '回头再看标记段落');
      }
    }
  }
  confusions.sort((a, b) => a.timeMs - b.timeMs);
  return { confusions, examPoints, homework };
}

export function parseLessonOverviewResponse(
  raw: string,
  input: LessonOverviewInput,
  now = Date.now()
): LessonOverview | null {
  const obj = parseJsonObjectFromAi(raw);
  if (!obj) return null;
  const structuredKeys = ['topics', 'confusions', 'examPoints', 'exam_points', 'homework'];
  if (!structuredKeys.some((key) => Array.isArray(obj[key]))) return null;

  const segments = [...input.segments].sort((a, b) => a.timeMs - b.timeMs);
  const segmentById = new Map(segments.map((segment) => [segment.id, segment]));
  const findSegmentId = (rawId: unknown, timeMs: number): string | undefined => {
    const id = readString(rawId);
    if (id && segmentById.has(id)) return id;
    let best: LessonTranscriptSegment | undefined;
    let bestDiff = 1500;
    for (const segment of segments) {
      const diff = Math.abs(segment.timeMs - timeMs);
      if (diff <= bestDiff) {
        bestDiff = diff;
        best = segment;
      }
    }
    return best?.id;
  };

  const topics: LessonOverviewTopic[] = [];
  const rawTopics = Array.isArray(obj.topics) ? obj.topics : [];
  for (const entry of rawTopics) {
    const record = asRecord(entry);
    if (!record) continue;
    const title = readString(record.title ?? record.topic ?? record.name ?? record.summary ?? record.text);
    if (!title) continue;
    const rawTime = record.timeMs ?? record.time_ms ?? record.time ?? record.startMs;
    const segmentId = findSegmentId(
      record.segmentId ?? record.segment_id,
      normalizeTimeMs(rawTime, 0)
    );
    const fallbackTime = segmentId
      ? segmentById.get(segmentId)?.timeMs
      : segments[topics.length]?.timeMs;
    const timeMs = normalizeTimeMs(rawTime, fallbackTime ?? 0);
    const summary = readString(record.summary ?? record.detail ?? record.description);
    topics.push({
      id: `ai-topic-${topics.length + 1}`,
      timeMs,
      title,
      ...(summary && summary !== title ? { summary } : {}),
      ...(segmentId ? { segmentId } : {})
    });
  }

  const confusions: LessonOverviewConfusion[] = [];
  const rawConfusions = Array.isArray(obj.confusions) ? obj.confusions : [];
  for (const entry of rawConfusions) {
    const record = asRecord(entry);
    if (!record) continue;
    const text = readString(record.text ?? record.title ?? record.content ?? record.summary);
    if (!text) continue;
    const rawTime = record.timeMs ?? record.time_ms ?? record.time ?? record.startMs;
    const segmentId = findSegmentId(
      record.segmentId ?? record.segment_id,
      normalizeTimeMs(rawTime, 0)
    );
    const fallbackTime = segmentId ? segmentById.get(segmentId)?.timeMs : undefined;
    const timeMs = normalizeTimeMs(rawTime, fallbackTime ?? 0);
    const hint = readString(record.hint ?? record.suggestion ?? record.advice);
    confusions.push({
      id: `ai-confusion-${confusions.length + 1}`,
      timeMs,
      text,
      ...(hint ? { hint } : {}),
      ...(segmentId ? { segmentId } : {})
    });
  }

  if (topics.length === 0 && segments.some((segment) => segment.text.trim().length > 0)) {
    return null;
  }

  const merged = mergeAnchorMarks(
    {
      confusions,
      examPoints: readStringList(obj.examPoints ?? obj.exam_points),
      homework: readStringList(obj.homework ?? obj.tasks ?? obj.todos)
    },
    input,
    segmentById
  );

  return {
    title: readString(obj.title) || input.title,
    durationMs: input.durationMs,
    generatedAt: now,
    pendingSync: false,
    topics,
    confusions: merged.confusions,
    examPoints: merged.examPoints,
    homework: merged.homework,
    boardGallery: [...input.photos]
      .sort((a, b) => a.timeMs - b.timeMs)
      .map((photo: LessonBoardPhoto) => ({ ...photo }))
  };
}

function formatOverviewTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function renderLessonOverviewMarkdown(overview: LessonOverview): string {
  const lines: string[] = [];
  lines.push(`# ${overview.title?.trim() || '本课知识概览'}`);
  if (typeof overview.durationMs === 'number') {
    lines.push(`- 课堂时长：${formatOverviewTime(overview.durationMs)}`);
  }
  if (typeof overview.generatedAt === 'number') {
    lines.push(`- 生成时间：${new Date(overview.generatedAt).toLocaleString('zh-CN')}`);
  }
  if (overview.pendingSync) {
    lines.push('', '> 当前为离线本机整理结果，联网后可重新生成完整 AI 概览。');
  }
  lines.push('', '## 核心知识脉络');
  if (overview.topics.length === 0) lines.push('- 本课暂无转写内容');
  else {
    for (const topic of overview.topics) {
      lines.push(
        `- [${formatOverviewTime(topic.timeMs)}] ${topic.title}${topic.summary ? `：${topic.summary}` : ''}`
      );
    }
  }
  lines.push('', '## 没听懂的卡点');
  if (overview.confusions.length === 0) lines.push('- 本课没有标记「没听懂」的卡点');
  else {
    for (const item of overview.confusions) {
      lines.push(
        `- [${formatOverviewTime(item.timeMs)}] ${item.text}${item.hint ? `（${item.hint}）` : ''}`
      );
    }
  }
  lines.push('', '## 考点与重点');
  if (overview.examPoints.length === 0) lines.push('- 暂无');
  else for (const point of overview.examPoints) lines.push(`- ${point}`);
  lines.push('', '## 作业与待办');
  if (overview.homework.length === 0) lines.push('- 暂无');
  else for (const task of overview.homework) lines.push(`- ${task}`);
  lines.push('', '## 板书画廊');
  if (overview.boardGallery.length === 0) lines.push('- 本课暂无板书照片');
  else {
    for (const photo of overview.boardGallery) {
      lines.push(
        `- [${formatOverviewTime(photo.timeMs)}] ${photo.caption?.trim() || photo.id}${photo.src ? '（已保存原图）' : ''}`
      );
    }
  }
  return lines.join('\n');
}

export class LessonAsrPipeline {
  private readonly options: LessonAsrPipelineOptions;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private sessionId: string | undefined;
  private spaceId: string | undefined;
  private lessonId: string | undefined;
  private preferredChannel: LessonTranscriptChannel;
  private activeAbort = new AbortController();
  private seq = 0;
  private state: LessonAsrState;
  private capabilitiesCache: { at: number; value: LessonCompanionCapabilities | null } | null = null;

  constructor(options: LessonAsrPipelineOptions = {}) {
    this.options = options;
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.now = options.now ?? (() => Date.now());
    this.sessionId = options.sessionId;
    this.spaceId = options.spaceId;
    this.lessonId = options.lessonId;
    this.preferredChannel = options.preferredChannel ?? 'free-api';
    this.state = {
      tier:
        this.preferredChannel === 'recorder-only'
          ? 'recorder-only'
          : this.preferredChannel === 'companion'
            ? 'companion'
            : 'free-api',
      preferredChannel: this.preferredChannel,
      freeApiConfigured: false,
      companionConfigured: false,
      companionAsr: false,
      companionAiChat: false,
      online: true,
      pendingCount: 0
    };
  }

  getState(): LessonAsrState {
    return { ...this.state };
  }

  setPreferredChannel(channel: LessonTranscriptChannel): void {
    this.preferredChannel = channel;
    if (channel === 'recorder-only') this.updateState({ tier: 'recorder-only' });
    else this.updateState({});
  }

  /** 取消当前进行中的转写 / 补转 / 概览生成请求。 */
  cancel(): void {
    const controller = this.activeAbort;
    if (!controller.signal.aborted) {
      controller.abort(createAbortError('已取消课堂转写'));
    }
    this.activeAbort = new AbortController();
  }

  async refreshState(): Promise<LessonAsrState> {
    const ctx = await this.resolveRemoteContext();
    const pending = await this.loadPending();
    const tier = this.effectiveTier(ctx, this.preferredChannel);
    this.updateState({
      tier,
      ...this.contextState(ctx),
      pendingCount: pending.length
    });
    return this.getState();
  }

  /** 清除能力缓存并重新向电脑伴侣握手（手动刷新能力绿灯时调用）。 */
  async refreshCompanionCapabilities(): Promise<LessonCompanionCapabilities | null> {
    this.capabilitiesCache = null;
    const online = this.checkOnline();
    if (!online) return null;
    const companion = await this.resolveCompanionConfig();
    if (!companion) return null;
    const companionOnline = await this.checkCompanionOnline(companion, online);
    if (!companionOnline) return null;
    return this.resolveCompanionCapabilities(companion);
  }

  async transcribeChunk(
    chunk: LessonAsrChunk,
    opts: { signal?: AbortSignal; channel?: LessonTranscriptChannel } = {}
  ): Promise<LessonAsrTranscribeResult> {
    const signal = mergeSignals(opts.signal, this.activeAbort.signal);
    throwIfAborted(signal);
    const channel = opts.channel ?? this.preferredChannel;
    const online = this.checkOnline();
    const freeApi = await this.resolveFreeConfig();
    let companionCtx: RemoteContext | undefined;
    const ensureCompanionContext = async (): Promise<RemoteContext> => {
      if (companionCtx) return companionCtx;
      const resolvedCompanion = await this.resolveCompanionConfig();
      const resolvedCompanionOnline = await this.checkCompanionOnline(resolvedCompanion, online);
      const capabilities = resolvedCompanionOnline
        ? await this.resolveCompanionCapabilities(resolvedCompanion)
        : null;
      companionCtx = {
        online,
        freeApi,
        companion: resolvedCompanion,
        companionOnline: resolvedCompanionOnline,
        capabilities
      };
      return companionCtx;
    };
    const baseCtx: RemoteContext = {
      online,
      freeApi,
      companion: null,
      companionOnline: false,
      capabilities: null
    };
    throwIfAborted(signal);
    const planCtx = channel === 'recorder-only' ? baseCtx : await ensureCompanionContext();
    throwIfAborted(signal);

    const reasons: string[] = [];
    for (const tier of this.tierOrder(channel, planCtx)) {
      throwIfAborted(signal);
      const ctx = planCtx;
      if (tier === 'recorder-only') {
        const reason =
          reasons.length > 0
            ? reasons.join('；')
            : channel === 'recorder-only'
              ? '已选择超省电纯录音模式'
              : '无可用的远程转写通道';
        const queued = await this.enqueueRecorderOnly(chunk, reason);
        this.updateState({
          tier: 'recorder-only',
          ...this.contextState(ctx),
          pendingCount: this.state.pendingCount + 1,
          lastError: reasons.length > 0 ? reason : undefined
        });
        return {
          segment: null,
          tier: 'recorder-only',
          queued,
          degraded: channel !== 'recorder-only' && reasons.length > 0,
          reason
        };
      }
      const attempt = await this.transcribeWithTier(tier, chunk, signal, ctx);
      throwIfAborted(signal);
      if (attempt.ok) {
        const segment = this.createSegment(chunk, attempt.text, tier);
        this.updateState({
          tier,
          ...this.contextState(ctx),
          lastError: undefined
        });
        return { segment, tier, text: attempt.text };
      }
      reasons.push(attempt.reason);
    }

    const fallbackReason = reasons.join('；') || '无可用的远程转写通道';
    const queued = await this.enqueueRecorderOnly(chunk, fallbackReason);
    this.updateState({
      tier: 'recorder-only',
      ...this.contextState(planCtx),
      pendingCount: this.state.pendingCount + 1,
      lastError: fallbackReason
    });
    return {
      segment: null,
      tier: 'recorder-only',
      queued,
      degraded: true,
      reason: fallbackReason
    };
  }

  /** 连回电脑或恢复网络后，一键补转离线排队的纯录音切片。 */
  async flushPendingRecordings(
    opts: { signal?: AbortSignal; channel?: LessonTranscriptChannel } = {}
  ): Promise<LessonAsrFlushResult> {
    const signal = mergeSignals(opts.signal, this.activeAbort.signal);
    throwIfAborted(signal, '已取消补转');
    const ctx = await this.resolveRemoteContext();
    const pending = (await this.loadPending())
      .slice()
      .sort((a, b) => a.timeMs - b.timeMs || a.createdAt - b.createdAt);
    const result: LessonAsrFlushResult = {
      transcribed: [],
      remaining: pending.length,
      failed: 0,
      tier: this.effectiveTier(
        ctx,
        this.preferredChannel === 'recorder-only' ? 'companion' : this.preferredChannel
      )
    };
    if (pending.length === 0) {
      this.updateState({
        ...this.contextState(ctx),
        pendingCount: 0
      });
      return result;
    }
    const order = this.remoteBackfillOrder(opts.channel, ctx);
    const hasRemote =
      ctx.online &&
      order.some((tier) =>
        tier === 'free-api' ? Boolean(ctx.freeApi) : companionAllowsAsr(ctx)
      );
    if (!hasRemote) {
      result.tier = 'recorder-only';
      this.updateState({
        tier: 'recorder-only',
        ...this.contextState(ctx),
        pendingCount: pending.length
      });
      return result;
    }

    for (const recording of pending) {
      throwIfAborted(signal, '已取消补转');
      if (!recording.blob) {
        result.failed += 1;
        await this.markPendingFailed(recording, '缺少离线录音数据');
        continue;
      }
      const chunk: LessonAsrChunk = {
        id: recording.id,
        timeMs: recording.timeMs,
        ...(typeof recording.durationMs === 'number'
          ? { durationMs: recording.durationMs }
          : {}),
        blob: recording.blob,
        mime: recording.mime,
        ...(recording.fileName ? { fileName: recording.fileName } : {})
      };
      const reasons: string[] = [];
      let succeeded = false;
      for (const tier of order) {
        throwIfAborted(signal, '已取消补转');
        if (!ctx.online) {
          reasons.push('当前处于离线状态');
          continue;
        }
        if (tier === 'companion' && !ctx.companion) {
          reasons.push('电脑伴侣未配对');
          continue;
        }
        if (tier === 'companion' && !ctx.companionOnline) {
          reasons.push('电脑伴侣不在线');
          continue;
        }
        if (tier === 'companion' && ctx.capabilities && ctx.capabilities.asr !== true) {
          reasons.push('电脑端未开启 SenseVoice 转写');
          continue;
        }
        if (tier === 'free-api' && !ctx.freeApi) {
          reasons.push('未配置免费转写接口');
          continue;
        }
        const attempt = await this.transcribeWithTier(tier, chunk, signal, ctx);
        if (attempt.ok) {
          result.transcribed.push({
            id: `backfill-${recording.id}`,
            timeMs: recording.timeMs,
            ...(typeof recording.durationMs === 'number'
              ? { durationMs: recording.durationMs }
              : {}),
            text: attempt.text,
            tier
          });
          result.tier = tier;
          result.remaining = pending.length - result.transcribed.length;
          await this.removePending(recording.id);
          this.updateState({
            tier,
            ...this.contextState(ctx),
            pendingCount: result.remaining,
            lastError: undefined
          });
          succeeded = true;
          break;
        }
        reasons.push(attempt.reason);
      }
      if (!succeeded) {
        result.failed += 1;
        await this.markPendingFailed(recording, reasons.join('；') || '补转失败');
      }
    }
    result.remaining = pending.length - result.transcribed.length;
    this.updateState({
      ...this.contextState(ctx),
      pendingCount: result.remaining,
      ...(result.transcribed.length > 0 ? {} : { tier: 'recorder-only' as const })
    });
    return result;
  }

  async generateLessonOverview(
    input: LessonOverviewInput,
    opts: { signal?: AbortSignal } = {}
  ): Promise<LessonOverview> {
    const signal = mergeSignals(opts.signal, this.activeAbort.signal);
    throwIfAborted(signal, '已取消概览生成');
    this.sessionId = input.sessionId ?? this.sessionId;
    this.spaceId = input.spaceId ?? this.spaceId;
    this.lessonId = input.lessonId ?? this.lessonId;

    let overview: LessonOverview | null = null;
    let source: 'ai' | 'local' = 'local';
    const complete = this.options.completeAi ?? defaultCompleteAi;
    const messages = buildLessonOverviewPrompt(input);

    // 优先级：已配对电脑伴侣 AI（支持局域网 / USB / P2P 跨网）优先，本机 API 直连兜底。
    try {
      const companionCtx = await this.resolveCompanionAiContext();
      if (companionCtx) {
        const requestOpts = {
          signal,
          maxTokens: OVERVIEW_MAX_TOKENS,
          temperature: 0.2
        };
        let raw: string | null = null;
        try {
          raw = await this.requestCompanionAiChat(companionCtx.companion, messages, requestOpts);
        } catch (error) {
          if (isAbortLike(error, signal)) throw createAbortError('已取消概览生成');
          raw = null;
        }
        if (raw === null) {
          try {
            raw = await this.retryCompanionAiChat(messages, requestOpts);
          } catch (error) {
            if (isAbortLike(error, signal)) throw createAbortError('已取消概览生成');
            raw = null;
          }
        }
        throwIfAborted(signal, '已取消概览生成');
        if (raw !== null) {
          const parsed = parseLessonOverviewResponse(raw, input, this.now());
          if (parsed) {
            overview = parsed;
            source = 'ai';
          }
        }
      }
    } catch (error) {
      if (isAbortLike(error, signal)) throw createAbortError('已取消概览生成');
      overview = null;
    }

    // 电脑伴侣不可用 / 未配 AI / 执行失败时，回退本机 API 直连。
    if (!overview) {
      try {
        const raw = await complete(messages, {
          signal,
          maxTokens: OVERVIEW_MAX_TOKENS,
          spaceId: input.spaceId
        });
        throwIfAborted(signal, '已取消概览生成');
        const parsed = parseLessonOverviewResponse(raw, input, this.now());
        if (!parsed) throw new Error('AI 返回的概览格式无法解析');
        overview = parsed;
        source = 'ai';
      } catch (error) {
        if (isAbortLike(error, signal)) throw createAbortError('已取消概览生成');
        overview = null;
      }
    }

    if (!overview) {
      const builder = this.options.buildLocalOverview ?? defaultLocalOverview;
      const local = await builder(input);
      overview = {
        ...local,
        generatedAt: local.generatedAt ?? this.now(),
        pendingSync: true
      };
      source = 'local';
    }
    throwIfAborted(signal, '已取消概览生成');

    const markdown = renderLessonOverviewMarkdown(overview);
    const save = this.options.saveLessonOverview ?? defaultSaveLessonOverview;
    try {
      await save({ input, overview, markdown, source });
    } catch {
      // 概览仍返回给界面；下次联网补成时会再次写入本地课程记录
    }
    return overview;
  }

  private async resolveRemoteContext(): Promise<RemoteContext> {
    const online = this.checkOnline();
    const freeApi = await this.resolveFreeConfig();
    const companion = await this.resolveCompanionConfig();
    const companionOnline = await this.checkCompanionOnline(companion, online);
    const capabilities = companionOnline
      ? await this.resolveCompanionCapabilities(companion)
      : null;
    return { online, freeApi, companion, companionOnline, capabilities };
  }

  private async resolveCompanionAiContext(): Promise<{
    companion: LessonCompanionConfig;
    capabilities: LessonCompanionCapabilities;
  } | null> {
    const online = this.checkOnline();
    if (!online) return null;
    let companion = await this.resolveCompanionConfig();
    if (!companion) return null;
    let companionOnline = await this.checkCompanionOnline(companion, online);
    if (!companionOnline) return null;
    let capabilities = await this.resolveCompanionCapabilities(companion);
    if (!capabilities) {
      // 端点可能因换网/热点失效：刷新 LAN / VPN / P2P 端点后再握手一次。
      const refreshed = await this.refreshCompanionEndpoint();
      if (refreshed) {
        companion = refreshed;
        companionOnline = await this.checkCompanionOnline(companion, online);
        capabilities = companionOnline
          ? await this.resolveCompanionCapabilities(companion, { force: true })
          : null;
      }
    }
    if (!companionOnline || !capabilities || capabilities.aiChat !== true) return null;
    return { companion, capabilities };
  }

  /** 电脑 AI 请求失败后刷新连接并重试一次；无可用刷新（或刷新失败）时返回 null。 */
  private async retryCompanionAiChat(
    messages: AiPromptMessage[],
    opts: { maxTokens?: number; temperature?: number; signal?: AbortSignal } = {}
  ): Promise<string | null> {
    const refreshed = await this.refreshCompanionEndpoint();
    if (!refreshed) return null;
    const online = this.checkOnline();
    if (!online) return null;
    const companionOnline = await this.checkCompanionOnline(refreshed, online);
    if (!companionOnline) return null;
    const capabilities = await this.resolveCompanionCapabilities(refreshed, { force: true });
    if (!capabilities || capabilities.aiChat !== true) return null;
    return this.requestCompanionAiChat(refreshed, messages, opts);
  }

  private async refreshCompanionEndpoint(): Promise<LessonCompanionConfig | null> {
    try {
      if (this.options.refreshCompanionConfig) {
        return normalizeCompanionConfig(await this.options.refreshCompanionConfig());
      }
      // 测试/调用方显式注入伴侣配置但未注入刷新钩子时不做隐式网络探测。
      if (this.options.getCompanionConfig) return null;
      return await defaultRefreshCompanionConfig();
    } catch {
      return null;
    }
  }

  private async resolveCompanionCapabilities(
    companion: LessonCompanionConfig | null,
    opts: { force?: boolean } = {}
  ): Promise<LessonCompanionCapabilities | null> {
    if (!companion) return null;
    const customGetter = this.options.getCompanionCapabilities;
    // 测试或调用方自行注入伴侣配置而未注入能力握手时，保持未知能力（兼容旧行为）。
    if (!customGetter && this.options.getCompanionConfig) return null;
    const now = this.now();
    if (
      !opts.force &&
      this.capabilitiesCache &&
      now - this.capabilitiesCache.at < CAPABILITIES_CACHE_TTL_MS
    ) {
      return this.capabilitiesCache.value;
    }
    let value: LessonCompanionCapabilities | null = null;
    try {
      if (customGetter) {
        value = normalizeCapabilities(await customGetter());
      } else {
        const mod = await import('../../bridge/companionCapabilities');
        const fetchCapabilities = mod.fetchCompanionCapabilities;
        if (typeof fetchCapabilities === 'function') {
          const raw = await fetchCapabilities({
            config: buildCapabilitiesClientConfig(companion),
            ...(this.options.fetch ? { fetchImpl: this.fetchImpl } : {}),
            ...(opts.force ? { force: true } : {})
          });
          value = normalizeCapabilities(raw);
        }
      }
    } catch {
      value = null;
    }
    this.capabilitiesCache = { at: now, value };
    return value;
  }

  private async requestCompanionAiChat(
    config: LessonCompanionConfig,
    messages: AiPromptMessage[],
    opts: { maxTokens?: number; temperature?: number; signal?: AbortSignal } = {}
  ): Promise<string> {
    const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
    const url = `${baseUrl}${COMPANION_AI_CHAT_PATH}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream'
    };
    if (config.deviceToken) headers.Authorization = `Bearer ${config.deviceToken}`;
    if (config.deviceId) headers['X-LO-Device-Id'] = config.deviceId;
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        messages: messages.map((message) => ({ role: message.role, content: message.content })),
        stream: false,
        temperature: opts.temperature ?? 0.2,
        maxTokens: opts.maxTokens ?? OVERVIEW_MAX_TOKENS
      }),
      signal: opts.signal
    });
    if (!res.ok) throw new Error(await httpErrorMessage(res));
    return parseCompanionAiChatResponse(res);
  }

  private contextState(
    ctx: RemoteContext
  ): Pick<
    LessonAsrState,
    'online' | 'freeApiConfigured' | 'companionConfigured' | 'companionAsr' | 'companionAiChat'
  > {
    return {
      online: ctx.online,
      freeApiConfigured: Boolean(ctx.freeApi),
      companionConfigured: Boolean(ctx.companion),
      companionAsr: companionAllowsAsr(ctx),
      companionAiChat: Boolean(ctx.companionOnline && ctx.capabilities?.aiChat === true)
    };
  }

  private async checkCompanionOnline(
    companion: LessonCompanionConfig | null,
    online: boolean
  ): Promise<boolean> {
    if (!online || !companion) return false;
    try {
      const check = this.options.isCompanionOnline ?? (() => true);
      return Boolean(await check(companion));
    } catch {
      return false;
    }
  }

  private checkOnline(): boolean {
    try {
      return this.options.isOnline ? this.options.isOnline() : defaultOnline();
    } catch {
      return false;
    }
  }

  private async resolveFreeConfig(): Promise<LessonFreeAsrConfig | null> {
    try {
      const getter = this.options.getFreeApiConfig ?? readStoredFreeAsrConfig;
      return normalizeFreeConfig(await getter());
    } catch {
      return null;
    }
  }

  private async resolveCompanionConfig(): Promise<LessonCompanionConfig | null> {
    try {
      const getter = this.options.getCompanionConfig ?? defaultCompanionConfig;
      return normalizeCompanionConfig(await getter());
    } catch {
      return null;
    }
  }

  private effectiveTier(ctx: RemoteContext, channel: LessonTranscriptChannel): LessonAsrTier {
    if (channel === 'recorder-only' || !ctx.online) return 'recorder-only';
    if (channel === 'companion') {
      if (companionAllowsAsr(ctx)) return 'companion';
      if (ctx.freeApi) return 'free-api';
      return 'recorder-only';
    }
    if (companionAutoPrefersAsr(ctx)) return 'companion';
    if (ctx.freeApi) return 'free-api';
    if (companionAllowsAsr(ctx)) return 'companion';
    return 'recorder-only';
  }

  private tierOrder(channel: LessonTranscriptChannel, ctx: RemoteContext): LessonAsrTier[] {
    if (channel === 'recorder-only') return ['recorder-only'];
    if (channel === 'companion') {
      if (ctx.capabilities && ctx.capabilities.asr !== true) {
        return ['free-api', 'recorder-only'];
      }
      return ['companion', 'free-api', 'recorder-only'];
    }
    if (companionAutoPrefersAsr(ctx)) return ['companion', 'free-api', 'recorder-only'];
    if (ctx.capabilities && ctx.capabilities.asr !== true) {
      return ['free-api', 'recorder-only'];
    }
    return ['free-api', 'companion', 'recorder-only'];
  }

  private remoteBackfillOrder(
    channel: LessonTranscriptChannel | undefined,
    ctx: RemoteContext
  ): Array<'free-api' | 'companion'> {
    const requested =
      channel === 'recorder-only'
        ? 'companion'
        : channel ?? this.preferredChannel;
    return this.tierOrder(requested === 'recorder-only' ? 'companion' : requested, ctx).filter(
      (tier): tier is 'free-api' | 'companion' => tier !== 'recorder-only'
    );
  }

  private async transcribeWithTier(
    tier: 'free-api' | 'companion',
    chunk: LessonAsrChunk,
    signal: AbortSignal | undefined,
    ctx: RemoteContext
  ): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (!ctx.online) return { ok: false, reason: '当前处于离线状态' };
    if (tier === 'free-api') {
      if (!ctx.freeApi) return { ok: false, reason: '未配置免费转写接口' };
      try {
        const text = await this.requestFreeApi(ctx.freeApi, chunk, signal);
        throwIfAborted(signal);
        return { ok: true, text };
      } catch (error) {
        if (isAbortLike(error, signal)) throw createAbortError('已取消转写');
        return { ok: false, reason: `免费转写接口失败：${errorMessage(error)}` };
      }
    }
    if (!ctx.companion) return { ok: false, reason: '电脑伴侣未配对' };
    if (!ctx.companionOnline) return { ok: false, reason: '电脑伴侣不在线' };
    if (ctx.capabilities && ctx.capabilities.asr !== true) {
      return { ok: false, reason: '电脑端未开启 SenseVoice 转写' };
    }
    try {
      const text = await this.requestCompanion(ctx.companion, chunk, signal);
      throwIfAborted(signal);
      return { ok: true, text };
    } catch (error) {
      if (isAbortLike(error, signal)) throw createAbortError('已取消转写');
      return { ok: false, reason: `电脑伴侣代算失败：${errorMessage(error)}` };
    }
  }

  private async requestFreeApi(
    config: LessonFreeAsrConfig,
    chunk: LessonAsrChunk,
    signal?: AbortSignal
  ): Promise<string> {
    const endpoint = transcriptionEndpoint(config.baseUrl);
    const form = buildAudioFormData(chunk);
    form.set('model', config.model?.trim() || DEFAULT_FREE_ASR_MODEL);
    form.set('language', config.language?.trim() || 'zh');
    form.set('response_format', 'json');
    const headers: Record<string, string> = {};
    if (config.apiKey?.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    const res = await this.fetchImpl(endpoint, { method: 'POST', headers, body: form, signal });
    if (!res.ok) throw new Error(await httpErrorMessage(res));
    return parseTranscriptResponse(res);
  }

  private async requestCompanion(
    config: LessonCompanionConfig,
    chunk: LessonAsrChunk,
    signal?: AbortSignal
  ): Promise<string> {
    const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
    const url = `${baseUrl}${COMPANION_ASR_PATH}`;
    const form = buildAudioFormData(chunk);
    form.set('language', 'auto');
    form.set('timeMs', String(Math.max(0, Math.round(chunk.timeMs))));
    if (typeof chunk.durationMs === 'number') {
      form.set('durationMs', String(Math.max(0, Math.round(chunk.durationMs))));
    }
    const headers: Record<string, string> = {};
    if (config.deviceToken) headers.Authorization = `Bearer ${config.deviceToken}`;
    if (config.deviceId) headers['X-LO-Device-Id'] = config.deviceId;
    const res = await this.fetchImpl(url, { method: 'POST', headers, body: form, signal });
    if (!res.ok) throw new Error(await httpErrorMessage(res));
    return parseTranscriptResponse(res);
  }

  private createSegment(
    chunk: LessonAsrChunk,
    text: string,
    tier: LessonAsrTier
  ): LessonAsrSegment {
    const timeMs = Math.max(0, Math.round(chunk.timeMs));
    this.seq += 1;
    return {
      id: chunk.id?.trim() || `asr-${this.now()}-${this.seq}`,
      timeMs,
      ...(typeof chunk.durationMs === 'number'
        ? { durationMs: Math.max(0, Math.round(chunk.durationMs)) }
        : {}),
      text: text.trim(),
      tier
    };
  }

  private async enqueueRecorderOnly(
    chunk: LessonAsrChunk,
    reason?: string
  ): Promise<PendingLessonRecording> {
    const now = this.now();
    const prepared = this.options.prepareRecorderOnlyChunk
      ? await this.options.prepareRecorderOnlyChunk(chunk, {
          ...(this.sessionId ? { sessionId: this.sessionId } : {}),
          ...(reason ? { reason } : {}),
          now
        })
      : createRecorderOnlyRecording(chunk, this.sessionId, now, reason);
    await this.savePending(prepared);
    return prepared;
  }

  private async loadPending(): Promise<PendingLessonRecording[]> {
    try {
      const loader = this.options.listPendingRecordings ?? defaultListPendingRecordings;
      const list = await loader();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  private async savePending(recording: PendingLessonRecording): Promise<void> {
    const saver = this.options.savePendingRecording ?? defaultSavePendingRecording;
    await saver(recording);
  }

  private async removePending(id: string): Promise<void> {
    const remover = this.options.removePendingRecording ?? defaultRemovePendingRecording;
    await remover(id);
  }

  private async markPendingFailed(
    recording: PendingLessonRecording,
    lastError: string
  ): Promise<void> {
    try {
      await this.savePending({ ...recording, status: 'failed', lastError });
    } catch {
      // 保留待补转队列，下次继续重试
    }
  }

  private updateState(patch: Partial<LessonAsrState>): void {
    this.state = {
      ...this.state,
      ...patch,
      preferredChannel: this.preferredChannel
    };
    try {
      this.options.onStateChange?.(this.getState());
    } catch {
      // ignore listener errors
    }
  }
}

function createRecorderOnlyRecording(
  chunk: LessonAsrChunk,
  sessionId: string | undefined,
  now: number,
  reason: string | undefined
): PendingLessonRecording {
  const timeMs = Math.max(0, Math.round(chunk.timeMs));
  const id =
    chunk.id?.trim() ||
    `recorder-${sessionId ?? 'session'}-${timeMs}-${Math.random().toString(36).slice(2, 8)}`;
  const mime =
    chunk.mime && /opus/i.test(chunk.mime)
      ? chunk.mime
      : RECORDER_ONLY_MIME;
  return {
    id,
    ...(sessionId ? { sessionId } : {}),
    timeMs,
    ...(typeof chunk.durationMs === 'number'
      ? { durationMs: Math.max(0, Math.round(chunk.durationMs)) }
      : {}),
    mime,
    fileName: chunk.fileName?.trim() || `lesson-${timeMs}.ogg`,
    sampleRate: RECORDER_ONLY_SAMPLE_RATE,
    channels: 1,
    codec: RECORDER_ONLY_CODEC,
    blob: chunk.blob,
    createdAt: now,
    status: 'pending',
    ...(reason ? { lastError: reason } : {})
  };
}

import { createStreamHapticController } from './streamHaptics';
import type { IceOrbMood } from '../../bridge';
import {
  fetchCompanionCapabilities as defaultFetchCompanionCapabilities,
  type CompanionCapabilities
} from '../../bridge/companionCapabilities';
import {
  cancelCompanionTask,
  createCompanionTask,
  shouldDelegateToDesktop,
  waitForCompanionTask
} from '../../bridge/companionTasks';
import type {
  AiMessage,
  AiSettings,
  CompanionClientConfig,
  CompanionTask,
  StreamCompleteOptions
} from '../../../lib';

export const NOT_CONFIGURED_AI_MESSAGE =
  '还没有配置 AI 接口。请连接电脑伴侣免配置使用电脑端 AI，或前往「设置」填写接口地址与密钥。';

export const COMPANION_AI_FORWARD_PATH = '/api/v1/ai-forward';
export const COMPANION_AI_CHAT_PATH = '/api/v1/companion/ai/chat';

export interface MobileIceMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  streaming?: boolean;
  toolNote?: string;
  error?: boolean;
  needsSetup?: boolean;
}

export interface MobileIceRuntimeState {
  messages: MobileIceMessage[];
  busy: boolean;
  thinking: boolean;
  /** Persisted chat session currently shown; null until the first completed turn. */
  sessionId: string | null;
}

export interface MobileIceActivity {
  kind: 'reading' | 'lesson' | 'english' | 'other';
  label: string;
  articleId?: string;
  articleTitle?: string;
  /** 手机端已知的当前内容节选；电脑端资料库缺少该资料时作为兜底。 */
  excerpt?: string;
}

export interface MobileIceSendOptions {
  contextLabel?: string;
  contextDetail?: string;
  /** 用户当前正在做什么（如正在阅读某篇文章），随请求同步给电脑端。 */
  activity?: MobileIceActivity | null;
}

export interface MobileIceChatHistory {
  createSession(title: string): Promise<string | null>;
  saveTurn(input: { sessionId: string; userContent: string; assistantContent: string }): Promise<void>;
}

export interface MobileIceRuntimeDeps {
  isConfigured(): boolean;
  getSettings(): AiSettings | null;
  streamComplete(
    settings: AiSettings,
    messages: AiMessage[],
    opts: StreamCompleteOptions
  ): Promise<string>;
  getCompanionConfig?: () => CompanionClientConfig | null;
  /** 刷新电脑伴侣连接（探测 LAN / VPN / P2P 跨网端点）并返回最新配置；失败返回 null。 */
  refreshCompanionConfig?: (opts?: { force?: boolean }) => Promise<CompanionClientConfig | null>;
  fetchCompanionCapabilities?: (
    config: CompanionClientConfig | null | undefined,
    opts?: { fetchImpl?: typeof fetch; force?: boolean; timeoutMs?: number }
  ) => Promise<CompanionCapabilities | null>;
  chatHistory?: MobileIceChatHistory;
  fetchImpl?: typeof fetch;
}

export interface CreateMobileIceRuntimeOptions {
  systemPrompt?: string;
  tools?: unknown[];
  temperature?: number;
  maxTokens?: number;
  /** Poll interval while waiting for a desktop-delegated task (tests may shorten it). */
  delegationPollMs?: number;
  deps?: Partial<MobileIceRuntimeDeps>;
  onStateChange?: (state: MobileIceRuntimeState) => void;
  onMoodChange?: (mood: IceOrbMood) => void;
  onSetupRequired?: () => void;
}

export interface MobileIceRuntime {
  getState(): MobileIceRuntimeState;
  send(text: string, opts?: MobileIceSendOptions): Promise<void>;
  stop(): void;
  notifyToolDone(note?: string): void;
  /** Load an existing (local or synced desktop) conversation and continue it in place. */
  openSession(sessionId: string, messages: MobileIceMessage[]): boolean;
  /** Clear the conversation so the next turn creates a brand-new session. */
  startNewSession(): boolean;
  dispose(): void;
}

export interface CompanionAiForwardRequest {
  url: string;
  init: RequestInit;
}

export interface CompanionStreamOptions {
  onDelta?: (delta: string, full: string) => void;
  onToolDelta?: (calls: unknown[]) => void;
  tools?: unknown[];
  temperature?: number;
  maxTokens?: number;
  activity?: MobileIceActivity | null;
  signal?: AbortSignal;
}

function isAborted(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const rec = error as { name?: string; code?: string };
  return rec.name === 'AbortError' || rec.code === 'aborted';
}

/**
 * 直连 AI 失败时，只有网络层错误（断网、跨域/明文拦截）才值得改走已配对电脑伴侣转发；
 * 参数、密钥、配额等业务错误原样返回，避免无意义重试。
 */
export function shouldFallbackToCompanion(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const rec = error as { name?: string; code?: string };
  if (isAborted(error)) return false;
  return rec.code === 'network' || rec.code === 'cors' || rec.name === 'TypeError';
}

export function formatAiError(error: unknown): string {
  if (error && typeof error === 'object') {
    const rec = error as { code?: string; message?: string; name?: string };
    if (rec.code === 'no-key') return NOT_CONFIGURED_AI_MESSAGE;
    if (rec.code === 'network') return rec.message?.trim() || '无法连接 AI 服务，请检查网络后重试';
    if (rec.code === 'cors') return rec.message?.trim() || '浏览器无法访问 AI 服务，请检查接口地址';
    if (rec.name === 'AbortError' || rec.code === 'aborted') return '已停止生成';
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message;
  }
  if (typeof error === 'string' && error.trim()) return error;
  return '回复失败，请稍后重试。';
}

const MAX_ACTIVITY_EXCERPT_CHARS = 6000;

function clipText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function serializeMobileActivity(
  activity: MobileIceActivity | null | undefined
): Record<string, string> | undefined {
  if (!activity) return undefined;
  const text = (value: unknown, max: number) =>
    typeof value === 'string' ? value.trim().slice(0, max) : '';
  const label = text(activity.label, 200);
  const articleId = text(activity.articleId, 256);
  const articleTitle = text(activity.articleTitle, 200);
  const excerpt = text(activity.excerpt, MAX_ACTIVITY_EXCERPT_CHARS);
  const kind = ['reading', 'lesson', 'english', 'other'].includes(activity.kind)
    ? activity.kind
    : 'other';
  if (!label && !articleId && !articleTitle && !excerpt) return undefined;
  return {
    kind,
    ...(label ? { label } : {}),
    ...(articleId ? { articleId } : {}),
    ...(articleTitle ? { articleTitle } : {}),
    ...(excerpt ? { excerpt } : {})
  };
}

function buildActivityContextLine(activity: MobileIceActivity | null | undefined): string {
  if (!activity) return '';
  const title = typeof activity.articleTitle === 'string' ? activity.articleTitle.trim() : '';
  const label = (typeof activity.label === 'string' ? activity.label.trim() : '') || (title ? `正在阅读《${title}》` : '');
  if (!label) return '';
  const bits = [label];
  const articleId = typeof activity.articleId === 'string' ? activity.articleId.trim() : '';
  if (articleId) bits.push(`资料编号：${articleId}`);
  let line = `当前用户状态：${bits.join(' · ')}`;
  const excerpt = typeof activity.excerpt === 'string' ? activity.excerpt.trim() : '';
  if (excerpt) line += `\n资料节选：${clipText(excerpt, MAX_ACTIVITY_EXCERPT_CHARS)}`;
  return line;
}

function buildRequestMessages(
  history: MobileIceMessage[],
  text: string,
  opts: MobileIceSendOptions,
  systemPrompt: string | undefined
): AiMessage[] {
  const out: AiMessage[] = [];
  const contextLines: string[] = [];
  if (opts.contextLabel) {
    contextLines.push(
      `当前页面上下文：${opts.contextLabel}${opts.contextDetail ? ` · ${opts.contextDetail}` : ''}`
    );
  }
  const activityLine = buildActivityContextLine(opts.activity);
  if (activityLine) contextLines.push(activityLine);
  const system = [systemPrompt?.trim() ?? '', ...contextLines].filter(Boolean).join('\n\n');
  if (system) out.push({ role: 'system', content: system });
  for (const msg of history) {
    if (msg.streaming || msg.error || msg.needsSetup) continue;
    if (!msg.content.trim()) continue;
    out.push({ role: msg.role, content: msg.content });
  }
  out.push({ role: 'user', content: text });
  return out;
}

function selectCompanionEndpoint(
  config: CompanionClientConfig | null | undefined
): { url: string } | null {
  if (!config || !config.deviceToken) return null;
  if (config.activeEndpoint?.url) return config.activeEndpoint;
  const endpoints = Array.isArray(config.endpoints) ? config.endpoints : [];
  return endpoints.find((endpoint) => Boolean(endpoint?.url)) ?? null;
}

export function buildCompanionAiForwardRequest(
  config: CompanionClientConfig | null | undefined,
  settings: AiSettings,
  messages: AiMessage[],
  opts: {
    tools?: unknown[];
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
  } = {}
): CompanionAiForwardRequest | null {
  if (!config) return null;
  const endpoint = selectCompanionEndpoint(config);
  if (!endpoint) return null;
  const baseUrl = settings.baseUrl.trim().replace(/\/+$/, '');
  const apiKey = settings.gateway ? '' : settings.apiKey.trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream, application/json',
    Authorization: `Bearer ${config.deviceToken}`,
    'X-LO-Device-Id': config.deviceId,
    'X-AI-Target': `${baseUrl}/chat/completions`
  };
  if (apiKey) headers['X-AI-Authorization'] = `Bearer ${apiKey}`;
  if (settings.gateway) headers['X-LO-Gateway'] = '1';
  return {
    url: `${endpoint.url.replace(/\/+$/, '')}${COMPANION_AI_FORWARD_PATH}`,
    init: {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: settings.model,
        messages,
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxTokens ?? 2048,
        ...(opts.tools?.length ? { tools: opts.tools } : {}),
        stream: true
      }),
      signal: opts.signal
    }
  };
}

export function buildCompanionAiChatRequest(
  config: CompanionClientConfig | null | undefined,
  messages: AiMessage[],
  opts: {
    temperature?: number;
    maxTokens?: number;
    activity?: MobileIceActivity | null;
    signal?: AbortSignal;
  } = {}
): CompanionAiForwardRequest | null {
  if (!config || !config.deviceToken) return null;
  const endpoint = selectCompanionEndpoint(config);
  if (!endpoint) return null;
  const activity = serializeMobileActivity(opts.activity);
  return {
    url: `${endpoint.url.replace(/\/+$/, '')}${COMPANION_AI_CHAT_PATH}`,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        Authorization: `Bearer ${config.deviceToken}`,
        'X-LO-Device-Id': config.deviceId
      },
      body: JSON.stringify({
        messages,
        stream: true,
        temperature: opts.temperature ?? 0.2,
        maxTokens: opts.maxTokens ?? 2048,
        ...(activity ? { activity } : {})
      }),
      signal: opts.signal
    }
  };
}

export async function streamViaCompanionAiChat(
  config: CompanionClientConfig | null | undefined,
  messages: AiMessage[],
  opts: CompanionStreamOptions = {},
  fetchImpl?: typeof fetch
): Promise<string> {
  const request = buildCompanionAiChatRequest(config, messages, opts);
  if (!request) throw new Error('电脑伴侣尚未配对或缺少可用连接地址。');
  const doFetch =
    fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) throw new Error('当前环境不支持网络请求');
  let response: Response;
  try {
    response = await doFetch(request.url, request.init);
  } catch (error) {
    if (isAborted(error) || opts.signal?.aborted) throw error;
    throw new Error('无法连接电脑伴侣，请确认同一局域网或 USB 转发已建立。');
  }
  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    const error = new Error(extractCompanionError(bodyText, response.status)) as Error & {
      status?: number;
      code?: string;
    };
    error.status = response.status;
    try {
      const parsed = JSON.parse(bodyText) as { error?: { code?: unknown } };
      if (typeof parsed?.error?.code === 'string') error.code = parsed.error.code;
    } catch {
      // plain text error body
    }
    throw error;
  }
  return consumeCompanionStream(response, opts);
}

function extractOpenAiText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  let out = '';
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.text === 'string') out += rec.text;
    else if (rec.text && typeof rec.text === 'object') {
      const textObj = rec.text as Record<string, unknown>;
      if (typeof textObj.value === 'string') out += textObj.value;
    } else if (typeof rec.content === 'string') out += rec.content;
  }
  return out;
}

function parseCompanionPayload(
  payload: string,
  state: { full: string; done: boolean },
  opts: CompanionStreamOptions
): void {
  if (payload === '[DONE]') {
    state.done = true;
    return;
  }
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    return;
  }
  if (!data || typeof data !== 'object') return;
  if (data.error) {
    const err = data.error;
    const message =
      typeof err === 'string'
        ? err
        : err && typeof err === 'object' && typeof (err as Record<string, unknown>).message === 'string'
          ? String((err as Record<string, unknown>).message)
          : '';
    throw new Error(message || '电脑伴侣转发 AI 回复失败');
  }
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const choice = (choices[0] ?? {}) as Record<string, unknown>;
  const delta = (choice.delta ?? choice.message ?? data.message ?? data.delta ?? {}) as Record<
    string,
    unknown
  >;
  const toolCalls = delta.tool_calls;
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    opts.onToolDelta?.(toolCalls);
  }
  const chunk = extractOpenAiText(delta.content);
  if (chunk) {
    state.full += chunk;
    opts.onDelta?.(chunk, state.full);
  }
}

async function consumeCompanionStream(
  response: Response,
  opts: CompanionStreamOptions
): Promise<string> {
  const state = { full: '', done: false };
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  const isExplicitJson =
    contentType.includes('application/json') && !contentType.includes('text/event-stream');

  if (isExplicitJson || !response.body || typeof response.body.getReader !== 'function') {
    const bodyText = await response.text();
    if (isExplicitJson) {
      parseCompanionPayload(bodyText.trim(), state, opts);
    } else {
      for (const rawLine of bodyText.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        parseCompanionPayload(line.slice(5).trim(), state, opts);
        if (state.done) break;
      }
    }
  } else {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    try {
      while (!state.done) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          parseCompanionPayload(trimmed.slice(5).trim(), state, opts);
          if (state.done) break;
        }
      }
      buffer += decoder.decode();
      const tail = buffer.trim();
      if (!state.done && tail.startsWith('data:')) {
        parseCompanionPayload(tail.slice(5).trim(), state, opts);
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel failure
      }
      try {
        reader.releaseLock();
      } catch {
        // ignore lock release failure
      }
    }
  }

  const text = state.full.trim();
  if (!text) throw new Error('电脑伴侣没有返回可读取的 AI 回复');
  return text;
}

function extractCompanionError(bodyText: string, status: number): string {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const err = parsed?.error;
    if (typeof err === 'string') detail = err;
    else if (err && typeof err === 'object') {
      const rec = err as Record<string, unknown>;
      if (typeof rec.message === 'string') detail = rec.message;
    }
    if (!detail && typeof parsed?.message === 'string') detail = parsed.message;
  } catch {
    // plain text or empty body
  }
  if (status === 401 || status === 403) {
    return detail || '电脑伴侣授权失效，请到「电脑伴侣与同步」重新配对。';
  }
  if (detail) return detail;
  if (status === 502 || status === 504) {
    return '电脑伴侣无法连接 AI 服务，请检查电脑端网络与 AI 接口设置。';
  }
  return `电脑伴侣转发 AI 请求失败（HTTP ${status}）`;
}

export async function streamViaCompanion(
  config: CompanionClientConfig | null | undefined,
  settings: AiSettings,
  messages: AiMessage[],
  opts: CompanionStreamOptions = {},
  fetchImpl?: typeof fetch
): Promise<string> {
  const request = buildCompanionAiForwardRequest(config, settings, messages, opts);
  if (!request) throw new Error('电脑伴侣尚未配对或缺少可用连接地址。');
  const doFetch =
    fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) throw new Error('当前环境不支持网络请求');
  let response: Response;
  try {
    response = await doFetch(request.url, request.init);
  } catch (error) {
    if (isAborted(error) || opts.signal?.aborted) throw error;
    throw new Error('无法连接电脑伴侣，请确认同一局域网或 USB 转发已建立。');
  }
  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(extractCompanionError(bodyText, response.status));
  }
  return consumeCompanionStream(response, opts);
}

function defaultChatHistory(): MobileIceChatHistory {
  return {
    async createSession(title: string): Promise<string | null> {
      try {
        const lib = (await import('../../../lib')) as unknown as {
          createChatSession?: (input: {
            title: string;
            origin: 'ice';
            client: 'mobile';
            sourceMode: 'chat';
          }) => Promise<{ id: string }>;
        };
        if (typeof lib.createChatSession !== 'function') return null;
        const session = await lib.createChatSession({
          title,
          origin: 'ice',
          client: 'mobile',
          sourceMode: 'chat'
        });
        return session?.id ?? null;
      } catch {
        return null;
      }
    },
    async saveTurn(input) {
      try {
        const lib = (await import('../../../lib')) as unknown as {
          saveChatTurn?: (value: typeof input) => Promise<void>;
        };
        if (typeof lib.saveChatTurn === 'function') await lib.saveChatTurn(input);
      } catch {
        // Persistence is best effort; the in-memory conversation still works.
      }
    }
  };
}

async function resolveDefaultDeps(
  overrides: Partial<MobileIceRuntimeDeps> | undefined
): Promise<MobileIceRuntimeDeps> {
  const o = overrides ?? {};
  const fetchCompanionCapabilities =
    o.fetchCompanionCapabilities ??
    ((config, opts) =>
      defaultFetchCompanionCapabilities({
        config,
        fetchImpl: opts?.fetchImpl,
        force: opts?.force,
        timeoutMs: opts?.timeoutMs
      }));
  if (o.isConfigured && o.getSettings && o.streamComplete) {
    return {
      isConfigured: o.isConfigured,
      getSettings: o.getSettings,
      streamComplete: o.streamComplete,
      getCompanionConfig: o.getCompanionConfig,
      refreshCompanionConfig: o.refreshCompanionConfig ?? (async () => null),
      fetchCompanionCapabilities,
      chatHistory: o.chatHistory ?? defaultChatHistory(),
      fetchImpl:
        o.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined)
    };
  }
  const lib = await import('../../../lib');
  return {
    isConfigured: o.isConfigured ?? (() => lib.aiConfigured()),
    getSettings: o.getSettings ?? (() => lib.getAiSettings()),
    streamComplete:
      o.streamComplete ??
      ((settings, messages, opts) => lib.streamComplete(settings, messages, opts)),
    getCompanionConfig: o.getCompanionConfig ?? (() => lib.getCompanionConfig()),
    refreshCompanionConfig:
      o.refreshCompanionConfig ??
      (async (opts) => {
        try {
          const refresh = (
            lib as {
              refreshCompanionConnection?: (opts?: {
                force?: boolean;
                allowRestart?: boolean;
              }) => Promise<unknown>;
            }
          ).refreshCompanionConnection;
          if (typeof refresh !== 'function') return null;
          const result = await refresh({ force: opts?.force, allowRestart: true });
          if (!result) return null;
          const getter = lib.getCompanionConfig;
          return typeof getter === 'function' ? (getter() ?? null) : null;
        } catch {
          return null;
        }
      }),
    fetchCompanionCapabilities,
    chatHistory: o.chatHistory ?? defaultChatHistory(),
    fetchImpl:
      o.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined)
  };
}

export function createMobileIceRuntime(
  options: CreateMobileIceRuntimeOptions = {}
): MobileIceRuntime {
  const state: Omit<MobileIceRuntimeState, 'sessionId'> = {
    messages: [],
    busy: false,
    thinking: false
  };

  const controller = createStreamHapticController((mood) => {
    options.onMoodChange?.(mood);
  });

  let seq = 0;
  let turnSeq = 0;
  let activeTurnId: number | null = null;
  let activeAbort: AbortController | null = null;
  let starting = false;
  let disposed = false;
  let depsPromise: Promise<MobileIceRuntimeDeps> | null = null;
  let mobileSessionId: string | null = null;
  let sessionEpoch = 0;
  let cancelActiveDelegate: (() => void) | null = null;

  function nextId(role: 'user' | 'assistant'): string {
    seq += 1;
    return `${role}_${Date.now()}_${seq}`;
  }

  function emit() {
    options.onStateChange?.({
      messages: state.messages.map((msg) => ({ ...msg })),
      busy: state.busy,
      thinking: state.thinking,
      sessionId: mobileSessionId
    });
  }

  function openSession(sessionId: string, messages: MobileIceMessage[]): boolean {
    if (!sessionId || state.busy || starting || disposed) return false;
    sessionEpoch += 1;
    activeTurnId = null;
    activeAbort = null;
    cancelActiveDelegate = null;
    mobileSessionId = sessionId;
    state.messages = messages.map((msg) => ({ ...msg, streaming: false }));
    state.busy = false;
    state.thinking = false;
    emit();
    return true;
  }

  function startNewSession(): boolean {
    if (state.busy || starting || disposed) return false;
    sessionEpoch += 1;
    activeTurnId = null;
    activeAbort = null;
    cancelActiveDelegate = null;
    mobileSessionId = null;
    state.messages = [];
    state.busy = false;
    state.thinking = false;
    emit();
    return true;
  }

  function getDeps(): Promise<MobileIceRuntimeDeps> {
    if (!depsPromise) depsPromise = resolveDefaultDeps(options.deps);
    return depsPromise;
  }

  function appendGuidance() {
    state.messages = [
      ...state.messages,
      {
        id: nextId('assistant'),
        role: 'assistant',
        content: NOT_CONFIGURED_AI_MESSAGE,
        needsSetup: true
      }
    ];
    emit();
    options.onSetupRequired?.();
  }

  function notifyToolDone(note = '工具动作已完成') {
    if (activeTurnId === null) return;
    const lastStreaming = [...state.messages]
      .reverse()
      .find((msg) => msg.role === 'assistant' && msg.streaming);
    if (!lastStreaming) return;
    state.messages = state.messages.map((msg) =>
      msg.id === lastStreaming.id ? { ...msg, toolNote: note } : msg
    );
    emit();
    controller.onToolDone();
  }

  async function send(text: string, sendOpts: MobileIceSendOptions = {}): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed || state.busy || starting || disposed) return;
    starting = true;
    const turnEpoch = sessionEpoch;
    const adoptSessionId = (id: string | null | undefined) => {
      if (!id || disposed || turnEpoch !== sessionEpoch || mobileSessionId === id) return;
      mobileSessionId = id;
      emit();
    };

    let deps: MobileIceRuntimeDeps;
    try {
      deps = await getDeps();
    } catch {
      starting = false;
      if (disposed) return;
      state.messages = [
        ...state.messages,
        { id: nextId('user'), role: 'user', content: trimmed }
      ];
      appendGuidance();
      return;
    }
    starting = false;
    if (disposed) return;

    let configured = false;
    let settings: AiSettings | null = null;
    try {
      configured = deps.isConfigured();
      settings = configured ? deps.getSettings() : null;
    } catch {
      configured = false;
      settings = null;
    }

    const userMsg: MobileIceMessage = { id: nextId('user'), role: 'user', content: trimmed };
    let companionConfig: CompanionClientConfig | null = null;
    try {
      companionConfig = deps.getCompanionConfig?.() ?? null;
    } catch {
      companionConfig = null;
    }
    const delegation = shouldDelegateToDesktop(trimmed);
    let caps: CompanionCapabilities | null = null;
    const readCaps = async (
      config: CompanionClientConfig | null,
      force = false
    ): Promise<CompanionCapabilities | null> => {
      if (!config) return null;
      try {
        return deps.fetchCompanionCapabilities
          ? await deps.fetchCompanionCapabilities(config, {
              fetchImpl: deps.fetchImpl,
              force
            })
          : await defaultFetchCompanionCapabilities({
              config,
              fetchImpl: deps.fetchImpl,
              force,
              timeoutMs: 4000
            });
      } catch {
        return null;
      }
    };
    const refreshCompanion = async (budgetMs?: number): Promise<CompanionClientConfig | null> => {
      if (!deps.refreshCompanionConfig) return null;
      const task = deps.refreshCompanionConfig({ force: true }).catch(() => null);
      if (!budgetMs) return (await task) ?? null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeout = new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), budgetMs);
        });
        return (await Promise.race([task, timeout])) ?? null;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    const localCanChat = Boolean(configured && settings);
    if (companionConfig) {
      starting = true;
      caps = await readCaps(companionConfig, false);
      if (!caps) {
        // 端点可能因换网/热点失效：刷新 LAN / VPN / P2P 端点后再握手一次。
        const refreshed = await refreshCompanion(localCanChat ? 4500 : undefined);
        if (refreshed) {
          companionConfig = refreshed;
          caps = await readCaps(companionConfig, true);
        }
      }
      starting = false;
      if (disposed) return;
    } else if (!localCanChat) {
      state.messages = [...state.messages, userMsg];
      appendGuidance();
      return;
    }

    let delegatedTask: CompanionTask | null = null;
    if (delegation.delegate && companionConfig && caps?.desktopTasks === true) {
      starting = true;
      try {
        const activity = sendOpts.activity;
        const taskContext = activity
          ? {
              ...(activity.label || sendOpts.contextLabel
                ? { label: (activity.label || sendOpts.contextLabel || '').slice(0, 200) }
                : {}),
              ...(activity.excerpt || sendOpts.contextDetail
                ? { detail: String(activity.excerpt || sendOpts.contextDetail).slice(0, 1000) }
                : {}),
              ...(activity.articleId ? { articleId: activity.articleId.slice(0, 256) } : {}),
              ...(activity.articleTitle ? { articleTitle: activity.articleTitle.slice(0, 200) } : {})
            }
          : sendOpts.contextLabel
            ? {
                label: sendOpts.contextLabel,
                ...(sendOpts.contextDetail ? { detail: sendOpts.contextDetail } : {})
              }
            : undefined;
        delegatedTask = await createCompanionTask(
          companionConfig,
          {
            prompt: trimmed,
            kind: delegation.kind === 'text' ? 'text' : 'local',
            title: trimmed.slice(0, 32),
            ...(mobileSessionId ? { sessionId: mobileSessionId } : {}),
            ...(taskContext ? { context: taskContext } : {})
          },
          deps.fetchImpl
        );
      } catch {
        // Fall back to the direct AI / companion AI chat path when the task channel is unavailable.
        delegatedTask = null;
      } finally {
        starting = false;
      }
      if (disposed) return;
    }

    const companionCanChat = Boolean(companionConfig && caps?.aiChat === true);
    if (!delegatedTask && !companionCanChat && !settings) {
      state.messages = [...state.messages, userMsg];
      appendGuidance();
      return;
    }

    const requestMessages = buildRequestMessages(
      state.messages,
      trimmed,
      sendOpts,
      options.systemPrompt
    );
    const assistantId = nextId('assistant');
    const turn = ++turnSeq;
    activeTurnId = turn;
    const abort = new AbortController();
    activeAbort = abort;
    let full = '';

    state.busy = true;
    state.thinking = true;
    state.messages = [
      ...state.messages,
      userMsg,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        streaming: true,
        ...(delegatedTask ? { toolNote: '已交给电脑端处理…' } : {})
      }
    ];
    emit();
    controller.onStart();

    const updateAssistant = (patch: Partial<MobileIceMessage>) => {
      state.messages = state.messages.map((msg) =>
        msg.id === assistantId ? { ...msg, ...patch } : msg
      );
    };

    const onDelta = (delta: string, fullFromProvider?: string) => {
      if (activeTurnId !== turn || abort.signal.aborted) return;
      if (typeof delta !== 'string' || delta.length === 0) return;
      full = typeof fullFromProvider === 'string' ? fullFromProvider : full + delta;
      state.thinking = false;
      updateAssistant({ content: full });
      emit();
      controller.onToken(delta);
    };

    const onToolDelta = (calls: unknown[]) => {
      if (activeTurnId !== turn || abort.signal.aborted) return;
      if (!Array.isArray(calls) || calls.length === 0) return;
      updateAssistant({ toolNote: '工具动作已完成' });
      emit();
      controller.onToolDone();
    };

    const streamOpts: StreamCompleteOptions = {
      signal: abort.signal,
      feature: 'chat',
      onDelta,
      onToolDelta,
      ...(options.tools?.length ? { tools: options.tools } : {}),
      ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
      ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {})
    };

    try {
      let resultText: string;
      const callDirectApi = async (): Promise<string> => {
        if (!settings) throw new Error(NOT_CONFIGURED_AI_MESSAGE);
        try {
          return await deps.streamComplete(settings, requestMessages, streamOpts);
        } catch (error) {
          if (abort.signal.aborted || isAborted(error)) throw error;
          if (full !== '' || !shouldFallbackToCompanion(error)) throw error;
          const companion = companionConfig ?? deps.getCompanionConfig?.() ?? null;
          if (!companion) throw error;
          return await streamViaCompanion(
            companion,
            settings,
            requestMessages,
            {
              signal: abort.signal,
              tools: options.tools,
              temperature: options.temperature,
              maxTokens: options.maxTokens,
              onDelta,
              onToolDelta
            },
            deps.fetchImpl
          );
        }
      };
      if (delegatedTask && companionConfig) {
        const task = delegatedTask;
        const config = companionConfig;
        cancelActiveDelegate = () => {
          void cancelCompanionTask(config, task.id, deps.fetchImpl);
        };
        try {
          const finalTask = await waitForCompanionTask(config, task.id, {
            signal: abort.signal,
            fetchImpl: deps.fetchImpl,
            ...(options.delegationPollMs ? { pollMs: options.delegationPollMs } : {}),
            onUpdate: (update) => {
              if (activeTurnId !== turn || abort.signal.aborted) return;
              state.thinking = false;
              if (update.sessionId && turnEpoch === sessionEpoch) {
                mobileSessionId = update.sessionId;
              }
              const nextContent = typeof update.content === 'string' ? update.content : '';
              if (nextContent && nextContent !== full) {
                const delta = nextContent.startsWith(full) ? nextContent.slice(full.length) : '';
                full = nextContent;
                if (delta) controller.onToken(delta);
              }
              const note =
                update.status === 'pending'
                  ? '等待电脑端上线…'
                  : update.status === 'running'
                    ? update.progress?.trim() || '电脑端正在处理…'
                    : update.status === 'done'
                      ? '电脑端已完成，结果已同步回手机'
                      : update.status === 'cancelled'
                        ? '电脑端已取消'
                        : update.error?.trim() || '电脑端执行失败';
              updateAssistant({ content: full, toolNote: note });
              emit();
            }
          });
          if (finalTask.status === 'cancelled') {
            const cancelledError = new Error('已停止生成');
            cancelledError.name = 'AbortError';
            throw cancelledError;
          }
          if (finalTask.status === 'error') {
            throw new Error(finalTask.error?.trim() || '电脑端未能完成该任务');
          }
          resultText = (finalTask.content ?? full).trim() || '电脑端已完成任务';
          full = resultText;
          if (finalTask.sessionId && turnEpoch === sessionEpoch) {
            mobileSessionId = finalTask.sessionId;
          }
          updateAssistant({ toolNote: '电脑端已完成，结果已同步回手机' });
        } finally {
          cancelActiveDelegate = null;
        }
      } else if (companionCanChat && companionConfig) {
        const callCompanion = async (
          config: CompanionClientConfig,
          includeActivity = true
        ): Promise<string> => {
          const activity = includeActivity ? sendOpts.activity : null;
          try {
            return await streamViaCompanionAiChat(
              config,
              requestMessages,
              {
                signal: abort.signal,
                temperature: options.temperature,
                maxTokens: options.maxTokens,
                ...(activity ? { activity } : {}),
                onDelta,
                onToolDelta
              },
              deps.fetchImpl
            );
          } catch (error) {
            // 旧版电脑伴侣不识别 activity 字段会返回 400 INPUT，去掉附加上下文再试一次。
            const status =
              error && typeof error === 'object'
                ? (error as { status?: unknown }).status
                : undefined;
            if (activity && status === 400 && full === '') {
              return await streamViaCompanionAiChat(
                config,
                requestMessages,
                {
                  signal: abort.signal,
                  temperature: options.temperature,
                  maxTokens: options.maxTokens,
                  onDelta,
                  onToolDelta
                },
                deps.fetchImpl
              );
            }
            throw error;
          }
        };
        try {
          resultText = await callCompanion(companionConfig);
        } catch (error) {
          if (abort.signal.aborted || isAborted(error)) throw error;
          if (full !== '') throw error;
          const retriedConfig = await refreshCompanion(localCanChat ? 4500 : undefined);
          let retryText: string | null = null;
          if (retriedConfig) {
            companionConfig = retriedConfig;
            const retryCaps = await readCaps(companionConfig, true);
            if (retryCaps?.aiChat === true) {
              try {
                retryText = await callCompanion(companionConfig);
              } catch (retryError) {
                if (abort.signal.aborted || isAborted(retryError)) throw retryError;
                retryText = null;
              }
            }
          }
          if (retryText !== null) {
            resultText = retryText;
          } else if (settings) {
            resultText = await callDirectApi();
          } else {
            throw Object.assign(new Error(NOT_CONFIGURED_AI_MESSAGE), {
              code: 'companion-unavailable'
            });
          }
        }
      } else if (settings) {
        resultText = await callDirectApi();
      } else {
        throw Object.assign(new Error(NOT_CONFIGURED_AI_MESSAGE), {
          code: 'companion-unavailable'
        });
      }

      if (activeTurnId !== turn) return;
      const finalText = String(resultText ?? '').trim() || full.trim();
      if (!finalText) throw new Error('AI 没有返回可读取的回复');
      if (!full.trim() && finalText) controller.onToken(finalText);
      activeTurnId = null;
      activeAbort = null;
      state.busy = false;
      state.thinking = false;
      updateAssistant({ content: finalText, streaming: false });
      emit();
      controller.onDone();
      if (!delegatedTask) {
        const history = deps.chatHistory;
        const userText = trimmed;
        const conversationSessionId = mobileSessionId;
        void (async () => {
          if (!history) return;
          try {
            let targetSessionId = conversationSessionId ?? mobileSessionId;
            if (!targetSessionId) {
              targetSessionId = await history.createSession(userText.slice(0, 32));
              adoptSessionId(targetSessionId);
            }
            if (targetSessionId) {
              await history.saveTurn({
                sessionId: targetSessionId,
                userContent: userText,
                assistantContent: finalText
              });
            }
          } catch {
            // Mobile history persistence is best effort.
          }
        })();
      }
    } catch (error) {
      if (activeTurnId !== turn) return;
      activeTurnId = null;
      activeAbort = null;
      const aborted = abort.signal.aborted || isAborted(error);
      state.busy = false;
      state.thinking = false;
      if (aborted) {
        updateAssistant({ content: full.trim() || '已停止生成', streaming: false });
        emit();
        controller.onError();
        return;
      }
      const failureCode =
        error && typeof error === 'object' ? (error as { code?: string }).code : undefined;
      if (failureCode === 'companion-unavailable') {
        updateAssistant({
          content: NOT_CONFIGURED_AI_MESSAGE,
          streaming: false,
          needsSetup: true
        });
        emit();
        controller.onError();
        options.onSetupRequired?.();
        return;
      }
      const message = formatAiError(error);
      updateAssistant({
        content: full.trim() ? `${full.trim()}\n\n${message}` : message,
        streaming: false,
        error: true
      });
      emit();
      controller.onError();
    }
  }

  function stop() {
    if (activeTurnId === null) return;
    activeTurnId = null;
    const abort = activeAbort;
    activeAbort = null;
    try {
      abort?.abort();
    } catch {
      // ignore abort failures
    }
    cancelActiveDelegate?.();
    cancelActiveDelegate = null;
    state.busy = false;
    state.thinking = false;
    state.messages = state.messages.map((msg) =>
      msg.streaming
        ? { ...msg, streaming: false, content: msg.content.trim() ? msg.content : '已停止生成' }
        : msg
    );
    emit();
    controller.onError();
  }

  function dispose() {
    disposed = true;
    activeTurnId = null;
    const abort = activeAbort;
    activeAbort = null;
    try {
      abort?.abort();
    } catch {
      // ignore abort failures
    }
    cancelActiveDelegate?.();
    cancelActiveDelegate = null;
    state.busy = false;
    state.thinking = false;
    controller.dispose();
  }

  return {
    getState: () => ({
      messages: state.messages.map((msg) => ({ ...msg })),
      busy: state.busy,
      thinking: state.thinking,
      sessionId: mobileSessionId
    }),
    send,
    stop,
    notifyToolDone,
    openSession,
    startNewSession,
    dispose
  };
}

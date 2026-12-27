import {
  desktopAiForwardOrigin,
  getDesktopConfig,
  isDesktopShell
} from './desktop-env';
import { isProviderUsable, gatewayProviders, forgetGateway } from './gateway';
import { resolveTierProvider } from './model-tiers';
import { CORS_PROXY_HOSTS } from './ai-hosts';
import { accountProxySession, handleAccountFailure } from './account';
import {
  estimateTokensFromText,
  getAiBudget,
  getMonthlyAiUsage,
  hasActiveBudgetLimits,
  recordAiUsage,
  resolveAiProvider,
  resolveLegacyAiSettings,
  syncFromLegacyAiSettings
} from './ai-providers';
import {
  AccountError,
  AiError,
  type AiFeatureKind,
  type AiPreset,
  type AiSettings,
  type ContextMeaning,
  type ModelTier
} from './types';

const REQUEST_TIMEOUT_MS = 30_000;
const STREAM_IDLE_TIMEOUT_MS = 60_000;
const CONTEXT_PROMPT =
  '根据给定的英文句子解释目标词，只输出 JSON：{"meaning":"简体中文释义","pos":"词性","note":"简短的用法提示"}。释义只需一个短语，无用法提示时留空。';
const BALANCE_ERROR =
  /insufficient[\s_-]+(?:balance|funds|credits|quota)|billing[\s_-]+hard[\s_-]+limit|exhausted[\s_-]+(?:credits|quota)|(?:余额|额度)不足|额度已用完/i;

export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string };

// Apply at serialization time, after multimodal messages have produced their text parts.
// Never rewrite stored learning materials, image bytes or authentication headers.
function protectPrompt(apiKey: string) {
  return (field: string, value: unknown) => {
    if ((field !== 'content' && field !== 'text' && field !== 'arguments') || typeof value !== 'string') return value;
    const hidden = '[凭据已隐藏]';
    const text = apiKey.length >= 8 ? value.replaceAll(apiKey, hidden) : value;
    return text
      .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, hidden)
      .replace(/\bBearer[ \t]+[A-Za-z0-9._~+\/=-]{8,}/gi, hidden)
      .replace(/\bsk-[a-z0-9_-]{16,}/gi, hidden)
      .replace(/((?:\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)\b|密钥|密码)["']?\s*[:=：]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;，；}]+)/gi, '$1' + hidden);
  };
}

export interface CompleteMeta {
  feature?: AiFeatureKind;
  spaceId?: string;
  articleId?: string;
  providerId?: string;
  temperature?: number;
  skipBudgetCheck?: boolean;
  skipUsageLog?: boolean;
}

export interface StreamCompleteOptions {
  /** Optional OpenAI-compatible tools. Deltas are delivered separately from visible text. */
  tools?: unknown[];
  onToolDelta?: (calls: unknown[]) => void;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  feature?: AiFeatureKind;
  spaceId?: string;
  articleId?: string;
  providerId?: string;
  /** V1: which model tier to use when providerId is not given. */
  tier?: ModelTier;
  onDelta?: (delta: string, full: string) => void;
  /** Reasoning/thinking deltas from reasoning models, kept separate from visible text. */
  onReasoningDelta?: (delta: string, full: string) => void;
  onCompleteMeta?: (meta: {
    usage?: ParsedUsage;
    firstTokenMs?: number;
    latencyMs: number;
    finishReason?: string;
  }) => void;
}

export const AI_PRESETS: AiPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  {
    id: 'hfut-ai4s',
    label: '合肥工业大学 AI4S 平台',
    baseUrl: 'http://172.31.243.207/v1',
    model: 'DeepSeek-V4.1-Flash'
  }
];
// Any other OpenAI-compatible service (relays, gateways, other vendors) is entered by hand
// under 「第三方」 in Settings.

export function getAiSettings(): AiSettings | null {
  return gatewayProviders()[0] ?? resolveLegacyAiSettings();
}

export function setAiSettings(s: AiSettings | null): void {
  syncFromLegacyAiSettings(s);
}

export const aiConfigured = (): boolean => isProviderUsable(getAiSettings());

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

export function abortIfNeeded(signal?: AbortSignal, error?: unknown): void {
  if (signal?.aborted || asRecord(error)?.name === 'AbortError') {
    throw new AiError('aborted', '请求已取消');
  }
}

function httpErrorSummary(status: number, providerError: string): string {
  if (status === 401 || status === 403) return 'API 密钥无效或没有权限，请到设置里检查';
  if (status >= 500 && status < 600) return 'AI 服务暂时不可用，请稍后再试';
  if (status === 402 || BALANCE_ERROR.test(providerError)) return '账户余额不足或额度已用完';
  if (status === 429) return '请求太频繁或额度暂时用完，请稍后再试';
  return `AI 服务返回错误（HTTP ${status}）`;
}

function extractBalancedJsonObject(text: string): string | undefined {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return undefined;
}

function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function parseAiJson(content: string): Record<string, unknown> | undefined {
  const stripped = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!stripped) return undefined;

  const direct = parseJsonObject(stripped);
  if (direct) return direct;

  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1];
  if (fenced) {
    const parsed = parseJsonObject(fenced.trim());
    if (parsed) return parsed;
  }

  const candidate = extractBalancedJsonObject(stripped);
  if (candidate) {
    return parseJsonObject(candidate);
  }
  return undefined;
}

const isLoopback = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

let directEvalEndpointBypass = false;

/** Internal: bypass browser dev-proxy URL rewriting during headless Node evaluation. */
export function setDirectEvalEndpointBypass(enabled: boolean): void {
  directEvalEndpointBypass = enabled;
}

function hostedProxyPath(baseUrl: string): string | undefined {
  if (directEvalEndpointBypass || typeof location === 'undefined' || typeof document === 'undefined' || isLoopback(location.hostname)) return;
  try {
    const target = new URL(baseUrl.trim());
    if (target.protocol === 'https:' && !target.port && !target.username && !target.password &&
      CORS_PROXY_HOSTS.includes(target.hostname)) {
      return new URL(`api/ai-proxy/${target.hostname}${target.pathname.replace(/\/+$/, '')}/chat/completions`, document.baseURI).href;
    }
  } catch {
    // The direct request still gets the normal invalid-URL feedback.
  }
}

/**
 * Where to POST the chat request. A service on another port of this machine (e.g. wb2api at
 * http://127.0.0.1:7863/v1) usually rejects the browser's CORS preflight, so when the app itself
 * is served from this machine the request goes through the local server's `/local-ai/<port>`
 * forwarder (see vite.config.ts) instead, which is same-origin.
 */
export function chatEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  const direct = `${clean}/chat/completions`;
  if (directEvalEndpointBypass || typeof location === 'undefined' || typeof document === 'undefined') return direct;
  try {
    const target = new URL(clean);
    const here = new URL(location.href);
    if (target.protocol === 'http:' && isLoopback(target.hostname) && isLoopback(here.hostname) &&
      /^\/gw\/(workbuddy|workbuddy-intl|trae|codearts)\/v1$/.test(target.pathname)) {
      return new URL(target.pathname + '/chat/completions', here.origin).href;
    }
    if (target.protocol === 'https:' && CORS_PROXY_HOSTS.includes(target.hostname) && isLoopback(here.hostname)) {
      const path = target.pathname.replace(/\/+$/, '');
      return new URL(`ai-proxy/${target.hostname}${path}/chat/completions`, document.baseURI).href;
    }
    if (
      target.protocol === 'http:' &&
      isLoopback(target.hostname) &&
      isLoopback(here.hostname) &&
      target.port &&
      target.port !== here.port
    ) {
      const path = target.pathname.replace(/\/+$/, '');
      return new URL(`local-ai/${target.port}${path}/chat/completions`, document.baseURI).href;
    }
  } catch {
    // Not a parseable URL: let fetch report it.
  }
  return direct;
}

function buildBrowserAiFetchRequest(
  baseUrl: string,
  apiKey: string,
  isGateway: boolean | undefined,
  hosted: string | undefined,
  proxySession: AbortSignal | undefined,
  extraHeaders?: Record<string, string>
): { url: string; init: Omit<RequestInit, 'body' | 'signal'> } {
  return {
    url: proxySession ? hosted! : chatEndpoint(baseUrl),
    init: {
      method: 'POST',
      headers: {
        ...(isGateway ? { 'X-LO-Gateway': '1' } : { Authorization: `Bearer ${apiKey}` }),
        'Content-Type': 'application/json',
        ...extraHeaders,
        ...(proxySession ? { 'X-LO-Client': '1' } : {})
      },
      ...(isGateway ? { mode: 'same-origin' as const } : {}),
      redirect: 'error',
      credentials: !isGateway && proxySession ? 'same-origin' : 'omit'
    }
  };
}

async function buildDesktopAiFetchRequest(
  baseUrl: string,
  apiKey: string,
  isGateway: boolean | undefined,
  hosted: string | undefined,
  proxySession: AbortSignal | undefined,
  extraHeaders?: Record<string, string>
): Promise<{ url: string; init: Omit<RequestInit, 'body' | 'signal'> }> {
  const cfg = await getDesktopConfig();
  const origin = desktopAiForwardOrigin(baseUrl, cfg);
  if (origin) {
    const clean = baseUrl.trim().replace(/\/+$/, '');
    if (isGateway) {
      let gwPath = '';
      try {
        gwPath = new URL(clean).pathname;
      } catch {
        // Fall through to direct endpoint.
      }
      if (/^\/gw\/(workbuddy|workbuddy-intl|trae|codearts)\/v1$/.test(gwPath)) {
        return {
          url: `${origin}${gwPath}/chat/completions`,
          init: {
            method: 'POST',
            headers: { 'X-LO-Gateway': '1', 'Content-Type': 'application/json', ...extraHeaders },
            mode: 'cors',
            redirect: 'error',
            credentials: 'omit'
          }
        };
      }
    }
    if (cfg?.token) {
      return {
        url: `${origin}/api/v1/ai-forward`,
        init: {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.token}`,
            'X-AI-Target': `${clean}/chat/completions`,
            ...(apiKey ? { 'X-AI-Authorization': `Bearer ${apiKey}` } : {}),
            'Content-Type': 'application/json',
            ...extraHeaders
          },
          mode: 'cors',
          redirect: 'error',
          credentials: 'omit'
        }
      };
    }
  }
  return buildBrowserAiFetchRequest(baseUrl, apiKey, isGateway, hosted, proxySession, extraHeaders);
}

function validateBaseUrl(baseUrl: string): string {
  const clean = baseUrl.trim();
  try {
    const target = new URL(clean);
    if (!/^https?:\/\//i.test(clean) || target.username || target.password || /[?#]/.test(clean)) {
      throw new TypeError('Invalid API base URL');
    }
  } catch {
    throw new AiError('network', '请填写完整的 HTTP 或 HTTPS 接口地址，例如 https://服务商地址/v1。地址中请勿包含账号、密码、查询参数或片段');
  }
  return clean;
}

const HTML_RESPONSE_RE = /^\s*(?:<!doctype\s+html\b|<html\b)/i;
const HTML_PARSE_ERROR_MESSAGE =
  'AI 接口返回了网页内容而非对话数据，请检查接口地址是否缺少 /v1（例如 http://127.0.0.1:端口/v1）';
const LENGTH_TRUNCATED_MESSAGE =
  'AI 模型输出被长度限制截断（可能为思考模型消耗了全部 token），未生成正文回复';
const REASONING_BLOCK_TYPES = new Set(['thinking', 'reasoning', 'reasoning_content']);

class LengthTruncatedError extends AiError {
  constructor() {
    super('parse', LENGTH_TRUNCATED_MESSAGE);
  }
}

interface ExtractCompletionOptions {
  allowReasoningFallback?: boolean;
  preferDelta?: boolean;
}

interface ExtractedCompletion {
  content: string;
  reasoning: string;
  finishReason?: string;
  hasChoice: boolean;
  usedReasoningFallback: boolean;
}

function extractTextFromContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const item of value) {
      if (typeof item === 'string') {
        parts.push(item);
        continue;
      }
      const block = asRecord(item);
      if (!block) continue;
      if (typeof block.type === 'string' && REASONING_BLOCK_TYPES.has(block.type.toLowerCase())) {
        continue;
      }
      if (typeof block.text === 'string') {
        parts.push(block.text);
      } else {
        const textObj = asRecord(block.text);
        if (typeof textObj?.value === 'string') {
          parts.push(textObj.value);
        } else if (block.content !== undefined) {
          parts.push(extractTextFromContent(block.content));
        }
      }
    }
    return parts.join('');
  }
  const obj = asRecord(value);
  if (obj) {
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.value === 'string') return obj.value;
  }
  return '';
}

function extractReasoningFromBlocks(value: unknown): string {
  if (!Array.isArray(value)) return '';
  const parts: string[] = [];
  for (const item of value) {
    const block = asRecord(item);
    if (!block) continue;
    if (typeof block.type !== 'string' || !REASONING_BLOCK_TYPES.has(block.type.toLowerCase())) {
      continue;
    }
    if (typeof block.thinking === 'string') parts.push(block.thinking);
    else if (typeof block.text === 'string') parts.push(block.text);
    else if (typeof block.reasoning === 'string') parts.push(block.reasoning);
    else if (typeof block.content === 'string') parts.push(block.content);
  }
  return parts.join('');
}

function extractCompletionFromJson(
  data: Record<string, unknown>,
  opts: ExtractCompletionOptions = {}
): ExtractedCompletion {
  const first = Array.isArray(data.choices) ? asRecord(data.choices[0]) : undefined;
  const hasChoice = Boolean(first);
  const message = asRecord(first?.message);
  const delta = asRecord(first?.delta);
  const topMessage = asRecord(data.message);
  const topDelta = asRecord(data.delta);
  const finishReason = typeof first?.finish_reason === 'string'
    ? first.finish_reason
    : typeof data.stop_reason === 'string'
      ? data.stop_reason
      : undefined;

  const primaryCandidates: unknown[] = opts.preferDelta
    ? [delta?.content, message?.content]
    : [message?.content, delta?.content];

  const candidates: string[] = [
    ...primaryCandidates.map((c) => extractTextFromContent(c)),
    typeof first?.text === 'string' ? first.text : '',
    typeof data.output_text === 'string' ? data.output_text : '',
    extractTextFromContent(data.content),
    extractTextFromContent(topDelta?.text),
    extractTextFromContent(topMessage?.content),
    typeof data.response === 'string' ? data.response : ''
  ];

  let content = candidates.find((text) => text.length > 0) ?? '';

  const reasoningCandidates: string[] = opts.preferDelta
    ? [
        extractTextFromContent(delta?.reasoning_content),
        extractTextFromContent(delta?.reasoning),
        extractTextFromContent(message?.reasoning_content),
        extractTextFromContent(message?.reasoning),
        extractReasoningFromBlocks(delta?.content),
        extractReasoningFromBlocks(message?.content),
        extractReasoningFromBlocks(data.content),
        extractTextFromContent(topMessage?.thinking),
        extractTextFromContent(topDelta?.thinking)
      ]
    : [
        extractTextFromContent(message?.reasoning_content),
        extractTextFromContent(message?.reasoning),
        extractTextFromContent(delta?.reasoning_content),
        extractTextFromContent(delta?.reasoning),
        extractReasoningFromBlocks(message?.content),
        extractReasoningFromBlocks(delta?.content),
        extractReasoningFromBlocks(data.content),
        extractTextFromContent(topMessage?.thinking),
        extractTextFromContent(topDelta?.thinking)
      ];

  const reasoning = reasoningCandidates.find((text) => text.length > 0) ?? '';
  let usedReasoningFallback = false;
  if (!content.trim() && opts.allowReasoningFallback && reasoning.trim()) {
    content = reasoning;
    usedReasoningFallback = true;
  }

  return { content, reasoning, finishReason, hasChoice, usedReasoningFallback };
}

function hasTruthyErrorField(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'boolean') return value;
  const rec = asRecord(value);
  if (!rec) return false;
  return Object.values(rec).some((v) => v !== null && v !== undefined && v !== '' && v !== false);
}

function extractDetailString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value;
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => {
        if (typeof item === 'string') return item;
        const rec = asRecord(item);
        return typeof rec?.msg === 'string' ? rec.msg : typeof rec?.message === 'string' ? rec.message : '';
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join('; ');
  }
  return undefined;
}

function isBusinessErrorJson(data: Record<string, unknown>): boolean {
  if (hasTruthyErrorField(data.error)) return true;
  if (data.ok === false || data.success === false) return true;
  const hasChoices = Array.isArray(data.choices) && data.choices.length > 0;
  if (!hasChoices) {
    const extracted = extractCompletionFromJson(data);
    if (!extracted.content.trim()) {
      if (typeof data.msg === 'string' && data.msg.trim()) return true;
      if (extractDetailString(data.detail)) return true;
    }
  }
  return false;
}

function buildErrorFromData(
  status: number,
  data: Record<string, unknown> | undefined,
  fallbackBody: string,
  apiKey: string,
  proxySession?: AbortSignal
): AiError {
  const providerError = asRecord(data?.error);
  if (proxySession && !proxySession.aborted && data?.ok === false) {
    const code = status === 401 && providerError?.code === 'unauthenticated' ? 'unauthorized'
      : status === 403 && providerError?.code === 'password_change_required' ? 'password-change-required'
        : undefined;
    if (code) {
      const message = typeof providerError?.message === 'string' ? providerError.message : '请登录后再试';
      handleAccountFailure(new AccountError(code, message, status));
      return new AiError('http', message, status);
    }
  }
  const helperCode = [
    providerError?.code,
    providerError?.type,
    data?.code,
    typeof data?.error === 'string' ? data.error : undefined,
    fallbackBody
  ]
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
  const webVpnError = /webvpn_(not_logged_in|session_expired)/i.exec(helperCode)?.[1]?.toLowerCase();
  if (status === 401 && webVpnError) {
    const candidates = [
      providerError?.message,
      providerError?.msg,
      data?.message,
      data?.msg,
      extractDetailString(data?.detail)
    ];
    const rawHelperMessage = candidates.find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim() ?? '';
    const detail = apiKey ? rawHelperMessage.replaceAll(apiKey, '[已隐藏]').trim() : rawHelperMessage.trim();
    const reason = webVpnError === 'session_expired' ? 'WebVPN 登录已过期' : '尚未登录 WebVPN';
    return new AiError(
      'http',
      `合肥工业大学 AI4S 使用助手提示：${reason}，请打开「合肥工业大学AI4S使用助手」重新登录后再试${
        detail ? `（${Array.from(detail).slice(0, 120).join('')}）` : ''
      }`,
      status
    );
  }
  const providerMessage =
    providerError?.message ??
    providerError?.msg ??
    extractDetailString(providerError?.detail) ??
    (typeof data?.message === 'string' ? data.message : undefined) ??
    data?.msg ??
    extractDetailString(data?.detail) ??
    (typeof data?.error === 'string' ? data.error : undefined) ??
    (typeof providerError?.code === 'string' ? providerError.code : undefined) ??
    (typeof providerError?.type === 'string' ? providerError.type : undefined) ??
    fallbackBody;
  const rawString = typeof providerMessage === 'string' ? providerMessage : '';
  const redacted = apiKey ? rawString.replaceAll(apiKey, '[已隐藏]').trim() : rawString.trim();
  const detail = Array.from(redacted).slice(0, 120).join('');
  const errorFields = [providerError?.code, providerError?.type, data?.code, redacted]
    .filter((field) => typeof field === 'string').join(' ');
  const hint = httpErrorSummary(status, errorFields);
  return new AiError('http', detail ? `${hint}（${detail}）` : hint, status);
}

function buildHttpError(
  response: Response,
  body: string,
  apiKey: string,
  proxySession?: AbortSignal
): AiError {
  let data: Record<string, unknown> | undefined;
  try {
    data = asRecord(JSON.parse(body));
  } catch {
    // Providers can also send plain text or HTML for an HTTP error.
  }
  return buildErrorFromData(response.status, data, body, apiKey, proxySession);
}

interface ParsedUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

function extractUsage(data: Record<string, unknown> | undefined): ParsedUsage | undefined {
  const usage = asRecord(data?.usage);
  if (!usage) return undefined;
  const promptRaw = usage.prompt_tokens ?? usage.input_tokens;
  const completionRaw = usage.completion_tokens ?? usage.output_tokens;
  const prompt = typeof promptRaw === 'number' && Number.isFinite(promptRaw)
    ? Math.max(0, Math.round(promptRaw))
    : undefined;
  const completion = typeof completionRaw === 'number' && Number.isFinite(completionRaw)
    ? Math.max(0, Math.round(completionRaw))
    : undefined;
  const total = typeof usage.total_tokens === 'number' && Number.isFinite(usage.total_tokens)
    ? Math.max(0, Math.round(usage.total_tokens))
    : undefined;
  if (prompt === undefined && completion === undefined && total === undefined) return undefined;
  const p = prompt ?? 0;
  const c = completion ?? (total !== undefined ? Math.max(0, total - p) : 0);
  const t = total ?? (p + c);
  return { promptTokens: p, completionTokens: c, totalTokens: t };
}

function fallbackUsage(messages: AiMessage[], outputText: string, success: boolean): ParsedUsage {
  if (!success) return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const promptText = messages.map((m) => m.content).join('\n');
  const promptTokens = estimateTokensFromText(promptText);
  const completionTokens = estimateTokensFromText(outputText);
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens
  };
}

async function enforceBudgetIfNeeded(): Promise<void> {
  const budget = getAiBudget();
  if (!hasActiveBudgetLimits(budget) || !budget.hardStop) return;
  let usage;
  try {
    usage = await getMonthlyAiUsage();
  } catch {
    // Never break AI calls if IndexedDB is temporarily inaccessible.
    return;
  }
  if (!usage.blocked) return;
  if (usage.dailyRatio >= 1 && (budget.dailyTokenLimit || budget.dailyCostLimitUsd)) {
    throw new AiError('http', '今日 AI Token 用量已达到你在设置中配置的上限，请调整预算或明日再试', 429);
  }
  throw new AiError('http', '本月 AI Token 用量已达到你在设置中配置的上限，请调整预算或下月再试', 429);
}

function recordUsageSafely(params: {
  settings: AiSettings;
  messages: AiMessage[];
  outputText: string;
  usage?: ParsedUsage;
  latencyMs: number;
  success: boolean;
  errorCode?: string;
  feature?: AiFeatureKind;
  spaceId?: string;
  articleId?: string;
  providerId?: string;
}): void {
  void (async () => {
    try {
      const provider = resolveAiProvider(params.providerId, params.feature);
      const matched = params.providerId && provider?.id === params.providerId
        ? provider
        : (provider && provider.baseUrl.replace(/\/+$/, '') === params.settings.baseUrl.trim().replace(/\/+$/, '')
            ? provider
            : undefined);
      const counts = params.usage ?? fallbackUsage(params.messages, params.outputText, params.success);
      await recordAiUsage({
        providerId: params.providerId ?? matched?.id,
        providerLabel: matched?.label,
        model: params.settings.model,
        feature: params.feature ?? 'other',
        spaceId: params.spaceId,
        articleId: params.articleId,
        promptTokens: counts.promptTokens,
        completionTokens: counts.completionTokens,
        totalTokens: counts.totalTokens,
        latencyMs: params.latencyMs,
        success: params.success,
        errorCode: params.errorCode
      });
    } catch {
      // Logging must never interrupt or fail the main AI response.
    }
  })();
}

interface InternalCompleteOptions {
  allowReasoningFallback?: boolean;
}

async function runComplete(
  settings: AiSettings,
  messages: AiMessage[],
  maxTokens: number,
  signal?: AbortSignal,
  meta?: CompleteMeta,
  internalOpts: InternalCompleteOptions = {}
): Promise<string> {
  const apiKey = settings.gateway ? '' : settings.apiKey.trim();
  if (!isProviderUsable(settings)) throw new AiError('no-key', '请登录模型账号或设置 API Key');
  abortIfNeeded(signal);
  const baseUrl = settings.gateway ? location.origin + '/gw/' + settings.gateway + '/v1' : validateBaseUrl(settings.baseUrl);

  if (!meta?.skipBudgetCheck) {
    const budget = getAiBudget();
    if (hasActiveBudgetLimits(budget) && budget.hardStop) {
      await enforceBudgetIfNeeded();
      abortIfNeeded(signal);
    }
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutError = new AiError('network', 'AI 服务响应超时，请稍后再试或检查服务地址');
  const cancel = () => controller.abort(signal?.reason);
  const checkAborted = (error?: unknown) => {
    if (controller.signal.reason === timeoutError) throw timeoutError;
    abortIfNeeded(controller.signal, error);
  };
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => controller.abort(timeoutError), REQUEST_TIMEOUT_MS);

  const logError = (errorCode: string) => {
    if (!meta?.skipUsageLog) {
      void recordUsageSafely({
        settings, messages, outputText: '', latencyMs: Date.now() - startedAt,
        success: false, errorCode,
        feature: meta?.feature, spaceId: meta?.spaceId, articleId: meta?.articleId, providerId: meta?.providerId
      });
    }
  };

  let response: Response;
  let body = '';
  let proxySession: AbortSignal | undefined;
  try {
    const hosted = hostedProxyPath(baseUrl);
    proxySession = hosted ? await accountProxySession() : undefined;
    checkAborted();
    try {
      const req = isDesktopShell()
        ? await buildDesktopAiFetchRequest(baseUrl, apiKey, Boolean(settings.gateway), hosted, proxySession)
        : buildBrowserAiFetchRequest(baseUrl, apiKey, Boolean(settings.gateway), hosted, proxySession);
      response = await fetch(req.url, {
        ...req.init,
        body: JSON.stringify({
          model: settings.model,
          messages,
          temperature: meta?.temperature ?? 0.2,
          max_tokens: maxTokens
        }, protectPrompt(apiKey)),
        signal: proxySession ? AbortSignal.any([controller.signal, proxySession]) : controller.signal
      });
    } catch (error) {
      try {
        checkAborted(error);
      } catch (abortedErr) {
        logError(abortedErr instanceof AiError ? abortedErr.code : 'aborted');
        throw abortedErr;
      }
      const err = error instanceof TypeError && (typeof navigator === 'undefined' || navigator.onLine !== false)
        ? new AiError(
            'cors',
            '浏览器无法访问 AI 服务：请检查接口地址；第三方服务还需要允许浏览器跨域访问（CORS）' +
              (hosted && !proxySession ? '。登录后可使用站内转发' : '')
          )
        : new AiError('network', '无法连接 AI 服务，请检查网络后重试');
      logError(err.code);
      throw err;
    }

    try {
      body = await response.text();
    } catch (error) {
      try {
        checkAborted(error);
      } catch (abortedErr) {
        logError(abortedErr instanceof AiError ? abortedErr.code : 'aborted');
        throw abortedErr;
      }
      if (response.ok) {
        logError('parse');
        throw new AiError('parse', '无法读取 AI 服务的响应');
      }
    }
    checkAborted();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }

  if (settings.gateway && response.status === 401) forgetGateway(settings.gateway);
  if (!response.ok) {
    const httpErr = buildHttpError(response, body, apiKey, proxySession);
    logError(`http_${response.status}`);
    throw httpErr;
  }

  if (HTML_RESPONSE_RE.test(body)) {
    logError('parse');
    throw new AiError('parse', HTML_PARSE_ERROR_MESSAGE);
  }

  let data: Record<string, unknown> | undefined;
  try {
    data = asRecord(JSON.parse(body));
  } catch {
    // May be SSE lines from a proxy that defaults to streaming.
  }

  let output = '';
  let usage: ParsedUsage | undefined;
  let finishReason: string | undefined;
  let hasChoice = false;

  if (data) {
    if (isBusinessErrorJson(data)) {
      const httpErr = buildErrorFromData(response.status, data, body, apiKey, proxySession);
      logError(`http_${response.status}`);
      throw httpErr;
    }
    usage = extractUsage(data);
    const extracted = extractCompletionFromJson(data, {
      allowReasoningFallback: internalOpts.allowReasoningFallback
    });
    output = extracted.content;
    finishReason = extracted.finishReason;
    hasChoice = extracted.hasChoice;
  } else {
    const sse = parseSseBody(body);
    if (sse.errorData) {
      const httpErr = buildErrorFromData(response.status, sse.errorData, body, apiKey, proxySession);
      logError(`http_${response.status}`);
      throw httpErr;
    }
    if (sse.matched) {
      usage = sse.usage;
      finishReason = sse.finishReason;
      hasChoice = sse.hasChoice;
      output = sse.content.trim()
        ? sse.content
        : (internalOpts.allowReasoningFallback && sse.reasoning.trim() ? sse.reasoning : '');
    }
  }

  const trimmed = output.trim();
  if (!trimmed) {
    logError('parse');
    if (hasChoice && finishReason === 'length') {
      throw new LengthTruncatedError();
    }
    throw new AiError('parse', 'AI 服务没有返回可读取的回复');
  }

  if (!meta?.skipUsageLog) {
    void recordUsageSafely({
      settings,
      messages,
      outputText: trimmed,
      usage,
      latencyMs: Date.now() - startedAt,
      success: true,
      feature: meta?.feature,
      spaceId: meta?.spaceId,
      articleId: meta?.articleId,
      providerId: meta?.providerId
    });
  }
  return trimmed;
}

export async function complete(
  settings: AiSettings,
  messages: AiMessage[],
  maxTokens: number,
  signal?: AbortSignal,
  meta?: CompleteMeta
): Promise<string> {
  return runComplete(settings, messages, maxTokens, signal, meta);
}

interface ParsedSsePayload {
  delta?: string;
  reasoningDelta?: string;
  usage?: ParsedUsage;
  finishReason?: string;
  hasChoice?: boolean;
  errorData?: Record<string, unknown>;
  done?: boolean;
}

function nativeCalls(data: Record<string, unknown>): unknown[] {
  const choice = Array.isArray(data.choices) ? asRecord(data.choices[0]) : undefined;
  const calls = (asRecord(choice?.delta) ?? asRecord(choice?.message))?.tool_calls;
  return Array.isArray(calls) ? calls : [];
}

function parseSseDataPayload(payload: string, collect?: (calls: unknown[]) => void): ParsedSsePayload {
  if (payload === '[DONE]') return { done: true };
  let parsed: Record<string, unknown> | undefined;
  try {
    parsed = asRecord(JSON.parse(payload));
  } catch {
    return {};
  }
  if (!parsed) return {};
  if (isBusinessErrorJson(parsed)) {
    return { errorData: parsed };
  }
  collect?.(nativeCalls(parsed));
  const usage = extractUsage(parsed);
  const extracted = extractCompletionFromJson(parsed, { preferDelta: true });
  return {
    delta: extracted.content.length > 0 ? extracted.content : undefined,
    reasoningDelta: extracted.reasoning.length > 0 ? extracted.reasoning : undefined,
    usage,
    finishReason: extracted.finishReason,
    hasChoice: extracted.hasChoice
  };
}

interface ParsedSseBody {
  matched: boolean;
  content: string;
  reasoning: string;
  usage?: ParsedUsage;
  finishReason?: string;
  hasChoice: boolean;
  errorData?: Record<string, unknown>;
}

function parseSseBody(body: string): ParsedSseBody {
  let matched = false;
  let content = '';
  let reasoning = '';
  let usage: ParsedUsage | undefined;
  let finishReason: string | undefined;
  let hasChoice = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) continue;
    if (!line.startsWith('data:')) continue;
    matched = true;
    const res = parseSseDataPayload(line.slice(5).trim());
    if (res.errorData) {
      return { matched, content, reasoning, usage, finishReason, hasChoice, errorData: res.errorData };
    }
    if (res.usage) usage = res.usage;
    if (res.hasChoice) hasChoice = true;
    if (res.finishReason) finishReason = res.finishReason;
    if (res.delta) content += res.delta;
    if (res.reasoningDelta) reasoning += res.reasoningDelta;
    if (res.done) break;
  }
  return { matched, content, reasoning, usage, finishReason, hasChoice };
}

export async function streamComplete(
  settings: AiSettings,
  messages: AiMessage[],
  opts: StreamCompleteOptions = {}
): Promise<string> {
  return (await streamCompleteWithFinish(settings, messages, opts)).text;
}

export interface StreamCompleteWithFinishResult {
  text: string;
  finishReason?: string;
  /** True provider-reported token usage when returned; undefined when the endpoint omits usage. */
  usage?: ParsedUsage;
  /** Elapsed ms until the first non-empty output chunk arrived. */
  firstTokenMs?: number;
  /** Total elapsed ms for this completion call. */
  latencyMs: number;
  /** Accumulated reasoning/thinking text when the provider returned it. */
  reasoning?: string;
}

/** Internal: like streamComplete, but also reports finish_reason so long-form callers can continue. */
export async function streamCompleteWithFinish(
  settings: AiSettings,
  messages: AiMessage[],
  opts: StreamCompleteOptions = {}
): Promise<StreamCompleteWithFinishResult> {
  if (opts.tier && !opts.providerId) {
    const provider = resolveTierProvider(opts.tier);
    if (provider) {
      settings = provider;
      opts = { ...opts, providerId: provider.id };
    }
  }
  const apiKey = settings.gateway ? '' : settings.apiKey.trim();
  if (!isProviderUsable(settings)) throw new AiError('no-key', '请登录模型账号或设置 API Key');
  abortIfNeeded(opts.signal);
  const baseUrl = settings.gateway ? location.origin + '/gw/' + settings.gateway + '/v1' : validateBaseUrl(settings.baseUrl);

  const budget = getAiBudget();
  if (hasActiveBudgetLimits(budget) && budget.hardStop) {
    await enforceBudgetIfNeeded();
    abortIfNeeded(opts.signal);
  }

  let hasTools = false;
  const collect = (calls: unknown[]) => {
    if (calls.length && opts.tools?.length && opts.onToolDelta) {
      hasTools = true;
      opts.onToolDelta(calls);
    }
  };
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutError = new AiError('network', 'AI 服务响应超时，请稍后再试或检查服务地址');
  const cancel = () => controller.abort(opts.signal?.reason);
  const checkAborted = (error?: unknown) => {
    if (controller.signal.reason === timeoutError) throw timeoutError;
    abortIfNeeded(controller.signal, error);
  };
  opts.signal?.addEventListener('abort', cancel, { once: true });

  let timer = setTimeout(() => controller.abort(timeoutError), REQUEST_TIMEOUT_MS);
  const resetStreamTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(timeoutError), STREAM_IDLE_TIMEOUT_MS);
  };

  let response: Response;
  let proxySession: AbortSignal | undefined;
  let full = '';
  let reasoning = '';
  let capturedUsage: ParsedUsage | undefined;
  let lastFinishReason: string | undefined;
  let sawChoice = false;
  let firstTokenMs: number | undefined;
  const markDelta = (delta: string, total: string) => {
    if (firstTokenMs === undefined && delta.length > 0) {
      firstTokenMs = Date.now() - startedAt;
    }
    opts.onDelta?.(delta, total);
  };
  const markReasoning = (delta: string) => {
    if (!delta) return;
    reasoning += delta;
    opts.onReasoningDelta?.(delta, reasoning);
  };

  const logFailure = (errorCode: string) => {
    recordUsageSafely({
      settings,
      messages,
      outputText: full,
      usage: capturedUsage,
      latencyMs: Date.now() - startedAt,
      success: false,
      errorCode,
      feature: opts.feature,
      spaceId: opts.spaceId,
      articleId: opts.articleId,
      providerId: opts.providerId
    });
  };

  try {
    const hosted = hostedProxyPath(baseUrl);
    proxySession = hosted ? await accountProxySession() : undefined;
    checkAborted();

    try {
      const req = isDesktopShell()
        ? await buildDesktopAiFetchRequest(
            baseUrl,
            apiKey,
            Boolean(settings.gateway),
            hosted,
            proxySession,
            { Accept: 'text/event-stream, application/json' }
          )
        : buildBrowserAiFetchRequest(
            baseUrl,
            apiKey,
            Boolean(settings.gateway),
            hosted,
            proxySession,
            { Accept: 'text/event-stream, application/json' }
          );
      response = await fetch(req.url, {
        ...req.init,
        body: JSON.stringify({
          model: settings.model,
          messages,
          temperature: opts.temperature ?? 0.2,
          max_tokens: opts.maxTokens ?? 2048,
          ...(opts.tools?.length ? { tools: opts.tools } : {}),
          stream: true
        }, protectPrompt(apiKey)),
        signal: proxySession ? AbortSignal.any([controller.signal, proxySession]) : controller.signal
      });
    } catch (error) {
      try {
        checkAborted(error);
      } catch (abortedErr) {
        logFailure(abortedErr instanceof AiError ? abortedErr.code : 'aborted');
        throw abortedErr;
      }
      const err = error instanceof TypeError && (typeof navigator === 'undefined' || navigator.onLine !== false)
        ? new AiError(
            'cors',
            '浏览器无法访问 AI 服务：请检查接口地址；第三方服务还需要允许浏览器跨域访问（CORS）' +
              (hosted && !proxySession ? '。登录后可使用站内转发' : '')
          )
        : new AiError('network', '无法连接 AI 服务，请检查网络后重试');
      logFailure(err.code);
      throw err;
    }

    if (settings.gateway && response.status === 401) forgetGateway(settings.gateway);
    if (!response.ok) {
      let errBody = '';
      try {
        errBody = await response.text();
      } catch (error) {
        checkAborted(error);
      }
      const httpErr = buildHttpError(response, errBody, apiKey, proxySession);
      logFailure(`http_${response.status}`);
      throw httpErr;
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const isExplicitJson = contentType.includes('application/json') && !contentType.includes('text/event-stream');

    if (isExplicitJson || !response.body || typeof response.body.getReader !== 'function') {
      let bodyText = '';
      try {
        bodyText = await response.text();
      } catch (error) {
        checkAborted(error);
        logFailure('parse');
        throw new AiError('parse', '无法读取 AI 服务的响应');
      }
      checkAborted();

      if (HTML_RESPONSE_RE.test(bodyText)) {
        logFailure('parse');
        throw new AiError('parse', HTML_PARSE_ERROR_MESSAGE);
      }

      // Handle non-streaming JSON fallback OR SSE text when response.body is unavailable.
      let parsedJson: Record<string, unknown> | undefined;
      try {
        parsedJson = asRecord(JSON.parse(bodyText));
      } catch {
        // May be SSE lines in environments without ReadableStream body.
      }
      if (parsedJson) {
        if (isBusinessErrorJson(parsedJson)) {
          const httpErr = buildErrorFromData(response.status, parsedJson, bodyText, apiKey, proxySession);
          logFailure(`http_${response.status}`);
          throw httpErr;
        }
        collect(nativeCalls(parsedJson));
        capturedUsage = extractUsage(parsedJson);
        const extracted = extractCompletionFromJson(parsedJson);
        if (extracted.hasChoice) sawChoice = true;
        if (extracted.finishReason) lastFinishReason = extracted.finishReason;
        if (extracted.reasoning) markReasoning(extracted.reasoning);
        if (extracted.content.trim()) {
          full = extracted.content;
          markDelta(extracted.content, full);
        }
      } else {
        for (const rawLine of bodyText.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) continue;
          if (!line.startsWith('data:')) continue;
          const res = parseSseDataPayload(line.slice(5).trim(), collect);
          if (res.errorData) {
            const httpErr = buildErrorFromData(response.status, res.errorData, bodyText, apiKey, proxySession);
            logFailure(`http_${response.status}`);
            throw httpErr;
          }
          if (res.usage) capturedUsage = res.usage;
          if (res.hasChoice) sawChoice = true;
          if (res.finishReason) lastFinishReason = res.finishReason;
          if (res.reasoningDelta) markReasoning(res.reasoningDelta);
          if (res.delta) {
            full += res.delta;
            markDelta(res.delta, full);
          }
          if (res.done) break;
        }
      }
    } else {
      const MAX_FALLBACK_RAW_CHARS = 2 * 1024 * 1024;
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let rawAccumulated = '';
      let sawSseData = false;
      let finished = false;
      let streamEof = false;

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) return;
        if (!line.startsWith('data:')) return;
        sawSseData = true;
        const payload = line.slice(5).trim();
        const res = parseSseDataPayload(payload, collect);
        if (res.errorData) {
          throw buildErrorFromData(response.status, res.errorData, payload, apiKey, proxySession);
        }
        if (res.usage) capturedUsage = res.usage;
        if (res.hasChoice) sawChoice = true;
        if (res.finishReason) lastFinishReason = res.finishReason;
        if (res.reasoningDelta) markReasoning(res.reasoningDelta);
        if (res.delta) {
          full += res.delta;
          markDelta(res.delta, full);
        }
        if (res.done) finished = true;
      };

      try {
        while (!finished) {
          resetStreamTimer();
          const { value, done } = await reader.read();
          checkAborted();
          if (done) {
            streamEof = true;
            break;
          }
          const textChunk = decoder.decode(value, { stream: true });
          if (!sawSseData && rawAccumulated.length < MAX_FALLBACK_RAW_CHARS) {
            rawAccumulated += textChunk;
          }
          buffer += textChunk;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            processLine(line);
            if (finished) break;
          }
        }
        const tail = decoder.decode();
        if (tail) {
          buffer += tail;
          if (!sawSseData && rawAccumulated.length < MAX_FALLBACK_RAW_CHARS) rawAccumulated += tail;
        }
        if (buffer.trim() && !finished) {
          for (const line of buffer.split(/\r?\n/)) {
            processLine(line);
          }
        }
      } catch (error) {
        try {
          checkAborted(error);
        } catch (abortedErr) {
          logFailure(abortedErr instanceof AiError ? abortedErr.code : 'aborted');
          throw abortedErr;
        }
        if (error instanceof AiError) {
          logFailure(error.code === 'http' && error.status ? `http_${error.status}` : error.code);
          throw error;
        }
        logFailure('network');
        throw new AiError('network', '读取 AI 流式响应时连接中断');
      } finally {
        if (!streamEof) {
          await reader.cancel().catch(() => {});
        }
        try {
          reader.releaseLock();
        } catch {
          // Ignore lock release failures.
        }
      }

      // Graceful fallback when a server ignores `stream: true` and returns plain JSON/HTML without JSON content-type.
      if (!sawSseData && !full && rawAccumulated.trim()) {
        if (HTML_RESPONSE_RE.test(rawAccumulated)) {
          logFailure('parse');
          throw new AiError('parse', HTML_PARSE_ERROR_MESSAGE);
        }
        let parsedJson: Record<string, unknown> | undefined;
        try {
          parsedJson = asRecord(JSON.parse(rawAccumulated.trim()));
        } catch {
          // Handled as empty/parse error below.
        }
        if (parsedJson) {
          if (isBusinessErrorJson(parsedJson)) {
            const httpErr = buildErrorFromData(response.status, parsedJson, rawAccumulated, apiKey, proxySession);
            logFailure(`http_${response.status}`);
            throw httpErr;
          }
          collect(nativeCalls(parsedJson));
          capturedUsage = extractUsage(parsedJson);
          const extracted = extractCompletionFromJson(parsedJson);
          if (extracted.hasChoice) sawChoice = true;
          if (extracted.finishReason) lastFinishReason = extracted.finishReason;
          if (extracted.reasoning) markReasoning(extracted.reasoning);
          if (extracted.content.trim()) {
            full = extracted.content;
            markDelta(extracted.content, full);
          }
        }
      }
    }

    checkAborted();
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', cancel);
  }

  const trimmed = full.trim();
  if (!trimmed && !hasTools) {
    logFailure('parse');
    if (sawChoice && lastFinishReason === 'length') {
      throw new LengthTruncatedError();
    }
    throw new AiError('parse', 'AI 服务没有返回可读取的回复');
  }

  const latencyMs = Date.now() - startedAt;
  opts.onCompleteMeta?.({
    ...(capturedUsage ? { usage: capturedUsage } : {}),
    ...(firstTokenMs !== undefined ? { firstTokenMs } : {}),
    latencyMs,
    finishReason: lastFinishReason
  });
  recordUsageSafely({
    settings,
    messages,
    outputText: trimmed,
    usage: capturedUsage,
    latencyMs,
    success: true,
    feature: opts.feature,
    spaceId: opts.spaceId,
    articleId: opts.articleId,
    providerId: opts.providerId
  });
  return {
    text: trimmed,
    finishReason: lastFinishReason,
    ...(capturedUsage ? { usage: capturedUsage } : {}),
    ...(firstTokenMs !== undefined ? { firstTokenMs } : {}),
    ...(reasoning ? { reasoning } : {}),
    latencyMs
  };
}

export async function explainInContext(word: string, sentence: string, signal?: AbortSignal): Promise<ContextMeaning> {
  abortIfNeeded(signal);
  const { meaningCache } = await import('./context-cache');
  const cached = await meaningCache(word, sentence, undefined, signal);
  abortIfNeeded(signal);
  if (cached) return cached;
  const settings = getAiSettings();
  if (!isProviderUsable(settings)) throw new AiError('no-key', '还没有设置 API Key');
  const content = await complete(settings, [
    { role: 'system', content: CONTEXT_PROMPT },
    { role: 'user', content: JSON.stringify({ word, sentence }) }
  ], 200, signal, { feature: 'explain' });
  const result = parseAiJson(content);
  if (!result) throw new AiError('parse', 'AI 没有返回有效的 JSON 释义');
  if (typeof result?.meaning !== 'string' || !result.meaning.trim()) {
    throw new AiError('parse', 'AI 回复缺少有效的释义');
  }
  const meaning: ContextMeaning = { meaning: result.meaning.trim() };
  if (typeof result.pos === 'string' && result.pos.trim()) meaning.pos = result.pos.trim();
  if (typeof result.note === 'string' && result.note.trim()) meaning.note = result.note.trim();
  abortIfNeeded(signal);
  await meaningCache(word, sentence, meaning, signal);
  abortIfNeeded(signal);
  return meaning;
}

export async function testAiConnection(settings: AiSettings, signal?: AbortSignal): Promise<void> {
  const probeMessages: AiMessage[] = [{ role: 'user', content: '请只回复 OK' }];
  const probeMeta: CompleteMeta = {
    skipBudgetCheck: true,
    skipUsageLog: true
  };
  try {
    await runComplete(settings, probeMessages, 8, signal, probeMeta, { allowReasoningFallback: true });
  } catch (error) {
    if (error instanceof LengthTruncatedError) {
      await runComplete(settings, probeMessages, 128, signal, probeMeta, { allowReasoningFallback: true });
      return;
    }
    throw error;
  }
}

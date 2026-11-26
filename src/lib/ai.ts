import { CORS_PROXY_HOSTS } from './ai-hosts';
import { accountProxySession, handleAccountFailure } from './account';
import { AccountError, AiError, type AiPreset, type AiSettings, type ContextMeaning } from './types';

const KEY = 'lo.ai';
const REQUEST_TIMEOUT_MS = 30_000;
const CONTEXT_PROMPT =
  '根据给定的英文句子解释目标词，只输出 JSON：{"meaning":"简体中文释义","pos":"词性","note":"简短的用法提示"}。释义只需一个短语，无用法提示时留空。';
const BALANCE_ERROR =
  /insufficient[\s_-]+(?:balance|funds|credits|quota)|billing[\s_-]+hard[\s_-]+limit|exhausted[\s_-]+(?:credits|quota)|(?:余额|额度)不足|额度已用完/i;
type Message = { role: 'system' | 'user'; content: string };

export const AI_PRESETS: AiPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }
];
// Any other OpenAI-compatible service (relays, gateways, other vendors) is entered by hand
// under 「第三方」 in Settings.

export function getAiSettings(): AiSettings | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AiSettings) : null;
  } catch {
    return null;
  }
}

export function setAiSettings(s: AiSettings | null): void {
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
}

export const aiConfigured = (): boolean => Boolean(getAiSettings()?.apiKey?.trim());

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

export function parseAiJson(content: string): Record<string, unknown> | undefined {
  const json = content.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? content;
  try {
    return asRecord(JSON.parse(json));
  } catch {
    return undefined;
  }
}

const isLoopback = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

function hostedProxyPath(baseUrl: string): string | undefined {
  if (typeof location === 'undefined' || typeof document === 'undefined' || isLoopback(location.hostname)) return;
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
  if (typeof location === 'undefined' || typeof document === 'undefined') return direct;
  try {
    const target = new URL(clean);
    const here = new URL(location.href);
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

export async function complete(
  settings: AiSettings,
  messages: Message[],
  maxTokens: number,
  signal?: AbortSignal
): Promise<string> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) throw new AiError('no-key', '还没有设置 API Key');
  abortIfNeeded(signal);
  const baseUrl = settings.baseUrl.trim();
  try {
    const target = new URL(baseUrl);
    if (!/^https?:\/\//i.test(baseUrl) || target.username || target.password || /[?#]/.test(baseUrl)) {
      throw new TypeError('Invalid API base URL');
    }
  } catch {
    throw new AiError('network', '请填写完整的 HTTP 或 HTTPS 接口地址，例如 https://服务商地址/v1。地址中请勿包含账号、密码、查询参数或片段');
  }

  const controller = new AbortController();
  const timeoutError = new AiError('network', 'AI 服务响应超时，请稍后再试或检查服务地址');
  const cancel = () => controller.abort(signal?.reason);
  const checkAborted = (error?: unknown) => {
    if (controller.signal.reason === timeoutError) throw timeoutError;
    abortIfNeeded(controller.signal, error);
  };
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => controller.abort(timeoutError), REQUEST_TIMEOUT_MS);

  let response: Response;
  let body = '';
  let proxySession: AbortSignal | undefined;
  try {
    const hosted = hostedProxyPath(baseUrl);
    proxySession = hosted ? await accountProxySession() : undefined;
    checkAborted();
    try {
      response = await fetch(proxySession ? hosted! : chatEndpoint(baseUrl), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
          ...(proxySession ? { 'X-LO-Client': '1' } : {})
        },
        credentials: proxySession ? 'same-origin' : undefined,
        body: JSON.stringify({ model: settings.model, messages, temperature: 0.2, max_tokens: maxTokens }),
        signal: proxySession ? AbortSignal.any([controller.signal, proxySession]) : controller.signal
      });
    } catch (error) {
      checkAborted(error);
      if (error instanceof TypeError && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        const hint = hosted && !proxySession ? '。登录后可使用站内转发' : '';
        throw new AiError('cors', '浏览器无法访问 AI 服务：请检查接口地址；第三方服务还需要允许浏览器跨域访问（CORS）' + hint);
      }
      throw new AiError('network', '无法连接 AI 服务，请检查网络后重试');
    }

    try {
      body = await response.text();
    } catch (error) {
      checkAborted(error);
      if (response.ok) throw new AiError('parse', '无法读取 AI 服务的响应');
    }
    checkAborted();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }

  let data: Record<string, unknown> | undefined;
  try {
    data = asRecord(JSON.parse(body));
  } catch {
    // Providers can also send plain text or HTML for an HTTP error.
  }
  if (!response.ok) {
    const providerError = asRecord(data?.error);
    if (proxySession && !proxySession.aborted && data?.ok === false) {
      const code = response.status === 401 && providerError?.code === 'unauthenticated' ? 'unauthorized'
        : response.status === 403 && providerError?.code === 'password_change_required' ? 'password-change-required'
          : undefined;
      if (code) {
        const message = typeof providerError?.message === 'string' ? providerError.message : '请登录后再试';
        handleAccountFailure(new AccountError(code, message, response.status));
        throw new AiError('http', message, response.status);
      }
    }
    const providerMessage = providerError?.message ?? data?.message ?? data?.msg ?? data?.error ?? body;
    const redacted = typeof providerMessage === 'string' ? providerMessage.replaceAll(apiKey, '[已隐藏]').trim() : '';
    const detail = Array.from(redacted).slice(0, 120).join('');
    const errorFields = [providerError?.code, providerError?.type, data?.code, redacted]
      .filter((field) => typeof field === 'string').join(' ');
    const hint = httpErrorSummary(response.status, errorFields);
    throw new AiError('http', detail ? `${hint}（${detail}）` : hint, response.status);
  }

  const first = Array.isArray(data?.choices) ? asRecord(data.choices[0]) : undefined;
  const content = asRecord(first?.message)?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new AiError('parse', 'AI 服务没有返回可读取的回复');
  }
  return content.trim();
}

export async function explainInContext(word: string, sentence: string, signal?: AbortSignal): Promise<ContextMeaning> {
  const settings = getAiSettings();
  if (!settings?.apiKey?.trim()) throw new AiError('no-key', '还没有设置 API Key');
  const content = await complete(settings, [
    { role: 'system', content: CONTEXT_PROMPT },
    { role: 'user', content: JSON.stringify({ word, sentence }) }
  ], 200, signal);
  const result = parseAiJson(content);
  if (!result) throw new AiError('parse', 'AI 没有返回有效的 JSON 释义');
  if (typeof result?.meaning !== 'string' || !result.meaning.trim()) {
    throw new AiError('parse', 'AI 回复缺少有效的释义');
  }
  const meaning: ContextMeaning = { meaning: result.meaning.trim() };
  if (typeof result.pos === 'string' && result.pos.trim()) meaning.pos = result.pos.trim();
  if (typeof result.note === 'string' && result.note.trim()) meaning.note = result.note.trim();
  return meaning;
}

export async function testAiConnection(settings: AiSettings, signal?: AbortSignal): Promise<void> {
  await complete(settings, [{ role: 'user', content: '请只回复 OK' }], 8, signal);
}

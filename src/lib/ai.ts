import { AiError, type AiPreset, type AiSettings, type ContextMeaning } from './types';

// STUB: settings persistence works; network calls are not implemented.
// Codex implements the OpenAI-compatible POST {baseUrl}/chat/completions call, JSON
// response parsing, error classification (CORS vs network vs HTTP status), abort support.

const KEY = 'lo.ai';

export const AI_PRESETS: AiPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'qwen', label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'kimi', label: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' }
];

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

export const aiConfigured = (): boolean => !!getAiSettings()?.apiKey;

export async function explainInContext(_word: string, _sentence: string, _signal?: AbortSignal): Promise<ContextMeaning> {
  if (!aiConfigured()) throw new AiError('no-key', '还没有设置 API Key');
  throw new AiError('network', 'AI 语境释义尚未实现（桩）');
}

export async function testAiConnection(_s: AiSettings, _signal?: AbortSignal): Promise<void> {
  throw new AiError('network', '连接测试尚未实现（桩）');
}

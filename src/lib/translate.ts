import { AiError, type TranslationEngines, type TranslationResult } from './types';
import { aiConfigured } from './ai';

// STUB (coordinator): returns a marked placeholder so the UI can be built now.
// Codex replaces it with the real engines (AI key, browser Translator API), caching and tests;
// signatures stay.

export async function translationEngines(): Promise<TranslationEngines> {
  return { ai: aiConfigured(), browser: false };
}

export async function translateText(text: string, _context?: string, signal?: AbortSignal): Promise<TranslationResult> {
  if (signal?.aborted) throw new AiError('aborted', '请求已取消');
  const trimmed = text.trim();
  if (!trimmed) throw new AiError('parse', '没有选中要翻译的文字');
  if (!aiConfigured()) throw new AiError('no-key', '还没有设置 AI，暂时无法翻译');
  await new Promise((r) => setTimeout(r, 400));
  return {
    text: `【示例译文，正式版由 AI 翻译】${trimmed.slice(0, 40)}${trimmed.length > 40 ? '…' : ''}`,
    engine: 'ai',
    notes: ['示例：这里会列出句中难点短语的解释']
  };
}

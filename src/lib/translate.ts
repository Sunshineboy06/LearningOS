import { abortIfNeeded, aiConfigured, complete, getAiSettings, parseAiJson } from './ai';
import { db } from './db';
import { AiError, type AiSettings, type TranslationEngines, type TranslationResult } from './types';

const MAX_SELECTION_LENGTH = 2000;
const MAX_CACHE_ENTRIES = 2000;
const LANGUAGE_PAIR = { sourceLanguage: 'en', targetLanguage: 'zh' };
const TRANSLATION_PROMPT =
  '只翻译选中的英文，译成忠实、通顺的简体中文。上下文只用于理解，不要翻译上下文。' +
  '学术文本保留专业术语，首次出现时括注英文。只输出 JSON：{"translation":"简体中文译文","notes":["短语：解释"]}。' +
  'notes 最多 3 条，只解释真正有难度的长难句结构、习语或术语，没有难点时返回空数组。';

type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable';
type TranslationEngine = TranslationResult['engine'];
type BrowserTranslator = {
  availability(options: typeof LANGUAGE_PAIR): Promise<Availability>;
  create(options: typeof LANGUAGE_PAIR & { signal?: AbortSignal }): Promise<{
    translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
    destroy?(): void;
  }>;
};

async function browserEngine() {
  try {
    if (typeof self === 'undefined' || !('Translator' in self)) return undefined;
    const translator = self.Translator as BrowserTranslator;
    const availability = await translator.availability(LANGUAGE_PAIR);
    return { translator, availability };
  } catch {
    return undefined;
  }
}

export async function translationEngines(): Promise<TranslationEngines> {
  const browser = await browserEngine();
  return { ai: aiConfigured(), browser: browser?.availability === 'available' };
}

async function nextCacheUse(): Promise<number> {
  // Called inside a write transaction so uses in the same millisecond or different tabs stay ordered.
  const latest = await db.translations.orderBy('lastUsed').last();
  return (latest?.lastUsed ?? 0) + 1;
}

async function readCache(source: string, engine: TranslationEngine): Promise<TranslationResult | undefined> {
  const { translations } = db;
  try {
    return await db.transaction('rw', translations, async () => {
      const cached = await translations.get([source, engine]);
      if (!cached) return undefined;
      await translations.update([source, engine], { lastUsed: await nextCacheUse() });
      return { text: cached.text, engine, ...(cached.notes && { notes: cached.notes }), cached: true };
    });
  } catch {
    return undefined;
  }
}

async function saveCache(source: string, result: TranslationResult, signal?: AbortSignal): Promise<TranslationResult> {
  abortIfNeeded(signal);
  const { translations } = db;
  try {
    await db.transaction('rw', translations, async () => {
      const lastUsed = await nextCacheUse();
      abortIfNeeded(signal);
      await translations.put({ ...result, source, lastUsed });
      const excess = await translations.count() - MAX_CACHE_ENTRIES;
      if (excess > 0) await translations.orderBy('lastUsed').limit(excess).delete();
      abortIfNeeded(signal);
    });
  } catch {
    // A storage failure should not discard a completed translation.
  }
  abortIfNeeded(signal);
  return result;
}

async function translateWithAi(settings: AiSettings, selection: string, context?: string, signal?: AbortSignal): Promise<TranslationResult> {
  const maxTokens = Math.min(1500, Math.max(200, Math.ceil(selection.length * 1.5)));
  const content = await complete(settings, [
    { role: 'system', content: TRANSLATION_PROMPT },
    { role: 'user', content: JSON.stringify({ text: selection, context }) }
  ], maxTokens, signal);
  const result = parseAiJson(content);
  if (!result) throw new AiError('parse', 'AI 没有返回有效的 JSON 译文');
  const translation = result.translation;
  if (typeof translation !== 'string' || !translation.trim()) {
    throw new AiError('parse', 'AI 回复缺少有效的译文');
  }
  const notes = Array.isArray(result.notes)
    ? result.notes.filter((note): note is string => typeof note === 'string' && Boolean(note.trim()))
      .slice(0, 3).map((note) => note.trim())
    : [];
  return { text: translation.trim(), engine: 'ai', notes };
}

async function translateWithBrowser(
  browser: BrowserTranslator, selection: string, signal?: AbortSignal
): Promise<TranslationResult | undefined> {
  try {
    const session = await browser.create({ ...LANGUAGE_PAIR, signal });
    try {
      abortIfNeeded(signal);
      const text = (await session.translate(selection, { signal })).trim();
      return text ? { text, engine: 'browser' } : undefined;
    } finally {
      session.destroy?.();
    }
  } catch {
    abortIfNeeded(signal);
    return undefined;
  }
}

export async function translateText(text: string, context?: string, signal?: AbortSignal): Promise<TranslationResult> {
  abortIfNeeded(signal);
  if (text.length > MAX_SELECTION_LENGTH) throw new AiError('parse', '选中的内容太长，请分段翻译');
  const selection = text.trim();
  if (!selection) throw new AiError('parse', '没有选中要翻译的文字');
  const source = selection.replace(/\s+/g, ' ');

  let aiError: AiError | undefined;
  const settings = getAiSettings();
  if (settings?.apiKey?.trim()) {
    const cached = await readCache(source, 'ai');
    abortIfNeeded(signal);
    if (cached) return cached;
    try {
      const result = await translateWithAi(settings, selection, context, signal);
      return await saveCache(source, result, signal);
    } catch (error) {
      if (!(error instanceof AiError) || error.code === 'aborted') throw error;
      aiError = error;
    }
  }

  const browser = await browserEngine();
  abortIfNeeded(signal);
  if (browser && (
    browser.availability === 'available' || browser.availability === 'downloadable' || browser.availability === 'downloading'
  )) {
    const cached = await readCache(source, 'browser');
    abortIfNeeded(signal);
    if (cached) return cached;
    const result = await translateWithBrowser(browser.translator, selection, signal);
    if (result) return saveCache(source, result, signal);
    abortIfNeeded(signal);
  }

  throw aiError ?? new AiError('no-key', '还没有设置 AI，暂时无法翻译');
}

import { isProviderUsable } from './gateway';
import { resolveTierProvider } from './model-tiers';
import { abortIfNeeded, aiConfigured, complete, parseAiJson } from './ai';
import { db } from './db';
import { detectBilingualDirection, pairs, paragraphs, readParagraphs, wholeSelection, type Paragraph } from './translation-paragraphs';
import { AiError, type AiProviderConfig, type TranslationEngines, type TranslationResult } from './types';

const MAX_SELECTION_LENGTH = 2000;
const MAX_CACHE_ENTRIES = 2000;
const BROWSER_AVAILABILITY_TIMEOUT_MS = 1500;
const BROWSER_TRANSLATION_TIMEOUT_MS = 20_000;
const LANGUAGE_PAIR = { sourceLanguage: 'en', targetLanguage: 'zh' };
const TRANSLATION_PROMPT =
  '只翻译选中的英文，译成忠实、通顺的简体中文。上下文只用于理解，不要翻译上下文。' +
  '学术文本保留专业术语，首次出现时括注英文。只输出 JSON：{"translation":"简体中文译文","notes":["短语：解释"]}。' +
  'notes 最多 3 条，只解释真正有难度的长难句结构、习语或术语，没有难点时返回空数组。';

type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable';
type TranslationEngine = TranslationResult['engine'];
type BrowserSession = {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy?(): void;
};
type BrowserTranslator = {
  availability(options: typeof LANGUAGE_PAIR): Promise<Availability>;
  create(options: typeof LANGUAGE_PAIR & { signal?: AbortSignal }): Promise<BrowserSession>;
};

let browserFailed = false;

async function withBrowserDeadline<T>(
  timeoutMs: number, signal: AbortSignal | undefined, operation: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  abortIfNeeded(signal);
  const controller = new AbortController();
  const operationSignal = controller.signal;
  const cancel = () => controller.abort(signal?.reason);
  const timer = setTimeout(() => controller.abort(new DOMException('Browser translation timed out', 'TimeoutError')), timeoutMs);
  let rejectOnAbort!: () => void;
  const interrupted = new Promise<never>((_, reject) => {
    rejectOnAbort = () => reject(operationSignal.reason);
    operationSignal.addEventListener('abort', rejectOnAbort, { once: true });
  });
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    return await Promise.race([interrupted, operation(operationSignal)]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    operationSignal.removeEventListener('abort', rejectOnAbort);
  }
}

async function browserEngine(signal?: AbortSignal) {
  abortIfNeeded(signal);
  if (browserFailed || typeof self === 'undefined' || !('Translator' in self)) return undefined;
  try {
    const translator = self.Translator as BrowserTranslator;
    const availability = await withBrowserDeadline(
      BROWSER_AVAILABILITY_TIMEOUT_MS, signal, async () => translator.availability(LANGUAGE_PAIR)
    );
    abortIfNeeded(signal);
    if (availability === 'unavailable') browserFailed = true;
    if (!browserFailed) return { translator, availability };
  } catch {
    abortIfNeeded(signal);
    browserFailed = true;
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

async function saveCache(
  source: string, result: TranslationResult, signal?: AbortSignal, shared: Paragraph[] = []
): Promise<TranslationResult> {
  abortIfNeeded(signal);
  const { translations, translationParagraphs } = db;
  try {
    await db.transaction('rw', translations, translationParagraphs, async () => {
      const lastUsed = await nextCacheUse();
      abortIfNeeded(signal);
      await translations.put({ ...result, source, lastUsed });
      if (shared.length) await translationParagraphs.bulkPut(shared);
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

async function translateWithAi(settings: AiProviderConfig, selection: string, context?: string, signal?: AbortSignal): Promise<TranslationResult> {
  const maxTokens = Math.min(1500, Math.max(200, Math.ceil(selection.length * 1.5)));
  let memory = '';
  try {
    const { selectMemoriesForPrompt } = await import('./memory');
    memory = await selectMemoriesForPrompt(selection, null, { budget: 300, maxItems: 6 });
  } catch {
    memory = '';
  }
  const content = await complete(settings, [
    { role: 'system', content: (detectBilingualDirection(selection) === 'zh-en'
      ? '只把选中的中文翻译成通顺的英文，上下文仅供参考。只输出 JSON：{"translation":"英文译文","notes":[]}。'
      : TRANSLATION_PROMPT) + (memory ? `\n\n${memory}` : '') + '译文保留原文的空行分段。' },
    { role: 'user', content: JSON.stringify({ text: selection, context }) }
  ], maxTokens, signal, { feature: 'translate', providerId: settings.id });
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

function destroyBrowserSession(session?: BrowserSession): void {
  try {
    session?.destroy?.();
  } catch {
    // A cleanup error must not replace the translation or its failure.
  }
}

async function translateWithBrowser(
  browser: BrowserTranslator, selection: string, signal?: AbortSignal
): Promise<TranslationResult | undefined> {
  if (browserFailed) return undefined;
  let session: BrowserSession | undefined;
  try {
    const text = await withBrowserDeadline(BROWSER_TRANSLATION_TIMEOUT_MS, signal, async (operationSignal) => {
      const created = await browser.create({ ...LANGUAGE_PAIR, signal: operationSignal });
      if (operationSignal.aborted) {
        // An implementation may return a session even after cancellation.
        destroyBrowserSession(created);
        throw operationSignal.reason;
      }
      session = created;
      return (await session.translate(selection, { signal: operationSignal })).trim();
    });
    abortIfNeeded(signal);
    if (text) return { text, engine: 'browser' };
  } catch {
    abortIfNeeded(signal);
  } finally {
    destroyBrowserSession(session);
  }
  browserFailed = true;
  return undefined;
}

export async function translateText(text: string, context?: string, signal?: AbortSignal): Promise<TranslationResult> {
  abortIfNeeded(signal);
  if (text.length > MAX_SELECTION_LENGTH) throw new AiError('parse', '选中的内容太长，请分段翻译');
  const selection = text.trim();
  if (!selection) throw new AiError('parse', '没有选中要翻译的文字');
  // Keep the selection cache's line-wrap tolerance, but never flatten paragraph boundaries.
  const source = paragraphs(selection).map(part => part.replace(/\s+/g, ' ')).join('\n\n');
  const direction = detectBilingualDirection(selection);
  const whole = wholeSelection(selection, context);

  let aiError: AiError | undefined;
  const settings = resolveTierProvider('light', 'translate');
  const useAI = isProviderUsable(settings);
  if (useAI) {
    const cached = await readCache(source, 'ai');
    abortIfNeeded(signal);
    if (cached) return cached;
  }

  // Preserve the browser availability deadline even when reading offline.
  const [hit, available] = await Promise.all([
    whole ? readParagraphs(db.translationParagraphs, selection, direction, settings?.model).catch(() => undefined) : undefined,
    useAI ? undefined : browserEngine(signal)
  ]);
  abortIfNeeded(signal);
  if (hit) return { text: hit.translatedText, notes: [], engine: 'ai', cached: true };

  if (useAI) {
    try {
      const result = await translateWithAi(settings, selection, context, signal);
      const entries = whole ? pairs({
        sourceText: selection, translatedText: result.text, direction, model: settings.model, updatedAt: Date.now()
      }) : [];
      return await saveCache(source, result, signal, entries);
    } catch (error) {
      if (!(error instanceof AiError) || error.code === 'aborted') throw error;
      aiError = error;
    }
  }

  const browser = useAI ? await browserEngine(signal) : available;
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

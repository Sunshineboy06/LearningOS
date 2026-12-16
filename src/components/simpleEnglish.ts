import {
  AiError,
  getAiSettings,
  isProviderUsable,
  getCachedEnSenses,
  providerToAiSettings,
  resolveAiProvider,
  saveCachedEnSenses,
  streamComplete,
  type AiMessage,
  type AiSettings,
  type Sense
} from '../lib';

export const SIMPLE_EN_ENABLED_KEY = 'lo.wordCard.showSimpleEn';
/** Legacy localStorage key; migrated into IndexedDB by the core dictionary cache. */
export const SIMPLE_EN_CACHE_KEY = 'lo.simpleEn.cache.v1';

// Small synchronous mirror so reopened cards can show a cached hit without waiting a frame.
const memoryCache = new Map<string, string>();

const SIMPLE_EN_SYSTEM_PROMPT = [
  'Explain the target English word using very simple, everyday English (A2-B1 level, basic common vocabulary) for an English learner.',
  'Rules:',
  '- Output 1 or 2 short lines only (max 25 words total).',
  '- Plain English only: no Chinese, no markdown, no quotes, no bullet symbols, and do not repeat the headword prefix.',
  '- Do not use the target word itself in the explanation.',
  '- If a context sentence is provided, prioritize the meaning used in that sentence.'
].join('\n');

export function normalizeSimpleEnKey(word: string): string {
  return word.trim().toLowerCase();
}

export function getSimpleEnEnabled(): boolean {
  try {
    return localStorage.getItem(SIMPLE_EN_ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setSimpleEnEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SIMPLE_EN_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

export function getCachedSimpleEnglish(word: string): string | null {
  const key = normalizeSimpleEnKey(word);
  if (!key) return null;
  return memoryCache.get(key) ?? null;
}

export function setCachedSimpleEnglish(word: string, text: string): void {
  const key = normalizeSimpleEnKey(word);
  const clean = text.trim();
  if (!key || !clean) return;
  memoryCache.set(key, clean);
}

export function clearSimpleEnglishCache(): void {
  memoryCache.clear();
}

function sensesToText(senses: Sense[]): string {
  return senses
    .map((sense) => (sense.pos ? `${sense.pos} ${sense.meaning}` : sense.meaning).trim())
    .filter(Boolean)
    .join('\n');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function cleanSimpleEnglish(raw: string, word: string): string {
  let text = raw.trim();
  if (!text) return '';

  const fenced = text.match(/^```(?:\w+)?\s*([\s\S]*?)\s*```$/);
  if (fenced) text = fenced[1].trim();

  text = text.replace(/\*\*|__/g, '');

  const head = word.trim();
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      let cleaned = line.replace(/^[-*•·]\s+/, '').replace(/^\d+\.\s+/, '');
      if (index === 0 && head) {
        const prefixRe = new RegExp(`^${escapeRegExp(head)}\\s*[:\\-–—]\\s*`, 'i');
        cleaned = cleaned.replace(prefixRe, '');
      }
      cleaned = cleaned.replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '').trim();
      return cleaned;
    })
    .filter(Boolean)
    .slice(0, 2);

  return lines.join('\n').trim();
}

function resolveSimpleEnglishTarget(): { settings: AiSettings; providerId?: string } | null {
  const provider = resolveAiProvider(undefined, 'explain');
  if (isProviderUsable(provider)) {
    return { settings: providerToAiSettings(provider), providerId: provider.id };
  }
  const legacy = getAiSettings();
  if (isProviderUsable(legacy)) {
    return { settings: legacy };
  }
  return null;
}

export function hasSimpleEnglishAi(): boolean {
  return resolveSimpleEnglishTarget() !== null;
}

export interface FetchSimpleEnglishParams {
  word: string;
  query?: string;
  sentence?: string;
  senses?: Sense[];
  articleId?: string;
  signal?: AbortSignal;
  forceRefresh?: boolean;
  onDelta?: (partialText: string) => void;
}

export interface SimpleEnglishResult {
  text: string;
  cached: boolean;
}

export async function fetchSimpleEnglish(
  params: FetchSimpleEnglishParams
): Promise<SimpleEnglishResult> {
  const key = normalizeSimpleEnKey(params.word);
  if (!key) {
    throw new AiError('parse', '缺少可解释的词条');
  }

  if (!params.forceRefresh) {
    const stored = await getCachedEnSenses(key);
    const cachedText = stored ? sensesToText(stored.enSenses) : '';
    if (cachedText) {
      memoryCache.set(key, cachedText);
      return { text: cachedText, cached: true };
    }
    const memory = memoryCache.get(key);
    if (memory) {
      return { text: memory, cached: true };
    }
  }

  const target = resolveSimpleEnglishTarget();
  if (!target) {
    throw new AiError('no-key', '还没有设置 API Key');
  }

  const payload: Record<string, string> = { word: params.word.trim() };
  const trimmedQuery = params.query?.trim();
  if (trimmedQuery && trimmedQuery.toLowerCase() !== key) {
    payload.form = trimmedQuery;
  }
  const trimmedSentence = params.sentence?.trim();
  if (trimmedSentence) {
    payload.sentence = trimmedSentence.slice(0, 280);
  }
  if (params.senses && params.senses.length > 0) {
    const hint = params.senses
      .slice(0, 2)
      .map((s) => (s.pos ? `${s.pos} ${s.meaning}` : s.meaning))
      .join('；')
      .slice(0, 80);
    if (hint) payload.zhHint = hint;
  }

  const messages: AiMessage[] = [
    { role: 'system', content: SIMPLE_EN_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(payload) }
  ];

  const full = await streamComplete(target.settings, messages, {
    maxTokens: 240,
    temperature: 0.2,
    signal: params.signal,
    feature: 'explain',
    articleId: params.articleId,
    providerId: target.providerId,
    onDelta: (_delta, accumulated) => {
      const partial = cleanSimpleEnglish(accumulated, params.word);
      if (partial) params.onDelta?.(partial);
    }
  });

  const cleaned = cleanSimpleEnglish(full, params.word);
  if (!cleaned) {
    throw new AiError('parse', 'AI 没有返回有效的简单英文释义');
  }

  try {
    await saveCachedEnSenses(key, cleaned, target.settings.model);
  } catch {
    // A cache write failure must not discard a completed explanation.
  }
  memoryCache.set(key, cleaned);
  return { text: cleaned, cached: false };
}

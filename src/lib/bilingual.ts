import { getAiSettings, streamComplete, type AiMessage } from './ai';
import { isProviderUsable } from './gateway';
import { providerToAiSettings, resolveAiProvider } from './ai-providers';
import { db } from './db';
import { timelineChanged } from './events';
import { isMemoryEnabled } from './memory';
import { detectBilingualDirection, hashBilingualSource, indexSegments, readParagraphs } from './translation-paragraphs';
import {
  AiError,
  type AiSettings,
  type BilingualDirection,
  type BilingualSegment,
  type BilingualStreamEvent
} from './types';

export { detectBilingualDirection, hashBilingualSource };

export interface TranslateBilingualParams {
  articleId: string;
  scope: string;
  sourceText: string;
  contextBefore?: string;
  spaceId?: string;
  direction?: BilingualDirection;
  force?: boolean;
  providerId?: string;
  signal?: AbortSignal;
  onDelta?: (partial: string, delta: string) => void;
  onEvent?: (event: BilingualStreamEvent) => void;
}

export interface BilingualQueueEnqueueOptions {
  priority?: number;
}

function buildCacheKey(
  articleId: string,
  scope: string,
  direction: BilingualDirection,
  sourceHash: string,
  model: string
): string {
  return `${articleId}:${scope}:${direction}:${model}:${sourceHash}`;
}

function resolveBilingualAi(preferredProviderId?: string): {
  settings: AiSettings;
  providerId?: string;
} | null {
  const provider = resolveAiProvider(preferredProviderId, 'bilingual');
  if (isProviderUsable(provider)) {
    return { settings: providerToAiSettings(provider), providerId: provider.id };
  }
  const legacy = getAiSettings();
  if (isProviderUsable(legacy)) {
    return { settings: legacy, providerId: preferredProviderId };
  }
  return null;
}

async function loadConfirmedMemoryHints(spaceId?: string): Promise<string[]> {
  // W4: memory switched off by the user.
  if (!isMemoryEnabled()) return [];
  try {
    const all = await db.memories.toArray();
    const relevant = all
      .filter((m) => {
        if (m.status !== 'confirmed' || m.deletedAt !== undefined) return false;
        if (!m.spaceId) return true;
        return spaceId !== undefined && m.spaceId === spaceId;
      })
      .sort((a, b) => {
        const prio = (cat: string) => (cat === 'terminology' ? 0 : cat === 'preference' ? 1 : 2);
        return prio(a.category) - prio(b.category) || b.updatedAt - a.updatedAt;
      })
      .slice(0, 10);

    const hints: string[] = [];
    let totalChars = 0;
    for (const mem of relevant) {
      const line = `[${mem.category}] ${mem.content.trim()}`;
      if (totalChars + line.length > 1000) break;
      hints.push(line);
      totalChars += line.length;
    }
    return hints;
  } catch {
    return [];
  }
}

export async function getCachedBilingual(
  articleId: string,
  scope: string,
  sourceText: string,
  direction: BilingualDirection,
  model?: string
): Promise<BilingualSegment | undefined> {
  sourceText = sourceText.replace(/\r\n?/g, '\n').trim();
  const sourceHash = hashBilingualSource(sourceText);
  if (model) {
    const direct = await db.bilingualTranslations.get(
      buildCacheKey(articleId, scope, direction, sourceHash, model)
    );
    if (direct?.sourceText === sourceText) return direct;
  }

  const scoped = await db.bilingualTranslations
    .where('[articleId+scope]')
    .equals([articleId, scope])
    .toArray();
  const candidates = scoped
    .filter(seg => seg.direction === direction && seg.sourceHash === sourceHash &&
      seg.sourceText === sourceText)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const sameModel = candidates.find(row => row.model === model);
  if (sameModel || (!model && candidates.length)) return sameModel ?? candidates[0];

  const shared = await readParagraphs(db.translationParagraphs, sourceText, direction, model);
  if (!shared || (candidates.length && shared.model !== model)) return candidates[0];
  const key = buildCacheKey(articleId, scope, direction, sourceHash, shared.model);
  // The page pane also reads here directly, without starting a stream.
  return db.transaction('rw', db.bilingualTranslations, async () => {
    const existing = await db.bilingualTranslations.get(key);
    if (existing?.sourceText === sourceText) return existing;
    const segment = { key, articleId, scope, sourceText, direction, sourceHash, ...shared, updatedAt: Date.now() };
    await db.bilingualTranslations.put(segment);
    return segment;
  });
}

export async function listBilingualSegments(
  articleId: string,
  direction?: BilingualDirection
): Promise<BilingualSegment[]> {
  const rows = await db.bilingualTranslations.where('articleId').equals(articleId).toArray();
  return rows
    .filter((row) => !direction || row.direction === direction)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function clearBilingualCache(articleId: string): Promise<number> {
  return db.transaction('rw', db.bilingualTranslations, db.translationParagraphs, async () => {
    await db.translationParagraphs.where('articleId').equals(articleId).delete();
    return db.bilingualTranslations.where('articleId').equals(articleId).delete();
  });
}

function buildBilingualMessages(
  sourceText: string,
  direction: BilingualDirection,
  contextBefore: string | undefined,
  memoryHints: string[]
): AiMessage[] {
  const targetLang = direction === 'en-zh' ? '简体中文' : 'natural, idiomatic academic English';
  const sourceLang = direction === 'en-zh' ? 'English' : 'Chinese';

  const systemParts: string[] = [
    `You are a precise academic bilingual translator. Translate the user's ${sourceLang} excerpt into ${targetLang}.`,
    'Rules:',
    '1. Output ONLY the translation text with no preamble, explanation, or surrounding quotes.',
    '2. Preserve paragraph breaks, Markdown structure, inline code, and LaTeX math formulas ($...$ / $$...$$) verbatim.',
    '3. Maintain exact technical accuracy and natural flow.'
  ];

  if (memoryHints.length > 0) {
    systemParts.push(
      'Respect the learner’s confirmed terminology and preferences below:',
      ...memoryHints.map((h) => `- ${h}`)
    );
  }

  const userParts: string[] = [];
  if (contextBefore?.trim()) {
    userParts.push(
      'Preceding context (reference only, DO NOT translate this section):',
      contextBefore.trim().slice(-400),
      '---',
      'Translate the following excerpt:'
    );
  }
  userParts.push(sourceText);

  return [
    { role: 'system', content: systemParts.join('\n') },
    { role: 'user', content: userParts.join('\n') }
  ];
}

/**
 * Streams a bilingual translation for a page/block scope with Dexie caching and confirmed space-memory injection.
 */
export async function translateBilingualStream(
  params: TranslateBilingualParams
): Promise<BilingualSegment> {
  const sourceText = params.sourceText.replace(/\r\n?/g, '\n').trim();
  const direction = params.direction ?? detectBilingualDirection(sourceText);
  const sourceHash = hashBilingualSource(sourceText);

  if (!sourceText) {
    const empty: BilingualSegment = {
      key: buildCacheKey(params.articleId, params.scope, direction, sourceHash, 'empty'),
      articleId: params.articleId,
      scope: params.scope,
      sourceHash,
      direction,
      model: 'empty',
      sourceText: '',
      translatedText: '',
      updatedAt: Date.now()
    };
    return empty;
  }

  const resolved = resolveBilingualAi(params.providerId);
  const activeModel = resolved?.settings.model;

  // Serve cached translation first unless force refresh is requested.
  if (!params.force) {
    const cached = await getCachedBilingual(
      params.articleId,
      params.scope,
      sourceText,
      direction,
      activeModel
    );
    if (cached) {
      params.onEvent?.({
        type: 'start',
        key: cached.key,
        scope: params.scope,
        direction,
        cached: true
      });
      params.onDelta?.(cached.translatedText, cached.translatedText);
      params.onEvent?.({
        type: 'segment',
        key: cached.key,
        scope: params.scope,
        segment: cached,
        cached: true
      });
      params.onEvent?.({
        type: 'done',
        key: cached.key,
        scope: params.scope,
        segment: cached,
        cached: true
      });
      return cached;
    }
  }

  if (!resolved) {
    const err = new AiError('no-key', '还没有设置 AI 服务商或 API Key，无法启动实时双栏翻译');
    params.onEvent?.({
      type: 'error',
      scope: params.scope,
      message: err.message,
      code: err.code
    });
    throw err;
  }

  const { settings, providerId } = resolved;
  const key = buildCacheKey(params.articleId, params.scope, direction, sourceHash, settings.model);
  const spaceId = params.spaceId ?? (await db.articleSummaries.get(params.articleId))?.spaceId;
  const memoryHints = await loadConfirmedMemoryHints(spaceId);
  const messages = buildBilingualMessages(sourceText, direction, params.contextBefore, memoryHints);

  params.onEvent?.({
    type: 'start',
    key,
    scope: params.scope,
    direction,
    cached: false
  });

  try {
    const translatedText = await streamComplete(settings, messages, {
      feature: 'bilingual',
      spaceId,
      articleId: params.articleId,
      providerId,
      signal: params.signal,
      temperature: 0.15,
      maxTokens: Math.min(4096, Math.max(512, Math.ceil(sourceText.length * 2.5))),
      onDelta: (delta, full) => {
        params.onDelta?.(full, delta);
        params.onEvent?.({
          type: 'delta',
          key,
          scope: params.scope,
          delta,
          translatedText: full
        });
      }
    });

    const now = Date.now();
    const segment: BilingualSegment = {
      key,
      articleId: params.articleId,
      scope: params.scope,
      sourceHash,
      direction,
      model: settings.model,
      sourceText,
      translatedText,
      updatedAt: now
    };
    await db.transaction('rw', db.bilingualTranslations, db.translationParagraphs, async () => {
      await db.bilingualTranslations.put(segment);
      await indexSegments(db.translationParagraphs, [segment]);
    });

    try {
      await db.timelineEvents.add({
        id: crypto.randomUUID(),
        type: 'translation_used',
        title: `双栏翻译：${params.scope}`,
        ...(spaceId ? { spaceId } : {}),
        articleId: params.articleId,
        entityId: key,
        meta: { direction, model: settings.model },
        createdAt: now
      });
      timelineChanged.emit();
    } catch {
      // Non-critical timeline log.
    }

    params.onEvent?.({
      type: 'segment',
      key,
      scope: params.scope,
      segment,
      cached: false
    });
    params.onEvent?.({
      type: 'done',
      key,
      scope: params.scope,
      segment,
      cached: false
    });
    return segment;
  } catch (error) {
    const code = error instanceof AiError ? error.code : undefined;
    const message = error instanceof Error ? error.message : '双栏翻译失败';
    params.onEvent?.({
      type: 'error',
      key,
      scope: params.scope,
      message,
      code
    });
    throw error;
  }
}

// ---------- Concurrency-Controlled Translation Queue ----------

interface QueuedTask {
  params: TranslateBilingualParams;
  priority: number;
  seq: number;
  controller: AbortController;
  resolve: (value: BilingualSegment) => void;
  reject: (reason?: unknown) => void;
}

/**
 * Lightweight priority concurrency queue for real-time bilingual reading (default concurrency = 2).
 * Supports priority preemption, per-article cancellation, and pause/resume.
 */
export class BilingualQueue {
  private readonly concurrency: number;
  private readonly pending: QueuedTask[] = [];
  private readonly active = new Set<QueuedTask>();
  private isPaused = false;
  private seqCounter = 0;

  constructor(concurrency = 2) {
    this.concurrency = Math.max(1, Math.floor(concurrency));
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  get activeCount(): number {
    return this.active.size;
  }

  get paused(): boolean {
    return this.isPaused;
  }

  enqueue(
    params: TranslateBilingualParams,
    opts: BilingualQueueEnqueueOptions = {}
  ): Promise<BilingualSegment> {
    const priority = opts.priority ?? 0;
    const controller = new AbortController();

    if (params.signal?.aborted) {
      return Promise.reject(new AiError('aborted', '翻译已取消'));
    }

    return new Promise<BilingualSegment>((resolve, reject) => {
      const task: QueuedTask = {
        params,
        priority,
        seq: ++this.seqCounter,
        controller,
        resolve,
        reject
      };

      const onCallerAbort = () => {
        const idx = this.pending.indexOf(task);
        if (idx >= 0) {
          this.pending.splice(idx, 1);
          reject(new AiError('aborted', '翻译已取消'));
          return;
        }
        controller.abort(params.signal?.reason);
      };
      params.signal?.addEventListener('abort', onCallerAbort, { once: true });

      const origResolve = task.resolve;
      const origReject = task.reject;
      task.resolve = (val) => {
        params.signal?.removeEventListener('abort', onCallerAbort);
        origResolve(val);
      };
      task.reject = (err) => {
        params.signal?.removeEventListener('abort', onCallerAbort);
        origReject(err);
      };

      this.pending.push(task);
      this.pending.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      this.pump();
    });
  }

  pause(): void {
    this.isPaused = true;
  }

  resume(): void {
    if (!this.isPaused) return;
    this.isPaused = false;
    this.pump();
  }

  cancelArticle(articleId: string): void {
    const abortErr = new AiError('aborted', '已取消该材料的翻译任务');
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i].params.articleId === articleId) {
        const [removed] = this.pending.splice(i, 1);
        removed.controller.abort(abortErr);
        removed.reject(abortErr);
      }
    }
    for (const task of this.active) {
      if (task.params.articleId === articleId) {
        task.controller.abort(abortErr);
      }
    }
  }

  cancelAll(): void {
    const abortErr = new AiError('aborted', '已取消所有翻译任务');
    while (this.pending.length > 0) {
      const task = this.pending.shift()!;
      task.controller.abort(abortErr);
      task.reject(abortErr);
    }
    for (const task of this.active) {
      task.controller.abort(abortErr);
    }
  }

  private pump(): void {
    if (this.isPaused) return;
    while (this.active.size < this.concurrency && this.pending.length > 0) {
      const task = this.pending.shift()!;
      if (task.controller.signal.aborted) {
        task.reject(new AiError('aborted', '翻译已取消'));
        continue;
      }
      this.active.add(task);
      const mergedSignal = task.params.signal
        ? AbortSignal.any([task.params.signal, task.controller.signal])
        : task.controller.signal;

      translateBilingualStream({ ...task.params, signal: mergedSignal })
        .then((segment) => task.resolve(segment))
        .catch((err) => task.reject(err))
        .finally(() => {
          this.active.delete(task);
          this.pump();
        });
    }
  }
}

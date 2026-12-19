<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import {
    AiError,
    BilingualQueue,
    aiConfigured,
    buildAlignedPageSlices,
    clearBilingualCache,
    getCachedBilingual,
    getMonthlyAiUsage,
    hashBilingualSource,
    isProviderUsable,
    listAiProviders,
    listBilingualSegments,
    onProvidersChanged,
    resolveAiProvider,
    translateBilingualStream,
    type AiProviderConfig,
    type AlignedPageSlice,
    type BilingualDirection,
    type BilingualSegment,
    type Block,
    type MaterialPage
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import GlassSelect from '../GlassSelect.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import {
    buildAlignedPairs,
    normalizeAlignedTranslation,
    type AlignedParagraphPair
  } from './alignedInline';

  interface Props {
    articleId: string;
    spaceId?: string;
    mode: 'page' | 'blocks';
    page?: number;
    pages?: MaterialPage[];
    blocks?: Block[];
    visibleIndices?: number[];
    direction?: BilingualDirection;
    autoPrefetch?: boolean;
    onDirectionChange?: (d: BilingualDirection) => void;
    onGoSettings?: (focus?: 'ai' | 'account') => void;
    onRequestAlignedCopy?: () => void;
    onRequestAlignedCopyModal?: () => void;
  }

  let {
    articleId,
    spaceId,
    mode,
    page = 1,
    pages = [],
    blocks = [],
    visibleIndices = [],
    direction = 'en-zh',
    autoPrefetch = true,
    onDirectionChange,
    onGoSettings,
    onRequestAlignedCopy,
    onRequestAlignedCopyModal
  }: Props = $props();

  type BlockStatus = 'idle' | 'queued' | 'streaming' | 'done' | 'cached' | 'error';

  interface BlockTranslationState {
    status: BlockStatus;
    text: string;
    error?: string;
    model?: string;
  }

  const queue = new BilingualQueue(2);

  let activeDirection = $state<BilingualDirection>('en-zh');
  let providers = $state<AiProviderConfig[]>([]);
  let selectedProviderId = $state('');
  let hasLegacyKey = $state(false);
  let budgetBlocked = $state(false);
  let budgetMessage = $state('');
  let bannerError = $state('');
  let bannerNeedsSettings = $state(false);

  // Page mode state
  let stitchCrossPage = $state(true);
  let absorbedExpanded = $state(false);
  let carriedExpanded = $state(false);
  let pageStatus = $state<'idle' | 'streaming' | 'done' | 'cached' | 'error' | 'empty' | 'absorbed'>('idle');
  let pageTranslated = $state('');
  let pageError = $state('');
  let pageModel = $state('');
  let prefetchedPage = $state<number | null>(null);
  let pageAbort: AbortController | null = null;
  let prefetchAbort: AbortController | null = null;
  let pageRunSeq = 0;
  /** Pages already requested by the window prefetch, so paging never re-requests them. */
  const windowRequested = new Set<string>();
  const windowAborters = new Set<AbortController>();

  let alignedSlices = $derived.by<AlignedPageSlice[]>(() => {
    if (!stitchCrossPage || pages.length === 0) return [];
    return buildAlignedPageSlices(pages);
  });

  let currentSlice = $derived.by<AlignedPageSlice | null>(() => {
    if (!stitchCrossPage || alignedSlices.length === 0) return null;
    return alignedSlices.find((s) => s.page === page) ?? null;
  });

  /** Paragraph-by-paragraph pairs so the translation keeps the page's line structure. */
  let pagePairs = $derived.by<AlignedParagraphPair[]>(() => {
    if (!pageTranslated.trim()) return [];
    const source = resolvePageTranslationInput(page).sourceText;
    return buildAlignedPairs(source, pageTranslated);
  });

  $effect(() => {
    void [articleId, page, stitchCrossPage];
    absorbedExpanded = false;
    carriedExpanded = false;
  });

  // Blocks mode state
  let blockStates = $state<Record<number, BlockTranslationState>>({});
  let autoPaused = $state(false);
  let clearingCache = $state(false);
  let hydratedKey = $state('');
  let blockRunGen = 0;
  let lastBlocksArticleId = '';
  const manualBlockAborts = new Set<AbortController>();

  function abortManualBlocks() {
    for (const ctrl of manualBlockAborts) {
      ctrl.abort();
    }
    manualBlockAborts.clear();
  }

  let usableProviders = $derived(providers.filter((p) => isProviderUsable(p)));
  let hasUsableAi = $derived(usableProviders.length > 0 || hasLegacyKey);
  let selectedProvider = $derived(providers.find((p) => p.id === selectedProviderId));
  let providerShort = $derived(selectedProvider ? selectedProvider.label : '自动');
  let providerOptions = $derived([
    { value: '', label: '默认模型（自动）', description: '自动选择已配置的服务商' },
    ...providers.map((p) => ({
      value: p.id,
      label: `${p.label}${p.model ? ` · ${p.model}` : ''}`,
      ...(!p.enabled
        ? { description: '已停用', disabled: true }
        : !isProviderUsable(p)
          ? { description: '未配置', disabled: true }
          : {})
    }))
  ]);

  // Keep local activeDirection aligned when parent updates `direction`
  $effect(() => {
    activeDirection = direction;
  });

  function goSettings(focus: 'ai' | 'account' = 'ai') {
    if (onGoSettings) {
      onGoSettings(focus);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.hash = `#/settings?tab=${focus}`;
    }
  }

  function activeModelName(): string | undefined {
    const resolved = resolveAiProvider(selectedProviderId || undefined, 'bilingual');
    return resolved?.model;
  }

  function refreshProviders() {
    providers = listAiProviders();
    hasLegacyKey = aiConfigured();
    if (selectedProviderId && !providers.some((p) => p.id === selectedProviderId)) {
      selectedProviderId = '';
    }
    void refreshBudget();
  }

  async function refreshBudget() {
    try {
      const usage = await getMonthlyAiUsage();
      budgetBlocked = usage.blocked;
      if (usage.blocked) {
        budgetMessage =
          usage.dailyRatio >= 1 && (usage.config.dailyTokenLimit || usage.config.dailyCostLimitUsd)
            ? '今日 AI Token 用量已达预算上限，实时翻译已暂停'
            : '本月 AI Token 用量已达预算上限，实时翻译已暂停';
      } else {
        budgetMessage = '';
      }
    } catch {
      budgetBlocked = false;
      budgetMessage = '';
    }
  }

  function isBudgetError(err: unknown): boolean {
    if (err instanceof AiError && err.status === 429 && err.message.includes('预算')) return true;
    if (err instanceof Error && (err.message.includes('Token 用量') || err.message.includes('预算'))) {
      return true;
    }
    return false;
  }

  function handleDirectionToggle() {
    const next: BilingualDirection = activeDirection === 'en-zh' ? 'zh-en' : 'en-zh';
    activeDirection = next;
    onDirectionChange?.(next);
  }

  // Subscribe to AI provider & budget updates
  $effect(() => {
    refreshProviders();
    const unsub = onProvidersChanged(() => refreshProviders());
    return () => unsub();
  });

  // ---- Page mode helpers ----
  function extractPageText(targetPage: number): string {
    const found = pages.find((p) => p.page === targetPage);
    if (found) {
      const direct = found.text?.trim();
      if (direct) return direct;
      if (found.blocks && found.blocks.length > 0) {
        const joined = found.blocks
          .map((b) => b.text.trim())
          .filter(Boolean)
          .join('\n\n');
        if (joined) return joined;
      }
    }
    if (targetPage === page && blocks.length > 0) {
      return blocks
        .map((b) => b.text.trim())
        .filter(Boolean)
        .join('\n\n');
    }
    return '';
  }

  function resolvePageTranslationInput(targetPage: number): {
    scope: string;
    sourceText: string;
    slice: AlignedPageSlice | null;
  } {
    if (stitchCrossPage && alignedSlices.length > 0) {
      const slice = alignedSlices.find((s) => s.page === targetPage) ?? null;
      if (slice) {
        return {
          scope: `aligned-page:${targetPage}`,
          sourceText: slice.translateText.trim(),
          slice
        };
      }
    }
    return {
      scope: `page:${targetPage}`,
      sourceText: extractPageText(targetPage),
      slice: null
    };
  }

  function abortPageTasks() {
    if (pageAbort) {
      pageAbort.abort();
      pageAbort = null;
    }
    if (prefetchAbort) {
      prefetchAbort.abort();
      prefetchAbort = null;
    }
  }

  function abortWindowPrefetch() {
    for (const ctrl of windowAborters) ctrl.abort();
    windowAborters.clear();
    windowRequested.clear();
  }

  /**
   * Translate the next couple of pages in the background so paging shows a finished page.
   * Requests are remembered by scope, so scrolling back and forth never re-translates.
   */
  async function prefetchWindow(
    currentArticleId: string,
    currentSpaceId: string | undefined,
    fromPage: number,
    dir: BilingualDirection,
    providerId: string | undefined
  ) {
    if (!autoPrefetch || !hasUsableAi || budgetBlocked) return;
    const prevText = resolvePageTranslationInput(fromPage).sourceText;
    for (let target = fromPage + 1; target <= fromPage + 2; target++) {
      if (target > pages.length) break;
      const input = resolvePageTranslationInput(target);
      if (!input.sourceText) continue;
      const key = `${currentArticleId}|${input.scope}|${dir}|${providerId ?? ''}`;
      if (windowRequested.has(key)) continue;
      windowRequested.add(key);

      const controller = new AbortController();
      windowAborters.add(controller);
      try {
        await translateBilingualStream({
          articleId: currentArticleId,
          spaceId: currentSpaceId,
          scope: input.scope,
          sourceText: input.sourceText,
          contextBefore: prevText.slice(-400),
          direction: dir,
          providerId,
          signal: controller.signal
        });
        if (!controller.signal.aborted) prefetchedPage = target;
      } catch {
        // Silent prefetch never interrupts or alerts the user
        windowRequested.delete(key);
      } finally {
        windowAborters.delete(controller);
      }
    }
  }

  async function translateCurrentPage(force: boolean) {
    const currentArticleId = articleId;
    const currentSpaceId = spaceId;
    const targetPage = page;
    const dir = activeDirection;
    const providerId = selectedProviderId || undefined;
    const pageInput = resolvePageTranslationInput(targetPage);
    const { scope, sourceText, slice } = pageInput;

    abortPageTasks();
    const seq = ++pageRunSeq;
    prefetchedPage = null;
    pageError = '';
    bannerError = '';
    bannerNeedsSettings = false;

    if (!sourceText) {
      pageStatus = slice?.absorbedFromStart ? 'absorbed' : 'empty';
      pageTranslated = '';
      pageModel = '';
      return;
    }

    // Serve cache immediately when available (works even without AI Key)
    if (!force) {
      try {
        const cached = await getCachedBilingual(
          currentArticleId,
          scope,
          sourceText,
          dir,
          activeModelName()
        );
        if (seq !== pageRunSeq) return;
        if (cached) {
          pageStatus = 'cached';
          pageTranslated = normalizeAlignedTranslation(cached.translatedText);
          pageModel = cached.model;
          void prefetchWindow(
            currentArticleId,
            currentSpaceId,
            targetPage,
            dir,
            providerId
          );
          return;
        }
      } catch {
        // Fall through to live translation
      }
    }

    if (!hasUsableAi) {
      pageStatus = 'idle';
      pageTranslated = '';
      pageModel = '';
      return;
    }

    if (budgetBlocked) {
      pageStatus = 'idle';
      pageTranslated = '';
      return;
    }

    const controller = new AbortController();
    pageAbort = controller;
    pageStatus = 'streaming';
    pageTranslated = '';
    pageModel = '';

    const prevText = targetPage > 1 ? resolvePageTranslationInput(targetPage - 1).sourceText : '';
    let fromCache = false;

    try {
      const segment = await translateBilingualStream({
        articleId: currentArticleId,
        spaceId: currentSpaceId,
        scope,
        sourceText,
        contextBefore: prevText ? prevText.slice(-400) : undefined,
        direction: dir,
        force,
        providerId,
        signal: controller.signal,
        onDelta: (partial) => {
          if (seq !== pageRunSeq) return;
          pageTranslated = partial;
        },
        onEvent: (ev) => {
          if (seq !== pageRunSeq) return;
          if (ev.type === 'start' && ev.cached) {
            fromCache = true;
          }
        }
      });

      if (seq !== pageRunSeq) return;
      pageTranslated = normalizeAlignedTranslation(segment.translatedText);
      pageModel = segment.model;
      pageStatus = fromCache ? 'cached' : 'done';
      await refreshBudget();

      void prefetchWindow(
        currentArticleId,
        currentSpaceId,
        targetPage,
        dir,
        providerId
      );
    } catch (err) {
      if (seq !== pageRunSeq) return;
      if (err instanceof AiError && err.code === 'aborted') {
        return;
      }
      pageStatus = 'error';
      if (err instanceof AiError && err.code === 'no-key') {
        pageError = err.message;
        bannerError = err.message;
        bannerNeedsSettings = true;
      } else if (isBudgetError(err)) {
        pageError = err instanceof Error ? err.message : '已达 AI 预算上限';
        bannerError = pageError;
        bannerNeedsSettings = true;
        await refreshBudget();
      } else {
        pageError = err instanceof Error ? err.message : '本页翻译失败，请稍后重试';
        bannerNeedsSettings = err instanceof AiError && err.status === 401;
      }
    } finally {
      if (pageAbort === controller) {
        pageAbort = null;
      }
    }
  }

  // Trigger page translation when in page mode
  $effect(() => {
    if (mode !== 'page') {
      untrack(() => abortPageTasks());
      return;
    }
    const _articleId = articleId;
    const _page = page;
    const _dir = activeDirection;
    const _provider = selectedProviderId;
    const _pagesLen = pages.length;
    const _blocksLen = blocks.length;
    const _hasAi = hasUsableAi;
    const _blocked = budgetBlocked;
    const _stitch = stitchCrossPage;
    void [_articleId, _page, _dir, _provider, _pagesLen, _blocksLen, _hasAi, _blocked, _stitch];

    untrack(() => {
      void translateCurrentPage(false);
    });

    return () => {
      abortPageTasks();
    };
  });

  // ---- Blocks mode helpers ----
  function makeBlocksRunKey(
    aid: string,
    dir: BilingualDirection,
    pid: string,
    count: number
  ): string {
    return `${aid}|${dir}|${pid}|${count}`;
  }

  function updateBlockState(index: number, patch: Partial<BlockTranslationState>) {
    const prev = blockStates[index] ?? { status: 'idle' as BlockStatus, text: '' };
    blockStates = {
      ...blockStates,
      [index]: { ...prev, ...patch }
    };
  }

  function enqueueBlock(index: number, opts: { priority?: number; force?: boolean } = {}) {
    if (mode !== 'blocks') return;
    const block = blocks[index];
    if (!block) return;
    const text = block.text.trim();
    if (!text) return;

    const current = blockStates[index];
    if (
      !opts.force &&
      current &&
      (current.status === 'queued' ||
        current.status === 'streaming' ||
        current.status === 'done' ||
        current.status === 'cached')
    ) {
      return;
    }

    if (!hasUsableAi && !opts.force) return;
    if (budgetBlocked) return;

    const gen = blockRunGen;
    const currentArticleId = articleId;
    const currentSpaceId = spaceId;
    const dir = activeDirection;
    const providerId = selectedProviderId || undefined;
    const contextBefore =
      index > 0
        ? blocks
            .slice(Math.max(0, index - 2), index)
            .map((b) => b.text.trim())
            .filter(Boolean)
            .join('\n')
        : undefined;

    updateBlockState(index, {
      status: 'queued',
      error: undefined,
      ...(opts.force ? { text: '' } : {})
    });

    let fromCache = false;
    const translateParams = {
      articleId: currentArticleId,
      spaceId: currentSpaceId,
      scope: `block:${index}`,
      sourceText: text,
      contextBefore,
      direction: dir,
      force: opts.force,
      providerId,
      onDelta: (partial: string) => {
        if (gen !== blockRunGen) return;
        updateBlockState(index, {
          status: 'streaming',
          text: partial,
          error: undefined
        });
      },
      onEvent: (ev: { type: string; cached?: boolean }) => {
        if (gen !== blockRunGen) return;
        if (ev.type === 'start') {
          fromCache = Boolean(ev.cached);
          if (!fromCache) {
            updateBlockState(index, { status: 'streaming', error: undefined });
          }
        }
      }
    };

    let taskPromise: Promise<BilingualSegment>;
    if (autoPaused) {
      const ctrl = new AbortController();
      manualBlockAborts.add(ctrl);
      taskPromise = translateBilingualStream({ ...translateParams, signal: ctrl.signal }).finally(
        () => {
          manualBlockAborts.delete(ctrl);
        }
      );
    } else {
      taskPromise = queue.enqueue(translateParams, { priority: opts.priority ?? 1000 - index });
    }

    void taskPromise
      .then((segment) => {
        if (gen !== blockRunGen) return;
        updateBlockState(index, {
          status: fromCache ? 'cached' : 'done',
          text: segment.translatedText,
          model: segment.model,
          error: undefined
        });
        if (!fromCache) {
          void refreshBudget();
        }
      })
      .catch((err) => {
        if (gen !== blockRunGen) return;
        if (err instanceof AiError && err.code === 'aborted') {
          const cur = blockStates[index];
          if (cur && (cur.status === 'queued' || cur.status === 'streaming')) {
            updateBlockState(index, { status: cur.text ? 'done' : 'idle', error: undefined });
          }
          return;
        }
        const msg = err instanceof Error ? err.message : '翻译失败';
        updateBlockState(index, { status: 'error', error: msg });

        if (err instanceof AiError && err.code === 'no-key') {
          bannerError = err.message;
          bannerNeedsSettings = true;
          autoPaused = true;
          queue.pause();
        } else if (isBudgetError(err)) {
          bannerError = msg;
          bannerNeedsSettings = true;
          autoPaused = true;
          queue.pause();
          void refreshBudget();
        } else if (err instanceof AiError && err.status === 401) {
          bannerError = msg;
          bannerNeedsSettings = true;
          autoPaused = true;
          queue.pause();
        }
      });
  }

  // Reset & hydrate cache for blocks mode when article/direction/provider/blocks change
  $effect(() => {
    if (mode !== 'blocks') {
      untrack(() => {
        abortManualBlocks();
        if (lastBlocksArticleId) queue.cancelArticle(lastBlocksArticleId);
        queue.cancelAll();
      });
      return;
    }

    const currentArticleId = articleId;
    const dir = activeDirection;
    const pid = selectedProviderId;
    const list = blocks;
    const runKey = makeBlocksRunKey(currentArticleId, dir, pid, list.length);

    const gen = ++blockRunGen;
    untrack(() => {
      abortManualBlocks();
      if (lastBlocksArticleId) queue.cancelArticle(lastBlocksArticleId);
      queue.cancelAll();
      lastBlocksArticleId = currentArticleId;
      blockStates = {};
      hydratedKey = '';
      bannerError = '';
      bannerNeedsSettings = false;
      if (autoPaused) queue.pause();
      else queue.resume();
    });

    void (async () => {
      try {
        const cachedRows = await listBilingualSegments(currentArticleId, dir);
        if (gen !== blockRunGen) return;
        const preferredModel = activeModelName();
        const byScope = new Map<string, typeof cachedRows>();
        for (const row of cachedRows) {
          if (!row.scope.startsWith('block:')) continue;
          const arr = byScope.get(row.scope) ?? [];
          arr.push(row);
          byScope.set(row.scope, arr);
        }

        const initial: Record<number, BlockTranslationState> = {};
        for (let i = 0; i < list.length; i++) {
          const text = list[i].text.trim();
          if (!text) continue;
          const rows = byScope.get(`block:${i}`);
          if (!rows || rows.length === 0) continue;
          const hash = hashBilingualSource(text);
          const matched =
            (preferredModel
              ? rows.find((r) => r.sourceHash === hash && r.model === preferredModel)
              : undefined) ?? rows.find((r) => r.sourceHash === hash);
          if (matched) {
            initial[i] = {
              status: 'cached',
              text: matched.translatedText,
              model: matched.model
            };
          }
        }
        blockStates = initial;
      } catch {
        // Proceed without pre-hydrated cache
      } finally {
        if (gen === blockRunGen) {
          hydratedKey = runKey;
        }
      }
    })();

    return () => {
      abortManualBlocks();
      queue.cancelArticle(currentArticleId);
    };
  });

  // Schedule visible blocks on demand via BilingualQueue
  $effect(() => {
    if (mode !== 'blocks') return;
    const runKey = makeBlocksRunKey(articleId, activeDirection, selectedProviderId, blocks.length);
    if (hydratedKey !== runKey) return;
    if (autoPaused || !hasUsableAi || budgetBlocked) return;

    const indices =
      visibleIndices.length > 0
        ? visibleIndices
        : blocks
            .map((b, i) => (b.text.trim() ? i : -1))
            .filter((i) => i >= 0)
            .slice(0, 4);

    untrack(() => {
      for (const idx of indices) {
        if (idx < 0 || idx >= blocks.length) continue;
        const st = blockStates[idx];
        if (st && st.status !== 'idle') continue;
        enqueueBlock(idx, { priority: 1000 - idx, force: false });
      }
    });
  });

  function toggleAutoPause() {
    autoPaused = !autoPaused;
    if (autoPaused) {
      queue.pause();
    } else {
      bannerError = '';
      queue.resume();
    }
  }

  function translateAllBlocks() {
    if (!hasUsableAi) {
      bannerError = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可启动全文双栏翻译。';
      bannerNeedsSettings = true;
      return;
    }
    if (budgetBlocked) {
      bannerError = budgetMessage || 'AI 预算已达上限。';
      bannerNeedsSettings = true;
      return;
    }
    bannerError = '';
    bannerNeedsSettings = false;
    if (autoPaused) {
      autoPaused = false;
      queue.resume();
    }
    for (let i = 0; i < blocks.length; i++) {
      if (!blocks[i].text.trim()) continue;
      const st = blockStates[i];
      if (!st || st.status === 'idle' || st.status === 'error') {
        enqueueBlock(i, { priority: 500 - i, force: false });
      }
    }
  }

  async function handleClearCache() {
    if (clearingCache) return;
    clearingCache = true;
    try {
      if (mode === 'page') {
        abortPageTasks();
        await clearBilingualCache(articleId);
        prefetchedPage = null;
        pageTranslated = '';
        pageModel = '';
        pageStatus = 'idle';
        if (hasUsableAi && !budgetBlocked) {
          void translateCurrentPage(true);
        }
      } else {
        blockRunGen++;
        abortManualBlocks();
        queue.cancelArticle(articleId);
        await clearBilingualCache(articleId);
        blockStates = {};
        const runKey = makeBlocksRunKey(articleId, activeDirection, selectedProviderId, blocks.length);
        hydratedKey = runKey;
      }
    } finally {
      clearingCache = false;
    }
  }

  onDestroy(() => {
    abortPageTasks();
    abortWindowPrefetch();
    abortManualBlocks();
    if (lastBlocksArticleId) queue.cancelArticle(lastBlocksArticleId);
    queue.cancelAll();
  });

  let nonEmptyBlockCount = $derived(blocks.filter((b) => b.text.trim().length > 0).length);
  let translatedBlockCount = $derived.by(() => {
    let count = 0;
    for (let i = 0; i < blocks.length; i++) {
      const st = blockStates[i];
      if (st && (st.status === 'done' || st.status === 'cached')) count++;
    }
    return count;
  });
  let inflightBlockCount = $derived.by(() => {
    let count = 0;
    for (let i = 0; i < blocks.length; i++) {
      const st = blockStates[i];
      if (st && (st.status === 'queued' || st.status === 'streaming')) count++;
    }
    return count;
  });
</script>

<section class="bilingual-pane" aria-label="实时中英文双栏对照">
  <header class="bp-toolbar">
    <div class="bp-row">
      <div class="bp-title-group">
        <span class="bp-icon" aria-hidden="true">
          <Icon name="translate" size={15} />
        </span>
        <span class="bp-title">{mode === 'page' ? `第 ${page} 页精译` : '实时对照译文'}</span>
        {#if mode === 'page'}
          {#if pageStatus === 'cached'}
            <span class="status-pill is-cached">已缓存</span>
          {:else if pageStatus === 'streaming'}
            <span class="status-pill is-streaming">译文中…</span>
          {:else if pageStatus === 'done'}
            <span class="status-pill is-done">已译完</span>
          {/if}
        {:else if nonEmptyBlockCount > 0}
          <span class="progress-pill">
            {translatedBlockCount}/{nonEmptyBlockCount} 段
            {#if inflightBlockCount > 0}
              · 进行中 {inflightBlockCount}
            {/if}
          </span>
        {/if}
      </div>

      <button
        type="button"
        class="dir-btn"
        title="切换翻译方向"
        onclick={handleDirectionToggle}
      >
        {activeDirection === 'en-zh' ? '英 → 中' : '中 → 英'}
      </button>
    </div>

    <div class="bp-row bp-controls">
      <GlassSelect
        id="bilingual-provider-select"
        class="provider-select"
        label="选择翻译模型服务商"
        title="切换翻译 AI 服务商"
        value={selectedProviderId}
        display={providerShort}
        icon="sparkles"
        variant="chip"
        placement="down"
        options={providerOptions}
        onChange={(value) => (selectedProviderId = value)}
      />

      <div class="bp-actions">
        {#if mode === 'page'}
          <button
            type="button"
            class="tool-btn"
            class:is-active={stitchCrossPage}
            aria-pressed={stitchCrossPage}
            onclick={() => (stitchCrossPage = !stitchCrossPage)}
            title="开启后自动衔接下一页不完整续句并共享对齐译本缓存"
          >
            <span class="stitch-dot" class:is-on={stitchCrossPage} aria-hidden="true"></span>
            <span>跨页补全断句</span>
          </button>
          <button
            type="button"
            class="tool-btn"
            disabled={!hasUsableAi || budgetBlocked || pageStatus === 'empty' || pageStatus === 'absorbed'}
            onclick={() => void translateCurrentPage(true)}
            title="强制重新翻译本页"
          >
            <Icon name="rotate" size={13} />
            <span>重译本页</span>
          </button>
        {:else}
          <button
            type="button"
            class="tool-btn"
            class:is-paused={autoPaused}
            onclick={toggleAutoPause}
            title={autoPaused ? '恢复滚动自动翻译' : '暂停自动翻译'}
          >
            <Icon name={autoPaused ? 'play' : 'pause'} size={12} />
            <span>{autoPaused ? '恢复自动' : '暂停自动'}</span>
          </button>
          <button
            type="button"
            class="tool-btn"
            disabled={!hasUsableAi || budgetBlocked || nonEmptyBlockCount === 0}
            onclick={translateAllBlocks}
            title="将全文未译段落加入翻译队列"
          >
            <span>译完全文</span>
          </button>
        {/if}
        {#if onRequestAlignedCopy}
          <button
            type="button"
            class="tool-btn is-accent"
            onclick={() => onRequestAlignedCopy?.()}
            title="一键开启原地对齐译文，可随时关闭，不需要跳转或新建副本"
          >
            <Icon name="columns" size={12} />
            <span>开启对齐译文</span>
          </button>
        {/if}
        {#if onRequestAlignedCopyModal}
          <button
            type="button"
            class="tool-btn"
            onclick={() => onRequestAlignedCopyModal?.()}
            title="保留原材料不动，按原文件分页生成一份独立的对齐译本副本"
          >
            <Icon name="columns" size={12} />
            <span>复制生成对齐译本</span>
          </button>
        {/if}
        <button
          type="button"
          class="tool-btn is-subtle"
          disabled={clearingCache}
          onclick={() => void handleClearCache()}
          title="清空本篇材料的本地译文缓存"
        >
          <Icon name="trash" size={12} />
          <span>清空缓存</span>
        </button>
      </div>
    </div>
  </header>

  {#if !hasUsableAi && !bannerError}
    <div class="bp-notice is-warn" role="status">
      <span class="bp-notice-text">还没配好 AI。可以用账号登录，也可以自己填 API Key；已缓存的译文仍可离线查看，配好后即可开启实时流式翻译。</span>
      <button type="button" class="bp-notice-btn" onclick={() => goSettings('ai')}>
        去设置
      </button>
    </div>
  {:else if budgetBlocked}
    <div class="bp-notice is-warn" role="status">
      <span class="bp-notice-text">{budgetMessage || 'AI 用量已达到你在设置中配置的预算上限。'}</span>
      <button type="button" class="bp-notice-btn" onclick={() => goSettings('ai')}>
        去设置
      </button>
    </div>
  {/if}

  {#if bannerError}
    <div class="bp-notice is-error" role="alert">
      <span class="bp-notice-text">{bannerError}</span>
      <div class="bp-notice-actions">
        {#if bannerNeedsSettings}
          <button type="button" class="bp-notice-btn" onclick={() => goSettings('ai')}>
            去设置
          </button>
        {/if}
        <button
          type="button"
          class="bp-notice-close"
          aria-label="关闭提示"
          onclick={() => (bannerError = '')}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  {/if}

  <div class="bp-body">
    {#if mode === 'page'}
      <div class="page-pane">
        {#if stitchCrossPage && currentSlice?.absorbedFromStart}
          <div class="stitch-capsule is-absorbed">
            <button
              type="button"
              class="stitch-toggle"
              aria-expanded={absorbedExpanded}
              onclick={() => (absorbedExpanded = !absorbedExpanded)}
            >
              <span class="stitch-label">开头残句已并入第 {Math.max(1, page - 1)} 页完整译出</span>
              <span class="stitch-arrow" aria-hidden="true">
                <Icon name={absorbedExpanded ? 'chevron-up' : 'chevron-down'} size={13} />
              </span>
            </button>
            {#if absorbedExpanded}
              <div class="stitch-excerpt">{currentSlice.absorbedFromStart}</div>
            {/if}
          </div>
        {/if}

        {#if pageStatus === 'absorbed'}
          <div class="bp-empty">
            <p class="bp-empty-title">本页内容已并入第 {Math.max(1, page - 1)} 页完整译出</p>
            <p class="bp-empty-desc">跨页断句衔接已自动将本页残句合并到上一页翻译，避免重复与断义。</p>
          </div>
        {:else if pageStatus === 'empty'}
          <div class="bp-empty">
            <p class="bp-empty-title">第 {page} 页暂无可提取的文本</p>
            <p class="bp-empty-desc">该页可能是扫描图片或空白页，切换其他页码后将自动实时翻译。</p>
          </div>
        {:else if pageStatus === 'error'}
          <div class="bp-empty is-error-box">
            <p class="bp-empty-title">本页翻译未完成</p>
            <p class="bp-empty-desc">{pageError || '网络或服务异常，请重试。'}</p>
            <div class="empty-btn-row">
              <button type="button" class="retry-btn" onclick={() => void translateCurrentPage(true)}>
                重试本页
              </button>
              {#if bannerNeedsSettings && !bannerError}
                <button type="button" class="retry-btn is-secondary" onclick={() => goSettings('ai')}>
                  去设置
                </button>
              {/if}
            </div>
          </div>
        {:else if pageTranslated}
          <div class="page-translation-card">
            {#if pageStatus === 'streaming' || pagePairs.length === 0}
              <SafeMarkdown source={pageTranslated} />
            {:else}
              <div class="page-pairs">
                {#each pagePairs as pair (pair.index)}
                  <div class="page-pair-row" class:is-heading={Boolean(pair.isHeading)}>
                    {#if pair.original}
                      <p class="page-pair-orig">{pair.original.replace(/^#{1,6}\s+/, '').trim()}</p>
                    {/if}
                    <SafeMarkdown source={pair.translated} compact={true} />
                  </div>
                {/each}
              </div>
            {/if}
            {#if pageStatus === 'streaming'}
              <span class="stream-caret" aria-hidden="true"></span>
            {/if}
          </div>
          {#if stitchCrossPage && currentSlice?.carriedFromNext}
            <div class="stitch-capsule is-carried">
              <button
                type="button"
                class="stitch-toggle"
                aria-expanded={carriedExpanded}
                onclick={() => (carriedExpanded = !carriedExpanded)}
              >
                <span class="stitch-label">
                  已自动衔接第 {page + 1} 页续句完成翻译{currentSlice.hyphenJoined ? '（含跨页连字符拼词）' : ''}
                </span>
                <span class="stitch-arrow" aria-hidden="true">
                  <Icon name={carriedExpanded ? 'chevron-up' : 'chevron-down'} size={13} />
                </span>
              </button>
              {#if carriedExpanded}
                <div class="stitch-excerpt">{currentSlice.carriedFromNext}</div>
              {/if}
            </div>
          {/if}
          <div class="page-foot">
            {#if pageModel}
              <span class="foot-meta">模型：{pageModel}</span>
            {/if}
            {#if prefetchedPage !== null}
              <span class="foot-prefetch">已静默预译第 {prefetchedPage} 页</span>
            {/if}
          </div>
        {:else if pageStatus === 'streaming'}
          <div class="bp-loading">
            <span class="pulse-dot"></span>
            <span>正在实时精译第 {page} 页…</span>
          </div>
        {:else}
          <div class="bp-empty">
            <p class="bp-empty-title">等待翻译第 {page} 页</p>
            <p class="bp-empty-desc">
              {!hasUsableAi
                ? '配好 AI 后将自动逐页精译，并静默预译下一页。'
                : budgetBlocked
                  ? '当前已触达预算上限，请在设置中调整限额后重试。'
                  : '点击上方「重译本页」立即开始翻译。'}
            </p>
          </div>
        {/if}
      </div>
    {:else}
      <div class="blocks-list">
        {#if blocks.length === 0}
          <div class="bp-empty">
            <p class="bp-empty-title">暂无正文段落</p>
          </div>
        {:else}
          {#each blocks as block, i (i)}
            {@const st = blockStates[i]}
            {@const emptyText = !block.text.trim()}
            <div
              class="bilingual-block block-kind-{block.type}"
              class:is-streaming={st?.status === 'streaming'}
              class:is-error={st?.status === 'error'}
              data-block-index={i}
            >
              {#if !emptyText}
                <div class="block-head">
                  <span class="block-idx">#{i + 1}</span>
                  {#if st?.status === 'queued'}
                    <span class="seg-tag is-queued">排队中</span>
                  {:else if st?.status === 'streaming'}
                    <span class="seg-tag is-streaming">译文中…</span>
                  {:else if st?.status === 'cached'}
                    <span class="seg-tag is-cached">已缓存</span>
                  {:else if st?.status === 'done'}
                    <span class="seg-tag is-done">已译</span>
                  {:else if st?.status === 'error'}
                    <span class="seg-tag is-error">失败</span>
                  {:else}
                    <span class="seg-tag is-idle">{autoPaused ? '已暂停' : '待译'}</span>
                  {/if}

                  <div class="block-tools">
                    {#if st?.status === 'error'}
                      <button
                        type="button"
                        class="mini-btn is-retry"
                        onclick={() => enqueueBlock(i, { priority: 2000, force: true })}
                      >
                        重试
                      </button>
                    {:else if !st || st.status === 'idle'}
                      <button
                        type="button"
                        class="mini-btn"
                        disabled={!hasUsableAi || budgetBlocked}
                        onclick={() => enqueueBlock(i, { priority: 2000, force: false })}
                      >
                        译此段
                      </button>
                    {:else if st.status === 'done' || st.status === 'cached'}
                      <button
                        type="button"
                        class="mini-btn"
                        disabled={!hasUsableAi || budgetBlocked}
                        title="重新翻译此段"
                        onclick={() => enqueueBlock(i, { priority: 2000, force: true })}
                      >
                        重译
                      </button>
                    {/if}
                  </div>
                </div>

                {#if st?.text}
                  <div class="block-translation">
                    <SafeMarkdown source={st.text} compact={true} />
                    {#if st.status === 'streaming'}
                      <span class="stream-caret" aria-hidden="true"></span>
                    {/if}
                  </div>
                {:else if st?.status === 'streaming'}
                  <div class="block-placeholder">
                    <span class="pulse-dot"></span>
                    <span>正在流式生成译文…</span>
                  </div>
                {:else if st?.status === 'queued'}
                  <div class="block-placeholder">已入队，等待翻译…</div>
                {:else if st?.status === 'error'}
                  <div class="block-err-text">{st.error || '本段翻译失败'}</div>
                {:else}
                  <div class="block-placeholder is-muted">
                    {autoPaused ? '已暂停自动翻译，点击「译此段」可单段翻译' : '滚动到此区域将自动实时翻译'}
                  </div>
                {/if}
              {/if}
            </div>
          {/each}
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .bilingual-pane {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    background: var(--card);
    color: var(--ink);
  }

  .bp-toolbar {
    position: sticky;
    top: var(--reader-top);
    z-index: 6;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 14px;
    background: color-mix(in srgb, var(--card) 94%, transparent);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--rule);
  }

  .bp-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .bp-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex-wrap: wrap;
  }

  .bp-icon {
    display: inline-flex;
    color: var(--green-700);
  }

  .bp-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }

  .status-pill,
  .progress-pill {
    padding: 1px 7px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .status-pill.is-cached {
    background: var(--success-wash);
    color: var(--success);
  }

  .status-pill.is-streaming {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .status-pill.is-done {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .dir-btn {
    padding: 3px 10px;
    border-radius: 99px;
    border: 0;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
    transition: background-color var(--duration-fast) ease;
  }

  .dir-btn:hover {
    background: color-mix(in srgb, var(--green-wash) 70%, var(--brass-wash));
  }

  .bp-controls {
    gap: 6px;
  }

  .provider-select {
    flex: 1 1 140px;
    min-width: 0;
    height: 28px;
    padding: 0 8px;
    border-radius: 7px;
    border: 0;
    background: var(--paper-2);
    color: var(--ink);
    font-size: 12px;
  }

  .provider-select:focus {
    outline: none;
    background: var(--card);
    box-shadow: inset 0 0 0 2px var(--green-700);
  }

  .bp-actions {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 9px;
    border-radius: 7px;
    border: 0;
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 500;
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .tool-btn:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .tool-btn.is-paused {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .tool-btn.is-active {
    background: var(--green-wash);
    color: var(--green-800);
    font-weight: 600;
  }

  .tool-btn.is-accent {
    background: var(--brass-wash);
    color: var(--brass-ink);
    font-weight: 600;
  }

  .tool-btn.is-accent:hover:not(:disabled) {
    background: var(--brass-soft);
    color: var(--brass-ink);
  }

  .tool-btn.is-subtle {
    color: var(--ink-3);
  }

  .stitch-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink-3);
    opacity: 0.45;
  }

  .stitch-dot.is-on {
    background: var(--green-700);
    opacity: 1;
  }

  .stitch-capsule {
    border-radius: 9px;
    border: 0;
    background: var(--paper-2);
    overflow: hidden;
  }

  .stitch-capsule.is-absorbed {
    background: color-mix(in srgb, var(--brass-wash) 70%, var(--paper-2));
  }

  .stitch-capsule.is-carried {
    background: color-mix(in srgb, var(--green-wash) 75%, var(--paper-2));
  }

  .stitch-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 11px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-2);
    text-align: left;
  }

  .stitch-capsule.is-absorbed .stitch-toggle {
    color: var(--brass-ink);
  }

  .stitch-capsule.is-carried .stitch-toggle {
    color: var(--green-800);
  }

  .stitch-label {
    min-width: 0;
    line-height: 1.4;
  }

  .stitch-arrow {
    display: inline-flex;
    flex-shrink: 0;
    opacity: 0.8;
  }

  .stitch-excerpt {
    padding: 8px 11px 10px;
    border-top: 1px dashed color-mix(in srgb, var(--rule) 80%, transparent);
    font-family: var(--font-display);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    white-space: pre-wrap;
    word-break: break-word;
  }

  .bp-notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 14px;
    font-size: 12px;
    line-height: 1.45;
    border-bottom: 1px solid var(--rule);
  }

  .bp-notice.is-warn {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .bp-notice.is-error {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .bp-notice-text {
    flex: 1 1 auto;
    min-width: 0;
  }

  .bp-notice-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .bp-notice-btn {
    flex-shrink: 0;
    padding: 3px 9px;
    border-radius: 6px;
    border: 0;
    background: color-mix(in srgb, var(--card) 82%, transparent);
    color: inherit;
    font-size: 11.5px;
    font-weight: 600;
  }

  .bp-notice-btn:hover {
    background: var(--card);
  }

  .bp-notice-close {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    color: inherit;
  }

  .bp-body {
    flex: 1 1 auto;
    padding: 14px;
  }

  /* Page mode */
  .page-pane {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .page-translation-card {
    padding: 14px 16px;
    border-radius: 10px;
    border: 0;
    background: var(--paper-2);
  }

  .page-pairs {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .page-pair-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-bottom: 10px;
    border-bottom: 1px dashed color-mix(in srgb, var(--rule) 60%, transparent);
  }

  .page-pair-row:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }

  .page-pair-orig {
    margin: 0;
    font-family: var(--serif);
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .page-pair-row.is-heading .page-pair-orig {
    font-weight: 700;
    color: var(--ink-2);
  }

  .page-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 0 2px;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .foot-meta {
    font-family: var(--font-mono);
    font-size: 11px;
  }

  .foot-prefetch {
    padding: 1px 8px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 11px;
    font-weight: 500;
  }

  .bp-loading {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 20px 14px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .bp-empty {
    padding: 26px 16px;
    border-radius: 10px;
    border: 1px dashed var(--rule);
    background: var(--paper-2);
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .bp-empty.is-error-box {
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
    background: var(--danger-wash);
  }

  .bp-empty-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .bp-empty-desc {
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.5;
    max-width: 34ch;
  }

  .empty-btn-row {
    display: inline-flex;
    gap: 8px;
    margin-top: 6px;
  }

  .retry-btn {
    padding: 5px 12px;
    border-radius: 7px;
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-size: 12px;
    font-weight: 600;
  }

  .retry-btn:hover {
    background: var(--btn-hover-bg);
  }

  .retry-btn.is-secondary {
    background: color-mix(in srgb, var(--card) 82%, transparent);
    color: var(--ink);
    border: 0;
  }

  .retry-btn.is-secondary:hover {
    background: var(--card);
  }

  /* Blocks mode */
  .blocks-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .bilingual-block {
    padding: 10px 12px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    border-left: 3px solid transparent;
    background: var(--paper-2);
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      box-shadow var(--duration-fast) ease;
  }

  /* Bidirectional hover highlight synced with ReaderView (.is-peer-hover / .is-hover) */
  .bilingual-block:hover,
  .bilingual-block:global(.is-hover),
  .bilingual-block:global(.is-peer-hover) {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
    border-left-color: var(--green-700);
    box-shadow: 0 2px 10px -6px color-mix(in srgb, var(--green-800) 35%, transparent);
  }

  .bilingual-block.is-streaming {
    border-left-color: var(--accent);
  }

  .bilingual-block.is-error {
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
    background: color-mix(in srgb, var(--danger-wash) 65%, var(--paper-2));
  }

  .block-kind-h1 .block-translation :global(.safe-md) {
    font-size: 16px;
    font-weight: 700;
  }

  .block-kind-h2 .block-translation :global(.safe-md) {
    font-size: 15px;
    font-weight: 700;
  }

  .block-kind-h3 .block-translation :global(.safe-md) {
    font-size: 14px;
    font-weight: 600;
  }

  .block-kind-quote {
    border-left-color: var(--accent-soft);
  }

  .block-head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
    font-size: 11px;
  }

  .block-idx {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--ink-3);
  }

  .seg-tag {
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 10.5px;
    font-weight: 600;
  }

  .seg-tag.is-queued {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .seg-tag.is-streaming {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .seg-tag.is-cached {
    background: var(--success-wash);
    color: var(--success);
  }

  .seg-tag.is-done {
    background: var(--green-wash);
    color: var(--green-700);
  }

  .seg-tag.is-error {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .seg-tag.is-idle {
    background: var(--paper);
    color: var(--ink-3);
  }

  .block-tools {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .mini-btn {
    padding: 1px 7px;
    border-radius: 5px;
    border: 0;
    background: var(--card);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 500;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .mini-btn:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .mini-btn.is-retry {
    color: var(--danger);
  }

  .block-translation {
    min-width: 0;
  }

  .block-placeholder {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .block-placeholder.is-muted {
    opacity: 0.78;
  }

  .block-err-text {
    font-size: 12px;
    color: var(--danger);
    line-height: 1.45;
  }

  .pulse-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--green-700);
    animation: bp-pulse 1.1s ease-in-out infinite;
  }

  .stream-caret {
    display: inline-block;
    width: 6px;
    height: 13px;
    margin-left: 3px;
    vertical-align: text-bottom;
    border-radius: 2px;
    background: var(--green-700);
    animation: bp-pulse 0.8s ease-in-out infinite;
  }

  @keyframes bp-pulse {
    0%,
    100% {
      opacity: 0.25;
    }
    50% {
      opacity: 1;
    }
  }
</style>

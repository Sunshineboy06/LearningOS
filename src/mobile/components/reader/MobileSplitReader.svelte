<script module lang="ts">
  export type SplitArticleKind = 'pdf' | 'image' | 'text';

  export type SplitArticleBlob =
    | Blob
    | {
        data?: ArrayBuffer | ArrayBufferView;
        mimeType?: string;
        mime?: string;
        type?: string;
      };

  export interface SplitArticle {
    id: string;
    title: string;
    subtitle?: string;
    paragraphs: string[];
    /** Sanitized HTML source for HTML / web articles; rendered through a whitelist AST. */
    html?: string;
    /** Original modality. PDF/image render the real original first; text keeps prose. */
    kind?: SplitArticleKind | string;
    articleId?: string;
    pdfBlob?: SplitArticleBlob | null;
    imageBlob?: SplitArticleBlob | null;
    /** Generic original blob alias; mapped to pdfBlob/imageBlob by the resolved modality. */
    blob?: SplitArticleBlob | null;
    mimeType?: string;
    initialProgress?: number;
  }

  export interface SplitArticleModality {
    kind: SplitArticleKind;
    articleId: string;
    pdfBlob: SplitArticleBlob | null;
    imageBlob: SplitArticleBlob | null;
  }

  export function resolveSplitArticleModality(article: SplitArticle): SplitArticleModality {
    const raw = String(article.kind ?? '').toLowerCase();
    const fallbackBlob = article.blob ?? null;
    const fallbackType =
      fallbackBlob && typeof fallbackBlob === 'object' && 'type' in fallbackBlob &&
      typeof fallbackBlob.type === 'string'
        ? fallbackBlob.type.toLowerCase()
        : '';
    const mime = `${String(article.mimeType ?? '').toLowerCase()} ${fallbackType}`;
    let kind: SplitArticleKind = 'text';
    if (raw === 'pdf' || raw === 'image') {
      kind = raw;
    } else if (raw !== 'text') {
      if (mime.includes('application/pdf')) kind = 'pdf';
      else if (/(^|[\s;])image\//.test(mime)) kind = 'image';
    }
    const pdfBlob =
      kind === 'pdf' ? article.pdfBlob ?? fallbackBlob : article.pdfBlob ?? null;
    const imageBlob =
      kind === 'image' ? article.imageBlob ?? fallbackBlob : article.imageBlob ?? null;
    return {
      kind,
      articleId: article.articleId ?? article.id,
      pdfBlob,
      imageBlob
    };
  }

  export const MAX_ACTIVE_READERS = 3;

  /**
   * 活跃阅读器 LRU 更新（纯函数，便于单测）：
   * 返回把 id 提到最前后的顺序与超出上限被淘汰的 id 列表。
   */
  export function touchReaderLru(
    order: readonly string[],
    id: string,
    max = MAX_ACTIVE_READERS
  ): { order: string[]; evicted: string[] } {
    const cap = Math.max(1, Math.floor(max));
    const next = [id, ...order.filter((item) => item !== id)];
    return {
      order: next.slice(0, cap),
      evicted: next.slice(cap)
    };
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { androidBridge, type MobileFormFactor } from '../../bridge';
  import Icon from '../../../components/Icon.svelte';
  import MobileReaderShell, {
    type ReaderLookupInfo,
    type ReaderWordSelection
  } from './MobileReaderShell.svelte';
  import MobileReaderTabs, { type ReaderTab } from './MobileReaderTabs.svelte';
  import type { IceWordQuestionContext } from './MobileWordLookupPopover.svelte';

  interface Props {
    articles: SplitArticle[];
    formFactor: MobileFormFactor;
    activeId?: string;
    split?: boolean;
    splitRightId?: string | null;
    maxActive?: number;
    safeTop?: number;
    safeBottom?: number;
    resolveLookup?: (
      word: string,
      context: string
    ) => ReaderLookupInfo | null | Promise<ReaderLookupInfo | null>;
    vocabSaved?: boolean;
    onSpeakWord?: (word: string) => void;
    onToggleVocab?: (word: string, next: boolean) => void;
    onAskIce?: (context: IceWordQuestionContext, selection: ReaderWordSelection) => void;
    onBack?: () => void;
    onActiveChange?: (id: string) => void;
    onSplitChange?: (next: boolean) => void;
    onEvict?: (ids: string[]) => void;
    onCloseTab?: (id: string) => void;
    onSelectWord?: (selection: ReaderWordSelection | null) => void;
    translateParagraph?: (text: string, context?: string) => Promise<string> | string;
  }

  let {
    articles,
    formFactor,
    activeId = $bindable(''),
    split = $bindable(false),
    splitRightId = $bindable<string | null>(null),
    maxActive = MAX_ACTIVE_READERS,
    safeTop = 0,
    safeBottom = 0,
    resolveLookup,
    vocabSaved = false,
    onSpeakWord,
    onToggleVocab,
    onAskIce,
    onBack,
    onActiveChange,
    onSplitChange,
    onEvict,
    onCloseTab,
    onSelectWord,
    translateParagraph
  }: Props = $props();

  const canSplit = $derived(formFactor === 'tablet-landscape');

  const primaryId = $derived.by(() => {
    if (activeId && articles.some((article) => article.id === activeId)) return activeId;
    return articles[0]?.id ?? '';
  });

  const primaryArticle = $derived(articles.find((article) => article.id === primaryId));
  const primaryIsCanvas = $derived.by(() => {
    if (!primaryArticle) return false;
    const modality = resolveSplitArticleModality(primaryArticle);
    return modality.kind === 'pdf' || modality.kind === 'image';
  });

  const splitEffective = $derived(
    canSplit && split && articles.length > 1 && primaryId !== ''
  );

  const secondaryId = $derived.by<string | null>(() => {
    if (!splitEffective) return null;
    if (
      splitRightId &&
      splitRightId !== primaryId &&
      articles.some((article) => article.id === splitRightId)
    ) {
      return splitRightId;
    }
    return articles.find((article) => article.id !== primaryId)?.id ?? null;
  });

  const tabList: ReaderTab[] = $derived(
    articles.map((article) => ({
      id: article.id,
      title: article.title,
      subtitle: article.subtitle
    }))
  );

  let lruOrder = $state<string[]>([]);
  let readerChromeVisible = $state(true);
  let chromeRevealSignal = $state(0);

  function expandReaderTabs() {
    androidBridge.haptic('tap');
    readerChromeVisible = true;
    chromeRevealSignal += 1;
  }

  const mountedIds = $derived(canSplit ? lruOrder : primaryId ? [primaryId] : []);

  $effect(() => {
    primaryId;
    readerChromeVisible = true;
  });

  $effect(() => {
    if (articles.length === 0) {
      if (activeId) activeId = '';
      return;
    }
    if (!articles.some((article) => article.id === activeId)) {
      activeId = articles[0].id;
    }
  });

  $effect(() => {
    if (!canSplit) return;
    const list = articles;
    const primary = primaryId;
    const secondary = secondaryId;
    const cap = Math.max(2, Math.floor(maxActive));
    const wanted = [secondary, primary].filter(
      (id): id is string => Boolean(id) && list.some((article) => article.id === id)
    );
    const prev = untrack(() => lruOrder);
    let order = [...prev];
    for (const id of wanted) {
      order = touchReaderLru(order, id, cap).order;
    }
    order = order.filter((id) => list.some((article) => article.id === id));
    const evicted = prev.filter((id) => !order.includes(id));
    if (order.join('|') !== prev.join('|')) {
      lruOrder = order;
    }
    if (evicted.length > 0) {
      onEvict?.(evicted);
    }
  });

  function handleTabSelect(id: string) {
    if (id === primaryId) return;
    activeId = id;
    onActiveChange?.(id);
  }

  function handleToggleSplit(next: boolean) {
    split = next;
    if (next) {
      const fallback = articles.find((article) => article.id !== primaryId);
      if (fallback && (!splitRightId || splitRightId === primaryId)) {
        splitRightId = fallback.id;
      }
    }
    onSplitChange?.(next);
  }

  function handleRightChange(e: Event) {
    const value = (e.currentTarget as HTMLSelectElement).value;
    if (!value || value === secondaryId) return;
    androidBridge.haptic('selection');
    splitRightId = value;
  }
</script>

<div class="m-split-reader" class:is-split={splitEffective}>
  {#if tabList.length > 1}
    <div class="m-tabs-host" class:is-collapsed={!readerChromeVisible} inert={!readerChromeVisible}>
      <MobileReaderTabs
        tabs={tabList}
        activeId={primaryId}
        {formFactor}
        split={splitEffective}
        onSelect={handleTabSelect}
        onClose={onCloseTab}
        onToggleSplit={handleToggleSplit}
      />
    </div>
    {#if !readerChromeVisible}
      <button
        type="button"
        class="m-reader-tabs-ball m-glass-pill m-pressable"
        class:is-canvas={primaryIsCanvas}
        data-action="expand-reader-tabs"
        aria-label={`展开阅读标签（${tabList.length} 篇）`}
        style:top={primaryIsCanvas ? 'auto' : `calc(var(--m-safe-top, 0px) + ${safeTop + 10}px)`}
        onclick={expandReaderTabs}
      >
        <Icon name="library" size={17} />
      </button>
    {/if}
  {/if}

  {#if splitEffective}
    <div class="m-split-bar">
      <span class="m-split-bar-label">
        左侧 · {primaryArticle?.title ?? ''}
      </span>
      <label class="m-split-picker">
        <span class="m-split-picker-label">右侧对照</span>
        <select
          class="m-split-select"
          aria-label="选择右侧对照文章"
          value={secondaryId ?? ''}
          onchange={handleRightChange}
        >
          {#each articles.filter((article) => article.id !== primaryId) as article (article.id)}
            <option value={article.id}>{article.title}</option>
          {/each}
        </select>
      </label>
    </div>
  {/if}

  <div class="m-split-panes" class:is-split={splitEffective}>
    {#each mountedIds as id (id)}
      {@const article = articles.find((item) => item.id === id)}
      {#if article}
        {@const isPrimary = id === primaryId}
        {@const isSecondary = splitEffective && id === secondaryId}
        {@const isCached = !isPrimary && !isSecondary}
        {@const modality = resolveSplitArticleModality(article)}
        <div
          class="m-split-pane"
          class:is-primary={isPrimary}
          class:is-secondary={isSecondary}
          class:is-cached={isCached}
          data-article-id={id}
        >
          <MobileReaderShell
            comparing={splitEffective}
            title={article.title}
            subtitle={article.subtitle ?? ''}
            paragraphs={article.paragraphs}
            html={article.html}
            kind={modality.kind}
            articleId={modality.articleId}
            pdfBlob={modality.pdfBlob}
            imageBlob={modality.imageBlob}
            initialProgress={article.initialProgress ?? 0}
            {formFactor}
            {safeTop}
            {safeBottom}
            {resolveLookup}
            {vocabSaved}
            {onSpeakWord}
            {onToggleVocab}
            {onAskIce}
            {onBack}
            {onSelectWord}
            {translateParagraph}
            onChromeChange={isPrimary ? (visible) => (readerChromeVisible = visible) : undefined}
            revealChromeSignal={isPrimary ? chromeRevealSignal : undefined}
          />
        </div>
      {/if}
    {/each}
  </div>
</div>

<style>
  .m-split-reader {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100dvh;
    overflow: hidden;
    background: var(--m-bg-top-glow), var(--m-bg);
    background-repeat: no-repeat;
    color: var(--m-ink);
  }

  .m-reader-tabs-ball.is-canvas {
    top: auto;
    bottom: calc(var(--m-safe-bottom, 0px) + 16px);
  }

  .m-reader-tabs-ball {
    position: absolute;
    left: 24px;
    z-index: 30;
    width: var(--m-touch-min);
    height: var(--m-touch-min);
    padding: 0;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--m-primary);
    cursor: pointer;
  }

  .m-tabs-host {
    display: grid;
    grid-template-rows: 1fr;
    flex-shrink: 0;
    transition: grid-template-rows 260ms var(--m-spring-smooth);
  }

  .m-tabs-host > :global(.m-tabs-bar) {
    min-height: 0;
    overflow: hidden;
    transition:
      padding-top 260ms var(--m-spring-smooth),
      padding-bottom 260ms var(--m-spring-smooth),
      border-bottom-width 260ms var(--m-spring-smooth);
  }

  .m-tabs-host.is-collapsed {
    grid-template-rows: 0fr;
    pointer-events: none;
  }

  .m-tabs-host.is-collapsed > :global(.m-tabs-bar) {
    padding-top: 0;
    padding-bottom: 0;
    border-bottom-width: 0;
  }

  .m-split-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px var(--m-margin);
    background: var(--m-veil-strong);
    border-bottom: 1px solid var(--m-air-border);
    flex-shrink: 0;
  }

  .m-split-bar-label {
    min-width: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-split-picker {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .m-split-picker-label {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-split-select {
    min-height: 36px;
    max-width: 190px;
    padding: 0 24px 0 8px;
    border: 1px solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink);
    font-family: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-split-panes {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--m-pane-gap);
  }

  .m-split-panes.is-split {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    padding: 8px;
  }

  .m-split-pane {
    min-width: 0;
    min-height: 0;
    height: 100%;
    overflow: hidden;
    background: var(--m-bg);
  }

  .m-split-panes.is-split .m-split-pane {
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
  }

  .m-split-pane.is-cached {
    display: none;
  }

  .m-split-pane :global(.m-reader-shell) {
    height: 100%;
  }

  .m-split-pane.is-secondary :global(.m-reader-shell) {
    border-left: 1px solid var(--m-rule-soft);
  }

  @media (prefers-reduced-motion: reduce) {
    .m-split-reader {
      scroll-behavior: auto;
    }

    .m-tabs-host,
    .m-tabs-host > :global(.m-tabs-bar) {
      transition-duration: 1ms;
    }
  }
</style>

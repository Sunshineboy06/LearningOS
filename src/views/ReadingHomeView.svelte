<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import DailyPushPanel from '../components/reading/DailyPushPanel.svelte';
  import DiscoverPane from '../components/reading/DiscoverPane.svelte';
  import ReadingImport from '../components/reading/ReadingImport.svelte';
  import ReadingShelf from '../components/reading/ReadingShelf.svelte';
  import FloatingWordsBackdrop from '../components/english/FloatingWordsBackdrop.svelte';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import type { BookshelfClient } from '../components/reading/bookshelfClient';

  export type ReadingHomeTab = 'daily' | 'shelf' | 'discover' | 'import';

  interface Props {
    /** Deep link support: `#/reading?tab=shelf` (Z2 may pass the parsed query). */
    initialTab?: ReadingHomeTab;
    onOpenArticle: (id: string, page?: number) => void;
    onGoReview?: () => void;
    onGoSettings?: (focus?: 'ai' | 'account' | 'bookmarklet' | 'reading') => void;
    onNavigate?: (hash: string) => void;
    onTabChange?: (tab: ReadingHomeTab) => void;
    onPreloadReader?: () => void;
    onPreloadReview?: () => void;
    onPreloadSettings?: () => void;
    /** Tests/integration may inject a deterministic bookshelf client; production uses the real lib. */
    bookshelfClient?: BookshelfClient;
  }

  let {
    initialTab,
    onOpenArticle,
    onGoReview,
    onGoSettings,
    onNavigate,
    onTabChange,
    onPreloadReader,
    onPreloadReview,
    onPreloadSettings,
    bookshelfClient
  }: Props = $props();

  const TABS: { id: ReadingHomeTab; label: string; icon: IconName }[] = [
    { id: 'daily', label: '今日推送', icon: 'sparkles' },
    { id: 'shelf', label: '书架', icon: 'library' },
    { id: 'discover', label: '发现', icon: 'compass' },
    { id: 'import', label: '导入', icon: 'upload' }
  ];

  function normalizeTab(value: string | null | undefined): ReadingHomeTab | null {
    return value === 'daily' || value === 'shelf' || value === 'discover' || value === 'import'
      ? value
      : null;
  }

  /** Reads `?tab=` only on reading-related hashes so other routes never hijack this view. */
  function readLocationTab(): { isReadingRoute: boolean; tab: ReadingHomeTab | null } {
    if (typeof window === 'undefined') return { isReadingRoute: false, tab: null };
    try {
      const raw = window.location.hash.replace(/^#/, '');
      const queryIndex = raw.indexOf('?');
      const rawPath = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
      const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
      if (path !== '/reading' && path !== '/library') {
        return { isReadingRoute: false, tab: null };
      }
      const query = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';
      return { isReadingRoute: true, tab: normalizeTab(new URLSearchParams(query).get('tab')) };
    } catch {
      return { isReadingRoute: false, tab: null };
    }
  }

  function tabFromHash(): ReadingHomeTab | null {
    const parsed = readLocationTab();
    return parsed.isReadingRoute ? parsed.tab : null;
  }

  let tab = $state<ReadingHomeTab>(
    untrack(() => normalizeTab(initialTab)) ?? tabFromHash() ?? 'daily'
  );

  function setTab(next: ReadingHomeTab) {
    if (tab === next) return;
    tab = next;
    onTabChange?.(next);
  }

  // Follow external prop changes (deep link / section navigation) without emitting onTabChange,
  // so the URL-owning parent is never pushed into a feedback loop. Only valid tabs switch.
  let lastInitialTab = untrack(() => normalizeTab(initialTab));
  $effect(() => {
    const next = normalizeTab(initialTab);
    if (next === lastInitialTab) return;
    lastInitialTab = next;
    if (next) tab = next;
  });

  // Browser back/forward and external hash edits while this view stays mounted.
  function syncTabFromLocation() {
    const parsed = readLocationTab();
    if (!parsed.isReadingRoute) return;
    const next = parsed.tab ?? 'daily';
    if (next === tab) return;
    tab = next;
  }

  onMount(() => {
    window.addEventListener('hashchange', syncTabFromLocation);
    window.addEventListener('popstate', syncTabFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncTabFromLocation);
      window.removeEventListener('popstate', syncTabFromLocation);
    };
  });

  function onTablistKeydown(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const current = TABS.findIndex((item) => item.id === tab);
    const base = current < 0 ? 0 : current;
    let nextIdx = base;
    if (e.key === 'ArrowRight') nextIdx = (base + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (base - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else nextIdx = TABS.length - 1;
    const next = TABS[nextIdx];
    if (!next) return;
    setTab(next.id);
    const buttons = (e.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]'
    );
    buttons?.[nextIdx]?.focus();
  }

  function goEnglish(e: MouseEvent) {
    if (!onNavigate) return;
    e.preventDefault();
    onNavigate('/english?tab=read');
  }
</script>

<FloatingWordsBackdrop />

<div class="reading-home">
  <header class="rh-head">
    <div class="rh-head-copy">
      <p class="rh-kicker">READING · 独立阅读空间</p>
      <h1 class="page-title">阅读</h1>
      <p class="rh-sub">
        书籍、PDF、文章、发现与今日推送都在这里；课程资料留在课程，英语精读材料留在英语板块。
      </p>
    </div>
    <div class="rh-head-actions">
      <a class="btn btn-sm" href="#/english?tab=read" onclick={goEnglish}>英语板块</a>
      <button
        type="button"
        class="btn btn-sm btn-primary rh-import-btn"
        onclick={() => setTab('import')}
      >
        <Icon name="upload" size={14} />添加资料
      </button>
    </div>
  </header>

  <div class="rh-tabs-wrap">
    <div
      class="rh-tabs"
      role="tablist"
      aria-label="阅读空间分区"
      tabindex="-1"
      onkeydown={onTablistKeydown}
    >
      {#each TABS as item (item.id)}
        <button
          type="button"
          role="tab"
          id={`rh-tab-${item.id}`}
          class="rh-tab"
          class:is-active={tab === item.id}
          aria-selected={tab === item.id}
          aria-controls={`rh-panel-${item.id}`}
          tabindex={tab === item.id ? 0 : -1}
          data-tab={item.id}
          onclick={() => setTab(item.id)}
        >
          <Icon name={item.icon} size={15} />
          <span>{item.label}</span>
        </button>
      {/each}
    </div>
  </div>

  {#if tab === 'daily'}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-daily"
      aria-labelledby="rh-tab-daily"
      data-panel="daily"
    >
      <DailyPushPanel onOpenArticle={onOpenArticle} client={bookshelfClient} />
    </div>
  {:else if tab === 'shelf'}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-shelf"
      aria-labelledby="rh-tab-shelf"
      data-panel="shelf"
    >
      <ReadingShelf
        onOpenArticle={onOpenArticle}
        onGoImport={() => setTab('import')}
        onGoDiscover={() => setTab('discover')}
        onPreloadReader={onPreloadReader}
      />
    </div>
  {:else if tab === 'discover'}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-discover"
      aria-labelledby="rh-tab-discover"
      data-panel="discover"
    >
      <DiscoverPane />
    </div>
  {:else}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-import"
      aria-labelledby="rh-tab-import"
      data-panel="import"
    >
      <ReadingImport
        onOpenArticle={onOpenArticle}
        onGoSettings={onGoSettings}
        onPreloadSettings={onPreloadSettings}
        onGoReview={onGoReview}
        onPreloadReview={onPreloadReview}
      />
    </div>
  {/if}
</div>

<style>
  .reading-home {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: var(--content-max, 1440px);
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter) 72px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  .rh-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
  }

  .rh-head-copy {
    min-width: 0;
    flex: 1 1 300px;
  }

  .rh-kicker {
    margin: 0 0 2px;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--ink-3);
  }

  .rh-head h1 {
    margin: 0;
  }

  .rh-sub {
    margin: 6px 0 0;
    max-width: 66ch;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .rh-head-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .rh-tabs-wrap {
    border-bottom: 1px dashed var(--rule);
    min-width: 0;
  }

  .rh-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
  }

  .rh-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    border-radius: 10px 10px 0 0;
    border: 1px solid transparent;
    border-bottom: 0;
    color: var(--ink-2);
    font-size: 14px;
    font-weight: 600;
    min-height: 38px;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .rh-tab:hover {
    color: var(--ink);
    background: var(--glass-fill);
  }

  .rh-tab.is-active {
    color: var(--green-700);
    background: var(--glass-fill);
    border-color: var(--glass-edge);
    backdrop-filter: blur(var(--glass-blur));
    -webkit-backdrop-filter: blur(var(--glass-blur));
    box-shadow: inset 0 -2px 0 var(--green-700);
  }

  .rh-tab:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .rh-panel {
    min-width: 0;
    padding-top: 6px;
  }

  @media (max-width: 719px) {
    .reading-home {
      padding: var(--page-top-pad, 16px) 16px 40px;
    }

    .rh-tab {
      padding: 7px 10px;
      font-size: 13px;
    }

    .rh-head-actions {
      width: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .rh-tab {
      transition: none;
    }
  }
</style>

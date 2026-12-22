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
    /** Deep link into a shelf folder: `#/reading?tab=shelf&folder=english`. */
    initialFolder?: string | null;
    onOpenArticle: (id: string, page?: number) => void;
    onGoReview?: () => void;
    onGoSettings?: (focus?: 'ai' | 'account' | 'bookmarklet' | 'reading') => void;
    onNavigate?: (hash: string) => void;
    onTabChange?: (tab: ReadingHomeTab) => void;
    onFolderChange?: (folder: string | null) => void;
    onPreloadReader?: () => void;
    onPreloadReview?: () => void;
    onPreloadSettings?: () => void;
    /** Tests/integration may inject a deterministic bookshelf client; production uses the real lib. */
    bookshelfClient?: BookshelfClient;
  }

  let {
    initialTab,
    initialFolder = null,
    onOpenArticle,
    onGoReview,
    onGoSettings,
    onNavigate,
    onTabChange,
    onFolderChange,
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

  function normalizeFolder(value: string | null | undefined): string | null {
    const trimmed = value?.trim() ?? '';
    return /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed) ? trimmed : null;
  }

  /** Reads `?tab=` / `?folder=` only on reading-related hashes so other routes never hijack this view. */
  function readLocation(): {
    isReadingRoute: boolean;
    tab: ReadingHomeTab | null;
    folder: string | null;
  } {
    if (typeof window === 'undefined') return { isReadingRoute: false, tab: null, folder: null };
    try {
      const raw = window.location.hash.replace(/^#/, '');
      const queryIndex = raw.indexOf('?');
      const rawPath = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
      const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
      if (path !== '/reading' && path !== '/library') {
        return { isReadingRoute: false, tab: null, folder: null };
      }
      const query = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';
      const params = new URLSearchParams(query);
      const rawTab = params.get('tab');
      const folder = normalizeFolder(params.get('folder'));
      const tab = normalizeTab(rawTab) ?? (folder ? 'shelf' : null);
      return { isReadingRoute: true, tab, folder };
    } catch {
      return { isReadingRoute: false, tab: null, folder: null };
    }
  }

  function tabFromHash(): ReadingHomeTab | null {
    const parsed = readLocation();
    return parsed.isReadingRoute ? parsed.tab : null;
  }

  function folderFromHash(): string | null {
    const parsed = readLocation();
    return parsed.isReadingRoute ? parsed.folder : null;
  }

  let tab = $state<ReadingHomeTab>(
    untrack(() => normalizeTab(initialTab)) ?? tabFromHash() ?? 'daily'
  );
  let folder = $state<string | null>(
    untrack(() => normalizeFolder(initialFolder)) ?? folderFromHash()
  );
  let importNamespace = $state<'reading' | 'english'>(
    untrack(() => normalizeFolder(initialFolder) ?? folderFromHash()) === 'english' ? 'english' : 'reading'
  );

  function setTab(next: ReadingHomeTab) {
    if (tab === next && folder === null) return;
    tab = next;
    folder = null;
    onTabChange?.(next);
  }

  function openImport() {
    importNamespace = folder === 'english' ? 'english' : 'reading';
    setTab('import');
  }

  function setFolder(next: string | null) {
    const normalized = normalizeFolder(next);
    if (folder === normalized) return;
    folder = normalized;
    if (normalized && tab !== 'shelf') tab = 'shelf';
    onFolderChange?.(normalized);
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

  let lastInitialFolder = untrack(() => normalizeFolder(initialFolder));
  $effect(() => {
    const next = normalizeFolder(initialFolder);
    if (next === lastInitialFolder) return;
    lastInitialFolder = next;
    folder = next;
    if (next) tab = 'shelf';
  });

  // Browser back/forward and external hash edits while this view stays mounted.
  function syncFromLocation() {
    const parsed = readLocation();
    if (!parsed.isReadingRoute) return;
    const nextFolder = parsed.folder;
    const nextTab = parsed.tab ?? 'daily';
    if (nextTab !== tab) tab = nextTab;
    if (nextFolder !== folder) folder = nextFolder;
  }

  onMount(() => {
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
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

  function goEnglishFolder(e: MouseEvent) {
    if (!onNavigate) return;
    e.preventDefault();
    tab = 'shelf';
    folder = 'english';
    onNavigate('/reading?tab=shelf&folder=english');
  }
</script>

<FloatingWordsBackdrop />

<div class="reading-home">
  <header class="rh-head">
    <div class="rh-head-copy">
      <p class="rh-kicker">READING · 独立阅读空间</p>
      <h1 class="page-title">阅读</h1>
      <p class="rh-sub">
        书籍、PDF、文章、发现与今日推送都在这里；课程资料会按课程归入各自文件夹，英语资料单独归类，其他资料按需整理。
      </p>
    </div>
    <div class="rh-head-actions">
      <a class="btn btn-sm" href="#/reading?tab=shelf&folder=english" onclick={goEnglishFolder}>英语资料</a>
      <button
        type="button"
        class="btn btn-sm btn-primary rh-import-btn"
        onclick={() => openImport()}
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
          onclick={() => (item.id === 'import' ? openImport() : setTab(item.id))}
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
        onGoImport={() => openImport()}
        onGoDiscover={() => setTab('discover')}
        onPreloadReader={onPreloadReader}
        initialFolder={folder}
        onFolderChange={setFolder}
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
        namespace={importNamespace}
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

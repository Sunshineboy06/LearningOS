<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import DailyPushPanel from '../components/reading/DailyPushPanel.svelte';
  import DiscoverPane from '../components/reading/DiscoverPane.svelte';
  import ReadingImport from '../components/reading/ReadingImport.svelte';
  import ReadingShelf from '../components/reading/ReadingShelf.svelte';
  import FloatingWordsBackdrop from '../components/english/FloatingWordsBackdrop.svelte';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import { announceSubview } from '../components/tour/tour-events';
  import type { Feature } from '../components/tour/tours';
  import type { BookshelfClient } from '../components/reading/bookshelfClient';
  import StudyBrowserPanel from '../components/study-browser/StudyBrowserPanel.svelte';
  import { openBookBrowser, openReadingBrowser } from '../lib';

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

  const TABS: { id: Exclude<ReadingHomeTab, 'import'>; label: string; icon: IconName }[] = [
    { id: 'shelf', label: '书架', icon: 'library' },
    { id: 'daily', label: '今日推送', icon: 'sparkles' },
    { id: 'discover', label: '发现', icon: 'compass' }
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
    untrack(() => normalizeTab(initialTab)) ?? tabFromHash() ?? 'shelf'
  );
  let folder = $state<string | null>(
    untrack(() => normalizeFolder(initialFolder)) ?? folderFromHash()
  );
  let importNamespace = $state<'reading' | 'english'>(
    untrack(() => normalizeFolder(initialFolder) ?? folderFromHash()) === 'english' ? 'english' : 'reading'
  );

  function setTab(next: ReadingHomeTab) {
    if (next !== 'import') pickFileSignal = 0;
    if (tab === next && folder === null) return;
    tab = next;
    folder = null;
    onTabChange?.(next);
  }

  let pickFileSignal = $state(0);

  function openImport(options: { pickFile?: boolean } = {}) {
    importNamespace = folder === 'english' ? 'english' : 'reading';
    if (options.pickFile) pickFileSignal += 1;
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
    const nextTab = parsed.tab ?? 'shelf';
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

  let browserDialogOpen = $state(false);
  let browserInlineOpen = $state(false);
  let browserPendingUrl = $state('');
  let activeSubviewTour: Feature = $derived(
    tab === 'shelf'
      ? 'readingShelf'
      : tab === 'daily'
        ? 'readingDaily'
        : tab === 'discover'
          ? 'readingDiscover'
          : 'readingImport'
  );
  $effect(() => {
    announceSubview(activeSubviewTour);
  });
  $effect(() => {
    if (browserDialogOpen) announceSubview('readingBrowserDialog');
  });
  let browserUrl = $state('');
  let browserError = $state('');
  let browserBusy = $state(false);
  let browserInput = $state<HTMLInputElement | null>(null);

  function openBrowserDialog() {
    browserDialogOpen = true;
    browserInlineOpen = false;
    browserError = '';
  }

  function openInlineBrowser() {
    browserPendingUrl = browserUrl.trim();
    browserDialogOpen = false;
    browserInlineOpen = true;
    browserError = '';
  }

  function closeBrowserDialog() {
    if (browserBusy) return;
    browserDialogOpen = false;
    browserError = '';
  }

  $effect(() => {
    if (browserDialogOpen) browserInput?.focus();
  });

  function normalizeBrowserUrl(raw: string): string {
    const value = raw.trim();
    if (!value) return '';
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) ? value : `https://${value}`;
  }

  async function openStudyBrowser(raw: string) {
    const target = normalizeBrowserUrl(raw);
    if (!target) {
      browserError = '请输入要打开的网页或视频链接。';
      return;
    }
    browserBusy = true;
    browserError = '';
    try {
      await openReadingBrowser(target, '');
      browserDialogOpen = false;
      browserUrl = '';
    } catch (err) {
      browserError = err instanceof Error && err.message ? err.message : '无法打开学习浏览器，请检查链接后重试。';
    } finally {
      browserBusy = false;
    }
  }

  async function openBookSearch() {
    browserBusy = true;
    browserError = '';
    try {
      await openBookBrowser('');
      browserDialogOpen = false;
      browserUrl = '';
    } catch (err) {
      browserError = err instanceof Error && err.message ? err.message : '无法打开找书窗口，请检查桌面版本。';
    } finally {
      browserBusy = false;
    }
  }

  function submitBrowser(e: SubmitEvent) {
    e.preventDefault();
    void openStudyBrowser(browserUrl);
  }

  function onBrowserKeydown(e: KeyboardEvent) {
    if (!browserDialogOpen || e.key !== 'Escape') return;
    e.preventDefault();
    closeBrowserDialog();
  }
</script>

<svelte:window onkeydown={onBrowserKeydown} />

<FloatingWordsBackdrop />

<div class="reading-home">
  <header class="rh-head" data-tour="reading-head">
    <div class="rh-head-copy">
      <p class="rh-kicker">阅读 · 你的书架与学习浏览器</p>
      <h1 class="page-title">阅读</h1>
      <p class="rh-sub">
        书架集中管理你的书籍、PDF、文章、课程资料和 Ice 生成的资料；课程资料按课程归入文件夹，英语资料归入「英语资料」文件夹，其余资料按最近打开排序。点右上角「添加资料」直接选择文件，也可在导入页粘贴正文或链接。
      </p>
    </div>
    <div class="rh-head-actions">
      <Guide id={browserDialogOpen ? 'readingBrowserDialog' : activeSubviewTour} />
      <button type="button" class="btn btn-sm rh-browser-btn" data-tour="reading-browser" onclick={openBrowserDialog}>
        <Icon name="compass" size={14} />学习浏览器
      </button>
      <a class="btn btn-sm" href="#/reading?tab=shelf&folder=english" onclick={goEnglishFolder}>英语资料</a>
      <button
        type="button"
        class="btn btn-sm btn-primary rh-import-btn"
        class:is-active={tab === 'import'}
        aria-current={tab === 'import' ? 'page' : undefined}
        data-tour="reading-import"
        onclick={() => openImport({ pickFile: true })}
      >
        <Icon name="upload" size={14} />添加资料
      </button>
    </div>
  </header>

  <div class="rh-tabs-wrap" data-tour="reading-tabs">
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

  {#if tab === 'shelf'}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-shelf"
      aria-labelledby="rh-tab-shelf"
      data-panel="shelf"
      data-tour="reading-shelf"
    >
      <ReadingShelf
        onOpenArticle={onOpenArticle}
        onGoImport={() => openImport({ pickFile: true })}
        onGoDiscover={() => setTab('discover')}
        onPreloadReader={onPreloadReader}
        initialFolder={folder}
        onFolderChange={setFolder}
      />
    </div>
  {:else if tab === 'daily'}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-daily"
      aria-labelledby="rh-tab-daily"
      data-panel="daily"
      data-tour="reading-daily"
    >
      <DailyPushPanel onOpenArticle={onOpenArticle} client={bookshelfClient} />
    </div>
  {:else if tab === 'discover'}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-discover"
      aria-labelledby="rh-tab-discover"
      data-panel="discover"
      data-tour="reading-discover"
    >
      <DiscoverPane bookshelfClient={bookshelfClient} onGoDaily={() => setTab('daily')} />
    </div>
  {:else}
    <div
      class="rh-panel"
      role="tabpanel"
      id="rh-panel-import"
      aria-label="添加资料"
      data-panel="import"
      data-tour="reading-import-panel"
    >
      <ReadingImport
        namespace={importNamespace}
        {pickFileSignal}
        onPickFileHandled={() => (pickFileSignal = 0)}
        onOpenArticle={onOpenArticle}
        onGoSettings={onGoSettings}
        onPreloadSettings={onPreloadSettings}
        onGoReview={onGoReview}
        onPreloadReview={onPreloadReview}
      />
    </div>
  {/if}

  {#if browserInlineOpen}
    <section class="rh-browser-inline" aria-label="阅读学习浏览器">
      <StudyBrowserPanel
        taskId="reading:browser"
        spaceId=""
        spaceName="阅读"
        initialUrl={browserPendingUrl}
        {onOpenArticle}
        onClose={() => (browserInlineOpen = false)}
      />
    </section>
  {/if}

  {#if browserDialogOpen}
    <div class="rh-browser-layer">
      <button
        type="button"
        class="rh-browser-scrim"
        aria-label="关闭学习浏览器入口"
        onclick={closeBrowserDialog}
      ></button>
      <div
        class="rh-browser-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rh-browser-title"
        data-tour="reading-browser-dialog"
      >
        <form class="rh-browser-form" onsubmit={submitBrowser}>
          <div class="rh-browser-head">
          <div>
            <h2 id="rh-browser-title">学习浏览器</h2>
          </div>
          <button type="button" class="rh-browser-close" aria-label="关闭" onclick={closeBrowserDialog}>
            ✕
          </button>
        </div>
        <p class="rh-browser-desc">
          粘贴网页或视频链接，在独立学习浏览器窗口中打开；登录状态会保留在本机。也可以先在页面内只读浏览正文。
        </p>
        <label class="rh-browser-field" data-tour="reading-browser-url">
          <span>网址</span>
          <input
            bind:this={browserInput}
            bind:value={browserUrl}
            type="text"
            inputmode="url"
            placeholder="https://www.bilibili.com/video/..."
            autocomplete="off"
            spellcheck="false"
          />
        </label>
        {#if browserError}
          <p class="rh-browser-error" role="alert">{browserError}</p>
        {/if}
        <div class="rh-browser-quick" aria-label="常用站点" data-tour="reading-browser-quick">
          <button
            type="button"
            class="btn btn-sm"
            disabled={browserBusy}
            onclick={() => void openStudyBrowser('https://www.bilibili.com')}
          >
            B 站
          </button>
          <button
            type="button"
            class="btn btn-sm"
            disabled={browserBusy}
            onclick={() => void openStudyBrowser('https://www.icourse163.org')}
          >
            中国大学 MOOC
          </button>
          <button
            type="button"
            class="btn btn-sm"
            disabled={browserBusy}
            onclick={() => void openBookSearch()}
          >
            Z-Library 找书
          </button>
        </div>
        <div class="rh-browser-actions">
          <button type="button" class="btn btn-sm btn-ghost" disabled={browserBusy} onclick={openInlineBrowser}>
            页内只读浏览
          </button>
          <button type="button" class="btn btn-sm" disabled={browserBusy} onclick={closeBrowserDialog}>
            取消
          </button>
          <button type="submit" class="btn btn-sm btn-primary" disabled={browserBusy}>
            {browserBusy ? '打开中…' : '打开'}
          </button>
        </div>
        </form>
      </div>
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

  .rh-import-btn.is-active {
    box-shadow: 0 0 0 2px var(--card), 0 0 0 4px color-mix(in srgb, var(--primary) 45%, transparent);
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

  .rh-browser-layer {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .rh-browser-scrim {
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0;
    background: color-mix(in srgb, var(--ink) 34%, transparent);
    cursor: default;
  }

  .rh-browser-inline {
    padding: 12px;
    border: 1px solid var(--rule);
    border-radius: 14px;
    background: var(--paper-2, var(--paper));
  }

  .rh-browser-dialog {
    position: relative;
    width: min(520px, 100%);
    padding: 18px;
    border-radius: 18px;
    border: 1px solid var(--glass-edge, var(--rule));
    background: var(--paper);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.18);
  }

  .rh-browser-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .rh-browser-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .rh-browser-head h2 {
    margin: 2px 0 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    color: var(--ink);
  }

  .rh-browser-close {
    border: 0;
    background: transparent;
    color: var(--ink-2);
    font-size: 15px;
    line-height: 1;
    padding: 6px 8px;
    border-radius: 8px;
    cursor: pointer;
  }

  .rh-browser-close:hover {
    background: var(--glass-fill);
    color: var(--ink);
  }

  .rh-browser-desc {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .rh-browser-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .rh-browser-field input {
    width: 100%;
    box-sizing: border-box;
    padding: 9px 11px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2, var(--paper));
    color: var(--ink);
    font-size: 13.5px;
  }

  .rh-browser-field input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .rh-browser-error {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--red-700, #b42318);
  }

  .rh-browser-quick {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .rh-browser-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 2px;
  }

  .rh-browser-actions > .btn-ghost:first-child { margin-right: auto; }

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

<script lang="ts">
  import { flushSync } from 'svelte';
  import {
    ensureSampleArticle,
    getCurrentUser,
    getHomeStats,
    getSyncStatus,
    onAccountChanged,
    onStatsChanged,
    onSyncStatus,
    onWordsChanged,
    type AccountUser,
    type SyncStatus
  } from './lib';
  import { formatRelativeTime } from './components/format';
  import Icon, { type IconName } from './components/Icon.svelte';
  import { applyUpdate, offline } from './components/offline.svelte';
  import LibraryView from './views/LibraryView.svelte';

  type Route =
    | { name: 'library' }
    | { name: 'read'; id: string }
    | { name: 'words' }
    | { name: 'review' }
    | { name: 'settings' }
    | { name: 'sites' }
    | { name: 'import' }
    | { name: 'privacy' };

  type LazyRouteName = Exclude<Route['name'], 'library'>;

  function parseHash(hash: string): Route {
    const clean = hash.replace(/^#/, '') || '/';
    if (clean === '/' || clean === '') return { name: 'library' };
    if (clean === '/words') return { name: 'words' };
    if (clean === '/review') return { name: 'review' };
    if (clean === '/settings') return { name: 'settings' };
    if (clean === '/import') return { name: 'import' };
    if (clean === '/sites') return { name: 'sites' };
    if (clean === '/privacy') return { name: 'privacy' };
    if (clean.startsWith('/read/')) {
      const id = decodeURIComponent(clean.slice('/read/'.length)).split('/')[0];
      if (id) return { name: 'read', id };
    }
    return { name: 'library' };
  }

  function routeToHash(r: Route): string {
    if (r.name === 'library') return '/';
    if (r.name === 'read') return `/read/${encodeURIComponent(r.id)}`;
    return `/${r.name}`;
  }

  let route = $state<Route>(parseHash(typeof window !== 'undefined' ? window.location.hash : '#/'));
  let privacyBackHash = $state('/settings');
  let due = $state(0);
  let savedCount = $state(0);
  let settingsFocus = $state<'ai' | 'account' | null>(null);

  let accountUser = $state<AccountUser | null>(null);
  let syncStatus = $state<SyncStatus>(getSyncStatus());
  let syncTickMs = $state(Date.now());

  let syncIndicator = $derived.by(() => {
    if (!accountUser) return null;
    if (accountUser.mustChangePassword) {
      return {
        state: 'warn' as const,
        label: '需要修改临时密码，点击前往账号设置'
      };
    }
    const phase = syncStatus.phase;
    if (phase === 'syncing') {
      return {
        state: 'syncing' as const,
        label: '正在同步学习数据…'
      };
    }
    if (phase === 'error') {
      return {
        state: 'error' as const,
        label: `同步出错：${syncStatus.error || '点击查看详情'}`
      };
    }
    if (phase === 'offline') {
      return {
        state: 'offline' as const,
        label:
          syncStatus.pending > 0
            ? `离线（待上传 ${syncStatus.pending} 条），联网后自动同步`
            : '当前离线，联网后自动同步'
      };
    }
    const parts: string[] = [];
    if (syncStatus.lastSyncedAt) {
      parts.push(`已同步 · ${formatRelativeTime(syncStatus.lastSyncedAt, syncTickMs)}`);
    } else {
      parts.push(`已登录（${accountUser.username}）`);
    }
    if (syncStatus.pending > 0) {
      parts.push(`待上传 ${syncStatus.pending} 条`);
    }
    return {
      state: 'idle' as const,
      label: `${parts.join(' · ')}，点击前往账号与同步`
    };
  });

  let LoadedReader = $state<typeof import('./views/ReaderView.svelte').default | null>(null);
  let LoadedWords = $state<typeof import('./views/WordsView.svelte').default | null>(null);
  let LoadedReview = $state<typeof import('./views/ReviewView.svelte').default | null>(null);
  let LoadedSettings = $state<typeof import('./views/SettingsView.svelte').default | null>(null);
  let LoadedImport = $state<typeof import('./views/ImportView.svelte').default | null>(null);
  let LoadedSites = $state<typeof import('./views/SitesView.svelte').default | null>(null);
  let LoadedPrivacy = $state<typeof import('./views/PrivacyView.svelte').default | null>(null);

  const inflightViews = new Map<LazyRouteName, Promise<void>>();
  let routeSeq = 0;

  function isViewLoaded(name: LazyRouteName): boolean {
    if (name === 'read') return LoadedReader !== null;
    if (name === 'words') return LoadedWords !== null;
    if (name === 'review') return LoadedReview !== null;
    if (name === 'settings') return LoadedSettings !== null;
    if (name === 'sites') return LoadedSites !== null;
    if (name === 'privacy') return LoadedPrivacy !== null;
    return LoadedImport !== null;
  }

  function preloadView(name: LazyRouteName): Promise<void> {
    if (isViewLoaded(name)) return Promise.resolve();
    const existing = inflightViews.get(name);
    if (existing) return existing;

    const p = (async () => {
      if (name === 'read') LoadedReader = (await import('./views/ReaderView.svelte')).default;
      else if (name === 'words') LoadedWords = (await import('./views/WordsView.svelte')).default;
      else if (name === 'review') LoadedReview = (await import('./views/ReviewView.svelte')).default;
      else if (name === 'settings') LoadedSettings = (await import('./views/SettingsView.svelte')).default;
      else if (name === 'sites') LoadedSites = (await import('./views/SitesView.svelte')).default;
      else if (name === 'privacy') LoadedPrivacy = (await import('./views/PrivacyView.svelte')).default;
      else LoadedImport = (await import('./views/ImportView.svelte')).default;
    })().finally(() => {
      inflightViews.delete(name);
    });

    inflightViews.set(name, p);
    return p;
  }

  function preloadReaderBundle() {
    void preloadView('read');
    void import('./components/WordCard.svelte');
  }

  async function refreshNavCounts() {
    const stats = await getHomeStats();
    due = stats.dueCount;
    savedCount = stats.savedCount;
  }

  interface ViewTransitionHandle {
    ready?: Promise<void>;
    updateCallbackDone?: Promise<void>;
    finished?: Promise<void>;
    skipTransition?: () => void;
  }

  let activeTransition: ViewTransitionHandle | null = null;

  function commitRoute(next: Route) {
    if (route.name !== 'privacy' && next.name === 'privacy') {
      privacyBackHash = routeToHash(route);
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => ViewTransitionHandle;
    };
    const applyUpdate = () => {
      flushSync(() => {
        route = next;
      });
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    if (!reduced && typeof doc.startViewTransition === 'function') {
      if (activeTransition) {
        try {
          activeTransition.skipTransition?.();
        } catch {
          // ignore
        }
        activeTransition = null;
      }
      try {
        const vt = doc.startViewTransition(applyUpdate);
        activeTransition = vt;
        vt.updateCallbackDone?.catch(() => {});
        vt.ready?.catch(() => {});
        vt.finished
          ?.catch(() => {})
          .finally(() => {
            if (activeTransition === vt) {
              activeTransition = null;
            }
          });
      } catch {
        activeTransition = null;
        applyUpdate();
      }
    } else {
      applyUpdate();
    }
  }

  async function applyRoute(next: Route) {
    const seq = ++routeSeq;
    if (next.name !== 'library' && !isViewLoaded(next.name)) {
      await preloadView(next.name);
      if (seq !== routeSeq) return;
    }
    commitRoute(next);
  }

  function navigate(hashPath: string) {
    const targetHash = hashPath.startsWith('#') ? hashPath : `#${hashPath}`;
    if (window.location.hash === targetHash) {
      void applyRoute(parseHash(targetHash));
    } else {
      window.location.hash = targetHash;
    }
  }

  function goToAccountSettings() {
    settingsFocus = 'account';
    navigate('/settings');
  }

  $effect(() => {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    if (route.name !== 'library') {
      void preloadView(route.name);
    }

    let alive = true;
    void ensureSampleArticle().then(() => refreshNavCounts());
    void getCurrentUser()
      .then((u) => {
        if (alive) accountUser = u;
      })
      .catch(() => {
        if (alive) accountUser = null;
      });
    const unsubWords = onWordsChanged(() => {
      void refreshNavCounts();
    });
    const unsubStats = onStatsChanged(() => {
      void refreshNavCounts();
    });
    const unsubAccount = onAccountChanged((u) => {
      accountUser = u;
    });
    const unsubSync = onSyncStatus((s) => {
      syncStatus = s;
      syncTickMs = Date.now();
    });
    const syncClock = setInterval(() => {
      syncTickMs = Date.now();
    }, 30_000);

    const onHashChange = () => {
      void applyRoute(parseHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);

    // Preload reader and word card during browser idle time so first open/click feels instant
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => preloadReaderBundle(), { timeout: 2000 });
    } else {
      timerId = setTimeout(() => preloadReaderBundle(), 900);
    }

    return () => {
      alive = false;
      unsubWords();
      unsubStats();
      unsubAccount();
      unsubSync();
      clearInterval(syncClock);
      window.removeEventListener('hashchange', onHashChange);
      if (idleId && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
    };
  });

  type NavId = 'library' | 'sites' | 'words' | 'review' | 'settings';

  const NAV_ITEMS: { id: NavId; label: string; hash: string; icon: IconName }[] = [
    { id: 'library', label: '书架', hash: '#/', icon: 'library' },
    { id: 'sites', label: '发现', hash: '#/sites', icon: 'compass' },
    { id: 'words', label: '词本', hash: '#/words', icon: 'words' },
    { id: 'review', label: '复习', hash: '#/review', icon: 'review' },
    { id: 'settings', label: '设置', hash: '#/settings', icon: 'settings' }
  ];

  function isNavActive(id: string): boolean {
    if (id === 'library') return route.name === 'library' || route.name === 'read';
    return route.name === id;
  }

  function badgeValue(id: NavId): string | null {
    if (id === 'words' && savedCount > 0) {
      return savedCount > 999 ? '999+' : String(savedCount);
    }
    if (id === 'review' && due > 0) {
      return due > 99 ? '99+' : String(due);
    }
    return null;
  }
</script>

<div class="app-shell">
  {#if route.name !== 'read'}
    <header class="topbar">
      <div class="topbar-in">
        <div class="brand">
          <a href="#/" class="logo" aria-label="Learning OS 首页">
            Learning <span class="os">OS</span>
          </a>
          {#if syncIndicator}
            <button
              type="button"
              class="sync-dot-btn"
              class:is-syncing={syncIndicator.state === 'syncing'}
              class:is-error={syncIndicator.state === 'error'}
              class:is-warn={syncIndicator.state === 'warn'}
              class:is-offline={syncIndicator.state === 'offline'}
              title={syncIndicator.label}
              aria-label={syncIndicator.label}
              onclick={goToAccountSettings}
              onmouseenter={() => void preloadView('settings')}
              onfocusin={() => void preloadView('settings')}
            >
              <span class="sync-dot" aria-hidden="true"></span>
            </button>
          {/if}
          {#if !offline.online}
            <span class="offline-badge" role="status" title="已导入的文章、查词和复习都能照常使用；AI 释义、翻译和网页导入需要联网">离线</span>
          {/if}
        </div>

        <nav class="pill-nav" aria-label="主导航">
          {#each NAV_ITEMS as item}
            {@const active = isNavActive(item.id)}
            {@const count = badgeValue(item.id)}
            <a
              href={item.hash}
              class="nav-link"
              class:on={active}
              aria-current={active ? 'page' : undefined}
              onmouseenter={() => {
                if (item.id !== 'library') void preloadView(item.id);
              }}
              onfocusin={() => {
                if (item.id !== 'library') void preloadView(item.id);
              }}
            >
              <Icon name={item.icon} size={16} />
              <span>{item.label}</span>
              {#if count}
                <span class="count">{count}</span>
              {/if}
            </a>
          {/each}
        </nav>
      </div>
    </header>
  {/if}

  <main class="main-area">
    {#if route.name === 'library'}
      <LibraryView
        onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)}
        onGoReview={() => navigate('/review')}
        onGoSettings={(focus) => {
          settingsFocus = focus ?? null;
          navigate('/settings');
        }}
        onPreloadReader={preloadReaderBundle}
        onPreloadReview={() => void preloadView('review')}
        onPreloadSettings={() => void preloadView('settings')}
      />
    {:else if route.name === 'read' && LoadedReader}
      <LoadedReader
        articleId={route.id}
        onBack={() => navigate('/')}
        onGoSettings={(focus) => {
          settingsFocus = focus ?? null;
          navigate('/settings');
        }}
      />
    {:else if route.name === 'words' && LoadedWords}
      <LoadedWords onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)} />
    {:else if route.name === 'review' && LoadedReview}
      <LoadedReview
        onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)}
        onGoLibrary={() => navigate('/')}
        onReviewed={() => void refreshNavCounts()}
      />
    {:else if route.name === 'settings' && LoadedSettings}
      <LoadedSettings
        focusSection={settingsFocus}
        onFocusHandled={() => (settingsFocus = null)}
      />
    {:else if route.name === 'sites' && LoadedSites}
      <LoadedSites />
    {:else if route.name === 'privacy' && LoadedPrivacy}
      <LoadedPrivacy onBack={() => navigate(privacyBackHash)} />
    {:else if route.name === 'import' && LoadedImport}
      <LoadedImport
        onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)}
        onGoLibrary={() => navigate('/')}
        onGoSettings={() => navigate('/settings')}
      />
    {/if}
  </main>

  {#if offline.updateReady}
    <div class="update-toast" role="status" aria-live="polite">
      <span>Learning OS 有新版本</span>
      <button type="button" class="update-btn" onclick={applyUpdate}>刷新并更新</button>
      <button type="button" class="update-later" aria-label="稍后更新" onclick={() => (offline.updateReady = false)}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  <nav class="bottom-tabs" aria-label="主导航">
    {#each NAV_ITEMS as item}
      {@const active = isNavActive(item.id)}
      {@const count = badgeValue(item.id)}
      <a
        href={item.hash}
        class="tab-item"
        class:is-active={active}
        aria-current={active ? 'page' : undefined}
        ontouchstart={() => {
          if (item.id !== 'library') void preloadView(item.id);
        }}
      >
        <span class="tab-icon-wrap">
          <Icon name={item.icon} size={19} />
          {#if count}
            <span class="tab-badge" class:is-due={item.id === 'review'}>{count}</span>
          {/if}
        </span>
        <span class="tab-label">{item.label}</span>
      </a>
    {/each}
  </nav>
</div>

<style>
  .app-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    width: 100%;
  }

  .topbar {
    position: sticky;
    top: 0;
    z-index: 10;
  }

  .topbar-in {
    max-width: 1180px;
    margin: 0 auto;
    padding: 12px 48px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .logo {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--serif);
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--ink);
    text-decoration: none;
    white-space: nowrap;
  }

  .logo:hover {
    text-decoration: none;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .sync-dot-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 99px;
    flex-shrink: 0;
    transition: background-color var(--duration-fast) ease;
  }

  .sync-dot-btn:hover {
    background: var(--green-wash);
  }

  .sync-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--success);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--success) 22%, transparent);
  }

  .sync-dot-btn.is-syncing .sync-dot {
    width: 12px;
    height: 12px;
    background: transparent;
    border: 2px solid color-mix(in srgb, var(--green-700) 28%, transparent);
    border-top-color: var(--green-700);
    box-shadow: none;
    animation: sync-dot-spin 0.75s linear infinite;
  }

  .sync-dot-btn.is-error .sync-dot {
    background: var(--danger);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 24%, transparent);
  }

  .sync-dot-btn.is-warn .sync-dot {
    background: var(--brass);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--brass) 26%, transparent);
  }

  .sync-dot-btn.is-offline .sync-dot {
    background: var(--ink-3);
    box-shadow: none;
  }

  @keyframes sync-dot-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .offline-badge {
    font-size: 12px;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--brass-wash);
    color: var(--green-800);
    box-shadow: inset 0 0 0 1px var(--brass-soft);
    cursor: help;
  }

  .update-toast {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    z-index: 60;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 10px 10px 18px;
    border-radius: 14px;
    background: var(--card);
    color: var(--ink);
    border: 1px solid var(--rule);
    box-shadow: 0 18px 40px -18px rgba(20, 20, 40, 0.45);
    font-size: 14px;
    white-space: nowrap;
  }

  .update-btn {
    border: 0;
    border-radius: 10px;
    padding: 8px 14px;
    font: inherit;
    font-weight: 600;
    background: var(--btn-bg);
    color: var(--btn-fg);
    cursor: pointer;
  }

  .update-btn:hover {
    background: var(--btn-hover-bg);
  }

  .update-later {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-2);
    cursor: pointer;
  }

  .update-later:hover {
    background: var(--surface-subtle, var(--paper));
  }

  @media (max-width: 719px) {
    .update-toast {
      bottom: calc(var(--tabbar-height, 58px) + 14px);
    }
  }

  .logo .os {
    position: relative;
    color: var(--green-700);
    font-style: italic;
  }

  .logo .os::after {
    content: '';
    position: absolute;
    left: -2px;
    right: -3px;
    bottom: 1px;
    height: 3px;
    border-radius: 3px;
    background: var(--brass);
    transform: rotate(-2deg);
  }

  .pill-nav {
    display: flex;
    gap: 6px;
    background: var(--nav-bg);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border: 1px solid var(--nav-border);
    padding: 5px;
    border-radius: 99px;
    box-shadow: 0 8px 24px -16px rgba(40, 40, 80, 0.35);
  }

  .nav-link {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 18px;
    border-radius: 99px;
    color: var(--ink-2);
    text-decoration: none;
    font-size: 14px;
    font-weight: 500;
    white-space: nowrap;
    transition:
      background-color 0.2s ease,
      color 0.2s ease,
      box-shadow 0.2s ease;
  }

  .nav-link:hover {
    color: var(--ink);
    background: var(--nav-hover);
    text-decoration: none;
  }

  .nav-link.on {
    background: var(--nav-active-bg);
    color: var(--ink);
    font-weight: 600;
    box-shadow: var(--nav-active-shadow);
  }

  .nav-link.on :global(svg) {
    color: var(--green-700);
  }

  .count {
    font-size: 11px;
    font-weight: 700;
    line-height: 1.5;
    color: var(--green-800);
    background: var(--green-wash);
    padding: 0 7px;
    border-radius: 99px;
  }

  .main-area {
    flex: 1;
    min-width: 0;
  }

  .bottom-tabs {
    display: none;
  }

  @media (max-width: 960px) {
    .topbar-in {
      padding: 12px 24px;
    }

    .nav-link {
      padding: 7px 14px;
    }
  }

  @media (max-width: 719px) {
    .topbar {
      position: static;
    }

    .topbar-in {
      padding: 14px 16px 2px;
    }

    .pill-nav {
      display: none;
    }

    .main-area {
      padding-bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom));
    }

    .bottom-tabs {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 35;
      height: calc(var(--tabbar-height) + env(safe-area-inset-bottom));
      padding-bottom: env(safe-area-inset-bottom);
      background: var(--nav-bg);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      border-top: 1px solid var(--rule);
      display: grid;
      grid-template-columns: repeat(5, 1fr);
    }

    .tab-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      color: var(--ink-2);
      text-decoration: none;
      font-size: 11px;
      font-weight: 500;
    }

    .tab-item:hover {
      text-decoration: none;
    }

    .tab-item.is-active {
      color: var(--green-700);
      font-weight: 600;
    }

    .tab-icon-wrap {
      position: relative;
      display: inline-flex;
    }

    .tab-badge {
      position: absolute;
      top: -4px;
      right: -12px;
      min-width: 16px;
      height: 15px;
      padding: 0 4px;
      border-radius: 99px;
      font-size: 10px;
      font-weight: 700;
      line-height: 15px;
      text-align: center;
      background: var(--green-wash);
      color: var(--green-800);
    }

    .tab-badge.is-due {
      background: var(--btn-bg);
      color: var(--btn-fg);
    }
  }
</style>

<script lang="ts">
  import { flushSync } from 'svelte';
  import { dueCount, ensureSampleArticle, onWordsChanged } from './lib';
  import Icon, { type IconName } from './components/Icon.svelte';
  import ImportView from './views/ImportView.svelte';
  import LibraryView from './views/LibraryView.svelte';
  import ReaderView from './views/ReaderView.svelte';
  import ReviewView from './views/ReviewView.svelte';
  import SettingsView from './views/SettingsView.svelte';
  import WordsView from './views/WordsView.svelte';

  type Route =
    | { name: 'library' }
    | { name: 'read'; id: string }
    | { name: 'words' }
    | { name: 'review' }
    | { name: 'settings' }
    | { name: 'import' };

  function parseHash(hash: string): Route {
    const clean = hash.replace(/^#/, '') || '/';
    if (clean === '/' || clean === '') return { name: 'library' };
    if (clean === '/words') return { name: 'words' };
    if (clean === '/review') return { name: 'review' };
    if (clean === '/settings') return { name: 'settings' };
    if (clean === '/import') return { name: 'import' };
    if (clean.startsWith('/read/')) {
      const id = decodeURIComponent(clean.slice('/read/'.length)).split('/')[0];
      if (id) return { name: 'read', id };
    }
    return { name: 'library' };
  }

  let route = $state<Route>(parseHash(typeof window !== 'undefined' ? window.location.hash : '#/'));
  let due = $state(0);

  async function refreshDueCount() {
    due = await dueCount();
  }

  function applyRoute(next: Route) {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    if (!reduced && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => {
        flushSync(() => {
          route = next;
        });
      });
    } else {
      route = next;
    }
    if (next.name !== 'read') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }

  function navigate(hashPath: string) {
    const targetHash = hashPath.startsWith('#') ? hashPath : `#${hashPath}`;
    if (window.location.hash === targetHash) {
      applyRoute(parseHash(targetHash));
    } else {
      window.location.hash = targetHash;
    }
  }

  $effect(() => {
    void ensureSampleArticle().then(() => refreshDueCount());
    const unsub = onWordsChanged(() => {
      void refreshDueCount();
    });

    const onHashChange = () => {
      applyRoute(parseHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      unsub();
      window.removeEventListener('hashchange', onHashChange);
    };
  });

  const NAV_ITEMS: { id: 'library' | 'words' | 'review' | 'settings'; label: string; hash: string; icon: IconName }[] = [
    { id: 'library', label: '书架', hash: '#/', icon: 'library' },
    { id: 'words', label: '词本', hash: '#/words', icon: 'words' },
    { id: 'review', label: '复习', hash: '#/review', icon: 'review' },
    { id: 'settings', label: '设置', hash: '#/settings', icon: 'settings' }
  ];

  function isNavActive(id: string): boolean {
    if (id === 'library') return route.name === 'library' || route.name === 'read';
    return route.name === id;
  }
</script>

<div class="app-shell">
  <aside class="side-rail" aria-label="主导航">
    <div class="brand">
      <a href="#/" class="brand-link">
        <span class="brand-mark" aria-hidden="true"></span>
        <span class="brand-name">Learning OS</span>
      </a>
    </div>

    <nav class="rail-nav">
      {#each NAV_ITEMS as item}
        {@const active = isNavActive(item.id)}
        <a
          href={item.hash}
          class="rail-item"
          class:is-active={active}
          aria-current={active ? 'page' : undefined}
        >
          <Icon name={item.icon} size={18} />
          <span class="rail-label">{item.label}</span>
          {#if item.id === 'review' && due > 0}
            <span class="due-badge" aria-label={`待复习 ${due} 词`}>{due > 99 ? '99+' : due}</span>
          {/if}
        </a>
      {/each}
    </nav>
  </aside>

  <main class="main-area">
    {#if route.name === 'library'}
      <LibraryView
        onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)}
        onGoSettings={() => navigate('/settings')}
      />
    {:else if route.name === 'read'}
      <ReaderView
        articleId={route.id}
        onBack={() => navigate('/')}
        onGoSettings={() => navigate('/settings')}
      />
    {:else if route.name === 'words'}
      <WordsView onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)} />
    {:else if route.name === 'review'}
      <ReviewView
        onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)}
        onGoLibrary={() => navigate('/')}
        onReviewed={() => void refreshDueCount()}
      />
    {:else if route.name === 'settings'}
      <SettingsView />
    {:else if route.name === 'import'}
      <ImportView
        onOpenArticle={(id) => navigate(`/read/${encodeURIComponent(id)}`)}
        onGoLibrary={() => navigate('/')}
        onGoSettings={() => navigate('/settings')}
      />
    {/if}
  </main>

  <nav class="bottom-tabs" aria-label="主导航">
    {#each NAV_ITEMS as item}
      {@const active = isNavActive(item.id)}
      <a
        href={item.hash}
        class="tab-item"
        class:is-active={active}
        aria-current={active ? 'page' : undefined}
      >
        <span class="tab-icon-wrap">
          <Icon name={item.icon} size={19} />
          {#if item.id === 'review' && due > 0}
            <span class="tab-badge">{due > 99 ? '99+' : due}</span>
          {/if}
        </span>
        <span class="tab-label">{item.label}</span>
      </a>
    {/each}
  </nav>
</div>

<style>
  .app-shell {
    display: flex;
    min-height: 100dvh;
    width: 100%;
  }

  .side-rail {
    position: fixed;
    top: 0;
    left: 0;
    bottom: 0;
    width: var(--rail-width);
    padding: 24px 12px;
    border-right: 1px solid var(--rule);
    background: var(--paper);
    display: flex;
    flex-direction: column;
    gap: 24px;
    z-index: 30;
  }

  .brand {
    padding: 0 10px;
  }

  .brand-link {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    color: var(--ink);
    text-decoration: none;
  }

  .brand-link:hover {
    text-decoration: none;
  }

  .brand-mark {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: var(--blue-pencil);
    flex-shrink: 0;
  }

  .brand-name {
    font-family: var(--font-serif);
    font-size: 16.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .rail-nav {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .rail-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 6px;
    font-size: 14px;
    font-weight: 500;
    color: var(--ink-2);
    text-decoration: none;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .rail-item:hover {
    background: var(--surface-subtle);
    color: var(--ink);
    text-decoration: none;
  }

  .rail-item.is-active {
    background: var(--blue-wash);
    color: var(--blue-pencil);
  }

  .rail-label {
    flex: 1;
  }

  .due-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 18px;
    padding: 0 6px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
    background: var(--blue-pencil);
    color: #ffffff;
  }

  @media (prefers-color-scheme: dark) {
    .due-badge {
      color: #0e111a;
    }
  }

  .main-area {
    flex: 1;
    min-width: 0;
    margin-left: var(--rail-width);
  }

  .bottom-tabs {
    display: none;
  }

  @media (max-width: 719px) {
    .side-rail {
      display: none;
    }

    .main-area {
      margin-left: 0;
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
      background: color-mix(in srgb, var(--surface) 94%, transparent);
      backdrop-filter: blur(8px);
      border-top: 1px solid var(--rule);
      display: grid;
      grid-template-columns: repeat(4, 1fr);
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
      color: var(--blue-pencil);
    }

    .tab-icon-wrap {
      position: relative;
      display: inline-flex;
    }

    .tab-badge {
      position: absolute;
      top: -4px;
      right: -10px;
      min-width: 16px;
      height: 15px;
      padding: 0 4px;
      border-radius: 99px;
      font-size: 10px;
      font-weight: 600;
      line-height: 15px;
      text-align: center;
      background: var(--blue-pencil);
      color: #ffffff;
    }

    @media (prefers-color-scheme: dark) {
      .tab-badge {
        color: #0e111a;
      }
    }
  }
</style>

<script lang="ts">
  // Test-only harness (not imported by production code). Mounts the REAL ReadingHomeView with
  // App-like route commits and the real IceHost, so navigation/action receipts are verified
  // against the real tab/panel DOM without remounting the view on tab changes.
  import { flushSync, onMount, untrack } from 'svelte';
  import IceHost from './IceHost.svelte';
  import ReadingHomeView from '../../../views/ReadingHomeView.svelte';
  import { normalizeHashTarget } from '../../navigation';
  import { appRouteToHash, parseAppHash, type AppRoute } from './routes';
  import type { ResolvedIceNavigation } from './effectQueue';
  import type { IceHostStepState } from './types';
  import type { IceUiEffect, IceUiReceipt } from '../../../lib';
  import type { BookshelfClient } from '../../reading/bookshelfClient';

  interface Props {
    initialRoute: AppRoute;
    bookshelfClient?: BookshelfClient;
    keyboard?: boolean;
    onNavigateSpy?: (hashPath: string) => void;
    onBeforeNavigateSpy?: (navigation: ResolvedIceNavigation) => void;
    onStepSpy?: (state: IceHostStepState) => void;
    onHandlerSpy?: (
      handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null
    ) => void;
  }

  let {
    initialRoute,
    bookshelfClient,
    keyboard = true,
    onNavigateSpy,
    onBeforeNavigateSpy,
    onStepSpy,
    onHandlerSpy
  }: Props = $props();

  let route = $state<AppRoute>(untrack(() => initialRoute));
  let routeCommits = $state(0);

  function commitRoute(next: AppRoute) {
    // Mirrors App.commitRoute: only the route (and thus `initialTab`) updates; ReadingHomeView
    // itself follows prop/hash changes without being remounted.
    route = next;
    routeCommits += 1;
  }

  function syncFromLocation() {
    const raw = window.location.hash || '#/';
    commitRoute(parseAppHash(raw));
  }

  onMount(() => {
    const onHashChange = () => {
      flushSync(() => syncFromLocation());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  });

  async function onNavigate(hashPath: string) {
    onNavigateSpy?.(hashPath);
    const targetHash = normalizeHashTarget(hashPath);
    const next = parseAppHash(targetHash);
    if (window.location.hash === targetHash) {
      flushSync(() => commitRoute(next));
    } else {
      // App relies on the browser hashchange event; update the URL and dispatch it
      // deterministically in happy-dom so both App's route commit and ReadingHomeView's own
      // hashchange listener run.
      history.replaceState(null, '', targetHash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  }

  function handleTabChange(tab: 'daily' | 'shelf' | 'discover' | 'import') {
    if (route.name !== 'reading') return;
    const next: AppRoute = { name: 'reading', ...(tab === 'daily' ? {} : { tab }) };
    const targetHash = `#${appRouteToHash(next)}`;
    if (window.location.hash !== targetHash) {
      history.replaceState(null, '', targetHash);
    }
    flushSync(() => {
      route = next;
      routeCommits += 1;
    });
  }
</script>

<div
  class="main-area"
  data-real-reading-main
  data-route={route.name}
  data-route-tab={route.name === 'reading' ? (route.tab ?? 'daily') : ''}
  data-route-commits={routeCommits}
>
  {#if route.name === 'reading'}
    <ReadingHomeView
      initialTab={route.tab}
      onOpenArticle={() => {}}
      onGoReview={() => {}}
      onGoSettings={() => {}}
      onNavigate={(hash: string) => {
        history.replaceState(null, '', normalizeHashTarget(hash));
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }}
      onTabChange={handleTabChange}
      {bookshelfClient}
    />
  {:else if route.name === 'english'}
    <h1>英语训练</h1>
    <textarea aria-label="告诉 Coach 你想练什么">draft</textarea>
  {:else}
    <h1>页面</h1>
  {/if}
</div>

<IceHost
  {route}
  {keyboard}
  onNavigate={onNavigate}
  onBeforeNavigate={onBeforeNavigateSpy}
  onStepChange={onStepSpy}
  onUiHandlerReady={onHandlerSpy}
/>

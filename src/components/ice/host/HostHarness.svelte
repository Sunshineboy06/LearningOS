<script lang="ts">
  // Test-only harness (not imported by production code). Simulates App's route commit and the
  // minimal reading/coach DOM the host interacts with.
  import { flushSync, untrack } from 'svelte';
  import IceEntry from './IceEntry.svelte';
  let host = $state<ReturnType<typeof IceHost>>();
  import IceHost from './IceHost.svelte';
  import { parseAppHash, type AppRoute } from './routes';
  import type { ResolvedIceNavigation } from './effectQueue';
  import type { IceHostStepState } from './types';
  import type { IceUiEffect, IceUiReceipt } from '../../../lib';
  import type { IcePageAction } from './types';

  interface Props {
    initialRoute: AppRoute;
    actions?: Record<string, IcePageAction>;
    pending?: string;
    navigateDelayMs?: number;
    ignoreNavigation?: boolean;
    hideEntry?: boolean;
    keyboard?: boolean;
    loadPanel?: () => Promise<{ default: typeof import('../../CompanionPanel.svelte')['default'] }>;
    onNavigateSpy?: (hashPath: string) => void;
    onBeforeNavigateSpy?: (navigation: ResolvedIceNavigation) => void;
    onStepSpy?: (state: IceHostStepState) => void;
    onHandlerSpy?: (
      handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null
    ) => void;
  }

  let {
    initialRoute,
    actions,
    pending,
    navigateDelayMs = 0,
    ignoreNavigation = false,
    hideEntry = false,
    keyboard = true,
    loadPanel,
    onNavigateSpy,
    onBeforeNavigateSpy,
    onStepSpy,
    onHandlerSpy
  }: Props = $props();

  let route = $state<AppRoute>(untrack(() => initialRoute));
  let readingTab = $state<'daily' | 'shelf' | 'discover' | 'import'>(
    untrack(() => (initialRoute.name === 'reading' && initialRoute.tab ? initialRoute.tab : 'daily'))
  );
  let routeChanges = $state(0);

  async function onNavigate(hashPath: string) {
    onNavigateSpy?.(hashPath);
    if (navigateDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, navigateDelayMs));
    if (ignoreNavigation) return;
    const next = parseAppHash(`#${hashPath}`);
    flushSync(() => {
      route = next;
      // Deliberately do NOT sync readingTab here: a route commit alone is not proof that the
      // real ReadingHomeView switched tabs, so receipts must verify the live DOM.
      routeChanges += 1;
    });
  }

  function selectReadingTab(tab: 'daily' | 'shelf' | 'discover' | 'import') {
    flushSync(() => {
      readingTab = tab;
      route = { name: 'reading', ...(tab === 'daily' ? {} : { tab }) };
    });
  }
</script>

<div
  class="main-area"
  data-test-main
  data-route={route.name}
  data-route-tab={route.name === 'reading' ? readingTab : ''}
  data-route-changes={routeChanges}
>
  {#if route.name === 'reading'}
    <h1>阅读</h1>
    <div role="tablist" aria-label="阅读空间分区">
      <button
        type="button"
        role="tab"
        data-tab="daily"
        aria-selected={readingTab === 'daily'}
        onclick={() => selectReadingTab('daily')}
      >
        今日推送
      </button>
      <button
        type="button"
        role="tab"
        data-tab="shelf"
        aria-selected={readingTab === 'shelf'}
        onclick={() => selectReadingTab('shelf')}
      >
        书架
      </button>
      <button
        type="button"
        role="tab"
        data-tab="discover"
        aria-selected={readingTab === 'discover'}
        onclick={() => selectReadingTab('discover')}
      >
        发现
      </button>
      <button
        type="button"
        role="tab"
        data-tab="import"
        aria-selected={readingTab === 'import'}
        onclick={() => selectReadingTab('import')}
      >
        导入
      </button>
    </div>
    {#if readingTab === 'daily'}
      <section data-panel="daily"><h2>今日推送</h2></section>
    {:else if readingTab === 'shelf'}
      <section data-panel="shelf"><h2>我的书架</h2></section>
    {:else if readingTab === 'discover'}
      <section data-panel="discover"><h2>发现</h2></section>
    {:else}
      <section data-panel="import"><h2>导入资料</h2></section>
    {/if}
  {:else if route.name === 'english'}
    <h1>英语训练</h1>
    <textarea aria-label="告诉 Coach 你想练什么">draft</textarea>
  {:else if route.name === 'lesson'}
    <h1>第三讲</h1>
    <div data-ice-item>极限的定义</div>
  {:else if route.name === 'space-detail'}
    <h1>高等数学</h1>
  {:else if route.name === 'read'}
    <div
      class="reader-page"
      data-ice-article-title="高等数学"
      data-ice-page="3"
      data-ice-page-count="12"
    >
      <h1 class="article-title">高等数学</h1>
      <p>极限的定义</p>
    </div>
  {:else}
    <h1>页面</h1>
  {/if}
</div>

{#if !hideEntry && route.name !== 'english'}<nav><IceEntry {host} /></nav>{/if}
<IceHost bind:this={host}
  {route}
  {actions}
  {pending}
  {keyboard}
  {loadPanel}
  onNavigate={onNavigate}
  onBeforeNavigate={onBeforeNavigateSpy}
  onStepChange={onStepSpy}
  onUiHandlerReady={onHandlerSpy}
/>

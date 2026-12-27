<script lang="ts">
  import { onMount } from 'svelte';
  import { onArticlesChanged, openReadingBrowser, type BookshelfDaily, type BookshelfItem } from '../../lib/light';
  import Icon from '../Icon.svelte';
  import { realBookshelfClient, type BookshelfClient } from './bookshelfClient';

  interface Props {
    onNavigate: (hash: string) => void;
    onOpenArticle?: (id: string, page?: number) => void;
    onOpenBrowser?: (item: BookshelfItem) => void | Promise<void>;
    client?: Pick<BookshelfClient, 'getDaily' | 'refresh'>;
    autoCheck?: boolean;
    starting?: boolean;
    primaryTaken?: boolean;
  }

  let {
    onNavigate,
    onOpenArticle,
    onOpenBrowser,
    client = realBookshelfClient,
    autoCheck = true,
    starting = false, primaryTaken = false
  }: Props = $props();

  let daily = $state<BookshelfDaily | null>(null);
  let loading = $state(true);
  let loadError = $state('');
  let browserError = $state('');
  let disposed = false;

  let firstItem = $derived(daily?.items[0] ?? null);
  let enabled = $derived(daily?.enabled ?? false);
  let itemCount = $derived(daily?.items.length ?? 0);
  let expiredReadCount = $derived(daily?.expiredRead?.length ?? 0);

  async function loadDaily() {
    try {
      const next = await client.getDaily();
      if (disposed) return;
      daily = next;
      loadError = '';
    } catch (err) {
      if (disposed) return;
      loadError = err instanceof Error ? err.message : '读取今日推送失败';
    } finally {
      if (!disposed) loading = false;
    }
  }

  async function openFirstInBrowser() {
    if (!firstItem) return;
    browserError = '';
    try {
      if (onOpenBrowser) await onOpenBrowser(firstItem);
      else await openReadingBrowser(firstItem.url, firstItem.title);
    } catch (err) {
      if (!disposed) browserError = err instanceof Error ? err.message : '打开浏览器窗口失败';
    }
  }

  onMount(() => {
    const unsub = onArticlesChanged(() => {
      if (!disposed) void loadDaily();
    });
    void (async () => {
      await loadDaily();
      if (!disposed && autoCheck && daily?.enabled) {
        try {
          const next = await client.refresh();
          if (!disposed && next) daily = next;
        } catch {
          // A failed automatic check is surfaced on the reading page; keep Today usable.
        }
      }
    })();
    return () => {
      disposed = true;
      unsub();
    };
  });
</script>

<section class="today-reading tile-card" aria-labelledby="today-reading-title">
  <div class="tr-main">
    <div class="tr-copy">
      <div class="tr-title-row">
        <h2 id="today-reading-title">今日推送 · 独立阅读</h2>
        <span class="tr-badge" class:is-on={enabled}>{enabled ? '已开启' : '未开启'}</span>
      </div>
      <p class="tr-desc" role="status">
        {#if loading}
          正在读取今日推送…
        {:else if loadError}
          暂时无法读取今日推送；仍可打开阅读空间查看书架与已存文章。
        {:else if enabled}
          {#if itemCount > 0}
            今天有 {itemCount} 篇推送，已保存到本机，离线可读。
          {:else}
            每日推送已开启，今天还没有推送内容。
          {/if}
        {:else}
          每日推送未开启；开启后每天首次进入阅读时抓取一次。也可以在阅读整理书籍、PDF 与文章，英语阅读材料在阅读的「英语资料」文件夹里。
        {/if}
      </p>
      {#if browserError}
        <p class="tr-desc" role="alert">{browserError}</p>
      {/if}
      {#if expiredReadCount > 0}
        <p class="tr-latest tr-cleanup-hint" role="status">
          有 {expiredReadCount} 篇读过的过期推送待确认删除（最多保留 7 天）。
        </p>
      {/if}
      {#if firstItem}
        <p class="tr-latest">最新：{firstItem.title} · {firstItem.source}</p>
      {/if}
    </div>
    <div class="tr-actions">
      {#if expiredReadCount > 0}
        <button
          type="button"
          class="btn btn-sm tr-cleanup"
          onclick={() => onNavigate('/reading?tab=daily')}
        >
          确认过期推送（{expiredReadCount}）
        </button>
      {/if}
      {#if enabled}
        {#if firstItem}
          <button
            type="button"
            class="btn btn-sm tr-start"
            class:btn-primary={!primaryTaken}
            onclick={() => void openFirstInBrowser()}
          >
            <Icon name="external" size={13} />浏览器打开
          </button>
          {#if onOpenArticle}
            <button
              type="button"
              class="btn btn-sm tr-reader"
              onclick={() => onOpenArticle?.(firstItem!.articleId)}
            >
              <Icon name="eye" size={13} />精读
            </button>
          {/if}
        {/if}
        <button
          type="button"
          class="btn btn-sm tr-open-daily"
          onclick={() => onNavigate('/reading?tab=daily')}
        >
          今日推送
        </button>
      {:else if !loading && !loadError}
        <button
          type="button"
          class="btn btn-sm tr-enable"
          class:btn-primary={!primaryTaken}
          onclick={() => onNavigate('/reading?tab=daily')}
        >
          去开启
        </button>
      {:else if loadError}
        <button
          type="button"
          class="btn btn-sm tr-open-daily"
          onclick={() => onNavigate('/reading?tab=daily')}
        >
          今日推送
        </button>
      {/if}
    </div>
  </div>

  {#if !starting}
  <div class="tr-import">
    <div class="tr-import-copy">
      <strong>添加资料</strong>
      <span>粘贴正文、导入文件或网页链接，放进阅读空间；课程资料仍放在课程里。</span>
    </div>
    <button
      type="button"
      class="btn btn-sm tr-add-import"
      onclick={() => onNavigate('/reading?tab=import')}
    >
      <Icon name="upload" size={14} />添加资料 / 导入
    </button>
  </div>
  {/if}
</section>

<style>
  .today-reading {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .tr-main {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .tr-copy {
    min-width: 0;
    flex: 1 1 280px;
  }

  .tr-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .tr-title-row h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
  }

  .tr-badge {
    font-size: 11px;
    font-weight: 650;
    padding: 1px 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    color: var(--ink-2);
    background: var(--paper-2);
  }

  .tr-badge.is-on {
    color: var(--green-800);
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
  }

  .tr-desc {
    margin: 5px 0 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .tr-latest {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 1;
    line-clamp: 1;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .tr-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .tr-import {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 12px;
    border-top: 1px dashed var(--rule);
  }

  .tr-import-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 260px;
  }

  .tr-import-copy strong {
    font-size: 13.5px;
    color: var(--ink);
  }

  .tr-import-copy span {
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  @media (max-width: 600px) {
    .tr-actions {
      width: 100%;
    }
  }
</style>

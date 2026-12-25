<script lang="ts">
  import { ENGLISH_PUSH_PRESETS, type BookshelfItem } from '../../lib';
  import Icon from '../Icon.svelte';
  import SpotlightCard from '../motion/SpotlightCard.svelte';

  interface Props {
    item: BookshelfItem;
    saved: boolean;
    onStart: (item: BookshelfItem) => void;
    onOpenBrowser: (item: BookshelfItem) => void;
    onToggleSave: (item: BookshelfItem) => void;
    onDismiss: (item: BookshelfItem) => void;
  }

  let { item, saved, onStart, onOpenBrowser, onToggleSave, onDismiss }: Props = $props();

  let titleId = $derived(`push-title-${item.articleId}`);
</script>

<SpotlightCard label={`今日推送：${item.title}`} class="push-spotlight">
<article class="push-card" aria-labelledby={titleId}>
  <div class="push-top">
    <span class="push-source">{item.source || '今日推送'}</span>
    {#if item.examDirection}
      <span class="push-direction">{ENGLISH_PUSH_PRESETS[item.examDirection].label}</span>
    {/if}
    {#if item.author}<span class="push-author">{item.author}</span>{/if}
    <span class="push-minutes">约 {item.minutes} 分钟</span>
  </div>

  <h3 class="push-title" id={titleId}>{item.title}</h3>
  {#if item.summary}
    <p class="push-summary">{item.summary}</p>
  {/if}

  <div class="push-foot">
    <button
      type="button"
      class="push-origin"
      onclick={() => onOpenBrowser(item)}
      aria-label={`在浏览器窗口查看《${item.title}》原文`}
    >
      <Icon name="external" size={13} />原文
    </button>
    <span class="push-saved-hint">已保存到本机，可离线精读</span>
    <div class="push-actions">
      <button
        type="button"
        class="btn btn-sm push-save"
        class:is-saved={saved}
        aria-pressed={saved}
        aria-label={saved ? `取消保存《${item.title}》` : `保存《${item.title}》`}
        onclick={() => onToggleSave(item)}
      >
        <Icon name={saved ? 'bookmark-filled' : 'bookmark'} size={14} />
        {saved ? '已保存' : '保存'}
      </button>
      <button
        type="button"
        class="btn btn-sm push-reader"
        aria-label={`在应用内精读《${item.title}》`}
        onclick={() => onStart(item)}
      >
        <Icon name="eye" size={13} />精读
      </button>
      <button
        type="button"
        class="btn btn-sm btn-primary push-start"
        aria-label={`用浏览器窗口打开《${item.title}》`}
        onclick={() => onOpenBrowser(item)}
      >
        <Icon name="external" size={13} />浏览器打开
      </button>
      <button
        type="button"
        class="btn btn-sm btn-ghost push-dismiss"
        aria-label={`对《${item.title}》不感兴趣`}
        onclick={() => onDismiss(item)}
      >
        不感兴趣
      </button>
    </div>
  </div>
</article>
</SpotlightCard>

<style>
  :global(.push-spotlight) {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    width: 100%;
    border-radius: var(--radius-card, 12px);
  }

  :global(.push-spotlight > .motion-spotlight-content) {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    border-radius: var(--radius-card, 12px);
  }

  .push-card {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 8px;
    min-width: 0;
    padding: 18px 20px;
    border-radius: var(--radius-card, 12px);
    border: 1px solid var(--glass-edge);
    background: var(--glass-fill);
    color: var(--ink);
  }

  .push-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 12px;
    color: var(--ink-2);
  }

  .push-source {
    font-weight: 650;
    color: var(--green-700);
  }

  .push-direction {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-2);
    white-space: nowrap;
  }

  .push-author {
    overflow-wrap: anywhere;
  }

  .push-minutes {
    margin-left: auto;
    white-space: nowrap;
    color: var(--ink-3);
  }

  .push-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    line-height: 1.4;
    font-weight: 700;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .push-summary {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink-2);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .push-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-top: 2px;
    padding-top: 10px;
    border-top: 1px dashed var(--rule);
  }

  .push-origin {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: none;
    font-size: 12px;
    color: var(--ink-2);
    text-decoration: none;
    cursor: pointer;
  }

  .push-origin:hover {
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .push-saved-hint {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .push-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-left: auto;
  }

  .push-save.is-saved {
    color: var(--green-800);
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
  }

  @media (max-width: 560px) {
    .push-card {
      padding: 14px;
    }

    .push-minutes {
      margin-left: 0;
    }

    .push-actions {
      width: 100%;
      margin-left: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .push-origin {
      transition: none;
    }
  }
</style>

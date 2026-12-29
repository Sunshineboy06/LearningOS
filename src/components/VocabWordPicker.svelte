<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import VocabMetaBadges from './VocabMetaBadges.svelte';
  import { cleanMeaning, phoneticText, shapeEntry } from './english/dictionary/senses';
  import {
    getVocabBookWords,
    listSavedWords,
    speakWord,
    ttsSupported,
    type SavedWord,
    type VocabBookStatus,
    type VocabBookWord,
    type VocabBookWordStatus
  } from '../lib';

  interface Props {
    book: VocabBookStatus;
    onStart: (words: VocabBookWord[], kinds: Record<string, 'new' | 'review'>) => void;
    onClose: () => void;
  }

  let { book, onStart, onClose }: Props = $props();

  const PAGE_SIZE = 40;
  const STATUS_OPTIONS: { value: VocabBookWordStatus; label: string }[] = [
    { value: 'unlearned', label: '未背' },
    { value: 'all', label: '全部' },
    { value: 'learned', label: '已背' }
  ];

  let query = $state('');
  let status = $state<VocabBookWordStatus>('unlearned');
  let items = $state<VocabBookWord[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let loadingMore = $state(false);
  let error = $state('');
  let selected = $state<Map<string, VocabBookWord>>(new Map());
  let savedKeys = $state<Set<string>>(new Set());
  let searchEl = $state<HTMLInputElement | null>(null);
  let requestSeq = 0;

  let selectedCount = $derived(selected.size);
  let hasMore = $derived(items.length < total);

  onMount(() => {
    void loadSavedKeys();
    void load(true);
    queueMicrotask(() => searchEl?.focus());
  });

  async function loadSavedKeys() {
    try {
      const list = (await listSavedWords()) as SavedWord[];
      savedKeys = new Set(
        (Array.isArray(list) ? list : []).map((item) => item.word.toLowerCase())
      );
    } catch {
      savedKeys = new Set();
    }
  }

  async function load(reset: boolean) {
    const seq = ++requestSeq;
    if (reset) {
      loading = true;
      loadingMore = false;
    } else {
      loadingMore = true;
    }
    error = '';
    try {
      const page = await getVocabBookWords(book.id, {
        query: query.trim(),
        status,
        offset: reset ? 0 : items.length,
        limit: PAGE_SIZE
      });
      if (seq !== requestSeq) return;
      items = reset ? page.items : [...items, ...page.items];
      total = page.total;
    } catch (err) {
      if (seq !== requestSeq) return;
      error = err instanceof Error && err.message ? err.message : '读取词表失败，请重试。';
    } finally {
      if (seq === requestSeq) {
        loading = false;
        loadingMore = false;
      }
    }
  }

  function setStatus(next: VocabBookWordStatus) {
    if (status === next) return;
    status = next;
    void load(true);
  }

  function onQueryInput(event: Event) {
    query = (event.currentTarget as HTMLInputElement).value;
    void load(true);
  }

  function clearQuery() {
    if (!query) return;
    query = '';
    void load(true);
  }

  function kindOf(word: string): 'new' | 'review' {
    return savedKeys.has(word.toLowerCase()) ? 'review' : 'new';
  }

  function summaryOf(item: VocabBookWord): string {
    const shape = shapeEntry(item.entry);
    const parts = shape.common.length
      ? shape.common.map((group) => `${group.pos ? `${group.pos} ` : ''}${group.meanings.join('；')}`)
      : shape.domain.map((sense) => sense.meaning);
    return cleanMeaning(parts.join('；')) || '暂无释义';
  }

  function toggleItem(item: VocabBookWord) {
    const key = item.word.toLowerCase();
    const next = new Map(selected);
    if (next.has(key)) next.delete(key);
    else next.set(key, item);
    selected = next;
  }

  function selectLoaded() {
    const next = new Map(selected);
    for (const item of items) {
      const key = item.word.toLowerCase();
      if (!next.has(key)) next.set(key, item);
    }
    selected = next;
  }

  function clearSelection() {
    selected = new Map();
  }

  function startStudy() {
    if (selected.size === 0) return;
    const words = [...selected.values()];
    const kinds = Object.fromEntries(
      words.map((item) => [item.word.toLowerCase(), kindOf(item.word)])
    );
    onStart(words, kinds);
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  }}
/>

<div
  class="picker-backdrop"
  role="presentation"
  onclick={(event) => {
    if (event.currentTarget === event.target) onClose();
  }}
>
  <div
    class="picker-dialog tile-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="vocab-picker-title"
    data-vocab-picker="true"
  >
    <header class="picker-head">
      <div class="picker-title-wrap">
        <h2 id="vocab-picker-title" class="picker-title">快速选词</h2>
        <p class="picker-sub">《{book.title}》· 共 {book.wordCount} 词</p>
      </div>
      <button type="button" class="picker-close" aria-label="关闭选词" onclick={onClose}>
        <Icon name="close" size={18} />
      </button>
    </header>

    <div class="picker-search-row">
      <label class="picker-search">
        <Icon name="search" size={16} />
        <input
          bind:this={searchEl}
          type="search"
          placeholder="搜索单词或例句"
          value={query}
          oninput={onQueryInput}
          aria-label="搜索词书里的单词"
        />
        {#if query}
          <button type="button" class="picker-search-clear" aria-label="清空搜索" onclick={clearQuery}>
            ×
          </button>
        {/if}
      </label>
    </div>

    <div class="picker-filters" role="group" aria-label="按背诵状态筛选">
      {#each STATUS_OPTIONS as option (option.value)}
        <button
          type="button"
          class="picker-filter"
          class:is-active={status === option.value}
          aria-pressed={status === option.value}
          data-picker-status={option.value}
          onclick={() => setStatus(option.value)}
        >{option.label}</button>
      {/each}
      <span class="picker-total">{total} 词</span>
    </div>

    {#if error}
      <p class="picker-error alert alert-error" role="alert">{error}</p>
    {/if}

    <div class="picker-body">
      {#if loading && items.length === 0}
        <p class="picker-state" role="status">正在读取词表…</p>
      {:else if items.length === 0}
        <p class="picker-state">
          {query ? `没有找到包含“${query}”的单词` : '这个筛选下没有单词'}
        </p>
      {:else}
        <div class="picker-list">
          {#each items as item (item.word)}
            {@const key = item.word.toLowerCase()}
            {@const checked = selected.has(key)}
            <div class="picker-row" class:is-selected={checked}>
              <button
                type="button"
                class="picker-pick"
                aria-pressed={checked}
                data-picker-word={item.word}
                onclick={() => toggleItem(item)}
              >
                <span class="picker-check" aria-hidden="true">
                  {#if checked}<Icon name="check" size={14} />{/if}
                </span>
                <span class="picker-row-main">
                  <span class="picker-word-line">
                    <span class="picker-word" lang="en">{item.word}</span>
                    {#if item.entry.phonetic}
                      <span class="picker-ipa" lang="en">{phoneticText(item.entry.phonetic)}</span>
                    {/if}
                    <span class="picker-status" class:is-review={kindOf(item.word) === 'review'}>
                      {kindOf(item.word) === 'review' ? '已学' : '新词'}
                    </span>
                  </span>
                  <span class="picker-meaning">{summaryOf(item)}</span>
                  {#if item.meta}
                    <span class="picker-badges"><VocabMetaBadges meta={item.meta} /></span>
                  {/if}
                </span>
              </button>
              {#if ttsSupported()}
                <button
                  type="button"
                  class="picker-speak"
                  data-picker-speak={item.word}
                  aria-label={`朗读 ${item.word}`}
                  onclick={(event) => {
                    event.stopPropagation();
                    speakWord(item.word);
                  }}
                >
                  <Icon name="volume" size={16} />
                </button>
              {/if}
            </div>
          {/each}
        </div>
        {#if hasMore}
          <button
            type="button"
            class="picker-more btn btn-sm"
            disabled={loadingMore}
            onclick={() => void load(false)}
          >
            {loadingMore ? '加载中…' : `加载更多（还有 ${Math.max(0, total - items.length)} 词）`}
          </button>
        {/if}
      {/if}
    </div>

    <footer class="picker-footer">
      <span class="picker-selected-count" role="status">已选 {selectedCount} 词</span>
      <div class="picker-actions">
        <button type="button" class="btn btn-sm" disabled={items.length === 0} onclick={selectLoaded}>
          全选已加载（{items.length}）
        </button>
        <button type="button" class="btn btn-sm" disabled={selectedCount === 0} onclick={clearSelection}>
          清空选择
        </button>
        <button
          type="button"
          class="btn btn-sm btn-primary"
          disabled={selectedCount === 0}
          data-action="start-picked"
          onclick={startStudy}
        >
          开始背这 {selectedCount} 词
        </button>
      </div>
    </footer>
  </div>
</div>

<style>
  .picker-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1300;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: color-mix(in srgb, var(--ink) 32%, transparent);
    backdrop-filter: blur(6px);
  }

  .picker-dialog {
    width: min(680px, 100%);
    max-height: min(760px, calc(100dvh - 48px));
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 20px 22px;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 18px;
    box-shadow: var(--shadow-card);
  }

  .picker-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .picker-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .picker-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    color: var(--ink);
  }

  .picker-sub {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .picker-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
    cursor: pointer;
  }

  .picker-close:hover {
    color: var(--ink);
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
  }

  .picker-search-row {
    display: flex;
  }

  .picker-search {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper);
    color: var(--ink-3);
  }

  .picker-search:focus-within {
    border-color: color-mix(in srgb, var(--accent) 50%, var(--rule));
    outline: 2px solid color-mix(in srgb, var(--accent) 25%, transparent);
    outline-offset: 1px;
  }

  .picker-search input {
    flex: 1 1 auto;
    min-width: 0;
    padding: 9px 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 13.5px;
  }

  .picker-search input::-webkit-search-cancel-button {
    display: none;
  }

  .picker-search-clear {
    border: 0;
    background: transparent;
    color: var(--ink-3);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
  }

  .picker-filters {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .picker-filter {
    padding: 5px 12px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
  }

  .picker-filter.is-active {
    border-color: color-mix(in srgb, var(--green-700) 42%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
    font-weight: 600;
  }

  .picker-total {
    margin-left: auto;
    font-size: 12px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .picker-error {
    margin: 0;
  }

  .picker-body {
    flex: 1 1 auto;
    min-height: 180px;
    max-height: 46dvh;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 4px;
  }

  .picker-state {
    margin: 24px 0;
    text-align: center;
    font-size: 13px;
    color: var(--ink-3);
  }

  .picker-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .picker-row {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper);
  }

  .picker-row.is-selected {
    border-color: color-mix(in srgb, var(--green-700) 42%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 55%, var(--paper));
  }

  .picker-pick {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 10px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .picker-check {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    margin-top: 1px;
    border: 1px solid var(--rule);
    border-radius: 5px;
    background: var(--card);
    color: var(--green-800);
  }

  .picker-row.is-selected .picker-check {
    border-color: var(--green-700);
  }

  .picker-row-main {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .picker-word-line {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
  }

  .picker-word {
    font-family: var(--font-display);
    font-weight: 600;
    color: var(--ink);
  }

  .picker-ipa {
    font-size: 12px;
    color: var(--ink-3);
  }

  .picker-status {
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 11px;
    font-weight: 600;
  }

  .picker-status.is-review {
    background: var(--paper-2);
    color: var(--ink-3);
  }

  .picker-meaning {
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink-2);
  }

  .picker-badges {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .picker-speak {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    margin: 6px 6px 0 0;
    border: 0;
    border-radius: 99px;
    background: transparent;
    color: var(--ink-3);
    cursor: pointer;
  }

  .picker-speak:hover {
    background: var(--paper-2);
    color: var(--green-800);
  }

  .picker-more {
    align-self: center;
  }

  .picker-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
  }

  .picker-selected-count {
    font-size: 12.5px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .picker-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  @media (max-width: 600px) {
    .picker-backdrop {
      padding: 12px;
    }

    .picker-dialog {
      padding: 16px;
    }
  }
</style>

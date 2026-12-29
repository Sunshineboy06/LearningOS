<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from '../../../components/Icon.svelte';
  import {
    getVocabBookWords,
    listSavedWords,
    type SavedWord,
    type VocabBookStatus,
    type VocabBookWord,
    type VocabBookWordStatus
  } from '../../../lib';
  import { androidBridge } from '../../bridge';
  import {
    cardFromBookWord,
    phoneticText,
    summaryText,
    vocabMetaBadges,
    type VocabDeckCard
  } from './mobileVocabStudy';

  interface Props {
    book: VocabBookStatus | null;
    mode: 'card' | 'list';
    onStart: (cards: VocabDeckCard[]) => void;
    onClose: () => void;
    onSpeak?: (word: string) => void;
  }

  let { book, mode, onStart, onClose, onSpeak }: Props = $props();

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
  let selected = $state<Map<string, VocabDeckCard>>(new Map());
  let savedKeys = $state<Set<string>>(new Set());
  let savedLoaded = false;
  let requestSeq = 0;

  let selectedCount = $derived(selected.size);
  let hasMore = $derived(items.length < total);

  $effect(() => {
    const id = book?.id ?? '';
    void id;
    untrack(() => {
      query = '';
      status = 'unlearned';
      items = [];
      total = 0;
      error = '';
      selected = new Map();
      void loadSavedKeys();
      void load(true);
    });
  });

  async function loadSavedKeys() {
    try {
      const list = (await listSavedWords()) as SavedWord[];
      savedKeys = new Set((Array.isArray(list) ? list : []).map((item) => item.word.toLowerCase()));
    } catch {
      savedKeys = new Set();
    } finally {
      savedLoaded = true;
    }
  }

  async function load(reset: boolean) {
    const currentBook = book;
    if (!currentBook) {
      items = [];
      total = 0;
      loading = false;
      return;
    }
    const seq = ++requestSeq;
    if (reset) {
      loading = true;
      loadingMore = false;
    } else {
      loadingMore = true;
    }
    error = '';
    try {
      const page = await getVocabBookWords(currentBook.id, {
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
    androidBridge.haptic('selection');
    void load(true);
  }

  function onQueryInput(event: Event) {
    query = (event.currentTarget as HTMLInputElement).value;
    void load(true);
  }

  function clearQuery() {
    if (!query) return;
    query = '';
    androidBridge.haptic('selection');
    void load(true);
  }

  function kindOf(word: string): 'new' | 'review' {
    return savedLoaded && savedKeys.has(word.toLowerCase()) ? 'review' : 'new';
  }

  function toggleItem(item: VocabBookWord) {
    const key = item.word.toLowerCase();
    const next = new Map(selected);
    if (next.has(key)) next.delete(key);
    else next.set(key, cardFromBookWord(item, kindOf(item.word)));
    selected = next;
    androidBridge.haptic('selection');
  }

  function selectLoaded() {
    const next = new Map(selected);
    for (const item of items) {
      const key = item.word.toLowerCase();
      if (!next.has(key)) next.set(key, cardFromBookWord(item, kindOf(item.word)));
    }
    selected = next;
    androidBridge.haptic('tap');
  }

  function clearSelection() {
    selected = new Map();
    androidBridge.haptic('selection');
  }

  function startStudy() {
    if (selected.size === 0) return;
    const cards = [...selected.values()];
    androidBridge.haptic('tap');
    onStart(cards);
  }

  function close() {
    androidBridge.haptic('selection');
    onClose();
  }

  function speakWord(item: VocabBookWord, event: MouseEvent) {
    event.stopPropagation();
    androidBridge.haptic('selection');
    onSpeak?.(item.word);
  }
</script>

<section class="m-picker" aria-label="快速选词" data-vocab-picker="true">
  <header class="m-picker-head">
    <button type="button" class="m-picker-back m-pressable" aria-label="返回背词" onclick={close}>
      <span class="m-picker-back-icon" aria-hidden="true"><Icon name="back" size={16} /></span>
    </button>
    <div class="m-picker-title-wrap">
      <h2 class="m-picker-title">快速选词</h2>
      <p class="m-picker-sub">{book ? `《${book.title}》· 共 ${book.wordCount} 词` : '尚未选择词书'}</p>
    </div>
  </header>

  {#if !book}
    <div class="m-picker-empty m-card">
      <p>请先选择一本词书，再挑词背诵。</p>
      <button type="button" class="m-picker-primary" onclick={close}>去选词书</button>
    </div>
  {:else}
    <div class="m-picker-search-row">
      <label class="m-picker-search">
        <span class="m-picker-search-icon" aria-hidden="true"><Icon name="search" size={16} /></span>
        <input
          type="search"
          inputmode="search"
          placeholder="搜索单词或例句"
          value={query}
          oninput={onQueryInput}
          aria-label="搜索词书里的单词"
        />
        {#if query}
          <button type="button" class="m-picker-clear" aria-label="清空搜索" onclick={clearQuery}>×</button>
        {/if}
      </label>
    </div>

    <div class="m-picker-filters" role="group" aria-label="按背诵状态筛选">
      {#each STATUS_OPTIONS as option (option.value)}
        <button
          type="button"
          class="m-picker-filter"
          class:is-active={status === option.value}
          aria-pressed={status === option.value}
          data-picker-status={option.value}
          onclick={() => setStatus(option.value)}
        >{option.label}</button>
      {/each}
      <span class="m-picker-total">{total} 词</span>
    </div>

    {#if error}
      <p class="m-picker-error" role="alert">{error}</p>
    {/if}

    {#if loading && items.length === 0}
      <div class="m-picker-loading m-card" role="status">正在读取词表…</div>
    {:else if items.length === 0}
      <div class="m-picker-empty m-card">
        <p>{query ? `没有找到包含“${query}”的单词` : '这个筛选下没有单词'}</p>
      </div>
    {:else}
      <div class="m-picker-list">
        {#each items as item (item.word)}
          {@const key = item.word.toLowerCase()}
          {@const checked = selected.has(key)}
          {@const badges = vocabMetaBadges(item.meta)}
          <div class="m-picker-row" class:is-selected={checked}>
            <button
              type="button"
              class="m-picker-pick m-pressable"
              aria-pressed={checked}
              data-picker-word={item.word}
              onclick={() => toggleItem(item)}
            >
              <span class="m-picker-check" aria-hidden="true">
                {#if checked}<Icon name="check" size={14} />{/if}
              </span>
              <span class="m-picker-row-main">
                <span class="m-picker-word-line">
                  <span class="m-picker-word" lang="en">{item.word}</span>
                  {#if item.entry.phonetic}
                    <span class="m-picker-ipa" lang="en">{phoneticText(item.entry.phonetic)}</span>
                  {/if}
                  <span class="m-picker-status" class:is-review={kindOf(item.word) === 'review'}>
                    {kindOf(item.word) === 'review' ? '已学' : '新词'}
                  </span>
                </span>
                <span class="m-picker-meaning">{summaryText(item.entry) || '暂无释义'}</span>
                {#if badges.length > 0}
                  <span class="m-picker-badges">
                    {#each badges as badge (badge.key)}
                      <span class="m-picker-badge">{badge.label}</span>
                    {/each}
                  </span>
                {/if}
              </span>
            </button>
            {#if onSpeak}
              <button
                type="button"
                class="m-picker-speak m-pressable"
                data-picker-speak={item.word}
                aria-label={`朗读 ${item.word}`}
                onclick={(event) => speakWord(item, event)}
              >
                <Icon name="volume" size={16} />
              </button>
            {/if}
          </div>
        {/each}
      </div>
      {#if hasMore}
        <button type="button" class="m-picker-more" disabled={loadingMore} onclick={() => void load(false)}>
          {loadingMore ? '加载中…' : `加载更多（还有 ${Math.max(0, total - items.length)} 词）`}
        </button>
      {/if}
      <div class="m-picker-tail">
        <button type="button" class="m-picker-select-page" onclick={selectLoaded}>
          全选已加载（{items.length}）
        </button>
      </div>
    {/if}

    <div class="m-picker-bar">
      <div class="m-picker-bar-info">
        <strong>{selectedCount}</strong>
        <span>已选 · {mode === 'list' ? '列表' : '卡片'}背诵</span>
        {#if selectedCount > 0}
          <button type="button" class="m-picker-clear-sel" onclick={clearSelection}>清空</button>
        {/if}
      </div>
      <button
        type="button"
        class="m-picker-primary"
        data-picker-start="true"
        disabled={selectedCount === 0}
        onclick={startStudy}
      >
        开始背诵
      </button>
    </div>
  {/if}
</section>

<style>
  .m-picker {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding-bottom: 96px;
  }

  .m-picker-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-bottom: 8px;
  }

  .m-picker-back {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-primary);
    cursor: pointer;
  }

  .m-picker-back-icon {
    display: inline-flex;
    transform: rotate(180deg);
  }

  .m-picker-title-wrap {
    min-width: 0;
  }

  .m-picker-title {
    margin: 0;
    color: var(--m-ink);
    font-size: var(--m-type-title);
    font-weight: 600;
    line-height: 1.25;
  }

  .m-picker-sub {
    margin: 0;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-picker-search-row {
    display: flex;
    gap: 8px;
  }

  .m-picker-search {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink-3);
  }

  .m-picker-search-icon {
    display: inline-flex;
    flex-shrink: 0;
  }

  .m-picker-search input {
    flex: 1;
    min-width: 0;
    height: 44px;
    border: none;
    background: transparent;
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-body);
    outline: none;
  }

  .m-picker-clear {
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 50%;
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-body);
    cursor: pointer;
  }

  .m-picker-filters {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-picker-filter {
    min-height: 36px;
    padding: 0 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-picker-filter.is-active {
    border-color: transparent;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-picker-total {
    margin-inline-start: auto;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-variant-numeric: tabular-nums;
  }

  .m-picker-error {
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-danger-wash);
    color: var(--m-danger);
    font-size: var(--m-type-meta);
  }

  .m-picker-loading,
  .m-picker-empty {
    padding: 24px 16px;
    text-align: center;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
  }

  .m-picker-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .m-picker-empty p {
    margin: 0;
  }

  .m-picker-list {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
  }

  .m-picker-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-height: 56px;
    border-bottom: var(--m-hairline) solid var(--m-rule-soft);
    color: var(--m-ink);
  }

  .m-picker-row:last-child {
    border-bottom: none;
  }

  .m-picker-row.is-selected {
    background: var(--m-accent-wash);
  }

  .m-picker-pick {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 16px 0 16px 16px;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .m-picker-speak {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    margin: 8px 8px 0 0;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: 50%;
    background: var(--m-surface);
    color: var(--m-primary);
    cursor: pointer;
  }

  .m-picker-check {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: var(--m-hairline) solid var(--m-rule-strong);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface);
    color: var(--m-primary-fg);
  }

  .m-picker-row.is-selected .m-picker-check {
    border-color: transparent;
    background: var(--m-primary);
  }

  .m-picker-row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-picker-word-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }

  .m-picker-word {
    font-family: var(--m-font-serif);
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-picker-ipa {
    color: var(--m-ink-3);
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
  }

  .m-picker-status {
    margin-inline-start: auto;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-picker-status.is-review {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-picker-meaning {
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .m-picker-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-picker-badge {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-picker-more,
  .m-picker-select-page {
    align-self: center;
    min-height: 44px;
    padding: 0 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-picker-more:disabled {
    opacity: 0.55;
  }

  .m-picker-tail {
    display: flex;
    justify-content: center;
    padding-top: 8px;
  }

  .m-picker-bar {
    position: sticky;
    bottom: calc(var(--m-safe-bottom) + 8px);
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
  }

  .m-picker-bar-info {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
  }

  .m-picker-bar-info strong {
    color: var(--m-primary);
    font-size: var(--m-type-title);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .m-picker-clear-sel {
    min-height: 32px;
    padding: 0 8px;
    border: none;
    border-radius: var(--m-radius-sm);
    background: transparent;
    color: var(--m-ink-3);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-picker-primary {
    flex-shrink: 0;
    min-height: 44px;
    padding: 0 24px;
    border: none;
    border-radius: var(--m-radius-pill);
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font: inherit;
    font-size: var(--m-type-body);
    font-weight: 600;
    cursor: pointer;
  }

  .m-picker-primary:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>

<script lang="ts">
  import {
    listDictionaryWords,
    lookupLearnerExtension,
    saveWord,
    speakWord,
    ttsSupported,
    type ExamTag,
    type DictionaryWordPage,
    type DictionaryWordItem,
    type DictEntry,
    type DictLearnerExtension
  } from '../../lib';
  import { EXAM_LABELS } from '../format';
  import Icon from '../Icon.svelte';
  import LearnerExtension from './dictionary/LearnerExtension.svelte';
  import { openWordInCoach } from './coach/handoff';
  import {
    cleanMeaning,
    phoneticText,
    shapeEntry,
    summaryItems,
    totalSenseCount
  } from './dictionary/senses';

  let { marked }: { marked: Set<string> } = $props();
  const limit = 20;

  let tag = $state<ExamTag | ''>('cet4');
  let query = $state('');
  let offset = $state(0);
  let page = $state<DictionaryWordPage | null>(null);
  let loading = $state(true);
  let saving = $state('');
  let error = $state('');
  let reloadTick = $state(0);
  /** The one word whose detail row is open. */
  let open = $state('');
  let pageInput = $state('1');
  let extByWord = $state<Record<string, DictLearnerExtension | null>>({});
  let extLoading = $state('');

  $effect(() => {
    const options = { tag, query: query.trim(), offset };
    void reloadTick;
    let active = true;
    loading = true;
    error = '';
    open = '';
    const timer = setTimeout(async () => {
      try {
        const result = await listDictionaryWords({
          tag: options.tag || undefined,
          query: options.query,
          limit,
          offset: options.offset,
          grouped: true
        });
        if (!active) return;
        page = result;
        pageInput = String(result.page ?? 1);
      } catch {
        if (!active) return;
        error = '词库加载失败，请稍后重试。';
      } finally {
        if (active) loading = false;
      }
    }, 140);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });

  let pageCount = $derived(page?.pageCount ?? Math.max(1, Math.ceil((page?.total ?? 0) / limit)));
  let currentPage = $derived(page?.page ?? Math.floor(offset / limit) + 1);
  let total = $derived(page?.total ?? 0);

  function goToPage(target: number) {
    const safe = Math.max(1, Math.min(pageCount, Math.round(target)));
    if (!Number.isFinite(safe)) return;
    offset = (safe - 1) * limit;
  }

  function submitJump(event: SubmitEvent) {
    event.preventDefault();
    const num = Number(pageInput.trim());
    if (!Number.isFinite(num) || num < 1) {
      pageInput = String(currentPage);
      return;
    }
    const safe = Math.max(1, Math.min(pageCount, Math.round(num)));
    pageInput = String(safe);
    if (safe !== currentPage) goToPage(safe);
  }

  function onTagChange() {
    offset = 0;
    pageInput = '1';
  }

  function onQueryInput() {
    offset = 0;
    pageInput = '1';
  }

  function clearQuery() {
    query = '';
    offset = 0;
    pageInput = '1';
  }

  async function mark(entry: DictEntry) {
    saving = entry.word;
    error = '';
    try {
      await saveWord(entry, { articleId: '', articleTitle: '词库', sentence: '' });
    } catch {
      error = '标记失败，请重试。';
    } finally {
      saving = '';
    }
  }

  function toggle(word: string) {
    open = open === word ? '' : word;
    if (open) void loadExtension(open);
  }

  async function loadExtension(word: string) {
    if (Object.hasOwn(extByWord, word)) return;
    extLoading = word;
    try {
      const ext = await lookupLearnerExtension(word);
      extByWord = { ...extByWord, [word]: ext };
    } catch {
      extByWord = { ...extByWord, [word]: null };
    } finally {
      if (extLoading === word) extLoading = '';
    }
  }

  function safeId(word: string): string {
    return 'dict-detail-' + word.replace(/[^a-z0-9]+/gi, '-');
  }
</script>

{#snippet wordRow(item: DictionaryWordItem)}
  {@const saved = marked.has(item.word.toLowerCase())}
  {@const isOpen = open === item.word}
  {@const detailId = safeId(item.word)}
  {@const phonetic = phoneticText(item.entry.phonetic)}
  {@const summary = summaryItems(item.entry, 2)}
  <div class="row" class:open={isOpen}>
    <div class="row-head">
      <button
        type="button"
        class="row-toggle"
        aria-expanded={isOpen}
        aria-controls={detailId}
        onclick={() => toggle(item.word)}
      >
        <span class="word-cell">
          <strong class="word" lang="en">{item.word}</strong>
          {#if phonetic}<span class="phonetic" lang="en">{phonetic}</span>{/if}
        </span>
        <span class="summary">
          {#if summary.length > 0}
            {#each summary as entrySense, index (index)}
              <span class="summary-item">
                {#if entrySense.label}<em class="domain-label">[{entrySense.label}]</em>{/if}
                {#if entrySense.pos}<em class="pos" lang="en">{entrySense.pos}</em>{/if}
                <span class="summary-meaning">{entrySense.meaning}</span>
              </span>
            {/each}
          {:else}
            <span class="summary-empty">暂无释义</span>
          {/if}
        </span>
        <span class="chev" class:is-open={isOpen} aria-hidden="true">
          <Icon name="chevron-down" size={16} />
        </span>
      </button>
      <button
        type="button"
        class="btn btn-sm save-btn"
        class:is-saved={saved}
        disabled={saved || saving === item.word}
        aria-pressed={saved}
        onclick={() => void mark(item.entry)}
      >
        {saved ? '已收藏' : saving === item.word ? '保存中…' : '收藏'}
      </button>
    </div>
    {#if isOpen}
      {@const shape = shapeEntry(item.entry)}
      {@const senseCount = totalSenseCount(item.entry)}
      <div class="detail" id={detailId}>
        <div class="detail-meta">
          <div class="detail-pron">
            {#if phonetic}<span class="detail-ipa" lang="en">{phonetic}</span>{/if}
            {#if ttsSupported()}
              <button
                type="button"
                class="btn btn-sm speak-btn"
                aria-label={`播放 ${item.word} 的发音`}
                onclick={() => speakWord(item.word)}
              >
                <Icon name="volume" size={14} />发音
              </button>
            {/if}
            {#if item.entry.tags.length > 0}
              <span class="tags" aria-label="考试标签">
                {#each item.entry.tags as t (t)}<em>{EXAM_LABELS[t] ?? t}</em>{/each}
              </span>
            {/if}
          </div>
          {#if item.entry.oxford || item.entry.collins > 0}
            <span class="rank-note">
              {#if item.entry.oxford}Oxford 3000{/if}{#if item.entry.oxford && item.entry.collins > 0} · {/if}{#if item.entry.collins > 0}Collins {item.entry.collins}★{/if}
            </span>
          {/if}
        </div>

        {#if shape.common.length > 0}
          <section class="sense-section" aria-label="中文释义">
            <h3>中文释义 <small>{senseCount} 义</small></h3>
            <ul class="sense-list">
              {#each shape.common as group, gi (group.pos + ':' + gi)}
                {#each group.meanings as meaning, mi (mi)}
                  <li class="sense-item">
                    <span class="sense-pos" lang="en">{group.pos || '·'}</span>
                    <span class="sense-meaning">{cleanMeaning(meaning)}</span>
                  </li>
                {/each}
              {/each}
            </ul>
          </section>
        {:else if shape.domain.length === 0}
          <p class="detail-empty">词库暂未收录这个词的释义。</p>
        {/if}

        {#if shape.domain.length > 0}
          {#if shape.common.length === 0}
            <section class="sense-section" aria-label="专业释义">
              <h3>专业释义</h3>
              <ul class="sense-list">
                {#each shape.domain as domain, di (di)}
                  <li class="sense-item">
                    <span class="domain-label">[{domain.label}]</span>
                    {#if domain.pos}<span class="sense-pos" lang="en">{domain.pos}</span>{/if}
                    <span class="sense-meaning">{cleanMeaning(domain.meaning)}</span>
                  </li>
                {/each}
              </ul>
            </section>
          {:else}
            <details class="fold-section">
              <summary>专业释义 · {shape.domain.length}</summary>
              <ul class="sense-list">
                {#each shape.domain as domain, di (di)}
                  <li class="sense-item">
                    <span class="domain-label">[{domain.label}]</span>
                    {#if domain.pos}<span class="sense-pos" lang="en">{domain.pos}</span>{/if}
                    <span class="sense-meaning">{cleanMeaning(domain.meaning)}</span>
                  </li>
                {/each}
              </ul>
            </details>
          {/if}
        {/if}

        <LearnerExtension
          extension={extByWord[item.word] ?? null}
          loading={extLoading === item.word}
          compact
        />

        <div class="detail-coach-row">
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => openWordInCoach(item.word, { defaultTitle: '词库' })}
          >
            <Icon name="sparkles" size={14} />用 Coach 学这个词
          </button>
        </div>

        {#if shape.english.length > 0}
          <details class="fold-section english-section">
            <summary>
              英文释义 · {shape.english.reduce((sum, group) => sum + group.meanings.length, 0)}
              <span class="source-chip" class:is-ai={item.entry.enSource === 'ai'}>
                {item.entry.enSource === 'ai' ? 'AI · 已沉淀' : '词典'}
              </span>
            </summary>
            <ul class="sense-list english-list" lang="en">
              {#each shape.english as group, gi (group.pos + ':' + gi)}
                {#each group.meanings as meaning, mi (mi)}
                  <li class="sense-item">
                    <span class="sense-pos">{group.pos || '·'}</span>
                    <span class="sense-meaning">{cleanMeaning(meaning)}</span>
                  </li>
                {/each}
              {/each}
            </ul>
          </details>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<section aria-label="词库">
  <header class="browser-head">
    <div class="title-block">
      <div class="title-line">
        <h2>词库</h2>
        {#if page}<span class="total-hint">共 {page.total} 词</span>{/if}
      </div>
      <span class="group-hint">先看核心义，展开查看全部义项与专业释义；形近词放在一起对比拼写。</span>
    </div>
    <div class="head-controls">
      <label class="search-field">
        <span class="search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
        <input
          type="search"
          aria-label="搜索词库"
          placeholder="搜索单词或释义"
          bind:value={query}
          oninput={onQueryInput}
        />
        {#if query}
          <button type="button" class="clear-search" aria-label="清空搜索" onclick={clearQuery}>
            <Icon name="close" size={13} />
          </button>
        {/if}
      </label>
      <select aria-label="考试标签" bind:value={tag} onchange={onTagChange}>
        <option value="">全部考试</option>
        {#each Object.entries(EXAM_LABELS) as [key, label] (key)}
          <option value={key}>{label}</option>
        {/each}
      </select>
    </div>
  </header>

  {#if error}
    <div class="browser-error" role="alert">
      <span>{error}</span>
      <button type="button" class="btn btn-sm" onclick={() => (reloadTick += 1)}>重试</button>
    </div>
  {/if}

  {#if page}
    <nav class="pager" aria-label="词库分页">
      <span class="pager-info">
        {#if loading}
          正在更新…
        {:else}
          共 {total} 词{#if total} · 第 {currentPage} / {pageCount} 页{/if}
        {/if}
      </span>
      <div class="pager-controls">
        <button type="button" class="btn btn-sm" disabled={currentPage <= 1 || loading} onclick={() => goToPage(currentPage - 1)}>
          上一页
        </button>
        <form class="jump-form" onsubmit={submitJump}>
          <label class="sr-only" for="dict-page-jump">跳转到第几页</label>
          <input
            id="dict-page-jump"
            class="jump-input"
            type="text"
            inputmode="numeric"
            aria-label="跳转到第几页"
            bind:value={pageInput}
            onfocus={(e) => e.currentTarget.select()}
          />
          <span class="jump-total">/ {pageCount}</span>
          <button type="submit" class="btn btn-sm" disabled={loading}>跳转</button>
        </form>
        <button type="button" class="btn btn-sm" disabled={currentPage >= pageCount || loading} onclick={() => goToPage(currentPage + 1)}>
          下一页
        </button>
      </div>
    </nav>

    {#if page.groups && page.groups.length > 0}
      <div class="groups" class:is-loading={loading}>
        {#each page.groups as group, gi (group.words[0]?.word + ':' + gi)}
          {@const similar = group.words.length > 1}
          <div class="group" class:is-cluster={similar}>
            {#if similar}
              <div class="cluster-head">
                <span class="cluster-badge">形近词 · {group.words.length}</span>
                <span class="cluster-hint">放在一起对比，注意拼写和用法区别</span>
              </div>
            {/if}
            {#each group.words as item (item.word)}
              {@render wordRow(item)}
            {/each}
          </div>
        {/each}
      </div>
    {:else if page.items.length > 0}
      <div class="groups" class:is-loading={loading}>
        {#each page.items as item (item.word)}
          {@render wordRow(item)}
        {/each}
      </div>
    {:else if !loading}
      <div class="browser-empty">
        <p>没有匹配的词，试试其他考试或关键词。</p>
        {#if query}<button type="button" class="btn btn-sm" onclick={clearQuery}>清空搜索</button>{/if}
      </div>
    {/if}
  {:else if loading}
    <p class="browser-status" role="status">正在加载词库…</p>
  {:else if !error}
    <div class="browser-empty">
      <p>没有匹配的词，试试其他考试或关键词。</p>
    </div>
  {/if}
</section>

<style>
  section {
    margin-top: 32px;
    padding-top: 24px;
    border-top: 1px solid var(--rule);
  }

  .browser-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 10px 18px;
    padding: 4px 0 12px;
  }

  .title-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .title-line {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
  }

  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    color: var(--ink);
  }

  .total-hint {
    font-size: 12.5px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .group-hint {
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .head-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .search-field {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    display: inline-flex;
    color: var(--ink-3);
    pointer-events: none;
  }

  input[type='search'],
  select {
    min-width: 0;
    height: 34px;
    padding: 0 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--card);
    color: inherit;
    font: inherit;
    font-size: 13px;
  }

  input[type='search'] {
    width: 190px;
    padding-left: 31px;
    padding-right: 28px;
  }

  input[type='search']::-webkit-search-cancel-button {
    display: none;
  }

  .clear-search {
    position: absolute;
    right: 5px;
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 99px;
    background: transparent;
    color: var(--ink-3);
  }

  .clear-search:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  input[type='search']:focus-visible,
  select:focus-visible,
  .clear-search:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .browser-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin: 0 0 10px;
    padding: 9px 12px;
    border: 1px solid color-mix(in srgb, var(--danger) 28%, var(--rule));
    border-radius: 10px;
    background: var(--danger-wash);
    color: var(--danger);
    font-size: 13px;
  }

  .browser-status {
    margin: 18px 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .browser-empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 22px 18px;
    border: 1px dashed var(--rule);
    border-radius: 12px;
    color: var(--ink-2);
    font-size: 13.5px;
  }

  .browser-empty p {
    margin: 0;
  }

  .pager {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border-top: 1px solid var(--rule);
    border-bottom: 1px solid var(--rule);
    margin: 2px 0 8px;
    padding: 9px 0;
  }

  .pager-info {
    font-size: 12.5px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .pager-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .jump-form {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .jump-input {
    width: 50px;
    height: 30px;
    padding: 0 6px;
    text-align: center;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    border: 1px solid var(--rule);
    border-radius: 8px;
    background: var(--card);
    color: inherit;
  }

  .jump-total {
    font-size: 12px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .groups {
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: opacity var(--duration-fast) ease;
  }

  .groups.is-loading {
    opacity: 0.55;
  }

  .group.is-cluster {
    padding: 4px 12px 4px;
    border: 1px solid color-mix(in srgb, var(--green-700) 20%, var(--rule));
    border-radius: 14px;
    background: color-mix(in srgb, var(--primary-wash, var(--green-wash)) 64%, transparent);
  }

  .cluster-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 0 4px;
    flex-wrap: wrap;
  }

  .cluster-badge {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--green-800);
    background: var(--card);
    border: 1px solid color-mix(in srgb, var(--green-700) 25%, var(--rule));
    border-radius: 99px;
    padding: 2px 8px;
  }

  .cluster-hint {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .group.is-cluster .row:first-of-type {
    border-top: 0;
  }

  .row {
    border-top: 1px solid var(--rule);
  }

  .row-head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 7px 0;
  }

  .row-toggle {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(108px, 190px) minmax(0, 1fr) 18px;
    align-items: baseline;
    gap: 6px 14px;
    padding: 6px 8px;
    margin-left: -8px;
    text-align: left;
    border-radius: 10px;
    color: inherit;
    transition: background-color var(--duration-fast) ease;
  }

  .row-toggle:hover {
    background: var(--green-wash);
  }

  .row-toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .word-cell {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .word {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .phonetic {
    font-size: 12px;
    line-height: 1.4;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .summary {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .summary-item {
    display: block;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .summary-item .pos {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 12.5px;
    color: var(--brass-ink);
    margin-right: 5px;
  }

  .domain-label {
    display: inline-block;
    margin-right: 5px;
    padding: 0 5px;
    border-radius: 5px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    font-style: normal;
    font-size: 11.5px;
    line-height: 1.65;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .summary-empty {
    color: var(--ink-3);
  }

  .chev {
    align-self: center;
    display: inline-grid;
    place-items: center;
    color: var(--ink-3);
    transform: rotate(0deg);
  }

  .chev.is-open {
    transform: rotate(180deg);
  }

  .save-btn {
    flex: none;
    min-width: 58px;
    margin-top: 1px;
  }

  .save-btn.is-saved {
    color: var(--green-700);
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--green-wash);
    opacity: 1;
  }

  .detail {
    margin: 0 0 12px;
    padding: 12px 14px 14px;
    border-radius: 12px;
    background: var(--card);
    border: 1px solid var(--rule);
  }

  .detail-coach-row {
    display: flex;
    margin: 10px 0 2px;
  }

  .detail-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px 12px;
    padding-bottom: 8px;
  }

  .detail-pron {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .detail-ipa {
    font-size: 14px;
    color: var(--ink-2);
  }

  .speak-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .rank-note {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .tags em {
    font-style: normal;
    font-size: 11.5px;
    line-height: 1.6;
    padding: 1px 7px;
    border-radius: 99px;
    color: var(--green-800);
    background: var(--green-wash);
  }

  .sense-section {
    margin-top: 8px;
  }

  .sense-section h3,
  .fold-section > summary {
    margin: 0 0 5px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--ink-3);
  }

  .sense-section h3 small {
    font-weight: 500;
    color: var(--ink-3);
  }

  .sense-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sense-item {
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr);
    gap: 8px;
    align-items: baseline;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink);
  }

  .sense-item:has(.domain-label) {
    grid-template-columns: auto 36px minmax(0, 1fr);
  }

  .sense-pos {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 13px;
    color: var(--brass-ink);
    text-align: right;
    white-space: nowrap;
  }

  .sense-meaning {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .detail-empty {
    margin: 8px 0 0;
    font-size: 13.5px;
    color: var(--ink-3);
  }

  .fold-section {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px dashed var(--rule);
  }

  .fold-section > summary {
    margin: 0;
    cursor: pointer;
    list-style: none;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .fold-section > summary::-webkit-details-marker {
    display: none;
  }

  .fold-section > summary::before {
    content: '›';
    display: inline-block;
    color: var(--ink-3);
    transition: transform var(--duration-fast) ease;
  }

  .fold-section[open] > summary::before {
    transform: rotate(90deg);
  }

  .fold-section > summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .fold-section .sense-list {
    margin-top: 7px;
    padding-left: 10px;
  }

  .source-chip {
    margin-left: 2px;
    padding: 0 6px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 10.5px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .source-chip.is-ai {
    border-color: transparent;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .english-list .sense-item {
    font-family: var(--font-display);
    font-size: 13.5px;
  }

  @media (prefers-reduced-motion: no-preference) {
    .chev {
      transition: transform 0.15s ease;
    }

    .detail {
      animation: detail-in 0.18s ease;
    }

    @keyframes detail-in {
      from {
        opacity: 0;
        transform: translateY(-4px);
      }
    }
  }

  @media (max-width: 900px) {
    .row-toggle {
      grid-template-columns: minmax(96px, 150px) minmax(0, 1fr) 18px;
      gap: 4px 10px;
    }

    input[type='search'] {
      width: 160px;
    }
  }

  @media (max-width: 719px) {
    .row-toggle {
      grid-template-columns: minmax(0, 1fr) 18px;
    }

    .word-cell {
      grid-column: 1;
    }

    .summary {
      grid-column: 1 / -1;
    }

    .chev {
      grid-column: 2;
      grid-row: 1;
    }

    .head-controls {
      width: 100%;
    }

    .search-field {
      flex: 1 1 150px;
    }

    input[type='search'] {
      width: 100%;
    }
  }
</style>

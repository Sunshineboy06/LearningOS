<script lang="ts">
  import WordSections from '../components/english/WordSections.svelte';
  import { tick, untrack } from 'svelte';
  import { replaceCurrentHash } from '../components/navigation';
  import {
    listSavedWords,
    onWordsChanged,
    saveWord,
    setWordMemorized,
    speakWord,
    ttsSupported,
    unsaveWord,
    type ExamTag,
    type SavedWord
  } from '../lib';
  import { EXAM_LABELS } from '../components/format';
  import DictionaryBrowser from '../components/english/DictionaryBrowser.svelte';
  import AnimatedList from '../components/motion/AnimatedList.svelte';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import TextHighlight from '../components/TextHighlight.svelte';
  import {
    cleanMeaning,
    phoneticText,
    shapeEntry,
    summaryItems
  } from '../components/english/dictionary/senses';
  import { openWordInCoach } from '../components/english/coach/handoff';

  interface Props {
    initialQuery?: string;
    onOpenArticle: (id: string) => void;
  }

  let { initialQuery, onOpenArticle }: Props = $props();

  let words = $state<SavedWord[]>([]);
  let loading = $state(true);
  const initialQueryValue = untrack(() => initialQuery?.trim() ?? '');
  let search = $state(initialQueryValue);
  let targetQuery = $state(initialQueryValue);
  let lastQueryProp = initialQueryValue;
  let selectedTag = $state<ExamTag | 'all'>('all');
  let masteryFilter = $state<'all' | 'memorized' | 'unmemorized'>('all');
  let busyWord = $state<string | null>(null);
  let actionError = $state('');
  let loadError = $state('');
  let expandedWords = $state<Set<string>>(new Set());

  // Undo toast for removed word
  let removedWord = $state<SavedWord | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | null = null;

  const EXAM_ORDER: ExamTag[] = ['zk', 'gk', 'cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre'];

  async function refresh() {
    try {
      words = await listSavedWords();
      loadError = '';
    } catch (err) {
      loadError = err instanceof Error && err.message ? err.message : '读取词本失败，请重试。';
    } finally {
      loading = false;
    }
  }

  function retryLoad() {
    loading = true;
    loadError = '';
    void refresh();
  }

  $effect(() => {
    void refresh();
    const unsub = onWordsChanged(() => {
      void refresh();
    });
    return () => {
      unsub();
      if (undoTimer) clearTimeout(undoTimer);
    };
  });

  let availableTags = $derived.by(() => {
    const present = new Set<ExamTag>();
    for (const w of words) {
      for (const t of w.entry.tags) present.add(t);
    }
    return EXAM_ORDER.filter((t) => present.has(t));
  });

  let memorizedCount = $derived(words.filter((w) => w.memorized === true).length);
  let unmemorizedCount = $derived(words.length - memorizedCount);
  let targetFound = $derived.by(() => {
    if (!targetQuery) return true;
    const q = targetQuery.toLowerCase();
    return words.some((w) => w.entry.word.toLowerCase() === q);
  });
  let highlightedFor = '';

  $effect(() => {
    const incoming = (initialQuery ?? '').trim();
    if (incoming === lastQueryProp) return;
    lastQueryProp = incoming;
    targetQuery = incoming;
    search = incoming;
    if (incoming) {
      selectedTag = 'all';
      masteryFilter = 'all';
    }
  });

  // Deep links like #/words?q=approach prefill/filter and bring the matching card into view.
  $effect(() => {
    if (loading) return;
    const q = targetQuery;
    if (!q || !targetFound || highlightedFor === q) return;
    highlightedFor = q;
    const match = words.find((w) => w.entry.word.toLowerCase() === q.toLowerCase());
    if (!match) return;
    if (!expandedWords.has(match.word)) {
      const next = new Set(expandedWords);
      next.add(match.word);
      expandedWords = next;
    }
    void tick().then(() => {
      document.querySelector<HTMLElement>('.word-card.is-highlight')?.scrollIntoView?.({
        block: 'center'
      });
    });
  });

  function clearQuery() {
    search = '';
    targetQuery = '';
    selectedTag = 'all';
    masteryFilter = 'all';
    highlightedFor = '';
    if (typeof window !== 'undefined' && /[?&]q=/.test(window.location.hash)) {
      replaceCurrentHash('#/words');
    }
  }

  let filteredWords = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return words.filter((w) => {
      const memorized = w.memorized === true;
      if (masteryFilter === 'memorized' && !memorized) return false;
      if (masteryFilter === 'unmemorized' && memorized) return false;
      if (selectedTag !== 'all' && !w.entry.tags.includes(selectedTag)) return false;
      if (!q) return true;
      if (w.word.toLowerCase().includes(q)) return true;
      if (w.entry.senses.some((s) => s.meaning.toLowerCase().includes(q))) return true;
      if (w.contexts.some((c) => c.sentence.toLowerCase().includes(q))) return true;
      return false;
    });
  });

  async function toggleMemorized(item: SavedWord) {
    if (busyWord) return;
    const next = !(item.memorized === true);
    busyWord = item.word;
    actionError = '';
    try {
      const updated = await setWordMemorized(item.word, next);
      words = words.map((w) =>
        w.word === item.word
          ? {
              ...w,
              ...(updated ?? {}),
              memorized: updated?.memorized ?? next,
              memorizedAt: next ? (updated?.memorizedAt ?? Date.now()) : undefined
            }
          : w
      );
      try {
        words = await listSavedWords();
      } catch {
        // Keep the optimistic local state if the list refresh fails.
      }
    } catch (err) {
      actionError = err instanceof Error && err.message ? err.message : '更新背诵状态失败，请重试。';
    } finally {
      busyWord = null;
    }
  }

  function toggleExpand(word: string) {
    const next = new Set(expandedWords);
    if (next.has(word)) next.delete(word);
    else next.add(word);
    expandedWords = next;
  }

  function openCoachForWord(item: SavedWord) {
    const ctx = item.contexts.find((context) => context.sentence.trim());
    openWordInCoach(item.entry.word, {
      sentence: ctx?.sentence,
      articleId: ctx?.articleId,
      articleTitle: ctx?.articleTitle,
      defaultTitle: '词本'
    });
  }

  async function handleRemove(w: SavedWord) {
    const snapshot: SavedWord = {
      ...w,
      entry: {
        ...w.entry,
        senses: w.entry.senses.map((s) => ({ ...s })),
        tags: [...w.entry.tags],
        forms: [...w.entry.forms]
      },
      contexts: w.contexts.map((c) => ({ ...c })),
      srs: { ...w.srs }
    };
    await unsaveWord(w.word);
    removedWord = snapshot;
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = setTimeout(() => {
      removedWord = null;
      undoTimer = null;
    }, 5500);
  }

  async function undoRemove() {
    const item = removedWord;
    if (!item) return;
    removedWord = null;
    if (undoTimer) {
      clearTimeout(undoTimer);
      undoTimer = null;
    }
    const contexts = [...item.contexts].reverse();
    if (contexts.length === 0) {
      await saveWord(item.entry, {
        articleId: '',
        articleTitle: '词本',
        sentence: item.word
      });
    } else {
      for (const ctx of contexts) {
        await saveWord(item.entry, {
          articleId: ctx.articleId,
          articleTitle: ctx.articleTitle,
          sentence: ctx.sentence
        });
      }
    }
    if (item.memorized === true) {
      try {
        await setWordMemorized(item.word, true);
      } catch {
        // Restoring the memorized flag is best-effort; the word itself is already back.
      }
    }
  }
</script>

<div class="page words-page">
  <header class="page-head" data-tour="words-head">
    <h1 class="page-title">词汇 <Guide id="words"/> {#if words.length > 0}<small>{words.length} 词 · 已加入背诵 {memorizedCount}</small>{/if}</h1>
  </header>
  <WordSections active="saved" />
  <p class="page-subtitle words-note">
    {#if words.length > 0}
      已收藏的单词会在网页阅读与部分 HTML 文章中自动标出点缀色下划线（PDF 暂不支持）；标记「已加入背诵」后会同步到所有词书。
    {:else}
      收藏的生词会带着出处原句留在这里，并在后续的网页与 HTML 文章阅读中提醒你。
    {/if}
  </p>
  {#if words.length > 0}
    <div class="toolbar" data-tour="words-filters">
      <div class="search-box">
        <span class="search-icon" aria-hidden="true">
          <Icon name="search" size={16} />
        </span>
        <label class="sr-only" for="word-search">搜索单词或中文释义</label>
        <input
          id="word-search"
          type="search"
          class="search-input"
          placeholder="搜索词头、中文释义或原句例句…"
          bind:value={search}
        />
      </div>

      <div class="filter-row">
        <div class="filter-group">
          <span class="filter-label">背诵状态</span>
          <div class="filter-chips" role="group" aria-label="按背诵状态筛选">
            <button
              type="button"
              class="filter-chip"
              class:is-active={masteryFilter === 'all'}
              aria-pressed={masteryFilter === 'all'}
              onclick={() => (masteryFilter = 'all')}
            >
              全部 <span class="chip-count">{words.length}</span>
            </button>
            <button
              type="button"
              class="filter-chip"
              class:is-active={masteryFilter === 'memorized'}
              aria-pressed={masteryFilter === 'memorized'}
              onclick={() => (masteryFilter = 'memorized')}
            >
              已加入背诵 <span class="chip-count">{memorizedCount}</span>
            </button>
            <button
              type="button"
              class="filter-chip"
              class:is-active={masteryFilter === 'unmemorized'}
              aria-pressed={masteryFilter === 'unmemorized'}
              onclick={() => (masteryFilter = 'unmemorized')}
            >
              未加入背诵 <span class="chip-count">{unmemorizedCount}</span>
            </button>
          </div>
        </div>

        {#if availableTags.length > 0}
          <div class="filter-group">
            <span class="filter-label">考试标签</span>
            <div class="filter-chips" role="group" aria-label="按考试标签筛选">
              <button
                type="button"
                class="filter-chip"
                class:is-active={selectedTag === 'all'}
                aria-pressed={selectedTag === 'all'}
                onclick={() => (selectedTag = 'all')}
              >
                全部
              </button>
              {#each availableTags as tag}
                <button
                  type="button"
                  class="filter-chip"
                  class:is-active={selectedTag === tag}
                  aria-pressed={selectedTag === tag}
                  onclick={() => (selectedTag = selectedTag === tag ? 'all' : tag)}
                >
                  {EXAM_LABELS[tag]}
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#if actionError}<p class="alert alert-error" role="alert">{actionError}</p>{/if}

  {#if targetQuery && !loading && !targetFound}
    <div class="alert alert-error target-missing" role="status">
      <span>词本里没有找到「{targetQuery}」。它可能尚未收藏，或已被移除。</span>
      <button type="button" class="btn btn-sm" onclick={clearQuery}>清空搜索</button>
    </div>
  {/if}

  {#if loading}
    <p class="empty-hint">正在加载词本…</p>
  {:else if loadError}
    <div class="empty-state tile-card" role="alert">
      <p class="empty-title">读取词本失败</p>
      <p class="empty-desc">{loadError}</p>
      <button type="button" class="btn btn-sm" onclick={retryLoad}>重试</button>
    </div>
  {:else if words.length === 0}
    <div class="empty-state tile-card">
      <p class="empty-title">还没有收藏任何单词</p>
      <p class="empty-desc">
        打开书架里的任意文章，点击不认识的英文单词，再点卡片上的「收入词本」（或按键盘 S 键），单词和当前句子就会一起存到这里。
      </p>
    </div>
  {:else if filteredWords.length === 0}
    <div class="empty-state tile-card">
      <p class="empty-title">没有匹配的单词</p>
      <p class="empty-desc">试试清空搜索关键词，或切换背诵状态、考试标签。</p>
      <button
        type="button"
        class="btn btn-sm"
        onclick={clearQuery}
      >清除筛选</button>
    </div>
  {:else}
    <div data-tour="words-list">
    <AnimatedList
      as="div"
      class="words-card-list"
      items={filteredWords}
      key={(item) => item.word}
      label="生词列表"
    >
      {#snippet children(item)}
        {@const isExpanded = expandedWords.has(item.word)}
        {@const summary = summaryItems(item.entry, 2)}
        {@const shape = shapeEntry(item.entry)}
        {@const displayIpa = phoneticText(item.entry.phonetic)}
        {@const memorized = item.memorized === true}
        <article
          class="word-card tile-card"
          class:is-highlight={Boolean(targetQuery) &&
            item.word.toLowerCase() === targetQuery.toLowerCase()}
        >
          <div class="word-row-main">
            <div class="word-info">
              <div class="word-line">
                <button
                  type="button"
                  class="word-headword"
                  onclick={() => toggleExpand(item.word)}
                >
                  {item.entry.word}
                </button>
                {#if displayIpa}
                  <span class="word-phonetic" lang="en">{displayIpa}</span>
                {/if}
                {#if ttsSupported()}
                  <button
                    type="button"
                    class="icon-btn speak-btn"
                    aria-label={`发音 ${item.entry.word}`}
                    onclick={() => speakWord(item.entry.word)}
                  >
                    <Icon name="volume" size={15} />
                  </button>
                {/if}
              </div>

              <p class="word-sense">
                {#if summary.length > 0}
                  {#each summary as sense, si (si)}
                    <span class="word-sense-item">
                      {#if sense.label}<span class="domain-tag">[{sense.label}]</span>{/if}
                      {#if sense.pos}<em lang="en">{sense.pos}</em>{/if}
                      <span>{sense.meaning}</span>
                    </span>
                  {/each}
                {:else}
                  暂无释义
                {/if}
              </p>

              <div class="word-tags-row">
                {#each item.entry.tags as tag}
                  <span class="exam-chip">{EXAM_LABELS[tag] ?? tag}</span>
                {/each}
                <span class="context-count">{item.contexts.filter(c => c.sentence).length} 处语境</span>
              </div>
            </div>

            <div class="word-actions">
              <button
                type="button"
                class="memorized-btn"
                class:is-memorized={memorized}
                aria-pressed={memorized}
                aria-busy={busyWord === item.word}
                aria-label={memorized ? `将 ${item.entry.word} 移出背诵` : `将 ${item.entry.word} 加入背诵`}
                title={memorized ? '点击移出背诵' : '点击加入背诵'}
                disabled={busyWord !== null}
                onclick={() => void toggleMemorized(item)}
              >
                <Icon name={memorized ? 'check' : 'bookmark'} size={14} />
                <span>{memorized ? '已加入背诵' : '未加入背诵'}</span>
              </button>
              <button
                type="button"
                class="btn btn-sm btn-ghost"
                aria-expanded={isExpanded}
                onclick={() => toggleExpand(item.word)}
              >
                <Icon name={isExpanded ? 'chevron-up' : 'chevron-down'} size={15} />
                <span>{isExpanded ? '收起' : '语境'}</span>
              </button>
              <button
                type="button"
                class="icon-btn remove-btn"
                aria-label={`从词本移除 ${item.entry.word}`}
                title="移除"
                onclick={() => handleRemove(item)}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>

          {#if isExpanded}
            <div class="contexts-panel">
              <div class="coach-study-row">
                <button type="button" class="btn btn-sm" onclick={() => openCoachForWord(item)}>
                  <Icon name="sparkles" size={14} />用 Coach 学这个词
                </button>
              </div>
              {#if shape.common.length > 0 || shape.domain.length > 0}
                <p class="snapshot-note">
                  这里是收藏时保存的释义快照，可能与最新词典不同；可在下方「词库」查看最新词条。
                </p>
                <div class="full-senses-block">
                  {#if shape.common.length > 0}
                    <ul class="full-senses" aria-label="中文释义">
                      {#each shape.common as group, gi (group.pos + ':' + gi)}
                        {#each group.meanings as meaning, mi (mi)}
                          <li>
                            {#if mi === 0 && group.pos}
                              <em class="sense-pos" lang="en">{group.pos}</em>
                            {:else}
                              <span class="sense-indent" aria-hidden="true"></span>
                            {/if}
                            <span>{cleanMeaning(meaning)}</span>
                          </li>
                        {/each}
                      {/each}
                    </ul>
                  {/if}
                  {#if shape.domain.length > 0}
                    <details class="domain-details">
                      <summary>专业释义 · {shape.domain.length}</summary>
                      <ul class="full-senses is-domain">
                        {#each shape.domain as itemSense, di (di)}
                          <li>
                            <em class="domain-tag">[{itemSense.label}]</em>
                            {#if itemSense.pos}<em class="sense-pos" lang="en">{itemSense.pos}</em>{/if}
                            <span>{cleanMeaning(itemSense.meaning)}</span>
                          </li>
                        {/each}
                      </ul>
                    </details>
                  {/if}
                </div>
              {/if}

              <ul class="context-list">
                {#each item.contexts.filter(c => c.sentence) as ctx}
                  <li class="context-item">
                    <p class="context-sentence">
                      <TextHighlight sentence={ctx.sentence} forms={item.entry.forms} />
                    </p>
                    {#if ctx.articleId}
                      <button
                        type="button"
                        class="context-source"
                        onclick={() => onOpenArticle(ctx.articleId)}
                      >
                        出自：{ctx.articleTitle || '原文章'}
                      </button>
                    {/if}
                  </li>
                {:else}
                  <li class="context-item">还没有阅读例句。阅读时再次标记这个词，就能在这里回看原句。</li>
                {/each}
              </ul>
            </div>
          {/if}
        </article>
      {/snippet}
    </AnimatedList>
    </div>
  {/if}
  <div data-tour="words-dict">
    <DictionaryBrowser marked={new Set(words.map(w => w.word.toLowerCase()))} />
  </div>
</div>

{#if removedWord}
  <div class="undo-toast" role="status" aria-live="polite">
    <span>已移除 “{removedWord.entry.word}”</span>
    <button type="button" class="undo-btn" onclick={undoRemove}>撤销</button>
  </div>
{/if}

<style>
  .page {
    max-width: var(--content-document);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter, 48px) 72px;
  }

  .page-head {
    margin-bottom: 22px;
  }

  .page-title {
    display: flex;
    align-items: baseline;
    gap: 12px;
  }

  .page-title small {
    font-family: var(--sans);
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-3);
  }

  .page-subtitle {
    margin: 6px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .toolbar {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 20px;
  }

  .search-box {
    position: relative;
    display: flex;
    align-items: center;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 14px;
    box-shadow: var(--shadow);
    transition: border-color var(--duration-fast) ease;
  }

  .search-box:focus-within {
    border-color: var(--green-700);
  }

  .search-icon {
    position: absolute;
    left: 14px;
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    border: 0;
    outline: 0;
    background: transparent;
    padding: 11px 14px 11px 40px;
    font-size: 14px;
    color: var(--ink);
  }

  .search-input::placeholder {
    color: var(--ink-3);
  }

  .filter-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 18px;
  }

  .filter-group {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }

  .filter-label {
    font-size: 12px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .chip-count {
    margin-left: 3px;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    opacity: 0.78;
  }

  .filter-chip {
    padding: 5px 13px;
    font-size: 12.5px;
    font-weight: 500;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .filter-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .filter-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  :global(.words-card-list) {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .word-card {
    padding: 16px 20px;
  }

  .word-row-main {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
  }

  .word-info {
    min-width: 0;
    flex: 1;
  }

  .word-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }

  .word-headword {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 22px;
    font-weight: 600;
    color: var(--green-800);
    text-align: left;
    line-height: 1.2;
  }

  .word-headword:hover {
    color: var(--green-700);
  }

  .word-phonetic {
    font-size: 13px;
    color: var(--ink-3);
  }

  .speak-btn {
    width: 26px;
    height: 26px;
    color: var(--green-500);
    vertical-align: middle;
  }

  .word-sense {
    margin: 6px 0 10px;
    font-size: 14.5px;
    color: var(--ink-2);
    line-height: 1.55;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .word-sense-item {
    display: block;
    overflow-wrap: anywhere;
  }

  .word-sense em {
    font-family: var(--font-display);
    font-style: italic;
    color: var(--brass-ink);
    margin-right: 7px;
  }

  .word-sense .domain-tag,
  .full-senses .domain-tag {
    display: inline-block;
    margin-right: 5px;
    padding: 0 5px;
    border-radius: 5px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-family: var(--sans);
    font-style: normal;
    font-size: 11.5px;
    line-height: 1.6;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .sense-indent {
    display: inline-block;
    width: 26px;
  }

  .word-tags-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .context-count {
    font-size: 12px;
    color: var(--ink-3);
    margin-left: 2px;
  }

  .word-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 6px;
    flex-shrink: 0;
  }

  .memorized-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 30px;
    padding: 5px 11px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .memorized-btn:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 40%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
  }

  .memorized-btn.is-memorized {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .memorized-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .remove-btn {
    opacity: 0.65;
  }

  .word-card:hover .remove-btn,
  .remove-btn:focus-visible {
    opacity: 1;
  }

  .remove-btn:hover {
    color: var(--danger);
    background: var(--danger-wash);
  }

  .coach-study-row {
    display: flex;
    justify-content: flex-start;
    margin-bottom: 10px;
  }

  .contexts-panel {
    margin-top: 14px;
    padding: 14px 16px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .snapshot-note {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .full-senses-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-bottom: 8px;
    border-bottom: 1px dashed var(--rule);
  }

  .full-senses {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13.5px;
    line-height: 1.6;
  }

  .full-senses.is-domain {
    margin-top: 6px;
    padding-left: 10px;
  }

  .domain-details {
    font-size: 13px;
    color: var(--ink-2);
  }

  .domain-details > summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .domain-details > summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .sense-pos {
    font-family: var(--font-display);
    font-style: italic;
    color: var(--brass-ink);
    margin-right: 8px;
  }

  .context-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .context-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .context-sentence {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.65;
    color: var(--ink);
  }

  .context-source {
    align-self: flex-start;
    font-size: 12px;
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .empty-state {
    padding: 44px 24px;
    text-align: center;
  }

  .empty-title {
    margin: 0 0 8px;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .empty-desc,
  .empty-hint {
    margin: 0 auto;
    max-width: 460px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .empty-state .btn {
    margin-top: 12px;
  }

  .undo-toast {
    position: fixed;
    right: 24px;
    bottom: 24px;
    z-index: 45;
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: 11px 16px;
    background: var(--ink);
    color: var(--paper);
    border-radius: 12px;
    font-size: 13.5px;
    box-shadow: var(--shadow-card);
  }

  .undo-btn {
    color: var(--brass-soft);
    font-weight: 600;
  }

  @media (prefers-color-scheme: dark) {
    .undo-btn {
      color: var(--btn-hover-bg);
    }
  }

  @media (max-width: 719px) {
    .page {
      padding: var(--page-top-pad, 16px) 16px 36px;
    }

    .word-row-main {
      flex-wrap: wrap;
    }

    .word-actions {
      width: 100%;
    }

    .word-card {
      padding: 14px 16px;
    }

    .remove-btn {
      opacity: 1;
    }

    .undo-toast {
      left: 16px;
      right: 16px;
      bottom: calc(var(--tabbar-height) + 14px);
      justify-content: space-between;
    }
  }
</style>

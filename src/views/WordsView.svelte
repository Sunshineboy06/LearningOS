<script lang="ts">
  import {
    listSavedWords,
    onWordsChanged,
    saveWord,
    speakWord,
    ttsSupported,
    unsaveWord,
    type ExamTag,
    type SavedWord
  } from '../lib';
  import { EXAM_LABELS } from '../components/format';
  import Icon from '../components/Icon.svelte';
  import TextHighlight from '../components/TextHighlight.svelte';

  interface Props {
    onOpenArticle: (id: string) => void;
  }

  let { onOpenArticle }: Props = $props();

  let words = $state<SavedWord[]>([]);
  let loading = $state(true);
  let search = $state('');
  let selectedTag = $state<ExamTag | 'all'>('all');
  let expandedWords = $state<Set<string>>(new Set());

  // Undo toast for removed word
  let removedWord = $state<SavedWord | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | null = null;

  const EXAM_ORDER: ExamTag[] = ['zk', 'gk', 'cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre'];

  async function refresh() {
    words = await listSavedWords();
    loading = false;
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

  let filteredWords = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return words.filter((w) => {
      if (selectedTag !== 'all' && !w.entry.tags.includes(selectedTag)) return false;
      if (!q) return true;
      if (w.word.toLowerCase().includes(q)) return true;
      if (w.entry.senses.some((s) => s.meaning.toLowerCase().includes(q))) return true;
      if (w.contexts.some((c) => c.sentence.toLowerCase().includes(q))) return true;
      return false;
    });
  });

  function toggleExpand(word: string) {
    const next = new Set(expandedWords);
    if (next.has(word)) next.delete(word);
    else next.add(word);
    expandedWords = next;
  }

  async function handleRemove(w: SavedWord) {
    // Snapshot plain data before deleting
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
  }

  function firstSenseText(w: SavedWord): string {
    const first = w.entry.senses[0];
    if (!first) return '暂无释义';
    return first.pos ? `${first.pos} ${first.meaning}` : first.meaning;
  }
</script>

<div class="page">
  <header class="page-head">
    <div>
      <h1 class="page-title">词本</h1>
      <p class="page-subtitle">
        {#if words.length > 0}
          已收藏 {words.length} 个单词，阅读所有文章时会自动标出蓝色下划线。
        {:else}
          收藏的生词会带着出处原句留在这里，并在后续阅读中提醒你。
        {/if}
      </p>
    </div>
  </header>

  {#if words.length > 0}
    <div class="toolbar">
      <div class="search-wrap">
        <span class="search-icon" aria-hidden="true">
          <Icon name="search" size={16} />
        </span>
        <label class="sr-only" for="word-search">搜索单词或中文释义</label>
        <input
          id="word-search"
          type="search"
          class="field-input search-input"
          placeholder="搜索词头、释义或例句…"
          bind:value={search}
        />
      </div>

      {#if availableTags.length > 0}
        <div class="filter-chips" role="group" aria-label="按考试标签筛选">
          <button
            type="button"
            class="filter-chip"
            class:is-active={selectedTag === 'all'}
            onclick={() => (selectedTag = 'all')}
          >
            全部
          </button>
          {#each availableTags as tag}
            <button
              type="button"
              class="filter-chip"
              class:is-active={selectedTag === tag}
              onclick={() => (selectedTag = selectedTag === tag ? 'all' : tag)}
            >
              {EXAM_LABELS[tag]}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  {#if loading}
    <p class="empty-hint">正在加载词本…</p>
  {:else if words.length === 0}
    <div class="empty-state">
      <p class="empty-title">还没有收藏任何单词</p>
      <p class="empty-desc">
        打开书架里的任意文章，点击不认识的英文单词，再点卡片右上角的「收藏」（或按键盘 S 键），单词和当前句子就会一起存到这里。
      </p>
    </div>
  {:else if filteredWords.length === 0}
    <div class="empty-state">
      <p class="empty-title">没有匹配的单词</p>
      <p class="empty-desc">试试清空搜索关键词或切换考试标签。</p>
    </div>
  {:else}
    <ul class="word-list">
      {#each filteredWords as item (item.word)}
        {@const isExpanded = expandedWords.has(item.word)}
        <li class="word-row">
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
                {#if item.entry.phonetic}
                  <span class="word-phonetic">/{item.entry.phonetic}/</span>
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

              <p class="word-sense">{firstSenseText(item)}</p>

              <div class="word-tags-row">
                {#each item.entry.tags as tag}
                  <span class="exam-chip">{EXAM_LABELS[tag] ?? tag}</span>
                {/each}
                <span class="context-count">{item.contexts.length} 处语境</span>
              </div>
            </div>

            <div class="word-actions">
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
              {#if item.entry.senses.length > 1}
                <ul class="full-senses">
                  {#each item.entry.senses as sense}
                    <li>
                      {#if sense.pos}
                        <span class="sense-pos">{sense.pos}</span>
                      {/if}
                      <span>{sense.meaning}</span>
                    </li>
                  {/each}
                </ul>
              {/if}

              <ul class="context-list">
                {#each item.contexts as ctx}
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
                {/each}
              </ul>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

{#if removedWord}
  <div class="undo-toast" role="status" aria-live="polite">
    <span>已移除 “{removedWord.entry.word}”</span>
    <button type="button" class="undo-btn" onclick={undoRemove}>撤销</button>
  </div>
{/if}

<style>
  .page {
    max-width: 780px;
    width: 100%;
    margin: 0 auto;
    padding: 32px 24px 64px;
  }

  .page-head {
    margin-bottom: 20px;
  }

  .page-title {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.015em;
  }

  .page-subtitle {
    margin: 4px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .toolbar {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 20px;
  }

  .search-wrap {
    position: relative;
  }

  .search-icon {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    padding-left: 34px;
  }

  .filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .filter-chip {
    padding: 3px 10px;
    font-size: 12.5px;
    border-radius: 5px;
    border: 1px solid var(--rule);
    background: var(--surface);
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
    background: var(--blue-wash);
    border-color: color-mix(in srgb, var(--blue-pencil) 40%, transparent);
    color: var(--blue-pencil);
    font-weight: 500;
  }

  .word-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--rule);
  }

  .word-row {
    border-bottom: 1px solid var(--rule);
    padding: 14px 2px;
  }

  .word-row-main {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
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
    font-family: var(--font-serif);
    font-size: 20px;
    font-weight: 500;
    color: var(--ink);
    text-align: left;
  }

  .word-headword:hover {
    color: var(--blue-pencil);
  }

  .word-phonetic {
    font-size: 13px;
    color: var(--ink-3);
  }

  .speak-btn {
    width: 24px;
    height: 24px;
    color: var(--blue-pencil);
    vertical-align: middle;
  }

  .word-sense {
    margin: 4px 0 8px;
    font-size: 14px;
    color: var(--ink-2);
    line-height: 1.5;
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
  }

  .word-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .remove-btn {
    opacity: 0.65;
  }

  .word-row:hover .remove-btn,
  .remove-btn:focus-visible {
    opacity: 1;
  }

  .contexts-panel {
    margin-top: 12px;
    padding: 12px 14px;
    background: var(--surface);
    border: 1px solid var(--rule);
    border-radius: 6px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .full-senses {
    margin: 0;
    padding: 0 0 8px;
    list-style: none;
    border-bottom: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13.5px;
  }

  .sense-pos {
    font-family: var(--font-serif);
    font-style: italic;
    color: var(--ink-3);
    margin-right: 6px;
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
    gap: 3px;
  }

  .context-sentence {
    margin: 0;
    font-family: var(--font-serif);
    font-size: 15px;
    line-height: 1.6;
    color: var(--ink);
  }

  .context-source {
    align-self: flex-start;
    font-size: 12px;
    color: var(--blue-pencil);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .empty-state {
    padding: 40px 20px;
    text-align: center;
    border: 1px dashed var(--rule-strong);
    border-radius: 8px;
  }

  .empty-title {
    margin: 0 0 6px;
    font-size: 16px;
    font-weight: 500;
  }

  .empty-desc,
  .empty-hint {
    margin: 0 auto;
    max-width: 460px;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .undo-toast {
    position: fixed;
    right: 24px;
    bottom: 24px;
    z-index: 45;
    display: inline-flex;
    align-items: center;
    gap: 14px;
    padding: 10px 15px;
    background: var(--ink);
    color: var(--paper);
    border-radius: 8px;
    font-size: 13.5px;
    box-shadow: var(--shadow-card);
  }

  .undo-btn {
    color: var(--blue-wash-strong);
    font-weight: 600;
  }

  @media (prefers-color-scheme: dark) {
    .undo-btn {
      color: var(--blue-pencil);
    }
  }

  @media (max-width: 719px) {
    .page {
      padding: 20px 16px 32px;
    }

    .undo-toast {
      left: 16px;
      right: 16px;
      bottom: calc(var(--tabbar-height) + 14px);
      justify-content: space-between;
    }
  }
</style>

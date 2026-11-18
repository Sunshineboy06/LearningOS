<script lang="ts">
  import {
    dueWords,
    listSavedWords,
    previewIntervals,
    reviewWord,
    speakWord,
    ttsSupported,
    type Rating,
    type SavedWord
  } from '../lib';
  import { EXAM_LABELS, formatDueDelta } from '../components/format';
  import Icon from '../components/Icon.svelte';
  import TextHighlight from '../components/TextHighlight.svelte';

  interface Props {
    onOpenArticle: (id: string) => void;
    onGoLibrary: () => void;
    onReviewed: () => void;
  }

  let { onOpenArticle, onGoLibrary, onReviewed }: Props = $props();

  let queue = $state<SavedWord[]>([]);
  let loading = $state(true);
  let revealed = $state(false);
  let submitting = $state(false);
  let reviewedCount = $state(0);
  let totalSaved = $state(0);
  let nextDueAt = $state<number | null>(null);
  let reviewError = $state('');
  let cardKey = $state(0);

  const RATINGS: { rating: Rating; label: string; keyHint: string; tone: string }[] = [
    { rating: 1, label: '重来', keyHint: '1', tone: 'again' },
    { rating: 2, label: '困难', keyHint: '2', tone: 'hard' },
    { rating: 3, label: '良好', keyHint: '3', tone: 'good' },
    { rating: 4, label: '简单', keyHint: '4', tone: 'easy' }
  ];

  async function loadDue() {
    loading = true;
    reviewError = '';
    const [due, all] = await Promise.all([dueWords(), listSavedWords()]);
    queue = due;
    totalSaved = all.length;
    nextDueAt = computeNextDue(all);
    revealed = false;
    loading = false;
  }

  function computeNextDue(words: SavedWord[]): number | null {
    if (words.length === 0) return null;
    let earliest = Infinity;
    for (const w of words) {
      if (w.srs.due < earliest) earliest = w.srs.due;
    }
    return Number.isFinite(earliest) ? earliest : null;
  }

  $effect(() => {
    void loadDue();
  });

  let current = $derived(queue[0] ?? null);
  let intervals = $derived(current ? previewIntervals(current) : null);

  async function rate(rating: Rating) {
    if (!current || submitting) return;
    submitting = true;
    reviewError = '';
    try {
      await reviewWord(current.word, rating);
      reviewedCount += 1;
      queue = queue.slice(1);
      revealed = false;
      cardKey += 1;
      onReviewed();
      if (queue.length === 0) {
        const all = await listSavedWords();
        totalSaved = all.length;
        nextDueAt = computeNextDue(all);
      }
    } catch (err) {
      reviewError = err instanceof Error ? err.message : '记录复习结果失败，请重试。';
    } finally {
      submitting = false;
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!current || submitting) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }

    if (e.code === 'Space' && !revealed) {
      e.preventDefault();
      revealed = true;
      return;
    }

    if (revealed && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
      e.preventDefault();
      void rate(Number(e.key) as Rating);
    }
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

<div class="page">
  <header class="page-head">
    <h1 class="page-title">复习</h1>
    {#if !loading && current}
      <span class="due-counter">剩余 <b>{queue.length}</b> 词</span>
    {/if}
  </header>

  {#if loading}
    <p class="status-text">正在检查待复习单词…</p>
  {:else if current}
    {#key `${current.word}-${cardKey}`}
      <section class="review-card" aria-label="复习卡片">
        <div class="card-top">
          <div class="word-title-row">
            <h2 class="hw">{current.entry.word}</h2>
            {#if current.entry.phonetic}
              <span class="ipa">/{current.entry.phonetic}/</span>
            {/if}
            {#if ttsSupported()}
              <button
                type="button"
                class="icon-btn speak-btn"
                aria-label="朗读单词发音"
                title="发音"
                onclick={() => speakWord(current.entry.word)}
              >
                <Icon name="volume" size={17} />
              </button>
            {/if}
          </div>

          {#if current.contexts[0]}
            <div class="prompt-sentence">
              <p class="sentence-body">
                <TextHighlight
                  sentence={current.contexts[0].sentence}
                  forms={current.entry.forms}
                  blank={!revealed}
                />
              </p>
              {#if revealed && current.contexts[0].articleId}
                <button
                  type="button"
                  class="sentence-source"
                  onclick={() => onOpenArticle(current.contexts[0].articleId)}
                >
                  出自：{current.contexts[0].articleTitle || '原文章'}
                </button>
              {/if}
            </div>
          {/if}
        </div>

        {#if !revealed}
          <div class="reveal-area">
            <button
              type="button"
              class="btn btn-primary reveal-btn"
              onclick={() => (revealed = true)}
            >
              显示释义 <span class="key-hint">Space</span>
            </button>
          </div>
        {:else}
          <div class="answer-area">
            <ul class="senses">
              {#each current.entry.senses as sense}
                <li class="sense-item">
                  {#if sense.pos}
                    <em>{sense.pos}</em>
                  {/if}
                  <span>{sense.meaning}</span>
                </li>
              {/each}
            </ul>

            {#if current.entry.tags.length > 0}
              <div class="tag-row">
                {#each current.entry.tags as tag}
                  <span class="exam-chip">{EXAM_LABELS[tag] ?? tag}</span>
                {/each}
              </div>
            {/if}

            {#if reviewError}
              <p class="alert alert-error" role="alert">{reviewError}</p>
            {/if}

            <div class="rating-grid" role="group" aria-label="回忆程度评分">
              {#each RATINGS as item}
                <button
                  type="button"
                  class="rate-btn tone-{item.tone}"
                  disabled={submitting}
                  onclick={() => rate(item.rating)}
                >
                  <span class="rate-label">
                    {item.label}
                    <kbd class="rate-kbd">{item.keyHint}</kbd>
                  </span>
                  <span class="rate-interval">{intervals?.[item.rating] ?? ''}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </section>
    {/key}
  {:else}
    <div class="done-card tile-card">
      {#if totalSaved === 0}
        <p class="done-title">词本里还没有单词</p>
        <p class="done-desc">先去读一篇文章，点击并收藏不认识的词，之后就能按记忆曲线在这里复习。</p>
        <button type="button" class="btn btn-primary" onclick={onGoLibrary}>去书架读文章</button>
      {:else}
        <p class="done-title">
          {reviewedCount > 0 ? `本轮已完成，复习了 ${reviewedCount} 个词` : '当前没有到期的单词'}
        </p>
        {#if nextDueAt !== null}
          <p class="done-desc">下一次复习时间：{formatDueDelta(nextDueAt)}</p>
        {/if}
        <button type="button" class="btn btn-accent" onclick={onGoLibrary}>回书架继续阅读</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .page {
    max-width: 660px;
    width: 100%;
    margin: 0 auto;
    padding: 28px 24px 72px;
  }

  .page-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 34px;
  }

  .page-title {
    margin: 0;
    font-family: var(--serif);
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .due-counter {
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .due-counter b {
    color: var(--green-800);
    font-weight: 600;
  }

  .status-text {
    font-size: 14px;
    color: var(--ink-2);
  }

  /* Index card style matching final-home .card */
  .review-card {
    position: relative;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 4px 16px 16px 16px;
    padding: 26px 28px 24px;
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 20px;
    animation: card-enter var(--duration-card) var(--ease-out-spring);
  }

  .review-card::before {
    content: '复习词卡';
    position: absolute;
    top: -25px;
    left: -1px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
    font-size: 12px;
    font-weight: 500;
    padding: 4px 14px 7px;
    border-radius: 8px 8px 0 0;
    line-height: 1.2;
  }

  @keyframes card-enter {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .card-top {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .word-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 10px;
  }

  .hw {
    margin: 0;
    font-family: var(--serif);
    font-style: italic;
    font-size: 34px;
    font-weight: 600;
    font-variation-settings: 'opsz' 36;
    line-height: 1.12;
    color: var(--green-800);
    word-break: break-word;
  }

  .ipa {
    font-size: 14px;
    color: var(--ink-2);
  }

  .speak-btn {
    color: var(--green-500);
    align-self: center;
  }

  .prompt-sentence {
    padding: 14px 16px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 12px;
  }

  .sentence-body {
    margin: 0;
    font-family: var(--serif);
    font-size: 17px;
    line-height: 1.7;
    color: var(--ink);
  }

  .sentence-source {
    margin-top: 8px;
    font-size: 12px;
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .reveal-area {
    display: flex;
    justify-content: flex-start;
  }

  .reveal-btn {
    min-height: 42px;
    padding: 10px 22px;
  }

  .key-hint {
    font-size: 11px;
    opacity: 0.78;
    padding: 1px 6px;
    border-radius: 4px;
    border: 1px solid currentColor;
  }

  .answer-area {
    padding-top: 16px;
    border-top: 1px dashed var(--rule);
    display: flex;
    flex-direction: column;
    gap: 14px;
    animation: answer-fade var(--duration-fast) ease-out;
  }

  @keyframes answer-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .senses {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .sense-item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 15px;
    line-height: 1.65;
  }

  .sense-item em {
    font-family: var(--serif);
    font-style: italic;
    font-size: 14px;
    color: var(--brass-ink);
    min-width: 26px;
  }

  .tag-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .rating-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 9px;
    padding-top: 4px;
  }

  .rate-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 11px 8px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      transform var(--duration-fast) ease;
  }

  .rate-btn:hover:not(:disabled) {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    transform: translateY(-1px);
  }

  .rate-btn.tone-again:hover:not(:disabled) {
    border-color: var(--danger);
    background: var(--danger-wash);
  }

  .rate-btn.tone-hard:hover:not(:disabled) {
    border-color: var(--brass);
    background: var(--brass-wash);
  }

  .rate-btn.tone-good:hover:not(:disabled),
  .rate-btn.tone-easy:hover:not(:disabled) {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .rate-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .rate-kbd {
    font-family: var(--sans);
    font-size: 11px;
    font-weight: 500;
    color: var(--ink-3);
  }

  .rate-interval {
    font-size: 12px;
    color: var(--ink-2);
  }

  .done-card {
    padding: 46px 28px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .done-title {
    margin: 0;
    font-family: var(--serif);
    font-size: 20px;
    font-weight: 600;
    color: var(--ink);
  }

  .done-desc {
    margin: 0 0 6px;
    max-width: 390px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 36px;
    }

    .page-title {
      font-size: 24px;
    }

    .review-card {
      padding: 20px 18px;
    }

    .hw {
      font-size: 30px;
    }

    .rating-grid {
      grid-template-columns: repeat(2, 1fr);
    }

    .key-hint,
    .rate-kbd {
      display: none;
    }
  }
</style>

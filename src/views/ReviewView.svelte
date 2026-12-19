<script lang="ts">
  import { onDestroy } from 'svelte';
  import StudyArt from '../components/StudyArt.svelte';
  import {
    dueFlashcardCount,
    dueFlashcards,
    dueWords,
    listSavedWords,
    previewFlashcardIntervals,
    previewIntervals,
    reviewFlashcard,
    reviewWord,
    speakWord,
    stopSpeaking,
    ttsSupported,
    type Flashcard,
    type Rating,
    type SavedWord
  } from '../lib';
  import { EXAM_LABELS, formatDueDelta } from '../components/format';
  import Icon from '../components/Icon.svelte';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';
  import TextHighlight from '../components/TextHighlight.svelte';
  import VocabListStudy from '../components/VocabListStudy.svelte';

  interface Props {
    tab?: Tab;
    onSwitch: (tab: Tab) => void;
    onOpenArticle: (id: string, page?: number) => void;
    onGoLibrary: () => void;
    onReviewed: () => void;
  }

  let { tab = 'all', onSwitch, onOpenArticle, onGoLibrary, onReviewed }: Props = $props();

  type Tab = 'all' | 'words' | 'cards';

  let wordQueue = $state<SavedWord[]>([]);
  let cardQueue = $state<Flashcard[]>([]);
  let wordDueTotal = $state(0);
  let cardDueTotal = $state(0);
  let loading = $state(true);
  let view = $state<'card' | 'list'>('card');
  let revealed = $state(false);
  let submitting = $state(false);
  let reviewedWords = $state(0);
  let reviewedCards = $state(0);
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

  const TABS: { id: Tab; label: string }[] = [
    { id: 'all', label: '全部到期' },
    { id: 'words', label: '英语词本' },
    { id: 'cards', label: '知识闪卡' }
  ];

  async function loadDue() {
    loading = true;
    reviewError = '';
    try {
      const [due, cards, all, cardCount] = await Promise.all([
        dueWords(),
        dueFlashcards(),
        listSavedWords(),
        dueFlashcardCount()
      ]);
      wordQueue = due;
      cardQueue = cards;
      wordDueTotal = due.length;
      cardDueTotal = cardCount;
      totalSaved = all.length;
      nextDueAt = computeNextDue(all);
      revealed = false;
    } catch (err) {
      reviewError = err instanceof Error ? err.message : '加载待复习内容失败，请重试。';
    } finally {
      loading = false;
    }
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

  $effect(() => {
    void tab;
    revealed = false;
    reviewError = '';
    view = 'card';
    stopSpeaking();
  });

  // 「全部到期」先词后卡；其余 Tab 只看对应队列。
  let currentWord = $derived(tab === 'cards' ? null : (wordQueue[0] ?? null));
  let currentCard = $derived(
    tab === 'words' ? null : currentWord ? null : (cardQueue[0] ?? null)
  );

  // A word card is read aloud once when it appears; switching cards or leaving stops it.
  $effect(() => {
    const word = view === 'card' && currentWord ? currentWord.word : undefined;
    if (!word) return;
    speakWord(word);
    return () => stopSpeaking();
  });

  // Once the word list is finished, return to the card view (for knowledge flashcards or done state).
  $effect(() => {
    if (view === 'list' && !loading && wordQueue.length === 0) view = 'card';
  });

  onDestroy(() => stopSpeaking());
  let remaining = $derived(
    tab === 'words'
      ? wordQueue.length
      : tab === 'cards'
        ? cardQueue.length
        : wordQueue.length + cardQueue.length
  );

  let intervals = $derived(
    currentWord
      ? previewIntervals(currentWord)
      : currentCard
        ? previewFlashcardIntervals(currentCard)
        : null
  );

  async function refreshCounts() {
    const [words, cards, all, cardCount] = await Promise.all([
      dueWords(),
      dueFlashcards(),
      listSavedWords(),
      dueFlashcardCount()
    ]);
    wordQueue = words;
    cardQueue = cards;
    wordDueTotal = words.length;
    cardDueTotal = cardCount;
    totalSaved = all.length;
    nextDueAt = computeNextDue(all);
  }

  async function rate(rating: Rating) {
    if (submitting) return;
    if (!currentWord && !currentCard) return;
    submitting = true;
    reviewError = '';
    try {
      if (currentWord) {
        await reviewWord(currentWord.word, rating);
        reviewedWords += 1;
        wordQueue = wordQueue.slice(1);
      } else if (currentCard) {
        await reviewFlashcard(currentCard.id, rating);
        reviewedCards += 1;
        cardQueue = cardQueue.slice(1);
      }
      revealed = false;
      cardKey += 1;
      onReviewed();
      if (wordQueue.length === 0 && cardQueue.length === 0) {
        await refreshCounts();
      } else {
        wordDueTotal = wordQueue.length;
        cardDueTotal = cardQueue.length;
      }
    } catch (err) {
      reviewError = err instanceof Error ? err.message : '记录复习结果失败，请重试。';
    } finally {
      submitting = false;
    }
  }

  async function rateListWord(word: string, rating: Rating) {
    await reviewWord(word, rating);
    reviewedWords += 1;
    wordQueue = wordQueue.filter((w) => w.word !== word);
    wordDueTotal = wordQueue.length;
    cardDueTotal = cardQueue.length;
    onReviewed();
    if (wordQueue.length === 0 && cardQueue.length === 0) await refreshCounts();
  }

  function setView(next: 'card' | 'list') {
    if (view === next) return;
    stopSpeaking();
    view = next;
    revealed = false;
    reviewError = '';
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (view === 'list') return;
    if (!currentWord && !currentCard) return;
    if (submitting || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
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

  function tabCount(id: Tab): number {
    return id === 'all' ? wordDueTotal + cardDueTotal : id === 'words' ? wordDueTotal : cardDueTotal;
  }

  let allDone = $derived(!currentWord && !currentCard);
  let reviewedTotal = $derived(reviewedWords + reviewedCards);
</script>

<svelte:window onkeydown={handleKeyDown} />

<div class="page">
  <header class="page-head">
    <h2 class="page-title">今日复习</h2>
    {#if !loading && !allDone}
      <span class="due-counter">剩余 <b>{remaining}</b> 项</span>
    {/if}
  </header>

  <div class="tab-row" role="tablist" aria-label="复习类型">
    {#each TABS as item (item.id)}
      <button
        type="button"
        role="tab"
        class="tab-btn"
        class:is-active={tab === item.id}
        aria-selected={tab === item.id}
        onclick={() => onSwitch(item.id)}
      >
        <span>{item.label}</span>
        <span class="tab-count">{tabCount(item.id)}</span>
      </button>
    {/each}
  </div>

  {#if tab !== 'cards' && wordQueue.length > 0}
    <div class="view-bar" role="group" aria-label="单词背诵方式">
      <button
        type="button"
        class="btn btn-sm"
        class:is-active={view === 'card'}
        aria-pressed={view === 'card'}
        onclick={() => setView('card')}
      >卡片背诵</button>
      <button
        type="button"
        class="btn btn-sm"
        class:is-active={view === 'list'}
        aria-pressed={view === 'list'}
        onclick={() => setView('list')}
      >列表背诵</button>
    </div>
  {/if}

  {#if loading}
    <p class="status-text">正在检查待复习内容…</p>
  {:else if view === 'list' && tab !== 'cards' && wordQueue.length > 0}
    <VocabListStudy words={wordQueue} onRate={rateListWord} emptyText="没有待复习的单词。" />
  {:else if currentWord}
    {#key `${currentWord.word}-${cardKey}`}
      <section class="review-card" aria-label="复习卡片">
        <div class="card-top">
          <div class="word-title-row">
            <h2 class="hw">{currentWord.entry.word}</h2>
            {#if currentWord.entry.phonetic}
              <span class="ipa">/{currentWord.entry.phonetic}/</span>
            {/if}
            {#if ttsSupported()}
              <button
                type="button"
                class="icon-btn speak-btn"
                aria-label="朗读单词发音"
                title="发音"
                onclick={() => speakWord(currentWord.entry.word)}
              >
                <Icon name="volume" size={17} />
              </button>
            {/if}
          </div>

          {#if currentWord.contexts[0]?.sentence}
            <div class="prompt-sentence">
              <p class="sentence-body">
                <TextHighlight
                  sentence={currentWord.contexts[0].sentence}
                  forms={currentWord.entry.forms}
                  blank={!revealed}
                />
              </p>
              {#if revealed && currentWord.contexts[0].articleId}
                <button
                  type="button"
                  class="sentence-source"
                  onclick={() => onOpenArticle(currentWord.contexts[0].articleId)}
                >
                  出自：{currentWord.contexts[0].articleTitle || '原文章'}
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
            ><Icon name="eye" size={16} />
              显示释义 <span class="key-hint">Space</span>
            </button>
          </div>
        {:else}
          <div class="answer-area">
            <ul class="senses">
              {#each currentWord.entry.senses as sense}
                <li class="sense-item">
                  {#if sense.pos}
                    <em>{sense.pos}</em>
                  {/if}
                  <span>{sense.meaning}</span>
                </li>
              {/each}
            </ul>

            {#if currentWord.entry.tags.length > 0}
              <div class="tag-row">
                {#each currentWord.entry.tags as tag}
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
  {:else if currentCard}
    {#key `${currentCard.id}-${cardKey}`}
      <section class="review-card is-flashcard" aria-label="知识闪卡">
        <div class="card-top">
          <h2 class="card-front">{currentCard.front}</h2>

          <div class="source-row">
            {#if currentCard.articleId}
              <button
                type="button"
                class="sentence-source"
                onclick={() => onOpenArticle(currentCard.articleId ?? '', currentCard.page)}
              >
                出自：{currentCard.articleTitle || '原文章'}{currentCard.page
                  ? ` · 第 ${currentCard.page} 页`
                  : ''}
              </button>
            {:else if currentCard.articleTitle}
              <span class="source-static">出自：{currentCard.articleTitle}</span>
            {:else}
              <span class="source-static">手动添加的闪卡</span>
            {/if}
          </div>

          {#if currentCard.tags && currentCard.tags.length > 0}
            <div class="tag-row">
              {#each currentCard.tags as tag}
                <span class="exam-chip">{tag}</span>
              {/each}
            </div>
          {/if}
        </div>

        {#if !revealed}
          <div class="reveal-area">
            <button
              type="button"
              class="btn btn-primary reveal-btn"
              onclick={() => (revealed = true)}
            ><Icon name="eye" size={16} />
              翻到背面 <span class="key-hint">Space</span>
            </button>
          </div>
        {:else}
          <div class="answer-area">
            <div class="card-back">
              <SafeMarkdown source={currentCard.back} diagrams={true} />
            </div>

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
      <StudyArt kind="review" />
      {#if tab === 'cards' && cardDueTotal === 0}
        <p class="done-title">当前没有到期的知识闪卡</p>
        <p class="done-desc">在阅读时用划词工具条的「摘录入库」或问答面板的「转成复习卡」，就能把重点变成闪卡。</p>
        <button type="button" class="btn btn-primary" onclick={onGoLibrary}><Icon name="library" size={16} />去书架读文章</button>
      {:else if totalSaved === 0 && cardDueTotal === 0}
        <p class="done-title">词本里还没有单词</p>
        <p class="done-desc">先去读一篇文章，点击并收藏不认识的词，之后就能按记忆曲线在这里复习。</p>
        <button type="button" class="btn btn-primary" onclick={onGoLibrary}><Icon name="library" size={16} />去书架读文章</button>
      {:else}
        <p class="done-title">
          {reviewedTotal > 0
            ? `本轮已完成，复习了 ${reviewedWords} 个词、${reviewedCards} 张闪卡`
            : '当前没有到期的复习内容'}
        </p>
        {#if nextDueAt !== null}
          <p class="done-desc">下一次复习时间：{formatDueDelta(nextDueAt)}</p>
        {/if}
        <button type="button" class="btn btn-accent" onclick={onGoLibrary}><Icon name="back" size={16} />回书架继续阅读</button>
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
    font-family: var(--font-display);
    font-size: clamp(32px, 3.2vw, 43.7px); line-height: 1.1;
    font-weight: 700;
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

  /* ---- 三态 Tab ---- */
  .tab-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 18px;
  }

  .view-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 26px;
  }

  .view-bar .btn.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
    font-weight: 650;
  }

  .tab-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 14px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 13.5px;
    font-weight: 500;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .tab-btn:hover {
    color: var(--ink);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
  }

  .tab-btn.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .tab-count {
    display: inline-grid;
    place-items: center;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 99px;
    background: var(--paper-2);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--ink-2);
  }

  .tab-btn.is-active .tab-count {
    background: var(--card);
    color: var(--green-800);
  }

  /* ---- 知识闪卡 ---- */
  .review-card.is-flashcard::before {
    content: '知识闪卡';
  }

  .card-front {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    line-height: 1.45;
    color: var(--ink);
    word-break: break-word;
  }

  .source-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .source-static {
    font-size: 12px;
    color: var(--ink-3);
  }

  .card-back {
    font-size: 15.5px;
    line-height: 1.7;
    color: var(--ink);
    overflow-wrap: anywhere;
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
    font-family: var(--font-display);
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
    font-family: var(--font-display);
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
    font-family: var(--font-display);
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
    font-family: var(--font-display);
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

<script lang="ts">
  import { iceCue } from '../iceVoiceEvents';
  import { onDestroy } from 'svelte';
  import StudyArt from '../components/StudyArt.svelte';
  import Guide from '../components/Guide.svelte';
  import { announceSubview } from '../components/tour/tour-events';
  import {
    dueWords,
    listSavedWords,
    lookupLearnerExtension,
    matchContextSense,
    previewIntervals,
    reviewWord,
    speakWord,
    stopSpeaking,
    ttsSupported,
    type DictContextMatch,
    type DictLearnerExtension,
    type Rating,
    type SavedWord
  } from '../lib';
  import { EXAM_LABELS, formatDueDelta } from '../components/format';
  import Icon from '../components/Icon.svelte';
  import TextHighlight from '../components/TextHighlight.svelte';
  import VocabListStudy from '../components/VocabListStudy.svelte';
  import VocabImmersive from '../components/VocabImmersive.svelte';
  import VocabStudyLauncher from '../components/VocabStudyLauncher.svelte';
  import {
    cleanMeaning,
    phoneticText,
    shapeEntry
  } from '../components/english/dictionary/senses';
  import LearnerExtension from '../components/english/dictionary/LearnerExtension.svelte';
  import Tilt from '../components/motion/Tilt.svelte';
  import { openWordInCoach } from '../components/english/coach/handoff';

  interface Props {
    onOpenArticle: (id: string, page?: number) => void;
    onGoLibrary: () => void;
    onReviewed: () => void;
    /** When present, the finished round offers returning to where it was opened from (e.g. 今天). */
    onGoDone?: () => void;
    doneBackLabel?: string;
  }

  let { onOpenArticle, onGoLibrary, onReviewed, onGoDone, doneBackLabel = '返回今天' }: Props = $props();

  let wordQueue = $state<SavedWord[]>([]);
  let loading = $state(true);
  let view = $state<'card' | 'list'>('card');
  let immersive = $state(false);
  let roundTotal = $state(0);
  let revealed = $state(false);
  let submitting = $state(false);
  let reviewedWords = $state(0);
  let totalSaved = $state(0);
  let nextDueAt = $state<number | null>(null);
  let reviewError = $state('');
  let loadError = $state('');
  let cardKey = $state(0);
  let autoEntered = false;

  const RATINGS: { rating: Rating; label: string; keyHint: string; tone: string }[] = [
    { rating: 1, label: '重来', keyHint: '1', tone: 'again' },
    { rating: 2, label: '困难', keyHint: '2', tone: 'hard' },
    { rating: 3, label: '良好', keyHint: '3', tone: 'good' },
    { rating: 4, label: '简单', keyHint: '4', tone: 'easy' }
  ];

  async function loadDue() {
    loading = true;
    reviewError = '';
    loadError = '';
    try {
      const [due, all] = await Promise.all([dueWords(), listSavedWords()]);
      wordQueue = due;
      roundTotal = due.length;
      totalSaved = all.length;
      nextDueAt = computeNextDue(all);
      revealed = false;
      // 生词复习入口默认直达卡片模式，少一步选模式；退出后仍可在列表/卡片之间切换。
      if (due.length > 0 && !autoEntered) {
        autoEntered = true;
        view = 'card';
        immersive = true;
      }
    } catch (err) {
      loadError = err instanceof Error && err.message ? err.message : '加载待复习内容失败，请重试。';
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
    if (immersive) announceSubview('vocabImmersive');
  });

  let currentWord = $derived(wordQueue[0] ?? null);
  let currentExt = $state<DictLearnerExtension | null>(null);
  let currentExtLoading = $state(false);
  let currentContextMatch = $state<DictContextMatch | null>(null);
  let currentWordIpa = $derived(
    currentWord
      ? phoneticText(currentWord.entry.phonetic) ||
        phoneticText(currentExt?.pronunciations?.[0]?.ipa)
      : ''
  );
  let currentWordShape = $derived(currentWord ? shapeEntry(currentWord.entry) : null);

  $effect(() => {
    const entry = currentWord?.entry;
    const word = entry?.word;
    const sentence = currentWord?.contexts[0]?.sentence ?? '';
    if (!entry || !word) {
      currentExt = null;
      currentExtLoading = false;
      currentContextMatch = null;
      return;
    }
    let active = true;
    currentExt = null;
    currentExtLoading = true;
    currentContextMatch = null;
    void lookupLearnerExtension(word)
      .then(async (ext) => {
        if (!active) return;
        currentExt = ext;
        if (sentence) {
          const matched = await matchContextSense(entry, sentence, ext);
          if (active) currentContextMatch = matched;
        }
      })
      .catch(() => {
        if (active) {
          currentExt = null;
          currentContextMatch = null;
        }
      })
      .finally(() => {
        if (active) currentExtLoading = false;
      });
    return () => {
      active = false;
    };
  });

  // A word card is read aloud once when it appears; switching cards or leaving stops it.
  $effect(() => {
    const word = immersive && view === 'card' && currentWord ? currentWord.word : undefined;
    if (!word) return;
    speakWord(word);
    return () => stopSpeaking();
  });

  // Once the round is finished (or the list empties), leave immersion and show the done state.
  $effect(() => {
    if (loading || wordQueue.length > 0) return;
    if (view === 'list') view = 'card';
    if (immersive) {
      immersive = false;
      revealed = false;
    }
  });

  onDestroy(() => stopSpeaking());

  let intervals = $derived(currentWord ? previewIntervals(currentWord) : null);

  async function refreshCounts() {
    const [words, all] = await Promise.all([dueWords(), listSavedWords()]);
    wordQueue = words;
    totalSaved = all.length;
    nextDueAt = computeNextDue(all);
  }

  async function rate(rating: Rating) {
    if (submitting) return;
    if (!currentWord) return;
    submitting = true;
    reviewError = '';
    try {
      await reviewWord(currentWord.word, rating);
      reviewedWords += 1;
      wordQueue = wordQueue.slice(1);
      revealed = false;
      cardKey += 1;
      onReviewed();
      if (wordQueue.length === 0) {
        await refreshCounts();
        if (!wordQueue.length) iceCue('review_03', 'english_18');
      } else {
        iceCue(...(rating === 1 ? ['english_16'] : ['english_17','english_08','english_15']));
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
    onReviewed();
    if (wordQueue.length === 0) await refreshCounts();
  }

  function setView(next: 'card' | 'list') {
    if (view === next) return;
    stopSpeaking();
    view = next;
    revealed = false;
    reviewError = '';
  }

  function enterImmersive(next: 'card' | 'list') {
    iceCue('today_14');
    if (!currentWord) return;
    stopSpeaking();
    view = next;
    revealed = false;
    reviewError = '';
    immersive = true;
  }

  function exitImmersive() {
    iceCue('today_15');
    stopSpeaking();
    immersive = false;
    revealed = false;
    reviewError = '';
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!immersive || view === 'list') return;
    if (!currentWord) return;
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
</script>

<svelte:window onkeydown={handleKeyDown} />

<div class="page" data-tour="vocab-review">
  <header class="page-head">
    <h2 class="page-title">今日复习 <Guide id={immersive ? 'vocabImmersive' : 'vocabReview'} /></h2>
    {#if !loading && wordQueue.length > 0}
      <span class="due-counter">剩余 <b>{wordQueue.length}</b> 词</span>
    {/if}
  </header>

  {#if loading}
    <p class="status-text">正在检查待复习内容…</p>
  {:else if loadError && wordQueue.length === 0}
    <div class="done-card tile-card" role="alert">
      <StudyArt kind="review" />
      <p class="done-title">复习内容加载失败</p>
      <p class="done-desc">{loadError}</p>
      <button type="button" class="btn btn-primary" onclick={() => void loadDue()}>
        <Icon name="rotate" size={16} />重试
      </button>
    </div>
  {:else if !immersive && wordQueue.length > 0}
    <VocabStudyLauncher
      title="选一种方式，进入专注复习"
      desc={`还有 ${wordQueue.length} 个到期单词。进入后会收起侧栏和页面其余内容，只留下这一轮复习；可随时退出。`}
      onCard={() => enterImmersive('card')}
      onList={() => enterImmersive('list')}
    />
  {:else if immersive && wordQueue.length > 0}
    <VocabImmersive
      title="今日复习"
      subtitle={reviewedWords > 0 ? `本轮已完成 ${reviewedWords} 个` : `${totalSaved} 个生词`}
      progressText={`剩余 ${wordQueue.length} 词`}
      progressPercent={roundTotal > 0 ? ((roundTotal - wordQueue.length) / roundTotal) * 100 : 0}
      mode={view}
      onModeChange={setView}
      onExit={exitImmersive}
    >
      {#if view === 'list'}
        <VocabListStudy words={wordQueue} onRate={rateListWord} emptyText="没有待复习的单词。" />
      {:else if currentWord}
    {#key `${currentWord.word}-${cardKey}`}
      <Tilt class="review-tilt" maxTilt={4} label="当前复习词卡">
      <div class="review-trail" role="group" aria-label="当前复习卡片">
      <section class="review-card" aria-label="复习卡片" data-tour="vocab-review-card">
        <div class="card-top">
          <div class="word-title-row">
            <h2 class="hw">{currentWord.entry.word}</h2>
            {#if currentWordIpa}
              <span class="ipa" lang="en">{currentWordIpa}</span>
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
            {#if currentWordShape && currentWordShape.common.length > 0}
              <ul class="senses" aria-label="中文释义">
                {#each currentWordShape.common as group, gi (group.pos + ':' + gi)}
                  {#each group.meanings as meaning, mi (mi)}
                    <li class="sense-item">
                      {#if mi === 0 && group.pos}
                        <em lang="en">{group.pos}</em>
                      {:else}
                        <span class="sense-indent" aria-hidden="true"></span>
                      {/if}
                      <span>{cleanMeaning(meaning)}</span>
                    </li>
                  {/each}
                {/each}
              </ul>
            {/if}
            {#if currentWordShape && currentWordShape.domain.length > 0}
              {#if currentWordShape.common.length > 0}
                <details class="domain-details">
                  <summary>专业释义 · {currentWordShape.domain.length}</summary>
                  <ul class="senses is-domain">
                    {#each currentWordShape.domain as itemSense, di (di)}
                      <li class="sense-item">
                        <em class="domain-tag">[{itemSense.label}]</em>
                        {#if itemSense.pos}<em lang="en">{itemSense.pos}</em>{/if}
                        <span>{cleanMeaning(itemSense.meaning)}</span>
                      </li>
                    {/each}
                  </ul>
                </details>
              {:else}
                <ul class="senses" aria-label="专业释义">
                  {#each currentWordShape.domain as itemSense, di (di)}
                    <li class="sense-item">
                      <em class="domain-tag">[{itemSense.label}]</em>
                      {#if itemSense.pos}<em lang="en">{itemSense.pos}</em>{/if}
                      <span>{cleanMeaning(itemSense.meaning)}</span>
                    </li>
                  {/each}
                </ul>
              {/if}
            {/if}
            {#if currentWordShape && currentWordShape.common.length === 0 && currentWordShape.domain.length === 0}
              <p class="v-hint">暂无释义</p>
            {/if}
            {#if currentExt || currentExtLoading}
              <LearnerExtension extension={currentExt} contextMatch={currentContextMatch} loading={currentExtLoading} compact />
            {/if}
            <div class="coach-study-row">
              <button
                type="button"
                class="btn btn-sm"
                onclick={() =>
                  openWordInCoach(currentWord.entry.word, {
                    sentence: currentWord.contexts[0]?.sentence,
                    articleId: currentWord.contexts[0]?.articleId,
                    articleTitle: currentWord.contexts[0]?.articleTitle,
                    defaultTitle: '词本'
                  })}
              >
                <Icon name="sparkles" size={14} />用 Coach 学这个词
              </button>
            </div>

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

            <div class="rating-grid" role="group" aria-label="回忆程度评分" data-tour="vocab-review-ratings">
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
      </div>
      </Tilt>
    {/key}
      {/if}
    </VocabImmersive>
  {:else if totalSaved === 0}
    <div class="done-card tile-card">
      <StudyArt kind="review" />
      <p class="done-title">词本里还没有单词</p>
      <p class="done-desc">先去读一篇文章，点击并收藏不认识的词，之后就能按记忆曲线在这里复习。</p>
      <button type="button" class="btn btn-primary" onclick={onGoLibrary}>
        <Icon name="library" size={16} />去书架读文章
      </button>
    </div>
  {:else}
    <div class="done-card tile-card">
      <StudyArt kind="review" />
      <p class="done-title">
        {reviewedWords > 0 ? `本轮已完成，复习了 ${reviewedWords} 个词` : '当前没有到期的英语生词'}
      </p>
      {#if nextDueAt !== null}
        <p class="done-desc">下一次复习时间：{formatDueDelta(nextDueAt)}</p>
      {:else}
        <p class="done-desc">到期的英语单词已经全部复习完了。</p>
      {/if}
      {#if onGoDone}
        <button type="button" class="btn btn-accent" onclick={onGoDone}>
          <Icon name="back" size={16} />{doneBackLabel}
        </button>
      {:else}
        <button type="button" class="btn btn-accent" onclick={onGoLibrary}>
          <Icon name="back" size={16} />回书架继续阅读
        </button>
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
    margin-bottom: 28px;
  }

  .page-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(32px, 3.2vw, 43.7px);
    line-height: 1.1;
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

  .review-trail {
    border-radius: 4px 16px 16px 16px;
  }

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
    color: var(--ink);
  }

  .sense-item em {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 14px;
    color: var(--brass-ink);
    min-width: 26px;
  }

  .sense-item em.domain-tag {
    min-width: 0;
    font-family: var(--sans);
    font-style: normal;
    font-size: 11.5px;
    line-height: 1.6;
    padding: 0 5px;
    border-radius: 5px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-3);
    white-space: nowrap;
  }

  .sense-indent {
    display: inline-block;
    width: 26px;
    flex: none;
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

  .domain-details .senses {
    margin-top: 8px;
  }

  .tag-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .coach-study-row {
    display: flex;
    margin: 10px 0 2px;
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

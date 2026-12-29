<script lang="ts">
  import { iceCue } from '../iceVoiceEvents';
  import { onDestroy } from 'svelte';
  import StudyArt from '../components/StudyArt.svelte';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import Tilt from '../components/motion/Tilt.svelte';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';
  import { formatDueDelta } from '../components/format';
  import { currentSourceHash, parseHash } from '../components/navigation';
  import {
    dueFlashcards,
    getFlashcard,
    getSpace,
    listFlashcards,
    previewFlashcardIntervals,
    reviewFlashcard,
    type Flashcard,
    type Rating
  } from '../lib';

  interface Props {
    spaceId?: string;
    cardId?: string;
    onOpenArticle: (id: string, page?: number) => void;
    onGoBack: () => void;
    onReviewed: () => void;
  }

  let { spaceId, cardId, onOpenArticle, onGoBack, onReviewed }: Props = $props();

  const cameFromToday = (() => {
    const source = currentSourceHash();
    if (!source) return false;
    try {
      return parseHash(source).name === 'today';
    } catch {
      return false;
    }
  })();

  const RATINGS: { rating: Rating; label: string; keyHint: string; tone: string }[] = [
    { rating: 1, label: '重来', keyHint: '1', tone: 'again' },
    { rating: 2, label: '困难', keyHint: '2', tone: 'hard' },
    { rating: 3, label: '良好', keyHint: '3', tone: 'good' },
    { rating: 4, label: '简单', keyHint: '4', tone: 'easy' }
  ];

  let queue = $state<Flashcard[]>([]);
  let allCount = $state(0);
  let loading = $state(true);
  let error = $state('');
  let revealed = $state(false);
  let submitting = $state(false);
  let reviewedCards = $state(0);
  let nextDueAt = $state<number | null>(null);
  let cardKey = $state(0);
  let spaceName = $state('');
  let loadSeq = 0;
  let targetMode = $state(false);
  let missingTarget = $state(false);

  let current = $derived(queue[0] ?? null);
  let intervals = $derived(current ? previewFlashcardIntervals(current) : null);

  function revealCard() {
    if (revealed) return;
    revealed = true;
    if (current && (current.srs.lapses > 0 || current.srs.reps > 2)) iceCue('review_06');
  }

  $effect(() => {
    void spaceId;
    const targetId = cardId?.trim() || undefined;
    const seq = ++loadSeq;
    spaceName = '';
    if (spaceId) {
      void getSpace(spaceId)
        .then((space) => {
          if (seq === loadSeq && space) spaceName = space.name;
        })
        .catch(() => {});
    }
    void loadQueue(seq, targetId);
  });

  onDestroy(() => {
    loadSeq += 1;
  });

  function computeNextDue(cards: Flashcard[]): number | null {
    let earliest = Infinity;
    for (const card of cards) {
      if (card.deletedAt !== undefined) continue;
      if (card.srs.due < earliest) earliest = card.srs.due;
    }
    return Number.isFinite(earliest) ? earliest : null;
  }

  async function loadQueue(seq = ++loadSeq, targetId = cardId?.trim() || undefined) {
    loading = true;
    error = '';
    revealed = false;
    missingTarget = false;
    targetMode = Boolean(targetId);
    try {
      if (targetId) {
        // A deep link can inspect any active card, even when it is not due. The optional space
        // only provides context (chip/back target); it does not restrict which card opens.
        const card = await getFlashcard(targetId).catch(() => undefined);
        if (seq !== loadSeq) return;
        if (!card || card.deletedAt !== undefined) {
          queue = [];
          allCount = 0;
          nextDueAt = null;
          missingTarget = true;
          return;
        }
        queue = [card];
        const all = await listFlashcards({}).catch(() => [card]);
        if (seq !== loadSeq) return;
        const active = all.filter((item) => item.deletedAt === undefined);
        allCount = active.length;
        nextDueAt = computeNextDue(active);
        return;
      }
      const filter = spaceId ? { spaceId } : {};
      const [due, all] = await Promise.all([
        dueFlashcards(Date.now(), filter),
        listFlashcards(filter)
      ]);
      if (seq !== loadSeq) return;
      queue = due.filter((item) => item.deletedAt === undefined);
      const active = all.filter((item) => item.deletedAt === undefined);
      allCount = active.length;
      nextDueAt = computeNextDue(active);
    } catch (err) {
      if (seq !== loadSeq) return;
      error = err instanceof Error ? err.message : '加载待复习闪卡失败，请重试。';
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  async function refreshAfterFinish() {
    try {
      const filter = spaceId ? { spaceId } : {};
      const all = await listFlashcards(filter);
      const active = all.filter((item) => item.deletedAt === undefined);
      allCount = active.length;
      nextDueAt = computeNextDue(active);
    } catch {
      // Keep the completion state even when the refresh fails.
    }
  }

  async function rate(rating: Rating) {
    if (submitting || !current) return;
    submitting = true;
    error = '';
    try {
      await reviewFlashcard(current.id, rating);
      reviewedCards += 1;
      queue = queue.slice(1);
      revealed = false;
      cardKey += 1;
      onReviewed();
      if (queue.length === 0) {
        await refreshAfterFinish();
        iceCue('review_07');
      } else if (rating === 1) iceCue('review_04');
      else if (rating >= 3) iceCue('review_05');
      else iceCue('review_02');
    } catch (err) {
      error = err instanceof Error ? err.message : '记录复习结果失败，请重试。';
    } finally {
      submitting = false;
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!current || loading || submitting) return;
    if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if (e.code === 'Space' && !revealed) {
      e.preventDefault();
      revealCard();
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
  <header class="page-head" data-tour="flashcards-head">
    <div class="head-main">
      <button type="button" class="back-btn" onclick={onGoBack}>
        <Icon name="back" size={15} />{cameFromToday ? '返回今天' : '返回'}
      </button>
      <div class="title-block">
        <p class="eyebrow">复习</p>
        <h1 class="page-title">知识闪卡 <Guide id="flashcards" /></h1>
      </div>
    </div>
    <div class="head-side">
      {#if spaceId && spaceName}
        <span class="space-chip">{spaceName}</span>
      {/if}
      {#if !loading && queue.length > 0 && !targetMode}
        <span class="due-counter">剩余 <b>{queue.length}</b> 张</span>
      {:else if !loading && targetMode && !missingTarget}
        <span class="space-chip">指定查看</span>
      {/if}
    </div>
  </header>

  {#if targetMode}
    <p class="scope-note">
      正在查看指定闪卡（即使尚未到期也可以查看）
      {#if spaceId && spaceName}<span aria-hidden="true"> · </span>{spaceName}{/if}
      <span aria-hidden="true"> · </span><a href="#/review?tab=cards">查看全部到期闪卡</a>
    </p>
  {:else if spaceId}
    <p class="scope-note">
      当前只复习{spaceName ? `《${spaceName}》` : '当前课程'}的到期闪卡
      {#if allCount > 0}<span aria-hidden="true"> · </span><a href="#/review?tab=cards">查看全部到期闪卡</a>{/if}
    </p>
  {:else}
    <p class="scope-note">包含各门课程以及未归属课程的到期知识闪卡。</p>
  {/if}

  {#if loading}
    <p class="status-text" role="status">正在检查待复习闪卡…</p>
  {:else if missingTarget}
    <div class="done-card tile-card" role="alert">
      <StudyArt kind="review" />
      <p class="done-title">这张闪卡已删除或不存在</p>
      <p class="done-desc">它可能已被移入回收站或删除。你可以返回上一页，或查看其他到期知识闪卡。</p>
      <div class="done-actions">
        <button type="button" class="btn btn-primary" onclick={onGoBack}>
          <Icon name="back" size={16} />{cameFromToday ? '回到今天' : '返回上一页'}
        </button>
        <a class="btn" href="#/review?tab=cards">查看全部到期闪卡</a>
      </div>
    </div>
  {:else if error && !current}
    <div class="error-card tile-card" role="alert">
      <p>{error}</p>
      <button type="button" class="btn btn-sm" onclick={() => void loadQueue()}>重试</button>
    </div>
  {:else if current}
    {#key `${current.id}-${cardKey}`}
      <Tilt class="review-tilt" maxTilt={4} label="当前复习闪卡">
      <div class="review-trail" role="group" aria-label="当前复习闪卡">
      <section class="review-card is-flashcard" aria-label="知识闪卡" data-tour="flashcards-card">
        <div class="card-top">
          <h2 class="card-front">{current.front}</h2>

          <div class="source-row">
            {#if current.articleId}
              <button
                type="button"
                class="sentence-source"
                onclick={() => onOpenArticle(current.articleId ?? '', current.page)}
              >
                出自：{current.articleTitle || '原文章'}{current.page ? ` · 第 ${current.page} 页` : ''}
              </button>
            {:else if current.articleTitle}
              <span class="source-static">出自：{current.articleTitle}</span>
            {:else}
              <span class="source-static">手动添加的闪卡</span>
            {/if}
          </div>

          {#if current.tags && current.tags.length > 0}
            <div class="tag-row">
              {#each current.tags as tag}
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
              onclick={revealCard}
            >
              <Icon name="eye" size={16} />
              翻到背面 <span class="key-hint">Space</span>
            </button>
          </div>
        {:else}
          <div class="answer-area">
            <div class="card-back">
              <SafeMarkdown source={current.back} diagrams={true} />
            </div>

            {#if error}
              <p class="alert alert-error" role="alert">{error}</p>
            {/if}

            <div class="rating-grid" role="group" aria-label="回忆程度评分" data-tour="flashcards-ratings">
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
  {:else if reviewedCards > 0}
    <div class="done-card tile-card">
      <StudyArt kind="review" />
      <p class="done-title">
        {targetMode ? '已记录这张指定闪卡的复习结果' : `本轮已完成，复习了 ${reviewedCards} 张知识闪卡`}
      </p>
      {#if nextDueAt !== null}
        <p class="done-desc">下一次复习时间：{formatDueDelta(nextDueAt)}</p>
      {:else}
        <p class="done-desc">当前没有更多到期的知识闪卡。</p>
      {/if}
      <div class="done-actions">
        {#if cameFromToday}
          <button type="button" class="btn btn-primary" onclick={onGoBack}>
            <Icon name="back" size={16} />回到今天
          </button>
        {:else}
          {#if spaceId}
            <a class="btn btn-primary" href={`#/spaces/${encodeURIComponent(spaceId)}?tab=knowledge`}>
              <Icon name="back" size={16} />回到课程
            </a>
          {:else}
            <a class="btn btn-primary" href="#/spaces"><Icon name="spaces" size={16} />去课程</a>
          {/if}
          <button type="button" class="btn" onclick={onGoBack}>返回上一页</button>
        {/if}
      </div>
    </div>
  {:else}
    <div class="done-card tile-card">
      <StudyArt kind="review" />
      {#if spaceId}
        <p class="done-title">这门课当前没有到期的知识闪卡</p>
        <p class="done-desc">
          闪卡会按照间隔复习计划到期。你可以回课程继续学习，或查看其他课程的到期闪卡。
        </p>
        <div class="done-actions">
          <a class="btn btn-primary" href={`#/spaces/${encodeURIComponent(spaceId)}?tab=knowledge`}>
            <Icon name="back" size={16} />回到课程
          </a>
          <a class="btn" href="#/review?tab=cards">查看全部到期闪卡</a>
        </div>
      {:else}
        <p class="done-title">当前没有到期的知识闪卡</p>
        <p class="done-desc">在阅读时用划词工具条的「摘录入库」或问答面板的「转成复习卡」，就能把重点变成闪卡。</p>
        <div class="done-actions">
          {#if cameFromToday}
            <button type="button" class="btn btn-primary" onclick={onGoBack}>
              <Icon name="back" size={16} />回到今天
            </button>
          {:else}
            <a class="btn btn-primary" href="#/reading"><Icon name="library" size={16} />去书架读文章</a>
            <button type="button" class="btn" onclick={onGoBack}>返回上一页</button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .page {
    max-width: 700px;
    width: 100%;
    margin: 0 auto;
    padding: 28px 24px 72px;
  }

  .page-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 10px;
  }

  .head-main {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-width: 0;
  }

  .back-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    margin-top: 6px;
    padding: 0 10px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .back-btn:hover {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .back-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .title-block {
    min-width: 0;
  }

  .eyebrow {
    margin: 0 0 2px;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--green-700);
  }

  .page-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(28px, 3vw, 38px);
    line-height: 1.15;
    font-weight: 700;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .head-side {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .space-chip {
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 3px 10px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 12px;
    color: var(--ink-2);
  }

  .due-counter {
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .due-counter b {
    color: var(--green-800);
    font-weight: 600;
  }

  .scope-note {
    margin: 0 0 26px;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-3);
  }

  .scope-note a {
    color: var(--green-700);
    text-underline-offset: 2px;
  }

  .status-text {
    font-size: 14px;
    color: var(--ink-2);
  }

  .error-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 16px 18px;
    font-size: 13.5px;
    color: var(--danger);
  }

  .error-card p {
    margin: 0;
  }

  .review-trail {
    border-radius: 16px;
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
    content: '知识闪卡';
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
    flex-wrap: wrap;
  }

  .sentence-source {
    font-size: 12px;
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
    text-align: left;
  }

  .source-static {
    font-size: 12px;
    color: var(--ink-3);
  }

  .tag-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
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

  .card-back {
    font-size: 15.5px;
    line-height: 1.7;
    color: var(--ink);
    overflow-wrap: anywhere;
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
    max-width: 420px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .done-actions {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .done-actions a {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    text-decoration: none;
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 36px;
    }

    .review-card {
      padding: 20px 18px;
    }

    .card-front {
      font-size: 20px;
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

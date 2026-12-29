<script module lang="ts">
  export type { VocabDeckCard, VocabRating } from './mobileVocabStudy';
</script>

<script lang="ts">
  import Icon from '../../../components/Icon.svelte';
  import type { DictLearnerExtension } from '../../../lib';
  import { androidBridge } from '../../bridge';
  import MobileLearnerExtension from './MobileLearnerExtension.svelte';
  import {
    shapeEntry,
    vocabMetaBadges,
    type VocabDeckCard,
    type VocabRating
  } from './mobileVocabStudy';

  interface Props {
    cards?: VocabDeckCard[];
    index?: number;
    bookTitle?: string;
    embedded?: boolean;
    numericRatingKeys?: boolean;
    extensions?: Record<string, DictLearnerExtension | null>;
    extLoadingWord?: string | null;
    onReveal?: (card: VocabDeckCard) => void;
    onSpeak?: (word: string) => void;
    onRate?: (payload: {
      card: VocabDeckCard;
      rating: VocabRating;
      index: number;
    }) => void | Promise<void>;
    onIndexChange?: (index: number) => void;
    onComplete?: () => void;
  }

  interface RatingOption {
    value: VocabRating;
    label: string;
    hint: string;
    numericKey: string;
  }

  const RATING_OPTIONS: RatingOption[] = [
    { value: 'forgot', label: '忘了', hint: '重新学习', numericKey: '1' },
    { value: 'fuzzy', label: '模糊', hint: '稍后再看', numericKey: '2' },
    { value: 'remembered', label: '记得', hint: '正常复习', numericKey: '3' },
    { value: 'easy', label: '简单', hint: '拉长间隔', numericKey: '4' }
  ];

  let {
    cards = [],
    index = $bindable(0),
    bookTitle = '',
    embedded = false,
    numericRatingKeys = false,
    extensions = {},
    extLoadingWord = null,
    onReveal,
    onSpeak,
    onRate,
    onIndexChange,
    onComplete
  }: Props = $props();

  let flipped = $state(false);
  let dragX = $state(0);
  let dragY = $state(0);
  let dragging = $state(false);
  let moved = false;
  let suppressClick = false;
  let startX = 0;
  let startY = 0;
  let lastPick = $state<VocabRating | null>(null);

  let current = $derived(cards[index] ?? null);
  let done = $derived(cards.length > 0 && index >= cards.length);
  let progressLabel = $derived(
    cards.length > 0 ? `${Math.min(index + 1, cards.length)} / ${cards.length}` : '0 / 0'
  );
  let progressScale = $derived(cards.length > 0 ? Math.min(index, cards.length) / cards.length : 0);
  let cardTransform = $derived(
    dragging
      ? `translate3d(${dragX.toFixed(1)}px, ${(dragY * 0.35).toFixed(1)}px, 0) rotate(${(dragX * 0.045).toFixed(2)}deg)`
      : ''
  );
  let lastPickLabel = $derived(
    lastPick === null ? '' : RATING_OPTIONS.find((option) => option.value === lastPick)?.label ?? ''
  );
  let currentShape = $derived(current?.senses?.length ? shapeEntry({ senses: current.senses }) : null);
  let currentBadges = $derived(vocabMetaBadges(current?.meta));
  let currentExt = $derived(current ? extensions[current.word] ?? null : null);
  let currentExtLoading = $derived(Boolean(current && extLoadingWord === current.word));

  $effect(() => {
    const key = index;
    void key;
    flipped = false;
    dragX = 0;
    dragY = 0;
    dragging = false;
    moved = false;
    suppressClick = false;
  });

  function onPointerDown(event: PointerEvent) {
    if (!current) return;
    dragging = true;
    moved = false;
    startX = event.clientX;
    startY = event.clientY;
    dragX = 0;
    dragY = 0;
    androidBridge.haptic('press');
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // 合成事件或无指针捕获环境直接忽略
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
    dragX = dx;
    dragY = dy;
  }

  function onPointerEnd(event?: Event) {
    if (!dragging) return;
    dragging = false;
    const dx = dragX;
    dragX = 0;
    dragY = 0;
    moved = false;
    if (event?.type === 'pointercancel') {
      // 手指纵向滚动页面时浏览器会取消指针，不应误翻面。
      suppressClick = false;
      return;
    }
    if (moved) suppressClick = true;
    if (Math.abs(dx) > 56) {
      flipped = !flipped;
      androidBridge.haptic('snap');
    }
  }

  function toggleFlip() {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    if (!current) return;
    flipped = !flipped;
    if (flipped) onReveal?.(current);
    androidBridge.haptic('selection');
  }

  function onCardKeydown(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggleFlip();
  }

  function speakCurrent(event: MouseEvent) {
    event.stopPropagation();
    if (!current) return;
    androidBridge.haptic('selection');
    onSpeak?.(current.word);
  }

  function rate(rating: VocabRating, event?: MouseEvent) {
    if (!current) return;
    const card = current;
    const payload = { card, rating, index };
    lastPick = rating;
    const trigger = event?.currentTarget as HTMLElement | null;
    if (trigger) trigger.setAttribute('aria-pressed', 'true');
    androidBridge.haptic('tap');
    flipped = false;
    dragX = 0;
    dragY = 0;
    const next = index + 1;
    index = next;
    onIndexChange?.(next);
    try {
      const pending = onRate?.(payload);
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // 乐观切词后父级评分回调失败不阻塞下一张卡片
    }
    if (next >= cards.length) onComplete?.();
  }
</script>

<section
  class="m-vocab-deck"
  class:is-embedded={embedded}
  aria-label="拇指背词卡"
>
  <header class="m-vocab-head">
    <div class="m-vocab-head-row">
      <div class="m-vocab-meta">
        <span class="m-vocab-book-badge" aria-hidden="true">
          <Icon name="words" size={16} />
        </span>
        <span class="m-vocab-book">{bookTitle || '今日背词'}</span>
      </div>
      <span class="m-vocab-progress">{progressLabel}</span>
    </div>
    <div class="m-vocab-meter" aria-hidden="true">
      <span class="m-vocab-meter-fill" style={`transform: scaleX(${progressScale})`}></span>
    </div>
    <p class="m-vocab-preview-hint" data-preview-hint="true">
      {lastPick !== null
        ? `上一词选了「${lastPickLabel}」`
        : '先回想词义，再翻面核对。'}
    </p>
  </header>

  {#if cards.length === 0}
    <div class="m-vocab-empty">
      <span class="m-vocab-ice" aria-hidden="true">
        <img src="./ice/listen.webp" alt="" draggable="false" />
      </span>
      <h2 class="m-vocab-empty-title">今日词单已清空</h2>
      <p class="m-vocab-empty-text">没有待背的新词与到期复习，去读一段英文或让 Ice 安排明天的节奏吧。</p>
    </div>
  {:else if done || !current}
    <div class="m-vocab-done">
      <span class="m-vocab-ice" aria-hidden="true">
        <img src="./ice/listen.webp" alt="" draggable="false" />
      </span>
      <div class="m-vocab-done-badge" aria-hidden="true">
        <Icon name="check" size={20} />
      </div>
      <h2 class="m-vocab-done-title">本轮背词完成</h2>
      <p class="m-vocab-done-text">
        已复习 {cards.length} 个单词，可以切换下一本词书或回到今天页。
      </p>
    </div>
  {:else}
    <div class="m-vocab-stage">
      <div
        role="button"
        tabindex="0"
        class="m-vocab-card m-pressable"
        class:is-flipped={flipped}
        class:is-dragging={dragging}
        style={cardTransform ? `transform: ${cardTransform}; transition: none;` : ''}
        aria-label={flipped ? '收起释义' : '翻面查看释义'}
        onclick={toggleFlip}
        onkeydown={onCardKeydown}
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={(event) => onPointerEnd(event)}
        onpointercancel={(event) => onPointerEnd(event)}
      >
        <span class="m-vocab-card-glow" aria-hidden="true"></span>
        {#if !flipped}
          <div class="m-vocab-face m-vocab-front">
            <span class="m-vocab-tag">
              {#if current.kind === 'review'}
                <Icon name="clock" size={13} />
              {:else}
                <Icon name="sparkles" size={13} />
              {/if}
              {current.tag || (current.kind === 'review' ? '到期复习' : '今日新词')}
            </span>
            <span class="m-vocab-word" data-preview-word="true">{current.word}</span>
            {#if current.phonetic}
              <span class="m-vocab-phonetic">{current.phonetic}</span>
            {/if}
            {#if currentBadges.length > 0}
              <span class="m-vocab-badges" aria-label="单词考频与难度">
                {#each currentBadges as badge (badge.key)}
                  <span class="m-vocab-badge tone-{badge.tone}">{badge.label}</span>
                {/each}
              </span>
            {/if}
            {#if onSpeak}
              <button type="button" class="m-vocab-speak m-pressable" onclick={speakCurrent} aria-label={`朗读 ${current.word}`}>
                <Icon name="volume" size={16} />
                <span>听发音</span>
              </button>
            {/if}
            <span class="m-vocab-card-tip">
              <Icon name="rotate" size={14} />
              轻点翻面 · 左右轻扫
            </span>
          </div>
        {:else}
          <div class="m-vocab-face m-vocab-back">
            <span class="m-vocab-back-head">
              <span class="m-vocab-word-sm">{current.word}</span>
              {#if current.phonetic}
                <span class="m-vocab-phonetic">{current.phonetic}</span>
              {/if}
              {#if onSpeak}
                <button type="button" class="m-vocab-speak is-compact m-pressable" onclick={speakCurrent} aria-label={`朗读 ${current.word}`}>
                  <Icon name="volume" size={16} />
                </button>
              {/if}
            </span>
            {#if currentShape && currentShape.common.length > 0}
              <span class="m-vocab-senses" aria-label="中文释义">
                {#each currentShape.common as group, gi (group.pos + ':' + gi)}
                  <span class="m-vocab-sense-group">
                    {#if group.pos}<em lang="en">{group.pos}</em>{/if}
                    <span>{group.meanings.join('；')}</span>
                  </span>
                {/each}
              </span>
            {:else}
              <span class="m-vocab-definition">{current.definition || '暂无释义'}</span>
            {/if}
            {#if currentShape && currentShape.domain.length > 0}
              <details class="m-vocab-domain">
                <summary>专业释义 · {currentShape.domain.length}</summary>
                <span class="m-vocab-domain-list">
                  {#each currentShape.domain as itemSense, di (di)}
                    <span class="m-vocab-sense-group">
                      <em>[{itemSense.label}]</em>
                      {#if itemSense.pos}<em lang="en">{itemSense.pos}</em>{/if}
                      <span>{itemSense.meaning}</span>
                    </span>
                  {/each}
                </span>
              </details>
            {/if}
            {#if current.example}
              <span class="m-vocab-example" lang="en">{current.example}</span>
            {/if}
            {#if current.exampleZh}
              <span class="m-vocab-example-zh">{current.exampleZh}</span>
            {/if}
            {#if currentExt || currentExtLoading}
              <MobileLearnerExtension extension={currentExt} loading={currentExtLoading} />
            {/if}
          </div>
        {/if}
      </div>
    </div>

    <div class="m-vocab-rating-bar">
      <div class="m-vocab-rate-grid" role="group" aria-label="回忆程度评分">
        {#each RATING_OPTIONS as option (option.value)}
          <button
            type="button"
            class="m-vocab-rate m-pressable"
            data-rating={numericRatingKeys ? option.numericKey : option.value}
            aria-pressed={lastPick === option.value}
            aria-label={`${option.label}：${option.hint}`}
            onclick={(event) => rate(option.value, event)}
          >
            <span class="m-vocab-rate-label">{option.label}</span>
            <span class="m-vocab-rate-hint">{option.hint}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  .m-vocab-deck {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: var(--m-measure-form);
    min-height: 100dvh;
    margin-inline: auto;
    padding: calc(var(--m-safe-top) + var(--m-space-4)) var(--m-space-4) 128px;
  }

  .m-vocab-deck.is-embedded {
    min-height: 0;
    max-width: none;
    padding: 0 0 var(--m-space-4);
  }

  .m-vocab-head {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    padding-bottom: var(--m-space-2);
  }

  .m-vocab-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-vocab-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .m-vocab-book-badge {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-vocab-book {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-vocab-progress {
    flex-shrink: 0;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    border: var(--m-hairline) solid var(--m-rule);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--m-ink-2);
  }

  .m-vocab-meter {
    height: 4px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    overflow: hidden;
  }

  .m-vocab-meter-fill {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: var(--m-accent);
    transform-origin: left center;
    transition: transform var(--m-dur-smooth) var(--m-ease-smooth);
    will-change: transform;
  }

  .m-vocab-preview-hint {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.45;
  }

  .m-vocab-stage {
    position: relative;
    flex: 1;
    display: flex;
    align-items: stretch;
    padding: 8px 0 24px;
  }

  /* 多层次景深琉璃卡片栈底影（模拟真实物理牌堆景深） */
  .m-vocab-stage::before,
  .m-vocab-stage::after {
    content: '';
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: 12px;
    height: 44px;
    border-radius: 26px;
    background: var(--m-crystal-bg);
    border: var(--m-hairline) solid var(--m-crystal-border);
    pointer-events: none;
  }

  .m-vocab-stage::before {
    left: 28px;
    right: 28px;
    bottom: 6px;
    opacity: 0.56;
  }

  .m-vocab-stage::after {
    opacity: 0.8;
    box-shadow: 0 10px 26px -12px rgba(19, 57, 106, 0.14);
  }

  /* 2026 Liquid Glass 晶莹书纸琉璃闪卡（28px 大圆角 + 镜面顶棱反光 + 英文衬线体） */
  .m-vocab-card {
    position: relative;
    z-index: 2;
    overflow-x: hidden;
    overflow-y: auto;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 300px;
    max-height: 68dvh;
    padding: 32px 24px;
    border: var(--m-hairline) solid var(--m-crystal-border);
    border-radius: 28px;
    background: var(--m-sky-panel);
    box-shadow: var(--m-sky-panel-shadow);
    color: var(--m-ink);
    font: inherit;
    text-align: center;
    cursor: pointer;
    touch-action: pan-y;
    transform-origin: center 70%;
    will-change: transform;
  }

  .m-vocab-card-glow {
    position: absolute;
    top: -40px;
    left: 14%;
    right: 14%;
    height: 110px;
    border-radius: 999px;
    background: radial-gradient(ellipse at center, rgba(43, 127, 255, 0.16) 0%, rgba(43, 127, 255, 0) 72%);
    pointer-events: none;
  }

  .m-vocab-card:active {
    transform: scale(0.985);
  }

  .m-vocab-card.is-dragging {
    transition: none;
  }

  .m-vocab-face {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    width: 100%;
    max-width: 42ch;
  }

  .m-vocab-tag {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-vocab-word {
    font-family: var(--m-font-serif);
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.015em;
    line-height: 1.15;
    word-break: break-word;
    color: var(--m-ink);
  }

  .m-vocab-word-sm {
    font-family: var(--m-font-serif);
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-primary);
  }

  .m-vocab-phonetic {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-body);
    color: var(--m-ink-3);
  }

  .m-vocab-card-tip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-vocab-definition {
    font-size: var(--m-type-title);
    font-weight: 600;
    line-height: 1.5;
    color: var(--m-ink);
    padding-top: 8px;
    border-top: var(--m-hairline) solid var(--m-rule);
    width: 100%;
  }

  .m-vocab-example {
    font-family: var(--m-font-serif);
    font-size: var(--m-type-body);
    line-height: 1.65;
    color: var(--m-ink-2);
  }

  .m-vocab-example-zh {
    font-size: var(--m-type-meta);
    line-height: 1.55;
    color: var(--m-ink-3);
  }

  .m-vocab-badges {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  .m-vocab-badge {
    display: inline-flex;
    align-items: center;
    padding: 0 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .m-vocab-badge.tone-exam,
  .m-vocab-badge.tone-diff-advanced {
    border-color: transparent;
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-vocab-badge.tone-diff-basic {
    border-color: transparent;
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-vocab-badge.tone-diff-core {
    border-color: transparent;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-vocab-badge.tone-diff-hard {
    border-color: transparent;
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-vocab-speak {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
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

  .m-vocab-speak.is-compact {
    width: 44px;
    padding: 0;
  }

  .m-vocab-back-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
  }

  .m-vocab-senses {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    padding-top: 8px;
    border-top: var(--m-hairline) solid var(--m-rule);
    font-size: var(--m-type-body);
    line-height: 1.55;
    color: var(--m-ink);
    text-align: left;
  }

  .m-vocab-sense-group {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .m-vocab-sense-group em {
    flex-shrink: 0;
    font-family: var(--m-font-serif);
    font-style: italic;
    font-weight: 600;
    color: var(--m-primary);
  }

  .m-vocab-domain {
    width: 100%;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    text-align: left;
  }

  .m-vocab-domain summary {
    padding-block: 8px;
    color: var(--m-ink-3);
    font-weight: 600;
    cursor: pointer;
  }

  .m-vocab-domain-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-vocab-rating-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    padding: 8px var(--m-space-4) calc(var(--m-safe-bottom) + 8px);
    background: var(--m-surface);
    border-top: var(--m-hairline) solid var(--m-rule);
  }

  .m-vocab-deck.is-embedded .m-vocab-rating-bar {
    position: static;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .m-vocab-rate-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    width: 100%;
    max-width: calc(var(--m-measure-form) - 32px);
    margin-inline: auto;
    background: var(--m-surface-soft);
    border-radius: 16px;
    padding: 8px 0;
  }

  .m-vocab-deck.is-embedded .m-vocab-rate-grid {
    max-width: none;
    padding: 16px 0;
    background: var(--m-surface);
    border-radius: 24px;
  }

  .m-vocab-rate {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 8px;
    padding: 8px 0;
    min-height: 64px;
    border: none;
    background: transparent;
    color: var(--m-ink);
    cursor: pointer;
  }

  .m-vocab-rate + .m-vocab-rate { border-inline-start: var(--m-hairline) solid var(--m-rule); }
  .m-vocab-rate:active { color: var(--m-primary); background: var(--m-accent-wash); }
  .m-vocab-rate-label { font-size: var(--m-type-body); font-weight: 600; }
  .m-vocab-rate-hint { font-size: var(--m-type-meta); color: var(--m-ink-2); }

  .m-vocab-empty,
  .m-vocab-done {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 32px 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
    text-align: center;
    color: var(--m-ink-2);
  }

  .m-vocab-ice {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--m-accent-wash);
    border: var(--m-hairline) solid var(--m-rule);
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
  }

  .m-vocab-ice img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
  }

  .m-vocab-done-badge {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-vocab-empty-title,
  .m-vocab-done-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-vocab-empty-text,
  .m-vocab-done-text {
    margin: 0;
    max-width: 32ch;
    font-size: var(--m-type-meta);
    line-height: 1.55;
  }

  @media (min-width: 600px) {
    .m-vocab-deck:not(.is-embedded) {
      padding-inline: var(--m-space-6);
    }

    .m-vocab-deck:not(.is-embedded) .m-vocab-rating-bar {
      padding-inline: var(--m-space-6);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-vocab-card,
    .m-vocab-rate,
    .m-vocab-meter-fill {
      transition: none;
    }

    .m-vocab-card:active,
    .m-vocab-rate:active {
      transform: none;
    }
  }
</style>

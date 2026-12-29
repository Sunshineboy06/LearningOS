<script module lang="ts">
  export type VocabRating = 'forgot' | 'fuzzy' | 'remembered' | 'easy';

  export interface VocabDeckCard {
    id?: string;
    word: string;
    phonetic?: string;
    definition?: string;
    example?: string;
    exampleZh?: string;
    tag?: string;
    kind?: 'new' | 'review';
  }
</script>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon, { type IconName } from '../../../components/Icon.svelte';
  import { androidBridge } from '../../bridge';
  import { prefersReducedMotion } from '../../theme/motion';

  const SWIPE_THRESHOLD_PX = 90;
  const FLY_OUT_MS = 230;
  const RETURN_MS = 440;
  const MAX_ROTATION_DEG = 12;
  const DRAG_SLOP_PX = 8;

  interface Props {
    cards?: VocabDeckCard[];
    index?: number;
    bookTitle?: string;
    embedded?: boolean;
    numericRatingKeys?: boolean;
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
    icon: IconName;
    numericKey: string;
  }

  const RATING_OPTIONS: RatingOption[] = [
    { value: 'forgot', label: '忘了', hint: '重新学习', icon: 'rotate', numericKey: '1' },
    { value: 'fuzzy', label: '模糊', hint: '稍后再看', icon: 'question', numericKey: '2' },
    { value: 'remembered', label: '记得', hint: '正常复习', icon: 'check', numericKey: '3' },
    { value: 'easy', label: '简单', hint: '拉长间隔', icon: 'sparkles', numericKey: '4' }
  ];

  let {
    cards = [],
    index = $bindable(0),
    bookTitle = '',
    embedded = false,
    numericRatingKeys = false,
    onRate,
    onIndexChange,
    onComplete
  }: Props = $props();

  let flipped = $state(false);
  let dragX = $state(0);
  let dragY = $state(0);
  let dragging = $state(false);
  let flying = $state(false);
  let returning = $state(false);
  let moved = false;
  let suppressClick = false;
  let startX = 0;
  let startY = 0;
  let flyTimer: ReturnType<typeof setTimeout> | null = null;
  let returnTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPick = $state<VocabRating | null>(null);
  let speaking = $state(false);

  let current = $derived(cards[index] ?? null);
  let done = $derived(cards.length > 0 && index >= cards.length);
  let progressLabel = $derived(
    cards.length > 0 ? `${Math.min(index + 1, cards.length)} / ${cards.length}` : '0 / 0'
  );
  let progressScale = $derived(cards.length > 0 ? Math.min(index, cards.length) / cards.length : 0);
  let dragProgress = $derived(Math.min(1, Math.abs(dragX) / SWIPE_THRESHOLD_PX));
  let swipeDirection = $derived<'known' | 'forgot' | null>(
    dragX > 0 ? 'known' : dragX < 0 ? 'forgot' : null
  );
  let hint = $derived(!flying && Math.abs(dragX) > 10 ? swipeDirection : null);
  let rotation = $derived(
    Math.max(-MAX_ROTATION_DEG, Math.min(MAX_ROTATION_DEG, dragX * 0.045))
  );
  let cardTransform = $derived(
    `translate3d(${dragX.toFixed(1)}px, ${(dragY * 0.25).toFixed(1)}px, 0) rotate(${rotation.toFixed(2)}deg) scale(${dragging ? 1.015 : 1})`
  );
  let lastPickLabel = $derived(
    lastPick === null ? '' : RATING_OPTIONS.find((option) => option.value === lastPick)?.label ?? ''
  );

  function clearTimers() {
    if (flyTimer !== null) {
      clearTimeout(flyTimer);
      flyTimer = null;
    }
    if (returnTimer !== null) {
      clearTimeout(returnTimer);
      returnTimer = null;
    }
  }

  $effect(() => {
    const key = index;
    void key;
    clearTimers();
    flipped = false;
    dragX = 0;
    dragY = 0;
    dragging = false;
    flying = false;
    returning = false;
    moved = false;
    suppressClick = false;
  });

  onDestroy(clearTimers);

  function onPointerDown(event: PointerEvent) {
    if (!current || flying) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragging = true;
    returning = false;
    moved = false;
    startX = event.clientX;
    startY = event.clientY;
    dragX = 0;
    dragY = 0;
    androidBridge.haptic('press');
    try {
      const node = event.currentTarget as HTMLElement;
      if (typeof node.setPointerCapture === 'function') {
        node.setPointerCapture(event.pointerId);
      }
    } catch {
      // 合成事件或无指针捕获环境直接忽略
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) > DRAG_SLOP_PX || Math.abs(dy) > DRAG_SLOP_PX) moved = true;
    dragX = dx;
    dragY = dy;
  }

  function onPointerUp() {
    finishDrag(true);
  }

  function onPointerCancel() {
    finishDrag(false);
  }

  function finishDrag(allowSwipe: boolean) {
    if (!dragging) return;
    dragging = false;
    const dx = dragX;
    if (moved) suppressClick = true;
    moved = false;
    if (allowSwipe && Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
      flyOut(dx >= 0 ? 1 : -1, dx >= 0 ? 'remembered' : 'forgot');
      return;
    }
    springBack();
  }

  function flyOut(direction: 1 | -1, rating: VocabRating) {
    flying = true;
    returning = false;
    dragY = dragY * 0.35;
    dragX = direction * 560;
    androidBridge.haptic('snap');
    if (flyTimer !== null) clearTimeout(flyTimer);
    flyTimer = setTimeout(
      () => {
        flyTimer = null;
        if (!flying) return;
        rate(rating, undefined, { silentHaptic: true });
      },
      prefersReducedMotion() ? 0 : FLY_OUT_MS
    );
  }

  function springBack() {
    if (dragX === 0 && dragY === 0) return;
    returning = true;
    const applyRest = () => {
      if (!returning) return;
      dragX = 0;
      dragY = 0;
      if (returnTimer !== null) clearTimeout(returnTimer);
      returnTimer = setTimeout(
        () => {
          returnTimer = null;
          returning = false;
        },
        prefersReducedMotion() ? 0 : RETURN_MS
      );
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(applyRest);
    } else {
      setTimeout(applyRest, 16);
    }
  }

  function toggleFlip() {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    if (!current || flying) return;
    flipped = !flipped;
    androidBridge.haptic('selection');
  }

  async function speakCurrent(event?: MouseEvent) {
    event?.stopPropagation();
    const word = current?.word?.trim();
    if (!word) return;
    androidBridge.haptic('tap');
    androidBridge.stopSpeaking();
    speaking = true;
    try {
      const res = await androidBridge.speakEnglish(word, { voiceId: 'ljspeech' });
      if (!res?.ok) androidBridge.haptic('error');
    } catch {
      androidBridge.haptic('error');
    } finally {
      speaking = false;
    }
  }

  function rate(rating: VocabRating, event?: MouseEvent, opts: { silentHaptic?: boolean } = {}) {
    if (!current) return;
    const card = current;
    const payload = { card, rating, index };
    lastPick = rating;
    const trigger = event?.currentTarget as HTMLElement | null;
    if (trigger) trigger.setAttribute('aria-pressed', 'true');
    if (!opts.silentHaptic) androidBridge.haptic('tap');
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
  class="m-flashcard-deck"
  class:is-embedded={embedded}
  aria-label="拇指背词卡"
  data-flashcard-deck="true"
>
  <header class="m-flashcard-head">
    <div class="m-flashcard-head-row">
      <div class="m-flashcard-meta">
        <span class="m-flashcard-book-badge" aria-hidden="true">
          <Icon name="words" size={16} />
        </span>
        <span class="m-flashcard-book">{bookTitle || '今日背词'}</span>
      </div>
      <span class="m-flashcard-progress">{progressLabel}</span>
    </div>
    <div class="m-flashcard-meter" aria-hidden="true">
      <span class="m-flashcard-meter-fill" style={`transform: scaleX(${progressScale})`}></span>
    </div>
    <p class="m-flashcard-preview-hint" data-preview-hint="true">
      {lastPick !== null
        ? `已记录「${lastPickLabel}」· 已写入 FSRS 复习节奏`
        : '手指拖动卡片：右滑「认识」· 左滑「再记」，轻点翻面或按下方四档评分'}
    </p>
  </header>

  {#if cards.length === 0}
    <div class="m-flashcard-empty">
      <div class="m-flashcard-illustration" aria-hidden="true">
        <svg viewBox="0 0 160 120" width="160" height="120" fill="none">
          <defs>
            <linearGradient id="m-flashcard-empty-sky" x1="12" y1="10" x2="148" y2="110" gradientUnits="userSpaceOnUse">
              <stop stop-color="#2b7fff" stop-opacity="0.18" />
              <stop offset="1" stop-color="#74baff" stop-opacity="0.06" />
            </linearGradient>
          </defs>
          <rect x="18" y="18" width="124" height="84" rx="20" fill="url(#m-flashcard-empty-sky)" />
          <circle cx="80" cy="56" r="24" fill="#ffffff" stroke="#c5ddff" stroke-width="2" />
          <path d="M69 55l8 8 14-16" stroke="#2b7fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M38 92c12-10 24-14 42-14s30 4 42 14" stroke="#c5ddff" stroke-width="2.4" stroke-linecap="round" />
        </svg>
      </div>
      <h2 class="m-flashcard-empty-title">今日词单已清空</h2>
      <p class="m-flashcard-empty-text">没有待背的新词与到期复习，去读一段英文或让 Ice 安排明天的节奏吧。</p>
    </div>
  {:else if done || !current}
    <div class="m-flashcard-done">
      <div class="m-flashcard-illustration" aria-hidden="true">
        <svg viewBox="0 0 160 120" width="160" height="120" fill="none">
          <defs>
            <linearGradient id="m-flashcard-done-sky" x1="16" y1="12" x2="144" y2="108" gradientUnits="userSpaceOnUse">
              <stop stop-color="#13396a" stop-opacity="0.92" />
              <stop offset="1" stop-color="#2b7fff" stop-opacity="0.88" />
            </linearGradient>
          </defs>
          <rect x="20" y="18" width="120" height="84" rx="22" fill="url(#m-flashcard-done-sky)" />
          <circle cx="80" cy="58" r="25" fill="#ffffff" fill-opacity="0.16" />
          <circle cx="80" cy="58" r="19" fill="#ffffff" />
          <path d="M71 58l6.5 6.5L90 51.5" stroke="#2b7fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M44 92l8-4 8 4M100 92l8-4 8 4" stroke="#c5ddff" stroke-width="2.4" stroke-linecap="round" />
        </svg>
      </div>
      <div class="m-flashcard-done-badge" aria-hidden="true">
        <Icon name="check" size={24} />
      </div>
      <h2 class="m-flashcard-done-title">本轮背词完成</h2>
      <p class="m-flashcard-done-text">
        已复习 {cards.length} 个单词，可以切换下一本词书或回到今天页。
      </p>
    </div>
  {:else}
    <div class="m-flashcard-stage">
      <div class="m-flashcard-track">
        <span
          class="m-flashcard-hint hint-known"
          aria-hidden="true"
          style={`--hint-progress: ${hint === 'known' ? dragProgress : 0}`}
        >
          <Icon name="check" size={16} />
          认识
        </span>
        <span
          class="m-flashcard-hint hint-forgot"
          aria-hidden="true"
          style={`--hint-progress: ${hint === 'forgot' ? dragProgress : 0}`}
        >
          <Icon name="rotate" size={16} />
          再记
        </span>

        <button
          type="button"
          class="m-flashcard"
          class:is-flipped={flipped}
          class:is-dragging={dragging}
          class:is-flying={flying}
          class:is-returning={returning}
          style={`transform: ${cardTransform};`}
          data-swipe-hint={hint ?? 'none'}
          aria-label={flipped ? '收起释义' : '翻面查看释义'}
          onclick={toggleFlip}
          onpointerdown={onPointerDown}
          onpointermove={onPointerMove}
          onpointerup={onPointerUp}
          onpointercancel={onPointerCancel}
        >
          <span class="m-flashcard-glow" aria-hidden="true"></span>
          <span
            class="m-flashcard-veil veil-known"
            aria-hidden="true"
            style={`opacity: ${hint === 'known' ? dragProgress : 0}`}
          ></span>
          <span
            class="m-flashcard-veil veil-forgot"
            aria-hidden="true"
            style={`opacity: ${hint === 'forgot' ? dragProgress : 0}`}
          ></span>

          {#if !flipped}
            <span class="m-flashcard-face m-flashcard-front">
              <span class="m-flashcard-tag">
                {#if current.kind === 'review'}
                  <Icon name="clock" size={13} />
                {:else}
                  <Icon name="sparkles" size={13} />
                {/if}
                {current.tag || (current.kind === 'review' ? '到期复习' : '今日新词')}
              </span>
              <span class="m-flashcard-word" data-preview-word="true">{current.word}</span>
              {#if current.phonetic}
                <span class="m-flashcard-phonetic">{current.phonetic}</span>
              {/if}
              <span class="m-flashcard-tip">
                <Icon name="rotate" size={14} />
                轻点翻面 · 左右拖动滑卡
              </span>
            </span>
          {:else}
            <span class="m-flashcard-face m-flashcard-back">
              <span class="m-flashcard-word-sm">{current.word}</span>
              {#if current.phonetic}
                <span class="m-flashcard-phonetic">{current.phonetic}</span>
              {/if}
              <span class="m-flashcard-definition">{current.definition || '暂无释义'}</span>
              {#if current.example}
                <span class="m-flashcard-example" lang="en">{current.example}</span>
              {/if}
              {#if current.exampleZh}
                <span class="m-flashcard-example-zh">{current.exampleZh}</span>
              {/if}
            </span>
          {/if}
        </button>

        <button
          type="button"
          class="m-flashcard-speak"
          class:is-speaking={speaking}
          data-speak-word="true"
          aria-label={`朗读 ${current.word}`}
          aria-pressed={speaking}
          onclick={speakCurrent}
        >
          <Icon name="volume" size={19} />
        </button>
      </div>
    </div>

    <div class="m-flashcard-rating-bar">
      <div class="m-flashcard-rate-grid" role="group" aria-label="回忆程度评分">
        {#each RATING_OPTIONS as option (option.value)}
          <button
            type="button"
            class="m-flashcard-rate m-pressable tone-{option.value}"
            data-rating={numericRatingKeys ? option.numericKey : option.value}
            aria-pressed={lastPick === option.value}
            aria-label={`${option.label}：${option.hint}`}
            onclick={(event) => rate(option.value, event)}
          >
            <span class="m-flashcard-rate-icon" aria-hidden="true">
              <Icon name={option.icon} size={16} />
            </span>
            <span class="m-flashcard-rate-label">{option.label}</span>
            <span class="m-flashcard-rate-hint">{option.hint}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  .m-flashcard-deck {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: var(--m-measure-form);
    min-height: 100dvh;
    margin-inline: auto;
    padding: calc(var(--m-safe-top) + var(--m-space-4)) var(--m-space-4) 128px;
  }

  .m-flashcard-deck.is-embedded {
    min-height: 0;
    max-width: none;
    padding: 0 0 var(--m-space-4);
  }

  .m-flashcard-head {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    padding-bottom: var(--m-space-2);
  }

  .m-flashcard-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-flashcard-meta {
    display: flex;
    align-items: center;
    gap: var(--m-space-2);
    min-width: 0;
  }

  .m-flashcard-book-badge {
    flex-shrink: 0;
    width: 30px;
    height: 30px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-accent-wash);
    color: var(--m-accent);
  }

  .m-flashcard-book {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-flashcard-progress {
    flex-shrink: 0;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    border: 1px solid var(--m-rule-soft);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--m-ink-2);
  }

  .m-flashcard-meter {
    height: 6px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
    overflow: hidden;
  }

  .m-flashcard-meter-fill {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: var(--m-sky-hero);
    transform-origin: left center;
    transition: transform var(--m-dur-smooth) var(--m-ease-smooth);
    will-change: transform;
  }

  .m-flashcard-preview-hint {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.45;
  }

  .m-flashcard-stage {
    flex: 1;
    display: flex;
    align-items: stretch;
    padding: var(--m-space-2) 0 var(--m-space-4);
  }

  .m-flashcard-track {
    position: relative;
    flex: 1;
    display: flex;
    min-width: 0;
  }

  .m-flashcard {
    position: relative;
    overflow: hidden;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 320px;
    padding: var(--m-space-6) var(--m-space-4);
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: var(--m-radius-lg);
    background: var(--m-sky-hero);
    box-shadow: var(--m-sky-hero-shadow);
    color: #ffffff;
    text-align: center;
    cursor: grab;
    touch-action: pan-y;
    transform-origin: center 72%;
    transition: transform var(--m-dur-smooth) var(--m-ease-smooth);
    will-change: transform;
    user-select: none;
    -webkit-user-select: none;
  }

  .m-flashcard.is-dragging {
    cursor: grabbing;
    transition: none;
  }

  .m-flashcard.is-returning {
    transition: transform var(--m-dur-bouncy) var(--m-ease-bouncy);
  }

  .m-flashcard.is-flying {
    transition:
      transform 230ms var(--m-ease-snappy),
      opacity 210ms ease;
    opacity: 0;
    pointer-events: none;
  }

  .m-flashcard-glow {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(70% 55% at 18% 0%, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0) 70%),
      radial-gradient(60% 55% at 100% 100%, rgba(116, 186, 255, 0.35) 0%, rgba(116, 186, 255, 0) 72%);
    pointer-events: none;
  }

  .m-flashcard-veil {
    position: absolute;
    inset: 0;
    pointer-events: none;
    transition: opacity 120ms linear;
  }

  .m-flashcard-veil.veil-known {
    background: linear-gradient(90deg, color-mix(in srgb, var(--m-success) 72%, transparent) 0%, transparent 62%);
  }

  .m-flashcard-veil.veil-forgot {
    background: linear-gradient(270deg, color-mix(in srgb, var(--m-danger) 72%, transparent) 0%, transparent 62%);
  }

  .m-flashcard-hint {
    position: absolute;
    top: 50%;
    z-index: 3;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-pill);
    border: 2px solid currentColor;
    background: var(--m-surface-solid);
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.04em;
    pointer-events: none;
    opacity: var(--hint-progress, 0);
    transform: translateY(-50%) scale(calc(0.86 + 0.14 * var(--hint-progress, 0)));
    transition: opacity 100ms linear;
  }

  .m-flashcard-hint.hint-known {
    left: 14px;
    color: var(--m-success);
    background: color-mix(in srgb, var(--m-success-wash) 88%, #ffffff);
    transform-origin: left center;
    rotate: -8deg;
  }

  .m-flashcard-hint.hint-forgot {
    right: 14px;
    color: var(--m-danger);
    background: color-mix(in srgb, var(--m-danger-wash) 88%, #ffffff);
    transform-origin: right center;
    rotate: 8deg;
  }

  .m-flashcard-face {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--m-space-2);
    width: 100%;
    max-width: 42ch;
    pointer-events: none;
  }

  .m-flashcard-tag {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-pill);
    background: rgba(255, 255, 255, 0.16);
    border: 1px solid rgba(255, 255, 255, 0.2);
    color: rgba(255, 255, 255, 0.94);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-flashcard-word {
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.015em;
    line-height: 1.12;
    word-break: break-word;
    color: #ffffff;
    text-shadow: 0 2px 10px rgba(11, 36, 70, 0.18);
  }

  .m-flashcard-word-sm {
    font-size: var(--m-type-title);
    font-weight: 600;
    color: rgba(255, 255, 255, 0.86);
  }

  .m-flashcard-phonetic {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-body);
    color: rgba(255, 255, 255, 0.78);
  }

  .m-flashcard-tip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: var(--m-space-2);
    font-size: var(--m-type-meta);
    color: rgba(255, 255, 255, 0.72);
  }

  .m-flashcard-definition {
    font-size: var(--m-type-title);
    font-weight: 600;
    line-height: 1.45;
    color: #ffffff;
  }

  .m-flashcard-example {
    font-size: var(--m-type-body);
    line-height: 1.6;
    color: rgba(255, 255, 255, 0.9);
  }

  .m-flashcard-example-zh {
    font-size: var(--m-type-body);
    line-height: 1.6;
    color: rgba(255, 255, 255, 0.72);
  }

  .m-flashcard-speak {
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 4;
    width: var(--m-touch-min);
    height: var(--m-touch-min);
    padding: 0;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.32);
    background: rgba(255, 255, 255, 0.18);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    touch-action: manipulation;
    transition:
      transform var(--m-dur-snappy) var(--m-ease-snappy),
      background-color 180ms ease;
  }

  .m-flashcard-speak:active {
    transform: scale(0.92);
    background: rgba(255, 255, 255, 0.28);
  }

  .m-flashcard-speak.is-speaking {
    background: rgba(255, 255, 255, 0.34);
    box-shadow: 0 0 0 5px rgba(255, 255, 255, 0.18);
    animation: m-flashcard-speak-pulse 1.1s ease-in-out infinite;
  }

  .m-flashcard-rating-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    padding: 8px var(--m-space-4) calc(var(--m-safe-bottom) + 8px);
    background: linear-gradient(180deg, rgba(243, 248, 254, 0.96) 0%, var(--m-surface) 100%);
    border-top: 1px solid var(--m-rule-soft);
    box-shadow: 0 -8px 26px rgba(19, 57, 106, 0.1);
  }

  .m-flashcard-deck.is-embedded .m-flashcard-rating-bar {
    position: sticky;
    left: auto;
    right: auto;
    bottom: calc(var(--m-bottomnav-h) + var(--m-safe-bottom) + var(--m-space-2));
    padding: 8px;
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-lg);
    box-shadow: 0 10px 26px rgba(19, 57, 106, 0.12);
  }

  .m-flashcard-rate-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--m-space-2);
    width: 100%;
    max-width: calc(var(--m-measure-form) - 32px);
    margin-inline: auto;
  }

  .m-flashcard-deck.is-embedded .m-flashcard-rate-grid {
    max-width: none;
  }

  .m-flashcard-rate {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: var(--m-touch-thumb);
    padding: 8px;
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    cursor: pointer;
  }

  .m-flashcard-rate:active {
    transform: scale(0.95);
  }

  .m-flashcard-rate-icon {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-surface);
    box-shadow: 0 1px 4px rgba(19, 57, 106, 0.08);
  }

  .m-flashcard-rate-label {
    font-size: var(--m-type-body);
    font-weight: 600;
  }

  .m-flashcard-rate-hint {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-flashcard-rate.tone-forgot {
    border-color: color-mix(in srgb, var(--m-danger) 32%, transparent);
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-flashcard-rate.tone-fuzzy {
    border-color: color-mix(in srgb, var(--m-warning) 32%, transparent);
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-flashcard-rate.tone-remembered {
    border-color: color-mix(in srgb, var(--m-accent) 32%, transparent);
    background: var(--m-accent-wash);
    color: var(--m-accent);
  }

  .m-flashcard-rate.tone-easy {
    border-color: color-mix(in srgb, var(--m-success) 32%, transparent);
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-flashcard-rate[aria-pressed='true'] {
    box-shadow: inset 0 0 0 1.5px currentColor;
  }

  .m-flashcard-empty,
  .m-flashcard-done {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--m-space-2);
    padding: var(--m-space-4) var(--m-space-4);
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-lg);
    background:
      radial-gradient(80% 60% at 50% 0%, rgba(116, 186, 255, 0.16) 0%, rgba(116, 186, 255, 0) 72%),
      var(--m-surface);
    box-shadow: var(--m-card-shadow);
    text-align: center;
    color: var(--m-ink-2);
  }

  .m-flashcard-illustration {
    display: flex;
    justify-content: center;
    line-height: 0;
  }

  .m-flashcard-done-badge {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-sky-hero);
    color: #ffffff;
    box-shadow: var(--m-sky-hero-shadow);
  }

  .m-flashcard-empty-title,
  .m-flashcard-done-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-flashcard-empty-text,
  .m-flashcard-done-text {
    margin: 0;
    max-width: 32ch;
    font-size: var(--m-type-body);
    line-height: 1.55;
  }

  @keyframes m-flashcard-speak-pulse {
    0%,
    100% {
      transform: scale(1);
    }
    50% {
      transform: scale(1.06);
    }
  }

  @media (min-width: 600px) {
    .m-flashcard-deck:not(.is-embedded) {
      padding-inline: var(--m-space-6);
    }

    .m-flashcard-deck:not(.is-embedded) .m-flashcard-rating-bar {
      padding-inline: var(--m-space-6);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-flashcard,
    .m-flashcard-rate,
    .m-flashcard-meter-fill,
    .m-flashcard-speak {
      transition: none;
      animation: none;
    }

    .m-flashcard-rate:active,
    .m-flashcard-speak:active {
      transform: none;
    }
  }
</style>

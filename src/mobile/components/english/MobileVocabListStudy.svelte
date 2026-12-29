<script lang="ts">
  import Icon from '../../../components/Icon.svelte';
  import type { DictLearnerExtension } from '../../../lib';
  import { androidBridge } from '../../bridge';
  import MobileLearnerExtension from './MobileLearnerExtension.svelte';
  import {
    blindZhPrompt,
    cleanMeaning,
    shapeEntry,
    vocabMetaBadges,
    type VocabDeckCard,
    type VocabRating
  } from './mobileVocabStudy';

  interface Props {
    cards?: VocabDeckCard[];
    bookTitle?: string;
    extensions?: Record<string, DictLearnerExtension | null>;
    extLoadingWord?: string | null;
    onReveal?: (card: VocabDeckCard) => void;
    onSpeak?: (word: string) => void;
    onRate?: (payload: { card: VocabDeckCard; rating: VocabRating }) => void | Promise<void>;
    onBackToCard?: () => void;
  }

  type MaskMode = 'en' | 'zh' | 'none';

  const MASK_OPTIONS: { mode: MaskMode; label: string }[] = [
    { mode: 'en', label: '遮英文' },
    { mode: 'zh', label: '遮中文' },
    { mode: 'none', label: '对照' }
  ];

  const RATINGS: { rating: VocabRating; label: string; tone: string }[] = [
    { rating: 'forgot', label: '重来', tone: 'again' },
    { rating: 'fuzzy', label: '困难', tone: 'hard' },
    { rating: 'remembered', label: '良好', tone: 'good' },
    { rating: 'easy', label: '简单', tone: 'easy' }
  ];

  let {
    cards = [],
    bookTitle = '',
    extensions = {},
    extLoadingWord = null,
    onReveal,
    onSpeak,
    onRate,
    onBackToCard
  }: Props = $props();

  let mask = $state<MaskMode>('en');
  let revealed = $state<Set<string>>(new Set());
  let pending = $state<string | null>(null);

  const keyOf = (card: VocabDeckCard) => card.word.toLowerCase();
  let openCount = $derived(cards.filter((card) => revealed.has(keyOf(card))).length);
  let hint = $derived(
    mask === 'en'
      ? '看中文回想英文，点遮挡处核对。'
      : mask === 'zh'
        ? '看英文回想中文，点遮挡处核对。'
        : '中英对照，可直接评分。'
  );

  function setMask(next: MaskMode) {
    if (mask === next) return;
    mask = next;
    revealed = new Set();
    androidBridge.haptic('selection');
  }

  function resetRevealed() {
    revealed = new Set();
    androidBridge.haptic('selection');
  }

  function toggle(card: VocabDeckCard) {
    const key = keyOf(card);
    const next = new Set(revealed);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
      onReveal?.(card);
    }
    revealed = next;
    androidBridge.haptic('selection');
  }

  function speak(event: MouseEvent, word: string) {
    event.stopPropagation();
    androidBridge.haptic('selection');
    onSpeak?.(word);
  }

  async function rate(card: VocabDeckCard, rating: VocabRating) {
    if (pending) return;
    const key = keyOf(card);
    pending = key;
    androidBridge.haptic('tap');
    try {
      await onRate?.({ card, rating });
    } catch {
      // Parent reports failures via toast; keep the row available for retry.
    } finally {
      if (pending === key) pending = null;
    }
  }
</script>

<section class="m-vlist" aria-label="列表背诵" data-vocab-list="true">
  <header class="m-vlist-head">
    <div class="m-vlist-title-row">
      <span class="m-vlist-book">
        <Icon name="columns" size={16} />
        {bookTitle || '今日背词'}
      </span>
      <span class="m-vlist-progress">{cards.length > 0 ? `已显示 ${openCount} / ${cards.length}` : '0 / 0'}</span>
    </div>
    <div class="m-vlist-controls">
      <div class="m-vlist-mask" role="group" aria-label="列表遮挡模式">
        {#each MASK_OPTIONS as option (option.mode)}
          <button
            type="button"
            class="m-vlist-mask-btn"
            class:is-active={mask === option.mode}
            aria-pressed={mask === option.mode}
            data-mask={option.mode}
            onclick={() => setMask(option.mode)}
          >{option.label}</button>
        {/each}
      </div>
      {#if mask !== 'none' && openCount > 0}
        <button type="button" class="m-vlist-reset" onclick={resetRevealed}>
          <Icon name="rotate" size={14} />
          全部遮住
        </button>
      {/if}
    </div>
    <p class="m-vlist-hint">{hint}</p>
  </header>

  {#if cards.length === 0}
    <div class="m-vlist-empty m-card">
      <span class="m-vlist-empty-icon" aria-hidden="true">
        <Icon name="check" size={20} />
      </span>
      <h2>列表已背完</h2>
      <p>这一轮单词已经全部评分，可以切换词书或再选一批词。</p>
      {#if onBackToCard}
        <button type="button" class="m-vlist-empty-btn" onclick={onBackToCard}>
          回到卡片背诵
        </button>
      {/if}
    </div>
  {:else}
    <div class="m-vlist-table" role="list">
      <div class="m-vlist-cols" aria-hidden="true">
        <span>英文</span>
        <span>中文释义</span>
      </div>
      {#each cards as card (keyOf(card))}
        {@const key = keyOf(card)}
        {@const open = revealed.has(key)}
        {@const showEnglish = mask !== 'en' || open}
        {@const showChinese = mask !== 'zh' || open}
        {@const badges = vocabMetaBadges(card.meta)}
        {@const shape = card.senses?.length ? shapeEntry({ senses: card.senses }) : null}
        {@const ext = extensions[card.word] ?? null}
        <div class="m-vlist-row" class:is-open={open} role="listitem" data-vocab-row={card.word}>
          <div class="m-vlist-cell m-vlist-en">
            {#if !showEnglish}
              <button
                type="button"
                class="m-vlist-cover"
                aria-expanded={open}
                aria-label={`显示 ${card.word} 的英文`}
                onclick={() => toggle(card)}
              >
                <Icon name="eye" size={15} />
                <span>点击显示英文</span>
              </button>
            {:else}
              <div class="m-vlist-word-row">
                <span class="m-vlist-word" lang="en">{card.word}</span>
                {#if card.phonetic}<span class="m-vlist-ipa" lang="en">{card.phonetic}</span>{/if}
              </div>
              {#if badges.length > 0}
                <span class="m-vlist-badges">
                  {#each badges as badge (badge.key)}
                    <span class="m-vlist-badge tone-{badge.tone}">{badge.label}</span>
                  {/each}
                </span>
              {/if}
              <div class="m-vlist-row-actions">
                {#if onSpeak}
                  <button
                    type="button"
                    class="m-vlist-icon-btn"
                    aria-label={`朗读 ${card.word}`}
                    onclick={(event) => speak(event, card.word)}
                  >
                    <Icon name="volume" size={16} />
                  </button>
                {/if}
                {#if mask === 'en' && open}
                  <button type="button" class="m-vlist-hide" onclick={() => toggle(card)}>重新遮住</button>
                {/if}
              </div>
            {/if}
          </div>

          <div class="m-vlist-cell m-vlist-zh">
            {#if !showChinese}
              <button
                type="button"
                class="m-vlist-cover"
                aria-expanded={open}
                aria-label={`显示 ${card.word} 的中文释义`}
                onclick={() => toggle(card)}
              >
                <Icon name="eye" size={15} />
                <span>点击显示释义</span>
              </button>
            {:else if mask === 'en' && !open}
              <span class="m-vlist-blind">{blindZhPrompt(card)}</span>
            {:else}
              {#if shape && (shape.common.length > 0 || shape.domain.length > 0)}
                <div class="m-vlist-senses">
                  {#each shape.common as group, gi (group.pos + ':' + gi)}
                    <p class="m-vlist-sense">
                      {#if group.pos}<em lang="en">{group.pos}</em>{/if}
                      <span>{group.meanings.join('；')}</span>
                    </p>
                  {/each}
                  {#each shape.domain as itemSense, di (di)}
                    <p class="m-vlist-sense is-domain">
                      <span class="m-vlist-domain-tag">[{itemSense.label}]</span>
                      {#if itemSense.pos}<em lang="en">{itemSense.pos}</em>{/if}
                      <span>{itemSense.meaning}</span>
                    </p>
                  {/each}
                </div>
              {:else}
                <span class="m-vlist-blind">{cleanMeaning(card.definition) || '暂无释义'}</span>
              {/if}
              {#if mask === 'zh'}
                <button type="button" class="m-vlist-hide" onclick={() => toggle(card)}>重新遮住</button>
              {/if}
            {/if}
          </div>

          {#if open || mask === 'none'}
            <div class="m-vlist-more">
              {#if card.example}
                <p class="m-vlist-example" lang="en">{card.example}</p>
              {/if}
              {#if ext || extLoadingWord === card.word}
                <MobileLearnerExtension extension={ext} loading={extLoadingWord === card.word} />
              {/if}
              {#if onRate}
                <div class="m-vlist-rate" role="group" aria-label={`${card.word} 的回忆程度`}>
                  {#each RATINGS as option (option.rating)}
                    <button
                      type="button"
                      class="m-vlist-rate-btn tone-{option.tone}"
                      disabled={pending !== null}
                      data-list-rating={option.rating}
                      onclick={() => rate(card, option.rating)}
                    >{option.label}</button>
                  {/each}
                  {#if pending === key}<span class="m-vlist-pending" role="status">记录中…</span>{/if}
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .m-vlist {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
  }

  .m-vlist-head {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-vlist-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-vlist-book {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    color: var(--m-ink);
    font-size: var(--m-type-body);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-vlist-progress {
    flex-shrink: 0;
    padding: 0 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .m-vlist-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-vlist-mask {
    display: inline-flex;
    gap: 8px;
    padding: 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
  }

  .m-vlist-mask-btn {
    min-height: 36px;
    padding: 0 16px;
    border: none;
    border-radius: var(--m-radius-pill);
    background: transparent;
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-vlist-mask-btn.is-active {
    background: var(--m-surface);
    color: var(--m-primary);
    box-shadow: var(--m-card-shadow);
  }

  .m-vlist-reset,
  .m-vlist-hide {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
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

  .m-vlist-hint {
    margin: 0;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    line-height: 1.45;
  }

  .m-vlist-table {
    overflow: hidden;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
  }

  .m-vlist-cols,
  .m-vlist-row {
    display: grid;
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
  }

  .m-vlist-cols {
    padding: 8px 16px;
    border-bottom: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-vlist-row {
    border-bottom: var(--m-hairline) solid var(--m-rule);
  }

  .m-vlist-row:last-child {
    border-bottom: none;
  }

  .m-vlist-row.is-open {
    background: var(--m-accent-wash);
  }

  .m-vlist-cell {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
    padding: 16px;
  }

  .m-vlist-zh {
    border-inline-start: var(--m-hairline) solid var(--m-rule);
  }

  .m-vlist-word-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }

  .m-vlist-word {
    font-family: var(--m-font-serif);
    font-size: var(--m-type-title);
    font-weight: 600;
    line-height: 1.3;
    color: var(--m-primary);
    overflow-wrap: anywhere;
  }

  .m-vlist-ipa {
    color: var(--m-ink-3);
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
  }

  .m-vlist-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-vlist-badge {
    padding: 0 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-vlist-badge.tone-exam,
  .m-vlist-badge.tone-diff-advanced {
    border-color: transparent;
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-vlist-badge.tone-diff-basic {
    border-color: transparent;
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-vlist-badge.tone-diff-core {
    border-color: transparent;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-vlist-badge.tone-diff-hard {
    border-color: transparent;
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-vlist-row-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .m-vlist-icon-btn {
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

  .m-vlist-cover {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 8px;
    border: 1px dashed var(--m-rule-strong);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-vlist-blind {
    color: var(--m-ink);
    font-size: var(--m-type-body);
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .m-vlist-senses {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
  }

  .m-vlist-sense {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    margin: 0;
    color: var(--m-ink);
    font-size: var(--m-type-meta);
    line-height: 1.5;
  }

  .m-vlist-sense em {
    font-family: var(--m-font-serif);
    font-style: italic;
    font-weight: 600;
    color: var(--m-primary);
  }

  .m-vlist-domain-tag {
    padding: 0 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    white-space: nowrap;
  }

  .m-vlist-more {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 16px 16px;
  }

  .m-vlist-example {
    margin: 0;
    padding: 8px;
    border-inline-start: 2px solid var(--m-accent);
    border-radius: 0 var(--m-radius-sm) var(--m-radius-sm) 0;
    background: var(--m-surface);
    color: var(--m-ink-2);
    font-family: var(--m-font-serif);
    font-size: var(--m-type-meta);
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .m-vlist-rate {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding-top: 8px;
    border-top: var(--m-hairline) dashed var(--m-rule);
  }

  .m-vlist-rate-btn {
    min-height: 44px;
    padding: 0 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-vlist-rate-btn.tone-again {
    color: var(--m-danger);
  }

  .m-vlist-rate-btn.tone-hard {
    color: var(--m-warning);
  }

  .m-vlist-rate-btn.tone-good,
  .m-vlist-rate-btn.tone-easy {
    color: var(--m-success);
  }

  .m-vlist-rate-btn:disabled {
    opacity: 0.55;
  }

  .m-vlist-pending {
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
  }

  .m-vlist-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 32px 16px;
    text-align: center;
    color: var(--m-ink-2);
  }

  .m-vlist-empty-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-vlist-empty h2 {
    margin: 0;
    color: var(--m-ink);
    font-size: var(--m-type-title);
    font-weight: 600;
  }

  .m-vlist-empty p {
    margin: 0;
    font-size: var(--m-type-meta);
    line-height: 1.55;
  }

  .m-vlist-empty-btn {
    min-height: 44px;
    padding: 0 16px;
    border: none;
    border-radius: var(--m-radius-pill);
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  @media (max-width: 420px) {
    .m-vlist-cell {
      padding: 8px;
    }

    .m-vlist-more {
      padding: 0 8px 8px;
    }
  }
</style>

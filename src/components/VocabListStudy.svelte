<script lang="ts">
  import Icon from './Icon.svelte';
  import AnimatedList from './motion/AnimatedList.svelte';
  import VocabMetaBadges from './VocabMetaBadges.svelte';
  import { iceCue } from '../iceVoiceEvents';
  import {
    lookupLearnerExtension,
    speakWord,
    stopSpeaking,
    ttsSupported,
    type DictEntry,
    type DictLearnerExtension,
    type Rating,
    type VocabWordMeta
  } from '../lib';
  import {
    blindZhPrompt,
    cleanMeaning,
    phoneticText,
    shapeEntry
  } from './english/dictionary/senses';
  import LearnerExtension from './english/dictionary/LearnerExtension.svelte';

  interface StudyWord {
    word: string;
    entry: DictEntry;
    meta?: VocabWordMeta;
    example?: string;
  }

  interface Props {
    words: StudyWord[];
    onRate?: (word: string, rating: Rating) => Promise<void> | void;
    emptyText?: string;
  }

  let { words, onRate, emptyText = '没有可背诵的单词。' }: Props = $props();

  type MaskMode = 'en' | 'zh' | 'none';

  const MASK_MODES: { mode: MaskMode; label: string; title: string }[] = [
    { mode: 'en', label: '遮英文', title: '看中文回想英文，点击遮挡处核对答案' },
    { mode: 'zh', label: '遮中文', title: '看英文回想中文，点击遮挡处核对' },
    { mode: 'none', label: '对照显示', title: '英文和中文同时显示' }
  ];

  const RATINGS: { rating: Rating; label: string; tone: string }[] = [
    { rating: 1, label: '重来', tone: 'again' },
    { rating: 2, label: '困难', tone: 'hard' },
    { rating: 3, label: '良好', tone: 'good' },
    { rating: 4, label: '简单', tone: 'easy' }
  ];

  let mask = $state<MaskMode>('en');
  let revealed = $state<Set<string>>(new Set());
  let pending = $state<string | null>(null);
  let error = $state('');
  let extByKey = $state<Record<string, DictLearnerExtension | null>>({});
  let extLoadingKey = $state('');

  const keyOf = (item: StudyWord) => item.word.toLowerCase();
  const displayWord = (item: StudyWord) => item.entry.word || item.word;

  function meaningOf(entry: DictEntry): string {
    const zh = entry.senses
      .map((s) => cleanMeaning(s.meaning))
      .filter(Boolean);
    return zh.length ? zh.join('；') : '（暂无释义）';
  }

  let openCount = $derived(words.filter((item) => revealed.has(keyOf(item))).length);
  let hint = $derived(
    mask === 'en'
      ? '看中文回想英文，点击遮挡处核对答案。'
      : mask === 'zh'
        ? '看英文回想中文释义，点击遮挡处核对答案。'
        : '英文和中文对照显示；切到遮挡模式后核对答案并记录记忆程度。'
  );

  function setMask(next: MaskMode) {
    if (mask === next) return;
    mask = next;
    revealed = new Set();
    error = '';
    stopSpeaking();
  }

  function resetRevealed() {
    revealed = new Set();
    error = '';
    stopSpeaking();
  }

  function toggle(key: string, word: string) {
    const next = new Set(revealed);
    if (next.has(key)) {
      next.delete(key);
      stopSpeaking();
    } else {
      next.add(key);
      void loadExtension(key, word);
    }
    revealed = next;
  }

  async function loadExtension(key: string, word: string) {
    if (Object.hasOwn(extByKey, key)) return;
    extLoadingKey = key;
    try {
      const ext = await lookupLearnerExtension(word);
      extByKey = { ...extByKey, [key]: ext };
    } catch {
      extByKey = { ...extByKey, [key]: null };
    } finally {
      if (extLoadingKey === key) extLoadingKey = '';
    }
  }

  async function rate(key: string, rating: Rating) {
    if (!onRate || pending) return;
    pending = key;
    error = '';
    stopSpeaking();
    try {
      await onRate(key, rating);
      if (words.length <= 1) iceCue('english_18');
      const next = new Set(revealed);
      next.delete(key);
      revealed = next;
    } catch (err) {
      error = err instanceof Error ? err.message : '记录失败，请重试。';
    } finally {
      pending = null;
    }
  }
</script>

{#if words.length === 0}
  <div class="v-empty">
    <strong>{emptyText}</strong>
  </div>
{:else}
  <section class="list-study" aria-label="选词列表背诵">
    <div class="list-bar">
      <div class="seg" role="group" aria-label="列表遮挡模式">
        {#each MASK_MODES as option (option.mode)}
          <button
            type="button"
            class="seg-btn"
            class:is-active={mask === option.mode}
            aria-pressed={mask === option.mode}
            title={option.title}
            onclick={() => setMask(option.mode)}
          >{option.label}</button>
        {/each}
      </div>
      <div class="list-meta">
        <span class="list-progress" aria-live="polite">
          {#if mask === 'none'}对照显示 {words.length} 词{:else}已显示 {openCount} / {words.length}{/if}
        </span>
        {#if mask !== 'none' && openCount > 0}
          <button type="button" class="btn btn-sm btn-ghost" onclick={resetRevealed}>
            <Icon name="rotate" size={14} />全部遮住
          </button>
        {/if}
      </div>
    </div>
    <p class="list-hint">{hint}</p>
    {#if error}
      <p class="alert alert-error" role="alert">{error}</p>
    {/if}

    <div class="vocab-table">
      <div class="vocab-list-head" aria-hidden="true">
        <span>英文</span>
        <span>中文释义</span>
      </div>
      <AnimatedList
        as="div"
        class="vocab-study-list"
        items={words}
        key={(item) => keyOf(item)}
        label="待复习单词"
      >
        {#snippet children(item, index)}
          {@const key = keyOf(item)}
          {@const word = displayWord(item)}
          {@const open = revealed.has(key)}
          {@const showEnglish = mask !== 'en' || open}
          {@const showFullChinese = mask === 'none' || open}
          <div class="word-row" class:is-open={open} class:is-pending={pending === key}>
            <div class="cell cell-en">
              {#if !showEnglish}
                <button
                  type="button"
                  class="mask-cover"
                  aria-expanded={open}
                  aria-label={`显示第 ${index + 1} 行的英文`}
                  onclick={() => toggle(key, word)}
                >
                  <Icon name="eye" size={15} />
                  <span>点击显示英文</span>
                </button>
              {:else}
                {@const displayIpa = phoneticText(item.entry.phonetic)}
                <div class="english-head">
                  <div class="row-head">
                    <span class="word-main" lang="en">{word}</span>
                    {#if displayIpa}<span class="ipa" lang="en">{displayIpa}</span>{/if}
                  </div>
                  <div class="cell-actions">
                    {#if ttsSupported()}
                      <button
                        type="button"
                        class="speak-btn icon-btn"
                        aria-label={`试听 ${word}`}
                        title="试听单词"
                        onclick={() => speakWord(word)}
                      >
                        <Icon name="volume" size={16} />
                      </button>
                    {/if}
                    {#if mask === 'en' && open}
                      <button
                        type="button"
                        class="hide-btn"
                        aria-label={`重新遮住第 ${index + 1} 行`}
                        onclick={() => toggle(key, word)}
                      >重新遮住</button>
                    {/if}
                  </div>
                </div>
                {#if item.meta && (mask === 'none' || open)}
                  <VocabMetaBadges meta={item.meta} compact />
                {/if}
              {/if}
            </div>

            <div class="cell cell-zh">
              {#if mask === 'zh' && !open}
                <button
                  type="button"
                  class="mask-cover"
                  aria-expanded={open}
                  aria-label={`显示第 ${index + 1} 行的中文释义`}
                  onclick={() => toggle(key, word)}
                >
                  <Icon name="eye" size={15} />
                  <span>点击显示中文释义</span>
                </button>
              {:else if mask === 'en' && !open}
                <span class="meaning-front">{blindZhPrompt(item.entry)}</span>
              {:else}
                {#if showFullChinese}
                  {@const shape = shapeEntry(item.entry)}
                  {#if shape.common.length > 0 || shape.domain.length > 0}
                    <span class="senses">
                      {#each shape.common as group, gi (group.pos + ':' + gi)}
                        {#each group.meanings as meaning, mi (mi)}
                          <span class="sense">
                            {#if mi === 0 && group.pos}<em lang="en">{group.pos}</em>{:else if mi > 0}<span class="sense-indent" aria-hidden="true"></span>{/if}
                            {cleanMeaning(meaning)}
                          </span>
                        {/each}
                      {/each}
                      {#each shape.domain as itemSense, di (di)}
                        <span class="sense is-domain">
                          <span class="domain-tag">[{itemSense.label}]</span>
                          {#if itemSense.pos}<em lang="en">{itemSense.pos}</em>{/if}
                          {cleanMeaning(itemSense.meaning)}
                        </span>
                      {/each}
                    </span>
                  {:else}
                    <span class="meaning-front">{meaningOf(item.entry)}</span>
                  {/if}
                  {#if mask === 'zh'}
                    <button
                      type="button"
                      class="hide-btn hide-zh-btn"
                      aria-label={`重新遮住第 ${index + 1} 行`}
                      onclick={() => toggle(key, word)}
                    >重新遮住</button>
                  {/if}
                {/if}
              {/if}
            </div>

            {#if open && mask !== 'none' && (item.example || extByKey[key] || extLoadingKey === key || onRate)}
              <div class="row-more">
                {#if item.example}
                  <p class="study-example" lang="en">{item.example}</p>
                {/if}
                {#if extByKey[key] || extLoadingKey === key}
                  <div class="study-ext">
                    <LearnerExtension extension={extByKey[key] ?? null} loading={extLoadingKey === key} compact />
                  </div>
                {/if}
                {#if onRate}
                  <div class="rate-row" role="group" aria-label={`${word} 的回忆程度`}>
                    {#each RATINGS as itemRating}
                      <button
                        type="button"
                        class="rate-btn tone-{itemRating.tone}"
                        disabled={pending !== null}
                        onclick={() => rate(key, itemRating.rating)}
                      >{itemRating.label}</button>
                    {/each}
                    {#if pending === key}<span class="rate-status" role="status">记录中…</span>{/if}
                  </div>
                {/if}
              </div>
            {/if}
          </div>
        {/snippet}
      </AnimatedList>
    </div>
  </section>
{/if}

<style>
  .list-study {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .list-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .seg {
    display: inline-flex;
    padding: 3px;
    gap: 2px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .seg-btn {
    min-height: 30px;
    padding: 4px 14px;
    border: 0;
    border-radius: 99px;
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .seg-btn:hover {
    color: var(--ink);
  }

  .seg-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    box-shadow: 0 1px 4px rgba(19, 57, 106, 0.12);
  }

  .list-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .list-progress {
    font-size: 12.5px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .list-hint {
    margin: 0 0 4px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .vocab-table {
    border: 1px solid var(--rule);
    border-radius: 14px;
    background: var(--card);
    overflow: hidden;
  }

  .vocab-list-head,
  .word-row {
    display: grid;
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.15fr);
  }

  .vocab-list-head {
    padding: 9px 16px;
    border-bottom: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-3);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
  }

  :global(.vocab-study-list) {
    display: block;
    margin: 0;
    padding: 0;
  }

  .word-row {
    position: relative;
    border-bottom: 1px solid var(--rule);
    transition: background-color var(--duration-fast) ease;
  }

  .word-row:last-child {
    border-bottom: 0;
  }

  .word-row.is-open {
    background: color-mix(in srgb, var(--green-wash) 34%, var(--card));
  }

  .word-row.is-pending {
    opacity: 0.82;
  }

  .cell {
    min-width: 0;
    padding: 13px 16px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 7px;
  }

  .cell-zh {
    border-left: 1px solid var(--rule);
  }

  .english-head {
    width: 100%;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .cell-actions {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .row-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }

  .word-main {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--green-800);
    overflow-wrap: anywhere;
  }

  .ipa {
    font-size: 13px;
    color: var(--ink-2);
  }

  .mask-cover {
    width: 100%;
    min-height: 42px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 12px;
    border: 1px dashed color-mix(in srgb, var(--ink-3) 42%, var(--rule));
    border-radius: 9px;
    background:
      repeating-linear-gradient(
        135deg,
        color-mix(in srgb, var(--paper-2) 82%, var(--card)) 0,
        color-mix(in srgb, var(--paper-2) 82%, var(--card)) 8px,
        var(--paper-2) 8px,
        var(--paper-2) 16px
      );
    color: var(--ink-3);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .mask-cover:hover {
    border-color: color-mix(in srgb, var(--green-700) 42%, var(--rule));
    color: var(--green-800);
  }

  .mask-cover:focus-visible,
  .hide-btn:focus-visible,
  .speak-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .meaning-front {
    font-size: 16px;
    line-height: 1.55;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .senses {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .sense em {
    font-family: var(--font-display);
    font-style: italic;
    color: var(--brass-ink);
    margin-right: 4px;
  }

  .sense-indent {
    display: inline-block;
    width: 1.55em;
  }

  .sense.is-domain {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px;
  }

  .domain-tag {
    padding: 0 5px;
    border-radius: 5px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 11px;
    line-height: 1.6;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .speak-btn {
    flex: none;
    color: var(--green-500);
  }

  .hide-btn {
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-3);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    padding: 3px 6px;
    cursor: pointer;
  }

  .hide-btn:hover {
    background: var(--nav-hover);
    color: var(--ink);
  }

  .hide-zh-btn {
    align-self: flex-start;
  }

  .row-more {
    grid-column: 1 / -1;
    padding: 0 16px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .study-example {
    margin: 0;
    padding: 8px 11px;
    border-left: 2px solid color-mix(in srgb, var(--green-700) 38%, var(--rule));
    border-radius: 0 8px 8px 0;
    background: var(--paper-2);
    font-family: var(--font-display);
    font-size: 14px;
    line-height: 1.65;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .study-ext {
    padding-top: 8px;
    border-top: 1px dashed var(--rule);
  }

  .rate-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 8px;
    border-top: 1px dashed var(--rule);
  }

  .rate-btn {
    min-height: 30px;
    padding: 4px 12px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color var(--duration-fast) ease, border-color var(--duration-fast) ease;
  }

  .rate-btn:hover:not(:disabled) {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
  }

  .rate-btn.tone-again:hover:not(:disabled) {
    border-color: var(--danger);
    background: var(--danger-wash);
  }

  .rate-btn.tone-hard:hover:not(:disabled) {
    border-color: var(--brass);
    background: var(--brass-wash);
  }

  .rate-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .rate-status {
    font-size: 12px;
    color: var(--ink-3);
  }

  @media (max-width: 719px) {
    .vocab-list-head,
    .word-row {
      grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
    }

    .vocab-list-head {
      padding: 8px 12px;
    }

    .cell {
      padding: 11px 12px;
    }

    .row-more {
      padding: 0 12px 11px;
    }

    .word-main {
      font-size: 18px;
    }

    .meaning-front {
      font-size: 14.5px;
    }

    .mask-cover {
      padding: 7px 8px;
      font-size: 12px;
    }

    .list-bar {
      align-items: flex-start;
    }
  }
</style>
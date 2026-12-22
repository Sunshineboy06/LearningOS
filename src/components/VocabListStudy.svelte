<script lang="ts">
  import Icon from './Icon.svelte';
  import AnimatedList from './motion/AnimatedList.svelte';
  import VocabMetaBadges from './VocabMetaBadges.svelte';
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

  type Direction = 'en' | 'zh';

  const RATINGS: { rating: Rating; label: string; tone: string }[] = [
    { rating: 1, label: '重来', tone: 'again' },
    { rating: 2, label: '困难', tone: 'hard' },
    { rating: 3, label: '良好', tone: 'good' },
    { rating: 4, label: '简单', tone: 'easy' }
  ];

  let direction = $state<Direction>('en');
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

  function setDirection(next: Direction) {
    if (direction === next) return;
    direction = next;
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
      <div class="seg" role="group" aria-label="列表显示语言">
        <button
          type="button"
          class="seg-btn"
          class:is-active={direction === 'en'}
          aria-pressed={direction === 'en'}
          onclick={() => setDirection('en')}
        >只显示英文</button>
        <button
          type="button"
          class="seg-btn"
          class:is-active={direction === 'zh'}
          aria-pressed={direction === 'zh'}
          onclick={() => setDirection('zh')}
        >只显示中文</button>
      </div>
      <span class="list-progress" aria-live="polite">已显示 {openCount} / {words.length}</span>
    </div>
    <p class="list-hint">
      {direction === 'en' ? '点单词显示中文释义，揭示后可试听发音。' : '点中文释义显示英文单词，揭示后可试听发音。'}
    </p>
    {#if error}
      <p class="alert alert-error" role="alert">{error}</p>
    {/if}

    <AnimatedList
      as="div"
      class="vocab-study-list"
      items={words}
      key={(item) => keyOf(item)}
      label="待复习单词"
      stagger={36}
      duration={200}
    >
      {#snippet children(item)}
        {@const key = keyOf(item)}
        {@const open = revealed.has(key)}
        {@const word = displayWord(item)}
        <div class="word-row" class:is-open={open} class:is-pending={pending === key}>
          <div class="row-main">
            <button
              type="button"
              class="reveal"
              aria-expanded={open}
              aria-label={open ? `收起 ${word}` : direction === 'en' ? `显示 ${word} 的中文释义` : `显示这个中文释义对应的英文单词`}
              onclick={() => toggle(key, word)}
            >
              {#if open}
                {@const shape = shapeEntry(item.entry)}
                {@const displayIpa = phoneticText(item.entry.phonetic)}
                <span class="row-head">
                  <span class="word-main" lang="en">{word}</span>
                  {#if displayIpa}<span class="ipa" lang="en">{displayIpa}</span>{/if}
                </span>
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
                {#if item.meta}
                  <VocabMetaBadges meta={item.meta} compact />
                {/if}
              {:else if direction === 'en'}
                <span class="word-front" lang="en">{word}</span>
              {:else}
                <span class="meaning-front">{blindZhPrompt(item.entry)}</span>
              {/if}
            </button>
            {#if open && ttsSupported()}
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
          </div>

          {#if open && item.example}
            <p class="study-example" lang="en">{item.example}</p>
          {/if}

          {#if open && (extByKey[key] || extLoadingKey === key)}
            <div class="study-ext">
              <LearnerExtension extension={extByKey[key] ?? null} loading={extLoadingKey === key} compact />
            </div>
          {/if}

          {#if open && onRate}
            <div class="rate-row" role="group" aria-label={`${word} 的回忆程度`}>
              {#each RATINGS as item}
                <button
                  type="button"
                  class="rate-btn tone-{item.tone}"
                  disabled={pending !== null}
                  onclick={() => rate(key, item.rating)}
                >{item.label}</button>
              {/each}
              {#if pending === key}<span class="rate-status" role="status">记录中…</span>{/if}
            </div>
          {/if}
        </div>
      {/snippet}
    </AnimatedList>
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

  :global(.vocab-study-list) {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .word-row {
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--card);
    padding: 13px 15px;
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .word-row.is-open {
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 42%, var(--card));
  }

  .word-row.is-pending {
    opacity: 0.82;
  }

  .row-main {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .reveal {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .reveal:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 4px;
    border-radius: 6px;
  }

  .word-front,
  .word-main {
    font-family: var(--font-display);
    font-size: 21px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--green-800);
    overflow-wrap: anywhere;
  }

  .row-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }

  .ipa {
    font-size: 13px;
    color: var(--ink-2);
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
    align-self: center;
    color: var(--green-500);
  }

  .study-ext {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px dashed var(--rule);
  }

  .study-example {
    margin: 10px 0 0;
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

  .rate-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
    padding-top: 10px;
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
    .word-front,
    .word-main {
      font-size: 19px;
    }

    .list-bar {
      align-items: flex-start;
    }
  }
</style>

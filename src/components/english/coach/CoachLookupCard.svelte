<script lang="ts">
  import Icon from '../../Icon.svelte';
  import LearnerExtension from '../dictionary/LearnerExtension.svelte';
  import { cleanMeaning, phoneticText, summaryItems } from '../dictionary/senses';
  import {
    saveWord,
    speakWord,
    ttsSupported,
    type RichLookupResult
  } from '../../../lib';

  interface Props {
    lookup: RichLookupResult;
    sentence?: string;
    articleId?: string;
    articleTitle?: string;
  }

  let { lookup, sentence = '', articleId = '', articleTitle = 'Coach' }: Props = $props();

  let entry = $derived(lookup.entry);
  let word = $derived(entry?.word ?? lookup.query);
  let ipa = $derived(
    phoneticText(entry?.phonetic) ||
      phoneticText(lookup.extension?.pronunciations?.[0]?.ipa) ||
      phoneticText(lookup.contextMatch?.matchedPronunciation?.ipa)
  );
  let summary = $derived(entry ? summaryItems(entry, 2) : []);
  let saving = $state(false);
  let saved = $state(false);
  let saveError = $state('');

  async function save() {
    if (!entry || saving) return;
    saving = true;
    saveError = '';
    try {
      await saveWord(entry, {
        articleId,
        articleTitle,
        sentence: sentence.trim() || lookup.query
      });
      saved = true;
    } catch (error) {
      saveError = error instanceof Error && error.message ? error.message : '收入词本失败，请重试。';
    } finally {
      saving = false;
    }
  }
</script>

<section class="lookup-card" aria-label="查词卡片">
  <header class="lookup-head">
    <div class="lookup-title">
      <strong lang="en">{word}</strong>
      {#if ipa}<span class="lookup-ipa" lang="en">{ipa}</span>{/if}
      {#if ttsSupported()}
        <button
          type="button"
          class="icon-btn mini-speak"
          aria-label={`朗读 ${word}`}
          onclick={() => speakWord(word)}
        ><Icon name="volume" size={14} /></button>
      {/if}
    </div>
    {#if entry}
      <button type="button" class="btn btn-sm" disabled={saved || saving} onclick={() => void save()}>
        <Icon name={saved ? 'check' : 'bookmark'} size={14} />{saved ? '已收入词本' : saving ? '保存中…' : '收入词本'}
      </button>
    {/if}
  </header>

  {#if sentence.trim()}
    <p class="lookup-context"><span>当前句</span><q lang="en">{sentence.trim()}</q></p>
  {/if}

  {#if summary.length > 0}
    <ul class="lookup-senses" aria-label="中文释义">
      {#each summary as item, index (index)}
        <li>
          {#if item.label}<span class="domain-tag">[{item.label}]</span>{/if}
          {#if item.pos}<em lang="en">{item.pos}</em>{/if}
          <span>{cleanMeaning(item.meaning)}</span>
        </li>
      {/each}
    </ul>
  {:else if !lookup.extension && !lookup.contextMatch}
    <p class="lookup-empty">词典中暂未收录这个词。</p>
  {/if}

  {#if entry}
    <LearnerExtension extension={lookup.extension} contextMatch={lookup.contextMatch} compact />
  {:else if lookup.extension || lookup.contextMatch}
    <LearnerExtension extension={lookup.extension} contextMatch={lookup.contextMatch} compact />
  {/if}

  {#if lookup.aiContext?.meaning}
    <div class="lookup-ai">
      <span class="ai-label"><Icon name="sparkles" size={12} />语境释义</span>
      <p>{lookup.aiContext.meaning}</p>
      {#if lookup.aiContext.note}<p class="ai-note">{lookup.aiContext.note}</p>{/if}
    </div>
  {/if}

  {#if saveError}<p class="lookup-error" role="alert">{saveError}</p>{/if}
</section>

<style>
  .lookup-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 12px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--card);
    min-width: 0;
  }

  .lookup-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .lookup-title {
    display: flex;
    align-items: baseline;
    gap: 7px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .lookup-title strong {
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 600;
    color: var(--green-800);
    overflow-wrap: anywhere;
  }

  .lookup-ipa {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .mini-speak {
    align-self: center;
    width: 24px;
    height: 24px;
    color: var(--green-500);
  }

  .lookup-context {
    margin: 0;
    padding: 6px 9px;
    border-radius: 8px;
    background: var(--paper-2);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .lookup-context span {
    color: var(--ink-3);
    font-size: 11px;
    font-weight: 700;
    margin-right: 5px;
  }

  .lookup-context q {
    font-family: var(--font-display);
    color: var(--ink);
  }

  .lookup-senses {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink);
  }

  .lookup-senses li {
    display: flex;
    align-items: baseline;
    gap: 5px;
    flex-wrap: wrap;
    overflow-wrap: anywhere;
  }

  .lookup-senses em {
    font-family: var(--font-display);
    font-style: italic;
    color: var(--brass-ink);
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

  .lookup-empty {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .lookup-ai {
    padding: 7px 9px;
    border-radius: 8px;
    background: var(--green-wash);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .ai-label {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-bottom: 2px;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--green-700);
  }

  .lookup-ai p {
    margin: 0;
  }

  .ai-note {
    margin-top: 3px !important;
    color: var(--ink-3);
  }

  .lookup-error {
    margin: 0;
    font-size: 12px;
    color: var(--danger);
  }
</style>

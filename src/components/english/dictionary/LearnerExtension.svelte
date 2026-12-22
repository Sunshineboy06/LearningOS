<script lang="ts">
  import type { DictContextMatch, DictLearnerExtension } from '../../../lib';
  import Icon from '../../Icon.svelte';
  import { cleanMeaning, phoneticText } from './senses';

  interface Props {
    extension: DictLearnerExtension | null;
    contextMatch?: DictContextMatch | null;
    loading?: boolean;
    compact?: boolean;
  }

  let {
    extension,
    contextMatch = null,
    loading = false,
    compact = false
  }: Props = $props();

  let hasExtensionContent = $derived(Boolean(
    extension && (
      (extension.pronunciations?.length ?? 0) > 0 ||
      (extension.collocations?.length ?? 0) > 0 ||
      (extension.examples?.length ?? 0) > 0 ||
      (extension.secondarySenses?.length ?? 0) > 0 ||
      (extension.confusables?.length ?? 0) > 0 ||
      (extension.derivations?.length ?? 0) > 0 ||
      extension.anomaly
    )
  ));
  let showContextMatch = $derived(Boolean(
    contextMatch && !(
      contextMatch.confidence === 'low'
      && /^(?:默认优先常用义|未触发特定搭配或词性线索)/.test(contextMatch.reason.trim())
    )
  ));
  let visible = $derived(Boolean(showContextMatch || hasExtensionContent || loading));

  const CONFIDENCE_LABEL: Record<DictContextMatch['confidence'], string> = {
    high: '高',
    medium: '中',
    low: '低'
  };
</script>

{#if visible}
  <div class="learner-ext" class:is-compact={compact} aria-label="词典拓展">
    {#if showContextMatch && contextMatch}
      <section class="context-match" aria-label="语境匹配释义">
        <div class="context-head">
          <span class="section-kicker"><Icon name="sparkles" size={13} />在当前语境中</span>
          <span class="confidence" data-level={contextMatch.confidence}>匹配度 {CONFIDENCE_LABEL[contextMatch.confidence]}</span>
        </div>
        <p class="context-sense">
          {#if contextMatch.sense.pos}<em lang="en">{cleanMeaning(contextMatch.sense.pos)}</em>{/if}
          <span>{cleanMeaning(contextMatch.sense.meaning)}</span>
        </p>
        {#if contextMatch.matchedCollocation}
          <p class="context-collocation">
            <span lang="en">{contextMatch.matchedCollocation.phrase}</span>
            <span aria-hidden="true">·</span>
            <span>{cleanMeaning(contextMatch.matchedCollocation.meaning)}</span>
          </p>
        {/if}
        {#if contextMatch.matchedPronunciation?.ipa}
          <p class="context-pron">
            此处读音 <span lang="en">{phoneticText(contextMatch.matchedPronunciation.ipa)}</span>
            {#if contextMatch.matchedPronunciation.note}<span class="muted">（{cleanMeaning(contextMatch.matchedPronunciation.note)}）</span>{/if}
          </p>
        {/if}
        <p class="context-reason">{cleanMeaning(contextMatch.reason)}</p>
      </section>
    {/if}

    {#if extension?.anomaly}
      <div class="anomaly-note" role="note">
        <strong>词条提示</strong>
        <span>{cleanMeaning(extension.anomaly.note)}</span>
        {#if extension.anomaly.suggestedHeadword}
          <span class="muted">建议查看：<span lang="en">{extension.anomaly.suggestedHeadword}</span></span>
        {/if}
      </div>
    {/if}

    {#if loading && !hasExtensionContent && !contextMatch}
      <p class="ext-loading" role="status">正在补充搭配、双语例句与辨析…</p>
    {/if}

    {#if extension?.pronunciations && extension.pronunciations.length > 0}
      <section class="ext-section" aria-label="分词性读音">
        <h4>分词性读音</h4>
        <ul class="pron-list">
          {#each extension.pronunciations as item, index (item.pos + ':' + index)}
            <li class="pron-item">
              {#if item.pos}<span class="pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
              <span class="ipa" lang="en">{phoneticText(item.ipa)}</span>
              {#if item.note}<span class="muted">{cleanMeaning(item.note)}</span>{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.collocations && extension.collocations.length > 0}
      <section class="ext-section" aria-label="常见搭配">
        <h4>常见搭配</h4>
        <ul class="collocation-list">
          {#each extension.collocations as item, index (item.phrase + ':' + index)}
            <li class="collocation-item">
              <div class="collocation-main">
                <span class="phrase" lang="en">{cleanMeaning(item.phrase)}</span>
                {#if item.pos}<span class="pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
              </div>
              <span class="meaning">{cleanMeaning(item.meaning)}</span>
              {#if item.note}<span class="muted">{cleanMeaning(item.note)}</span>{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.examples && extension.examples.length > 0}
      <section class="ext-section" aria-label="双语例句">
        <h4>双语例句</h4>
        <ul class="example-list">
          {#each extension.examples as item, index (item.en + ':' + index)}
            <li class="example-item">
              <p class="example-en" lang="en">{cleanMeaning(item.en)}</p>
              <p class="example-zh">{cleanMeaning(item.zh)}</p>
              {#if item.source === 'exam' || item.sensePos}
                <div class="example-meta">
                  {#if item.source === 'exam'}<span class="source-pill">真题例句</span>{/if}
                  {#if item.sensePos}<span class="muted" lang="en">{cleanMeaning(item.sensePos)}</span>{/if}
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.secondarySenses && extension.secondarySenses.length > 0}
      <section class="ext-section" aria-label="熟词僻义">
        <h4>熟词僻义</h4>
        <ul class="secondary-list">
          {#each extension.secondarySenses as item, index (item.pos + ':' + index)}
            <li class="secondary-item">
              <div class="secondary-head">
                {#if item.pos}<span class="pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
                <span class="meaning">{cleanMeaning(item.meaning)}</span>
              </div>
              {#if item.cue}<p class="cue">提示：{cleanMeaning(item.cue)}</p>{/if}
              {#if item.example}
                <div class="secondary-example">
                  <p class="example-en" lang="en">{cleanMeaning(item.example.en)}</p>
                  <p class="example-zh">{cleanMeaning(item.example.zh)}</p>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.confusables && extension.confusables.length > 0}
      <section class="ext-section" aria-label="易混词辨析">
        <h4>易混词辨析</h4>
        <ul class="confusable-list">
          {#each extension.confusables as item, index (item.word + ':' + index)}
            <li class="confusable-item">
              <span class="confusable-word" lang="en">{cleanMeaning(item.word)}</span>
              <span class="meaning">{cleanMeaning(item.diff)}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.derivations && extension.derivations.length > 0}
      <section class="ext-section" aria-label="派生词">
        <h4>派生词</h4>
        <ul class="derivation-list">
          {#each extension.derivations as item, index (item.word + ':' + index)}
            <li class="derivation-item">
              <span class="derivative" lang="en">{cleanMeaning(item.word)}</span>
              {#if item.pos}<span class="pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
              <span class="relation">{cleanMeaning(item.relation)}</span>
              {#if item.meaning}<span class="meaning">{cleanMeaning(item.meaning)}</span>{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
{/if}

<style>
  .learner-ext {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .context-match {
    padding: 11px 13px;
    border: 1px solid color-mix(in srgb, var(--green-700) 24%, var(--rule));
    border-radius: 12px;
    background: color-mix(in srgb, var(--green-wash) 60%, var(--card));
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .context-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .section-kicker {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--green-700);
  }

  .confidence {
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 10.5px;
    color: var(--ink-2);
  }

  .confidence[data-level='high'] {
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 28%, var(--rule));
  }

  .confidence[data-level='low'] {
    color: var(--ink-3);
  }

  .context-sense {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .context-sense em,
  .pos {
    font-family: var(--font-display);
    font-style: italic;
    color: var(--brass-ink);
  }

  .context-sense em {
    margin-right: 6px;
  }

  .context-collocation,
  .context-pron {
    margin: 0;
    display: flex;
    align-items: baseline;
    gap: 5px;
    flex-wrap: wrap;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .context-collocation [lang='en'] {
    font-family: var(--font-display);
    color: var(--ink);
  }

  .context-reason {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .anomaly-note {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    padding: 8px 11px;
    border-radius: 10px;
    border: 1px dashed color-mix(in srgb, var(--brass) 38%, var(--rule));
    background: color-mix(in srgb, var(--brass-wash) 45%, var(--card));
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .anomaly-note strong {
    color: var(--brass-ink);
    font-size: 12px;
  }

  .ext-loading {
    margin: 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .ext-section {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .ext-section h4 {
    margin: 0;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--ink-3);
  }

  .ext-section ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .pron-list {
    flex-direction: row !important;
    flex-wrap: wrap;
    gap: 6px 12px !important;
  }

  .pron-item,
  .collocation-item,
  .secondary-item,
  .confusable-item,
  .derivation-item {
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .pron-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .pron-item .ipa {
    color: var(--ink);
  }

  .collocation-item {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .collocation-main {
    display: flex;
    align-items: baseline;
    gap: 5px;
    flex-wrap: wrap;
  }

  .phrase {
    font-family: var(--font-display);
    font-weight: 600;
    color: var(--ink);
  }

  .meaning {
    color: var(--ink-2);
  }

  .muted {
    color: var(--ink-3);
    font-size: 11.5px;
  }

  .example-item {
    padding: 8px 10px;
    border-radius: 9px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .example-en {
    margin: 0;
    font-family: var(--font-display);
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .example-zh {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .example-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .source-pill {
    padding: 0 6px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 10.5px;
  }

  .secondary-head {
    display: flex;
    align-items: baseline;
    gap: 6px;
    flex-wrap: wrap;
  }

  .cue {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .secondary-example {
    margin-top: 5px;
    padding: 6px 9px;
    border-left: 2px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    border-radius: 0 8px 8px 0;
    background: var(--paper-2);
  }

  .confusable-item,
  .derivation-item {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 7px;
  }

  .confusable-word,
  .derivative {
    font-family: var(--font-display);
    font-weight: 600;
    color: var(--ink);
  }

  .relation {
    font-size: 11.5px;
    color: var(--green-700);
  }

  .learner-ext.is-compact {
    gap: 9px;
  }

  .learner-ext.is-compact .ext-section h4 {
    font-size: 11px;
  }
</style>

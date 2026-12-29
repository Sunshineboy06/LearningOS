<script lang="ts">
  import type { DictLearnerExtension } from '../../../lib';
  import { cleanMeaning, phoneticText } from './mobileVocabStudy';

  interface Props {
    extension: DictLearnerExtension | null;
    loading?: boolean;
  }

  let { extension, loading = false }: Props = $props();

  let hasContent = $derived(
    Boolean(
      extension &&
        ((extension.pronunciations?.length ?? 0) > 0 ||
          (extension.collocations?.length ?? 0) > 0 ||
          (extension.examples?.length ?? 0) > 0 ||
          (extension.secondarySenses?.length ?? 0) > 0 ||
          (extension.confusables?.length ?? 0) > 0 ||
          (extension.derivations?.length ?? 0) > 0 ||
          extension.anomaly)
    )
  );
  let visible = $derived(hasContent || loading);
</script>

{#if visible}
  <div class="m-ext" aria-label="词典拓展">
    {#if extension?.anomaly}
      <div class="m-ext-note" role="note">
        <strong>词条提示</strong>
        <span>{cleanMeaning(extension.anomaly.note)}</span>
        {#if extension.anomaly.suggestedHeadword}
          <span class="m-ext-muted">建议查看：<span lang="en">{extension.anomaly.suggestedHeadword}</span></span>
        {/if}
      </div>
    {/if}

    {#if loading && !hasContent}
      <p class="m-ext-loading" role="status">正在补充搭配、双语例句与辨析…</p>
    {/if}

    {#if extension?.pronunciations && extension.pronunciations.length > 0}
      <section class="m-ext-section" aria-label="分词性读音">
        <h4>分词性读音</h4>
        <ul>
          {#each extension.pronunciations as item, index (item.pos + ':' + index)}
            <li class="is-inline">
              {#if item.pos}<span class="m-ext-pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
              <span class="m-ext-ipa" lang="en">{phoneticText(item.ipa)}</span>
              {#if item.note}<span class="m-ext-muted">{cleanMeaning(item.note)}</span>{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.collocations && extension.collocations.length > 0}
      <section class="m-ext-section" aria-label="常见搭配">
        <h4>常见搭配</h4>
        <ul>
          {#each extension.collocations as item, index (item.phrase + ':' + index)}
            <li>
              <span class="m-ext-en" lang="en">{cleanMeaning(item.phrase)}</span>
              {#if item.pos}<span class="m-ext-pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
              <span class="m-ext-zh">{cleanMeaning(item.meaning)}</span>
              {#if item.note}<span class="m-ext-muted">{cleanMeaning(item.note)}</span>{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.examples && extension.examples.length > 0}
      <section class="m-ext-section" aria-label="双语例句">
        <h4>双语例句</h4>
        <ul>
          {#each extension.examples as item, index (item.en + ':' + index)}
            <li class="m-ext-example">
              <p class="m-ext-en" lang="en">{cleanMeaning(item.en)}</p>
              <p class="m-ext-zh">{cleanMeaning(item.zh)}</p>
              {#if item.source === 'exam' || item.sensePos}
                <div class="m-ext-meta">
                  {#if item.source === 'exam'}<span class="m-ext-pill">真题例句</span>{/if}
                  {#if item.sensePos}<span class="m-ext-muted" lang="en">{cleanMeaning(item.sensePos)}</span>{/if}
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.secondarySenses && extension.secondarySenses.length > 0}
      <section class="m-ext-section" aria-label="熟词僻义">
        <h4>熟词僻义</h4>
        <ul>
          {#each extension.secondarySenses as item, index (item.pos + ':' + index)}
            <li>
              {#if item.pos}<span class="m-ext-pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
              <span class="m-ext-zh">{cleanMeaning(item.meaning)}</span>
              {#if item.cue}<span class="m-ext-muted">提示：{cleanMeaning(item.cue)}</span>{/if}
              {#if item.example}
                <span class="m-ext-sub" lang="en">{cleanMeaning(item.example.en)}</span>
                <span class="m-ext-sub">{cleanMeaning(item.example.zh)}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.confusables && extension.confusables.length > 0}
      <section class="m-ext-section" aria-label="易混词辨析">
        <h4>易混词辨析</h4>
        <ul>
          {#each extension.confusables as item, index (item.word + ':' + index)}
            <li>
              <span class="m-ext-en" lang="en">{cleanMeaning(item.word)}</span>
              <span class="m-ext-zh">{cleanMeaning(item.diff)}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if extension?.derivations && extension.derivations.length > 0}
      <section class="m-ext-section" aria-label="派生词">
        <h4>派生词</h4>
        <ul>
          {#each extension.derivations as item, index (item.word + ':' + index)}
            <li class="is-inline">
              <span class="m-ext-en" lang="en">{cleanMeaning(item.word)}</span>
              {#if item.pos}<span class="m-ext-pos" lang="en">{cleanMeaning(item.pos)}</span>{/if}
              {#if item.meaning}<span class="m-ext-zh">{cleanMeaning(item.meaning)}</span>{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
{/if}

<style>
  .m-ext {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    text-align: left;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.55;
  }

  .m-ext-note {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-ext-note strong {
    font-weight: 600;
  }

  .m-ext-loading {
    margin: 0;
    color: var(--m-ink-3);
  }

  .m-ext-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 8px;
    border-top: var(--m-hairline) solid var(--m-rule-soft);
  }

  .m-ext-section h4 {
    margin: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-3);
  }

  .m-ext-section ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-ext-section li {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-ext-section li.is-inline {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }

  .m-ext-en {
    margin: 0;
    color: var(--m-ink);
    font-family: var(--m-font-serif);
  }

  .m-ext-zh,
  .m-ext-sub {
    color: var(--m-ink-2);
  }

  .m-ext-sub {
    display: block;
    padding-inline-start: 8px;
    border-inline-start: 2px solid var(--m-rule);
    font-family: var(--m-font-serif);
  }

  .m-ext-pos {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font-weight: 600;
  }

  .m-ext-ipa {
    font-family: var(--m-font-mono);
    color: var(--m-ink-2);
  }

  .m-ext-muted {
    color: var(--m-ink-3);
  }

  .m-ext-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .m-ext-pill {
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-weight: 600;
  }
</style>

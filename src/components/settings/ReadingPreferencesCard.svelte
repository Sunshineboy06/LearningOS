<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '../Icon.svelte';
  import {
    READER_FONT_STEPS,
    READER_PAPER_OPTIONS,
    readReaderFontSize,
    readReaderPaperTone,
    readerFontSizeLabel,
    saveReaderFontSize,
    saveReaderPaperTone,
    type ReaderPaperTone
  } from '../reader/readerPreferences';

  let fontSize = $state(19);
  let paper = $state<ReaderPaperTone>('sky');
  let notice = $state('');

  onMount(() => {
    fontSize = readReaderFontSize();
    paper = readReaderPaperTone();
  });

  function chooseSize(step: number) {
    fontSize = step;
    saveReaderFontSize(step);
    notice = `字号已设为「${readerFontSizeLabel(step)}」${step}px，下次进入阅读器生效。`;
  }

  function choosePaper(next: ReaderPaperTone, label: string) {
    paper = next;
    saveReaderPaperTone(next);
    notice = `纸张底色已切换为「${label}」，下次进入阅读器生效。`;
  }
</script>

<section
  class="tile-card settings-card reading-prefs-card"
  aria-labelledby="reading-prefs-heading"
  data-tour="settings-reading-prefs"
>
  <div class="section-head">
    <h2 id="reading-prefs-heading" class="section-title">阅读偏好</h2>
    <p class="section-desc">正文与课件的字号、纸张底色；修改后下次进入阅读器生效。</p>
  </div>

  <div class="pref-row">
    <span class="pref-label" id="reader-size-label">字号</span>
    <div class="pref-options size-options" role="group" aria-labelledby="reader-size-label">
      {#each READER_FONT_STEPS as step (step)}
        {@const active = Math.abs(fontSize - step) < 0.05}
        <button
          type="button"
          class="pref-option size-option"
          class:is-active={active}
          aria-pressed={active}
          aria-label={`${readerFontSizeLabel(step)} ${step} 像素`}
          data-reader-font={step}
          onclick={() => chooseSize(step)}
        >
          <span class="size-label">{readerFontSizeLabel(step)}</span>
          <span class="size-value">{step}</span>
        </button>
      {/each}
    </div>
  </div>

  <div class="pref-row">
    <span class="pref-label" id="reader-paper-label">纸张底色</span>
    <div class="pref-options paper-options" role="group" aria-labelledby="reader-paper-label">
      {#each READER_PAPER_OPTIONS as option (option.value)}
        {@const active = paper === option.value}
        <button
          type="button"
          class="pref-option paper-option"
          class:is-active={active}
          aria-pressed={active}
          aria-label={option.ariaLabel}
          data-reader-paper={option.value}
          onclick={() => choosePaper(option.value, option.label)}
        >
          <span class="paper-swatch is-{option.value}" aria-hidden="true"></span>
          <span>{option.label}</span>
          {#if active}<Icon name="check" size={13} />{/if}
        </button>
      {/each}
    </div>
  </div>

  {#if notice}
    <p class="pref-notice" role="status">{notice}</p>
  {/if}
</section>

<style>
  .reading-prefs-card {
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.55;
  }

  .pref-row {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    flex-wrap: wrap;
  }

  .pref-label {
    flex: 0 0 64px;
    padding-top: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .pref-options {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .pref-option {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 5px 12px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .pref-option:hover {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    color: var(--ink);
  }

  .pref-option:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent);
    outline-offset: 2px;
  }

  .pref-option.is-active {
    border-color: color-mix(in srgb, var(--green-700) 48%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
    font-weight: 600;
  }

  .size-option {
    flex-direction: column;
    gap: 1px;
    min-width: 56px;
    padding: 4px 8px;
    align-items: center;
  }

  .size-label {
    font-size: 12.5px;
    font-weight: 600;
  }

  .size-value {
    font-size: 10.5px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .pref-option.is-active .size-value {
    color: var(--green-800);
  }

  .paper-swatch {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid rgba(0, 0, 0, 0.16);
    flex-shrink: 0;
  }

  .paper-swatch.is-sky {
    background: #f7f9fc;
  }

  .paper-swatch.is-sepia {
    background: #f2e8d2;
  }

  .paper-swatch.is-night {
    background: #141c26;
  }

  .pref-notice {
    margin: 0;
    font-size: 12.5px;
    color: var(--green-800);
  }

  @media (max-width: 600px) {
    .reading-prefs-card {
      padding: 18px 16px;
    }

    .pref-label {
      flex-basis: 100%;
      padding-top: 0;
    }
  }
</style>

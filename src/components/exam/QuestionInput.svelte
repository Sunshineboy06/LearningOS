<script lang="ts">
  import type { BankQuestion, BankQuestionType } from '../../lib';
  import ImageTextImport from '../ImageTextImport.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';

  interface Props {
    question: BankQuestion;
    value: string;
    disabled?: boolean;
    /** Shown before the prompt, e.g. "第 3 题". */
    label?: string;
    /** Extra context chips, e.g. course name or why this question was picked. */
    tags?: string[];
    /** Enter in a single-line answer submits. */
    onSubmit?: () => void;
  }

  let { question, value = $bindable(), disabled = false, label, tags = [], onSubmit }: Props = $props();

  const TYPE_LABEL: Record<BankQuestionType, string> = {
    choice: '单选', true_false: '判断', fill_blank: '填空', short_answer: '简答'
  };
  const LETTERS = 'ABCDEFGH';

  // Options often arrive as "A. xxx"; show the text once with our own letter.
  function optionText(raw: string): string {
    return raw.replace(/^[A-Ha-h][.)、:：]\s*/, '');
  }

  // "____" blanks would otherwise be parsed as Markdown emphasis and vanish.
  let prompt = $derived(question.prompt.replace(/_{2,}/g, '（　　）'));

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && onSubmit) {
      e.preventDefault();
      onSubmit();
    }
  }
</script>

<div class="q">
  <div class="q-head">
    {#if label}<span class="q-label">{label}</span>{/if}
    <span class="q-tag">{TYPE_LABEL[question.type]}</span>
    <span class="q-tag">难度 {question.difficulty}</span>
    {#each tags as t (t)}<span class="q-tag">{t}</span>{/each}
  </div>
  <div class="q-prompt"><SafeMarkdown source={prompt} /></div>

  {#if question.type === 'choice' && question.options?.length}
    <div class="q-options" role="radiogroup" aria-label="选项">
      {#each question.options as opt, i (i)}
        {@const letter = LETTERS[i]}
        <button type="button" role="radio" aria-checked={value === letter} class="q-option" class:is-on={value === letter}
          {disabled} onclick={() => (value = letter)}>
          <span class="q-letter">{letter}</span><span class="q-option-text"><SafeMarkdown source={optionText(opt)} /></span>
        </button>
      {/each}
    </div>
  {:else if question.type === 'true_false'}
    <div class="q-options is-row" role="radiogroup" aria-label="判断">
      <button type="button" role="radio" aria-checked={value === 'true'} class="q-option" class:is-on={value === 'true'} {disabled} onclick={() => (value = 'true')}>正确</button>
      <button type="button" role="radio" aria-checked={value === 'false'} class="q-option" class:is-on={value === 'false'} {disabled} onclick={() => (value = 'false')}>错误</button>
    </div>
  {:else if question.type === 'fill_blank'}
    <input class="q-input" bind:value {disabled} placeholder="填写答案" aria-label="答案" onkeydown={onKey} />
    <div class="q-ocr-row">
      <ImageTextImport
        label="传图识字"
        busyLabel="识别图片文字中…"
        successLabel="已识别并填入"
        hint="填空题答案"
        title="上传手写作答照片，识别文字后填入答案"
        {disabled}
        onText={(text) => {
          value = text.replace(/\s+/g, ' ').trim();
          return true;
        }}
      />
      <span class="q-ocr-hint">上传手写作答照片，识别文字后填入，再提交判分。</span>
    </div>
  {:else}
    <textarea class="q-input" bind:value {disabled} rows="4" placeholder="写下你的解答要点" aria-label="答案"></textarea>
    <div class="q-ocr-row">
      <ImageTextImport
        label="传图识字"
        busyLabel="识别图片文字中…"
        successLabel="已识别并填入"
        hint="简答题的手写或打印答案"
        title="上传手写作答照片，识别文字后填入答案"
        {disabled}
        onText={(text) => {
          value = text.trim();
          return true;
        }}
      />
      <span class="q-ocr-hint">上传手写作答照片，识别文字后填入，再提交判分。</span>
    </div>
  {/if}
</div>

<style>
  .q { display: flex; flex-direction: column; gap: 10px; }
  .q-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-3); }
  .q-label { font-weight: 700; color: var(--ink-2); margin-right: 2px; }
  .q-tag { padding: 1px 8px; border-radius: 999px; background: var(--paper-2); border: 1px solid var(--rule); }
  .q-prompt { font-size: 15px; line-height: 1.7; color: var(--ink); }
  .q-prompt :global(p) { margin: 0 0 6px; }
  .q-options { display: flex; flex-direction: column; gap: 6px; }
  .q-options.is-row { flex-direction: row; }
  .q-option { display: flex; align-items: flex-start; gap: 10px; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--rule);
    background: transparent; color: var(--ink); font: inherit; font-size: 14.5px; text-align: left; cursor: pointer; }
  .q-options.is-row .q-option { min-width: 88px; justify-content: center; }
  .q-option:hover:not(:disabled) { border-color: var(--glass-edge-hover); }
  .q-option.is-on { border-color: var(--ink); background: var(--paper-2); font-weight: 600; }
  .q-option:disabled { cursor: default; opacity: 0.8; }
  .q-letter { flex: none; width: 20px; font-weight: 700; color: var(--ink-2); }
  .q-option-text :global(p) { margin: 0; }
  .q-input { width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--rule);
    background: var(--paper); color: var(--ink); font: inherit; font-size: 14.5px; line-height: 1.6; resize: vertical; }
  .q-input:focus { outline: 2px solid var(--focus, #6b8cff); outline-offset: 1px; }
  .q-ocr-row { display: flex; align-items: center; gap: 6px 10px; flex-wrap: wrap; }
  .q-ocr-hint { font-size: 12px; color: var(--ink-3); line-height: 1.5; }
</style>

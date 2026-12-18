<script lang="ts">
  import Icon from './Icon.svelte';

  interface Props {
    noteId?: string;
    notUnderstood?: boolean;
    canMark?: boolean;
    flashcardSaved?: boolean;
    flashcardBusy?: boolean;
    flashcardError?: string;
    noteBusy?: boolean;
    noteNotice?: string;
    noteError?: string;
    markBusy?: boolean;
    markError?: string;
    onFlashcard?: () => void;
    onSaveNote?: () => void;
    onToggleMark?: () => void;
    onRecall?: () => void;
    onQuiz?: () => void;
  }

  let {
    noteId = '',
    notUnderstood = false,
    canMark = false,
    flashcardSaved = false,
    flashcardBusy = false,
    flashcardError = '',
    noteBusy = false,
    noteNotice = '',
    noteError = '',
    markBusy = false,
    markError = '',
    onFlashcard,
    onSaveNote,
    onToggleMark,
    onRecall,
    onQuiz
  }: Props = $props();
</script>

<div class="answer-actions">
  {#if onRecall}
    <button type="button" class="act" onclick={onRecall}>
      <Icon name="brain" size={13} />
      <span>试着回忆</span>
    </button>
  {/if}
  {#if onQuiz}
    <button type="button" class="act" onclick={onQuiz}>
      <Icon name="question" size={13} />
      <span>考考我</span>
    </button>
  {/if}
  {#if onFlashcard}
    {#if flashcardSaved}
      <span class="act saved">
        <Icon name="check" size={13} />
        <span>已加入复习队列</span>
      </span>
    {:else}
      <button type="button" class="act" disabled={flashcardBusy} onclick={onFlashcard}>
        <Icon name="bookmark" size={13} />
        <span>{flashcardBusy ? '加入中…' : '转成复习卡'}</span>
      </button>
    {/if}
    {#if flashcardError}<span class="act-err">{flashcardError}</span>{/if}
  {/if}

  {#if noteId}
    <a class="act saved" href={`#/footprints?tab=notes&note=${encodeURIComponent(noteId)}`}>
      <Icon name="check" size={13} />
      <span>已存入 · 查看</span>
    </a>
  {:else}
    <button type="button" class="act" disabled={noteBusy} onclick={onSaveNote}>
      <Icon name="note" size={13} />
      <span>{noteBusy ? '存入中…' : '存进知识库'}</span>
    </button>
  {/if}
  {#if noteNotice}<span class="act-hint" role="status">{noteNotice}</span>{/if}
  {#if noteError}<span class="act-err">{noteError}</span>{/if}

  {#if canMark}
    {#if notUnderstood}
      <button type="button" class="act marked" disabled={markBusy} onclick={onToggleMark}>
        <Icon name="question" size={13} />
        <span>已标记没懂 · <span class="undo">撤销</span></span>
      </button>
    {:else}
      <button type="button" class="act" disabled={markBusy} onclick={onToggleMark}>
        <Icon name="question" size={13} />
        <span>{markBusy ? '标记中…' : '标记为没懂'}</span>
      </button>
    {/if}
    {#if markError}<span class="act-err">{markError}</span>{/if}
  {/if}
</div>

<style>
  .answer-actions {
    margin-top: 9px;
    padding-top: 7px;
    border-top: 1px solid var(--mat-rule, var(--rule));
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
    container-type: inline-size;
  }

  .act {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: var(--radius-sm, 7px);
    border: 0;
    background: color-mix(in srgb, var(--mat-fill-hover, var(--card)) 88%, var(--card));
    color: var(--ink-2);
    font: inherit;
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1.5;
    white-space: nowrap;
    text-decoration: none;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .act:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .act:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .act.saved {
    background: var(--success-wash);
    color: var(--success);
    font-weight: 600;
  }

  .act.saved:hover:not(:disabled) {
    background: color-mix(in srgb, var(--success) 16%, var(--success-wash));
    color: var(--success);
  }

  .act.marked {
    background: var(--brass-wash, #fff3dc);
    color: var(--brass-ink, #8a5a12);
    font-weight: 600;
  }

  .act.marked:hover:not(:disabled) {
    background: color-mix(in srgb, var(--brass, #d9a441) 18%, var(--brass-wash, #fff3dc));
    color: var(--brass-ink, #8a5a12);
  }

  .undo {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .act-hint {
    font-size: 11px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .act-err {
    font-size: 11px;
    color: var(--danger);
  }

  /* Side panels are narrow even on desktop: keep all three buttons on one line whenever
     the action row itself is narrow (not just on a phone viewport). */
  @container (max-width: 420px) {
    .answer-actions {
      gap: 4px;
      margin-top: 8px;
      padding-top: 6px;
    }

    .act {
      gap: 3px;
      padding: 2px 6px;
      font-size: 10.5px;
      line-height: 1.55;
    }

    .act :global(svg) {
      width: 11px;
      height: 11px;
    }
  }

  @container (max-width: 310px) {
    .answer-actions {
      gap: 3px;
    }

    .act {
      gap: 2px;
      padding: 2px 4px;
      font-size: 10px;
    }

    .act :global(svg) {
      width: 10px;
      height: 10px;
    }
  }
</style>

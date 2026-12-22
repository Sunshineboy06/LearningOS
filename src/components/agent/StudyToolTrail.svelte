<script lang="ts">
  import Icon, { type IconName } from '../Icon.svelte';
  import type { StudyTool, StudyToolEvent } from './contract';
  import {
    doneLabel,
    mergeToolEvents,
    runningLabel,
    terminalLabel,
    terminalStateLabel,
    TOOL_TEXT
  } from './toolEvents';

  interface Props {
    events: StudyToolEvent[];
  }

  let { events }: Props = $props();

  const TOOL_ICON: Record<StudyTool, IconName> = {
    search: 'search',
    inquiries: 'question',
    save_note: 'note',
    make_card: 'bookmark',
    outline: 'note',
    exam_overview: 'analytics',
    drill: 'review',
    questions: 'sparkles',
    search_notes: 'search',
    handoff_english_coach: 'english',
    create_study_plan: 'calendar',
    web_browse: 'compass'
  };

  let items = $derived(mergeToolEvents(events));
</script>

{#if items.length > 0}
  <div class="tool-trail" role="status" aria-live="polite" aria-label="学习动作">
    {#each items as item (item.callId)}
      {@const tone = item.state === 'failed' ? (item.tone ?? 'failed') : item.state}
      <div class="tool-row is-{item.state} is-tone-{tone}">
        <span class="tool-icon" aria-hidden="true">
          {#if item.state === 'running'}
            <span class="tool-spin"></span>
          {:else if item.state === 'done'}
            <Icon name="check" size={12} />
          {:else if tone === 'clarify'}
            <Icon name="question" size={12} />
          {:else}
            <Icon name="close" size={12} />
          {/if}
        </span>
        <span class="tool-tag">{TOOL_TEXT[item.tool]?.tag ?? '动作'}</span>
        <span class="tool-text">
          {#if item.state === 'running'}
            {runningLabel(item)}
          {:else if item.state === 'done'}
            {doneLabel(item)}
          {:else}
            {terminalLabel(item)}
          {/if}
        </span>
        {#if item.state === 'failed' || item.state === 'cancelled'}
          <span class="tool-state">{terminalStateLabel(item)}</span>
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .tool-trail {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin: 2px 0 6px;
    padding: 7px 9px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    max-height: 190px;
    overflow-y: auto;
  }

  .tool-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2);
  }

  .tool-icon {
    flex: none;
    width: 16px;
    height: 16px;
    display: inline-grid;
    place-items: center;
    color: var(--green-700);
  }

  .tool-row.is-failed .tool-icon,
  .tool-row.is-cancelled .tool-icon {
    color: var(--ink-3);
  }

  .tool-row.is-tone-clarify .tool-icon,
  .tool-row.is-tone-clarify .tool-state {
    color: #9a4a17;
  }

  .tool-row.is-tone-rejected .tool-state {
    color: var(--ink-2);
  }

  .tool-spin {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1.6px solid color-mix(in srgb, var(--green-700) 25%, transparent);
    border-top-color: var(--green-700);
    animation: tool-spin 0.9s linear infinite;
  }

  @keyframes tool-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .tool-tag {
    flex: none;
    padding: 0 6px;
    border-radius: 99px;
    background: var(--paper);
    border: 1px solid var(--rule);
    color: var(--ink-3);
    font-size: 10.5px;
    line-height: 1.6;
  }

  .tool-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .tool-row.is-done .tool-text {
    color: var(--ink);
  }

  .tool-row.is-failed .tool-text,
  .tool-row.is-cancelled .tool-text {
    color: var(--ink-2);
  }

  .tool-state {
    flex: none;
    font-size: 10.5px;
    color: var(--danger, #b42318);
    font-weight: 600;
  }

  @media (prefers-reduced-motion: reduce) {
    .tool-spin {
      animation: none;
    }
  }
</style>

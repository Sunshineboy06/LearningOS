<script lang="ts">
  import Icon from '../../Icon.svelte';
  import StudyToolTrail from '../../agent/StudyToolTrail.svelte';
  import { mergeToolEvents, runningLabel } from '../../agent/toolEvents';
  import type { StudyToolEvent } from '../../../lib';

  interface Props {
    events: StudyToolEvent[];
    /** True while the surrounding turn is still running. */
    running?: boolean;
    defaultOpen?: boolean;
    class?: string;
  }

  let { events, running = false, defaultOpen = false, class: className = '' }: Props = $props();

  let items = $derived(mergeToolEvents(events));
  let runningItem = $derived(items.find((item) => item.state === 'running'));
  let doneCount = $derived(items.filter((item) => item.state === 'done').length);
  let failedCount = $derived(items.filter((item) => item.state === 'failed' || item.state === 'cancelled').length);
  let hasProblem = $derived(failedCount > 0);
  let userOpen = $state<boolean | null>(null);
  let autoOpen = $derived(defaultOpen || running || hasProblem);
  let open = $derived(userOpen ?? autoOpen);

  $effect(() => {
    void autoOpen;
    userOpen = null;
  });

  function onToggle(event: Event) {
    const target = event.currentTarget as HTMLDetailsElement;
    userOpen = target.open;
  }
</script>

{#if items.length > 0}
  <details
    class="ice-tool-steps {className}"
    data-ice-tool-steps
    open={open}
    ontoggle={onToggle}
  >
    <summary class="ice-tool-steps-summary">
      <span class="tool-steps-icon" aria-hidden="true">
        {#if runningItem}
          <span class="tool-steps-spin"></span>
        {:else if hasProblem}
          <Icon name="question" size={12} />
        {:else}
          <Icon name="check" size={12} />
        {/if}
      </span>
      <span class="tool-steps-text">
        {#if runningItem}
          {runningLabel(runningItem)}{#if items.length > 1} · 共 {items.length} 步{/if}
        {:else if hasProblem}
          工具步骤 · {doneCount}/{items.length} 完成{#if failedCount > 0} · {failedCount} 项未完成{/if}
        {:else}
          已完成 {doneCount} 个工具步骤
        {/if}
      </span>
      <span class="tool-steps-toggle" aria-hidden="true">
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={12} />
      </span>
    </summary>
    <div class="ice-tool-steps-body">
      <StudyToolTrail {events} />
    </div>
  </details>
{/if}

<style>
  .ice-tool-steps {
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    min-width: 0;
  }

  .ice-tool-steps-summary {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 9px;
    cursor: pointer;
    list-style: none;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
    user-select: none;
  }

  .ice-tool-steps-summary::-webkit-details-marker {
    display: none;
  }

  .ice-tool-steps-summary:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
    border-radius: 8px;
  }

  .tool-steps-icon {
    flex: none;
    display: inline-grid;
    place-items: center;
    color: var(--green-700);
  }

  .tool-steps-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .tool-steps-toggle {
    flex: none;
    display: inline-grid;
    place-items: center;
    color: var(--ink-3);
  }

  .tool-steps-spin {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1.6px solid color-mix(in srgb, var(--green-700) 24%, transparent);
    border-top-color: var(--green-700);
    animation: ice-tool-steps-spin 0.9s linear infinite;
  }

  .ice-tool-steps-body {
    min-width: 0;
  }

  .ice-tool-steps-body :global(.tool-trail) {
    margin: 0;
    border: 0;
    border-top: 1px dashed var(--rule);
    border-radius: 0 0 9px 9px;
    background: transparent;
    padding: 6px 9px 8px;
    max-height: 200px;
  }

  @keyframes ice-tool-steps-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tool-steps-spin {
      animation: none;
    }
  }
</style>

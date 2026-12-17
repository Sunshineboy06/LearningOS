<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Feature } from './HowTo.svelte';
  let { id, trigger = true }: { id?: Feature; trigger?: boolean } = $props();
  let active = $state<Feature>();
  const key = (feature:Feature) => 'lo.guide.' + feature;

  export function replay(feature: Feature) { active = feature; }
  function close() {
    if (active) {
      try { localStorage.setItem(key(active), '1'); } catch { /* session only */ }
    }
    active = undefined;
  }
  /** The dialog turned out not to be visible: close it without marking the tour as seen. */
  function abandon() { active = undefined; }
</script>

{#if trigger && id}
  <button type="button" class="guide-btn" onclick={() => id && replay(id)}>
    <span class="guide-q" aria-hidden="true">?</span>
    <span>怎么用</span>
  </button>
{/if}
{#if active}
  {#await import('./HowTo.svelte') then module}
    {@const Demo = module.default}
    {#key active}<Demo id={active} {close} {abandon}/>{/key}
  {:catch}
    <button class="btn" onclick={close}><Icon name="close" size={16} />关闭演示</button>
  {/await}
{/if}

<style>
  .guide-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 4px;
    padding: 2px 8px 2px 3px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-3);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
    vertical-align: middle;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .guide-btn:hover {
    background: var(--green-wash);
    color: var(--ink);
  }

  .guide-btn:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .guide-q {
    display: inline-grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid currentColor;
    font-size: 10.5px;
    font-weight: 700;
    line-height: 1;
  }
</style>

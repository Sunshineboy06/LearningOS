<script lang="ts">
  import type { Feature } from './HowTo.svelte';
  let { id, trigger = true }: { id?: Feature; trigger?: boolean } = $props();
  let active = $state<Feature>();
  const key = (feature:Feature) => 'lo.guide.' + feature;

  $effect(() => {
    const feature = id;
    if (!feature) return;
    try { if (localStorage.getItem(key(feature))) return; } catch { return; }
    active = feature;
  });

  export function replay(feature: Feature) { active = feature; }
  function close() {
    if (active) {
      try { localStorage.setItem(key(active), '1'); } catch { /* session only */ }
    }
    active = undefined;
  }
</script>

{#if trigger && id}
  <button type="button" class="btn btn-sm btn-ghost" onclick={() => id && replay(id)}>怎么用</button>
{/if}
{#if active}
  {#await import('./HowTo.svelte') then module}
    {@const Demo = module.default}
    {#key active}<Demo id={active} {close}/>{/key}
  {:catch}
    <button class="btn" onclick={close}>关闭演示</button>
  {/await}
{/if}

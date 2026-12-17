<script lang="ts">
  import type { Feature } from './HowTo.svelte';
  let { id, trigger = true }: { id?: Feature; trigger?: boolean } = $props();
  let active = $state<Feature>();
  let anchor = $state<HTMLElement>();
  const key = (feature:Feature) => 'lo.guide.' + feature;

  // A tour opens as a modal dialog, which makes the rest of the page inert. Inside a hidden
  // settings group or tab it would be invisible yet still lock the whole app, so the first-use
  // tour only opens once this spot is actually shown.
  function shown(el: HTMLElement) {
    for (let n: HTMLElement | null = el; n; n = n.parentElement) {
      if (n.hidden || getComputedStyle(n).display === 'none') return false;
    }
    return true;
  }

  $effect(() => {
    const feature = id;
    const el = anchor;
    if (!feature || !el) return;
    try { if (localStorage.getItem(key(feature))) return; } catch { return; }
    if (shown(el)) { active = feature; return; }
    if (typeof IntersectionObserver === 'undefined') return;
    // A huge margin turns "in the viewport" into "rendered at all": display:none never intersects.
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting) && shown(el)) { io.disconnect(); active = feature; }
    }, { rootMargin: '100000px' });
    io.observe(el);
    return () => io.disconnect();
  });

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

<span class="guide-anchor" bind:this={anchor} aria-hidden="true"></span>
{#if trigger && id}
  <button type="button" class="btn btn-sm btn-ghost" onclick={() => id && replay(id)}>怎么用</button>
{/if}
{#if active}
  {#await import('./HowTo.svelte') then module}
    {@const Demo = module.default}
    {#key active}<Demo id={active} {close} {abandon}/>{/key}
  {:catch}
    <button class="btn" onclick={close}>关闭演示</button>
  {/await}
{/if}

<style>
  /* Out of flow: an inline box would open a line box and push the page down by a line height. */
  .guide-anchor { position:absolute; width:0; height:0; overflow:hidden; pointer-events:none; }
</style>

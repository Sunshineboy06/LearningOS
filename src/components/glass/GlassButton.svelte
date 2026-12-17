<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { liquid } from './liquid';

  let {
    material = 'clear',
    size = 'md',
    color,
    children,
    class: className = '',
    ...rest
  }: HTMLButtonAttributes & {
    /** clear: bends the page behind it. tinted: a coloured lens. */
    material?: 'clear' | 'tinted';
    size?: 'sm' | 'md' | 'lg';
    /** Lens colour for tinted glass (any CSS colour). */
    color?: string;
    children?: Snippet;
  } = $props();

  const bezel = $derived(size === 'sm' ? 10 : size === 'lg' ? 18 : 14);
</script>

<button
  type="button"
  {...rest}
  class={`glass-btn size-${size} ${className}`}
  class:lg-tinted={material === 'tinted'}
  style:--lg-color={color}
  use:liquid={{ bezel, refraction: material === 'tinted' ? 14 : 22, elastic: true }}
>
  {@render children?.()}
</button>

<style>
  .glass-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border: 0;
    border-radius: 999px;
    color: var(--ink);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .size-sm { height: 32px; padding: 0 14px; font-size: 13px; }
  .size-md { height: 40px; padding: 0 20px; font-size: 14px; }
  .size-lg { height: 52px; padding: 0 28px; font-size: 16px; }
  .glass-btn:focus-visible { outline: 2px solid var(--color-cyan, #2b8cff); outline-offset: 3px; }
  .glass-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .glass-btn:hover:not(:disabled) { --lg-tint: color-mix(in srgb, var(--glass-fill) 46%, transparent); }
  .glass-btn:global(.lg-tinted):hover:not(:disabled) { --lg-tint: color-mix(in srgb, var(--lg-color, var(--green-800)) 88%, transparent); }
</style>

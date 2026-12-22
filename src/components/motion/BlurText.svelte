<script module lang="ts">
  const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;

  /** Splits a line into stagger units: whitespace words, or characters for unspaced CJK text. */
  export function splitBlurWords(text: string): string[] {
    const trimmed = text.trim();
    if (!trimmed) return [];
    if (/\s/.test(trimmed)) return trimmed.split(/\s+/);
    if (CJK.test(trimmed)) return Array.from(trimmed);
    return [trimmed];
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    text?: string;
    children?: Snippet;
    /** Per-unit stagger in milliseconds (capped so long text never waits long). */
    delay?: number;
    /** Per-unit animation duration in milliseconds. */
    duration?: number;
    as?: keyof HTMLElementTagNameMap;
    class?: string;
    /** Set false while streaming to skip the staggered entrance for appended units. */
    animate?: boolean;
    label?: string;
  }

  let {
    text = '',
    children,
    delay = 30,
    duration = 280,
    as = 'span',
    class: className = '',
    animate = true,
    label
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const MAX_STAGGER = 8;

  const units = $derived(splitBlurWords(text));
  const compact = $derived(!/\s/.test(text.trim()) && CJK_LIKE(text));
  const canAnimate = $derived(animate && !reduced && units.length > 0);

  function CJK_LIKE(value: string): boolean {
    return /[\u3400-\u9fff\uf900-\ufaff]/.test(value);
  }

  function unitStyle(index: number): string {
    const step = Math.max(0, delay);
    const cap = Math.max(80, duration);
    return `animation-delay:${Math.min(index, MAX_STAGGER) * step}ms;animation-duration:${cap}ms;`;
  }
</script>

<svelte:element
  this={as}
  class="motion-blur-text {className} {canAnimate ? 'is-animating' : ''}"
  data-motion="blur-text"
  data-animate={canAnimate ? 'true' : 'false'}
  data-reduced={reduced ? 'true' : 'false'}
  role={label ? 'group' : undefined}
  aria-label={label}
>
  {#if !canAnimate}
    {#if children}{@render children()}{:else}{text}{/if}
  {:else if children}
    {@render children()}
  {:else}
    {#each units as unit, index (index)}
      {#if index > 0 && !compact}{' '}{/if}<span
        class="motion-blur-unit"
        style={unitStyle(index)}
        data-motion-unit="true"
      >{unit}</span>
    {/each}
  {/if}
</svelte:element>

<style>
  .motion-blur-text {
    display: inline;
  }

  .motion-blur-unit {
    display: inline-block;
    white-space: pre;
  }

  .motion-blur-text.is-animating .motion-blur-unit {
    animation-name: motion-blur-in;
    animation-timing-function: cubic-bezier(0.22, 0.61, 0.36, 1);
    animation-fill-mode: both;
  }

  @keyframes motion-blur-in {
    from {
      opacity: 0;
      transform: translateY(4px);
      filter: blur(6px);
    }
    to {
      opacity: 1;
      transform: none;
      filter: blur(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-blur-text .motion-blur-unit {
      animation: none;
      filter: none;
      transform: none;
      opacity: 1;
    }
  }
</style>

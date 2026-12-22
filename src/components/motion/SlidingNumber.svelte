<script lang="ts">
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    value: number;
    decimals?: number;
    duration?: number;
    minDigits?: number;
    class?: string;
    label?: string;
  }

  let {
    value,
    decimals = 0,
    duration = 280,
    minDigits = 1,
    class: className = '',
    label
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const precision = $derived(Math.max(0, Math.min(6, Math.round(decimals))));
  const safe = $derived(Number.isFinite(value) ? value : 0);
  const formatted = $derived(Math.abs(safe).toFixed(precision));
  const padded = $derived(
    formatted.length < Math.max(1, minDigits)
      ? formatted.padStart(Math.max(1, minDigits), '0')
      : formatted
  );
  const characters = $derived(Array.from(padded));
  const negative = $derived(safe < 0);
  const accessible = $derived(label ?? `${negative ? '-' : ''}${formatted}`);
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
</script>

<span
  class="motion-sliding-number {className}"
  class:is-reduced={reduced}
  data-motion="sliding-number"
  data-reduced={reduced ? 'true' : 'false'}
  role="img"
  aria-label={accessible}
  style:--motion-slide-duration={`${Math.max(0, duration)}ms`}
>
  {#if negative}
    <span class="motion-slide-static" aria-hidden="true">-</span>
  {/if}
  {#each characters as character, index (index)}
    {#if character >= '0' && character <= '9'}
      <span class="motion-slide-column" aria-hidden="true">
        <span
          class="motion-slide-strip"
          style:transform={`translateY(-${Number(character)}em)`}
        >
          {#each digits as digit (digit)}
            <span class="motion-slide-digit">{digit}</span>
          {/each}
        </span>
      </span>
    {:else}
      <span class="motion-slide-static" aria-hidden="true">{character}</span>
    {/if}
  {/each}
</span>

<style>
  .motion-sliding-number {
    display: inline-flex;
    align-items: baseline;
    line-height: 1;
    height: 1em;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    vertical-align: baseline;
  }

  .motion-slide-column {
    display: inline-block;
    position: relative;
    height: 1em;
    width: 1ch;
    overflow: hidden;
    text-align: center;
  }

  .motion-slide-strip {
    display: flex;
    flex-direction: column;
    align-items: center;
    transition: transform var(--motion-slide-duration) cubic-bezier(0.22, 0.61, 0.36, 1);
    will-change: transform;
  }

  .motion-slide-digit {
    display: block;
    height: 1em;
    line-height: 1;
  }

  .motion-slide-static {
    display: inline-block;
    height: 1em;
    line-height: 1;
  }

  .is-reduced .motion-slide-strip {
    transition: none;
    will-change: auto;
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-slide-strip {
      transition: none;
      will-change: auto;
    }
  }
</style>

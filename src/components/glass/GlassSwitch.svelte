<script lang="ts">
  import type { Snippet } from 'svelte';
  import { liquid } from './liquid';

  let {
    checked = $bindable(false),
    label,
    disabled = false,
    size = 'md',
    onchange,
    children
  }: {
    checked?: boolean;
    /** Accessible name. */
    label: string;
    disabled?: boolean;
    size?: 'sm' | 'md';
    /** Called with the new value after a click. */
    onchange?: (checked: boolean) => void;
    /** Visible text next to the switch; clicking it toggles too. */
    children?: Snippet;
  } = $props();

  function toggle() {
    checked = !checked;
    onchange?.(checked);
  }
</script>

{#snippet control()}
  <button
    type="button"
    role="switch"
    class="sw size-{size}"
    class:on={checked}
    aria-checked={checked}
    aria-label={label}
    {disabled}
    onclick={toggle}
  >
    <span
      class="thumb"
      aria-hidden="true"
      use:liquid={{ bezel: size === 'sm' ? 9 : 11, refraction: size === 'sm' ? 22 : 30, dispersion: 0.06, blur: 0.3, saturate: 1.8, elastic: true }}
    ></span>
  </button>
{/snippet}

{#if children}
  <label class="sw-row" class:is-disabled={disabled}>
    {@render control()}
    <span class="sw-text">{@render children()}</span>
  </label>
{:else}
  {@render control()}
{/if}

<style>
  .sw {
    position: relative;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: 999px;
    cursor: pointer;
    /* Off: a faint clear track. On: filled with the Learning OS blue (dark themes swap it). */
    background: color-mix(in srgb, var(--ink) 10%, transparent);
    box-shadow:
      inset 0 1px 3px rgba(0, 0, 0, 0.14),
      inset 0 0 0 1px color-mix(in srgb, var(--ink) 10%, transparent);
    transition: background-color 0.25s ease;
  }
  .size-md { width: 64px; height: 30px; }
  .size-sm { width: 46px; height: 22px; }
  .sw.on { background: var(--accent, #2b7fff); }
  .sw:disabled { opacity: 0.5; cursor: not-allowed; }
  .sw:focus-visible { outline: 2px solid var(--color-cyan, #2b8cff); outline-offset: 3px; }
  .thumb {
    position: absolute;
    border-radius: 999px;
    --lg-tint: color-mix(in srgb, #ffffff 30%, transparent);
    translate: 0 0;
    transition:
      translate var(--lo-dur-spring-smooth, 220ms) var(--lo-spring-bouncy, cubic-bezier(0.2, 1.35, 0.35, 1)),
      transform var(--lo-dur-spring-bouncy, 280ms) var(--lo-spring-bouncy, cubic-bezier(0.18, 1.35, 0.35, 1));
  }
  .size-md .thumb { top: -3px; left: -2px; width: 40px; height: 36px; }
  .size-sm .thumb { top: -2px; left: -2px; width: 30px; height: 26px; }
  .size-md.on .thumb { translate: 26px 0; }
  .size-sm.on .thumb { translate: 18px 0; }
  .sw-row { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; }
  .sw-row.is-disabled { cursor: not-allowed; }
  @media (prefers-reduced-motion: reduce) { .thumb { transition: none; } }
</style>

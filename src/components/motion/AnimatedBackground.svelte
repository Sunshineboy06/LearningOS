<script lang="ts">
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Item {
    key: string | number;
    label: string;
    disabled?: boolean;
  }

  interface Props {
    items: Item[];
    active: string | number;
    onselect?: (key: string | number) => void;
    label?: string;
    class?: string;
  }

  let {
    items,
    active,
    onselect,
    label = '导航',
    class: className = ''
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const activeIndex = $derived.by(() => {
    const index = items.findIndex((item) => item.key === active);
    return index < 0 ? 0 : index;
  });
  const count = $derived(Math.max(1, items.length));
  const indicatorTransform = $derived(`translateX(${activeIndex * 100}%)`);
</script>

<nav
  class="motion-animated-bg {className}"
  data-motion="animated-background"
  data-reduced={reduced ? 'true' : 'false'}
  aria-label={label}
  style:--motion-nav-count={count}
  style:--motion-nav-index={activeIndex}
>
  <span
    class="motion-nav-indicator"
    class:is-animating={!reduced}
    aria-hidden="true"
    style:transform={indicatorTransform}
  ></span>
  {#each items as item (item.key)}
    <button
      type="button"
      class="motion-nav-item"
      class:is-active={item.key === active}
      disabled={item.disabled}
      aria-current={item.key === active ? 'page' : undefined}
      onclick={() => onselect?.(item.key)}
    >
      {item.label}
    </button>
  {/each}
</nav>

<style>
  .motion-animated-bg {
    position: relative;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    align-items: stretch;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius-control, 8px);
    background: color-mix(in srgb, var(--ink) 4%, transparent);
    isolation: isolate;
  }

  .motion-nav-indicator {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc((100% - 6px - (var(--motion-nav-count, 1) - 1) * 2px) / var(--motion-nav-count, 1));
    border-radius: calc(var(--radius-control, 8px) - 2px);
    background: var(--card, #fff);
    box-shadow: var(--shadow-soft, 0 1px 4px rgba(20, 40, 70, 0.12));
    pointer-events: none;
    z-index: 0;
  }

  .motion-nav-indicator.is-animating {
    transition: transform 200ms cubic-bezier(0.22, 0.61, 0.36, 1);
    will-change: transform;
  }

  .motion-nav-item {
    position: relative;
    z-index: 1;
    min-width: 0;
    min-height: 32px;
    padding: 6px 10px;
    border-radius: calc(var(--radius-control, 8px) - 2px);
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: color 140ms ease;
  }

  .motion-nav-item.is-active {
    color: var(--ink);
    font-weight: 600;
  }

  .motion-nav-item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .motion-nav-item:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-nav-indicator {
      transition: none;
      will-change: auto;
    }
  }
</style>

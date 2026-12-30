<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';
  import { MOTION_SPRING_PRESETS, createMotionSpring } from './spring';

  interface Item {
    key: string | number;
    label: string;
    disabled?: boolean;
    href?: string;
  }

  interface Props {
    items: Item[];
    active: string | number;
    onselect?: (key: string | number) => void;
    onhover?: (key: string | number) => void;
    label?: string;
    class?: string;
    orientation?: 'horizontal' | 'vertical';
    as?: 'nav' | 'div';
    leading?: Snippet<[Item]>;
    trailing?: Snippet<[Item]>;
  }

  let {
    items,
    active,
    onselect,
    onhover,
    label = '导航',
    class: className = '',
    orientation = 'horizontal',
    as: rootTag = 'nav',
    leading,
    trailing
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const activeIndex = $derived.by(() => {
    const index = items.findIndex((item) => item.key === active);
    return index < 0 ? -1 : index;
  });
  const hasActive = $derived(activeIndex >= 0);
  const safeIndex = $derived(Math.max(0, activeIndex));
  const vertical = $derived(orientation === 'vertical');
  const count = $derived(Math.max(1, items.length));

  const initialIndex = Math.max(0, untrack(() => items.findIndex((item) => item.key === active)));
  const indicatorSpring = createMotionSpring<number>('smooth', initialIndex);

  $effect(() => {
    const target = safeIndex;
    const preset = MOTION_SPRING_PRESETS.smooth;
    if (reduced) {
      indicatorSpring.set(target, { instant: true });
    } else {
      indicatorSpring.stiffness = preset.stiffness;
      indicatorSpring.damping = preset.damping;
      indicatorSpring.target = target;
    }
  });

  const indicatorIndex = $derived(
    hasActive ? (reduced ? safeIndex : indicatorSpring.current) : safeIndex
  );
  const indicatorTransform = $derived(
    vertical
      ? `translateY(calc(${indicatorIndex} * (100% + 2px)))`
      : `translateX(${indicatorIndex * 100}%)`
  );
</script>

<svelte:element
  this={rootTag}
  class="motion-animated-bg {className}"
  class:is-vertical={vertical}
  data-motion="animated-background"
  data-reduced={reduced ? 'true' : 'false'}
  role={rootTag === 'div' ? 'group' : undefined}
  aria-label={label}
  style:--motion-nav-count={count}
  style:--motion-nav-index={safeIndex}
>
  <span
    class="motion-nav-indicator"
    class:is-animating={!reduced}
    class:is-hidden={!hasActive}
    aria-hidden="true"
    style:transform={indicatorTransform}
  ></span>
  {#each items as item (item.key)}
    {#if item.href}
      <a
        class="motion-nav-item"
        class:is-active={item.key === active}
        href={item.href}
        aria-current={item.key === active ? 'page' : undefined}
        onmouseenter={() => onhover?.(item.key)}
        onfocus={() => onhover?.(item.key)}
      >
        {#if leading}<span class="motion-nav-icon" aria-hidden="true">{@render leading(item)}</span>{/if}
        <span class="motion-nav-label">{item.label}</span>
        {#if trailing}{@render trailing(item)}{/if}
      </a>
    {:else}
      <button
        type="button"
        class="motion-nav-item"
        class:is-active={item.key === active}
        disabled={item.disabled}
        aria-current={item.key === active ? 'page' : undefined}
        onclick={() => onselect?.(item.key)}
        onmouseenter={() => onhover?.(item.key)}
        onfocus={() => onhover?.(item.key)}
      >
        {#if leading}<span class="motion-nav-icon" aria-hidden="true">{@render leading(item)}</span>{/if}
        <span class="motion-nav-label">{item.label}</span>
        {#if trailing}{@render trailing(item)}{/if}
      </button>
    {/if}
  {/each}
</svelte:element>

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
    background: linear-gradient(
      180deg,
      var(--card, #fff) 0%,
      color-mix(in srgb, var(--card, #fff) 92%, var(--accent)) 100%
    );
    border: var(--hairline, 1px) solid color-mix(in srgb, var(--accent) 18%, var(--glass-edge));
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.96),
      var(--shadow-soft, 0 1px 4px rgba(20, 40, 70, 0.12));
    pointer-events: none;
    z-index: 0;
  }

  .motion-nav-indicator.is-animating {
    will-change: transform;
  }

  .motion-nav-indicator.is-hidden {
    opacity: 0;
  }

  .motion-nav-item {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 0;
    min-height: 32px;
    padding: 6px 10px;
    border: 0;
    background: transparent;
    border-radius: calc(var(--radius-control, 8px) - 2px);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    text-decoration: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    transition:
      color 140ms ease,
      background-color 180ms ease,
      transform var(--lo-dur-spring-bouncy, 280ms) var(--lo-spring-bouncy, ease),
      opacity 160ms ease;
  }

  .motion-nav-item:active:not(:disabled) {
    transform: scale(0.968);
    transition-duration: 90ms;
    transition-timing-function: cubic-bezier(0.2, 0, 0, 1);
  }

  .motion-nav-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: transform var(--lo-dur-spring-bouncy, 280ms) var(--lo-spring-bouncy, ease);
  }

  .motion-nav-item.is-active .motion-nav-icon {
    transform: scale(1.06);
  }

  .motion-nav-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .motion-nav-item.is-active {
    color: var(--ink);
    font-weight: 600;
  }

  .motion-animated-bg.is-vertical {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0;
    border-radius: 0;
    background: transparent;
  }

  .is-vertical .motion-nav-indicator {
    top: 0;
    bottom: auto;
    left: 0;
    width: 100%;
    height: calc((100% - (var(--motion-nav-count, 1) - 1) * 2px) / var(--motion-nav-count, 1));
    border-radius: 9px;
    background: var(--primary-wash, var(--green-wash, rgba(0, 0, 0, 0.06)));
    border: 0;
    box-shadow: inset 0 1px 0 color-mix(in srgb, #ffffff 62%, transparent);
  }

  .is-vertical .motion-nav-item {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 13px;
    height: 42px;
    min-height: 42px;
    padding: 0 13px;
    border-radius: 9px;
    font-size: 14px;
    text-align: left;
    cursor: pointer;
  }

  .is-vertical .motion-nav-item:hover {
    background: var(--nav-hover);
    color: var(--ink);
  }

  .is-vertical .motion-nav-item.is-active {
    color: var(--green-700);
    font-weight: 650;
  }

  .is-vertical .motion-nav-item :global(b) {
    margin-left: auto;
    padding: 0 7px;
    color: var(--btn-fg);
    background: var(--btn-bg);
    font-size: 11px;
    border-radius: 20px;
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
      will-change: auto;
    }

    .motion-nav-item,
    .motion-nav-icon {
      transition: none;
    }

    .motion-nav-item:active:not(:disabled) {
      transform: none;
    }

    .motion-nav-item.is-active .motion-nav-icon {
      transform: none;
    }
  }
</style>

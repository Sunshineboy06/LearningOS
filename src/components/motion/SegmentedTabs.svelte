<script lang="ts">
  import { untrack } from 'svelte';
  import Icon, { type IconName } from '../Icon.svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';
  import { MOTION_SPRING_PRESETS, createMotionSpring } from './spring';

  export interface SegmentedTabItem {
    key: string;
    label: string;
    icon?: IconName;
    href?: string;
    count?: string | number | null;
    countTitle?: string;
    countClass?: string;
    iconSize?: number;
  }

  interface Props {
    items: readonly SegmentedTabItem[];
    value: string;
    ariaLabel: string;
    role?: 'tablist' | 'navigation' | 'group';
    dataKey?: string;
    dataTour?: string;
    class?: string;
    itemClass?: string;
    iconSize?: number;
    onSelect?: (key: string) => void;
    onhover?: (key: string) => void;
    onItemClick?: (item: SegmentedTabItem, event: MouseEvent) => void;
    itemAttrs?: (item: SegmentedTabItem, index: number) => Record<string, string | undefined>;
  }

  let {
    items,
    value,
    ariaLabel,
    role = 'tablist',
    dataKey,
    dataTour,
    class: className = '',
    itemClass = '',
    iconSize = 16,
    onSelect,
    onhover,
    onItemClick,
    itemAttrs
  }: Props = $props();

  const tabCount = $derived(Math.max(1, items.length));
  const activeIndex = $derived(items.findIndex((item) => item.key === value));
  const hasActive = $derived(activeIndex >= 0);

  const initialIndex = Math.max(0, untrack(() => items.findIndex((item) => item.key === value)));
  const thumbSpring = createMotionSpring<number>('smooth', initialIndex);
  let reduced = $state(prefersReducedMotion());

  $effect(() => observeReducedMotion((next) => (reduced = next)));

  $effect(() => {
    const target = activeIndex >= 0 ? activeIndex : 0;
    const preset = MOTION_SPRING_PRESETS.smooth;
    if (reduced) {
      thumbSpring.set(target, { instant: true });
    } else {
      thumbSpring.stiffness = preset.stiffness;
      thumbSpring.damping = preset.damping;
      thumbSpring.target = target;
    }
  });

  const thumbIndex = $derived(reduced ? Math.max(0, activeIndex) : thumbSpring.current);
  const rootTag = $derived(role === 'navigation' ? 'nav' : 'div');

  function attrsFor(item: SegmentedTabItem, index: number): Record<string, string | undefined> {
    return {
      ...(dataKey ? { [`data-${dataKey}`]: item.key } : {}),
      ...(itemAttrs?.(item, index) ?? {})
    };
  }

  function handleKeydown(event: KeyboardEvent) {
    if (role !== 'tablist') return;
    let nextIndex = activeIndex;
    if (event.key === 'ArrowRight') nextIndex = (Math.max(0, activeIndex) + 1) % tabCount;
    else if (event.key === 'ArrowLeft') {
      nextIndex = (Math.max(0, activeIndex) - 1 + tabCount) % tabCount;
    } else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabCount - 1;
    else return;
    event.preventDefault();
    const next = items[nextIndex];
    if (!next) return;
    onSelect?.(next.key);
    const host = event.currentTarget as HTMLElement | null;
    host?.querySelectorAll<HTMLButtonElement>('.motion-seg-btn')[nextIndex]?.focus();
  }

  function handleClick(item: SegmentedTabItem, event: MouseEvent) {
    if (onItemClick) {
      onItemClick(item, event);
      return;
    }
    onSelect?.(item.key);
  }
</script>

{#snippet tabContent(item: SegmentedTabItem, active: boolean)}{#if item.icon}<span class="motion-seg-icon" aria-hidden="true"><Icon name={item.icon} size={item.iconSize ?? iconSize} /></span>{/if}<span class="motion-seg-label">{item.label}</span>{#if item.count !== undefined && item.count !== null && item.count !== ''}<span class="motion-seg-count {item.countClass ?? ''}" class:is-zero={item.count === 0 || item.count === '0'} title={item.countTitle}>{item.count}</span>{/if}{/snippet}

<svelte:element
  this={rootTag}
  class="motion-seg {className}"
  class:is-tablist={role === 'tablist'}
  role={rootTag === 'div' ? role : undefined}
  aria-label={ariaLabel}
  data-motion="segmented-tabs"
  data-reduced={reduced ? 'true' : 'false'}
  data-tour={dataTour}
  style={`--motion-seg-count: ${tabCount};`}
  onkeydown={handleKeydown}
>
  <span
    class="motion-seg-thumb"
    class:is-hidden={!hasActive}
    aria-hidden="true"
    style:width={`calc((100% - 2 * var(--motion-seg-pad, 4px) - (${tabCount} - 1) * var(--motion-seg-gap, 0px)) / ${tabCount})`}
    style:transform={`translateX(calc(${hasActive ? thumbIndex : 0} * (100% + var(--motion-seg-gap, 0px))))`}
  ></span>
  {#each items as item, index (item.key)}
    {@const active = item.key === value}
    {#if item.href}
      <a
        class="motion-seg-btn {itemClass}"
        class:is-active={active}
        href={item.href}
        aria-current={active ? 'page' : undefined}
        {...attrsFor(item, index)}
        onclick={(event) => handleClick(item, event)}
        onmouseenter={() => onhover?.(item.key)}
        onfocus={() => onhover?.(item.key)}
      >
        {@render tabContent(item, active)}
      </a>
    {:else}
      <button
        type="button"
        role={role === 'tablist' ? 'tab' : undefined}
        class="motion-seg-btn {itemClass}"
        class:is-active={active}
        aria-selected={role === 'tablist' ? active : undefined}
        aria-pressed={role === 'group' ? active : undefined}
        tabindex={role === 'tablist' ? (active ? 0 : -1) : undefined}
        {...attrsFor(item, index)}
        onclick={(event) => handleClick(item, event)}
        onmouseenter={() => onhover?.(item.key)}
        onfocus={() => onhover?.(item.key)}
      >
        {@render tabContent(item, active)}
      </button>
    {/if}
  {/each}
</svelte:element>

<style>
  /* Android MobileSegmentedTabs 同款：下沉纸槽 + 弹簧滑动胶囊滑块 + 按压回弹。 */
  .motion-seg {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--motion-seg-count, 1), minmax(0, 1fr));
    align-items: stretch;
    width: fit-content;
    max-width: 100%;
    padding: var(--motion-seg-pad, 4px);
    gap: var(--motion-seg-gap, 0px);
    border-radius: var(--motion-seg-radius, 999px);
    background: color-mix(in srgb, var(--glass-fill) 78%, var(--paper));
    border: var(--hairline, 1px) solid var(--glass-edge);
    box-shadow:
      inset 0 1px 2px rgba(19, 57, 106, 0.07),
      inset 0 -1px 0 rgba(255, 255, 255, 0.6);
    isolation: isolate;
  }

  .motion-seg-thumb {
    position: absolute;
    top: var(--motion-seg-pad, 4px);
    bottom: var(--motion-seg-pad, 4px);
    left: var(--motion-seg-pad, 4px);
    border-radius: var(--motion-seg-radius, 999px);
    background: var(
      --motion-seg-thumb-bg,
      linear-gradient(
        180deg,
        var(--paper-2) 0%,
        color-mix(in srgb, var(--paper-2) 92%, var(--accent)) 100%
      )
    );
    border: var(--hairline, 1px) solid
      var(--motion-seg-thumb-border, color-mix(in srgb, var(--accent) 22%, var(--glass-edge)));
    box-shadow: var(
      --motion-seg-thumb-shadow,
      inset 0 1px 0 rgba(255, 255, 255, 0.96),
      0 6px 14px -6px rgba(19, 57, 106, 0.22),
      0 1px 2px rgba(19, 57, 106, 0.06)
    );
    pointer-events: none;
    z-index: 0;
    will-change: transform;
  }

  .motion-seg-thumb.is-hidden {
    opacity: 0;
  }

  .motion-seg-btn {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 0;
    padding: 7px 14px;
    border: 0;
    border-radius: var(--motion-seg-radius, 999px);
    background: transparent;
    color: var(--ink-2);
    font-family: inherit;
    font-size: 13.5px;
    font-weight: 600;
    letter-spacing: 0.01em;
    line-height: 1.25;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
    transition:
      color 180ms ease,
      transform var(--lo-dur-spring-bouncy, 280ms) var(--lo-spring-bouncy, ease),
      opacity 160ms ease;
  }

  .motion-seg-btn:hover,
  .motion-seg-btn.is-active,
  .motion-seg-btn[aria-selected='true'],
  .motion-seg-btn[aria-current='page'] {
    background: transparent;
    box-shadow: none;
    text-decoration: none;
  }

  .motion-seg-btn:active {
    transform: scale(0.968);
    transition-duration: 90ms;
    transition-timing-function: cubic-bezier(0.2, 0, 0, 1);
  }

  .motion-seg-btn.is-active {
    color: var(--motion-seg-active-fg, var(--ink));
  }

  .motion-seg-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .motion-seg-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    opacity: 0.58;
    transition:
      opacity 180ms ease,
      transform var(--lo-dur-spring-smooth, 220ms) var(--lo-spring-smooth, ease),
      color 180ms ease;
  }

  .motion-seg-btn.is-active .motion-seg-icon {
    opacity: 1;
    color: var(--motion-seg-icon-active, var(--accent));
    transform: scale(1.06);
  }

  .motion-seg-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--accent-wash);
    color: var(--ink-2);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    transition:
      background-color 180ms ease,
      color 180ms ease;
  }

  .motion-seg-count.is-zero {
    background: color-mix(in srgb, var(--rule) 42%, transparent);
    color: var(--ink-3);
  }

  .motion-seg-btn.is-active .motion-seg-count {
    background: var(--primary);
    color: var(--paper-2);
  }

  .motion-seg-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  @media (max-width: 374px) {
    .motion-seg-btn {
      gap: 4px;
      padding-inline: 8px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-seg-thumb,
    .motion-seg-btn,
    .motion-seg-icon,
    .motion-seg-count {
      transition: none;
      will-change: auto;
    }

    .motion-seg-btn:active {
      transform: none;
    }
  }
</style>

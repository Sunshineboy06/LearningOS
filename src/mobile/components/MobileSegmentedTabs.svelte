<script lang="ts">
  import Icon, { type IconName } from '../../components/Icon.svelte';

  export interface SegmentedTabItem {
    key: string;
    label: string;
    icon?: IconName;
  }

  interface Props {
    items: readonly SegmentedTabItem[];
    value: string;
    ariaLabel: string;
    role?: 'tablist' | 'group';
    /** 数据属性名前缀，例如 'shelf-tab' 会输出 data-shelf-tab={key}。 */
    dataKey?: string;
    counts?: Partial<Record<string, number>>;
    onSelect: (key: string) => void;
  }

  let {
    items,
    value,
    ariaLabel,
    role = 'tablist',
    dataKey,
    counts,
    onSelect
  }: Props = $props();

  const tabCount = $derived(Math.max(1, items.length));
  const activeIndex = $derived(Math.max(0, items.findIndex((item) => item.key === value)));

  function itemAttrs(key: string): Record<string, string> | undefined {
    return dataKey ? { [`data-${dataKey}`]: key } : undefined;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (role !== 'tablist') return;
    let nextIndex = activeIndex;
    if (event.key === 'ArrowRight') nextIndex = (activeIndex + 1) % tabCount;
    else if (event.key === 'ArrowLeft') nextIndex = (activeIndex - 1 + tabCount) % tabCount;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabCount - 1;
    else return;
    event.preventDefault();
    const next = items[nextIndex];
    if (!next) return;
    onSelect(next.key);
    const host = event.currentTarget as HTMLElement;
    host.querySelectorAll<HTMLButtonElement>('.m-seg-btn')[nextIndex]?.focus();
  }
</script>

<div
  class="m-seg"
  {role}
  aria-label={ariaLabel}
  style={`--m-seg-count: ${tabCount};`}
  onkeydown={handleKeydown}
>
  <span
    class="m-seg-thumb"
    aria-hidden="true"
    style:width={`calc((100% - 8px) / ${tabCount})`}
    style:transform={`translateX(${activeIndex * 100}%)`}
  ></span>
  {#each items as item (item.key)}
    {@const active = item.key === value}
    {@const count = counts?.[item.key]}
    <button
      type="button"
      role={role === 'tablist' ? 'tab' : undefined}
      class="m-seg-btn m-pressable"
      class:is-active={active}
      aria-selected={role === 'tablist' ? active : undefined}
      aria-pressed={role === 'group' ? active : undefined}
      {...itemAttrs(item.key)}
      onclick={() => onSelect(item.key)}
    >
      {#if item.icon}
        <span class="m-seg-icon" aria-hidden="true"><Icon name={item.icon} size={16} /></span>
      {/if}
      <span class="m-seg-label">{item.label}</span>
      {#if count !== undefined}
        <span class="m-seg-count" class:is-zero={count === 0}>{count}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  /* 晴空流转分段胶囊：下沉纸槽 + 天青渐变滑块，选中的一段如主行动般明亮，未选中退后为安静文字。 */
  .m-seg {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--m-seg-count, 3), minmax(0, 1fr));
    align-items: stretch;
    width: 100%;
    padding: 4px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--m-surface-muted) 86%, var(--m-bg));
    border: var(--m-hairline) solid var(--m-rule-soft);
    box-shadow:
      inset 0 1px 2px rgba(19, 57, 106, 0.07),
      inset 0 -1px 0 rgba(255, 255, 255, 0.6);
  }

  .m-seg-thumb {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 4px;
    border-radius: 999px;
    background: linear-gradient(
      180deg,
      var(--m-crystal-bg) 0%,
      color-mix(in srgb, var(--m-crystal-bg) 93%, var(--m-accent)) 100%
    );
    border: var(--m-hairline) solid color-mix(in srgb, var(--m-accent) 20%, var(--m-crystal-border));
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.98),
      0 6px 14px -6px rgba(19, 57, 106, 0.22),
      0 1px 2px rgba(19, 57, 106, 0.06);
    transition: transform var(--m-dur-smooth) var(--m-ease-smooth);
    will-change: transform;
  }

  .m-seg-btn {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 0;
    min-height: var(--m-touch-min);
    padding: 0 8px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--m-ink-2);
    font-family: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.01em;
    white-space: nowrap;
    cursor: pointer;
    transition: color 180ms ease;
  }

  .m-seg-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    opacity: 0.58;
    transition: opacity 180ms ease;
  }

  .m-seg-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-seg-btn.is-active {
    color: var(--m-primary);
  }

  .m-seg-btn.is-active .m-seg-icon {
    opacity: 1;
    color: var(--m-accent);
  }

  .m-seg-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    transition:
      background-color 180ms ease,
      color 180ms ease;
  }

  .m-seg-count.is-zero {
    background: color-mix(in srgb, var(--m-rule) 42%, transparent);
    color: var(--m-ink-3);
  }

  .m-seg-btn.is-active .m-seg-count {
    background: var(--m-primary);
    color: var(--m-primary-fg);
  }

  @media (max-width: 374px) {
    .m-seg-btn {
      gap: 4px;
      padding: 0 4px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-seg-thumb,
    .m-seg-btn,
    .m-seg-icon,
    .m-seg-count {
      transition: none;
    }
  }
</style>

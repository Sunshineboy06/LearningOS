<script lang="ts">
  import { tick } from 'svelte';
  import Icon, { type IconName } from './Icon.svelte';

  export interface GlassSelectOption {
    value: string;
    label: string;
    description?: string;
    disabled?: boolean;
  }

  interface Props {
    value: string;
    options: GlassSelectOption[];
    onChange: (value: string) => void;
    label: string;
    title?: string;
    disabled?: boolean;
    placement?: 'up' | 'down';
    align?: 'left' | 'right';
    variant?: 'chip' | 'field';
    icon?: IconName;
    /** Short text shown in a chip trigger; defaults to the selected option's label. */
    display?: string;
    class?: string;
    id?: string;
  }

  let {
    value,
    options,
    onChange,
    label,
    title,
    disabled = false,
    placement = 'down',
    align = 'left',
    variant = 'chip',
    icon,
    display,
    class: className = '',
    id
  }: Props = $props();

  let open = $state(false);
  let activeIndex = $state(-1);
  let wrapEl = $state<HTMLElement | null>(null);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLElement | null>(null);

  let selected = $derived(options.find((option) => option.value === value));
  let shown = $derived(display ?? selected?.label ?? options[0]?.label ?? '');

  function enabledIndexes(): number[] {
    return options.map((option, i) => (option.disabled ? -1 : i)).filter((i) => i >= 0);
  }

  function openMenu() {
    if (disabled) return;
    open = true;
    const indexes = enabledIndexes();
    const selectedIndex = options.findIndex((option) => option.value === value && !option.disabled);
    activeIndex = selectedIndex >= 0 ? selectedIndex : (indexes[0] ?? -1);
    void tick().then(() => menuEl?.focus());
  }

  function closeMenu(returnFocus = false) {
    if (!open) return;
    open = false;
    if (returnFocus) void tick().then(() => triggerEl?.focus());
  }

  function toggle() {
    if (open) closeMenu(true);
    else openMenu();
  }

  function choose(option: GlassSelectOption) {
    if (option.disabled) return;
    closeMenu(true);
    if (option.value !== value) onChange(option.value);
  }

  function move(delta: 1 | -1) {
    const indexes = enabledIndexes();
    if (!indexes.length) return;
    const current = indexes.indexOf(activeIndex);
    const next = indexes[(current + delta + indexes.length) % indexes.length] ?? indexes[0]!;
    activeIndex = next;
    const node = menuEl?.querySelector<HTMLElement>(`[data-index="${next}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }

  function onTriggerKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openMenu();
        if (event.key === 'ArrowUp') void tick().then(() => move(-1));
      } else move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    }
  }

  function onMenuKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      activeIndex = enabledIndexes()[0] ?? -1;
    } else if (event.key === 'End') {
      event.preventDefault();
      const indexes = enabledIndexes();
      activeIndex = indexes[indexes.length - 1] ?? -1;
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const option = options[activeIndex];
      if (option) choose(option);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      closeMenu();
    }
  }

  function onWindowPointerDown(event: PointerEvent) {
    if (!open) return;
    const target = event.target as Node | null;
    if (target && !wrapEl?.contains(target)) closeMenu();
  }
</script>

<svelte:window onpointerdown={onWindowPointerDown} />

<span
  class="gs gs-{variant} {className}"
  class:is-open={open}
  class:is-disabled={disabled}
  bind:this={wrapEl}
>
  <button
    bind:this={triggerEl}
    {id}
    type="button"
    class="gs-trigger"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label={label}
    title={title ?? label}
    {disabled}
    onclick={toggle}
    onkeydown={onTriggerKeydown}
  >
    {#if icon}<span class="gs-icon" aria-hidden="true"><Icon name={icon} size={variant === 'chip' ? 13 : 15} /></span>{/if}
    <span class="gs-value">{shown}</span>
    <span class="gs-chev" aria-hidden="true"><Icon name="chevron-down" size={variant === 'chip' ? 11 : 13} /></span>
  </button>

  {#if open}
    <div
      bind:this={menuEl}
      class="gs-menu is-{placement} is-{align}"
      role="listbox"
      aria-label={label}
      tabindex="-1"
      onkeydown={onMenuKeydown}
    >
      {#each options as option, i (option.value)}
        {@const isSelected = option.value === value}
        <button
          type="button"
          role="option"
          class="gs-option"
          class:is-selected={isSelected}
          class:is-active={i === activeIndex}
          data-index={i}
          aria-selected={isSelected}
          disabled={option.disabled}
          onclick={() => choose(option)}
          onmouseenter={() => { if (!option.disabled) activeIndex = i; }}
        >
          <span class="gs-option-text">
            <strong>{option.label}</strong>
            {#if option.description}<small>{option.description}</small>{/if}
          </span>
          {#if isSelected}<span class="gs-check" aria-hidden="true"><Icon name="check" size={14} /></span>{/if}
        </button>
      {/each}
    </div>
  {/if}
</span>

<style>
  .gs {
    position: relative;
    display: inline-flex;
    min-width: 0;
  }

  .gs-field {
    display: block;
    width: 100%;
  }

  .gs-trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    color: var(--ink-2);
    font: inherit;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .gs-chip .gs-trigger {
    height: 26px;
    padding: 0 7px 0 8px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--card);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }

  .gs-chip .gs-trigger:hover:not(:disabled),
  .gs-chip.is-open .gs-trigger {
    border-color: var(--rule-strong, var(--rule));
    color: var(--ink);
  }

  .gs-field .gs-trigger {
    width: 100%;
    height: 38px;
    padding: 0 11px 0 13px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--card);
    font-size: 13px;
    color: var(--ink);
    justify-content: space-between;
    text-align: left;
  }

  .gs-field .gs-trigger:hover:not(:disabled),
  .gs-field.is-open .gs-trigger {
    border-color: var(--green-700);
  }

  .gs-trigger:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .gs-trigger:disabled,
  .gs.is-disabled .gs-trigger {
    opacity: 0.55;
    cursor: default;
  }

  .gs-icon {
    display: inline-flex;
    flex: none;
    color: var(--ink-3);
  }

  .gs-value {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .gs-chev {
    display: inline-flex;
    flex: none;
    color: var(--ink-3);
    transition: transform 0.18s ease;
  }

  .is-open .gs-chev {
    transform: rotate(180deg);
  }

  .gs-menu {
    position: absolute;
    z-index: 70;
    min-width: 208px;
    max-width: min(300px, calc(100vw - 24px));
    max-height: min(330px, 60dvh);
    overflow-y: auto;
    padding: 6px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--card) 97%, transparent);
    backdrop-filter: blur(18px) saturate(1.2);
    -webkit-backdrop-filter: blur(18px) saturate(1.2);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 2px;
    transform-origin: top left;
    animation: gs-pop 160ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  .gs-menu.is-up {
    bottom: calc(100% + 8px);
    top: auto;
    transform-origin: bottom left;
  }

  .gs-menu.is-down {
    top: calc(100% + 8px);
    bottom: auto;
  }

  .gs-menu.is-right {
    right: 0;
    left: auto;
    transform-origin: top right;
  }

  .gs-menu.is-up.is-right {
    transform-origin: bottom right;
  }

  .gs-menu:focus {
    outline: none;
  }

  .gs-option {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 9px 8px 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .gs-option.is-active:not(:disabled),
  .gs-option:hover:not(:disabled) {
    background: var(--primary-wash, var(--green-wash));
    color: var(--ink);
  }

  .gs-option.is-selected {
    color: var(--green-800, var(--ink));
  }

  .gs-option.is-selected strong {
    font-weight: 700;
  }

  .gs-option:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .gs-option:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: -2px;
  }

  .gs-option-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .gs-option-text strong {
    font-size: 13px;
    font-weight: 550;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .gs-option-text small {
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .gs-check {
    flex: none;
    display: inline-flex;
    color: var(--green-700);
  }

  @keyframes gs-pop {
    from {
      opacity: 0;
      transform: translateY(-4px) scale(0.97);
    }
  }

  .gs-menu.is-up {
    animation-name: gs-pop-up;
  }

  @keyframes gs-pop-up {
    from {
      opacity: 0;
      transform: translateY(4px) scale(0.97);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .gs-menu { animation: none; }
    .gs-chev { transition: none; }
  }
</style>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    open?: boolean;
    label?: string;
    badge?: string;
    onOpenChange?: (open: boolean) => void;
    children: Snippet;
  }

  let {
    open = $bindable(false),
    label = '阅读工具',
    badge = '',
    onOpenChange,
    children
  }: Props = $props();

  let wrapEl = $state<HTMLElement | null>(null);
  let triggerEl = $state<HTMLButtonElement | null>(null);

  function setOpen(next: boolean) {
    open = next;
    onOpenChange?.(next);
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerEl?.focus();
    }
  }

  function handleWindowPointerDown(e: PointerEvent) {
    if (!open || !wrapEl) return;
    const target = e.target as Node | null;
    if (target && !wrapEl.contains(target)) {
      setOpen(false);
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} onpointerdown={handleWindowPointerDown} />

<div class="floating-tools-wrap" bind:this={wrapEl}>
  <button
    bind:this={triggerEl}
    type="button"
    class="floating-tools-trigger"
    class:is-open={open}
    aria-expanded={open}
    aria-label={open ? `收起${label} (Esc)` : `展开${label}`}
    title={open ? `收起${label} (Esc)` : label}
    onclick={() => setOpen(!open)}
  >
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="4" y1="7" x2="20" y2="7" />
      <circle cx="9" cy="7" r="2" fill="var(--card)" />
      <line x1="4" y1="17" x2="20" y2="17" />
      <circle cx="15" cy="17" r="2" fill="var(--card)" />
    </svg>
    <span>{label}</span>
    {#if badge}
      <span class="trigger-badge">{badge}</span>
    {/if}
  </button>

  {#if open}
    <div
      class="floating-tools-panel"
      role="dialog"
      aria-label={label}
      data-tour="reader-tools-panel"
    >
      <div class="panel-head">
        <span class="panel-title">{label}</span>
        <button
          type="button"
          class="panel-close"
          aria-label="收起工具栏 (Esc)"
          title="收起 (Esc)"
          onclick={() => setOpen(false)}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <div class="panel-body">
        {@render children()}
      </div>
    </div>
  {/if}
</div>

<style>
  .floating-tools-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    z-index: 28;
  }

  .floating-tools-trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--card) 90%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    box-shadow: var(--shadow);
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .floating-tools-trigger:hover,
  .floating-tools-trigger.is-open {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .trigger-badge {
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 10.5px;
    font-weight: 600;
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .floating-tools-panel {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    width: min(320px, calc(100vw - 24px));
    padding: 12px 14px 14px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--card) 96%, transparent);
    backdrop-filter: blur(16px) saturate(1.2);
    -webkit-backdrop-filter: blur(16px) saturate(1.2);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    transform-origin: top right;
    animation: tools-pop 160ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  @keyframes tools-pop {
    from {
      opacity: 0;
      transform: translateY(-6px) scale(0.96);
    }
  }

  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 8px;
    margin-bottom: 10px;
    border-bottom: 1px solid var(--rule);
  }

  .panel-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .panel-close {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--ink-3);
  }

  .panel-close:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .panel-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
</style>

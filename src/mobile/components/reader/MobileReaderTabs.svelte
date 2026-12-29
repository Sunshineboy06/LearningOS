<script module lang="ts">
  export interface ReaderTab {
    id: string;
    title: string;
    subtitle?: string;
  }
</script>

<script lang="ts">
  import { androidBridge, type MobileFormFactor } from '../../bridge';
  import { createMobileSpring, prefersReducedMotion } from '../../theme/motion';

  interface Props {
    tabs: ReaderTab[];
    activeId: string;
    formFactor: MobileFormFactor;
    split?: boolean;
    onSelect?: (id: string) => void;
    onClose?: (id: string) => void;
    onToggleSplit?: (next: boolean) => void;
  }

  let {
    tabs,
    activeId,
    formFactor,
    split = false,
    onSelect,
    onClose,
    onToggleSplit
  }: Props = $props();

  const canSplit = $derived(formFactor === 'tablet-landscape');

  let stripEl = $state<HTMLDivElement | null>(null);

  const sliderX = createMobileSpring('smooth', 0);
  const sliderWidth = createMobileSpring('smooth', 72);

  $effect(() => {
    const list = tabs;
    const current = activeId;
    if (!stripEl || !current || list.length === 0) return;
    const buttons = Array.from(stripEl.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const el = buttons.find((node) => node.dataset.tabId === current);
    if (!el) return;
    sliderX.target = el.offsetLeft;
    sliderWidth.target = el.offsetWidth || 76;
    if (typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({
          inline: 'nearest',
          block: 'nearest',
          behavior: prefersReducedMotion() ? 'auto' : 'smooth'
        });
      } catch {
        // ignore environments without scrollIntoView options
      }
    }
  });

  function focusTab(id: string) {
    if (!stripEl) return;
    const buttons = Array.from(stripEl.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    buttons.find((node) => node.dataset.tabId === id)?.focus();
  }

  function select(id: string) {
    if (id === activeId) return;
    androidBridge.haptic('selection');
    onSelect?.(id);
  }

  function close(e: MouseEvent, id: string) {
    e.stopPropagation();
    androidBridge.haptic('tap');
    onClose?.(id);
  }

  function handleKeyDown(e: KeyboardEvent, index: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    if (tabs.length === 0) return;
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (index + step + tabs.length) % tabs.length;
    const next = tabs[nextIndex];
    select(next.id);
    focusTab(next.id);
  }

  function toggleSplit() {
    if (!canSplit) return;
    androidBridge.haptic('toggle');
    onToggleSplit?.(!split);
  }
</script>

<div class="m-tabs-bar" class:is-compact={!canSplit}>
  <div class="m-tabs-strip" bind:this={stripEl} role="tablist" aria-label="阅读标签">
    <span
      class="m-tabs-slider"
      aria-hidden="true"
      data-active-id={activeId}
      style:transform={`translate3d(${sliderX.current}px, 0, 0)`}
      style:width={`${sliderWidth.current}px`}
    ></span>

    {#each tabs as tab, index (tab.id)}
      <div class="m-tab-slot">
        <button
          type="button"
          class="m-tab m-pressable"
          class:is-active={tab.id === activeId}
          role="tab"
          aria-selected={tab.id === activeId}
          data-tab-id={tab.id}
          tabindex={tab.id === activeId ? 0 : -1}
          onclick={() => select(tab.id)}
          onkeydown={(e) => handleKeyDown(e, index)}
        >
          <span class="m-tab-title">{tab.title}</span>
          {#if tab.subtitle}
            <span class="m-tab-sub">{tab.subtitle}</span>
          {/if}
        </button>

        {#if onClose && tabs.length > 1}
          <button
            type="button"
            class="m-tab-close m-pressable"
            aria-label={`关闭 ${tab.title}`}
            onclick={(e) => close(e, tab.id)}
          >
            ✕
          </button>
        {/if}
      </div>
    {/each}
  </div>

  {#if canSplit}
    <button
      type="button"
      class="m-reader-split-toggle m-pressable"
      class:is-on={split}
      aria-label={split ? '退出双文件分屏' : '双文件分屏对照'}
      aria-pressed={split}
      disabled={tabs.length < 2}
      onclick={toggleSplit}
    >
      <span class="m-split-glyph" aria-hidden="true">◫</span>
      <span class="m-split-label">{split ? '单栏' : '分屏'}</span>
    </button>
  {/if}
</div>

<style>
  .m-tabs-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px var(--m-margin);
    background: var(--m-veil-strong);
    border-bottom: 1px solid var(--m-air-border);
    flex-shrink: 0;
  }

  .m-tabs-strip {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    padding: 4px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
  }

  .m-tabs-strip::-webkit-scrollbar {
    display: none;
  }

  .m-tabs-slider {
    position: absolute;
    left: 0;
    top: 4px;
    bottom: 4px;
    z-index: 0;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    border: 1px solid var(--m-air-border);
    pointer-events: none;
    will-change: transform, width;
  }

  .m-tab-slot {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .m-tab {
    min-height: var(--m-touch-min);
    max-width: 190px;
    padding: 0 16px;
    border: none;
    border-radius: var(--m-radius-pill);
    background: transparent;
    color: var(--m-ink-2);
    font: inherit;
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
    transition: color 180ms ease;
  }

  .m-tab.is-active {
    color: var(--m-primary);
  }

  .m-tab-title {
    max-width: 162px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-tab-sub {
    max-width: 162px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-tab-close {
    width: 32px;
    height: 32px;
    margin-left: -8px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .m-reader-split-toggle {
    flex-shrink: 0;
    min-height: var(--m-touch-min);
    padding: 0 12px;
    border: 1px solid var(--m-air-border);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      border-color 180ms ease;
  }

  .m-reader-split-toggle.is-on {
    background: var(--m-accent-wash);
    border-color: transparent;
    color: var(--m-accent);
  }

  .m-reader-split-toggle:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .m-split-glyph {
    font-size: var(--m-type-meta);
    line-height: 1;
  }

  .m-tabs-bar.is-compact .m-tab {
    padding: 0 8px;
  }

  @media (prefers-reduced-motion: reduce) {
    .m-tab,
    .m-reader-split-toggle {
      transition-duration: 1ms;
    }
  }
</style>

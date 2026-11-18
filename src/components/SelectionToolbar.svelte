<script lang="ts">
  import Icon from './Icon.svelte';
  import type { AnchorRect } from './WordCard.svelte';

  interface Props {
    anchorRect: AnchorRect;
    copied: boolean;
    onTranslate: () => void;
    onSpeak: () => void;
    onCopy: () => void;
  }

  let { anchorRect, copied, onTranslate, onSpeak, onCopy }: Props = $props();

  let barEl = $state<HTMLElement | null>(null);
  let barWidth = $state(216);
  let barHeight = $state(42);

  $effect(() => {
    if (!barEl) return;
    const rect = barEl.getBoundingClientRect();
    if (rect.width > 0) barWidth = rect.width;
    if (rect.height > 0) barHeight = rect.height;
  });

  let barStyle = $derived.by(() => {
    if (typeof window === 'undefined') return '';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 10;
    const topbarEl = document.querySelector('.reader-topbar');
    const minTop = topbarEl ? topbarEl.getBoundingClientRect().bottom + 6 : margin;

    const centerX = (anchorRect.left + anchorRect.right) / 2;
    const left = Math.max(margin, Math.min(centerX - barWidth / 2, vw - barWidth - margin));

    const preferAboveTop = anchorRect.top - barHeight - gap;
    const placeBelow = preferAboveTop < minTop;
    const top = placeBelow
      ? Math.min(vh - barHeight - margin, Math.max(minTop, anchorRect.bottom + gap))
      : preferAboveTop;

    const originX = Math.max(16, Math.min(barWidth - 16, centerX - left));
    const originY = placeBelow ? 0 : barHeight;
    return `left: ${Math.round(left)}px; top: ${Math.round(top)}px; transform-origin: ${Math.round(originX)}px ${Math.round(originY)}px;`;
  });
</script>

<div
  bind:this={barEl}
  class="selection-toolbar"
  style={barStyle}
  role="toolbar"
  aria-label="选区操作"
  tabindex="-1"
  onpointerdown={(e) => e.preventDefault()}
>
  <button type="button" class="tool-btn is-primary" onclick={onTranslate}>
    <Icon name="translate" size={15} />
    <span>翻译</span>
  </button>

  <span class="sep" aria-hidden="true"></span>

  <button type="button" class="tool-btn" onclick={onSpeak}>
    <Icon name="volume" size={15} />
    <span>朗读</span>
  </button>

  <span class="sep" aria-hidden="true"></span>

  <button type="button" class="tool-btn" class:is-copied={copied} onclick={onCopy}>
    <Icon name={copied ? 'check' : 'copy'} size={14} />
    <span>{copied ? '已复制' : '复制'}</span>
  </button>
</div>

<style>
  .selection-toolbar {
    position: fixed;
    z-index: 46;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 4px 5px;
    border-radius: 99px;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    animation: toolbar-grow var(--duration-card) var(--ease-out-spring);
  }

  @keyframes toolbar-grow {
    from {
      opacity: 0;
      transform: scale(0.84);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  .tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    padding: 5px 12px;
    border-radius: 99px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink);
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .tool-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .tool-btn.is-primary {
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-weight: 600;
  }

  .tool-btn.is-primary:hover {
    background: var(--btn-hover-bg);
    color: var(--btn-fg);
  }

  .tool-btn.is-copied {
    color: var(--green-800);
    background: var(--green-wash);
    font-weight: 600;
  }

  .sep {
    width: 1px;
    height: 16px;
    background: var(--rule);
    flex-shrink: 0;
  }
</style>

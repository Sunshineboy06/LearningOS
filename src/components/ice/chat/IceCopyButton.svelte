<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../../Icon.svelte';

  interface Props {
    text: string;
    label?: string;
    copiedLabel?: string;
    class?: string;
  }

  let { text, label = '复制回答', copiedLabel = '已复制', class: className = '' }: Props = $props();
  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function copy() {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(text);
      copied = true;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        copied = false;
        timer = null;
      }, 1600);
    } catch {
      // Clipboard unavailable; leave the button quiet rather than claiming success.
    }
  }

  onDestroy(() => {
    if (timer) clearTimeout(timer);
  });
</script>

<button
  type="button"
  class="ice-copy-btn {className}"
  class:is-copied={copied}
  aria-label={copied ? `${copiedLabel}：${label}` : label}
  title={copied ? copiedLabel : label}
  onclick={() => void copy()}
>
  <Icon name={copied ? 'check' : 'copy'} size={12} />
  <span>{copied ? copiedLabel : '复制'}</span>
</button>

<style>
  .ice-copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 6px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-3);
    font: inherit;
    font-size: 11px;
    line-height: 1.5;
    white-space: nowrap;
    cursor: pointer;
  }

  .ice-copy-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .ice-copy-btn:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .ice-copy-btn.is-copied {
    color: var(--green-800);
  }
</style>

<script lang="ts">
  import { atlasDialog } from '../../atlasDialog';
  import type { Snippet } from 'svelte';
  import Icon from '../../Icon.svelte';

  interface Props {
    title: string;
    onClose: () => void;
    busy?: boolean;
    wide?: boolean;
    children: Snippet;
  }

  let { title, onClose, busy = false, wide = false, children }: Props = $props();

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="coach-modal-backdrop"
  role="presentation"
  onclick={(event) => {
    if (event.target === event.currentTarget && !busy) onClose();
  }}
>
  <div
    class="coach-modal-card" use:atlasDialog={() => { if (!busy) onClose(); }}
    class:is-wide={wide}
    role="dialog"
    aria-modal="true"
    aria-label={title}
    tabindex="-1"
  >
    <header class="coach-modal-head">
      <h2>{title}</h2>
      <button type="button" class="icon-btn" aria-label="关闭" disabled={busy} onclick={onClose}>
        <Icon name="close" size={16} />
      </button>
    </header>
    <div class="coach-modal-body">
      {@render children()}
    </div>
  </div>
</div>

<style>
  .coach-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: grid;
    place-items: center;
    padding: 20px;
    background: var(--backdrop);
    backdrop-filter: blur(4px);
    -webkit-backdrop-filter: blur(4px);
  }

  .coach-modal-card {
    width: min(520px, 100%);
    max-height: min(82vh, 720px);
    display: flex;
    flex-direction: column;
    background: var(--card);
    color: var(--ink);
    border: 1px solid var(--rule);
    border-radius: 18px;
    box-shadow: var(--shadow-card);
    overflow: hidden;
  }

  .coach-modal-card.is-wide {
    width: min(640px, 100%);
  }

  .coach-modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 18px 12px;
    border-bottom: 1px solid var(--rule);
    flex: none;
  }

  .coach-modal-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
  }

  .coach-modal-body {
    padding: 16px 18px 18px;
    overflow-y: auto;
    min-height: 0;
  }

  @media (max-width: 719px) {
    .coach-modal-backdrop {
      padding: 12px;
      align-items: end;
    }

    .coach-modal-card,
    .coach-modal-card.is-wide {
      width: 100%;
      max-height: 88vh;
      border-radius: 18px 18px 12px 12px;
    }
  }
</style>

<script lang="ts">
  import { onMount } from 'svelte';
  import { isDesktopShell } from '../../../lib';
  import Icon from '../../Icon.svelte';
  import GlassSwitch from '../../glass/GlassSwitch.svelte';
  import { getIceDeskState, listenDeskState, setIceDeskHidden } from './deskTauri';

  const desktopApp = isDesktopShell();

  let visible = $state(true);
  let busy = $state(false);

  onMount(() => {
    if (!desktopApp) return;
    let alive = true;
    let unsubscribe: () => void = () => {};

    void getIceDeskState()
      .then((state) => {
        if (alive) visible = !state.hidden;
      })
      .catch(() => {});
    void listenDeskState((state) => {
      if (alive) visible = !state.hidden;
    })
      .then((off) => {
        if (alive) unsubscribe = off;
        else off();
      })
      .catch(() => {});

    return () => {
      alive = false;
      unsubscribe();
    };
  });

  async function toggle(next: boolean) {
    if (busy) return;
    busy = true;
    try {
      const state = await setIceDeskHidden(!next);
      visible = !state.hidden;
    } catch {
      visible = !next;
    } finally {
      busy = false;
    }
  }
</script>

{#if desktopApp}
  <div class="ice-pet-toggle" title="隐藏或显示桌面上的 Ice 形象">
    <GlassSwitch
      size="sm"
      label="显示 Ice 形象"
      bind:checked={visible}
      disabled={busy}
      onchange={(next) => void toggle(next)}
    >
      <span class="ice-label">
        <Icon name="sparkles" size={18} />
        <span>Ice 形象</span>
      </span>
    </GlassSwitch>
  </div>
{/if}

<style>
  .ice-pet-toggle {
    height: 42px;
    margin-block: 2px;
    border-radius: 9px;
    color: var(--ink-2);
    font-size: 14px;
    transition: background-color 180ms ease, color 180ms ease;
  }
  .ice-pet-toggle:hover {
    background: var(--nav-hover);
    color: var(--ink);
  }
  .ice-pet-toggle :global(.sw-row) {
    display: flex;
    width: 100%;
    height: 100%;
    padding: 0 13px;
    gap: 13px;
    box-sizing: border-box;
  }
  .ice-pet-toggle :global(.sw-text) {
    order: 1;
    flex: 1;
    min-width: 0;
  }
  .ice-pet-toggle :global(.sw-row > button) {
    order: 2;
  }
  .ice-label {
    display: inline-flex;
    align-items: center;
    gap: 13px;
    white-space: nowrap;
  }
  @media (prefers-reduced-motion: reduce) {
    .ice-pet-toggle {
      transition: none;
    }
  }
</style>

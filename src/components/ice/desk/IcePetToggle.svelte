<script lang="ts">
  import { onMount } from 'svelte';
  import { isDesktopShell } from '../../../lib';
  import Icon from '../../Icon.svelte';
  import GlassSwitch from '../../glass/GlassSwitch.svelte';
  import { chooseSkin, generalSkins, preferences, watchSkin, type Choice } from './petSkin';
  import { getIceDeskState, listenDeskState, setIceDeskHidden } from './deskTauri';

  const desktopApp = isDesktopShell();

  let visible = $state(true);
  let busy = $state(false);
  let dialog = $state<HTMLDialogElement>();
  let prefs = $state(preferences());
  let failed = $state(false);
  let opened = $state(false);
  const choices = Object.keys(generalSkins) as Choice[];

  onMount(() => {
    if (!desktopApp) return;
    const stopWatching = watchSkin(() => { prefs = preferences(); });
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
      stopWatching();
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
  <div class="pet-controls">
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
  <button class="wardrobe" type="button" aria-label="Ice 的衣橱" title="Ice 的衣橱"
    onclick={() => { opened = true; dialog?.showModal(); }}>
    <img src={'./ice/skins/' + prefs.choice + '.webp'} alt="" />
  </button>
  </div>
  <dialog bind:this={dialog} aria-label="Ice 的衣橱" onclose={() => { opened = false; }}>
    <header><strong>Ice 的衣橱</strong><button type="button" aria-label="关闭衣橱" onclick={() => dialog?.close()}>×</button></header>
    {#if opened}
      <div class="outfits">
        {#each choices as id}
          <button type="button" aria-pressed={prefs.choice === id} onclick={() => { failed = !chooseSkin(id); }}>
            <img src={'./ice/skins/' + id + '.webp'} alt="" />
            {generalSkins[id]}
          </button>
        {/each}
      </div>
      <p>换装只影响桌面上的 Ice，切换页面时会保留你的选择。</p>
      {#if failed}<p role="alert">无法保存换装设置，请检查本地存储。</p>{/if}
    {/if}
  </dialog>
{/if}

<style>
  .pet-controls, header { display: flex; align-items: center; justify-content: space-between; }
  .pet-controls { width: 100%; gap: 3px; }
  .ice-pet-toggle { flex: 1; }
  button { background: transparent; color: inherit; border: 0; cursor: pointer; border-radius: 10px; font: inherit; }
  button:hover { background: var(--nav-hover); }
  button:focus-visible { outline: 2px solid var(--accent); }
  .wardrobe { width: 36px; height: 40px; padding: 0; overflow: hidden; }
  .wardrobe img { width: 100%; height: 100%; object-fit: contain; }
  dialog { margin: auto; padding: 22px; width: min(570px, 90vw); box-sizing: border-box; border: 1px solid var(--glass-edge); border-radius: 20px; background: var(--paper); color: var(--ink); text-align: left; }
  dialog::backdrop { background: rgb(24 38 68 / .26); }
  header { font-size: 19px; }
  header button { font-size: 22px; width: 32px; height: 32px; }
  .outfits { display: grid; grid-template-columns: repeat(auto-fit,minmax(84px,1fr)); gap: 8px; margin: 18px 0; }
  .outfits button { padding: 10px 4px; font-size: 13px; border-radius: 14px; }
  .outfits button[aria-pressed=true] { box-shadow: inset 0 0 0 2px var(--accent); background: color-mix(in srgb, var(--accent) 9%, transparent); color: var(--accent); }
  .outfits img { display: block; width: 100%; height: 130px; object-fit: contain; margin-bottom: 8px; }
  p { font-size: 13px; line-height: 1.65; color: var(--ink-2); margin: 6px 0 0; }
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

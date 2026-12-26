<script lang="ts">
  import { onMount } from 'svelte';
  import { isDesktopShell } from '../lib';
  import GlassSwitch from '../components/glass/GlassSwitch.svelte';
  import {
    chooseSkin,
    generalSkins,
    preferences,
    watchSkin,
    type Choice
  } from '../components/ice/desk/petSkin';
  import {
    getIceDeskState,
    listenDeskState,
    setIceDeskHidden,
    setIceDeskPetScale
  } from '../components/ice/desk/deskTauri';

  const desktopApp = isDesktopShell();
  const choices = Object.keys(generalSkins) as Choice[];

  const PET_SCALE_OPTIONS = [
    { value: 0.75, label: '小' },
    { value: 1, label: '标准' },
    { value: 1.25, label: '大' },
    { value: 1.5, label: '特大' }
  ] as const;

  let visible = $state(desktopApp);
  let petScale = $state(1);
  let busy = $state(false);
  let scaleBusy = $state(false);
  let toggleError = $state('');
  let prefs = $state(preferences());
  let skinSaveFailed = $state(false);

  onMount(() => {
    const stopWatching = watchSkin(() => {
      prefs = preferences();
    });
    if (!desktopApp) {
      return () => {
        stopWatching();
      };
    }

    let alive = true;
    let unsubscribe: () => void = () => {};

    const applyDeskState = (state: { hidden: boolean; petScale?: number }) => {
      if (!alive) return;
      visible = !state.hidden;
      if (typeof state.petScale === 'number' && Number.isFinite(state.petScale)) {
        petScale = state.petScale;
      }
    };

    void getIceDeskState()
      .then(applyDeskState)
      .catch(() => {});

    void listenDeskState(applyDeskState)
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

  async function handleToggle(next: boolean) {
    if (!desktopApp || busy) return;
    busy = true;
    toggleError = '';
    try {
      const state = await setIceDeskHidden(!next);
      visible = !state.hidden;
    } catch {
      visible = !next;
      toggleError = '切换 Ice 形象显示状态失败，请稍后重试。';
    } finally {
      busy = false;
    }
  }

  async function handleScaleChange(scale: number) {
    if (!desktopApp || scaleBusy || petScale === scale) return;
    const previous = petScale;
    petScale = scale;
    scaleBusy = true;
    try {
      const state = await setIceDeskPetScale(scale);
      petScale = typeof state.petScale === 'number' && Number.isFinite(state.petScale) ? state.petScale : scale;
    } catch {
      petScale = previous;
    } finally {
      scaleBusy = false;
    }
  }

  function handleSelectSkin(id: Choice) {
    skinSaveFailed = !chooseSkin(id);
  }
</script>

<div class="page ice-appearance-page">
  <header class="page-head">
    <div>
      <h1 class="page-title">Ice 形象</h1>
      <p class="page-sub">控制桌面上的 Ice 陪伴形象，随时切换喜欢的外观装扮。</p>
    </div>
  </header>

  <section class="glass-card status-card" aria-label="桌面形象显示设置">
    <div class="status-main">
      <div class="preview-stage" class:is-hidden={desktopApp && !visible}>
        <img
          src={'./ice/skins/' + prefs.choice + '.webp'}
          alt={generalSkins[prefs.choice]}
          class="preview-image"
        />
      </div>
      <div class="status-copy">
        <div class="status-title-row">
          <h2 class="status-skin-name">{generalSkins[prefs.choice]}</h2>
          <span class="status-pill" class:is-active={desktopApp && visible}>
            {#if !desktopApp}
              仅桌面端可悬浮显示
            {:else if visible}
              桌面显示中
            {:else}
              已隐藏
            {/if}
          </span>
        </div>
        <p class="status-desc">
          {#if desktopApp}
            开启后，Ice 会轻巧地停留在桌面上陪你学习；需要专注时随时可以手动关掉。
          {:else}
            当前在浏览器中预览。切换到桌面版后，可在这里手动开启或隐藏桌面上的 Ice 陪伴形象。
          {/if}
        </p>
      </div>
      <div class="status-switch" data-ice-visibility-toggle>
        <GlassSwitch
          size="md"
          label="在桌面显示 Ice 形象"
          bind:checked={visible}
          disabled={!desktopApp || busy}
          onchange={(next) => void handleToggle(next)}
        />
      </div>
    </div>

    {#if toggleError}
      <p class="inline-alert" role="alert">{toggleError}</p>
    {/if}

    {#if desktopApp}
      <div class="scale-row">
        <div class="scale-meta">
          <span class="scale-label">显示大小</span>
          <span class="scale-hint">调整桌面形象的缩放比例</span>
        </div>
        <div class="scale-group" role="group" aria-label="Ice 形象大小">
          {#each PET_SCALE_OPTIONS as opt (opt.value)}
            <button
              type="button"
              class="scale-chip"
              aria-pressed={Math.abs(petScale - opt.value) < 0.01}
              disabled={scaleBusy}
              onclick={() => void handleScaleChange(opt.value)}
            >
              {opt.label}
            </button>
          {/each}
        </div>
      </div>
    {/if}
  </section>

  <section class="wardrobe-section" aria-label="皮肤展示与选择">
    <div class="section-head">
      <h2 class="section-title">外观与皮肤</h2>
      <p class="section-hint">点击即可换装，切换页面或重启后会自动保留你的选择。</p>
    </div>

    {#if skinSaveFailed}
      <p class="inline-alert" role="alert">无法保存换装设置，请检查本地存储。</p>
    {/if}

    <div class="skins-grid" role="list">
      {#each choices as id (id)}
        {@const active = prefs.choice === id}
        <button
          type="button"
          class="glass-card skin-card"
          class:is-selected={active}
          aria-pressed={active}
          onclick={() => handleSelectSkin(id)}
        >
          <div class="skin-media">
            <img src={'./ice/skins/' + id + '.webp'} alt="" />
          </div>
          <div class="skin-foot">
            <span class="skin-name">{generalSkins[id]}</span>
            {#if active}
              <span class="skin-badge">当前</span>
            {/if}
          </div>
        </button>
      {/each}
    </div>
  </section>
</div>

<style>
  .ice-appearance-page {
    max-width: 920px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding-bottom: 40px;
  }

  .status-card {
    padding: 22px 24px;
    border-radius: 20px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .status-main {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .preview-stage {
    width: 88px;
    height: 104px;
    flex: 0 0 auto;
    border-radius: 16px;
    background: color-mix(in srgb, var(--accent) 7%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 6px;
    box-sizing: border-box;
    transition: opacity 180ms ease, filter 180ms ease;
  }

  .preview-stage.is-hidden {
    opacity: 0.45;
    filter: grayscale(0.35);
  }

  .preview-image {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .status-copy {
    flex: 1;
    min-width: 0;
  }

  .status-title-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 6px;
  }

  .status-skin-name {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .status-pill {
    font-size: 12px;
    line-height: 1;
    padding: 5px 10px;
    border-radius: 999px;
    color: var(--ink-2);
    background: color-mix(in srgb, var(--ink) 7%, transparent);
  }

  .status-pill.is-active {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }

  .status-desc {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .status-switch {
    flex: 0 0 auto;
  }

  .scale-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--glass-edge);
  }

  .scale-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .scale-label {
    font-size: 14px;
    font-weight: 500;
    color: var(--ink);
  }

  .scale-hint {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .scale-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .scale-chip {
    min-width: 52px;
    height: 32px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid var(--glass-edge);
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease;
  }

  .scale-chip:hover:not(:disabled) {
    background: var(--nav-hover);
    color: var(--ink);
  }

  .scale-chip[aria-pressed='true'] {
    border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent);
    font-weight: 600;
  }

  .scale-chip:focus-visible,
  .skin-card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .wardrobe-section {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .section-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-hint {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .skins-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
    gap: 14px;
  }

  .skin-card {
    appearance: none;
    text-align: left;
    font: inherit;
    color: var(--ink);
    padding: 16px 14px 14px;
    border-radius: 18px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 12px;
    transition: transform 160ms ease, border-color 160ms ease, background-color 160ms ease;
  }

  .skin-card:hover {
    transform: translateY(-2px);
    border-color: color-mix(in srgb, var(--accent) 35%, var(--glass-edge));
  }

  .skin-card.is-selected {
    border-color: color-mix(in srgb, var(--accent) 68%, transparent);
    background: color-mix(in srgb, var(--accent) 8%, var(--glass-bg, transparent));
  }

  .skin-media {
    width: 100%;
    height: 152px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .skin-media img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }

  .skin-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 2px;
  }

  .skin-name {
    font-size: 14px;
    font-weight: 500;
    color: var(--ink);
  }

  .skin-card.is-selected .skin-name {
    color: var(--accent);
    font-weight: 600;
  }

  .skin-badge {
    font-size: 11.5px;
    line-height: 1;
    padding: 4px 8px;
    border-radius: 999px;
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 13%, transparent);
  }

  .inline-alert {
    margin: 0;
    font-size: 13px;
    color: var(--danger, #b83a3a);
  }

  @media (max-width: 640px) {
    .status-main {
      flex-wrap: wrap;
    }

    .status-switch {
      width: 100%;
      display: flex;
      justify-content: flex-end;
    }

    .scale-row {
      flex-direction: column;
      align-items: flex-start;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .preview-stage,
    .scale-chip,
    .skin-card {
      transition: none;
    }

    .skin-card:hover {
      transform: none;
    }
  }
</style>

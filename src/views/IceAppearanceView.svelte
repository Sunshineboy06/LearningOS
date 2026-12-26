<script lang="ts">
  import { onMount } from 'svelte';
  import { perform } from '../components/ice/desk/wardrobeMotion';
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

  let performanceSkin = $state<Choice | null>(null);

  function handleSelectSkin(id: Choice) {
    if (id !== prefs.choice) {
      performanceSkin = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? null : id;
    }
    skinSaveFailed = !chooseSkin(id);
    if (skinSaveFailed) performanceSkin = null;
  }
</script>

<div class="ice-appearance-page">
  <div class="room">
    <header class="topline">
      <h1><span class="ice-cube" aria-hidden="true"></span>Ice 形象</h1>
      <div class="desk-state" data-ice-visibility-toggle>
        <span>{!desktopApp ? '仅桌面端可悬浮显示' : visible ? '桌面显示中' : '已隐藏'}</span>
        <GlassSwitch
          size="sm"
          label="在桌面显示 Ice 形象"
          bind:checked={visible}
          disabled={!desktopApp || busy}
          onchange={(next) => void handleToggle(next)}
        />
      </div>
    </header>
    {#if toggleError}
      <p class="inline-alert" role="alert">{toggleError}</p>
    {/if}

    <div class="wardrobe">
      <section class="preview-stage" aria-label="当前装扮">
        <p class="speech">嗨，今天从哪一页开始呀？</p>
        <div class="display">
          {#each [1, 2, 3, 4] as star}
            <svg class="glint star-{star}" viewBox="0 0 32 32" aria-hidden="true">
              <path d="M16 2 Q18 14 30 16 Q18 18 16 30 Q14 18 2 16 Q14 14 16 2Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
            </svg>
          {/each}
          <div class="plinth" aria-hidden="true"></div>
          {#key prefs.choice}
            <img src={'./ice/skins/' + prefs.choice + '.webp'} alt={generalSkins[prefs.choice]}
              class="preview-image" class:cloud={prefs.choice === 'cloud'} />
            {#if performanceSkin === prefs.choice}
              <canvas class="preview-image" class:cloud={prefs.choice === 'cloud'} aria-hidden="true"
                data-performance={prefs.choice}
                use:perform={{ skin: prefs.choice, finish: () => performanceSkin = null }}></canvas>
            {/if}
          {/key}
        </div>
        <h2 class="status-skin-name">{generalSkins[prefs.choice]}</h2>
      </section>

      <section class="wardrobe-section" aria-label="皮肤展示与选择">
        <div class="intro">
          <h2>Ice 的衣橱</h2>
          <p>今天想让小冰穿哪套陪你？</p>
        </div>
        <div class="skins-grid">
          {#each choices as id (id)}
            {@const active = prefs.choice === id}
            <button type="button" class="skin-card {id}" aria-pressed={active} onclick={() => handleSelectSkin(id)}>
              <img src={'./ice/skins/' + id + '.webp'} alt="" />
              <span class="skin-name">{generalSkins[id]}</span>
              {#if active}
                <span class="skin-badge" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path d="m3 8 3 3 7-7" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </span>
              {/if}
            </button>
          {/each}
        </div>
        {#if skinSaveFailed}
          <p class="inline-alert" role="alert">无法保存换装设置，请检查本地存储。</p>
        {/if}
        {#if desktopApp}
          <div class="scale-row">
            <span>显示大小</span>
            <div class="scale-group" role="group" aria-label="Ice 形象大小">
              {#each PET_SCALE_OPTIONS as opt (opt.value)}
                <button type="button" class="scale-chip"
                  aria-pressed={Math.abs(petScale - opt.value) < 0.01}
                  disabled={scaleBusy} onclick={() => void handleScaleChange(opt.value)}>
                  {opt.label}
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </section>
    </div>
    <footer>
      <span>{desktopApp ? '选择装扮即可换装' : '浏览器预览'}</span>
      <span>装扮保存在本机</span>
    </footer>
  </div>
</div>

<style>
  .ice-appearance-page {
    container-type: inline-size;
    color: var(--ink);
    padding: 0 clamp(18px, 5%, 72px) 28px;
  }
  .room { max-width: 1070px; margin-inline: auto; }
  h1, h2, p { margin: 0; }
  .topline, footer, .scale-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
  }
  .topline { margin-bottom: 20px; }
  h1, .desk-state { display: flex; align-items: center; gap: 13px; }
  h1 { font-size: 20px; font-weight: 720; letter-spacing: -.4px; }
  .ice-cube {
    width: 27px;
    height: 27px;
    border-radius: 8px;
    transform: rotate(-13deg);
    background: linear-gradient(135deg,#ddfaff,#89caff 55%,#589dff);
    box-shadow: inset 2px 2px 1px #ffffffb8, inset -2px -2px 1px #ffffff66, 0 5px 12px #478cdc40;
  }
  .desk-state {
    padding: 9px 13px 9px 17px;
    border-radius: 24px;
    background: var(--glass-fill);
    font-size: 13px;
  }
  .wardrobe {
    display: grid;
    grid-template-columns: 46fr 54fr;
    overflow: hidden;
    border: 1px solid var(--glass-edge);
    border-radius: clamp(22px, 3cqw, 36px);
    background: var(--glass-fill);
    backdrop-filter: blur(var(--glass-blur));
    box-shadow: var(--shadow-card);
  }
  .preview-stage {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-direction: column;
    min-width: 0;
    padding: clamp(32px,4cqw,50px) 0;
    background:
      radial-gradient(ellipse at 50% 78%, var(--paper-2), transparent 68%),
      linear-gradient(155deg, var(--accent-soft), var(--primary-wash) 72%, var(--paper));
  }
  .speech {
    position: relative;
    z-index: 1;
    border-radius: 22px 22px 22px 5px;
    padding: 12px 20px;
    font-size: 14px;
    line-height: 1.5;
    color: var(--ink);
    background: var(--paper-2);
    box-shadow: var(--shadow-soft);
  }
  .display {
    position: relative;
    width: 100%;
    height: clamp(322px, 38cqw, 413px);
    display: grid;
    place-items: center;
  }
  .preview-image {
    position: absolute;
    height: 89%;
    width: 77%;
    object-fit: contain;
    bottom: 8%;
    filter: drop-shadow(0 10px 9px #2f60941c);
  }
  .preview-image.cloud { height: 94%; bottom: 3%; }
  canvas.preview-image { transform: scale(1.25); pointer-events: none; }
  .plinth {
    position: absolute;
    bottom: 1.7%;
    width: 62%;
    height: 14%;
    border-radius: 50%;
    background: radial-gradient(ellipse, var(--accent-soft), var(--paper-2) 65%);
    box-shadow: 0 9px 0 var(--card), 0 18px 24px color-mix(in srgb, var(--primary-mid) 12%, transparent);
  }
  .glint { position: absolute; width: 6.2%; color: #fff; }
  .star-1 { left: 14%; top: 13%; }
  .star-2 { right: 29%; top: 2%; opacity: .56; }
  .star-3 { right: 18%; top: 46%; }
  .star-4 { left: 20%; bottom: 24%; opacity: .58; }
  .status-skin-name { margin-top: 20px; font-size: 16px; }
  .wardrobe-section {
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: clamp(17px, 2.1cqw, 26px);
    padding: clamp(24px, 3.55cqw, 39px);
  }
  .intro h2 { font-size: clamp(26px, 3cqw, 33px); line-height: 1.24; letter-spacing: -.8px; }
  .intro p { margin-top: 6px; font-size: 14px; color: var(--ink-2); }
  .skins-grid { display: grid; grid-template-columns: repeat(6, minmax(0,1fr)); gap: clamp(9px,1.3cqw,14px); }
  button { color: inherit; cursor: pointer; font: inherit; border: none; }
  .skin-card {
    grid-column: span 2;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 9px 0 12px;
    gap: 9px;
    border-radius: clamp(14px,1.8cqw,21px);
    background: linear-gradient(140deg, var(--paper-2), light-dark(var(--tint), color-mix(in srgb, var(--tint) 12%, var(--card))));
    box-shadow: inset 0 0 0 1px color-mix(in srgb,var(--ink) 7%,transparent);
  }
  .skin-card.cloud { --tint: #dfedff; }
  .skin-card.bear { --tint: #faead9; }
  .skin-card.penguin { --tint: #dbdefd; }
  .skin-card.sakura { --tint: #ffe6ef; grid-column: span 3; }
  .skin-card.space { --tint: #d9eaff; grid-column: span 3; }
  .skin-card img { height: clamp(78px,10.1cqw,109px); width: 90%; object-fit: contain; }
  .skin-name { line-height: 20px; font-size: 14px; font-weight: 650; }
  .skin-card[aria-pressed="true"] {
    box-shadow: inset 0 0 0 2px var(--accent), 0 6px 14px #4788dd16;
  }
  .skin-badge {
    position: absolute;
    top: 9px;
    right: 9px;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    background: var(--accent);
    color: light-dark(white,#112749);
    border-radius: 50%;
  }
  .scale-row { padding-top: 20px; border-top: 1px solid color-mix(in srgb, var(--ink) 12%, transparent); font-size: 15px; font-weight: 650; }
  .scale-group { display: flex; gap: 6px; }
  .scale-chip { background: var(--glass-fill); border-radius: 22px; font-size: 14px; font-weight: 500; padding: 9px clamp(12px,1.55cqw,18px); }
  .scale-chip[aria-pressed="true"] { background: var(--accent); color: light-dark(white, #112749); }
  .scale-chip:disabled { cursor: wait; }
  button:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
  .inline-alert { margin-block: 8px; font-size: 14px; color: light-dark(#9f2936,#ffaebb); }
  footer { color: var(--ink-2); margin-top: 17px; padding-inline: 8px; font-size: 13px; }
  @media (hover:hover) and (prefers-reduced-motion:no-preference) {
    .skin-card, .scale-chip { transition: transform .18s ease; }
    .skin-card:hover, .scale-chip:enabled:hover { transform: translateY(-2px); }
  }
  @container (max-width: 730px) {
    .wardrobe { grid-template-columns: minmax(0,1fr); }
    .preview-stage { padding: 22px 0 18px; }
    .display { height: 246px; max-width: 340px; }
    .speech { font-size: 13px; padding: 8px 15px; }
    .status-skin-name { margin-top: 15px; font-size: 15px; }
    .wardrobe-section { padding: 22px 18px; }
    .skin-card img { height: 80px; }
    .skin-badge { width: 17px; height: 17px; top: 6px; right: 6px; }
    .skin-name { font-size: 13px; }
    .scale-group { flex: 1; }
    .scale-chip { flex: 1; white-space: nowrap; }
    footer { font-size: 12px; padding: 0; }
  }
  @media (max-width: 800px) {
    .ice-appearance-page { padding: 20px 14px; }
  }
</style>

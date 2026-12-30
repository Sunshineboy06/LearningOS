<script module lang="ts">
  import type { IconName } from '../../components/Icon.svelte';

  export type MobilePrimaryRoute = 'today' | 'courses' | 'reading' | 'english';
  export type MobileSecondaryRoute = 'footprints' | 'sync' | 'settings';
  export type MobileRoute = MobilePrimaryRoute | MobileSecondaryRoute;

  export interface MobileTabDef {
    key: MobilePrimaryRoute;
    label: string;
    icon: IconName;
  }

  export const LEFT_TABS: readonly MobileTabDef[] = [
    { key: 'today', label: '今天', icon: 'today' },
    { key: 'courses', label: '课程', icon: 'spaces' }
  ];

  export const RIGHT_TABS: readonly MobileTabDef[] = [
    { key: 'reading', label: '阅读', icon: 'library' },
    { key: 'english', label: '英语', icon: 'words' }
  ];

  export const ALL_PRIMARY_TABS: readonly MobileTabDef[] = [...LEFT_TABS, ...RIGHT_TABS];
</script>

<script lang="ts">
  /**
   * 桌面旧皮肤「晴空极简」× 安卓原生双形态导航：
   * - 手机 / 平板竖屏：克制单行悬浮顶栏（零 blur，不抢内容焦点）+ 底部 2+Ice+2 悬浮液态玻璃 Dock；
   *   向下阅读自动平滑让位，向上轻滑或底部上划丝滑回升，保留焦点态可见；
   * - 平板横屏（>=840px）：可收窄学习导航，底部集中设备与设置，
   *   右下角保留 Ice 灵动球。
   */
  import { onMount } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import { androidBridge, type IceOrbMood, type IceOrbScene, type MobileFormFactor } from '../bridge';
  import { createMobileSpring, prefersReducedMotion } from '../theme/motion';
  import IceFloatingOrb from './IceFloatingOrb.svelte';
  import MobileReaderIceDock from './reader/MobileReaderIceDock.svelte';

  interface Props {
    formFactor: MobileFormFactor;
    route: MobileRoute;
    railCompact?: boolean;
    onToggleRail?: () => void;
    pendingChanges?: number;
    companionOnline?: boolean;
    wordsDueCount?: number;
    hasUpdate?: boolean;
    iceOpen?: boolean;
    iceMood?: IceOrbMood;
    immersive?: boolean;
    voiceHoldEnabled?: boolean;
    onNavigate: (route: MobileRoute) => void;
    onIceTap: (anchor?: { x: number; y: number }) => void;
    onIceVoiceStart: () => void;
    onIceVoiceEnd: (cancelled: boolean, anchor?: { x: number; y: number }) => void;
  }

  let {
    formFactor,
    route,
    railCompact = false,
    onToggleRail,
    pendingChanges = 0,
    companionOnline = false,
    wordsDueCount = 0,
    hasUpdate = false,
    iceOpen = false,
    iceMood = 'idle',
    immersive = false,
    voiceHoldEnabled = true,
    onNavigate,
    onIceTap,
    onIceVoiceStart,
    onIceVoiceEnd
  }: Props = $props();

  const isRail = $derived(formFactor === 'tablet-landscape');
  const isFloatingPill = $derived(formFactor === 'tablet-portrait');
  const isSecondaryRoute = $derived(
    route === 'footprints' || route === 'sync' || route === 'settings'
  );

  const iceScene = $derived<IceOrbScene>(
    route === 'english' ? 'english' : route === 'reading' || route === 'courses' ? 'reading' : 'base'
  );

  const learningTabs = [...ALL_PRIMARY_TABS, { key: 'footprints', label: '足迹', icon: 'timeline' }] as const;
  const activeRailIndex = $derived(learningTabs.findIndex((t) => t.key === route));
  const railIndicator = createMobileSpring('smooth', 0);

  const activeLeftTabIndex = $derived(LEFT_TABS.findIndex((t) => t.key === route));
  const activeRightTabIndex = $derived(RIGHT_TABS.findIndex((t) => t.key === route));
  const leftDockIndicator = createMobileSpring('bouncy', 0);
  const rightDockIndicator = createMobileSpring('bouncy', 0);

  const RAIL_UTIL_ROUTES: readonly MobileSecondaryRoute[] = ['sync', 'settings'];
  const activeUtilIndex = $derived(RAIL_UTIL_ROUTES.indexOf(route as MobileSecondaryRoute));
  const utilIndicator = createMobileSpring('smooth', 0);

  let scrolled = $state(false);
  let topbarHidden = $state(false);
  let dockCollapsed = $state(false);
  let railPeek = $state(false);
  let centerOrbSlotEl = $state<HTMLElement | null>(null);
  let cornerOrbEl = $state<HTMLElement | null>(null);

  const dockHidden = $derived(dockCollapsed || immersive);
  const railPeekEnabled = $derived(immersive && route !== 'reading');
  const railHidden = $derived(immersive && (route === 'reading' || !railPeek));
  const readerDockActive = $derived(route === 'reading' && immersive);

  /** Ice 圆球中心的视口坐标，供聊天框从圆球位置展开。 */
  function orbAnchor(host: HTMLElement | null): { x: number; y: number } | undefined {
    const el = host?.querySelector<HTMLElement>('.ice-orb') ?? host;
    const rect = el?.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return undefined;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function revealDock(withHaptic = true) {
    if (dockCollapsed || topbarHidden) {
      dockCollapsed = false;
      topbarHidden = false;
      if (withHaptic) androidBridge.haptic('snap');
    }
  }

  onMount(() => {
    let lastY = window.scrollY;
    let edgeTouchStartY: number | null = null;
    let edgeTouchStartX: number | null = null;
    let edgeTopTouchStartY: number | null = null;

    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      scrolled = y > 10;
      const delta = y - lastY;
      if (y <= 20 || isSecondaryRoute) {
        topbarHidden = false;
        dockCollapsed = false;
      } else if (delta > 14 && y > 64) {
        topbarHidden = true;
        dockCollapsed = true;
      } else if (delta < -14) {
        topbarHidden = false;
        dockCollapsed = false;
      }
      lastY = y;
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      const vh = window.innerHeight;
      edgeTouchStartY = vh - t.clientY <= 56 ? t.clientY : null;
      edgeTouchStartX = t.clientX <= 28 ? t.clientX : null;
      edgeTopTouchStartY = t.clientY <= 56 ? t.clientY : null;
    };

    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (edgeTouchStartY !== null && edgeTouchStartY - t.clientY > 18) {
        edgeTouchStartY = null;
        revealDock(true);
      }
      if (edgeTopTouchStartY !== null && t.clientY - edgeTopTouchStartY > 18) {
        edgeTopTouchStartY = null;
        revealDock(true);
      }
      if (edgeTouchStartX !== null && t.clientX - edgeTouchStartX > 24 && railPeekEnabled) {
        edgeTouchStartX = null;
        railPeek = true;
        androidBridge.haptic('snap');
      }
    };

    const onTouchEnd = () => {
      edgeTouchStartY = null;
      edgeTouchStartX = null;
      edgeTopTouchStartY = null;
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  });

  $effect(() => {
    void route;
    topbarHidden = false;
    dockCollapsed = false;
    railPeek = false;
  });

  $effect(() => {
    if (!railPeekEnabled) railPeek = false;
  });

  $effect(() => {
    if (iceOpen) railPeek = false;
  });

  $effect(() => {
    if (activeRailIndex >= 0) {
      railIndicator.target = activeRailIndex;
    }
  });

  $effect(() => {
    if (activeLeftTabIndex >= 0) {
      leftDockIndicator.target = activeLeftTabIndex;
    }
  });

  $effect(() => {
    if (activeRightTabIndex >= 0) {
      rightDockIndicator.target = activeRightTabIndex;
    }
  });

  $effect(() => {
    if (activeUtilIndex >= 0) {
      utilIndicator.target = activeUtilIndex;
    }
  });

  function selectTab(next: MobileRoute) {
    if (next === route) {
      androidBridge.haptic('selection');
      if (typeof window !== 'undefined') {
        window.scrollTo({
          top: 0,
          behavior: prefersReducedMotion() ? 'auto' : 'smooth'
        });
      }
      return;
    }
    androidBridge.haptic('selection');
    onNavigate(next);
  }
</script>

{#if !isRail}
  <header
    class="m-topbar"
    class:is-scrolled={scrolled}
    class:is-hidden={topbarHidden || immersive}
    aria-hidden={topbarHidden || immersive}
  >
    <div class="m-top-left">
      {#if route === 'footprints' || route === 'sync' || route === 'settings'}
        <button
          type="button"
          class="m-back-pill m-glass-pill m-pressable"
          title="返回今天"
          onclick={() => selectTab('today')}
        >
          <Icon name="back" size={15} />
          <span>返回</span>
        </button>
      {:else}
        <span class="m-brand m-glass-pill">
          <span class="m-brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
              <rect width="24" height="24" rx="6" fill="#13396a" />
              <path d="M7.4 7.2v9.6h5.6" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              <circle cx="16.4" cy="9.2" r="2.2" fill="#7dd3fc" />
            </svg>
          </span>
          <span>Learning OS</span>
        </span>
      {/if}
    </div>

    <div class="m-top-right m-glass-pill">
      <button
        type="button"
        class="m-top-chip m-pressable"
        class:is-online={companionOnline}
        class:is-active={route === 'sync'}
        aria-label="电脑伴侣与同步"
        aria-current={route === 'sync' ? 'page' : undefined}
        onclick={() => selectTab('sync')}
      >
        <span class="m-status-dot" aria-hidden="true"></span>
        <span>{companionOnline ? '在线' : '同步'}</span>
      </button>

      <span class="m-top-sep" aria-hidden="true"></span>

      <button
        type="button"
        class="m-top-icon-btn m-pressable"
        class:is-active={route === 'footprints'}
        aria-label="足迹"
        aria-current={route === 'footprints' ? 'page' : undefined}
        title="足迹"
        onclick={() => selectTab('footprints')}
      >
        <Icon name="timeline" size={16} />
      </button>

      <button
        type="button"
        class="m-top-icon-btn m-pressable"
        class:is-active={route === 'settings'}
        aria-label="设置"
        aria-current={route === 'settings' ? 'page' : undefined}
        title="设置"
        onclick={() => selectTab('settings')}
      >
        <Icon name="settings" size={16} />
        {#if hasUpdate}
          <span class="m-update-dot" aria-label="有可用更新"></span>
        {/if}
      </button>
    </div>
  </header>

  {#if dockCollapsed && !immersive && !iceOpen}
    <button
      type="button"
      class="m-dock-handle"
      aria-label="上划或轻点唤出导航栏"
      onclick={() => revealDock(true)}
    >
      <span class="m-dock-handle-bar" aria-hidden="true"></span>
    </button>
  {/if}

  <nav
    class="m-bottom-dock"
    class:is-pill={isFloatingPill}
    class:is-collapsed={dockHidden}
    aria-label="主导航"
    aria-hidden={dockHidden}
  >
    <div class="m-bottom-bar m-glass-pill">
      <div class="m-tab-group">
        {#if activeLeftTabIndex >= 0}
          <span
            class="m-dock-active-pill"
            aria-hidden="true"
            style:transform={`translate3d(calc(${leftDockIndicator.current * 100}% + ${leftDockIndicator.current * 8}px), 0, 0)`}
          ></span>
        {/if}
        {#each LEFT_TABS as tab (tab.key)}
          <button
            type="button"
            class="m-tab m-pressable"
            class:is-active={route === tab.key}
            aria-current={route === tab.key ? 'page' : undefined}
            onclick={() => selectTab(tab.key)}
          >
            <span class="m-tab-ico"><Icon name={tab.icon} size={19} /></span>
            <span class="m-tab-lbl">{tab.label}</span>
            {#if route === tab.key}
              <span class="m-tab-bar" aria-hidden="true"></span>
            {/if}
          </button>
        {/each}
      </div>

      <div class="m-center-orb-slot" bind:this={centerOrbSlotEl}>
        <IceFloatingOrb
          scene={iceScene}
          mood={iceMood}
          active={iceOpen}
          {voiceHoldEnabled}
          onTap={() => onIceTap(orbAnchor(centerOrbSlotEl))}
          onVoiceHoldStart={onIceVoiceStart}
          onVoiceHoldEnd={(cancelled) => onIceVoiceEnd(cancelled, orbAnchor(centerOrbSlotEl))}
        />
      </div>

      <div class="m-tab-group">
        {#if activeRightTabIndex >= 0}
          <span
            class="m-dock-active-pill"
            aria-hidden="true"
            style:transform={`translate3d(calc(${rightDockIndicator.current * 100}% + ${rightDockIndicator.current * 8}px), 0, 0)`}
          ></span>
        {/if}
        {#each RIGHT_TABS as tab (tab.key)}
          <button
            type="button"
            class="m-tab m-pressable"
            class:is-active={route === tab.key}
            aria-current={route === tab.key ? 'page' : undefined}
            onclick={() => selectTab(tab.key)}
          >
            <span class="m-tab-ico"><Icon name={tab.icon} size={19} /></span>
            <span class="m-tab-lbl">{tab.label}</span>
            {#if route === tab.key}
              <span class="m-tab-bar" aria-hidden="true"></span>
            {/if}
            {#if tab.key === 'english' && wordsDueCount > 0}
              <span class="m-badge">{wordsDueCount > 99 ? '99+' : wordsDueCount}</span>
            {/if}
          </button>
        {/each}
      </div>
    </div>
  </nav>
{:else}
  <aside
    class="m-rail"
    class:is-compact={railCompact}
    class:is-peeking={railPeekEnabled && !railHidden}
    class:is-immersive-hidden={railHidden}
    aria-label="侧边导航栏"
    aria-hidden={railHidden}
    inert={railHidden}
  >
    <header class="rail-head">
      {#if !railCompact}
        <span class="rail-wordmark">Learning OS</span>
      {/if}
      <button type="button" class="rail-toggle m-pressable" data-toggle-rail
        aria-label={railCompact ? '展开侧栏' : '收起侧栏'} aria-expanded={!railCompact}
        onclick={() => { androidBridge.haptic('selection'); onToggleRail?.(); }}>
        <Icon name={railCompact ? 'panel-right' : 'panel-left'} size={19} />
      </button>
    </header>

    <nav class="m-rail-tabs" aria-label="学习空间">
      {#if activeRailIndex >= 0}
        <span class="rail-selection" aria-hidden="true"
          style:transform={`translate3d(0, ${railIndicator.current * 56}px, 0)`}></span>
      {/if}
      {#each learningTabs as tab (tab.key)}
        {@const due = tab.key === 'english' && wordsDueCount > 0 && route !== 'english'}
        <button type="button" class="m-rail-btn m-pressable"
          aria-current={route === tab.key ? 'page' : undefined}
          aria-label={due ? `英语，${wordsDueCount} 词到期` : tab.label}
          onclick={() => selectTab(tab.key)}>
          <Icon name={tab.icon} size={20} />
          <span>{tab.label}</span>
          {#if due && !railCompact}
            <span class="rail-count">{wordsDueCount > 99 ? '99+' : wordsDueCount} 词</span>
          {/if}
        </button>
      {/each}
    </nav>

    <nav class="m-rail-utils" aria-label="设备与设置">
      {#if activeUtilIndex >= 0}
        <span class="rail-selection" aria-hidden="true"
          style:transform={`translate3d(0, ${utilIndicator.current * 56}px, 0)`}></span>
      {/if}
      <button type="button" class="m-rail-btn m-pressable" class:is-online={companionOnline}
        aria-current={route === 'sync' ? 'page' : undefined}
        aria-label={`电脑伴侣，${companionOnline ? '在线' : '未连接'}${pendingChanges ? '，' + pendingChanges + ' 项待同步' : ''}`}
        onclick={() => selectTab('sync')}>
        <Icon name="sync" size={20} />
        <span>{railCompact ? '同步' : '电脑伴侣'}</span>
        {#if !railCompact && pendingChanges > 0}
          <span class="rail-count" title="待同步">{pendingChanges > 99 ? '99+' : pendingChanges} 项</span>
        {:else if companionOnline}
          <span class="m-status-dot" aria-hidden="true"></span>
        {/if}
      </button>
      <button type="button" class="m-rail-btn m-pressable"
        aria-current={route === 'settings' ? 'page' : undefined}
        onclick={() => selectTab('settings')}>
        <Icon name="settings" size={20} />
        <span>设置</span>
        {#if hasUpdate}<span class="m-update-dot" aria-label="有可用更新"></span>{/if}
      </button>
    </nav>
  </aside>

  <!-- 平板横屏 Ice 灵动球移至右下角（右手拇指/手写笔自然落点，不挡左侧导航与主内容） -->
  <div class="m-tablet-orb-corner" class:is-hidden={railHidden || readerDockActive} bind:this={cornerOrbEl}>
    <IceFloatingOrb
      scene={iceScene}
      mood={iceMood}
      active={iceOpen}
      {voiceHoldEnabled}
      onTap={() => onIceTap(orbAnchor(cornerOrbEl))}
      onVoiceHoldStart={onIceVoiceStart}
      onVoiceHoldEnd={(cancelled) => onIceVoiceEnd(cancelled, orbAnchor(cornerOrbEl))}
    />
  </div>
{/if}

{#if readerDockActive}
  <MobileReaderIceDock
    scene={iceScene}
    mood={iceMood}
    active={iceOpen}
    onTap={(anchor) => onIceTap(anchor)}
  />
{/if}

<style>
  .m-topbar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 90;
    height: calc(var(--m-topbar-h) + var(--m-safe-top) + 4px);
    padding: calc(var(--m-safe-top) + 8px) var(--m-margin) 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: transparent;
    transition:
      transform 340ms var(--m-spring-smooth),
      opacity 220ms ease;
    pointer-events: none;
  }

  .m-topbar.is-scrolled {
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--m-bg) 88%, transparent) 0%,
      transparent 100%
    );
  }

  .m-topbar.is-hidden:not(:focus-within) {
    transform: translate3d(0, -118%, 0);
    opacity: 0;
  }

  .m-topbar.is-hidden:not(:focus-within) .m-top-left,
  .m-topbar.is-hidden:not(:focus-within) .m-top-right {
    pointer-events: none;
  }

  .m-top-left,
  .m-top-right {
    pointer-events: auto;
  }

  .m-brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 16px 0 8px;
    border-radius: var(--m-radius-pill);
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--m-ink);
  }

  .m-brand-mark {
    display: inline-flex;
    border-radius: 6px;
  }

  .m-back-pill {
    min-height: 36px;
    padding: 0 16px 0 8px;
    border-radius: var(--m-radius-pill);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  .m-top-right {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0;
    border-radius: var(--m-radius-pill);
  }

  .m-top-sep {
    width: 1px;
    height: 14px;
    background: var(--m-rule);
    margin: 0 0;
  }

  .m-top-chip {
    position: relative;
    height: 30px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: none;
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  .m-top-icon-btn {
    position: relative;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: var(--m-ink-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .m-top-chip.is-active,
  .m-top-icon-btn.is-active {
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-status-dot {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: var(--m-ink-3);
  }

  .is-online .m-status-dot {
    background: var(--m-success);
    box-shadow: 0 0 0 3px var(--m-success-wash);
  }

  .m-update-dot {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: var(--m-accent);
  }

  .m-dock-handle {
    position: fixed;
    left: 50%;
    bottom: calc(var(--m-safe-bottom) + 2px);
    transform: translateX(-50%);
    z-index: 118;
    width: 160px;
    height: 44px;
    border: none;
    background: transparent;
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 12px;
    cursor: pointer;
  }

  .m-dock-handle-bar {
    width: 48px;
    height: 4px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--m-primary) 36%, transparent);
  }

  .m-bottom-dock {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 120;
    padding: 0 16px calc(var(--m-safe-bottom) + 8px);
    pointer-events: none;
    display: flex;
    justify-content: center;
    visibility: visible;
    transition:
      transform 400ms var(--m-spring-smooth),
      opacity 220ms ease,
      visibility 0ms linear 0ms;
  }

  .m-bottom-dock.is-collapsed:not(:focus-within) {
    transform: translate3d(0, calc(100% + var(--m-safe-bottom) + 40px), 0) scale(0.95);
    opacity: 0;
    visibility: hidden;
    transition:
      transform 360ms var(--m-spring-smooth),
      opacity 200ms ease,
      visibility 0ms linear 220ms;
  }

  .m-bottom-dock.is-collapsed:not(:focus-within) .m-bottom-bar {
    pointer-events: none;
  }

  .m-bottom-bar {
    pointer-events: auto;
    width: 100%;
    max-width: 472px;
    height: var(--m-bottomnav-h);
    border-radius: 32px;
    padding: 0 8px;
    display: grid;
    grid-template-columns: 1fr 72px 1fr;
    align-items: center;
  }

  .m-bottom-dock.is-pill .m-bottom-bar {
    max-width: 500px;
  }

  .m-tab-group {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
    gap: 8px;
  }

  .m-dock-active-pill {
    position: absolute;
    top: 2px;
    bottom: 2px;
    left: 0;
    width: calc(50% - 4px);
    border-radius: 999px;
    background: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.96) 0%,
      rgba(232, 243, 255, 0.86) 100%
    );
    border: var(--m-hairline) solid rgba(255, 255, 255, 0.92);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.98),
      0 4px 12px -4px rgba(19, 57, 106, 0.16);
    pointer-events: none;
    z-index: 0;
  }

  :global(html[data-theme='dark']) .m-dock-active-pill {
    background: linear-gradient(
      180deg,
      rgba(125, 211, 252, 0.22) 0%,
      rgba(125, 211, 252, 0.12) 100%
    );
    border-color: rgba(125, 211, 252, 0.28);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.14),
      0 4px 12px -4px rgba(0, 0, 0, 0.4);
  }

  .m-center-orb-slot {
    display: flex;
    justify-content: center;
    align-items: center;
    transform: translateY(-9px);
  }

  .m-tab {
    position: relative;
    z-index: 1;
    min-height: 46px;
    border: none;
    border-radius: 16px;
    background: transparent;
    color: var(--m-ink-3);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
    transition:
      color 180ms ease,
      transform 280ms var(--m-spring-bouncy);
  }

  .m-tab-ico {
    display: inline-flex;
    transition: transform 320ms var(--m-spring-bouncy);
  }

  .m-tab.is-active .m-tab-ico {
    transform: translateY(-1.5px) scale(1.06);
  }

  .m-tab.is-active {
    color: var(--m-primary);
  }

  .m-tab-lbl {
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.01em;
  }

  .m-tab.is-active .m-tab-lbl {
    font-weight: 600;
  }

  .m-tab-bar {
    position: absolute;
    bottom: 3px;
    width: 14px;
    height: 2px;
    border-radius: 99px;
    background: var(--m-accent);
  }

  .m-badge {
    position: absolute;
    top: 3px;
    right: 7px;
    min-width: 16px;
    height: 16px;
    padding: 0 8px;
    border-radius: 99px;
    background: var(--m-primary);
    color: var(--m-primary-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .m-rail {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 120;
    width: calc(var(--m-rail-w) + var(--m-safe-left));
    padding: calc(var(--m-safe-top) + 16px) 8px calc(var(--m-safe-bottom) + 16px)
      calc(var(--m-safe-left) + 16px);
    display: flex;
    flex-direction: column;
    gap: 24px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    transition: transform 380ms var(--m-spring-smooth), opacity 220ms ease;
  }

  .m-rail.is-peeking {
    background: var(--m-bg);
    box-shadow: 8px 0 24px rgba(20, 45, 70, .08);
  }

  .m-rail.is-immersive-hidden {
    transform: translate3d(-112%, 0, 0);
    opacity: 0;
    pointer-events: none;
  }

  .m-tablet-orb-corner {
    position: fixed;
    right: calc(var(--m-safe-right) + 22px);
    bottom: calc(var(--m-safe-bottom) + 22px);
    z-index: 140;
    transition:
      transform 340ms var(--m-spring-smooth),
      opacity 200ms ease;
  }

  .m-tablet-orb-corner.is-hidden {
    transform: translate3d(0, 88px, 0) scale(0.84);
    opacity: 0;
    pointer-events: none;
  }

  .rail-head, .m-rail-btn, .rail-toggle {
    display: flex;
    align-items: center;
    height: 48px;
    flex: none;
  }

  .rail-head { justify-content: space-between; padding-left: 16px; }
  .rail-wordmark {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    letter-spacing: -.025em;
    white-space: nowrap;
  }
  .rail-toggle, .m-rail-btn {
    border: 0;
    background: transparent;
    cursor: pointer;
    color: var(--m-ink-2);
    border-radius: 16px;
  }
  .rail-toggle { width: 48px; justify-content: center; color: var(--m-ink-3); }

  .m-rail-tabs, .m-rail-utils {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    gap: 8px;
  }
  .m-rail-utils { margin-top: auto; }
  .m-rail-btn {
    position: relative;
    padding: 0 16px;
    gap: 16px;
    font-size: var(--m-type-body);
    font-weight: 500;
    white-space: nowrap;
    transition: color 180ms ease;
  }
  .m-rail-utils .m-rail-btn { font-size: var(--m-type-meta); padding-right: 8px; }
  .m-rail-btn :global(svg) { flex: none; }
  .m-rail-btn[aria-current] { color: var(--m-primary); font-weight: 600; }
  .rail-selection {
    position: absolute;
    inset: 0 0 auto;
    height: 48px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--m-accent) 11%, transparent);
    pointer-events: none;
  }
  .rail-count, .m-rail .m-status-dot, .m-rail .m-update-dot {
    position: static;
    margin-left: auto;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }
  @media (max-height: 519px) {
    .m-rail {
      gap: 8px;
      padding-block: calc(var(--m-safe-top) + 8px) calc(var(--m-safe-bottom) + 8px);
    }
  }
  .is-compact .rail-head { justify-content: center; padding: 0; }
  .is-compact .m-rail-btn {
    flex-direction: column;
    justify-content: center;
    gap: 0;
    font-size: var(--m-type-meta);
    padding: 0;
  }
  .is-compact .m-status-dot, .is-compact .m-update-dot {
    position: absolute;
    top: 8px;
    right: 8px;
  }
  @media (hover: hover) {
    .rail-toggle:hover, .m-rail-btn:not([aria-current]):hover {
      background: color-mix(in srgb, var(--m-ink) 5%, transparent);
    }
  }
</style>

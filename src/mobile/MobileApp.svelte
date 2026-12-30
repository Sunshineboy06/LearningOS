<script lang="ts">
  import { onMount } from 'svelte';
  import type { Component } from 'svelte';
  import {
    androidBridge,
    isNativeAndroidShell,
    type IceOrbMood,
    type IceOrbScene,
    type MobileFormFactor,
    type MobileShellInfo,
    type MobileThemeMode
  } from './bridge';
  import { resolveMobileFormFactor } from './theme/motion';
  import {
    isSameMobileTarget,
    mobileTargetToHash,
    parseMobileTarget,
    type MobileTarget
  } from './bridge/mobileRouter';
  import MobileNav, { type MobileRoute } from './components/MobileNav.svelte';
  import MobileSkyBackdrop from './components/MobileSkyBackdrop.svelte';
  import BottomSheet from './components/BottomSheet.svelte';
  import PageStack from './components/PageStack.svelte';
  import MobileToast from './components/MobileToast.svelte';
  import MobileGlassScrollSlider from './components/MobileGlassScrollSlider.svelte';
  import MobileOnboarding from './components/MobileOnboarding.svelte';
  import {
    finishMobileOnboarding,
    hasCompletedMobileOnboarding,
    resetMobileOnboarding
  } from './components/mobileOnboarding';
  import { DEFAULT_UPDATE_MANIFEST_URL, runAutoUpdateCheck } from './components/mobileUpdate';
  import { startAndroidRealtimeSync } from '../lib/light';
  import type { MobileIceActivity } from './components/ice/mobileIceRuntime';

  const THEME_STORAGE_KEY = 'lo.mobile.theme.v1';
  const SKY_MOOD_KEY = 'lo.mobile.airSky.v1';

  type MobileSkyMood = 'dawn' | 'day' | 'sunset' | 'night';

  const viewModules = import.meta.glob<{ default: Component<any> }>('./views/*.svelte');
  const iceDrawerModules = import.meta.glob<{ default: Component<any> }>(
    './components/ice/MobileIceDrawerContent.svelte'
  );

  const ROUTE_TO_FILE: Record<MobileRoute, string> = {
    today: './views/MobileTodayView.svelte',
    courses: './views/MobileCoursesView.svelte',
    reading: './views/MobileReadingView.svelte',
    english: './views/MobileEnglishView.svelte',
    footprints: './views/MobileFootprintsView.svelte',
    sync: './views/MobileSyncView.svelte',
    settings: './views/MobileSettingsView.svelte'
  };

  const ROUTE_LABELS: Record<MobileRoute, string> = {
    today: '今天',
    courses: '课程',
    reading: '阅读',
    english: '英语',
    footprints: '足迹',
    sync: '电脑伴侣与同步',
    settings: '设置'
  };

  const PRIMARY_ROUTE_ORDER: readonly MobileRoute[] = ['today', 'courses', 'reading', 'english'];

  let route = $state<MobileRoute>('today');
  let navTarget = $state<MobileTarget>({ route: 'today' });
  let navDirection = $state<-1 | 0 | 1>(0);
  let historyStack = $state<MobileTarget[]>([{ route: 'today' }]);
  let immersive = $state(false);
  let viewportWidth = $state(typeof window !== 'undefined' ? window.innerWidth : 390);
  let viewportHeight = $state(typeof window !== 'undefined' ? window.innerHeight : 844);
  let themeMode = $state<MobileThemeMode>('auto');
  let resolvedTheme = $state<'light' | 'dark'>('light');
  let skyMoodOverride = $state<MobileSkyMood | null>(null);
  let shellInfo = $state<MobileShellInfo | null>(null);

  let onboardingOpen = $state(
    typeof window !== 'undefined' ? !hasCompletedMobileOnboarding() : false
  );

  let iceOpen = $state(false);
  let iceMood = $state<IceOrbMood>('idle');
  let iceContext = $state<{ prompt?: string; label?: string } | null>(null);
  let iceAnchor = $state<{ x: number; y: number } | null>(null);
  let iceSide = $state<'left' | 'right'>('right');
  let iceActivity = $state<MobileIceActivity | null>(null);
  let holdRecognition: any = null;
  let holdTranscript = '';

  const railKey = 'lo.mobile.rail.compact';
  let railCompact = $state(false);
  let pendingChanges = $state(0);
  function toggleRail() {
    railCompact = !railCompact;
    try { localStorage.setItem(railKey, railCompact ? '1' : '0'); } catch { /* Session only. */ }
  }

  let companionOnline = $state(false);
  let wordsDueCount = $state(0);
  let hasUpdate = $state(false);
  let updateChecking = false;
  let updateCheckTimer: ReturnType<typeof setTimeout> | null = null;
  let voiceHoldEnabled = $state(false);

  let loadedViews = $state<Partial<Record<MobileRoute, Component<any>>>>({});
  let mountedPrimaryRoutes = $state<MobileRoute[]>(['today']);
  let viewLoading = $state(false);
  let IceDrawerComp = $state<Component<any> | null>(null);

  const formFactor = $derived<MobileFormFactor>(resolveMobileFormFactor(viewportWidth, viewportHeight));
  const isSecondaryRoute = $derived(
    route === 'footprints' || route === 'sync' || route === 'settings'
  );
  const primaryRouteIndex = $derived(PRIMARY_ROUTE_ORDER.indexOf(route));
  const canSwipePrev = $derived(!isSecondaryRoute && primaryRouteIndex > 0);
  const canSwipeNext = $derived(
    !isSecondaryRoute && primaryRouteIndex >= 0 && primaryRouteIndex < PRIMARY_ROUTE_ORDER.length - 1
  );
  const iceScene = $derived<IceOrbScene>(
    route === 'english' ? 'english' : route === 'reading' || route === 'courses' ? 'reading' : 'base'
  );
  const activeSkyMood = $derived<MobileSkyMood>(
    skyMoodOverride ?? (resolvedTheme === 'dark' ? 'night' : autoSkyMood())
  );

  function autoSkyMood(): MobileSkyMood {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 9) return 'dawn';
    if (hour >= 17 && hour < 20) return 'sunset';
    return 'day';
  }

  function readSavedSkyMood(): MobileSkyMood | null {
    try {
      const saved = localStorage.getItem(SKY_MOOD_KEY);
      if (saved === 'dawn' || saved === 'day' || saved === 'sunset' || saved === 'night') {
        return saved;
      }
    } catch {
      // ignore
    }
    return null;
  }

  function handleSkyMoodChange(next: MobileSkyMood) {
    skyMoodOverride = next;
    try {
      localStorage.setItem(SKY_MOOD_KEY, next);
    } catch {
      // ignore
    }
  }

  function readSavedTheme(): MobileThemeMode {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  }

  function applyTheme(mode: MobileThemeMode) {
    themeMode = mode;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    const prefersDark =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const next: 'light' | 'dark' = mode === 'auto' ? (prefersDark ? 'dark' : 'light') : mode;
    resolvedTheme = next;
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', next);
    }
    androidBridge.setStatusBar(next, '');
  }

  function currentTargetFromHash(): MobileTarget {
    if (typeof window === 'undefined') return { route: 'today' };
    return parseMobileTarget(window.location.hash);
  }

  function setImmersive(next: boolean) {
    if (immersive === next) return;
    immersive = next;
    androidBridge.setImmersiveMode(next);
  }

  function applyTarget(target: MobileTarget, pushHistory = false) {
    const routeChanged = target.route !== route;
    if (routeChanged) {
      const fromIdx = PRIMARY_ROUTE_ORDER.indexOf(route);
      const toIdx = PRIMARY_ROUTE_ORDER.indexOf(target.route);
      if (fromIdx >= 0 && toIdx >= 0) {
        navDirection = toIdx > fromIdx ? 1 : -1;
      } else {
        navDirection = 0;
      }
      if (typeof window !== 'undefined') {
        const nextRoute = target.route;
        requestAnimationFrame(() => {
          if (route === nextRoute) window.scrollTo(0, 0);
        });
      }
    }
    if (pushHistory) {
      historyStack = [...historyStack.slice(-12), target];
    }
    navTarget = target;
    route = target.route;
    if (routeChanged) setImmersive(false);
    if (typeof window !== 'undefined') {
      const targetHash = mobileTargetToHash(target);
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  }

  function handleSwipeStep(delta: -1 | 1) {
    const idx = PRIMARY_ROUTE_ORDER.indexOf(route);
    if (idx < 0) return;
    const nextRoute = PRIMARY_ROUTE_ORDER[idx + delta];
    if (!nextRoute) return;
    navigate(nextRoute);
  }

  function navigate(next: string) {
    const target = parseMobileTarget(next);
    if (isSameMobileTarget(target, navTarget)) return;
    applyTarget(target, true);
  }

  function goBack() {
    if (historyStack.length > 1) {
      const nextStack = historyStack.slice(0, -1);
      historyStack = nextStack;
      applyTarget(nextStack[nextStack.length - 1] ?? { route: 'today' });
    } else {
      applyTarget({ route: 'today' });
    }
  }

  // 主空间内按安卓系统返回键回到「今天」，页内子视图（阅读器、课程详情、英语分段等）会先注册更晚的处理器。
  $effect(() => {
    if (route === 'today' || isSecondaryRoute) return;
    return androidBridge.onSystemBack(() => {
      androidBridge.haptic('snap');
      navigate('today');
      return true;
    });
  });

  function openIce(ctx?: { prompt?: string; label?: string }, anchor?: { x: number; y: number }) {
    iceContext = ctx ? { prompt: ctx.prompt, label: ctx.label } : null;
    iceAnchor =
      anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)
        ? { x: anchor.x, y: anchor.y }
        : null;
    iceSide =
      iceAnchor && typeof window !== 'undefined' && iceAnchor.x < window.innerWidth / 2
        ? 'left'
        : 'right';
    iceOpen = true;
    loadIceDrawer();
  }

  function handleActivityChange(next: MobileIceActivity | null) {
    iceActivity = next;
  }

  function closeOnboarding(next?: 'sync') {
    finishMobileOnboarding();
    onboardingOpen = false;
    if (next === 'sync') navigate('sync');
    scheduleAutoUpdateCheck(400);
  }

  function replayOnboarding() {
    if (updateCheckTimer != null) {
      clearTimeout(updateCheckTimer);
      updateCheckTimer = null;
    }
    resetMobileOnboarding();
    onboardingOpen = true;
  }

  function scheduleAutoUpdateCheck(delayMs = 1500) {
    if (updateCheckTimer != null) clearTimeout(updateCheckTimer);
    updateCheckTimer = setTimeout(() => {
      updateCheckTimer = null;
      void checkForAppUpdate();
    }, delayMs);
  }

  async function checkForAppUpdate() {
    if (updateChecking) return;
    updateChecking = true;
    try {
      const info = shellInfo ?? (await androidBridge.getShellInfo().catch(() => null));
      if (!info?.isNativeAndroid) return;
      let companion: { manifestUrl: string; headers: Record<string, string> } | null = null;
      try {
        const { getCompanionConfig } = await import('../lib');
        const cfg = getCompanionConfig();
        const base = (cfg?.activeEndpoint?.url || cfg?.endpoints?.[0]?.url || '').replace(/\/+$/, '');
        if (base && cfg) {
          companion = {
            manifestUrl: `${base}/api/v1/companion/android-bundle/manifest.json`,
            headers: {
              Authorization: `Bearer ${cfg.deviceToken}`,
              'X-LO-Device-Id': cfg.deviceId
            }
          };
        }
      } catch {
        // 未配对或读取伴侣配置失败时走公网通道
      }
      const outcome = await runAutoUpdateCheck({
        isNativeAndroid: true,
        companion,
        publicManifestUrl: DEFAULT_UPDATE_MANIFEST_URL,
        check: (manifestUrl, headers) => androidBridge.checkBundleUpdate(manifestUrl, headers),
        notify: (title, body, tag) => androidBridge.notify(title, body, tag)
      });
      if (outcome.result && !outcome.result.error) hasUpdate = outcome.hasUpdate;
    } catch {
      // 更新检查失败不影响启动与学习
    } finally {
      updateChecking = false;
    }
  }

  function handleIceVoiceHoldStart() {
    if (!voiceHoldEnabled) return;
    iceMood = 'listen';
    holdTranscript = '';
    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;
    if (!SpeechRec) return;
    try {
      const rec = new SpeechRec();
      rec.lang = 'zh-CN';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event: any) => {
        let text = '';
        for (let i = 0; i < event.results.length; i += 1) {
          text += event.results[i][0]?.transcript ?? '';
        }
        holdTranscript = text.trim();
      };
      rec.onerror = () => {};
      holdRecognition = rec;
      rec.start();
    } catch {
      holdRecognition = null;
    }
  }

  function handleIceVoiceHoldEnd(cancelled: boolean, anchor?: { x: number; y: number }) {
    if (holdRecognition) {
      try {
        holdRecognition.stop();
      } catch {
        // ignore
      }
      holdRecognition = null;
    }
    iceMood = 'idle';
    if (cancelled) {
      holdTranscript = '';
      return;
    }
    const spoken = holdTranscript.trim();
    holdTranscript = '';
    if (spoken) {
      openIce({ label: '语音提问', prompt: spoken }, anchor);
    } else {
      openIce({ label: 'Ice 伴学' }, anchor);
    }
  }

  async function loadIceDrawer() {
    if (!IceDrawerComp) {
      const loader = iceDrawerModules['./components/ice/MobileIceDrawerContent.svelte'];
      if (loader) {
        try {
          const mod = await loader();
          IceDrawerComp = mod.default;
        } catch {
          // fallback handled inline
        }
      }
    }
  }

  $effect(() => {
    const currentRoute = route;
    if (loadedViews[currentRoute]) {
      viewLoading = false;
      return;
    }
    const file = ROUTE_TO_FILE[currentRoute];
    const loader = viewModules[file];
    if (!loader) {
      viewLoading = false;
      return;
    }
    let cancelled = false;
    viewLoading = true;
    loader()
      .then((mod) => {
        if (cancelled) return;
        loadedViews = { ...loadedViews, [currentRoute]: mod.default };
        viewLoading = false;
      })
      .catch(() => {
        if (!cancelled) viewLoading = false;
      });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    if (PRIMARY_ROUTE_ORDER.includes(route) && !mountedPrimaryRoutes.includes(route)) {
      mountedPrimaryRoutes = [...mountedPrimaryRoutes, route];
    }
  });

  onMount(() => {
    const speechWindow = window as any;
    // Android WebView 暴露 SpeechRecognition 构造器但实际无法识别；原生壳禁用长按假录音。
    voiceHoldEnabled =
      !isNativeAndroidShell() &&
      Boolean(speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition);
    skyMoodOverride = readSavedSkyMood();
    applyTheme(readSavedTheme());
    applyTarget(currentTargetFromHash());

    const onResize = () => {
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
      const ff = resolveMobileFormFactor(viewportWidth, viewportHeight);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.mobileForm = ff;
      }
      androidBridge.setOrientationLock(ff === 'phone' ? 'portrait' : 'auto');
    };
    onResize();
    window.addEventListener('resize', onResize);

    const onHashChange = () => {
      applyTarget(currentTargetFromHash());
    };
    window.addEventListener('hashchange', onHashChange);

    const onThemeEvent = (e: Event) => {
      const mode = (e as CustomEvent<MobileThemeMode>).detail;
      if (mode === 'light' || mode === 'dark' || mode === 'auto') applyTheme(mode);
    };
    window.addEventListener('lo:mobile-theme', onThemeEvent);

    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMediaChange = () => {
      if (themeMode === 'auto') applyTheme('auto');
    };
    media?.addEventListener?.('change', onMediaChange);

    void androidBridge.getShellInfo().then((info) => {
      shellInfo = info;
      if (typeof document !== 'undefined' && info.safeArea) {
        const s = document.documentElement.style;
        if (info.safeArea.top > 0) s.setProperty('--m-safe-top', `${info.safeArea.top}px`);
        if (info.safeArea.bottom > 0) s.setProperty('--m-safe-bottom', `${info.safeArea.bottom}px`);
        if (info.safeArea.left > 0) s.setProperty('--m-safe-left', `${info.safeArea.left}px`);
        if (info.safeArea.right > 0) s.setProperty('--m-safe-right', `${info.safeArea.right}px`);
      }
    });
    void androidBridge.markAppReady();

    const onVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      if (onboardingOpen) return;
      void checkForAppUpdate();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    if (!onboardingOpen) scheduleAutoUpdateCheck();

    try { railCompact = localStorage.getItem(railKey) === '1'; } catch { /* Default expanded. */ }
    let unsubscribeSync: (() => void) | undefined;
    let stopRealtimeSync: (() => void) | undefined;
    let disposed = false;
    // One-time background self-check for PDFs imported on this device with older block extraction.
    const pdfReblockTimer = setTimeout(() => {
      if (disposed) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void import('../lib')
        .then(({ runPdfBlockSelfCheck }) => runPdfBlockSelfCheck({ limit: 1 }))
        .catch(() => {});
    }, 6000);
    void startAndroidRealtimeSync()
      .then((stop) => {
        if (disposed) stop();
        else {
          stopRealtimeSync = stop;
          return import('../lib').then(({ onAndroidRealtimeSyncState }) => {
            if (disposed) return;
            unsubscribeSync = onAndroidRealtimeSyncState((state) => {
              pendingChanges = state.pendingChanges;
              companionOnline = state.enabled && state.status !== 'offline' && state.status !== 'error'
                && (state.running || state.lastSyncAt != null);
            });
          });
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      clearTimeout(pdfReblockTimer);
      unsubscribeSync?.();
      stopRealtimeSync?.();
      if (updateCheckTimer != null) {
        clearTimeout(updateCheckTimer);
        updateCheckTimer = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      window.removeEventListener('resize', onResize);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('lo:mobile-theme', onThemeEvent);
      media?.removeEventListener?.('change', onMediaChange);
    };
  });
</script>

{#snippet routeView(target: MobileRoute, viewComp: Component<any>)}
  {@const View = viewComp}
  <div
    class="m-route-view"
    class:is-active={route === target}
    data-route-view={target}
    aria-hidden={route !== target}
  >
    <View
      {formFactor}
      {shellInfo}
      {themeMode}
      {immersive}
      active={route === target}
      skyMood={activeSkyMood}
      onSkyMoodChange={handleSkyMoodChange}
      initialArticleId={navTarget.openArticleId ?? null}
      openArticleId={navTarget.openArticleId ?? null}
      initialSpaceId={navTarget.openSpaceId ?? null}
      openSpaceId={navTarget.openSpaceId ?? null}
      initialEnglishSegment={navTarget.englishSegment ?? null}
      initialCoachSessionId={navTarget.openCoachSessionId ?? null}
      initialExamId={navTarget.highlightExamId ?? null}
      onImmersiveChange={setImmersive}
      onThemeChange={applyTheme}
      onNavigate={navigate}
      onOpenIce={openIce}
      onActivityChange={handleActivityChange}
      onWordsDueChange={(n: number) => (wordsDueCount = n)}
      onUpdateAvailable={(avail: boolean) => (hasUpdate = avail)}
      onReplayOnboarding={replayOnboarding}
    />
  </div>
{/snippet}

<div
  class="m-shell"
  class:rail-compact={railCompact && formFactor === 'tablet-landscape'}
  data-form={formFactor}
  data-theme-resolved={resolvedTheme}
>
  <MobileSkyBackdrop {route} theme={resolvedTheme} skyMood={activeSkyMood} />
  <MobileToast />
  <MobileGlassScrollSlider routeKey={route} />

  <MobileNav
    {formFactor}
    {route}
    {immersive}
    {railCompact}
    onToggleRail={toggleRail}
    {pendingChanges}
    {companionOnline}
    {wordsDueCount}
    {hasUpdate}
    {iceOpen}
    {iceMood}
    {voiceHoldEnabled}
    onNavigate={(r) => navigate(r)}
    onIceTap={(anchor) => openIce(undefined, anchor)}
    onIceVoiceStart={handleIceVoiceHoldStart}
    onIceVoiceEnd={handleIceVoiceHoldEnd}
  />

  <main class="m-main" class:is-rail={formFactor === 'tablet-landscape'}>
    <PageStack
      routeKey={route}
      isSecondary={isSecondaryRoute}
      direction={navDirection}
      {canSwipePrev}
      {canSwipeNext}
      swipeEnabled={!immersive && !iceOpen}
      onSwipeStep={handleSwipeStep}
      onBack={goBack}
    >
      {#each mountedPrimaryRoutes as r (r)}
        {#if loadedViews[r]}
          {@const Comp = loadedViews[r]!}
          {@render routeView(r, Comp)}
        {/if}
      {/each}
      {#if isSecondaryRoute}
        {#if loadedViews[route]}
          {@const SecondaryComp = loadedViews[route]!}
          {@render routeView(route, SecondaryComp)}
        {:else if viewLoading}
          <div class="m-page m-placeholder">
            <div class="m-skeleton-line w60"></div>
            <div class="m-skeleton-card"></div>
            <div class="m-skeleton-card sm"></div>
          </div>
        {:else}
          <div class="m-page m-placeholder">
            <section class="m-card m-empty-card">
              <h2>{ROUTE_LABELS[route]}</h2>
              <p>视图模块装配中，轻点下方 Ice 灵动球可立即呼出伴学抽屉。</p>
            </section>
          </div>
        {/if}
      {/if}
    </PageStack>
  </main>

  <BottomSheet
    bind:open={iceOpen}
    {formFactor}
    title={iceContext?.label ? `Ice · ${iceContext.label}` : 'Ice · 个人管家'}
    initialSnap="half"
    openHaptic="none"
    fillBody
    sideAnchor={iceSide}
    anchor={iceAnchor}
    onClose={() => {
      iceMood = 'idle';
    }}
  >
    {#if IceDrawerComp}
      <IceDrawerComp
        fill
        scene={iceScene}
        contextRef={iceContext?.label ? { label: iceContext.label, detail: iceContext.prompt } : null}
        activity={iceActivity}
        onDismissContext={() => (iceContext = null)}
        onMoodChange={(m: IceOrbMood) => (iceMood = m)}
        onOpenSettings={() => {
          iceOpen = false;
          navigate('settings');
        }}
      />
    {:else}
      <div class="m-ice-fallback">
        <p class="m-ice-hi">
          {#if voiceHoldEnabled}
            你好，我是 Ice。有什么卡住的地方直接问我，或者长按底部圆球语音提问。
          {:else}
            你好，我是 Ice。有什么卡住的地方直接问我，轻点圆球即可打开对话框。
          {/if}
        </p>
        {#if iceContext?.prompt}
          <div class="m-card m-ice-quote">{iceContext.prompt}</div>
        {/if}
      </div>
    {/if}
  </BottomSheet>

  {#if onboardingOpen}
    <MobileOnboarding onDone={closeOnboarding} />
  {/if}
</div>

<style>
  .m-shell {
    position: relative;
    width: 100%;
    max-width: 100%;
    overflow-x: clip;
    min-height: 100dvh;
    background: var(--m-bg-canvas);
  }

  .m-shell.rail-compact { --m-rail-w: 88px; }

  .m-main {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 100%;
    min-height: 100dvh;
    padding-top: calc(var(--m-topbar-h) + var(--m-safe-top) + 8px);
    padding-bottom: calc(var(--m-bottomnav-h) + var(--m-safe-bottom) + 48px);
  }

  .m-main.is-rail {
    padding-top: calc(var(--m-safe-top) + 16px);
    padding-bottom: calc(var(--m-safe-bottom) + 32px);
    padding-left: calc(var(--m-rail-w) + var(--m-safe-left));
    padding-right: var(--m-safe-right);
  }

  .m-placeholder {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-route-view {
    display: none;
  }

  .m-route-view.is-active {
    display: block;
  }

  .m-empty-card {
    padding: var(--card-inset);
  }

  .m-empty-card h2 {
    margin: 0 0 8px;
    font-size: var(--m-type-title);
    color: var(--m-primary);
  }

  .m-empty-card p {
    margin: 0;
    color: var(--m-ink-2);
    font-size: var(--m-type-body);
  }

  .m-skeleton-line {
    height: 22px;
    border-radius: 8px;
    background: var(--m-surface-muted);
  }

  .m-skeleton-line.w60 {
    width: 55%;
  }

  .m-skeleton-card {
    height: 124px;
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
    border: var(--m-hairline) solid var(--m-rule);
  }

  .m-skeleton-card.sm {
    height: 76px;
  }

  .m-ice-fallback {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-ice-hi {
    margin: 0;
    color: var(--m-ink);
    font-family: var(--m-font-talk);
    font-size: var(--m-type-body);
    line-height: 1.65;
  }

  .m-ice-quote {
    padding: var(--card-inset);
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
  }
</style>

<script lang="ts">
  import {
    applyAndroidRootAttributes,
    isAndroidShellActive,
    resolveAndroidFormFactor,
    type AndroidFormFactor
  } from './android/platform';
  import AndroidShellNav from './components/android/AndroidShellNav.svelte';

  const androidShell = isAndroidShellActive();
  const initialAndroidFormFactor: AndroidFormFactor =
    typeof window !== 'undefined' ? resolveAndroidFormFactor(window.innerWidth) : 'phone';
  let androidFormFactor = $state<AndroidFormFactor>(initialAndroidFormFactor);
  let androidRailExpanded = $state(false);
  if (typeof document !== 'undefined') {
    applyAndroidRootAttributes(androidShell, initialAndroidFormFactor);
  }
  $effect(() => {
    applyAndroidRootAttributes(androidShell, androidFormFactor);
    if (!androidShell || typeof window === 'undefined') return;
    const onResize = () => {
      androidFormFactor = resolveAndroidFormFactor(window.innerWidth);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  });

  $effect(() => {
    if (androidShell) {
      let disposed = false;
      let stopSync: (() => void) | undefined;
      void import('./lib/light').then((m) => m.startAndroidRealtimeSync()).then((stop) => {
        if (disposed) stop();
        else stopSync = stop;
      }).catch(() => {});
      return () => {
        disposed = true;
        stopSync?.();
      };
    }
    let disposed = false;
    let stop: (() => void) | undefined;
    let stopTaskRunner: (() => void) | undefined;
    void import('./components/ice/sceneVoice').then(m => {
      if (!disposed) stop = m.listenForScenes();
    }).catch(() => {});
    void import('./lib/light').then(m => m.startCompanionTaskRunner()).then(stopFn => {
      if (disposed) stopFn();
      else stopTaskRunner = stopFn;
    }).catch(() => {});
    return () => { disposed = true; stop?.(); stopTaskRunner?.(); };
  });
  import { flushSync, untrack } from 'svelte';
  import {
    dueCount,
    dueFlashcardCount,
    ensureSampleArticle,
    getCurrentUser,
    gatewayNames,
    getSyncStatus,
    onAccountChanged,
    onFlashcardsChanged,
    onNotificationsChanged,
    onPlannerChanged,
    onProvidersChanged,
    onSpacesChanged,
    onStatsChanged,
    onSyncStatus,
    onTrashChanged,
    onWordsChanged,
    recordPageView,
    refreshNotifications,
    saveSectionRoute,
    unreadNotificationCount,
    isDesktopShell,
    onDesktopOpenCompanion,
    checkDesktopUpdate,
    installDesktopUpdate,
    syncHfutAi4sHelper,
    type AccountUser,
    type DesktopUpdate,
    type SyncStatus
  } from './lib/light';
  let paletteModule = $state<Promise<typeof import('./components/CommandPalette.svelte')>>();
  let onboardingModule = $state<Promise<typeof import('./components/onboarding/Onboarding.svelte')>>();
  let onboardingMode = $state<'new' | 'returning'>('new');
  let whatsNewModule = $state<Promise<typeof import('./components/UpdateNotes.svelte')>>();
  let tourModule = $state<Promise<typeof import('./components/HowTo.svelte')>>();
  let autoTour = $state<{ id: TourId } | null>(null);
  import { APP_VERSION, WHATS_NEW_KEY } from './components/settings/releaseNotes';
  import { markTourSeen } from './components/tour/tour-state';
  import { TOUR_OPEN_EVENT, type TourOpenDetail } from './components/tour/tour-events';
  import type { Feature as TourId } from './components/tour/tours';
  function markWhatsNewSeen() {
    try {
      localStorage.setItem(WHATS_NEW_KEY, APP_VERSION);
    } catch {
      // Storage unavailable: the notes may show again, which is harmless.
    }
  }
  function ensureTourModule() {
    if (!tourModule) tourModule = import('./components/HowTo.svelte');
    return tourModule;
  }
  function openTour(id: TourId) {
    if (autoTour) return;
    void ensureTourModule();
    autoTour = { id };
  }
  function finishTour() {
    if (!autoTour) return;
    markTourSeen(autoTour.id);
    autoTour = null;
  }
  function closeWhatsNew() {
    markWhatsNewSeen();
    whatsNewModule = undefined;
  }
  $effect(() => {
    if (paletteOpen && !paletteModule) paletteModule = import('./components/CommandPalette.svelte');
  });
  import DesktopTitlebar from './components/DesktopTitlebar.svelte';
  import HydrationBanner from './components/HydrationBanner.svelte';
  import { readOnboarding, resolveOnboardingOffer } from './components/onboarding/onboarding';
  import { publishScene, sceneForPage } from './components/ice/desk/sceneSkin';
  import { getUiSkin, isAtlasSkinAvailable, onUiSkinChanged } from './components/skin';
  import { waitForAirIntroDone } from './components/airIntro';
  import { COMPANION_SHORTCUT_LABEL, isCompanionShortcut, openCompanion, toggleCompanion } from './components/companionHotkey';

  // Desktop shell (Tauri): the window has no native frame, so we draw a title bar and reserve
  // its height for everything anchored to the top of the viewport via --titlebar-h.
  const desktopShell = isDesktopShell();
  if (desktopShell) document.documentElement.style.setProperty('--titlebar-h', '24px');
  // E1: below 900px the sidebar gives way to floating glass: a logo ball, a tool pill and a glass
  // scroll thumb. The breakpoint matches the @media (max-width: 900px) rules below.
  const COMPACT_QUERY = '(max-width: 900px)';
  let compact = $state(typeof matchMedia !== 'undefined' && matchMedia(COMPACT_QUERY).matches);
  $effect(() => {
    const mq = matchMedia(COMPACT_QUERY);
    const sync = () => (compact = mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  });
  const LOGO_BALL_GLASS: LiquidOptions = { bezel: 14, refraction: 26, dispersion: 0.08, blur: 1.5, elastic: true };
  const TOOL_PILL_GLASS: LiquidOptions = { bezel: 16, refraction: 22, blur: 2 };
  function openMoreSheet() {
    moreDialog.showModal();
    // Focus the card itself, not its close button, so no focus ring greets a mouse click.
    moreDialog.focus();
  }
  $effect(() => {
    if (!desktopShell) return;
    // Global Ctrl+Shift+J summons the window; always open (never close) the companion.
    return onDesktopOpenCompanion(() => {
      if (!openCompanion()) showCompanionHint();
    });
  });
  import { formatRelativeTime } from './components/format';
  import {
    canReturnToSource,
    currentNavEntry,
    currentSourceHash,
    hasSavedCurrentScroll,
    initNavigation,
    isFlashcardReturnSource,
    normalizeHashTarget,
    readCurrentScroll,
    readRouteScroll,
    rememberRouteScroll,
    replaceCurrentHash,
    requestEnglishCoachHandoff,
    saveCurrentScroll,
    syncNavigation,
    type FootprintsTab,
    type SettingsFocus
  } from './components/navigation';
  import IceEntry from './components/ice/host/IceEntry.svelte';
  import type IceHostComponent from './components/ice/host/IceHost.svelte';
  // IceHost / IceDeskBridge pull the Ice runtime, chat store and desk bridge, and FileDropSaver
  // pulls the import pipeline; load them after the first paint so the home screen does not
  // download, parse or execute them up front.
  let IceHost = $state<typeof IceHostComponent | null>(null);
  let IceDeskBridge = $state<typeof import('./components/ice/desk/IceDeskBridge.svelte').default | null>(null);
  let FileDropSaver = $state<typeof import('./components/FileDropSaver.svelte').default | null>(null);
  let iceHost = $state<ReturnType<typeof IceHostComponent>>();
  if (typeof window !== 'undefined') {
    const loadDeferred = () => {
      if (!androidShell) {
        void import('./components/ice/desk/IceDeskBridge.svelte')
          .then((module) => { IceDeskBridge = module.default; })
          .catch(() => {});
      }
      void import('./components/ice/host/IceHost.svelte')
        .then((module) => { IceHost = module.default; })
        .catch(() => {});
      void import('./components/FileDropSaver.svelte')
        .then((module) => { FileDropSaver = module.default; })
        .catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(loadDeferred, { timeout: 800 });
    else setTimeout(loadDeferred, 60);
  }
  import type { ResolvedIceNavigation } from './components/ice/host/effectQueue';
  import {
    appRouteSection,
    appRouteToHash,
    canonicalAppHash,
    isMainAppRoute,
    parseAppHash,
    readerSourceLabel,
    routeToAppPathOnly,
    titleForAppRoute,
    type AppRoute,
    type AppSectionKey,
    type ReadingRouteTab
  } from './components/ice/host/routes';
  import {
    clearEnglishCoachHandoff,
    writeEnglishCoachHandoff,
    type EnglishCoachHandoff
  } from './components/english/coach/handoff';
  import { waitForEnglishCoachWorkspace } from './components/ice/host/coachHandoff';
  import {
    closeReaderTab,
    loadReaderTabs,
    openReaderTab,
    saveReaderTabs,
    updateReaderTab,
    type ReaderTab
  } from './components/reader/readerTabs';
  import Icon, { type IconName } from './components/Icon.svelte';
  import AnimatedBackground from './components/motion/AnimatedBackground.svelte';
  import SegmentedTabs from './components/motion/SegmentedTabs.svelte';
  import PageLoading from './components/motion/PageLoading.svelte';
  import { observeReducedMotion, prefersReducedMotion } from './components/motion/motionPref';
  import { playKineticPageIn } from './components/motion/pageMotion';
  import { MOTION_SPRING_PRESETS, createMotionSpring } from './components/motion/spring';
  import type { LiquidOptions } from './components/glass/liquid';
  import { applyUpdate, offline } from './components/offline.svelte';
  import SolarJourneyBackdrop, { type SolarPhase } from './components/SolarJourneyBackdrop.svelte';
  import TodayView from './views/TodayView.svelte';

  type SectionKey = AppSectionKey;
  type LazyRouteName = Exclude<AppRoute['name'], 'today'>;

  const rawInitialHash =
    typeof window !== 'undefined' && window.location.hash ? window.location.hash : '#/';
  const initialNavEntry = initNavigation(rawInitialHash);
  const initialCanonicalHash = canonicalAppHash(rawInitialHash);
  if (initialCanonicalHash !== rawInitialHash) replaceCurrentHash(initialCanonicalHash);
  const initialRoute = parseAppHash(initialCanonicalHash);

  let route = $state<AppRoute>(initialRoute);
  let navFromHash = $state<string | null>(initialNavEntry.from ?? null);
  // Only the history entry whose route is actually on screen may persist window scroll; during a
  // lazy view load the URL entry already changed while the previous view is still visible.
  let displayedEntryKey: string | null = initialNavEntry.key;

  function readerSource(source: AppRoute) {
    const label = readerSourceLabel(source);
    return label
      ? { label, hash: appRouteToHash(source) }
      : { label: '阅读', hash: '/reading' };
  }

  // The reader talks about the entry it came from; direct links keep reading fallback behavior.
  let readerOrigin = $state(
    initialRoute.name === 'read' && initialNavEntry.from
      ? readerSource(parseAppHash(initialNavEntry.from))
      : { label: '阅读', hash: '/reading' }
  );
  let directReader = $state(initialRoute.name === 'read' && !initialNavEntry.from);
  const initialReaderOrigin = initialRoute.name === 'read' && initialNavEntry.from
    ? readerSource(parseAppHash(initialNavEntry.from))
    : { label: '阅读', hash: '/reading' };
  const initialReaderTabs = (() => {
    const stored = loadReaderTabs();
    if (initialRoute.name !== 'read') return stored;
    return openReaderTab(stored, {
      id: initialRoute.id,
      ...(initialRoute.page ? { page: initialRoute.page } : {}),
      origin: initialReaderOrigin,
      direct: !initialNavEntry.from
    });
  })();
  let readerTabs = $state<ReaderTab[]>(initialReaderTabs);
  let activeReaderTabId = $state(initialRoute.name === 'read' ? initialRoute.id : '');
  let readerTabSwitchingId = '';
  if (initialRoute.name === 'read') saveReaderTabs(initialReaderTabs);
  let aiSetupOpen = $state(false);
  let privacyBackHash = $state('/settings');
  let wordsDueTotal = $state(0);
  let deskPetHidden = $state(false);
  let showIceEntry = $derived(route.name !== 'english' && (!desktopShell || deskPetHidden));
  $effect(() => {
    if (!desktopShell) return;
    let disposed = false;
    let received = false;
    let stop: (() => void) | undefined;
    void import('./components/ice/desk/deskTauri').then(({ getIceDeskState, listenDeskState }) => {
      if (disposed) return;
      void listenDeskState(state => {
        received = true;
        if (!disposed) deskPetHidden = state.hidden;
      }).then(unlisten => {
        if (disposed) unlisten();
        else stop = unlisten;
      }).catch(() => { if (!disposed) deskPetHidden = true; });
      void getIceDeskState().then(state => {
        if (!disposed && !received) deskPetHidden = state.hidden;
      }).catch(() => { if (!disposed && !received) deskPetHidden = true; });
    }).catch(() => { if (!disposed) deskPetHidden = true; });
    return () => { disposed = true; stop?.(); };
  });

  let cardsDueTotal = $state(0);
  let unreadAlerts = $state(0);
  let settingsFocus = $state<SettingsFocus | null>(
    initialRoute.name === 'settings' ? (initialRoute.focus ?? null) : null
  );
  let paletteOpen = $state(false);
  // L2: the reader's focus mode tells the desktop shell to tuck away its titlebar.
  let readerFocusMode = $state(false);
  let companionHint = $state(false);
  let companionHintTimer: ReturnType<typeof setTimeout> | undefined;
  let gatewayCheckinToast = $state('');
  let gatewayCheckinToastTimer: ReturnType<typeof setTimeout> | undefined;
  let uiZoomHud = $state<number | null>(null);
  let uiZoomHudTimer: ReturnType<typeof setTimeout> | undefined;
  let contextCompressedToast = $state('');
  let contextCompressedToastTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const onCompressed = () => {
      contextCompressedToast = '对话较长，已将较早内容自动压缩为摘要，后续回答会继续参考';
      clearTimeout(contextCompressedToastTimer);
      contextCompressedToastTimer = setTimeout(() => (contextCompressedToast = ''), 5000);
    };
    window.addEventListener('lo:chat-context-compressed', onCompressed);
    return () => {
      window.removeEventListener('lo:chat-context-compressed', onCompressed);
      clearTimeout(contextCompressedToastTimer);
    };
  });
  $effect(() => {
    const onZoom = (event: Event) => {
      const scale = (event as CustomEvent).detail?.scale;
      if (typeof scale !== 'number' || !Number.isFinite(scale)) return;
      uiZoomHud = Math.round(scale * 100);
      clearTimeout(uiZoomHudTimer);
      uiZoomHudTimer = setTimeout(() => (uiZoomHud = null), 1100);
    };
    window.addEventListener('lo:ui-zoom', onZoom);
    return () => {
      window.removeEventListener('lo:ui-zoom', onZoom);
      clearTimeout(uiZoomHudTimer);
    };
  });
  $effect(() => {
    const onCheckin = (event: Event) => {
      const results = (event as CustomEvent).detail as
        | Array<{ provider: string; ok: boolean; already?: boolean; points?: number }>
        | undefined;
      if (!Array.isArray(results)) return;
      const fresh = results.filter((r) => r.ok && !r.already);
      if (fresh.length === 0) return;
      const points = fresh.reduce((sum, r) => sum + Math.max(0, r.points ?? 0), 0);
      const names = fresh
        .map((r) => gatewayNames[r.provider as keyof typeof gatewayNames] ?? r.provider)
        .join('、');
      gatewayCheckinToast = `每日自动签到：${names} 已领取${points > 0 ? ` ${points} 积分` : '今日积分'}`;
      clearTimeout(gatewayCheckinToastTimer);
      gatewayCheckinToastTimer = setTimeout(() => (gatewayCheckinToast = ''), 6000);
    };
    window.addEventListener('lo:gateway-checkin', onCheckin);
    return () => {
      window.removeEventListener('lo:gateway-checkin', onCheckin);
      clearTimeout(gatewayCheckinToastTimer);
    };
  });
  function showCompanionHint() {
    companionHint = true;
    clearTimeout(companionHintTimer);
    companionHintTimer = setTimeout(() => (companionHint = false), 3200);
  }
  let moreDialog: HTMLDialogElement;

  // Round 3: desktop auto-update prompt (bottom-right liquid glass bar, collapsible, remembered).
  const UPDATE_CHECK_KEY = 'lo.updateCheck';
  const UPDATE_COLLAPSE_KEY = 'lo.updatePromptCollapsed';
  let pendingUpdate = $state<DesktopUpdate | null>(null);
  let updateDismissedThisRun = $state(false);
  let updatePromptCollapsed = $state(readUpdateCollapsed());
  let updateNotesOpen = $state(false);
  let updateStage = $state<'idle' | 'downloading' | 'confirm' | 'installing' | 'error'>('idle');
  let updateProgressDone = $state(0);
  let updateProgressTotal = $state(0);
  let updateError = $state('');
  let updateConfirmDialog = $state<HTMLDialogElement>();
  let updateConfirmResolve: (() => void) | null = null;
  let updateConfirmReject: ((err: Error) => void) | null = null;
  let autoUpdateCheckStarted = false;

  // Keep liquid.ts out of the first-load bundle: the action is created only when the update
  // prompt (a desktop-only, post-check element) mounts.
  function lazyLiquid(node: HTMLElement, options: LiquidOptions = {}) {
    let current = options;
    let instance: { update?: (next: LiquidOptions) => void; destroy?: () => void } | null = null;
    let destroyed = false;
    void import('./components/glass/liquid').then(({ liquid }) => {
      if (destroyed) return;
      instance = liquid(node, current);
    });
    return {
      update(next: LiquidOptions) {
        current = next;
        instance?.update?.(next);
      },
      destroy() {
        destroyed = true;
        instance?.destroy?.();
      }
    };
  }

  function readUpdateCollapsed(): boolean {
    try {
      return localStorage.getItem(UPDATE_COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function rememberUpdateCollapsed(collapsed: boolean) {
    updatePromptCollapsed = collapsed;
    try {
      localStorage.setItem(UPDATE_COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore storage failures
    }
  }

  function showDesktopUpdate(update: DesktopUpdate) {
    pendingUpdate = update;
    updateDismissedThisRun = false;
    updatePromptCollapsed = readUpdateCollapsed();
    updateNotesOpen = false;
    updateStage = 'idle';
    updateError = '';
  }

  function dismissDesktopUpdateForRun() {
    updateDismissedThisRun = true;
    updateStage = 'idle';
    updateNotesOpen = false;
  }

  function updatePercent(): number {
    if (updateProgressTotal <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((updateProgressDone / updateProgressTotal) * 100)));
  }

  function isUpdateVerificationError(message: string): boolean {
    return /signature|minisign|verif|base64|decode|encoding|trusted comment|public key|signed|invalid/i.test(message);
  }

  async function beginDesktopUpdate() {
    if (!pendingUpdate) return;
    if (updateStage === 'downloading' || updateStage === 'confirm' || updateStage === 'installing') return;
    const update = pendingUpdate;
    updateStage = 'downloading';
    updateProgressDone = 0;
    updateProgressTotal = 0;
    updateError = '';
    try {
      await installDesktopUpdate(update, async (done, total) => {
        updateProgressDone = done;
        updateProgressTotal = total;
        if (total > 0 && done >= total) {
          // Download finished and signature verified; wait for the user's confirmation.
          updateStage = 'confirm';
          await new Promise<void>((resolve, reject) => {
            updateConfirmResolve = resolve;
            updateConfirmReject = reject;
          });
          updateStage = 'installing';
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'update-cancelled') {
        updateStage = 'idle';
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      updateStage = 'error';
      if (message === 'update-prepare-failed') {
        updateError = '未能停止本地服务，更新未开始，请重试';
      } else if (message === 'update-install-failed') {
        updateError = '更新安装失败，请重新打开 Learning OS 后重试';
      } else if (isUpdateVerificationError(message)) {
        updateError = '更新文件校验失败，已拒绝安装';
      } else {
        updateError = '更新下载失败，请稍后重试';
      }
    }
  }

  function confirmDesktopInstall() {
    const resolve = updateConfirmResolve;
    updateConfirmResolve = null;
    updateConfirmReject = null;
    resolve?.();
  }

  function cancelDesktopInstall() {
    const reject = updateConfirmReject;
    updateConfirmResolve = null;
    updateConfirmReject = null;
    reject?.(new Error('update-cancelled'));
  }

  // Show the confirmation modal as soon as download + signature verification succeed; it closes
  // again once the user confirms (stage 'installing'), defers, or dismisses with Esc.
  $effect(() => {
    const dialog = updateConfirmDialog;
    if (!dialog) return;
    if (updateStage === 'confirm') {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  });

  // Startup check: 10 seconds after launch, only on the desktop app and only when enabled.
  $effect(() => {
    if (autoUpdateCheckStarted || !desktopShell) return;
    autoUpdateCheckStarted = true;
    let setting: string | null = null;
    try {
      setting = localStorage.getItem(UPDATE_CHECK_KEY);
    } catch {
      // ignore storage failures
    }
    if (setting === 'off') return;
    const timer = setTimeout(() => {
      void checkDesktopUpdate()
        .then((update) => {
          if (update && !updateDismissedThisRun) showDesktopUpdate(update);
        })
        .catch(() => {
          // Automatic checks stay quiet on every failure.
        });
    }, 10_000);
    return () => clearTimeout(timer);
  });

  // A manual "检查更新" from Settings can surface the prompt immediately (even after 稍后).
  $effect(() => {
    if (!desktopShell) return;
    const onFound = (event: Event) => {
      const detail = (event as CustomEvent<{ update?: DesktopUpdate }>).detail;
      if (detail?.update) showDesktopUpdate(detail.update);
    };
    window.addEventListener('lo:desktop-update-found', onFound);
    return () => window.removeEventListener('lo:desktop-update-found', onFound);
  });

  // Local HFUT AI4S helper discovery: desktop-only, async after first paint, silent when
  // absent. Focus checks are throttled inside syncHfutAi4sHelper (15s).
  $effect(() => {
    if (!desktopShell) return;
    const startupTimer = setTimeout(() => {
      void syncHfutAi4sHelper();
    }, 800);
    const onFocus = () => {
      void syncHfutAi4sHelper();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearTimeout(startupTimer);
      window.removeEventListener('focus', onFocus);
    };
  });

  let accountUser = $state<AccountUser | null>(null);
  let syncStatus = $state<SyncStatus>(getSyncStatus());
  let syncTickMs = $state(Date.now());
  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  const cmdShortcutLabel = isMac ? '⌘K' : 'Ctrl K';

  let petScene = $derived(sceneForPage(route));
  $effect(() => {
    if (desktopShell) return publishScene(petScene);
  });

  let currentSection = $derived(appRouteSection(route, readerOrigin.hash));
  let isAirHome = $derived(route.name === 'today');
  // Top-level pages keep the brand mark instead of repeating a back button after the user
  // has already arrived at a main page. Only drill-down pages show the global back control.
  let isMainPage = $derived(isMainAppRoute(route));
  // The reader keeps its paper surface for long-form prose; every other view shares the glass language.
  let isReader = $derived(route.name === 'read');
  // A day in the study: English mornings, course middays, exam afternoons, footprints at dusk.
  let solarPhase = $derived<SolarPhase>(
    currentSection === 'english' ? 'dawn' : currentSection === 'footprints' || currentSection === 'utility' ? 'sunset' : 'noon'
  );
  let showSolarJourney = $derived(!isAirHome && !isReader && route.name !== 'lesson');
  let showSolarSun = $derived(
    currentSection === 'english' || currentSection === 'spaces' || currentSection === 'footprints'
  );
  let activeSpaceId = $derived(route.name === 'space-detail' ? route.id : '');
  let activeSpaceTab = $derived(route.name === 'space-detail' ? route.tab : undefined);
  let activeSpaceMode = $derived(route.name === 'space-detail' ? route.mode : undefined);
  let activeArticleId = $derived(route.name === 'read' ? route.id : '');
  let activeArticlePage = $derived(route.name === 'read' ? route.page : undefined);
  let currentSourceRoute = $derived(navFromHash ? parseAppHash(navFromHash) : null);
  let examReturnCourse = $derived.by(() => {
    if (route.name !== 'exam' || !route.id) return null;
    const source = currentSourceRoute;
    if (!source || source.name !== 'space-detail') return null;
    return {
      spaceId: source.id,
      ...(source.tab ? { tab: source.tab } : {})
    };
  });
  let lessonReturnExamId = $derived.by(() => {
    if (route.name !== 'lesson') return null;
    const source = currentSourceRoute;
    if (!source || source.name !== 'exam' || !source.id) return null;
    return source.id;
  });

  let syncIndicator = $derived.by(() => {
    if (!accountUser) return null;
    if (accountUser.mustChangePassword) {
      return {
        state: 'warn' as const,
        label: '需要修改临时密码，点击前往账号设置'
      };
    }
    const phase = syncStatus.phase;
    if (phase === 'syncing') {
      return {
        state: 'syncing' as const,
        label: '正在同步学习数据…'
      };
    }
    if (phase === 'error') {
      return {
        state: 'error' as const,
        label: `同步出错：${syncStatus.error || '点击查看详情'}`
      };
    }
    if (phase === 'offline') {
      return {
        state: 'offline' as const,
        label:
          syncStatus.pending > 0
            ? `离线（待上传 ${syncStatus.pending} 条），联网后自动同步`
            : '当前离线，联网后自动同步'
      };
    }
    const parts: string[] = [];
    if (syncStatus.lastSyncedAt) {
      parts.push(`已同步 · ${formatRelativeTime(syncStatus.lastSyncedAt, syncTickMs)}`);
    } else {
      parts.push(`已登录（${accountUser.username}）`);
    }
    if (syncStatus.pending > 0) {
      parts.push(`待上传 ${syncStatus.pending} 条`);
    }
    return {
      state: 'idle' as const,
      label: `${parts.join(' · ')}，点击前往账号与同步`
    };
  });

  // Dynamic lazy-loaded views (TodayView stays eager and lightweight)
  let LoadedReadingHome = $state<typeof import('./views/ReadingHomeView.svelte').default | null>(null);
  let LoadedReader = $state<typeof import('./views/ReaderView.svelte').default | null>(null);
  let LoadedSpaces = $state<typeof import('./views/SpacesView.svelte').default | null>(null);
  let LoadedSpaceDetail = $state<typeof import('./views/SpaceDetailView.svelte').default | null>(null);
  let LoadedReview = $state<typeof import('./views/VocabView.svelte').default | null>(null);
  let LoadedFlashcards = $state<typeof import('./views/FlashcardReviewView.svelte').default | null>(null);
  let LoadedWords = $state<typeof import('./views/WordsView.svelte').default | null>(null);
  let LoadedSites = $state<typeof import('./views/SitesView.svelte').default | null>(null);
  let LoadedNotifications = $state<typeof import('./views/NotificationsView.svelte').default | null>(null);
  let LoadedIceAppearance = $state<typeof import('./views/IceAppearanceView.svelte').default | null>(null);
  let LoadedSearch = $state<typeof import('./views/SearchView.svelte').default | null>(null);
  let LoadedConvert = $state<typeof import('./views/ConvertView.svelte').default | null>(null);
  let LoadedSettings = $state<typeof import('./views/SettingsView.svelte').default | null>(null);
  let LoadedImport = $state<typeof import('./views/ImportView.svelte').default | null>(null);
  let LoadedPrivacy = $state<typeof import('./views/PrivacyView.svelte').default | null>(null);
  let LoadedGlassLab = $state<typeof import('./views/GlassLabView.svelte').default | null>(null);
  let LoadedAndroidMotionLab = $state<typeof import('./views/AndroidMotionLabView.svelte').default | null>(null);
  let LoadedLesson = $state<typeof import('./views/LessonView.svelte').default | null>(null);
  let LoadedEnglish = $state<typeof import('./views/EnglishView.svelte').default | null>(null);
  let LoadedExam = $state<typeof import('./views/ExamPrepView.svelte').default | null>(null);
  let LoadedFootprints = $state<typeof import('./views/FootprintsView.svelte').default | null>(null);

  const inflightViews = new Map<string, Promise<boolean>>();
  let routeSeq = 0;
  let lastRecordedVisitKey = '';
  let viewLoadFailure = $state<{ key: string; label: string } | null>(null);
  let routeCommitSeq = $state(0);
  let englishViewMounted = $state(true);
  let routeLoading = $state(false);
  let routeLoadingTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingRouteLoads = 0;

  function beginRouteLoad() {
    pendingRouteLoads += 1;
    if (pendingRouteLoads !== 1) return;
    if (routeLoadingTimer !== undefined) clearTimeout(routeLoadingTimer);
    routeLoadingTimer = setTimeout(() => {
      routeLoadingTimer = undefined;
      if (pendingRouteLoads > 0) routeLoading = true;
    }, 90);
  }

  function endRouteLoad() {
    pendingRouteLoads = Math.max(0, pendingRouteLoads - 1);
    if (pendingRouteLoads > 0) return;
    if (routeLoadingTimer !== undefined) {
      clearTimeout(routeLoadingTimer);
      routeLoadingTimer = undefined;
    }
    routeLoading = false;
  }

  async function loadRouteView(next: AppRoute): Promise<boolean> {
    beginRouteLoad();
    try {
      return await preloadView(next.name as LazyRouteName, next);
    } finally {
      endRouteLoad();
    }
  }

  function routeViewKey(target: AppRoute): string {
    return `${target.name}:${appRouteToHash(target)}`;
  }

  function rememberViewLoadFailure(target: AppRoute) {
    viewLoadFailure = { key: routeViewKey(target), label: titleForAppRoute(target) };
  }

  function currentViewLoadFailure(): { key: string; label: string } | null {
    return viewLoadFailure;
  }

  function isViewLoaded(name: LazyRouteName, target?: AppRoute): boolean {
    switch (name) {
      case 'reading':
      case 'library':
        return LoadedReadingHome !== null;
      case 'read':
        return LoadedReader !== null;
      case 'spaces':
        return LoadedSpaces !== null;
      case 'space-detail':
        return LoadedSpaceDetail !== null;
      case 'review':
        return LoadedReview !== null && LoadedFlashcards !== null;
      case 'words':
        return LoadedWords !== null;
      case 'sites':
        return LoadedSites !== null;
      case 'notifications':
        return LoadedNotifications !== null;
      case 'ice-appearance':
        return LoadedIceAppearance !== null;
      case 'search':
        return LoadedSearch !== null;
      case 'convert':
        return LoadedConvert !== null;
      case 'settings':
        return LoadedSettings !== null;
      case 'privacy':
        return LoadedPrivacy !== null;
      case 'glass-lab':
        return LoadedGlassLab !== null;
      case 'android-motion-lab':
        return LoadedAndroidMotionLab !== null;
      case 'import':
        return LoadedImport !== null;
      case 'lesson':
        return LoadedLesson !== null;
      case 'english':
        return LoadedEnglish !== null;
      case 'exam':
        return LoadedExam !== null;
      case 'footprints':
        return LoadedFootprints !== null;
      default:
        return false;
    }
  }

  function preloadView(name: LazyRouteName, target?: AppRoute): Promise<boolean> {
    if (isViewLoaded(name, target)) return Promise.resolve(true);
    const cacheKey = name;
    const existing = inflightViews.get(cacheKey);
    if (existing) return existing;

    const p = (async (): Promise<boolean> => {
      try {
        switch (name) {
          case 'reading':
          case 'library':
            LoadedReadingHome = (await import('./views/ReadingHomeView.svelte')).default;
            break;
          case 'read':
            LoadedReader = (await import('./views/ReaderView.svelte')).default;
            break;
          case 'spaces':
            LoadedSpaces = (await import('./views/SpacesView.svelte')).default;
            break;
          case 'space-detail':
            LoadedSpaceDetail = (await import('./views/SpaceDetailView.svelte')).default;
            break;
          case 'review': {
            const [vocab, flashcards] = await Promise.all([
              import('./views/VocabView.svelte'),
              import('./views/FlashcardReviewView.svelte')
            ]);
            LoadedReview = vocab.default;
            LoadedFlashcards = flashcards.default;
            break;
          }
          case 'words':
            LoadedWords = (await import('./views/WordsView.svelte')).default;
            break;
          case 'sites':
            LoadedSites = (await import('./views/SitesView.svelte')).default;
            break;
          case 'notifications':
            LoadedNotifications = (await import('./views/NotificationsView.svelte')).default;
            break;
          case 'ice-appearance':
            LoadedIceAppearance = (await import('./views/IceAppearanceView.svelte')).default;
            break;
          case 'search':
            LoadedSearch = (await import('./views/SearchView.svelte')).default;
            break;
          case 'convert':
            LoadedConvert = (await import('./views/ConvertView.svelte')).default;
            break;
          case 'settings':
            LoadedSettings = (await import('./views/SettingsView.svelte')).default;
            break;
          case 'privacy':
            LoadedPrivacy = (await import('./views/PrivacyView.svelte')).default;
            break;
          case 'glass-lab':
            if (import.meta.env.DEV) {
              LoadedGlassLab = (await import('./views/GlassLabView.svelte')).default;
            }
            break;
          case 'android-motion-lab':
            if (import.meta.env.DEV) {
              LoadedAndroidMotionLab = (await import('./views/AndroidMotionLabView.svelte')).default;
            }
            break;
          case 'import':
            LoadedImport = (await import('./views/ImportView.svelte')).default;
            break;
          case 'lesson':
            LoadedLesson = (await import('./views/LessonView.svelte')).default;
            break;
          case 'english':
            if (!LoadedEnglish) LoadedEnglish = (await import('./views/EnglishView.svelte')).default;
            break;
          case 'exam':
            LoadedExam = (await import('./views/ExamPrepView.svelte')).default;
            break;
          case 'footprints':
            LoadedFootprints = (await import('./views/FootprintsView.svelte')).default;
            break;
        }
        return true;
      } catch {
        // Failed chunks stay unloaded so a later retry can import them again.
        return false;
      }
    })().finally(() => {
      inflightViews.delete(cacheKey);
    });

    inflightViews.set(cacheKey, p);
    return p;
  }

  function preloadReaderBundle() {
    void preloadView('read');
    void import('./components/WordCard.svelte').catch(() => {});
  }

  async function refreshNavCounts() {
    try {
      const [wordsDue, flashcardsDue] = await Promise.all([dueCount(), dueFlashcardCount()]);
      wordsDueTotal = wordsDue;
      cardsDueTotal = flashcardsDue;
    } catch {
      // Keep last known count on transient DB errors
    }
  }

  let alertDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  async function refreshAlerts(recompute = false) {
    try {
      if (recompute) {
        await refreshNotifications();
      }
      unreadAlerts = await unreadNotificationCount();
    } catch {
      // Ignore notification refresh failures
    }
  }

  function scheduleAlertRefresh() {
    if (alertDebounceTimer !== null) clearTimeout(alertDebounceTimer);
    alertDebounceTimer = setTimeout(() => {
      alertDebounceTimer = null;
      void refreshAlerts(true);
    }, 220);
  }

  function trackRouteVisit(next: AppRoute) {
    const hash = `#${appRouteToHash(next)}`;
    const section = appRouteSection(next);
    if (section && next.name !== 'privacy') {
      saveSectionRoute(section, hash);
    }

    const visitKey = `${routeToAppPathOnly(next)}|${next.name === 'space-detail' ? `${next.tab ?? ''}|${next.mode ?? ''}` : ''}`;
    if (visitKey === lastRecordedVisitKey) return;
    lastRecordedVisitKey = visitKey;

    void recordPageView(routeToAppPathOnly(next), {
      title: titleForAppRoute(next),
      ...(next.name === 'space-detail' ? { spaceId: next.id } : {}),
      ...(next.name === 'read' ? { articleId: next.id } : {})
    }).catch(() => {
      // Ignore page view tracking failure
    });
  }

  const CORE_SPACE_SCROLL_ROUTES = new Set<AppRoute['name']>([
    'today', 'spaces', 'space-detail', 'lesson',
    'reading', 'library', 'english', 'words', 'review', 'exam', 'footprints'
  ]);
  let scrollRestoreToken = 0;
  let scrollRestoreFrame: number | null = null;

  function cancelWindowScrollRestore(): void {
    scrollRestoreToken += 1;
    if (scrollRestoreFrame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollRestoreFrame);
    }
    scrollRestoreFrame = null;
  }

  function restoreWindowScroll(target: number): void {
    cancelWindowScrollRestore();
    if (typeof window === 'undefined') return;
    const token = scrollRestoreToken;
    const safeTarget = Number.isFinite(target) ? Math.max(0, Math.round(target)) : 0;
    if (safeTarget <= 0 || typeof requestAnimationFrame !== 'function') {
      window.scrollTo({ top: safeTarget, behavior: 'instant' });
      return;
    }
    let attempts = 0;
    const apply = () => {
      scrollRestoreFrame = null;
      if (token !== scrollRestoreToken) return;
      const max = Math.max(0, (document.documentElement?.scrollHeight ?? 0) - window.innerHeight);
      const top = Math.min(safeTarget, max);
      window.scrollTo({ top, behavior: 'instant' });
      attempts += 1;
      if (top < safeTarget && attempts < 12 && token === scrollRestoreToken) {
        scrollRestoreFrame = requestAnimationFrame(apply);
      }
    };
    scrollRestoreFrame = requestAnimationFrame(apply);
  }

  function rememberScrollForEntry(entryHash: string | undefined, y: number): void {
    if (!entryHash) return;
    try {
      if (CORE_SPACE_SCROLL_ROUTES.has(parseAppHash(entryHash).name)) {
        rememberRouteScroll(entryHash, y);
      }
    } catch {
      // Ignore malformed/canonicalising hashes; the history entry scroll still applies.
    }
  }

  const MAIN_SPACE_ORDER: AppSectionKey[] = ['today', 'spaces', 'reading', 'english', 'exam', 'footprints'];
  function spaceOrderIndex(section: AppSectionKey | null): number {
    return section ? MAIN_SPACE_ORDER.indexOf(section) : -1;
  }
  let lastTransitionSection: AppSectionKey | null = untrack(() => appRouteSection(route, readerOrigin.hash));
  let lastTransitionRouteKey = untrack(() => routeViewKey(route));

  function routePaneRoot(node: HTMLElement): HTMLElement {
    return node.querySelector<HTMLElement>(':scope > .route-pane') ?? node;
  }

  function pageEnter(node: HTMLElement, key: number) {
    let cancelAnim: (() => void) | null = null;
    const play = () => {
      const nextSection = appRouteSection(route, readerOrigin.hash);
      const nextRouteKey = routeViewKey(route);
      const sameRoute = nextRouteKey === lastTransitionRouteKey;
      if (key <= 0 || (typeof window !== 'undefined' && prefersReducedMotion())) {
        lastTransitionSection = nextSection;
        lastTransitionRouteKey = nextRouteKey;
        return;
      }
      cancelAnim?.();
      cancelAnim = null;
      const sameSpace = nextSection === lastTransitionSection;
      // Sibling tabs within a space keep their persistent page header; move only the changing body.
      let target = routePaneRoot(node);
      const scoped =
        sameSpace || sameRoute
          ? node.querySelector<HTMLElement>('.reading-home > .rh-panel') ??
            (route.name === 'footprints' && !route.noteId
              ? node.querySelector<HTMLElement>('.footprints > :not(.footprints-head)')
              : route.name === 'english' || route.name === 'words' || (route.name === 'review' && route.tab !== 'cards')
                ? node.querySelector<HTMLElement>('.english-coach-page, .vocab, .words-page')
                : null)
          : null;
      if (scoped) target = scoped;

      const prevIdx = spaceOrderIndex(lastTransitionSection);
      const nextIdx = spaceOrderIndex(nextSection);
      let direction: -1 | 0 | 1 = 0;
      if (!sameRoute && prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx) {
        direction = nextIdx > prevIdx ? 1 : -1;
      }
      const secondary = sameRoute || direction === 0 || sameSpace;
      cancelAnim = playKineticPageIn(target, { direction, secondary });
      lastTransitionSection = nextSection;
      lastTransitionRouteKey = nextRouteKey;
    };
    play();
    return {
      update(next: number) {
        key = next;
        play();
      },
      destroy() {
        cancelAnim?.();
        cancelAnim = null;
      }
    };
  }

  function commitRoute(next: AppRoute, scrollPolicy: 'restore' | 'top' = 'restore') {
    moreDialog?.close();
    aiSetupOpen = false;
    navFromHash = currentSourceHash();
    if (next.name === 'read') {
      if (readerTabSwitchingId === next.id) {
        readerTabSwitchingId = '';
        activeReaderTabId = next.id;
      } else {
        readerTabSwitchingId = '';
        const source = navFromHash;
        if (source) {
          readerOrigin = readerSource(parseAppHash(source));
          directReader = false;
        } else {
          readerOrigin = { label: '阅读', hash: '/reading' };
          directReader = true;
        }
        readerTabs = openReaderTab(readerTabs, {
          id: next.id,
          ...(next.page ? { page: next.page } : {}),
          origin: { ...readerOrigin },
          direct: directReader
        });
        saveReaderTabs(readerTabs);
        activeReaderTabId = next.id;
      }
    }
    if (route.name !== 'privacy' && next.name === 'privacy') {
      privacyBackHash = appRouteToHash(route);
    }
    if (next.name === 'settings') {
      settingsFocus = next.focus ?? null;
    }

    const targetHash = `#${appRouteToHash(next)}`;
    const targetScroll =
      scrollPolicy === 'top'
        ? 0
        : hasSavedCurrentScroll()
          ? readCurrentScroll()
          : CORE_SPACE_SCROLL_ROUTES.has(next.name)
            ? readRouteScroll(targetHash)
            : 0;

    flushSync(() => {
      // ReadingHomeView receives the new initialTab prop (and listens to hashchange/popstate),
      // so every route commit must propagate the parsed tab as well as the route itself.
      route = next;
      routeCommitSeq += 1;
    });
    displayedEntryKey = currentNavEntry()?.key ?? null;
    restoreWindowScroll(targetScroll);

    trackRouteVisit(next);
  }

  async function applyRoute(next: AppRoute, scrollPolicy: 'restore' | 'top' = 'restore') {
    const seq = ++routeSeq;
    viewLoadFailure = null;
    if (next.name !== 'today' && !isViewLoaded(next.name, next)) {
      const ok = await loadRouteView(next);
      if (seq !== routeSeq) return;
      if (!ok) {
        // Keep the URL/route committed and render a retry panel instead of an infinite placeholder.
        rememberViewLoadFailure(next);
        commitRoute(next, scrollPolicy);
        return;
      }
    }
    if (seq !== routeSeq) return;
    const failure = currentViewLoadFailure();
    if (failure?.key === routeViewKey(next)) viewLoadFailure = null;
    commitRoute(next, scrollPolicy);
  }

  function retryViewLoad() {
    viewLoadFailure = null;
    const retryTarget = parseAppHash(`#${appRouteToHash(route)}`);
    void applyRoute(retryTarget, 'top');
  }

  interface IceRouteWaiter {
    done: () => void;
  }
  let iceRouteWaiters: IceRouteWaiter[] = [];

  function resolveIceRouteWaiters() {
    if (iceRouteWaiters.length === 0) return;
    const waiters = iceRouteWaiters;
    iceRouteWaiters = [];
    for (const waiter of waiters) waiter.done();
  }

  function waitForIceRoute(): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const waiter: IceRouteWaiter = {
        done: () => {
          if (settled) return;
          settled = true;
          if (timer !== undefined) clearTimeout(timer);
          const index = iceRouteWaiters.indexOf(waiter);
          if (index >= 0) iceRouteWaiters.splice(index, 1);
          resolve();
        }
      };
      timer = setTimeout(() => waiter.done(), 4000);
      iceRouteWaiters.push(waiter);
    });
  }

  // Resolve Ice navigation promises once the target route is committed and its view is rendered
  // (or its lazy chunk visibly failed, so the caller gets an honest failure instead of a timeout).
  $effect(() => {
    void routeCommitSeq;
    const activeRoute = route;
    const loaded =
      activeRoute.name === 'today' || isViewLoaded(activeRoute.name as LazyRouteName, activeRoute);
    const failed = viewLoadFailure?.key === routeViewKey(activeRoute);
    if ((loaded || failed) && iceRouteWaiters.length > 0) resolveIceRouteWaiters();
  });

  function waitForPromiseOrAbort(promise: Promise<void>, signal?: AbortSignal): Promise<boolean> {
    if (!signal) return promise.then(() => true);
    if (signal.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (completed: boolean) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(completed);
      };
      const onAbort = () => finish(false);
      signal.addEventListener('abort', onAbort, { once: true });
      promise.then(() => finish(true), () => finish(false));
    });
  }

  function remountEnglishViewForHandoff(): void {
    if (route.name !== 'english') return;
    flushSync(() => {
      englishViewMounted = false;
    });
    flushSync(() => {
      englishViewMounted = true;
    });
  }

  async function navigateForIce(
    hashPath: string,
    navigation?: ResolvedIceNavigation,
    signal?: AbortSignal
  ): Promise<void> {
    const targetHash = normalizeHashTarget(hashPath);
    const targetRoute = parseAppHash(targetHash);
    const coachSessionId =
      navigation && navigation.target === 'english_coach' ? navigation.params.sessionId : undefined;
    if (coachSessionId) {
      if (signal?.aborted) {
        clearEnglishCoachHandoff();
        return;
      }
      // EnglishView can consume the handoff through this event without rebuilding the whole
      // page. Older views that do not acknowledge it still need a one-shot remount.
      if (route.name === 'english' && !requestEnglishCoachHandoff(coachSessionId)) {
        remountEnglishViewForHandoff();
      }
    }
    const ready = waitForIceRoute();
    if (window.location.hash === targetHash) {
      void applyRoute(targetRoute);
    } else {
      window.location.hash = targetHash;
    }
    const completed = await waitForPromiseOrAbort(ready, signal);
    if (signal?.aborted || !completed) {
      if (coachSessionId) clearEnglishCoachHandoff();
      return;
    }
    if (viewLoadFailure?.key === routeViewKey(targetRoute)) {
      if (coachSessionId) clearEnglishCoachHandoff();
      throw new Error('页面加载失败');
    }
    if (coachSessionId) {
      const opened = await waitForEnglishCoachWorkspace({
        doc: typeof document !== 'undefined' ? document : undefined,
        isCoachRoute: () => route.name === 'english',
        ...(signal ? { signal } : {})
      });
      if (!opened) {
        clearEnglishCoachHandoff();
        if (signal?.aborted) return;
        throw new Error('英语会话未打开');
      }
    }
  }

  // Opening an existing Coach session (nav.open_english_coach with sessionId) goes through the
  // reader → Coach handoff channel; EnglishView consumes it once on boot. A same-route handoff
  // first asks the mounted view to consume it via event, then cleans up on failure and verifies
  // the workspace opened.
  function prepareIceNavigation(navigation: ResolvedIceNavigation) {
    if (navigation.target !== 'english_coach') return;
    const sessionId = navigation.params.sessionId;
    if (!sessionId) return;
    writeEnglishCoachHandoff({
      articleId: 'english-coach-session',
      articleTitle: '英语 Coach',
      text: '恢复已有英语会话',
      sessionId
    });
  }

  /**
   * Return to the recorded source only when the previous history entry is confirmed to be it;
   * otherwise replace the current entry with a valid parent (never push a fake "back" item).
   */
  function returnToSource(fallbackHash: string, expected?: (sourceHash: string) => boolean): void {
    if (canReturnToSource(expected)) {
      history.back();
      return;
    }
    const normalized = normalizeHashTarget(fallbackHash);
    replaceCurrentHash(normalized, { clearSource: true });
    navFromHash = null;
    void applyRoute(parseAppHash(normalized), 'top');
  }

  function globalBackFallback(): string {
    const source = currentSourceHash();
    switch (route.name) {
      case 'space-detail':
        return '/spaces';
      case 'lesson':
        return source && parseAppHash(source).name === 'space-detail' ? source : '/spaces';
      case 'exam':
        return source && parseAppHash(source).name === 'space-detail' ? source : '/exam';
      case 'footprints':
        return route.returnTo || '/footprints';
      case 'privacy':
        return privacyBackHash || '/settings';
      default:
        return source || '/';
    }
  }

  function handleGlobalBack() {
    returnToSource(globalBackFallback());
  }

  function leaveFlashcards() {
    const spaceId = route.name === 'review' ? route.spaceId : undefined;
    const fallback = spaceId
      ? `/spaces/${encodeURIComponent(spaceId)}?tab=knowledge`
      : '/spaces';
    returnToSource(fallback, isFlashcardReturnSource);
  }

  function reviewCameFromToday(): boolean {
    const source = currentSourceHash();
    if (!source) return false;
    try {
      return parseAppHash(source).name === 'today';
    } catch {
      return false;
    }
  }

  function goReviewDone() {
    returnToSource('/', (hash) => {
      try {
        return parseAppHash(hash).name === 'today';
      } catch {
        return false;
      }
    });
  }

  function handleReaderBack() {
    if (route.name !== 'read') return;
    const origin = readerOrigin.hash || '/reading';
    returnToSource(origin, (hash) => hash === origin);
  }

  function handleDirectReaderBack(spaceId: string) {
    returnToSource(`/spaces/${encodeURIComponent(spaceId)}?tab=materials`);
  }

  function handleReturnExam() {
    const source = currentSourceHash();
    if (source) {
      const parsed = parseAppHash(source);
      if (parsed.name === 'exam') {
        returnToSource(source, (hash) => parseAppHash(hash).name === 'exam');
        return;
      }
    }
    returnToSource('/exam');
  }

  function handleReturnCourse() {
    const source = currentSourceHash();
    if (source) {
      const parsed = parseAppHash(source);
      if (parsed.name === 'space-detail') {
        returnToSource(source, (hash) => parseAppHash(hash).name === 'space-detail');
        return;
      }
    }
    returnToSource('/spaces');
  }

  function handleReviewTabChange(nextTab: 'learn' | 'words' | 'books') {
    if (route.name !== 'review') return;
    const nextRoute: AppRoute = {
      name: 'review',
      tab: nextTab,
      ...(route.spaceId ? { spaceId: route.spaceId } : {})
    };
    const targetHash = `#${appRouteToHash(nextRoute)}`;
    if (window.location.hash !== targetHash) replaceCurrentHash(targetHash);
    route = nextRoute;
  }

  function handleReadingTabChange(nextTab: ReadingRouteTab) {
    if (route.name !== 'reading') return;
    const nextRoute: AppRoute = {
      name: 'reading',
      ...(nextTab === 'daily' ? {} : { tab: nextTab })
    };
    const targetHash = `#${appRouteToHash(nextRoute)}`;
    if (window.location.hash !== targetHash) replaceCurrentHash(targetHash);
    route = nextRoute;
  }

  function handleReadingFolderChange(folder: string | null) {
    if (route.name !== 'reading') return;
    const nextRoute: AppRoute = {
      name: 'reading',
      tab: 'shelf',
      ...(folder ? { folder } : {})
    };
    const targetHash = `#${appRouteToHash(nextRoute)}`;
    if (window.location.hash !== targetHash) replaceCurrentHash(targetHash);
    route = nextRoute;
  }

  function navigate(hashPath: string) {
    const targetHash = normalizeHashTarget(hashPath);
    if (window.location.hash === targetHash) {
      void applyRoute(parseAppHash(targetHash), 'top');
    } else {
      window.location.hash = targetHash;
    }
  }

  function openArticle(id: string, page?: number) {
    const base = `/read/${encodeURIComponent(id)}`;
    navigate(page && page > 1 ? `${base}?page=${page}` : base);
  }

  function selectReaderTab(id: string) {
    if (id === activeReaderTabId && route.name === 'read' && route.id === id) return;
    const tab = readerTabs.find((item) => item.id === id);
    if (!tab) return;
    readerTabSwitchingId = id;
    activeReaderTabId = id;
    readerOrigin = { ...tab.origin };
    directReader = tab.direct;
    const base = `/read/${encodeURIComponent(id)}`;
    const normalized = normalizeHashTarget(tab.page && tab.page > 1 ? `${base}?page=${tab.page}` : base);
    replaceCurrentHash(normalized);
    void applyRoute(parseAppHash(normalized), 'top');
  }

  function handleReaderArticleInfo(info: { id: string; title: string }) {
    const next = updateReaderTab(readerTabs, info.id, { title: info.title });
    if (next === readerTabs) return;
    readerTabs = next;
    saveReaderTabs(next);
  }

  function handleCloseReaderTab(id: string) {
    const closed = closeReaderTab(readerTabs, id, activeReaderTabId);
    readerTabs = closed.tabs;
    saveReaderTabs(closed.tabs);
    if (id !== activeReaderTabId) return;
    if (closed.activeId) {
      selectReaderTab(closed.activeId);
      return;
    }
    activeReaderTabId = '';
    handleReaderBack();
  }

  function openEnglishPractice(payload: EnglishCoachHandoff) {
    writeEnglishCoachHandoff(payload);
    navigate('/english?from=read');
  }

  function openSpace(id: string, tab?: string, mode?: 'sprint') {
    const base = `/spaces/${encodeURIComponent(id)}`;
    const params = new URLSearchParams();
    if (tab) params.set('tab', tab);
    if (mode) params.set('mode', mode);
    const query = params.toString();
    navigate(query ? `${base}?${query}` : base);
  }

  function openLessonFromSpace(id: string) {
    const mode = route.name === 'space-detail' ? route.mode : undefined;
    navigate(`/lessons/${encodeURIComponent(id)}${mode === 'sprint' ? '?mode=sprint' : ''}`);
  }

  function backToLessonCourse(spaceId: string) {
    const mode = route.name === 'lesson' ? route.mode : undefined;
    openSpace(spaceId, 'lessons', mode);
  }

  function goToSettings(focus?: SettingsFocus) {
    if (focus === 'ai' && route.name !== 'settings') {
      const origin = route;
      void import('./components/onboarding/existing').then(({ aiConfigured }) => {
        if (origin !== route) return;
        if (aiConfigured()) navigate('/settings?tab=ai');
        else aiSetupOpen = true;
      }).catch(() => {
        if (origin === route) navigate('/settings?tab=ai');
      });
      return;
    }
    navigate(focus ? `/settings?tab=${focus}` : '/settings');
  }

  function updateSpaceRoute(spaceId: string, tab?: string, mode?: 'sprint') {
    const cleanTab = tab?.trim();
    const params = new URLSearchParams();
    if (cleanTab) params.set('tab', cleanTab);
    if (mode === 'sprint') params.set('mode', 'sprint');
    const query = params.toString();
    const targetHash = `#/spaces/${encodeURIComponent(spaceId)}${query ? `?${query}` : ''}`;
    if (window.location.hash !== targetHash) {
      replaceCurrentHash(targetHash);
      navFromHash = currentSourceHash();
    }
    if (route.name === 'space-detail' && route.id === spaceId) {
      route = {
        name: 'space-detail',
        id: spaceId,
        ...(cleanTab ? { tab: cleanTab } : {}),
        ...(mode === 'sprint' ? { mode: 'sprint' as const } : {})
      };
    }
    saveSectionRoute('spaces', targetHash);
  }

  function handleSpaceTabChange(spaceId: string, tab: string) {
    const mode = route.name === 'space-detail' && route.id === spaceId ? route.mode : undefined;
    updateSpaceRoute(spaceId, tab, mode);
  }

  function handleSpaceModeChange(spaceId: string, mode: 'continuous' | 'sprint') {
    const tab = route.name === 'space-detail' && route.id === spaceId ? route.tab : undefined;
    updateSpaceRoute(spaceId, tab, mode === 'sprint' ? 'sprint' : undefined);
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return target.isContentEditable;
  }

  interface Destination {
    name: AppRoute['name'];
    label: string;
    icon: IconName;
    hash: string;
  }

  interface SpaceDestination extends Destination {
    section: SectionKey;
  }

  // Six spaces: 今天 / 课程 / 阅读 / 英语 / 备考 / 足迹. Search and conversion stay in the background.
  const spacesNav: SpaceDestination[] = [
    { name: 'today', section: 'today', label: '今天', icon: 'today', hash: '#/' },
    { name: 'spaces', section: 'spaces', label: '课程', icon: 'spaces', hash: '#/spaces' },
    { name: 'reading', section: 'reading', label: '阅读', icon: 'library', hash: '#/reading' },
    { name: 'english', section: 'english', label: '英语', icon: 'english', hash: '#/english' },
    { name: 'exam', section: 'exam', label: '备考', icon: 'exam', hash: '#/exam' },
    { name: 'footprints', section: 'footprints', label: '足迹', icon: 'footprints', hash: '#/footprints' }
  ];

  const utilityNav: Destination[] = [
    { name: 'search', label: '检索', icon: 'search', hash: '#/search' }
  ];

  const sideNavItems = spacesNav.map((item) => ({ key: item.name, label: item.label, href: item.hash }));
  const utilitySideNavItems = utilityNav.map((item) => ({ key: item.name, label: item.label, href: item.hash }));
  const navMetaByKey = new Map<string, Destination>(
    [...spacesNav, ...utilityNav].map((item) => [item.name, item])
  );
  function navMetaFor(key: string | number): Destination | undefined {
    return navMetaByKey.get(String(key));
  }
  function warmNavKey(key: string | number): void {
    const meta = navMetaFor(key);
    if (meta) warm(meta.name, meta.hash);
  }
  let activeSpacesNavKey = $derived(spacesNav.find((item) => currentSection === item.section)?.name ?? '');

  // Compact bottom tabs use the same spring-driven active pill as the Android dock.
  let bottomTabIndex = $derived.by(() => {
    if (currentSection === 'utility' || currentSection === 'settings') return spacesNav.length;
    return spacesNav.findIndex((item) => item.section === currentSection);
  });
  let motionReduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (motionReduced = next)));
  const bottomTabSpring = createMotionSpring<number>('bouncy', untrack(() => Math.max(0, bottomTabIndex)));
  $effect(() => {
    const index = bottomTabIndex;
    if (index < 0) return;
    if (motionReduced) {
      bottomTabSpring.set(index, { instant: true });
    } else {
      bottomTabSpring.stiffness = MOTION_SPRING_PRESETS.bouncy.stiffness;
      bottomTabSpring.damping = MOTION_SPRING_PRESETS.bouncy.damping;
      bottomTabSpring.target = index;
    }
  });
  const bottomIndicatorIndex = $derived(
    motionReduced ? Math.max(0, bottomTabIndex) : bottomTabSpring.current
  );

  let atlas = $state(isAtlasSkinAvailable() && getUiSkin() === 'atlas');
  if (isAtlasSkinAvailable()) {
    void import('./styles/atlas-preview.css');
    void import('./styles/study-pages.css');
    void import('./styles/atlas-dialogs.css');
  }
  $effect(() => {
    if (!isAtlasSkinAvailable()) return;
    return onUiSkinChanged((next) => {
      atlas = next === 'atlas';
    });
  });
  let activeUtilityNavKey = $derived(route.name === 'search' ? 'search' : '');
  let atlasSpace = $derived.by(() => {
    if (!atlas || compact || !activeSpacesNavKey) return undefined;
    if (route.name === 'today' || route.name === 'spaces' || route.name === 'reading' || route.name === 'library') {
      return activeSpacesNavKey;
    }
    if (route.name === 'english' || route.name === 'words' || (route.name === 'review' && route.tab !== 'cards')) {
      return 'english';
    }
    if (route.name === 'exam' && !route.id) return 'exam';
    if (route.name === 'footprints' && !route.noteId) return 'footprints';
    return undefined;
  });

  interface SubTab {
    key: string;
    name: AppRoute['name'];
    label: string;
    icon: IconName;
    hash: string;
  }

  const englishTabs: SubTab[] = [
    { key: 'english', name: 'english', label: '练', icon: 'pen', hash: '#/english' },
    { key: 'vocab', name: 'review', label: '词', icon: 'words', hash: '#/review' }
  ];

  const footprintTabs: SubTab[] = [
    { key:'questions', name:'footprints', label:'问题', icon:'question', hash:'#/footprints' },
    { key:'notes', name:'footprints', label:'知识库', icon:'note', hash:'#/footprints?tab=notes' },
    { key:'insights', name:'footprints', label:'成长', icon:'brain', hash:'#/footprints?tab=insights' }
  ];

  let activeSubTabKey = $derived.by(() => {
    if (route.name === 'footprints') return !route.tab || route.tab === 'questions' ? 'questions' : route.tab === 'notes' ? 'notes' : 'insights';
    if (route.name === 'review' || route.name === 'words') return 'vocab';
    if (route.name === 'english') return 'english';
    return route.name;
  });

  let subTabs = $derived<SubTab[] | null>(
    isReader ? null : currentSection === 'english' ? englishTabs : currentSection === 'footprints' ? footprintTabs : null
  );
  let subTabSegments = $derived(
    (subTabs ?? []).map((tab) => ({
      key: tab.key,
      label: tab.label,
      icon: tab.icon,
      href: tab.hash
    }))
  );
  // L4: every top-level page reserves the same header band; tabbed sections fill it with tabs.
  const BAND_ROUTES = new Set<AppRoute['name']>([
    'spaces', 'space-detail', 'english', 'words', 'review',
    'exam', 'footprints', 'search', 'settings', 'notifications', 'ice-appearance'
  ]);
  let showPageBand = $derived(
    BAND_ROUTES.has(route.name) && !(route.name === 'review' && route.tab === 'cards')
  );

  function warm(name: AppRoute['name'], hash?: string) {
    if (name === 'today') return;
    const target = hash ? parseAppHash(hash) : undefined;
    void preloadView(name as LazyRouteName, target);
  }

  let wordsDueBadgeText = $derived(
    wordsDueTotal > 0 ? (wordsDueTotal > 99 ? '99+' : String(wordsDueTotal)) : null
  );
  let cardsDueBadgeText = $derived(
    cardsDueTotal > 0 ? (cardsDueTotal > 99 ? '99+' : String(cardsDueTotal)) : null
  );
  let alertBadgeText = $derived(
    unreadAlerts > 0 ? (unreadAlerts > 99 ? '99+' : String(unreadAlerts)) : null
  );

  // Route-driven side effects: lazy-load the active view (keeping failures retryable) and
  // remember the visit.
  $effect(() => {
    const activeRoute = route;
    const key = routeViewKey(activeRoute);
    if (activeRoute.name !== 'today') {
      const loaded = isViewLoaded(activeRoute.name as LazyRouteName, activeRoute);
      if (!loaded && viewLoadFailure?.key !== key) {
        void untrack(async () => {
          const ok = await preloadView(activeRoute.name as LazyRouteName, activeRoute);
          if (ok) return;
          if (untrack(() => route) === activeRoute) rememberViewLoadFailure(activeRoute);
        });
      }
    }
    trackRouteVisit(activeRoute);
  });

  $effect(() => {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    let alive = true;
    let scrollSaveFrame: number | null = null;
    const persistScroll = () => {
      if (!alive) return;
      const entry = currentNavEntry();
      if (!entry || entry.key !== displayedEntryKey) return;
      const y = window.scrollY;
      saveCurrentScroll(y);
      rememberScrollForEntry(entry.hash, y);
    };
    const onWindowScroll = () => {
      if (scrollSaveFrame !== null) return;
      if (typeof requestAnimationFrame !== 'function') {
        persistScroll();
        return;
      }
      const scheduledKey = currentNavEntry()?.key;
      scrollSaveFrame = requestAnimationFrame(() => {
        scrollSaveFrame = null;
        if (!alive) return;
        // Drop stale frames scheduled for the history entry we just left.
        if (scheduledKey !== displayedEntryKey || currentNavEntry()?.key !== scheduledKey) return;
        persistScroll();
      });
    };
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    void ensureSampleArticle()
      .then(() => Promise.all([refreshNavCounts(), refreshAlerts(true)]))
      .catch(() => {
        void refreshNavCounts();
        void refreshAlerts(false);
      })
      .then(() => {
        // Ask only on the home page: a deep link (import, a shared article) goes straight there.
        if (readOnboarding() || untrack(() => route.name) !== 'today') {
          return { show: false, mode: 'new' as const };
        }
        return import('./components/onboarding/existing').then((m) => resolveOnboardingOffer(m.existingData));
      })
      .then(async (offer) => {
        if (!alive) return;
        if (offer.show) {
          // Let the opening wordmark finish before the guide covers the home page.
          await Promise.race([
            waitForAirIntroDone(),
            new Promise<void>((resolve) => setTimeout(resolve, 2400))
          ]);
          if (alive && untrack(() => route.name) === 'today') {
            markWhatsNewSeen();
            onboardingMode = offer.mode;
            onboardingModule = import('./components/onboarding/Onboarding.svelte');
          }
          return;
        }
        let seen = '';
        try {
          seen = localStorage.getItem(WHATS_NEW_KEY) ?? '';
        } catch {
          // Storage unavailable.
        }
        if (!alive) return;
        if (seen !== APP_VERSION) {
          whatsNewModule = import('./components/UpdateNotes.svelte');
        }
      })
      .catch(() => {});

    void getCurrentUser()
      .then((u) => {
        if (alive) accountUser = u;
      })
      .catch(() => {
        if (alive) accountUser = null;
      });

    const unsubWords = onWordsChanged(() => {
      void refreshNavCounts();
      scheduleAlertRefresh();
    });
    const unsubFlashcards = onFlashcardsChanged(() => {
      void refreshNavCounts();
      scheduleAlertRefresh();
    });
    const unsubStats = onStatsChanged(() => {
      void refreshNavCounts();
    });
    const unsubSpaces = onSpacesChanged(() => {
      scheduleAlertRefresh();
    });
    const unsubPlanner = onPlannerChanged(() => {
      scheduleAlertRefresh();
    });
    const unsubProviders = onProvidersChanged(() => {
      scheduleAlertRefresh();
    });
    const unsubTrash = onTrashChanged(() => {
      void refreshNavCounts();
      scheduleAlertRefresh();
    });
    const unsubNotifications = onNotificationsChanged(() => {
      void refreshAlerts(false);
    });
    const unsubAccount = onAccountChanged((u) => {
      accountUser = u;
    });
    const unsubSync = onSyncStatus((s) => {
      syncStatus = s;
      syncTickMs = Date.now();
    });
    const syncClock = setInterval(() => {
      syncTickMs = Date.now();
    }, 30_000);

    const onHashChange = () => {
      cancelWindowScrollRestore();
      if (scrollSaveFrame !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollSaveFrame);
      }
      scrollSaveFrame = null;
      const leavingHash = currentNavEntry()?.hash;
      const leavingY = window.scrollY;
      saveCurrentScroll(leavingY);
      rememberScrollForEntry(leavingHash, leavingY);
      const entry = syncNavigation(window.location.hash);
      navFromHash = entry.from ?? null;
      let hash = window.location.hash || '#/';
      const target = canonicalAppHash(hash);
      if (target !== hash) {
        replaceCurrentHash(target);
        hash = target;
      }
      void applyRoute(parseAppHash(hash));
    };

    const onGlobalKeydown = (e: KeyboardEvent) => {
      if (aiSetupOpen) return;
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        if (paletteOpen) {
          e.preventDefault();
          paletteOpen = false;
          return;
        }
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        moreDialog?.close();
        paletteOpen = true;
        return;
      }
      if (isCompanionShortcut(e)) {
        e.preventDefault();
        if (paletteOpen) paletteOpen = false;
        if (!toggleCompanion()) showCompanionHint();
      }
    };

    // Global IME rule: Enter confirms candidates during composition and a browser may emit a
    // stray Enter right after compositionend. Swallow that short window on every text control so
    // forms, searches and chat send only after the user really intends to submit.
    let imeComposing = false;
    let imeEndedAt = 0;
    const isImeTextTarget = (target: EventTarget | null): target is HTMLElement =>
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    const onCompositionStart = (e: CompositionEvent) => {
      if (isImeTextTarget(e.target)) imeComposing = true;
    };
    const onCompositionEnd = (e: CompositionEvent) => {
      if (!isImeTextTarget(e.target)) return;
      imeComposing = false;
      imeEndedAt = Date.now();
    };
    const onImeKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !isImeTextTarget(e.target)) return;
      if (e.isComposing || imeComposing) return;
      if (Date.now() - imeEndedAt < 400) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onTourOpen = (event: Event) => {
      const detail = (event as CustomEvent<TourOpenDetail>).detail;
      if (!detail?.id) return;
      openTour(detail.id as TourId);
    };

    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('keydown', onGlobalKeydown);
    window.addEventListener(TOUR_OPEN_EVENT, onTourOpen);
    window.addEventListener('compositionstart', onCompositionStart, true);
    window.addEventListener('compositionend', onCompositionEnd, true);
    window.addEventListener('keydown', onImeKeyDownCapture, true);

    // Preload reader and word card during browser idle time so first open/click feels instant
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => preloadReaderBundle(), { timeout: 2000 });
    } else {
      timerId = setTimeout(() => preloadReaderBundle(), 900);
    }

    // One-time background self-check for already imported PDFs whose sentences were split by older extraction.
    const pdfReblockTimer = setTimeout(() => {
      if (!alive) return;
      void import('./lib/light')
        .then((m) => m.runPdfBlockSelfCheck())
        .catch(() => {});
    }, 5000);

    return () => {
      alive = false;
      if (scrollSaveFrame !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(scrollSaveFrame);
      }
      scrollSaveFrame = null;
      cancelWindowScrollRestore();
      window.removeEventListener('scroll', onWindowScroll);
      unsubWords();
      unsubFlashcards();
      unsubStats();
      unsubSpaces();
      unsubPlanner();
      unsubProviders();
      unsubTrash();
      unsubNotifications();
      unsubAccount();
      unsubSync();
      clearInterval(syncClock);
      if (routeLoadingTimer !== undefined) {
        clearTimeout(routeLoadingTimer);
        routeLoadingTimer = undefined;
      }
      if (alertDebounceTimer !== null) clearTimeout(alertDebounceTimer);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('keydown', onGlobalKeydown);
      window.removeEventListener(TOUR_OPEN_EVENT, onTourOpen);
      window.removeEventListener('compositionstart', onCompositionStart, true);
      window.removeEventListener('compositionend', onCompositionEnd, true);
      window.removeEventListener('keydown', onImeKeyDownCapture, true);
      if (idleId && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
      clearTimeout(pdfReblockTimer);
    };
  });
</script>

<div
  class="app-shell"
  data-atlas={atlasSpace}
  data-study-page={atlas && !compact ? route.name : undefined}
  class:is-reader={isReader}
  class:is-android={androidShell}
  class:is-rail-expanded={androidShell && androidFormFactor === 'tablet-landscape' && androidRailExpanded}
  class:has-titlebar={desktopShell}
  class:focus-titlebar-hidden={desktopShell && isReader && readerFocusMode}
>
  {#snippet sideNavLeading(item: { key: string | number })}
    {@const meta = navMetaFor(item.key)}
    {#if meta}<Icon name={meta.icon} size={18} />{/if}
  {/snippet}
  {#snippet sideNavTrailing(item: { key: string | number })}
    {@const meta = navMetaFor(item.key)}
    {#if meta?.name === 'spaces' && cardsDueBadgeText}
      <b class="nav-badge is-due" title={`${cardsDueTotal} 张知识闪卡待复习`} aria-label={`${cardsDueTotal} 张知识闪卡待复习`}>{cardsDueBadgeText}</b>
    {/if}
    {#if meta?.name === 'english' && wordsDueBadgeText}
      <b class="nav-badge is-due" title={`${wordsDueTotal} 个英语生词待复习`} aria-label={`${wordsDueTotal} 个英语生词待复习`}>{wordsDueBadgeText}</b>
    {/if}
  {/snippet}
  {#if desktopShell}
    <DesktopTitlebar focusHidden={isReader && readerFocusMode} />
  {/if}
  {#if showSolarJourney}
    <SolarJourneyBackdrop phase={solarPhase} showSun={showSolarSun} />
  {/if}
  {#if atlas && activeSpacesNavKey && !isReader && route.name !== 'lesson'}
    <div class="space-scene" data-space={activeSpacesNavKey} aria-hidden="true"></div>
  {/if}

  <!-- The page's own scrollbar gives way to a clear glass thumb at every width (not in the reader,
       which scrolls its own panes, and not on Android where native touch scrolling is used). -->
  {#if !isReader && !androidShell}
    {#await import('./components/glass/GlassScrollThumb.svelte') then thumb}
      <thumb.default bottom={compact ? 60 : 0} />
    {/await}
  {/if}
  {#if !isReader && androidShell}
    <AndroidShellNav
      formFactor={androidFormFactor}
      currentSection={route.name === 'android-motion-lab' ? 'android-motion-lab' : (route.name === 'notifications' ? 'notifications' : (currentSection ?? 'today'))}
      {isMainPage}
      online={offline.online}
      {wordsDueBadgeText}
      {cardsDueBadgeText}
      {alertBadgeText}
      {unreadAlerts}
      railExpanded={androidRailExpanded}
      onToggleRail={() => (androidRailExpanded = !androidRailExpanded)}
      onBack={handleGlobalBack}
      onWarm={(key) => warmNavKey(key)}
    />
  {:else if !isReader && compact}
    <header class="compact-top" data-tour="global-topbar">
      {#if isMainPage}
        <a href="#/" class="logo-ball" aria-label="Learning OS 首页" title="Learning OS" use:lazyLiquid={LOGO_BALL_GLASS}>
          <!-- The app icon's two letters, cut out: L is the study's window frame, O the sun behind it. -->
          <svg viewBox="0 0 1024 1024" width="26" height="26" aria-hidden="true">
            <defs>
              <radialGradient id="logo-ball-sun" cx="570" cy="540" r="230" gradientUnits="userSpaceOnUse">
                <stop offset="0" stop-color="#fff4c4" />
                <stop offset="0.5" stop-color="#ffcf5c" />
                <stop offset="1" stop-color="#ff9c38" />
              </radialGradient>
            </defs>
            <circle cx="610" cy="600" r="172" fill="url(#logo-ball-sun)" />
            <path d="M250 262 Q250 196 312 196 Q374 196 374 262 V736 H690 Q772 736 812 676 Q828 652 852 664 Q878 678 866 708 Q818 868 690 868 H312 Q250 868 250 806 Z" fill="currentColor" />
          </svg>
        </a>
      {:else}
        <button
          type="button"
          class="logo-ball global-back-ball"
          aria-label="返回上一页"
          title="返回"
          onclick={handleGlobalBack}
          use:lazyLiquid={LOGO_BALL_GLASS}
        >
          <Icon name="back" size={21} />
        </button>
      {/if}
      <div class="tool-pill" role="group" aria-label="快捷工具" use:lazyLiquid={TOOL_PILL_GLASS} data-tour="global-tools">
        {#if syncIndicator}
          <button
            type="button"
            class="tool sync-dot-btn"
            class:is-syncing={syncIndicator.state === 'syncing'}
            class:is-error={syncIndicator.state === 'error'}
            class:is-warn={syncIndicator.state === 'warn'}
            class:is-offline={syncIndicator.state === 'offline'}
            title={syncIndicator.label}
            aria-label={syncIndicator.label}
            onclick={() => goToSettings('account')}
          >
            <span class="sync-dot" aria-hidden="true"></span>
          </button>
        {/if}
        {#if !offline.online}
          <span class="offline-badge" role="status" title="已导入的文章、查词和复习都能照常使用；AI 释义、翻译和网页导入需要联网">离线</span>
        {/if}
        <button type="button" class="tool" title="快速跳转与命令" aria-label="快速跳转与命令" data-tour="global-jump" onclick={() => (paletteOpen = true)}>
          <Icon name="command" size={17} />
        </button>
        {#if showIceEntry}<IceEntry host={iceHost} compact />{/if}
        <a class="tool" href="#/ice-appearance" title="Ice 形象" aria-label="Ice 形象" data-tour="global-ice" aria-current={route.name === 'ice-appearance' ? 'page' : undefined}>
          <Icon name="sparkles" size={17} />
        </a>
        <a class="tool" href="#/notifications" title="消息提醒" aria-label="消息提醒" data-tour="global-notifications" aria-current={route.name === 'notifications' ? 'page' : undefined}>
          <Icon name="bell" size={17} />
          {#if alertBadgeText}<b class="nav-badge is-due" title={`${unreadAlerts} 条未读提醒`} aria-label={`${unreadAlerts} 条未读提醒`}>{alertBadgeText}</b>{/if}
        </a>
        <a class="tool" href="#/settings" title="设置" aria-label="设置" data-tour="global-settings" aria-current={currentSection === 'settings' ? 'page' : undefined}>
          <Icon name="settings" size={17} />
        </a>
      </div>
    </header>
  {:else if !isReader}
    <header class="topbar" data-tour="global-topbar">
      <div class="brand">
        {#if isMainPage}
          <a href="#/" class="logo" aria-label="Learning OS 首页">
            <img src="favicon.svg" width="30" height="30" alt="" aria-hidden="true" />
            Learning OS
          </a>
        {:else}
          <button type="button" class="global-back" aria-label="返回上一页" title="返回上一页" onclick={handleGlobalBack}>
            <Icon name="back" size={18} /><span>返回</span>
          </button>
        {/if}
          {#if syncIndicator}
            <button
              type="button"
              class="sync-dot-btn"
              class:is-syncing={syncIndicator.state === 'syncing'}
              class:is-error={syncIndicator.state === 'error'}
              class:is-warn={syncIndicator.state === 'warn'}
              class:is-offline={syncIndicator.state === 'offline'}
              title={syncIndicator.label}
              aria-label={syncIndicator.label}
              onclick={() => goToSettings('account')}
              onmouseenter={() => void preloadView('settings')}
              onfocusin={() => void preloadView('settings')}
            >
              <span class="sync-dot" aria-hidden="true"></span>
            </button>
          {/if}
          {#if !offline.online}
            <span
              class="offline-badge"
              role="status"
              title="已导入的文章、查词和复习都能照常使用；AI 释义、翻译和网页导入需要联网"
            >
              离线
            </span>
          {/if}
      </div>
      <button class="jump" title="快速跳转与命令" aria-label="快速跳转与命令" data-tour="global-jump" onclick={() => (paletteOpen = true)}>
        <Icon name="command" size={16} /><span>快速跳转</span><kbd>{cmdShortcutLabel}</kbd>
      </button>
      <nav class="side-nav" aria-label="主导航" data-tour="global-nav">
        <div class="nav-group">
          <AnimatedBackground
            items={sideNavItems}
            active={activeSpacesNavKey}
            orientation="vertical"
            as="div"
            label="主导航"
            leading={sideNavLeading}
            trailing={sideNavTrailing}
            onhover={warmNavKey}
          />
        </div>
        <div class="nav-group is-quiet">
          <AnimatedBackground
            items={utilitySideNavItems}
            active={activeUtilityNavKey}
            orientation="vertical"
            as="div"
            label="工具导航"
            leading={sideNavLeading}
            trailing={sideNavTrailing}
            onhover={warmNavKey}
          />
        </div>
      </nav>
      <div class="utilities" data-tour="global-utilities">
        {#if showIceEntry}<IceEntry host={iceHost} />{/if}
        <a class="destination" href="#/ice-appearance" aria-label="Ice 形象" data-tour="global-ice" aria-current={route.name === 'ice-appearance' ? 'page' : undefined} onmouseenter={() => warm('ice-appearance', '#/ice-appearance')} onfocus={() => warm('ice-appearance', '#/ice-appearance')}>
          <Icon name="sparkles" size={18} /><span>Ice 形象</span>
        </a>
        <a class="destination" href="#/notifications" aria-label="消息提醒" data-tour="global-notifications" aria-current={route.name === 'notifications' ? 'page' : undefined}>
          <Icon name="bell" size={18} /><span>消息提醒</span>
          {#if alertBadgeText}<b class="nav-badge is-due" title={`${unreadAlerts} 条未读提醒`} aria-label={`${unreadAlerts} 条未读提醒`}>{alertBadgeText}</b>{/if}
        </a>
        <a class="destination" href="#/settings" aria-label="设置" data-tour="global-settings" aria-current={currentSection === 'settings' ? 'page' : undefined}>
          <Icon name="settings" size={18} /><span>设置</span>
        </a>
      </div>
    </header>
  {/if}

  <main class="main-area" use:pageEnter={routeCommitSeq} aria-busy={routeLoading}>
    <div class="route-loading-bar" class:is-active={routeLoading} aria-hidden="true"><i></i></div>
    {#if !isReader}<HydrationBanner />{/if}
    {#if showPageBand}
      <div class="page-band" class:has-tabs={subTabs !== null} class:is-english={currentSection === 'english'}>
        {#if subTabs}
          <SegmentedTabs
            items={subTabSegments}
            value={activeSubTabKey}
            ariaLabel={currentSection === 'english' ? '英语空间' : '足迹空间'}
            role="navigation"
            class="tabs-primary reading-tabs"
            itemClass="v-tab"
            iconSize={currentSection === 'english' ? 17 : 16}
            onhover={(key) => {
              const tab = subTabs?.find((item) => item.key === key);
              if (tab) warm(tab.name, tab.hash);
            }}
          />
        {/if}
      </div>
    {/if}
    <div class="route-pane">
    {#if route.name === 'today'}
      <TodayView
        atlas={atlasSpace === 'today'}
        onOpenArticle={openArticle}
        onOpenSpace={openSpace}
        onNavigate={navigate}
        onGoReview={() => navigate('/review?tab=words')}
        onPreloadReader={preloadReaderBundle}
        onPreloadReview={() => void preloadView('review')}
        onPreloadSpaces={() => void preloadView('spaces')}
        onReplayTour={() => openTour('home')}
      />
    {:else if (route.name === 'reading' || route.name === 'library') && LoadedReadingHome}
      <LoadedReadingHome
        atlas={atlas && !compact}
        initialTab={route.name === 'reading' ? route.tab : undefined}
        initialFolder={route.name === 'reading' ? route.folder : undefined}
        onOpenArticle={openArticle}
        onGoReview={() => navigate('/review?tab=words')}
        onGoSettings={goToSettings}
        onNavigate={navigate}
        onTabChange={handleReadingTabChange}
        onFolderChange={handleReadingFolderChange}
        onPreloadReader={preloadReaderBundle}
        onPreloadReview={() => void preloadView('review')}
        onPreloadSettings={() => void preloadView('settings')}
      />
    {:else if route.name === 'read' && LoadedReader}
      <LoadedReader
        articleId={activeArticleId}
        initialPage={activeArticlePage}
        initialTab={route.tab}
        chatSessionId={route.sessionId}
        backLabel={readerOrigin.label}
        direct={directReader}
        onBack={handleReaderBack}
        onDirectBack={handleDirectReaderBack}
        onGoSettings={goToSettings}
        onOpenSpace={openSpace}
        onFocusModeChange={(on: boolean) => (readerFocusMode = on)}
        onOpenEnglishPractice={openEnglishPractice}
        readerTabs={readerTabs}
        activeReaderTabId={activeReaderTabId}
        onSelectReaderTab={selectReaderTab}
        onCloseReaderTab={handleCloseReaderTab}
        onArticleInfo={handleReaderArticleInfo}
      />
    {:else if route.name === 'spaces' && LoadedSpaces}
      <LoadedSpaces {cardsDueTotal}
        onGoCards={(spaceId?: string) =>
          navigate(spaceId ? `/review?tab=cards&space=${encodeURIComponent(spaceId)}` : '/review?tab=cards')}
        onOpenSpace={openSpace}
        create={route.create}
      />
    {:else if route.name === 'space-detail' && LoadedSpaceDetail}
      <LoadedSpaceDetail
        atlas={atlas && !compact}
        spaceId={activeSpaceId}
        initialTab={activeSpaceTab}
        initialMode={activeSpaceMode}
        initialWrongId={route.wrongId}
        initialQuestionId={route.questionId}
        initialKpId={route.kpId}
        chatSessionId={route.chatSessionId}
        onBack={() => navigate('/spaces')}
        onOpenArticle={openArticle}
        onGoSettings={goToSettings}
        onGoReview={() => navigate(`/review?tab=cards&space=${encodeURIComponent(activeSpaceId)}`)}
        onTabChange={(tab: string) => handleSpaceTabChange(activeSpaceId, tab)}
        onModeChange={(mode) => handleSpaceModeChange(activeSpaceId, mode)}
        onOpenLesson={openLessonFromSpace}
      />
    {:else if route.name === 'review' && route.tab === 'cards' && LoadedFlashcards}
      <LoadedFlashcards
        spaceId={route.spaceId}
        cardId={route.cardId}
        onOpenArticle={openArticle}
        onGoBack={leaveFlashcards}
        onReviewed={() => {
          void refreshNavCounts();
          scheduleAlertRefresh();
        }}
      />
    {:else if route.name === 'review' && route.tab !== 'cards' && LoadedReview}
      <LoadedReview
        tab={route.tab === 'words' ? 'words' : route.tab === 'books' ? 'books' : 'learn'}
        onTabChange={handleReviewTabChange}
        onOpenArticle={openArticle}
        onGoLibrary={() => navigate('/reading')}
        onGoDone={reviewCameFromToday() ? goReviewDone : undefined}
        onReviewed={() => {
          void refreshNavCounts();
          scheduleAlertRefresh();
        }}
      />
    {:else if route.name === 'words' && LoadedWords}
      <LoadedWords initialQuery={route.q} onOpenArticle={(id) => openArticle(id)} />
    {:else if route.name === 'sites' && LoadedSites}
      <LoadedSites />
    {:else if route.name === 'notifications' && LoadedNotifications}
      <LoadedNotifications
        initialTab={route.tab}
        onNavigate={navigate}
        onUpdated={() => void refreshAlerts(false)}
      />
    {:else if route.name === 'ice-appearance' && LoadedIceAppearance}
      <LoadedIceAppearance />
    {:else if route.name === 'search' && LoadedSearch}
      <LoadedSearch
        initialQuery={route.q}
        initialMode={route.mode}
        initialSpaceId={route.spaceId}
        initialTypes={route.types}
        onNavigate={navigate}
      />
    {:else if route.name === 'convert' && LoadedConvert}
      <LoadedConvert onOpenArticle={openArticle} onOpenSpace={openSpace} />
    {:else if route.name === 'settings' && LoadedSettings}
      <LoadedSettings
        group={route.focus}
        focusSection={settingsFocus}
        onFocusHandled={() => (settingsFocus = null)}
        onNavigate={navigate}
      />
    {:else if route.name === 'import' && LoadedImport}
      <LoadedImport
        onOpenArticle={(id) => openArticle(id)}
        onGoLibrary={() => navigate('/reading')}
        onGoSettings={() => goToSettings('bookmarklet')}
      />
    {:else if route.name === 'privacy' && LoadedPrivacy}
      <LoadedPrivacy onBack={() => navigate(privacyBackHash)} />
    {:else if route.name === 'glass-lab' && LoadedGlassLab}
      <LoadedGlassLab />
    {:else if route.name === 'android-motion-lab' && LoadedAndroidMotionLab}
      <LoadedAndroidMotionLab />
    {:else if route.name === 'lesson' && LoadedLesson}
      {#key route.id}
        <LoadedLesson
          lessonId={route.id}
          chatSessionId={route.chatSessionId}
          mode={route.mode}
          returnExamId={lessonReturnExamId}
          onReturnExam={handleReturnExam}
          onBack={backToLessonCourse}
          onOpenArticle={openArticle}
          onGoSettings={goToSettings}
          onNavigate={navigate}
        />
      {/key}
    {:else if route.name === 'english' && LoadedEnglish}
      {#if englishViewMounted}
        <LoadedEnglish
          atlas={atlas && !compact}
          tab={route.tab}
          onOpenArticle={openArticle}
          onGoSettings={goToSettings}
        />
      {/if}
    {:else if route.name === 'exam' && LoadedExam}
      <LoadedExam
        atlas={atlas && !compact}
        planId={route.id}
        create={route.create}
        chatSessionId={route.chatSessionId}
        returnCourse={examReturnCourse}
        onReturnCourse={handleReturnCourse}
        onNavigate={navigate}
        onOpenArticle={openArticle}
        onOpenSpace={openSpace}
        onGoSettings={goToSettings}
      />
    {:else if route.name === 'footprints' && LoadedFootprints}
      <LoadedFootprints
        atlas={atlas && !compact}
        tab={route.tab ?? 'questions'}
        noteId={route.noteId}
        inquiryId={route.inquiryId}
        memoryId={route.memoryId} spaceId={route.spaceId}
        returnTo={route.returnTo}
        onNavigate={navigate}
        onOpenArticle={openArticle}
        onGoSettings={goToSettings}
      />
    {:else if viewLoadFailure && viewLoadFailure.key === routeViewKey(route)}
      <div class="view-loading" role="alert">
        <p>{viewLoadFailure.label}加载失败，请检查网络或稍后重试。</p>
        <button type="button" class="btn btn-sm" onclick={retryViewLoad}>重试</button>
      </div>
    {:else}
      <PageLoading />
    {/if}
    </div>
  </main>

  {#if paletteModule}
    {#await paletteModule then module}
      {@const CommandPalette = module.default}
      <CommandPalette open={paletteOpen} onClose={() => paletteOpen = false} onNavigate={navigate} />
    {:catch}
      {#if paletteOpen}
        <button class="companion-hint" onclick={() => {paletteOpen = false; paletteModule = undefined;}}>快速跳转加载失败，点击关闭后重试</button>
      {/if}
    {/await}
  {/if}

  {#if aiSetupOpen}
    {#await import('./components/onboarding/ConnectAi.svelte') then module}
      <module.default onClose={() => aiSetupOpen = false} />
    {:catch}
      <button class="companion-hint" onclick={() => aiSetupOpen = false}>连接面板加载失败，点击关闭</button>
    {/await}
  {/if}

  {#if onboardingModule}
    <!-- C1/C2: first-run guide for new users, and Ice re-intro once for returning users. -->
    {#await onboardingModule then module}
      {@const Onboarding = module.default}
      <Onboarding
        mode={onboardingMode}
        onNavigate={navigate}
        onDone={() => { markWhatsNewSeen(); onboardingModule = undefined; }}
      />
    {/await}
  {/if}

  {#if whatsNewModule}
    {#await whatsNewModule then module}
      {@const UpdateNotes = module.default}
      <UpdateNotes onClose={closeWhatsNew} />
    {/await}
  {/if}

  {#if autoTour && tourModule}
    {#await tourModule then module}
      {@const HowTo = module.default}
      {#key autoTour.id}
        <HowTo id={autoTour.id} skin={atlas ? 'atlas' : 'classic'} close={finishTour} />
      {/key}
    {:catch}
      <button class="companion-hint" onclick={() => (autoTour = null)}>
        功能导览加载失败，点击关闭；其他功能不受影响
      </button>
    {/await}
  {/if}

  {#if companionHint}
    <div class="companion-hint" role="status" aria-live="polite">
      这个页面没有侧边伴学面板。{route.name === 'english' ? '可以直接向英语 Coach 提问' : desktopShell && !deskPetHidden ? '点击桌面上的 Ice' : '点击导航栏的「呼出 Ice」'}，或打开课堂、文章、考试后按 {COMPANION_SHORTCUT_LABEL} 呼出伴学。
    </div>
  {/if}

  {#if uiZoomHud !== null}
    <div class="zoom-hud" role="status" aria-live="polite">{uiZoomHud}%</div>
  {/if}

  {#if contextCompressedToast}
    <div class="context-toast" role="status" aria-live="polite">
      <span>{contextCompressedToast}</span>
      <button
        type="button"
        class="update-later"
        aria-label="关闭提示"
        onclick={() => (contextCompressedToast = '')}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  {#if gatewayCheckinToast}
    <div class="update-toast" role="status" aria-live="polite">
      <span>{gatewayCheckinToast}</span>
      <button
        type="button"
        class="update-later"
        aria-label="关闭提示"
        onclick={() => (gatewayCheckinToast = '')}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  {#if offline.updateReady}
    <div class="update-toast" role="status" aria-live="polite">
      <span>Learning OS 有新版本</span>
      <button type="button" class="update-btn" onclick={applyUpdate} disabled={offline.updating}>
        {offline.updating ? '正在更新…' : '刷新并更新'}
      </button>
      <button
        type="button"
        class="update-later"
        aria-label="稍后更新"
        onclick={() => (offline.updateReady = false)}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  {#if pendingUpdate && !updateDismissedThisRun}
    <div class="desktop-update-wrap">
      {#if updatePromptCollapsed}
        <button
          type="button"
          class="desktop-update-ball lg"
          use:lazyLiquid={{ radius: 23, bezel: 14, refraction: 26, dispersion: 0.08, blur: 1.5, elastic: true }}
          aria-label={`Learning OS 有新版本 ${pendingUpdate.version}，展开更新提示`}
          title={`Learning OS 有新版本 ${pendingUpdate.version}`}
          onclick={() => rememberUpdateCollapsed(false)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v12" /><path d="m7 11 5 5 5-5" /><path d="M5 20h14" />
          </svg>
          <span class="update-ball-dot" aria-hidden="true"></span>
        </button>
      {:else}
        <div class="desktop-update-prompt lg" use:lazyLiquid={{ radius: 20 }} role="status" aria-live="polite">
          <div class="update-prompt-head">
            <span class="update-prompt-mark" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3v12" /><path d="m7 11 5 5 5-5" /><path d="M5 20h14" />
              </svg>
            </span>
            <strong class="update-prompt-title">Learning OS 有新版本 {pendingUpdate.version}</strong>
            <button
              type="button"
              class="update-collapse-btn"
              aria-label="把更新提示收成圆球"
              title="收起"
              onclick={() => rememberUpdateCollapsed(true)}
            >
              <Icon name="chevron-down" size={15} />
            </button>
          </div>

          {#if updateNotesOpen}
            <div class="update-notes">{pendingUpdate.notes || '这一版没有填写更新说明。'}</div>
          {/if}

          {#if updateStage === 'downloading' || updateStage === 'confirm' || updateStage === 'installing'}
            <div class="update-progress-row">
              <div
                class="update-progress-track"
                role="progressbar"
                aria-label="正在下载更新"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={updateProgressTotal > 0 ? updatePercent() : undefined}
              >
                <i
                  class:is-indeterminate={updateProgressTotal <= 0}
                  style="width: {updateProgressTotal > 0 ? Math.max(4, updatePercent()) : 30}%"
                ></i>
              </div>
              <span class="update-progress-text">
                {#if updateStage === 'downloading'}
                  {updateProgressTotal > 0 ? `正在下载更新… ${updatePercent()}%` : '正在下载更新…'}
                {:else if updateStage === 'confirm'}
                  下载完成
                {:else}
                  正在安装并自动重启…
                {/if}
              </span>
            </div>
          {/if}

          {#if updateStage === 'confirm'}
            <p class="update-confirm-note">下载完成，等待确认安装…</p>
          {:else if updateStage === 'installing'}
            <p class="update-confirm-note">正在安装并自动重启，请稍候…</p>
          {:else if updateStage === 'error'}
            <p class="update-error" role="alert">{updateError}</p>
            <div class="update-actions">
              <button type="button" class="btn btn-primary btn-sm" onclick={() => void beginDesktopUpdate()}>重试</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick={dismissDesktopUpdateForRun}>稍后</button>
            </div>
          {:else if updateStage === 'downloading'}
            <p class="update-confirm-note">下载完成后会请你确认再安装。</p>
          {:else if updateStage === 'idle'}
            <div class="update-actions">
              <button
                type="button"
                class="update-notes-toggle"
                aria-expanded={updateNotesOpen}
                onclick={() => (updateNotesOpen = !updateNotesOpen)}
              >
                {updateNotesOpen ? '收起更新内容' : '查看更新内容'}
              </button>
              <span class="update-actions-spacer"></span>
              <button type="button" class="btn btn-ghost btn-sm" onclick={dismissDesktopUpdateForRun}>稍后</button>
              <button type="button" class="btn btn-primary btn-sm" onclick={() => void beginDesktopUpdate()}><Icon name="sync" size={16} />现在更新</button>
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <dialog
      bind:this={updateConfirmDialog}
      class="update-confirm-dialog"
      aria-label="确认安装更新"
      oncancel={(event) => {
        event.preventDefault();
        cancelDesktopInstall();
      }}
      onclose={() => (document.activeElement as HTMLElement | null)?.blur()}
    >
      <div class="update-confirm-card lg" use:lazyLiquid={{ radius: 22 }}>
        <div class="update-confirm-head">
          <span class="update-prompt-mark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v12" /><path d="m7 11 5 5 5-5" /><path d="M5 20h14" />
            </svg>
          </span>
          <strong class="update-confirm-title">安装 Learning OS {pendingUpdate.version}？</strong>
        </div>
        <p class="update-confirm-note">更新已下载并通过校验。确认后会关闭当前窗口，自动完成安装并重新打开 Learning OS，学习数据不受影响。</p>
        <div class="update-confirm-actions">
          <button type="button" class="btn btn-ghost btn-sm" onclick={cancelDesktopInstall}>稍后再说</button>
          <button type="button" class="btn btn-primary btn-sm" onclick={confirmDesktopInstall}><Icon name="rotate" size={16} />立即安装并重启</button>
        </div>
      </div>
    </dialog>
  {/if}

  <dialog bind:this={moreDialog} class="more-sheet" aria-label="更多功能" tabindex="-1"
    onclose={() => (document.activeElement as HTMLElement | null)?.blur()}>
    <div class="sheet-title">
      <strong>更多功能</strong>
      <button class="sheet-close" aria-label="关闭" onclick={() => moreDialog.close()} use:lazyLiquid={LOGO_BALL_GLASS}><Icon name="close" /></button>
    </div>
    <div class="group-label">随手</div>
    <div class="sheet-links">
      {#each utilityNav as item}
        <a class="destination" href={item.hash} onclick={() => moreDialog.close()}>
          <Icon name={item.icon} />{item.label}
        </a>
      {/each}
    </div>
    <div class="group-label">个人</div>
    <div class="sheet-links">
      <a class="destination" href="#/ice-appearance" onclick={() => moreDialog.close()}>
        <Icon name="sparkles" />Ice 形象
      </a>
      <a class="destination" href="#/notifications" onclick={() => moreDialog.close()}>
        <Icon name="bell" />消息提醒{#if alertBadgeText}<b class="nav-badge is-due" title={`${unreadAlerts} 条未读提醒`} aria-label={`${unreadAlerts} 条未读提醒`}>{alertBadgeText}</b>{/if}
      </a>
      <a class="destination" href="#/settings" onclick={() => moreDialog.close()}><Icon name="settings" />设置</a>
    </div>
    <button class="btn" onclick={() => { moreDialog.close(); paletteOpen = true; }}>
      <Icon name="command" size={16} />快速跳转与命令
    </button>
  </dialog>

  <nav class="bottom-tabs" aria-label="主导航" data-tour="global-nav">
    {#if bottomTabIndex >= 0}
      <span
        class="tab-indicator"
        aria-hidden="true"
        style:transform={`translate3d(${bottomIndicatorIndex * 100}%, 0, 0)`}
      >
        <span class="tab-indicator-pill"></span>
      </span>
    {/if}
    {#each spacesNav as item}
      <a
        href={item.hash}
        class="tab-item"
        class:is-active={currentSection === item.section}
        aria-current={currentSection === item.section ? 'page' : undefined}
        ontouchstart={() => warm(item.name, item.hash)}
      >
        <span class="tab-icon-wrap">
          <Icon name={item.icon} size={19} />
          {#if item.name === 'spaces' && cardsDueBadgeText}
            <span class="tab-badge is-due" title={`${cardsDueTotal} 张知识闪卡待复习`} aria-label={`${cardsDueTotal} 张知识闪卡待复习`}>{cardsDueBadgeText}</span>
          {:else if item.name === 'english' && wordsDueBadgeText}
            <span class="tab-badge is-due" title={`${wordsDueTotal} 个英语生词待复习`} aria-label={`${wordsDueTotal} 个英语生词待复习`}>{wordsDueBadgeText}</span>
          {/if}
        </span>
        <span class="tab-label">{item.label}</span>
      </a>
    {/each}

    <button
      type="button"
      class="tab-item"
      data-tour="bottom-more"
      class:is-active={currentSection === 'utility' || currentSection === 'settings'}
      aria-haspopup="dialog"
      onclick={openMoreSheet}
    >
      <span class="tab-icon-wrap">
        <Icon name="more" size={19} />
        {#if unreadAlerts > 0}
          <span class="tab-dot" aria-hidden="true"></span>
        {/if}
      </span>
      <span class="tab-label">更多</span>
    </button>
  </nav>

  <!-- Root-level Ice host: survives route changes, owns the conversation panel and executes UI effects. -->
  {#if desktopShell && IceDeskBridge}
    <IceDeskBridge />
  {/if}
  <!-- Global file-drop saver: any page accepts files dropped from the OS and asks where to file them. -->
  {#if FileDropSaver}
    <FileDropSaver onNavigate={navigate} />
  {/if}
  {#if IceHost}
    <IceHost route={route} onNavigate={navigateForIce} onBeforeNavigate={prepareIceNavigation} bind:this={iceHost} />
  {/if}
</div>

<style>
  .app-shell {
    --tabbar-height: 60px;
    --side: clamp(208px, 16vw, 252px);
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    position: relative;
    isolation: isolate;
  }
  @media screen {
    .space-scene {
      position: fixed;
      inset: 0;
      pointer-events: none;
      background: center / cover no-repeat;
      opacity: .44;
      mask-image: linear-gradient(100deg, #000b, #0007 32%, #0007 65%, #000);
    }
    :global([data-theme='dark']) .space-scene { opacity: .28; }
    .space-scene[data-space="today"] { background-image: url('/images/atlas-today.webp'); }
    .space-scene[data-space="spaces"] { background-image: url('./assets/scenes/courses.webp'); }
    .space-scene[data-space="reading"] { background-image: url('./assets/scenes/reading.webp'); }
    .space-scene[data-space="english"] { background-image: url('./assets/scenes/english.webp'); }
    .space-scene[data-space="exam"] { background-image: url('./assets/scenes/exams.webp'); }
    .space-scene[data-space="footprints"] { background-image: url('./assets/scenes/footprints.webp'); }
  }
  .app-shell.has-titlebar {
    padding-top: var(--titlebar-h);
  }
  /* L2: focus mode gives the reading surface the very top of the window. */
  .app-shell.has-titlebar.focus-titlebar-hidden {
    padding-top: 0;
  }
  .app-shell:not(.is-reader) {
    padding-left: var(--side);
    --page-gutter: clamp(22px, 3.6vw, 58px);
    background: color-mix(in srgb, var(--paper) 46%, var(--paper-2));
  }
  .topbar {
    position: fixed;
    inset: var(--titlebar-h, 0px) auto 0 0;
    z-index: 25;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    background: var(--paper-2);
    width: var(--side);
    padding: 28px 16px 18px;
    border-right: 1px solid var(--glass-edge);
    gap: 25px;
  }
  .brand, .logo, .destination, .jump {
    display: flex;
    align-items: center;
    text-decoration: none;
    gap: 10px;
  }
  .brand { padding-left: 7px; gap: 3px; flex-wrap: wrap; }
  .logo { font-size: 20px; font-weight: 750; letter-spacing: -0.75px; }
  .global-back { display: inline-flex; align-items: center; gap: 7px; border: 0; background: transparent; color: var(--ink-2); font: inherit; font-size: 14px; font-weight: 600; padding: 7px 10px; border-radius: 9px; cursor: pointer; }
  .global-back:hover { background: var(--nav-hover); color: var(--ink); }
  .global-back:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .sync-dot-btn { padding: 6px; }
  .sync-dot { display: block; width: 8px; height: 8px; border-radius: 50%; background: #2ba882; }
  .is-syncing .sync-dot { background: var(--accent); }
  .is-offline .sync-dot { background: var(--ink-3); }
  .is-error .sync-dot, .is-warn .sync-dot { background: var(--danger); }
  .offline-badge { font-size: 11px; color: var(--ink-2); }
  .jump {
    border-radius: 9px;
    padding: 8px 10px;
    font-size: 13px;
    color: var(--ink-2);
    background: color-mix(in srgb, var(--paper) 66%, var(--paper-2));
    flex-shrink: 0;
  }
  kbd { font: 11px var(--sans); padding: 0 4px; background: var(--paper-2); border: 1px solid var(--rule); margin-left: auto; border-radius: 4px; }
  .nav-group + .nav-group { margin-top: 24px; }
  .nav-group.is-quiet { padding-top: 14px; border-top: 1px solid var(--glass-edge); }
  .nav-group.is-quiet :global(.motion-nav-item) { height: 36px; min-height: 36px; font-size: 13px; color: var(--ink-3); }
  .nav-group.is-quiet :global(.motion-nav-item.is-active) { color: var(--green-700); }
    .group-label { color: var(--ink-3); font-size: 12px; padding: 0 13px 6px; }
  .destination {
    position: relative;
    height: 42px;
    padding: 0 13px;
    gap: 13px;
    font-size: 14px;
    color: var(--ink-2);
    border-radius: 9px;
    margin-block: 2px;
  }
  .destination:hover, .jump:hover { background: var(--nav-hover); color: var(--ink); }
  .destination[aria-current] { background: var(--primary-wash); color: var(--green-700); font-weight: 650; }
  .destination b { margin-left: auto; padding: 0 7px; color: var(--btn-fg); background: var(--btn-bg); font-size: 11px; border-radius: 20px; }
  /* Numeric badges are reserved for due/unread queues (待复习/未读); totals stay plain text. */
  .destination b.nav-badge:not(.is-due), .tool b.nav-badge:not(.is-due) { color: var(--ink-2); background: var(--glass-fill); }
  .side-nav :global(.motion-nav-item b.nav-badge:not(.is-due)) { color: var(--ink-2); background: var(--glass-fill); }
  .utilities { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--glass-edge); }
  .page-band {
    width: 100%;
    max-width: var(--content-max);
    margin: 0 auto;
    padding: 0 var(--page-gutter);
    height: var(--page-band-h, 56px);
    display: flex;
    align-items: center;
    flex: none;
  }
  .page-band.is-english {
    height: auto;
    min-height: 66px;
    padding-top: 8px;
    padding-bottom: 6px;
  }
  .main-area {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  .route-pane {
    min-width: 0;
  }
  .route-loading-bar {
    position: absolute;
    top: 0;
    left: calc(max(0px, (100% - var(--content-max, 1120px)) / 2) + var(--page-gutter, 24px));
    right: calc(max(0px, (100% - var(--content-max, 1120px)) / 2) + var(--page-gutter, 24px));
    height: 2px;
    overflow: hidden;
    border-radius: 999px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 140ms ease;
    z-index: 6;
  }
  .route-loading-bar.is-active {
    opacity: 1;
  }
  .route-loading-bar i {
    display: block;
    width: 34%;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, transparent, var(--accent), transparent);
    transform: translateX(-120%);
    animation: none;
  }
  .route-loading-bar.is-active i {
    animation: route-loading-sweep 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }
  @keyframes route-loading-sweep {
    to {
      transform: translateX(320%);
    }
  }

  .view-loading {
    max-width: var(--content-max);
    margin: 0 auto;
    padding: 64px 24px;
    text-align: center;
    font-size: 14px;
    color: var(--ink-3);
  }

  .update-toast {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    z-index: 60;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 8px 8px 18px;
    border-radius: 16px;
    background: var(--card);
    color: var(--ink);
    border: var(--hairline, 1px) solid var(--rule);
    box-shadow: 0 18px 40px -18px rgba(20, 20, 40, 0.45);
    font-size: 14px;
    white-space: nowrap;
  }

  .zoom-hud {
    position: fixed;
    left: 50%;
    top: 18px;
    transform: translateX(-50%);
    z-index: 90;
    padding: 7px 16px;
    border-radius: 999px;
    background: var(--card);
    color: var(--ink);
    border: var(--hairline, 1px) solid var(--rule);
    box-shadow: 0 14px 34px -16px rgba(20, 20, 40, 0.45);
    backdrop-filter: blur(14px) saturate(1.2);
    font-size: 14px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.01em;
    pointer-events: none;
  }

  .context-toast {
    position: fixed;
    left: 50%;
    top: 68px;
    transform: translateX(-50%);
    z-index: 89;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: min(560px, calc(100vw - 32px));
    padding: 8px 8px 8px 16px;
    border-radius: 14px;
    background: var(--card);
    color: var(--ink);
    border: var(--hairline, 1px) solid var(--rule);
    box-shadow: 0 16px 36px -18px rgba(20, 20, 40, 0.4);
    backdrop-filter: blur(14px) saturate(1.2);
    font-size: 13px;
    line-height: 1.45;
  }

  .companion-hint {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    z-index: 60;
    max-width: min(520px, calc(100vw - 32px));
    padding: 10px 16px;
    border-radius: 14px;
    background: var(--card);
    color: var(--ink-2);
    border: var(--hairline, 1px) solid var(--rule);
    box-shadow: 0 18px 40px -18px rgba(20, 20, 40, 0.45);
    font-size: 13.5px;
    line-height: 1.5;
  }

  .update-btn {
    border: 0;
    border-radius: 8px;
    padding: 8px 14px;
    font: inherit;
    font-weight: 600;
    background: var(--btn-bg);
    color: var(--btn-fg);
    cursor: pointer;
  }

  .update-btn:hover {
    background: var(--btn-hover-bg);
  }

  .update-btn:disabled {
    opacity: 0.7;
    cursor: default;
  }

  .update-later {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-2);
    cursor: pointer;
  }

  .update-later:hover {
    background: var(--surface-subtle, var(--paper));
  }

  /* Round 3: desktop auto-update prompt (liquid glass, bottom-right, collapses to a ball). */
  .desktop-update-wrap {
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 65;
    display: flex;
    justify-content: flex-end;
    pointer-events: none;
  }
  .desktop-update-wrap > * {
    pointer-events: auto;
  }
  .desktop-update-ball {
    position: relative;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    border: 0;
    --lg-tint: color-mix(in srgb, var(--glass-fill) 50%, transparent);
    color: var(--ink);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .update-ball-dot {
    position: absolute;
    top: 8px;
    right: 9px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-cyan);
    box-shadow: 0 0 0 2px var(--paper-2, #fff);
  }
  .desktop-update-prompt {
    width: min(360px, calc(100vw - 32px));
    padding: 14px 16px;
    border-radius: 20px;
    --lg-tint: color-mix(in srgb, var(--glass-fill) 74%, transparent);
    color: var(--ink);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .update-prompt-head {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .update-prompt-mark {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    flex: none;
    background: var(--primary-wash);
    color: var(--brass-ink);
  }
  .update-prompt-title {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    font-weight: 700;
    line-height: 1.4;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .update-collapse-btn {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--ink-2);
    flex: none;
  }
  .update-collapse-btn:hover {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: var(--ink);
  }
  .update-notes {
    max-height: 160px;
    overflow: auto;
    padding: 9px 11px;
    border-radius: 10px;
    background: var(--mat-well, color-mix(in srgb, var(--ink) 5%, transparent));
    color: var(--ink-2);
    font-size: 12.5px;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .update-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .update-actions-spacer {
    flex: 1;
  }
  .update-notes-toggle {
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--brass-ink);
    padding: 4px 2px;
    border-radius: 6px;
  }
  .update-notes-toggle:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .update-progress-row {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .update-progress-track {
    height: 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--ink) 10%, transparent);
    overflow: hidden;
  }
  .update-progress-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--color-cyan);
    transition: width 160ms linear;
  }
  .update-progress-track i.is-indeterminate {
    animation: update-indeterminate 1.1s ease-in-out infinite;
  }
  @keyframes update-indeterminate {
    0% { transform: translateX(-110%); }
    100% { transform: translateX(360%); }
  }
  .update-progress-text {
    font-size: 12px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }
  .update-confirm-note {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink);
  }
  .update-error {
    margin: 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--danger);
  }
  .update-confirm-dialog {
    margin: auto;
    width: min(420px, calc(100vw - 32px));
    max-width: none;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--ink);
    overflow: visible;
  }
  .update-confirm-dialog:focus {
    outline: none;
  }
  .update-confirm-dialog::backdrop {
    background: #101e3466;
  }
  .update-confirm-card {
    padding: 18px 20px;
    border-radius: 22px;
    --lg-tint: color-mix(in srgb, var(--glass-fill) 78%, transparent);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .update-confirm-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .update-confirm-title {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.45;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .update-confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    .update-progress-track i.is-indeterminate {
      animation: none;
      opacity: 0.6;
    }
  }
  @media (max-width: 900px) {
    .desktop-update-wrap {
      right: 12px;
      bottom: calc(var(--tabbar-height) + 12px + env(safe-area-inset-bottom));
    }
  }

  /* E1: 「更多」 is a whole card floating in the window, all four corners round, never cut off. */
  .more-sheet {
    margin: auto;
    width: min(540px, calc(100% - 32px));
    max-width: none;
    max-height: calc(100dvh - var(--titlebar-h, 0px) - 32px);
    overflow-y: auto;
    border: none;
    border-radius: 26px;
    background: var(--paper-2);
    color: var(--ink);
    padding: 18px 22px 22px;
    box-shadow: 0 24px 60px -20px rgba(19, 57, 106, 0.45);
  }
  .more-sheet:focus { outline: none; }
  .more-sheet::backdrop { background: #101e3466; }
  .sheet-title { display: flex; justify-content: space-between; align-items: center; font-size: 18px; }
  .sheet-close {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--ink);
    --lg-tint: color-mix(in srgb, var(--glass-fill) 50%, transparent);
  }
  .sheet-close:hover { --lg-tint: color-mix(in srgb, var(--glass-fill) 85%, transparent); }

  /* E1: the narrow window's top — a logo ball and a tool pill floating in clear glass.
     It scrolls away with the page (not sticky) so the translucent logo can never cover a
     word-card header or other content passing underneath. */
  .compact-top {
    position: relative;
    z-index: 25;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px var(--page-gutter, 18px) 6px;
    pointer-events: none;
  }
  .logo-ball, .tool-pill { pointer-events: auto; }
  .logo-ball, .tool-pill { --lg-tint: color-mix(in srgb, var(--glass-fill) 50%, transparent); }
  .logo-ball {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--color-cyan);
    text-decoration: none;
  }
  .logo-ball svg { translate: -1px -1px; }
  .logo-ball:hover { --lg-tint: color-mix(in srgb, var(--glass-fill) 85%, transparent); }
  .global-back-ball { border: 0; padding: 0; background: transparent; font: inherit; color: var(--ink-2); cursor: pointer; }
  .global-back-ball:hover { color: var(--ink); }
  .tool-pill {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: 99px;
  }
  .tool {
    position: relative;
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: var(--ink-2);
    text-decoration: none;
  }
  .tool:hover { background: color-mix(in srgb, var(--paper-2) 70%, transparent); color: var(--ink); }
  .tool[aria-current] { background: var(--primary-wash); color: var(--green-700); }
  .tool b { position: absolute; top: 0; right: -2px; font-size: 9px; padding: 0 4px; border-radius: 20px; color: var(--btn-fg); background: var(--btn-bg); }
  .tool-pill .offline-badge { padding: 0 6px; }
  .more-sheet .group-label { padding: 16px 0 4px; }
  .sheet-links { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .sheet-links .destination { padding-inline: 10px; gap: 8px; background: var(--paper); }
  .sheet-links b { padding: 0 4px; }
  .more-sheet .btn { margin-top: 20px; width: 100%; }
  .is-reader:has(:global(.reader-page.immersive)) .bottom-tabs { display:none; }
  .is-reader:has(:global(.reader-page.immersive)) .main-area { padding-bottom:0; }
  /* The reader gives the reserved scrollbar track back to the page (it has its own glass thumb). */
  :global(html:has(.reader-page)) { scrollbar-gutter:auto; }
  .bottom-tabs {
    display: none;
  }

  @media print {
    .app-shell:not(.is-reader) { padding-left: 0; }
    .page-band { display: none; }
  }
  @media (min-width: 720px) {
    .is-reader .bottom-tabs { display: none; }
    .is-reader .main-area { padding-bottom: 0; }
  }
  @media (max-width: 900px) {
    .app-shell:not(.is-reader) { padding-left: 0; --page-gutter: 18px; }
    .topbar {
      position: relative;
      flex-direction: row;
      align-items: center;
      width: 100%;
      border: none;
      border-bottom: 1px solid var(--rule);
      padding: 8px 12px;
      gap: 2px;
      overflow: visible;
    }
    .logo { font-size: 17px; gap: 7px; }
    .logo img { width: 25px; height: 25px; }
    .side-nav, .utilities span, .jump span, kbd { display: none; }
    .utilities { display: flex; margin: 0; padding: 0; border: none; }
    .jump { margin-left: auto; background: none; }
    .destination { padding: 10px; height: 36px; margin: 0; }
    .destination b { position: absolute; top: 0; right: -4px; font-size: 9px; padding: 0 4px; }
    .main-area { padding-bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom)); }
    .update-toast, .companion-hint { bottom: calc(var(--tabbar-height) + 12px + env(safe-area-inset-bottom)); }
    .page-band { padding: 0 12px; }
    .bottom-tabs {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 35;
      height: calc(var(--tabbar-height) + env(safe-area-inset-bottom));
      padding-bottom: env(safe-area-inset-bottom);
      background: var(--paper-2);
      border-top: 1px solid var(--rule);
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      isolation: isolate;
    }

    .tab-indicator {
      position: absolute;
      top: 4px;
      left: 0;
      width: calc(100% / 7);
      height: 34px;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 0;
      will-change: transform;
    }

    .tab-indicator-pill {
      width: 54px;
      height: 28px;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(232, 243, 255, 0.86) 100%);
      border: var(--hairline, 1px) solid rgba(255, 255, 255, 0.92);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.98),
        0 4px 12px -4px rgba(19, 57, 106, 0.16);
    }

    :global([data-theme='dark']) .tab-indicator-pill {
      background: linear-gradient(180deg, rgba(125, 211, 252, 0.22) 0%, rgba(125, 211, 252, 0.12) 100%);
      border-color: rgba(125, 211, 252, 0.28);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.14),
        0 4px 12px -4px rgba(0, 0, 0, 0.4);
    }

    .tab-item {
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      color: var(--ink-2);
      text-decoration: none;
      font-size: 11px;
      font-weight: 500;
      transition:
        color 160ms ease,
        transform var(--lo-dur-spring-bouncy, 280ms) var(--lo-spring-bouncy, ease);
    }

    .tab-item:active {
      transform: scale(0.96);
      transition-duration: 90ms;
      transition-timing-function: cubic-bezier(0.2, 0, 0, 1);
    }

    .tab-item:hover {
      text-decoration: none;
    }

    .tab-item.is-active {
      color: var(--green-700);
      font-weight: 600;
    }

    .tab-icon-wrap {
      position: relative;
      display: inline-flex;
      isolation: isolate;
      transition: transform var(--lo-dur-spring-bouncy, 280ms) var(--lo-spring-bouncy, ease);
    }

    .tab-item.is-active .tab-icon-wrap {
      transform: translateY(-1.5px) scale(1.06);
    }

    /* E1: keyboard focus rings the same pill area; the moving spring pill supplies the active fill. */
    .tab-icon-wrap::before {
      content: '';
      position: absolute;
      inset: -4px -15px;
      z-index: -1;
      border-radius: 99px;
      background: transparent;
      transition: box-shadow 180ms ease;
    }
    .tab-item:focus-visible { outline: none; }
    .tab-item:focus-visible .tab-icon-wrap::before { box-shadow: 0 0 0 2px var(--accent); }

    .tab-badge {
      position: absolute;
      top: -4px;
      right: -12px;
      min-width: 16px;
      height: 15px;
      padding: 0 4px;
      border-radius: 99px;
      font-size: 10px;
      font-weight: 700;
      line-height: 15px;
      text-align: center;
      background: var(--green-wash);
      color: var(--green-800);
    }

    .tab-badge.is-due {
      background: var(--btn-bg);
      color: var(--btn-fg);
    }

    .tab-dot {
      position: absolute;
      top: -2px;
      right: -4px;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--danger);
      box-shadow: 0 0 0 1.5px var(--paper);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .route-loading-bar {
      transition: none;
    }
    .route-loading-bar.is-active i {
      animation: none;
      transform: none;
      width: 100%;
      opacity: 0.6;
    }
    .tab-indicator {
      will-change: auto;
    }
    .tab-item,
    .tab-icon-wrap {
      transition: none;
    }
    .tab-item:active {
      transform: none;
    }
    .tab-item.is-active .tab-icon-wrap {
      transform: none;
    }
  }
</style>

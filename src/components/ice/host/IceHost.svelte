<script lang="ts">
  import { tick, untrack, type Snippet } from 'svelte';
  import Icon from '../../Icon.svelte';
  import {
    closeCompanion,
    COMPANION_PANEL_EVENT,
    hasCompanionToggle,
    openCompanion,
    setIceWorking
  } from '../../companionHotkey';
  import {
    clampIceOrbTop,
    defaultIceOrbPosition,
    ICE_ORB_SIZE,
    loadIceOrbPosition,
    saveIceHostExpanded,
    saveIceOrbPosition,
    type IceOrbPosition
  } from '../../companionPref';
  import {
    getLesson,
    listIceCapabilities,
    setIcePageContext,
    setIceUiHandler,
    type IcePageContext,
    type IcePageControl,
    type IceUiEffect,
    type IceUiReceipt
  } from '../../../lib';
  import IceAuthorizationCard from './IceAuthorizationCard.svelte';
  import IceOrb from './IceOrb.svelte';
  import { lazyLiquidAction } from './liquidAction';
  import type { IceAvatarVisualProps } from '../avatar/iceAvatarMachine';
  import { performElementEffect, readingHomeActions } from './actions';
  import {
    createIceEffectQueue,
    type IceEffectAdapter,
    type IceEffectQueueEvent,
    type ResolvedIceNavigation
  } from './effectQueue';
  import {
    buildIcePageContext,
    clonePageContext,
    collectInteractiveControls,
    collectVisibleItemsFromDocument,
    isElementRendered,
    isElementVisible,
    readReaderStateFromDocument,
    readSelectionText,
    type CollectedControl
  } from './pageContext';
  import { isEnglishCoachRoute, type AppRoute } from './routes';
  import type {
    IceActionOutcome,
    IceAuthorizationDecision,
    IceAuthorizationRequest,
    IceDomEffectType,
    IceHostStepState,
    IceOrbVisualProps,
    IcePageAction
  } from './types';

  interface Props {
    route: AppRoute;
    /** Extra semantic page actions for the current page (reading-home actions are built in). */
    actions?: Record<string, IcePageAction>;
    /** Page-declared pending operation text (authorization waiting is added automatically). */
    pending?: string;
    /** Navigate and resolve once the app has committed the route and rendered the view. */
    onNavigate: (
      hashPath: string,
      navigation?: ResolvedIceNavigation,
      signal?: AbortSignal
    ) => Promise<void>;
    /** Optional hook before navigating (e.g. open an existing Coach session via handoff). */
    onBeforeNavigate?: (navigation: ResolvedIceNavigation) => void;
    /** Optional observer for step phase changes. */
    onStepChange?: (state: IceHostStepState) => void;
    /** Optional observer receiving the registered IceUiHandler (tests / integration seams). */
    onUiHandlerReady?: (handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null) => void;
    /** Tests may inject a lazy-panel loader to exercise failure/retry deterministically. */
    loadPanel?: () => Promise<{ default: CompanionPanelComponent }>;
    /** Optional replaceable visual for the collapsed floating Ice orb. */
    orbVisual?: Snippet<[IceOrbVisualProps]>;
    /** Optional replaceable visual for the panel header Ice/Coach avatar. */
    avatarVisual?: Snippet<[IceAvatarVisualProps]>;
    /** Desktop shell renders Ice as its own pet window, so the main window hides the orb. */
    hideOrb?: boolean;
    /** Tests may disable global Esc handling. */
    keyboard?: boolean;
  }

  let {
    route,
    actions,
    pending,
    onNavigate,
    onBeforeNavigate,
    onStepChange,
    onUiHandlerReady,
    loadPanel = () => import('../../CompanionPanel.svelte'),
    orbVisual,
    avatarVisual,
    hideOrb = false,
    keyboard = true
  }: Props = $props();

  type CompanionPanelComponent = (typeof import('../../CompanionPanel.svelte'))['default'];

  const COACH_GLASS = { radius: 18, bezel: 14, refraction: 22, dispersion: 0.08, blur: 1.5 };

  // ---- panel state ---------------------------------------------------------------------------
  let panelOpen = $state(false);
  let panelMounted = $state(false);
  let PanelComponent = $state<CompanionPanelComponent | null>(null);
  let panelLoading = $state(false);
  let panelError = $state(false);
  let panelLoadPromise: Promise<CompanionPanelComponent | null> | null = null;

  // ---- orb state -----------------------------------------------------------------------------
  function initialOrbPosition(): IceOrbPosition {
    const stored = loadIceOrbPosition();
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 720;
    if (stored) return { side: stored.side, top: clampIceOrbTop(stored.top, viewportHeight) };
    return defaultIceOrbPosition(viewportHeight);
  }
  let orbPos = $state<IceOrbPosition>(initialOrbPosition());

  // ---- step state ----------------------------------------------------------------------------
  let phase = $state<'idle' | 'running' | 'done' | 'error'>('idle');
  let stepLabel = $state('');
  let stepIndex = $state(0);
  let stepCount = $state(0);
  let runSteps = 0;
  let lastEffectEndedAt = 0;

  // ---- context state -------------------------------------------------------------------------
  let selectionText = $state<string | undefined>(undefined);
  let visibleItems = $state<string[]>([]);
  let readerArticleTitle = $state<string | undefined>(undefined);
  let readerPageNumber = $state<number | undefined>(undefined);
  let readerPageCount = $state<number | undefined>(undefined);
  let pageControls = $state<IcePageControl[]>([]);
  const controlIds = new WeakMap<Element, string>();
  let controlSeq = 0;
  let controlEntries = new Map<string, CollectedControl>();
  let contextTick = $state(0);

  // ---- authorization state -------------------------------------------------------------------
  let authRequest = $state<IceAuthorizationRequest | null>(null);
  let authLabel = $state('');
  let authResolve: ((decision: IceAuthorizationDecision) => void) | null = null;
  let authCleanup: (() => void) | null = null;

  // ---- toasts --------------------------------------------------------------------------------
  let toasts = $state<Array<{ id: number; message: string }>>([]);
  let toastSeq = 0;
  const toastTimers = new Set<ReturnType<typeof setTimeout>>();

  let coachRoute = $derived(isEnglishCoachRoute(route));
  let lessonSpaceId = $state<string | undefined>(undefined);
  let panelContext = $derived(buildContext());

  $effect(() => {
    const lessonId = route.name === 'lesson' ? route.id : undefined;
    if (!lessonId) {
      lessonSpaceId = undefined;
      return;
    }
    let cancelled = false;
    void getLesson(lessonId)
      .then((lesson) => {
        if (!cancelled) lessonSpaceId = lesson?.spaceId;
      })
      .catch(() => {
        if (!cancelled) lessonSpaceId = undefined;
      });
    return () => {
      cancelled = true;
    };
  });

  function capabilityLabelFor(name: string): string {
    try {
      const map = new Map<string, string>();
      for (const cap of [...listIceCapabilities('ice'), ...listIceCapabilities('coach')]) {
        map.set(cap.name, cap.title);
      }
      return map.get(name) ?? name;
    } catch {
      return name;
    }
  }

  function pageHasStudyBrowser(): boolean {
    return (
      route.name === 'lesson' ||
      route.name === 'space-detail' ||
      (route.name === 'exam' && Boolean(route.id) && !route.create)
    );
  }

  async function openStudyBrowser(): Promise<IceActionOutcome> {
    if (typeof window === 'undefined') return { ok: false, visible: false, message: '当前环境不支持' };
    window.dispatchEvent(new CustomEvent('ice-study-browser-command', { detail: { action: 'open' } }));
    const ready = await waitForDomCondition(() => {
      const panel = document.querySelector('.study-browser');
      return Boolean(panel && isElementVisible(panel));
    }, 2000);
    return ready
      ? { ok: true, visible: true }
      : { ok: false, visible: false, message: '网页资料面板未打开' };
  }

  // ---- current page actions --------------------------------------------------------------------
  function currentActions(): Record<string, IcePageAction> {
    const map: Record<string, IcePageAction> = {};
    if (route.name === 'reading' || route.name === 'library') {
      Object.assign(map, readingHomeActions());
    }
    if (route.name === 'read') {
      const runReaderChat = async (action: 'open' | 'focus'): Promise<IceActionOutcome> => {
        if (typeof window === 'undefined') return { ok: false, visible: false, message: '当前环境不支持' };
        window.dispatchEvent(new CustomEvent('ice-reader-chat-command', { detail: { action } }));
        if (action === 'open') {
          const ready = await waitForDomCondition(
            () => Boolean(document.querySelector('#reader-chat-input') || document.querySelector('.chat-panel')),
            1500
          );
          return ready
            ? { ok: true, visible: true }
            : { ok: false, visible: false, message: '边读边问未打开' };
        }
        const ready = await waitForDomCondition(() => {
          const input = document.querySelector<HTMLTextAreaElement>('#reader-chat-input');
          return Boolean(input && isElementVisible(input));
        }, 1800);
        const input = document.querySelector<HTMLTextAreaElement>('#reader-chat-input');
        if (!ready || !input) return { ok: false, visible: false, message: '边读边问输入框不可见' };
        input.focus();
        return { ok: true, visible: isElementVisible(input) };
      };
      map.open_reader_chat = {
        label: '展开边读边问',
        run: () => runReaderChat('open'),
        resolve: () => document.querySelector('.chat-panel')
      };
      map.focus_reader_chat = {
        label: '在边读边问输入框提问',
        run: () => runReaderChat('focus'),
        focus: () => runReaderChat('focus'),
        resolve: () => document.querySelector('#reader-chat-input')
      };
    }
    if (pageHasStudyBrowser()) {
      map.study_browser = {
        label: '打开网页资料面板',
        run: () => openStudyBrowser(),
        resolve: () => document.querySelector('.study-browser')
      };
    }
    if (actions) Object.assign(map, actions);
    if (hasCompanionToggle() && !map.open_companion) {
      map.open_companion = {
        label: '打开当前页面伴学面板',
        run: () => {
          const opened = openCompanion();
          return opened
            ? { ok: true, visible: true }
            : { ok: false, visible: false, message: '当前页面没有伴学面板' };
        }
      };
    }
    if (!coachRoute && !map.open_ice) {
      map.open_ice = {
        label: '展开 Ice 对话面板',
        run: (_params, signal) => openPanelForAction(signal)
      };
    }
    for (const [target, item] of controlEntries) {
      map[target] = {
        label: item.label,
        resolve: () => (item.element.isConnected ? item.element : null),
        run: () => runControlClick(item)
      };
    }
    return map;
  }

  function routeKey(value: AppRoute): string {
    return JSON.stringify(value);
  }

  function settleAfterClick(el: Element, beforeHash: string, beforeRouteKey: string): Promise<void> {
    return new Promise((resolve) => {
      const started = Date.now();
      const check = () => {
        const elapsed = Date.now() - started;
        const routeChanged = routeKey(route) !== beforeRouteKey;
        if (routeChanged && elapsed >= 120) {
          resolve();
          return;
        }
        const hashChanged = typeof window !== 'undefined' && window.location.hash !== beforeHash;
        if (!el.isConnected) {
          resolve();
          return;
        }
        if (hashChanged) {
          // Wait for the lazy route commit so the receipt reflects the new page's controls.
          if (elapsed >= 4500) {
            resolve();
            return;
          }
          setTimeout(check, 16);
          return;
        }
        if (elapsed >= 60) {
          resolve();
          return;
        }
        setTimeout(check, 16);
      };
      setTimeout(check, 0);
    });
  }

  async function runControlClick(item: CollectedControl): Promise<IceActionOutcome> {
    const el = item.element;
    if (!isElementRendered(el)) {
      return { ok: false, visible: false, message: '目标不可见' };
    }
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      return { ok: false, visible: true, message: '目标已禁用' };
    }
    const clickable = el as HTMLElement;
    if (typeof clickable.click !== 'function') {
      return { ok: false, visible: false, message: '目标不支持点击' };
    }
    if (!isElementVisible(el)) {
      try {
        clickable.scrollIntoView?.({ block: 'center', behavior: 'auto' });
      } catch {
        // Best-effort scroll for offscreen controls.
      }
    }
    const beforeHash = typeof window !== 'undefined' ? window.location.hash : '';
    const beforeRouteKey = routeKey(route);
    clickable.click();
    await settleAfterClick(el, beforeHash, beforeRouteKey);
    return { ok: true, visible: true };
  }

  function refreshControls(doc: Document | undefined) {
    if (!doc) {
      controlEntries = new Map();
      pageControls = [];
      return;
    }
    const raw = collectInteractiveControls(doc);
    const nextEntries = new Map<string, CollectedControl>();
    const nextControls: IcePageControl[] = [];
    for (const item of raw) {
      let target = controlIds.get(item.element);
      if (!target) {
        target = `ctl${++controlSeq}`;
        controlIds.set(item.element, target);
      }
      nextEntries.set(target, item);
      nextControls.push({
        target,
        label: item.label,
        role: item.role,
        ...(item.state ? { state: item.state } : {}),
        ...(item.hint ? { hint: item.hint } : {}),
        ...(item.disabled ? { disabled: true } : {}),
        ...(item.options?.length ? { options: [...item.options] } : {})
      });
    }
    controlEntries = nextEntries;
    pageControls = nextControls;
  }

  function sampleDom() {
    // Untracked so an effect that samples the DOM is not subscribed to the state it writes.
    untrack(() => {
      try {
        const doc = typeof document !== 'undefined' ? document : undefined;
        selectionText = readSelectionText(doc);
        visibleItems = collectVisibleItemsFromDocument(doc);
        const readerState = readReaderStateFromDocument(doc);
        readerArticleTitle = readerState.articleTitle;
        readerPageNumber = readerState.pageNumber;
        readerPageCount = readerState.pageCount;
        refreshControls(doc);
      } catch {
        // DOM sampling is best-effort; keep the previous snapshot.
      }
      contextTick++;
    });
  }

  function buildContext(): IcePageContext {
    return clonePageContext(
      buildIcePageContext({
        route,
        selection: selectionText,
        visibleItems,
        pending: authRequest ? `等待确认：${authRequest.title}` : pending,
        availablePageActions: Object.keys(currentActions()),
        articleTitle: readerArticleTitle,
        pageNumber: readerPageNumber,
        pageCount: readerPageCount,
        controls: pageControls
      })
    );
  }

  function getFreshContext(): IcePageContext {
    sampleDom();
    const context = buildContext();
    setIcePageContext(context);
    return context;
  }

  // ---- step presentation ---------------------------------------------------------------------
  function normalizeStepLabel(effect: IceUiEffect): string {
    const label = typeof effect.stepLabel === 'string' ? effect.stepLabel.trim() : '';
    if (label) return label.slice(0, 40);
    switch (effect.type) {
      case 'navigate':
        return '打开页面';
      case 'toast':
        return '提示';
      case 'request_authorization':
        return '等待确认';
      case 'open_panel':
        return '打开面板';
      case 'fill':
        return '填写内容';
      case 'focus':
        return '定位目标';
      case 'highlight':
        return '高亮目标';
      case 'scroll':
        return '滚动到目标';
      default:
        return '执行步骤';
    }
  }

  function emitHostStep() {
    onStepChange?.({ phase, stepLabel, stepIndex, stepCount });
  }

  function handleQueueStart({ effect }: IceEffectQueueEvent) {
    setIceWorking(true);
    if (Date.now() - lastEffectEndedAt > 15_000) runSteps = 0;
    runSteps += 1;
    stepIndex = runSteps;
    stepCount = 0;
    stepLabel = normalizeStepLabel(effect);
    phase = 'running';
    closeCompanion();
    if (panelOpen) setPanelOpen(false, false);
    emitHostStep();
  }

  function handleQueueFinish({
    effect,
    receipt
  }: IceEffectQueueEvent & { receipt: IceUiReceipt }) {
    lastEffectEndedAt = Date.now();
    if (receipt.ok) {
      phase = 'done';
      stepCount = runSteps;
      emitHostStep();
    } else {
      phase = 'error';
      stepLabel = normalizeStepLabel(effect);
      stepCount = Math.max(0, runSteps - 1);
      emitHostStep();
    }
    if (effectQueue.pending() <= 1) setIceWorking(false);
  }

  // ---- panel control -------------------------------------------------------------------------
  /**
   * Load the lazily imported panel, sharing one in-flight promise so concurrent open requests
   * cannot race. A failed load resolves `false` and leaves the module unloaded so retry works.
   */
  async function ensurePanelModule(): Promise<boolean> {
    if (PanelComponent) return true;
    if (panelLoadPromise) {
      const existing = await panelLoadPromise;
      return existing !== null;
    }
    panelLoading = true;
    panelError = false;
    let modulePromise: Promise<{ default: CompanionPanelComponent }>;
    try {
      modulePromise = Promise.resolve(loadPanel());
    } catch (error) {
      modulePromise = Promise.reject(error);
    }
    let promise: Promise<CompanionPanelComponent | null>;
    promise = modulePromise
      .then((mod) => {
        const component = mod?.default ?? null;
        if (!component) throw new Error('Ice 面板模块缺少默认导出');
        PanelComponent = component;
        return component;
      })
      .catch(() => {
        panelError = true;
        return null;
      })
      .finally(() => {
        // No newer load can start while this promise is tracked, so clearing unconditionally is safe.
        panelLoadPromise = null;
        panelLoading = false;
      });
    panelLoadPromise = promise;
    return (await promise) !== null;
  }

  function panelDomVisible(): boolean {
    if (!panelOpen || coachRoute || !PanelComponent) return false;
    if (typeof document === 'undefined') return true;
    const shell = document.querySelector('[data-ice-panel]');
    if (!shell) return false;
    if (shell.getAttribute('aria-hidden') === 'true') return false;
    if (!shell.classList.contains('is-open') || shell.classList.contains('is-hidden')) return false;
    return isElementVisible(shell);
  }

  async function openPanelForAction(signal?: AbortSignal): Promise<IceActionOutcome> {
    if (signal?.aborted) return { ok: false, visible: false, message: '已取消' };
    beginPanelOpen();
    const loaded = await ensurePanelModule();
    if (signal?.aborted) return { ok: false, visible: false, message: '已取消' };
    if (!loaded) return { ok: false, visible: false, message: 'Ice 面板加载失败' };
    await tick();
    if (signal?.aborted) return { ok: false, visible: false, message: '已取消' };
    if (!panelDomVisible()) return { ok: false, visible: false, message: 'Ice 面板不可见' };
    return { ok: true, visible: true };
  }

  function waitForDomCondition(
    check: () => boolean,
    timeoutMs = 500
  ): Promise<boolean> {
    if (check()) return Promise.resolve(true);
    const started = Date.now();
    return new Promise((resolve) => {
      const step = () => {
        if (check()) {
          resolve(true);
          return;
        }
        if (Date.now() - started >= timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(step, 16);
      };
      setTimeout(step, 0);
    });
  }

  function readingSectionShown(section: string): boolean {
    if (typeof document === 'undefined') return true;
    const root = document.querySelector('.main-area') ?? document;
    const tab = root.querySelector<HTMLElement>(`[role="tab"][data-tab="${section}"]`);
    if (!tab || tab.getAttribute('aria-selected') !== 'true') return false;
    const panel = root.querySelector(`[data-panel="${section}"]`);
    return isElementVisible(panel);
  }

  function setPanelOpen(open: boolean, persist = true) {
    if (open) {
      closeCompanion();
      panelMounted = true;
      panelOpen = true;
      void ensurePanelModule();
    } else {
      panelOpen = false;
    }
    if (persist) {
      saveIceHostExpanded(open);
    }
  }

  function beginPanelOpen() {
    phase = 'idle';
    stepCount = 0;
    emitHostStep();
    setPanelOpen(true, true);
  }

  function openPanelManually() {
    beginPanelOpen();
  }

  function onOrbToggle() {
    if (panelOpen) {
      setPanelOpen(false, true);
    } else {
      openPanelManually();
    }
  }

  function collapsePanel() {
    setPanelOpen(false, true);
  }

  function onStepPillClick() {
    openPanelManually();
  }

  function onPositionCommit(position: IceOrbPosition) {
    const nextTop = clampIceOrbTop(
      position.top,
      typeof window !== 'undefined' ? window.innerHeight : 720,
      ICE_ORB_SIZE
    );
    orbPos = { side: position.side, top: nextTop };
    saveIceOrbPosition(orbPos);
  }

  function focusCoachComposer() {
    if (typeof document === 'undefined') return;
    const main = document.querySelector('.main-area') ?? document;
    const candidate = Array.from(main.querySelectorAll<HTMLTextAreaElement>('textarea')).find((el) =>
      isElementVisible(el)
    );
    if (!candidate) return;
    candidate.focus();
    try {
      candidate.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch {
      // Scroll is optional.
    }
  }

  // ---- authorization -------------------------------------------------------------------------
  function finishAuthorization(decision: IceAuthorizationDecision) {
    const resolve = authResolve;
    if (!resolve) return;
    resolve(decision);
  }

  // ---- effect adapter / queue ------------------------------------------------------------------
  const adapter: IceEffectAdapter = {
    async navigate(hashPath, navigation, signal) {
      if (navigation) onBeforeNavigate?.(navigation);
      await onNavigate(hashPath, navigation, signal);
    },
    getContext: () => getFreshContext(),
    isRouteVisible: () => {
      if (typeof document === 'undefined') return true;
      const main = document.querySelector('.main-area');
      if (!main) return true;
      return main.querySelector('.view-loading') === null;
    },
    async verifyTarget(navigation) {
      if (navigation.target !== 'reading') return true;
      const section = navigation.params.section ?? 'daily';
      const shown = await waitForDomCondition(() => readingSectionShown(section));
      return shown ? true : { ok: false, message: '阅读分区未切换' };
    },
    async perform(
      type: IceDomEffectType,
      target: string,
      params: Record<string, unknown>,
      signal?: AbortSignal
    ): Promise<IceActionOutcome> {
      const action = currentActions()[target];
      if (!action) return { ok: false, visible: false, message: '当前页面没有这个动作' };
      if (type === 'open_panel') return await action.run(params, signal);
      const fn = action[type];
      if (typeof fn === 'function') return await fn(params, signal);
      const el = action.resolve?.() ?? null;
      if (!el) return { ok: false, visible: false, message: '未找到目标' };
      return performElementEffect(type, el, typeof document !== 'undefined' ? document : undefined, params);
    },
    toast(message: string) {
      const id = ++toastSeq;
      toasts = [...toasts, { id, message }].slice(-3);
      const timer = setTimeout(() => {
        toastTimers.delete(timer);
        toasts = toasts.filter((item) => item.id !== id);
      }, 3600);
      toastTimers.add(timer);
      return true;
    },
    requestAuthorization(request, signal) {
      return new Promise<IceAuthorizationDecision>((resolve) => {
        if (authResolve) {
          const previous = authResolve;
          authResolve = null;
          previous({ approved: false, message: '已拒绝' });
        }
        authCleanup?.();
        authCleanup = null;
        authRequest = request;
        authLabel = capabilityLabelFor(request.capability);
        let settled = false;
        const finish = (decision: IceAuthorizationDecision) => {
          if (settled) return;
          settled = true;
          authCleanup?.();
          authCleanup = null;
          authResolve = null;
          authRequest = null;
          authLabel = '';
          resolve(decision);
        };
        authResolve = finish;
        if (signal) {
          if (signal.aborted) {
            finish({ approved: false, message: '已取消' });
            return;
          }
          const onAbort = () => finish({ approved: false, message: '已取消' });
          signal.addEventListener('abort', onAbort, { once: true });
          authCleanup = () => signal.removeEventListener('abort', onAbort);
        }
      });
    }
  };

  const effectQueue = createIceEffectQueue(adapter, {
    onStart: handleQueueStart,
    onFinish: handleQueueFinish
  });

  // ---- effects / listeners ---------------------------------------------------------------------
  $effect(() => {
    const handler = (effect: IceUiEffect, signal?: AbortSignal) => effectQueue.enqueue(effect, signal);
    const off = setIceUiHandler(handler);
    onUiHandlerReady?.(handler);
    return () => {
      off();
      onUiHandlerReady?.(null);
    };
  });

  $effect(() => {
    // Publish a fresh context whenever route, props, authorization or sampled DOM state changes.
    void contextTick;
    void route;
    void actions;
    void pending;
    void authRequest;
    void selectionText;
    void visibleItems;
    void readerArticleTitle;
    void readerPageNumber;
    void readerPageCount;
    void pageControls;
    const context = buildContext();
    setIcePageContext(context);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ice-page-context-changed', { detail: context }));
    }
  });

  $effect(() => {
    sampleDom();
  });

  $effect(() => {
    void route;
    if (typeof window === 'undefined') return;
    let second: ReturnType<typeof setTimeout> | null = null;
    const first = setTimeout(() => {
      sampleDom();
      // Companion toggles / lazy views register shortly after the route commits.
      second = setTimeout(() => sampleDom(), 60);
    }, 0);
    return () => {
      clearTimeout(first);
      if (second) clearTimeout(second);
    };
  });

  $effect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    let selectionTimer: ReturnType<typeof setTimeout> | null = null;
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;
    let domTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSelection = () => {
      if (selectionTimer) return;
      selectionTimer = setTimeout(() => {
        selectionTimer = null;
        sampleDom();
      }, 120);
    };
    const scheduleScroll = () => {
      if (scrollTimer) return;
      scrollTimer = setTimeout(() => {
        scrollTimer = null;
        sampleDom();
      }, 180);
    };
    const scheduleDom = () => {
      if (domTimer) return;
      domTimer = setTimeout(() => {
        domTimer = null;
        sampleDom();
      }, 160);
    };
    const onReaderContext = () => sampleDom();
    const onResize = () => {
      const nextTop = clampIceOrbTop(orbPos.top, window.innerHeight, ICE_ORB_SIZE);
      if (nextTop !== orbPos.top) orbPos = { ...orbPos, top: nextTop };
      scheduleScroll();
    };
    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && document.body) {
      observer = new MutationObserver(scheduleDom);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'class',
          'style',
          'hidden',
          'disabled',
          'aria-label',
          'aria-selected',
          'aria-expanded',
          'aria-pressed',
          'aria-checked',
          'aria-disabled',
          'aria-hidden',
          'title',
          'placeholder'
        ]
      });
    }
    document.addEventListener('selectionchange', scheduleSelection);
    window.addEventListener('scroll', scheduleScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('ice-reader-context', onReaderContext);
    return () => {
      observer?.disconnect();
      document.removeEventListener('selectionchange', scheduleSelection);
      window.removeEventListener('scroll', scheduleScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('ice-reader-context', onReaderContext);
      if (selectionTimer) clearTimeout(selectionTimer);
      if (scrollTimer) clearTimeout(scrollTimer);
      if (domTimer) clearTimeout(domTimer);
    };
  });

  $effect(() => {
    if (typeof window === 'undefined') return;
    const onCompanionPanel = (event: Event) => {
      if (!(event as CustomEvent<{ open?: boolean }>).detail?.open) return;
      if (panelOpen) setPanelOpen(false, false);
    };
    window.addEventListener(COMPANION_PANEL_EVENT, onCompanionPanel);
    return () => window.removeEventListener(COMPANION_PANEL_EVENT, onCompanionPanel);
  });

  $effect(() => {
    if (!keyboard || typeof window === 'undefined' || typeof document === 'undefined') return;
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (authRequest) return; // The confirmation card owns Esc while open.
      if (document.querySelector('dialog[open]')) return;
      if (!panelOpen) return;
      event.preventDefault();
      setPanelOpen(false, true);
    };
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  });

  $effect(() => {
    if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import('../../../lib/ice/background').then(({ startIceBackgroundRunner }) => {
      if (cancelled) return;
      stop = startIceBackgroundRunner();
    }).catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  });

  $effect(() => {
    return () => {
      setIceWorking(false);
      authCleanup?.();
      authCleanup = null;
      for (const timer of toastTimers) clearTimeout(timer);
      toastTimers.clear();
    };
  });
</script>

<div class="ice-host" class:is-coach-route={coachRoute} data-ice-host>
  {#snippet panelApproval()}
    {#if authRequest}
      <IceAuthorizationCard
        request={authRequest}
        capabilityLabel={authLabel}
        onDecision={finishAuthorization}
        embedded
      />
    {/if}
  {/snippet}

  {#if panelMounted}
    <div
      class="ice-panel-shell"
      class:is-open={panelOpen && !coachRoute}
      class:is-hidden={!panelOpen || coachRoute}
      class:is-left={orbPos.side === 'left'}
      class:is-right={orbPos.side === 'right'}
      id="ice-host-panel"
      data-ice-panel
      aria-hidden={!panelOpen || coachRoute ? 'true' : undefined}
    >
      {#if PanelComponent}
        <PanelComponent
          title="Ice"
          sessionTitle="Ice 对话"
          emptyHint="问问 Ice：打开课程、查找笔记、整理复习，或直接用自然语言安排下一步。"
          spaceId={panelContext.spaceId ?? lessonSpaceId}
          lessonId={panelContext.lessonId}
          examPlanId={panelContext.examPlanId}
          articleId={panelContext.articleId}
          page={panelContext.pageNumber}
          selection={panelContext.selection}
          {avatarVisual}
          allowImages={true}
          allowFiles={true}
          approval={panelApproval}
          onClose={collapsePanel}
          onGoSettings={() => void onNavigate('/settings?tab=ai')}
        />
      {:else if panelLoading}
        <div class="ice-panel-state" role="status">正在准备 Ice 面板…</div>
      {:else if panelError}
        <div class="ice-panel-state" role="alert">
          <span>Ice 面板加载失败。</span>
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => {
              panelError = false;
              void ensurePanelModule();
            }}
          >
            重试
          </button>
        </div>
      {/if}
    </div>
  {/if}

  {#if !coachRoute}
    {#if !hideOrb}
      <IceOrb
        open={panelOpen}
        {phase}
        {stepLabel}
        {stepIndex}
        stepCount={phase === 'running' ? stepIndex : stepCount}
        side={orbPos.side}
        top={orbPos.top}
        onToggle={onOrbToggle}
        onPositionCommit={onPositionCommit}
        onOpenDetails={onStepPillClick}
        visual={orbVisual}
      />
    {/if}
  {:else}
    <button
      type="button"
      class="ice-coach-chip lg"
      use:lazyLiquidAction={COACH_GLASS}
      data-ice-coach
      aria-label="Coach 英语教练，聚焦 Coach 输入框"
      title="Coach 英语教练"
      onclick={focusCoachComposer}
    >
      <span class="ice-coach-mark" aria-hidden="true">
        <Icon name="sparkles" size={15} />
      </span>
      <span class="ice-coach-name">Coach</span>
    </button>
  {/if}

  {#if authRequest && !(panelOpen && !coachRoute && PanelComponent)}
    <IceAuthorizationCard
      request={authRequest}
      capabilityLabel={authLabel}
      onDecision={finishAuthorization}
    />
  {/if}

  <div class="ice-toasts" aria-live="polite" aria-atomic="false">
    {#each toasts as toast (toast.id)}
      <div class="ice-toast" role="status">{toast.message}</div>
    {/each}
  </div>
</div>

<style>
  .ice-host {
    position: fixed;
    inset: 0;
    z-index: 70;
    pointer-events: none;
  }
  .ice-panel-shell {
    position: fixed;
    z-index: 71;
    bottom: 20px;
    width: min(410px, calc(100vw - 112px));
    height: min(660px, calc(100dvh - 40px));
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 20px;
    border: 1px solid var(--glass-edge, var(--rule, rgba(0, 0, 0, 0.12)));
    background: var(--card, #fff);
    color: var(--ink, #1c2430);
    box-shadow: 0 28px 70px -28px rgba(16, 32, 54, 0.55), 0 4px 14px rgba(16, 32, 54, 0.12);
    pointer-events: auto;
    opacity: 1;
    transform: translateY(0) scale(1);
    transition: opacity 220ms cubic-bezier(0.22, 0.61, 0.36, 1),
      transform 220ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }
  .ice-panel-shell.is-right {
    right: 84px;
  }
  .ice-panel-shell.is-left {
    left: 84px;
  }
  .ice-panel-shell.is-hidden {
    opacity: 0;
    transform: translateY(12px) scale(0.98);
    visibility: hidden;
    pointer-events: none;
  }
  .ice-panel-shell.is-open {
    visibility: visible;
  }
  .ice-panel-state {
    min-height: 160px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 20px;
    font-size: 13px;
    color: var(--ink-2, #475467);
    text-align: center;
  }

  .ice-coach-chip {
    position: fixed;
    z-index: 72;
    right: 18px;
    bottom: 28px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 42px;
    padding: 0 14px 0 8px;
    border-radius: 999px;
    border: 1px solid var(--glass-edge, var(--rule, rgba(0, 0, 0, 0.12)));
    background: color-mix(in srgb, var(--card, #fff) 66%, transparent);
    color: var(--ink, #1c2430);
    box-shadow: 0 12px 30px -14px rgba(16, 32, 54, 0.42);
    backdrop-filter: blur(14px) saturate(1.35);
    -webkit-backdrop-filter: blur(14px) saturate(1.35);
    --lg-tint: color-mix(in srgb, var(--glass-fill, var(--paper-2, #fff)) 60%, transparent);
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    pointer-events: auto;
    transition: background-color 180ms ease, box-shadow 180ms ease;
  }
  .ice-coach-chip:hover {
    --lg-tint: color-mix(in srgb, var(--glass-fill, var(--paper-2, #fff)) 80%, transparent);
  }
  .ice-coach-chip:focus-visible {
    outline: 2px solid var(--accent, #2f6fed);
    outline-offset: 3px;
  }
  .ice-coach-mark {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--primary-wash, color-mix(in srgb, var(--green-700, #1d6b4f) 12%, transparent));
    color: var(--green-700, var(--accent, #1d6b4f));
  }

  .ice-toasts {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    z-index: 76;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    max-width: min(440px, calc(100vw - 32px));
    pointer-events: none;
  }
  .ice-toast {
    padding: 9px 16px;
    border-radius: 14px;
    background: var(--card, #fff);
    color: var(--ink, #1c2430);
    border: var(--hairline, 1px) solid var(--rule, rgba(0, 0, 0, 0.12));
    box-shadow: 0 18px 40px -18px rgba(16, 32, 54, 0.45);
    font-size: 13.5px;
    line-height: 1.5;
    text-align: center;
    overflow-wrap: anywhere;
    pointer-events: auto;
    animation: ice-toast-in 180ms ease-out;
  }
  @keyframes ice-toast-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  /* Target emphasis for highlight effects: a restrained 900ms breathing ring. */
  :global(.ice-effect-highlight) {
    animation: ice-effect-pulse 900ms ease-out;
    border-radius: 10px;
    outline: 2px solid color-mix(in srgb, var(--accent, #2f6fed) 70%, transparent);
    outline-offset: 3px;
  }
  @keyframes ice-effect-pulse {
    0% {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent, #2f6fed) 42%, transparent);
    }
    55% {
      box-shadow: 0 0 0 8px color-mix(in srgb, var(--accent, #2f6fed) 0%, transparent);
    }
    100% {
      box-shadow: 0 0 0 0 transparent;
    }
  }

  @media (max-width: 900px) {
    .ice-panel-shell {
      left: 12px;
      right: 12px;
      bottom: calc(60px + 12px + env(safe-area-inset-bottom));
      width: auto;
      height: min(68dvh, 620px);
    }
    .ice-coach-chip {
      right: 12px;
      bottom: calc(60px + 14px + env(safe-area-inset-bottom));
    }
    .ice-toasts {
      bottom: calc(60px + 12px + env(safe-area-inset-bottom));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ice-panel-shell {
      transition: none;
    }
    .ice-toast {
      animation: none;
    }
    :global(.ice-effect-highlight) {
      animation: none;
    }
  }
</style>

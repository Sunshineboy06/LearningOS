<script lang="ts">
  import { iceCue } from '../iceVoiceEvents';
  import type { Feature } from '../components/HowTo.svelte';
  import Guide from '../components/Guide.svelte';
  import MissingOriginal from '../components/MissingOriginal.svelte';
  let guide = $state<Guide>();
  let needsOriginal = $state(false);
  let retryLoad = $state(0);
  /** A PDF that still has its text but whose original file is not on this device. */
  let attachOriginalOpen = $state(false);
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    AiError,
    aiConfigured,
    continueAlignedTranslation,
    countWords,
    detectBilingualDirection,
    exportAlignedMarkdown,
    findFormRanges,
    findLinkedAlignedArticle,
    getArticle,
    getArticleBlob,
    getArticlePages,
    getArticleSummary,
    getSavedWord,
    listKnowledgePoints,
    logReading,
    lookup,
    onWordsChanged,
    readAloud,
    reconstructAlignedSourceText,
    retranslateAlignedPage,
    savedForms,
    saveLastLearningLocation,
    sentenceAt,
    speakWord,
    translateText,
    ttsSupported,
    updateArticleMeta,
    updateProgress,
    wordAtPoint,
    type AiErrorCode,
    type AlignedPageRecord,
    type AlignedParagraphPair,
    type AlignedTranslationProgress,
    type Article,
    type BilingualDirection,
    type Block,
    type EnglishCoachMode,
    type KnowledgePoint,
    type LookupResult,
    type MaterialBlob,
    type MaterialPage,
    type MaterialStudyStatus,
    type ReadAloudController,
    type TranslationResult
  } from '../lib';
  import Icon from '../components/Icon.svelte';
  import { announceSubview } from '../components/tour/tour-events';
  import StateButton from '../components/StateButton.svelte';
  import SynthesisWait from '../components/motion/SynthesisWait.svelte';
  import { pendingSummaryText } from '../components/motion/synthesisEta';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';
  import HtmlReader from '../components/reader/HtmlReader.svelte';
  import type { ReaderTab } from '../components/reader/readerTabs';
  import {
    hasSelectableText,
    normalizeSelectionText,
    selectionTextFromRange,
    type MaterialSelectionQuote
  } from '../components/reader/readerSelection';
  import { canShowReaderExercises } from '../components/reader/exerciseAvailability';
  import PdfCanvasReader from '../components/reader/PdfCanvasReader.svelte';
  import ReaderRichText from '../components/reader/ReaderRichText.svelte';
  import ResizeHandle from '../components/reader/ResizeHandle.svelte';
  import FloatingTools from '../components/reader/FloatingTools.svelte';
  import FloatingPageBar from '../components/reader/FloatingPageBar.svelte';
  import ReaderProgress from '../components/reader/ReaderProgress.svelte';
  import {
    detectHorizontalSwipe,
    horizontalWheelDirection,
    pageTurnForKey,
    pickAdjacentHeadingIndex,
    resolvePageForBlockIndex,
    verticalScrollForKey
  } from '../components/reader/readerScroll';
  import GlassScrollThumb from '../components/glass/GlassScrollThumb.svelte';
  import GlassSlider from '../components/glass/GlassSlider.svelte';
  import GlassSwitch from '../components/glass/GlassSwitch.svelte';
  import { liquid } from '../components/glass/liquid';
  import AlignedCopyModal from '../components/reader/AlignedCopyModal.svelte';
  import {
    alignedPageForBlock,
    alignedWindowPages,
    buildAlignedPairs,
    buildInlineAlignedRecords,
    retranslateInlineAlignedPage,
    runInlineAlignedTranslation
  } from '../components/reader/alignedInline';
  import type { AnchorRect } from '../components/WordCard.svelte';
  import { setReadRatio } from '../components/format';
  import { canRecordDwellRead, hasFormulaText, readingUnitsFromBlocks, setReadRatioV2 } from '../components/reader/materialText';
  import { registerCompanionToggle } from '../components/companionHotkey';
  import { readerChatDefaultOpen } from '../components/companionPref';
  import { dismissTtsPackPrompt, shouldShowTtsPackPromptNow } from '../components/ttsPrompt';
  import {
    READER_FONT_STEPS,
    readReaderFontSize,
    readReaderPaperTone,
    saveReaderFontSize,
    type ReaderPaperTone
  } from '../components/reader/readerPreferences';

  interface Props {
    articleId: string;
    initialPage?: number;
    /** ?tab=chat opens the chat pane; ?session=<id> activates that conversation. */
    initialTab?: string;
    chatSessionId?: string;
    backLabel?: string;
    direct?: boolean;
    onBack: () => void;
    /** Direct course-material links replace the current entry instead of pushing a fake back. */
    onDirectBack?: (spaceId: string) => void;
    onGoSettings: (focus?: 'ai' | 'account') => void;
    onOpenSpace?: (id: string, tab?: string) => void;
    /** L2: desktop shell hides its titlebar while focus mode is active. */
    onFocusModeChange?: (on: boolean) => void;
    /** Handoff a selection or the whole article from non-course reading to English Coach. */
    onOpenEnglishPractice?: (payload: {
      articleId: string;
      articleTitle: string;
      text: string;
      blockIndex?: number;
      page?: number;
      mode?: EnglishCoachMode;
    }) => void;
    readerTabs?: ReaderTab[];
    activeReaderTabId?: string;
    onSelectReaderTab?: (id: string) => void;
    onCloseReaderTab?: (id: string) => void;
    onArticleInfo?: (info: { id: string; title: string }) => void;
  }

  let {
    articleId, initialPage, initialTab, chatSessionId, backLabel = '书架', direct = false,
    onBack, onDirectBack, onGoSettings, onOpenSpace, onFocusModeChange, onOpenEnglishPractice,
    readerTabs, activeReaderTabId, onSelectReaderTab, onCloseReaderTab, onArticleInfo
  }: Props = $props();
  let currentReaderTabId = $derived(activeReaderTabId ?? articleId);

  interface PdfRectBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  }

  const LINE_HEIGHT_KEY = 'lo.readerLineHeight';
  /** Liquid glass for the round dock buttons (Aa, and the folded dock). */
  const BALL_GLASS = { bezel: 14, refraction: 26, dispersion: 0.08, blur: 1.5, elastic: true };
  // The immersive-mode chat handle: the same clear glass as the left ball, as a half-sphere.
  const EDGE_GLASS = { bezel: 12, refraction: 24, dispersion: 0.08, blur: 1.5, elastic: true };
  // The top capsules use the same glass as the left dock pill.
  const TOP_GLASS = { bezel: 16, refraction: 22, blur: 2 };
  const DEFAULT_LINE_HEIGHT = 1.75;
  const MIN_LINE_HEIGHT = 1.4;
  const MAX_LINE_HEIGHT = 2.2;
  const FONT_FAMILY_KEY = 'lo.readerFont';

  // v2: blocks count as read only after a real scroll (or in short single-screen articles after
  // the dwell); legacy partial keys came from counting the first screen on open.
  const READ_BLOCKS_KEY_PREFIX = 'lo.readBlocks.v2.';
  const SAMPLE_HINT_DISMISSED_KEY = 'lo.reader.sampleHintDismissed';
  const DWELL_MS = 1500;
  const DEFAULT_FONT_SIZE = 19;
  const MIN_FONT_SIZE = READER_FONT_STEPS[0];
  const MAX_FONT_SIZE = READER_FONT_STEPS[READER_FONT_STEPS.length - 1];
  const RATES = [0.8, 1, 1.2] as const;

  function loadReadBlocks(id: string, blockCount: number, legacyProgress: number): Set<number> {
    try {
      const raw = localStorage.getItem(`${READ_BLOCKS_KEY_PREFIX}${id}`);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(
            parsed.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < blockCount)
          );
        }
      }
    } catch {
      // Ignore storage errors
    }
    if (legacyProgress >= 0.99) {
      return new Set(Array.from({ length: blockCount }, (_, i) => i));
    }
    return new Set();
  }

  function persistReadBlocks(id: string, indices: Set<number>) {
    try {
      localStorage.setItem(`${READ_BLOCKS_KEY_PREFIX}${id}`, JSON.stringify(Array.from(indices)));
    } catch {
      // Ignore storage errors
    }
  }

  function loadSampleHintDismissed(): boolean {
    try {
      return localStorage.getItem(SAMPLE_HINT_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  }

  function dismissSampleHint() {
    if (sampleHintDismissed) return;
    sampleHintDismissed = true;
    try {
      localStorage.setItem(SAMPLE_HINT_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }

  let sampleHintDismissed = $state(loadSampleHintDismissed());

  function loadFontSize(): number {
    return readReaderFontSize(DEFAULT_FONT_SIZE);
  }

  function loadLineHeight(): number {
    try {
      const raw = Number(localStorage.getItem(LINE_HEIGHT_KEY));
      if (Number.isFinite(raw) && raw >= MIN_LINE_HEIGHT && raw <= MAX_LINE_HEIGHT) {
        return Math.round(raw * 20) / 20;
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_LINE_HEIGHT;
  }

  type FontFamily = 'serif' | 'sans';
  const FONT_FAMILIES: { id: FontFamily; label: string; hint: string }[] = [
    { id: 'serif', label: '衬线', hint: 'Literata' },
    { id: 'sans', label: '无衬线', hint: 'Nunito' }
  ];

  function loadFontFamily(): FontFamily {
    try {
      return localStorage.getItem(FONT_FAMILY_KEY) === 'sans' ? 'sans' : 'serif';
    } catch {
      return 'serif';
    }
  }



  function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  let article = $state<Article | undefined>(undefined);
  let directCourse = $derived(direct && onOpenSpace && article?.spaceId);
  let loadFailed = $state(false);
  let readerHelp = $derived.by<Feature | undefined>(() => {
    if (focusMode) return 'focus';
    if (inlineTranslationOn || (!courseMode && viewMode === 'aligned')) return 'translation';
    if (bilingualOn) return 'bilingual';
    return (isNarrow ? mobileDrawer === 'chat' : rightOpen) ? 'chat' : undefined;
  });
  let loading = $state(true);
  let notFound = $state(false);
  let progressRestored = $state(false);
  /** Top reading progress bar (0..1); driven by window scroll for text and PDF viewport scroll for PDF. */
  let readingProgress = $state(0);
  let articleScrollProgress = $state(0);
  let routeInitialPage = $state(false);
  let pdfJumpToken = $state(0);
  let pdfProgressSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let pdfPageSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingPdfSavePage: number | null = null;
  let latestPdfProgress = 0;
  let progressRaf = 0;
  let fontSize = $state(loadFontSize());
  let paperTone = $state<ReaderPaperTone>(readReaderPaperTone());
  let fontStepDir = $state<1 | -1>(1);
  let lineHeight = $state(loadLineHeight());
  let fontFamily = $state<FontFamily>(loadFontFamily());
  let typePanelOpen = $state(false);

  // Focus reading: the block being read aloud, the selected passage, or (in focus mode) the block
  // under the middle of the viewport stays at full ink; the rest fades back.
  let focusMode = $state(false);
  let centerBlockIndex = $state<number | null>(null);
  let selectionSpan = $state<[number, number] | null>(null);
  let lookupBlockIndex = $state<number | null>(null);
  let kbBlockIndex = $state<number | null>(null);
  let articleEl = $state<HTMLElement | null>(null);

  // Word lookup card state
  let cardOpen = $state(false);
  let lookupLoading = $state(false);
  let activeQuery = $state('');
  let activeResult = $state<LookupResult | null>(null);
  let activeSentence = $state('');
  let activeSaved = $state(false);
  let activeRect = $state<AnchorRect | null>(null);
  let activeRange: Range | null = null;
  let lookupSeq = 0;

  // Selection toolbar & sentence translation state (M3)
  let toolbarOpen = $state(false);
  let toolbarRect = $state<AnchorRect | null>(null);
  let toolbarText = $state('');
  let toolbarContext = $state('');
  let toolbarCopied = $state(false);
  let toolbarRange: Range | null = null;
  let copyFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  let materialSelection = $state<MaterialSelectionQuote | null>(null);
  let lastPinnedSelection = '';
  let quoteRange: Range | null = null;
  let selectionArticleId = untrack(() => article?.id ?? '');

  function clearQuoteHighlight() {
    quoteRange = null;
    setHighlight('lo-quote', []);
  }

  function markQuoteRange(range: Range | null) {
    if (
      range &&
      range.startContainer.isConnected &&
      range.endContainer.isConnected &&
      !range.collapsed
    ) {
      quoteRange = range.cloneRange();
      setHighlight('lo-quote', [quoteRange]);
    } else {
      clearQuoteHighlight();
    }
  }

  function cloneCurrentSelectionRange(): Range | null {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    return range.collapsed ? null : range.cloneRange();
  }

  function pinMaterialSelection(
    text: string,
    context: string,
    page: number | null,
    blockIndex: number | null
  ) {
    const clean = text.trim();
    if (!clean) return;
    const signature = `${page ?? ''}:${blockIndex ?? ''}:${clean}`;
    if (signature === lastPinnedSelection) return;
    lastPinnedSelection = signature;
    materialSelection = {
      id: crypto.randomUUID(),
      text: clean.slice(0, 8000),
      ...(page !== null ? { page } : {}),
      ...(blockIndex !== null ? { blockIndex } : {}),
      ...(context.trim() ? { context: context.trim().slice(0, 4000) } : {})
    };
  }

  function clearMaterialSelection() {
    materialSelection = null;
    lastPinnedSelection = '';
    clearQuoteHighlight();
  }

  $effect(() => {
    const id = article?.id ?? '';
    if (id === selectionArticleId) return;
    selectionArticleId = id;
    clearMaterialSelection();
  });

  let translationOpen = $state(false);
  let translationRect = $state<AnchorRect | null>(null);
  let translationSource = $state('');
  let translationContext = $state('');
  let translationLoading = $state(false);
  let translationResult = $state<TranslationResult | null>(null);
  let translationError = $state('');
  let translationErrorCode = $state<AiErrorCode | null>(null);
  let translationRange: Range | null = null;
  let translationOrigin = $state<AnchorRect | null>(null);
  let translationPrefer = $state<'above' | 'below'>('below');
  let translateAbort: AbortController | null = null;
  let pointerSelecting = false;
  let selectionDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  // Lazy-loaded interaction components (M4)
  let LoadedWordCard = $state<typeof import('../components/WordCard.svelte').default | null>(null);
  let LoadedSelectionToolbar = $state<
    typeof import('../components/SelectionToolbar.svelte').default | null
  >(null);
  let LoadedTranslationCard = $state<
    typeof import('../components/TranslationCard.svelte').default | null
  >(null);
  let LoadedExercisesSection = $state<
    typeof import('../components/ExercisesSection.svelte').default | null
  >(null);
  let LoadedBilingualPane = $state<
    typeof import('../components/reader/BilingualPane.svelte').default | null
  >(null);
  let LoadedChatPanel = $state<
    typeof import('../components/reader/ReaderChatPanel.svelte').default | null
  >(null);
  let LoadedBrowserSurface = $state<
    typeof import('../components/browser/StudyBrowserSurface.svelte').default | null
  >(null);
  let browserLoadingPromise: Promise<void> | null = null;
  let chatLoadingPromise: Promise<void> | null = null;

  function loadBrowserSurface(): Promise<void> {
    if (LoadedBrowserSurface) return Promise.resolve();
    if (!browserLoadingPromise) {
      browserLoadingPromise = import('../components/browser/StudyBrowserSurface.svelte')
        .then((m) => {
          LoadedBrowserSurface = m.default;
        })
        .catch(() => {
          LoadedBrowserSurface = null;
        })
        .finally(() => {
          browserLoadingPromise = null;
        });
    }
    return browserLoadingPromise;
  }

  function loadChatPanel(): Promise<void> {
    if (LoadedChatPanel) return Promise.resolve();
    if (!chatLoadingPromise) {
      chatLoadingPromise = import('../components/reader/ReaderChatPanel.svelte')
        .then((m) => {
          LoadedChatPanel = m.default;
        })
        .catch(() => {
          LoadedChatPanel = null;
        })
        .finally(() => {
          chatLoadingPromise = null;
        });
    }
    return chatLoadingPromise;
  }

  $effect(() => {
    const wantChat = isNarrow ? mobileDrawer === 'chat' : rightOpen;
    if (!wantChat) return;
    void loadChatPanel();
  });

  // Deep links (?tab=chat&session=<id>) or hash updates on the same article open the chat pane.
  $effect(() => {
    const tab = initialTab;
    const sessionId = chatSessionId;
    if (tab !== 'chat' && !sessionId) return;
    if (isNarrow) mobileDrawer = 'chat';
    else rightOpen = true;
    void loadChatPanel();
  });

  let wordCardLoadingPromise: Promise<void> | null = null;
  let toolbarLoadingPromise: Promise<void> | null = null;
  let translationLoadingPromise: Promise<void> | null = null;
  let exercisesLoadingPromise: Promise<void> | null = null;

  function loadWordCard(): Promise<void> {
    if (LoadedWordCard) return Promise.resolve();
    if (!wordCardLoadingPromise) {
      wordCardLoadingPromise = import('../components/WordCard.svelte')
        .then((m) => {
          LoadedWordCard = m.default;
        })
        .finally(() => {
          wordCardLoadingPromise = null;
        });
    }
    return wordCardLoadingPromise;
  }

  function loadSelectionToolbar(): Promise<void> {
    if (LoadedSelectionToolbar) return Promise.resolve();
    if (!toolbarLoadingPromise) {
      toolbarLoadingPromise = import('../components/SelectionToolbar.svelte')
        .then((m) => {
          LoadedSelectionToolbar = m.default;
        })
        .finally(() => {
          toolbarLoadingPromise = null;
        });
    }
    return toolbarLoadingPromise;
  }

  function loadTranslationCard(): Promise<void> {
    if (LoadedTranslationCard) return Promise.resolve();
    if (!translationLoadingPromise) {
      translationLoadingPromise = import('../components/TranslationCard.svelte')
        .then((m) => {
          LoadedTranslationCard = m.default;
        })
        .finally(() => {
          translationLoadingPromise = null;
        });
    }
    return translationLoadingPromise;
  }

  function loadExercisesSection(): Promise<void> {
    if (LoadedExercisesSection) return Promise.resolve();
    if (!exercisesLoadingPromise) {
      exercisesLoadingPromise = import('../components/ExercisesSection.svelte')
        .then((m) => {
          LoadedExercisesSection = m.default;
        })
        .finally(() => {
          exercisesLoadingPromise = null;
        });
    }
    return exercisesLoadingPromise;
  }

  function skeletonPopoverStyle(rect: AnchorRect | null, maxWidth: number): string {
    if (typeof window === 'undefined' || window.innerWidth < 720 || !rect) return '';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 14;
    const tabHeight = 26;
    const gap = 10;
    const width = Math.min(maxWidth, vw - margin * 2);
    const centerX = (rect.left + rect.right) / 2;
    const left = Math.max(margin, Math.min(centerX - width / 2, vw - width - margin));
    const spaceBelow = vh - rect.bottom - margin;
    const placeAbove = spaceBelow < 240 && rect.top - margin - tabHeight > spaceBelow;
    const top = placeAbove
      ? Math.max(margin + tabHeight, rect.top - 220 - gap)
      : Math.min(vh - margin - 220, rect.bottom + gap + tabHeight);
    return `left: ${Math.round(left)}px; top: ${Math.round(top)}px; width: ${Math.round(width)}px;`;
  }

  // TTS read-aloud state
  const hasTts = ttsSupported();
  let ttsController: ReadAloudController | null = null;
  let ttsState = $state<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  let ttsRate = $state<number>(1);
  let ttsPendingText = $state('');
  let readingBlockIndex = $state<number | null>(null);
  let ttsError = $state('');
  let showTtsPackPrompt = $state(false);
  let ttsPackPromptToken = 0;

  const supportsHighlight =
    typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

  function setHighlight(name: string, ranges: Range[]) {
    if (!supportsHighlight) return;
    if (ranges.length === 0) {
      CSS.highlights.delete(name);
    } else {
      CSS.highlights.set(name, new Highlight(...ranges));
    }
  }

  function clearAllHighlights() {
    if (!supportsHighlight) return;
    CSS.highlights.delete('lo-active');
    CSS.highlights.delete('lo-saved');
    CSS.highlights.delete('lo-reading');
    CSS.highlights.delete('lo-reading-word');
    CSS.highlights.delete('lo-kb-word');
    CSS.highlights.delete('lo-quote');
    quoteRange = null;
  }

  function setFontSize(value: number) {
    const next = Math.round(Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, value)) * 100) / 100;
    if (next === fontSize) return;
    fontStepDir = next > fontSize ? 1 : -1;
    fontSize = next;
    saveReaderFontSize(next);
  }

  function setLineHeight(value: number) {
    const next = Math.min(MAX_LINE_HEIGHT, Math.max(MIN_LINE_HEIGHT, Math.round(value * 20) / 20));
    if (next === lineHeight) return;
    lineHeight = next;
    try {
      localStorage.setItem(LINE_HEIGHT_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  }

  // The size number rolls in from below when growing and from above when shrinking.
  // (Web Animations rather than Svelte transitions keep the transition runtime out of the entry.)
  let stepperNumEl = $state<HTMLElement | null>(null);
  let lastShownSize = 0;
  $effect(() => {
    const size = fontSize;
    const el = stepperNumEl;
    if (!el) {
      lastShownSize = 0;
      return;
    }
    if (lastShownSize && lastShownSize !== size && typeof el.animate === 'function' && !prefersReducedMotion()) {
      const from = 9 * untrack(() => fontStepDir);
      el.animate(
        [
          { opacity: 0, transform: `translateY(${from}px)` },
          { opacity: 1, transform: 'translateY(0)' }
        ],
        { duration: 200, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' }
      );
    }
    lastShownSize = size;
  });

  function setFontFamily(next: FontFamily) {
    fontFamily = next;
    try {
      localStorage.setItem(FONT_FAMILY_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }

  function toggleFocusMode() {
    focusMode = !focusMode;
    mobileDrawer = 'none';
    typePanelOpen = toolsOpen = false;
    chromeDormant = false;
    chromeHover = false;
    chromeFocus = false;
    revealExit();
    if (focusMode) announceSubview('focus');
  }

  $effect(() => {
    const on = focusMode;
    untrack(() => onFocusModeChange?.(on));
  });
  $effect(() => {
    if (!article?.id) return;
    const info = { id: article.id, title: article.title };
    untrack(() => onArticleInfo?.(info));
  });
  onDestroy(() => {
    onFocusModeChange?.(false);
    flushPdfProgress();
    if (progressRaf) cancelAnimationFrame(progressRaf);
    if (textWheelResetTimer) clearTimeout(textWheelResetTimer);
  });

  let showExit = $state(false);
  let exitTimer: ReturnType<typeof setTimeout>;
  function revealExit() {
    if (!focusMode) return;
    showExit = true;
    clearTimeout(exitTimer);
    exitTimer = setTimeout(() => (showExit = false), 2200);
  }
  $effect(() => () => clearTimeout(exitTimer));

  let floatingFolded = $state(false);
  let autoCollapsedForEntry = false;
  /** After a reading scroll the floating chrome tucks away into a single small reveal dot. */
  let chromeDormant = $state(false);
  let chromeHover = $state(false);
  let chromeFocus = $state(false);
  let suppressFocusPinFor: HTMLElement | null = null;
  let textTouchStart: { x: number; y: number } | null = null;
  let textWheelAccumX = 0;
  let textWheelCooldownUntil = 0;
  let textWheelResetTimer: ReturnType<typeof setTimeout> | null = null;
  /** Programmatic scroll jumps (restore, page jump, chapter jump) must not hide the chrome. */
  let programmaticScrollUntil = 0;

  function markProgrammaticScroll(ms = 260) {
    programmaticScrollUntil = Math.max(programmaticScrollUntil, Date.now() + ms);
  }

  function isChromePinned(): boolean {
    return (
      chromeHover ||
      chromeFocus ||
      toolsOpen ||
      typePanelOpen ||
      alignedModalOpen ||
      cardOpen ||
      translationOpen ||
      toolbarOpen ||
      selectionSpan !== null ||
      kbFocused ||
      pointerSelecting
    );
  }

  function wakeChrome() {
    if (chromeDormant) chromeDormant = false;
  }

  /** One shared folded state for the left dock, top capsules and PDF zoom capsule. */
  function setFloatingFolded(fold: boolean) {
    floatingFolded = fold;
    typePanelOpen = false;
    toolsOpen = false;
    if (!fold) wakeChrome();
  }

  function foldDock(fold: boolean) {
    setFloatingFolded(fold);
  }

  function foldTop(fold: boolean) {
    setFloatingFolded(fold);
  }

  function handleWindowPointerMove(e: PointerEvent) {
    revealExit();
    if (!chromeDormant || focusMode) return;
    if (e.pointerType === 'touch') return;
    const h = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
    // Moving into the top capsule, bottom dock or left rail reveal zone wakes the chrome.
    if (e.clientY <= 96 || e.clientY >= h - 116 || e.clientX <= 76) wakeChrome();
  }

  function isChromeControl(node: HTMLElement | null): boolean {
    if (!node) return false;
    return Boolean(
      node.closest('.reader-topbar') ||
        node.closest('.reader-dock') ||
        node.closest('.floating-page-bar') ||
        node.closest('.chrome-dot') ||
        node.closest('.floating-tools-panel') ||
        node.closest('.type-panel') ||
        node.closest('.pdf-zoom-capsule')
    );
  }

  function activeChromeControl(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return active && isChromeControl(active) ? active : null;
  }

  /**
   * Controls that would be replaced/unmounted (or visually hidden) when the auto-hide kicks in
   * must keep the chrome awake while they hold keyboard focus.
   */
  function isChromeFocusProtected(): boolean {
    const active = activeChromeControl();
    if (!active) return false;
    if (active.closest('.reader-topbar') || active.closest('.reader-dock')) {
      // When already folded, chrome-dormant only fades the same DOM nodes and focus survives.
      // When expanded, auto-fold swaps the capsule contents for fold balls and would drop focus.
      return !floatingFolded;
    }
    return true;
  }

  function findStableChromeFocusTarget(): HTMLElement | null {
    const selectors = [
      '.reader-topbar button:not([disabled])',
      '.reader-topbar [href]',
      '.reader-topbar input:not([disabled])',
      '.reader-dock button:not([disabled])',
      '.reader-dock [href]',
      '.reader-dock input:not([disabled])',
      '.floating-page-bar button:not([disabled])',
      '.floating-page-bar input:not([disabled])',
      '.pdf-zoom-capsule button:not([disabled])'
    ];
    for (const selector of selectors) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) return el;
    }
    return null;
  }

  /** The reveal dot unmounts when clicked: move focus to a stable control instead of <body>. */
  function focusStableChromeControl() {
    const target = findStableChromeFocusTarget();
    if (!target) return;
    if (activeChromeControl()?.closest('.chrome-dot')) chromeFocus = false;
    suppressFocusPinFor = target;
    target.focus({ preventScroll: true });
    if (document.activeElement !== target) suppressFocusPinFor = null;
    queueMicrotask(() => {
      if (suppressFocusPinFor === target) suppressFocusPinFor = null;
    });
  }

  function handleWindowFocusIn(e: FocusEvent) {
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (!target) return;
    // Keep the reveal dot visible while it is focused; Enter/Space wakes the chrome on click.
    if (target.closest('.chrome-dot')) return;
    if (isChromeControl(target)) {
      wakeChrome();
      if (suppressFocusPinFor === target) {
        suppressFocusPinFor = null;
        return;
      }
      chromeFocus = true;
    }
  }

  function handleWindowFocusOut(e: FocusEvent) {
    const next = e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
    if (!isChromeControl(next)) chromeFocus = false;
  }

  const TEXT_GESTURE_EXCLUDED_SELECTOR = [
    'input',
    'textarea',
    'select',
    'button',
    'a',
    '[contenteditable]',
    '[role="slider"]',
    'dialog',
    'pre',
    'code',
    '.reader-chat-panel',
    '.chat-panel',
    '.reader-dock',
    '.reader-topbar',
    '.floating-page-bar',
    '.floating-tools-panel',
    '.type-panel',
    '.selection-toolbar',
    '.word-card',
    '.translation-card',
    '.exercises-section',
    '.pdf-zoom-capsule',
    '.pane-left',
    '.pane-right',
    '.pane-browser',
    '.pane-bilingual',
    '.pane-drawer',
    '.slider',
    '.resize-handle',
    '.resize-shield',
    '.scroll-thumb',
    '[class*="aligned-"]',
    '.inline-translation'
  ].join(', ');

  function isExcludedTextGestureTarget(target: EventTarget | null): boolean {
    const el = target instanceof Element ? target : null;
    if (!el) return false;
    return Boolean(el.closest(TEXT_GESTURE_EXCLUDED_SELECTOR));
  }

  function handleReaderWheel(e: WheelEvent) {
    if (viewMode === 'pdf' || (viewMode === 'aligned' && hasPdfView)) return;
    if (isExcludedTextGestureTarget(e.target)) {
      textWheelAccumX = 0;
      return;
    }
    const dir = horizontalWheelDirection(e.deltaX, e.deltaY);
    if (dir === 0) {
      textWheelAccumX = 0;
      return;
    }
    if (!canStepReadingPage(dir)) {
      textWheelAccumX = 0;
      return;
    }
    e.preventDefault();
    const now = performance.now();
    textWheelAccumX += Math.abs(e.deltaX);
    if (textWheelResetTimer) clearTimeout(textWheelResetTimer);
    textWheelResetTimer = setTimeout(() => {
      textWheelAccumX = 0;
    }, 220);
    if (now < textWheelCooldownUntil) return;
    if (textWheelAccumX >= 80) {
      textWheelAccumX = 0;
      textWheelCooldownUntil = now + 520;
      stepReadingPage(dir);
    }
  }

  function handleTextTouchStart(e: TouchEvent) {
    if (viewMode === 'pdf' || (viewMode === 'aligned' && hasPdfView)) {
      textTouchStart = null;
      return;
    }
    if (isExcludedTextGestureTarget(e.target)) {
      textTouchStart = null;
      return;
    }
    if (e.touches.length !== 1) {
      textTouchStart = null;
      return;
    }
    textTouchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }

  function handleTextTouchEnd(e: TouchEvent) {
    if (viewMode === 'pdf' || (viewMode === 'aligned' && hasPdfView)) {
      textTouchStart = null;
      return;
    }
    const start = textTouchStart;
    textTouchStart = null;
    if (!start) return;
    const touch = e.changedTouches?.[0];
    if (!touch) return;
    const dir = detectHorizontalSwipe(touch.clientX - start.x, touch.clientY - start.y, {
      threshold: 56,
      ratio: 1.5
    });
    if (dir !== 0 && canStepReadingPage(dir)) stepReadingPage(dir);
  }

  /** Strong focus dims everything else a lot; soft focus (a text selection) only a little. */
  let readingFocus = $derived.by<{ blocks: Set<number>; soft: boolean } | null>(() => {
    if (focusMode && (!dimParagraphs || viewMode === 'pdf')) return null;
    const extra = [lookupBlockIndex, kbFocused ? kbBlockIndex : null].filter(
      (n): n is number => n !== null
    );
    if (ttsState !== 'idle' && readingBlockIndex !== null) {
      return { blocks: new Set([readingBlockIndex, ...extra]), soft: false };
    }
    if (selectionSpan) {
      const [lo, hi] = selectionSpan;
      return { blocks: new Set(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)), soft: true };
    }
    if (focusMode && centerBlockIndex !== null) {
      return { blocks: new Set([centerBlockIndex, ...extra]), soft: false };
    }
    return null;
  });

  let edgeFade = $derived(!focusMode && ttsState !== 'idle');

  // The top bar shows the article title once the in-page header has scrolled away.
  let articleHeaderEl = $state<HTMLElement | null>(null);
  let titleShown = $state(false);
  $effect(() => {
    const el = articleHeaderEl;
    if (!el) {
      titleShown = false;
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        titleShown = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      },
      { rootMargin: '-56px 0px 0px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  });

  function blockIndexNearestCenter(): number | null {
    if (!articleEl) return null;
    const mid = window.innerHeight / 2;
    let best: number | null = null;
    let bestDist = Infinity;
    for (const el of articleEl.querySelectorAll<HTMLElement>('[data-block-index]')) {
      const r = el.getBoundingClientRect();
      if (r.height === 0) continue;
      const dist = r.top <= mid && r.bottom >= mid ? 0 : Math.min(Math.abs(r.top - mid), Math.abs(r.bottom - mid));
      if (dist < bestDist) {
        bestDist = dist;
        best = Number(el.dataset.blockIndex);
      }
    }
    return best;
  }

  function focusStep(direction: 1 | -1) {
    if (!article || !articleEl) return;
    const from = centerBlockIndex ?? blockIndexNearestCenter() ?? 0;
    const next = Math.max(0, Math.min(article.blocks.length - 1, from + direction));
    const el = articleEl.querySelector<HTMLElement>(`[data-block-index="${next}"]`);
    if (!el) return;
    centerBlockIndex = next;
    el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  }

  // In focus mode, follow the block that crosses the middle band of the viewport.
  $effect(() => {
    const root = articleEl;
    if (!focusMode || !root || !article) {
      centerBlockIndex = null;
      return;
    }
    untrack(() => {
      centerBlockIndex = blockIndexNearestCenter();
    });
    const inBand = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idx = Number((entry.target as HTMLElement).dataset.blockIndex);
          if (entry.isIntersecting) inBand.add(idx);
          else inBand.delete(idx);
        }
        // The band can land in the gap between paragraphs: fall back to the nearest one.
        centerBlockIndex = inBand.size > 0 ? Math.min(...inBand) : blockIndexNearestCenter();
      },
      { rootMargin: '-46% 0px -46% 0px' }
    );
    root.querySelectorAll('[data-block-index]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  });

  async function refreshSavedHighlights() {
    if (courseMode) return;
    if (!articleEl || !article) return;
    const forms = await savedForms();
    if (!articleEl) return;
    const ranges = findFormRanges(articleEl, forms).filter((r) => {
      const el =
        r.startContainer.nodeType === Node.ELEMENT_NODE
          ? (r.startContainer as HTMLElement)
          : r.startContainer.parentElement;
      return !el?.closest('[data-aligned-trans]');
    });
    setHighlight('lo-saved', ranges);
  }

  async function syncActiveSavedState() {
    const headword = activeResult?.entry?.word;
    if (!headword) {
      activeSaved = false;
      return;
    }
    const found = await getSavedWord(headword);
    activeSaved = Boolean(found);
  }

  interface WordToken {
    start: number;
    end: number;
    word: string;
  }

  interface KbCursor {
    blockIndex: number;
    wordIndex: number;
    token: WordToken;
  }

  const WORD_PATTERN = /[A-Za-z]+(?:['’\u2010\u2011-][A-Za-z]+)*/g;

  let kbCursor: KbCursor | null = null;
  let kbFocused = $state(false);
  let kbAnnouncement = $state('');
  let pointerPressedArticle = false;
  let lastLookupViaKeyboard = false;
  let skipAutoKbOnFocus = false;

  // First paragraph index for drop-cap styling
  let firstParagraphIndex = $derived.by(() => {
    if (!article) return -1;
    return article.blocks.findIndex((b) => b.type === 'p');
  });
  // ---- R2 三栏工作台 ----
  const PANEL_KEY_PREFIX = 'lo.readerPanels.';
  const LEFT_WIDTH_DEFAULT = 232;
  const LEFT_WIDTH_MIN = 168;
  const LEFT_WIDTH_MAX = 420;
  const RIGHT_WIDTH_DEFAULT = 380;
  const RIGHT_WIDTH_MIN = 280;
  const RIGHT_WIDTH_MAX = 620;
  const RIGHT_WIDTH_COLLAPSE = 120;
  const BILINGUAL_WIDTH_DEFAULT = 0.5;
  const BILINGUAL_RATIO_MIN = 0.25;
  const BILINGUAL_RATIO_MAX = 0.85;
  const BILINGUAL_COLLAPSE_AT = 0.8;
  const NARROW_BREAKPOINT = 1080;

  type ViewMode = 'aligned' | 'pdf' | 'text' | 'markdown' | 'html';

  function loadNumber(key: string, fallback: number, min: number, max: number): number {
    try {
      const raw = Number(localStorage.getItem(PANEL_KEY_PREFIX + key));
      if (Number.isFinite(raw) && raw >= min && raw <= max) return raw;
    } catch {
      // Ignore storage errors
    }
    return fallback;
  }

  function loadFlag(key: string, fallback: boolean): boolean {
    try {
      const raw = localStorage.getItem(PANEL_KEY_PREFIX + key);
      if (raw === '1') return true;
      if (raw === '0') return false;
    } catch {
      // Ignore storage errors
    }
    return fallback;
  }

  function loadString(key: string, fallback: string): string {
    try {
      return localStorage.getItem(PANEL_KEY_PREFIX + key) ?? fallback;
    } catch {
      // Ignore storage errors
    }
    return fallback;
  }

  function persistPanel(key: string, value: number | boolean | string) {
    try {
      localStorage.setItem(PANEL_KEY_PREFIX + key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
    } catch {
      // Ignore storage errors
    }
  }

  let leftOpen = $state(loadFlag('leftOpen', false));
  let courseMode = $state(false);
  // The decorative drop cap belongs to English reading articles, not Chinese/course materials.
  let articleHasHan = $derived(
    Boolean(
      article &&
        article.blocks.some((block) =>
          /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(block.text)
        )
    )
  );
  let dropcapAllowed = $derived(
    !courseMode && article?.kind !== 'markdown' && !articleHasHan
  );
  let exercisesAvailable = $derived(canShowReaderExercises(article, courseMode));
  let pdfExercisesOpen = $state(false);
  let courseChat = $state(false);
  let rightOpen = $state(false);
  const HANDLE_W = 5;
  const BROWSER_WIDTH_DEFAULT = 420;
  const BROWSER_WIDTH_MIN = 300;
  let browserOpen = $state(loadFlag('browserOpen', false));
  // Default to the right side so the learning browser never pushes into the reading area's left dock edge.
  let browserSide = $state<'left' | 'right'>(loadFlag('browserSideLeft', false) ? 'left' : 'right');
  let browserWidth = $state(loadNumber('browserWidth', BROWSER_WIDTH_DEFAULT, BROWSER_WIDTH_MIN, 1200));
  let browserLastUrl = $state(loadString('browserLastUrl', ''));
  let browserLastTitle = $state('');
  $effect(() => {
    if (browserOpen || mobileDrawer === 'browser') void loadBrowserSurface();
  });
  let sampleHintVisible = $derived(
    article?.kind === 'sample' && !focusMode && !cardOpen && !courseMode && !sampleHintDismissed
  );
  let recallRequest = $state<{ id: number; text: string; page?: number; blockIndex?: number } | null>(null);
  let recallRequestId = 0;
  // Enter every material with the floating bars open; the first meaningful reading scroll folds
  // the top capsules, left dock and PDF zoom capsule together (both collapse markers mirror).
  // Further downward reading scrolls tuck everything into a single reveal dot; scrolling back to
  // the top (or moving to the edge / focusing / selecting) wakes the chrome again.
  $effect(() => {
    if (focusMode) return;
    const last = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const el =
        e.target === document
          ? document.scrollingElement || document.documentElement
          : (e.target as Element | null);
      if (!el || !('scrollTop' in el)) return;
      const readingScroller =
        el === document.scrollingElement ||
        (el instanceof Element && el.classList.contains('pdf-viewport'));
      if (!readingScroller) return;
      const top = (el as Element).scrollTop;
      const prev = last.get(el) ?? 0;
      last.set(el, top);
      if (!progressRestored) return;
      if (Date.now() < programmaticScrollUntil) return;
      const delta = top - prev;
      if (top <= 4 && delta < 0) {
        wakeChrome();
        return;
      }
      if (top > 24 && delta > 4) {
        if (chromeDormant && (floatingFolded || autoCollapsedForEntry)) return;
        if (isChromeFocusProtected()) {
          chromeFocus = true;
          // A focused reveal dot already lives in the dormant state; keep it mounted instead of
          // waking (which would replace it and drop focus). Other chrome controls wake normally.
          if (!activeChromeControl()?.closest('.chrome-dot')) wakeChrome();
          return;
        }
        if (!autoCollapsedForEntry && !floatingFolded) {
          autoCollapsedForEntry = true;
          setFloatingFolded(true);
        }
        if (!isChromePinned()) chromeDormant = true;
      }
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  });
  let dimParagraphs = $state(loadFlag('dimParagraphs', true));
  let leftWidth = $state(loadNumber('leftWidth', LEFT_WIDTH_DEFAULT, LEFT_WIDTH_MIN, LEFT_WIDTH_MAX));
  let rightWidth = $state(
    loadNumber(
      'rightWidth',
      RIGHT_WIDTH_DEFAULT,
      RIGHT_WIDTH_MIN,
      Math.max(
        RIGHT_WIDTH_MAX,
        typeof window !== 'undefined'
          ? Math.ceil(window.innerWidth * BILINGUAL_COLLAPSE_AT) + 1
          : RIGHT_WIDTH_MAX
      )
    )
  );
  let bilingualRatio = $state(
    loadNumber('bilingualRatio', BILINGUAL_WIDTH_DEFAULT, BILINGUAL_RATIO_MIN, BILINGUAL_RATIO_MAX)
  );
  let bilingualOn = $state(false);
  let isNarrow = $state(typeof window !== 'undefined' && window.innerWidth < NARROW_BREAKPOINT);
  let mobileDrawer = $state<'none' | 'nav' | 'chat' | 'browser'>('none');

  // Immersive mode hides the chat behind a glass half-sphere on the right edge. The first few
  // times it appears, slide it out with a short note so the user knows where the chat went.
  const EDGE_HINT_KEY = 'lo.reader.edgeHintCount';
  const EDGE_HINT_TIMES = 3;
  let edgeHint = $state(false);
  let edgeHintShown = false;
  let edgeHintTimer: ReturnType<typeof setTimeout> | undefined;
  let edgeVisible = $derived(focusMode && (isNarrow ? mobileDrawer === 'none' : !rightOpen));
  $effect(() => {
    if (!focusMode) { edgeHintShown = false; edgeHint = false; return; }
    if (!edgeVisible || edgeHintShown) return;
    edgeHintShown = true;
    let count = 0;
    try { count = Number(localStorage.getItem(EDGE_HINT_KEY)) || 0; } catch { /* storage off */ }
    if (count >= EDGE_HINT_TIMES) return;
    try { localStorage.setItem(EDGE_HINT_KEY, String(count + 1)); } catch { /* storage off */ }
    edgeHint = true;
    clearTimeout(edgeHintTimer);
    edgeHintTimer = setTimeout(() => (edgeHint = false), 3800);
  });
  $effect(() => () => clearTimeout(edgeHintTimer));

  let workbenchEl = $state<HTMLElement | null>(null);
  let dragBackup = $state<{ target: 'left' | 'right' | 'bilingual' | 'browser'; value: number } | null>(null);

  $effect(() => {
    const onResize = () => {
      const narrow = window.innerWidth < NARROW_BREAKPOINT;
      if (narrow !== isNarrow) {
        isNarrow = narrow;
        if (!narrow) mobileDrawer = 'none';
      }
      if (!narrow) fitStudyPaneWidths();
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  });

  function setLeftOpen(next: boolean) {
    leftOpen = next;
    persistPanel('leftOpen', next);
    if (next) announceSubview('readerToc');
  }

  let chatSubOpen = $state(false);
  let rightWidthBeforeSplit = 0;

  function setRightOpen(next: boolean) {
    if (!next && chatSubOpen) {
      chatSubOpen = false;
      if (rightWidthBeforeSplit > 0) {
        rightWidth = rightWidthBeforeSplit;
        persistPanel('rightWidth', rightWidth);
        rightWidthBeforeSplit = 0;
      }
    }
    rightOpen = next;
    persistPanel(courseChat ? 'courseChat' : 'englishChat', next);
    if (next) {
      announceSubview('chat');
      fitStudyPaneWidths();
    }
  }

  function setBrowserOpen(next: boolean) {
    browserOpen = next;
    persistPanel('browserOpen', next);
    if (next) {
      announceSubview('readerBrowserPane');
      void loadBrowserSurface();
      fitStudyPaneWidths();
    }
  }

  /** Keep at least 320px for the reading column when both study side panes are open. */
  function fitStudyPaneWidths() {
    if (isNarrow) return;
    const nav = leftOpen && !focusMode ? leftWidth + HANDLE_W : 0;
    const handles = (browserOpen ? HANDLE_W : 0) + (rightOpen ? HANDLE_W : 0);
    const budget = Math.max(0, workbenchWidth() - nav - handles - 320);
    if (budget <= 0) return;
    let excess = (browserOpen ? browserWidth : 0) + (rightOpen ? rightWidth : 0) - budget;
    if (excess <= 0) return;
    if (browserOpen) {
      const cut = Math.min(excess, Math.max(0, browserWidth - BROWSER_WIDTH_MIN));
      if (cut > 0) {
        browserWidth -= cut;
        excess -= cut;
        persistPanel('browserWidth', browserWidth);
      }
    }
    if (excess > 0 && rightOpen) {
      const cut = Math.min(excess, Math.max(0, rightWidth - RIGHT_WIDTH_MIN));
      if (cut > 0) {
        rightWidth -= cut;
        persistPanel('rightWidth', rightWidth);
      }
    }
  }

  let columnCount = $derived(1 + (browserOpen ? 1 : 0) + (rightOpen ? 1 : 0));
  let seamlessReading = $derived(!isNarrow && !focusMode && (browserOpen || rightOpen));
  let paneRightOffset = $derived(
    (!isNarrow && rightOpen ? rightWidth + HANDLE_W : 0) +
    (!isNarrow && browserOpen && browserSide === 'right' ? browserWidth + HANDLE_W : 0)
  );

  function applyLayout(mode: 1 | 2 | 3) {
    if (isNarrow) {
      mobileDrawer = mode === 1 ? 'none' : 'browser';
      return;
    }
    if (leftOpen) setLeftOpen(false);
    if (mode === 1) {
      setBrowserOpen(false);
      setRightOpen(false);
      return;
    }
    if (mode === 2) {
      if (!browserOpen && !rightOpen) setBrowserOpen(true);
      else if (browserOpen && rightOpen) setRightOpen(false);
      return;
    }
    if (!browserOpen) setBrowserOpen(true);
    if (!rightOpen) setRightOpen(true);
    fitStudyPaneWidths();
  }

  function toggleBrowser() {
    if (isNarrow) {
      mobileDrawer = mobileDrawer === 'browser' ? 'none' : 'browser';
      if (mobileDrawer === 'browser') void loadBrowserSurface();
      return;
    }
    setBrowserOpen(!browserOpen);
  }

  function swapBrowserSide() {
    browserSide = browserSide === 'left' ? 'right' : 'left';
    persistPanel('browserSideLeft', browserSide === 'left');
  }

  function onBrowserUrlChange(info: { url: string; title: string }) {
    if (info.url && info.url !== browserLastUrl) {
      browserLastUrl = info.url;
      persistPanel('browserLastUrl', info.url);
    }
    if (info.title) browserLastTitle = info.title;
  }

  /** Deep-dive sub window opens: widen the chat pane into main + child columns, shrinking reading. */
  function handleChatSplitChange(open: boolean) {
    if (isNarrow) return;
    if (open) {
      if (!chatSubOpen) {
        chatSubOpen = true;
        rightWidthBeforeSplit = rightWidth;
      }
      const leftPart = leftOpen && !focusMode ? leftWidth + HANDLE_W : 0;
      const maxWidth = Math.max(RIGHT_WIDTH_MIN, workbenchWidth() - leftPart - 320 - HANDLE_W);
      rightWidth = Math.max(RIGHT_WIDTH_MIN, Math.round(Math.min(maxWidth, Math.max(rightWidth, 760))));
    } else if (chatSubOpen) {
      chatSubOpen = false;
      if (rightWidthBeforeSplit > 0) {
        rightWidth = rightWidthBeforeSplit;
        persistPanel('rightWidth', rightWidth);
        rightWidthBeforeSplit = 0;
      }
    }
  }

  function workbenchWidth(): number {
    const width = workbenchEl?.getBoundingClientRect().width ?? 0;
    return width > 0 ? width : typeof window !== 'undefined' ? window.innerWidth : 1200;
  }

  function resizeLeft(delta: number) {
    leftWidth = Math.min(LEFT_WIDTH_MAX, Math.max(LEFT_WIDTH_MIN, Math.round(leftWidth + delta)));
    if (!dragBackup) persistPanel('leftWidth', leftWidth);
  }

  let pendingWidth = $state<number | null>(null);
  let dragStartWidth = $state(0);
  let glassSide = $derived(pendingWidth == null || pendingWidth === dragStartWidth ? null : pendingWidth < dragStartWidth ? 'chat' : 'body');

  function resizeRight(delta: number) {
    const dragging = dragBackup?.target === 'right';
    const left = leftOpen && !focusMode ? leftWidth + HANDLE_W : 0;
    const browserPart = browserOpen && !isNarrow ? browserWidth + HANDLE_W : 0;
    const maxWidth = dragging
      ? Math.ceil(workbenchWidth() * BILINGUAL_COLLAPSE_AT) + 1
      : Math.max(RIGHT_WIDTH_MIN, workbenchWidth() - left - browserPart - 320);
    const start = pendingWidth ?? (dragging ? dragStartWidth : Math.min(rightWidth, maxWidth));
    // During a drag the pane may shrink past its resting minimum so the pointer can pull it
    // all the way into the edge ball; keyboard resizing still stops at the usable minimum.
    const next = Math.min(maxWidth, Math.max(dragging ? 0 : RIGHT_WIDTH_MIN, Math.round(start - delta)));
    if (dragging) {
      // The layout follows the pointer live; the frosted glass only marks the side being squeezed.
      // Saving waits for the drop, and Esc restores the width from before the drag.
      pendingWidth = next;
      rightWidth = next;
      return;
    }
    rightWidth = next;
    persistPanel('rightWidth', rightWidth);
  }

  function resizeBrowser(delta: number) {
    const nav = leftOpen && !focusMode ? leftWidth + HANDLE_W : 0;
    const chat = rightOpen && !isNarrow ? rightWidth + HANDLE_W : 0;
    const maxWidth = Math.max(BROWSER_WIDTH_MIN, workbenchWidth() - nav - chat - 320 - HANDLE_W);
    const signed = browserSide === 'left' ? delta : -delta;
    browserWidth = Math.min(maxWidth, Math.max(BROWSER_WIDTH_MIN, Math.round(browserWidth + signed)));
    if (!dragBackup) persistPanel('browserWidth', browserWidth);
  }

  function resizeBilingual(delta: number) {
    const container = bilingualPaneEl?.parentElement ?? workbenchEl;
    const width = container?.getBoundingClientRect().width ?? 0;
    const ratio = Math.min(
      BILINGUAL_RATIO_MAX,
      Math.max(BILINGUAL_RATIO_MIN, bilingualRatio - delta / (width > 0 ? width : 900))
    );
    bilingualRatio = Math.round(ratio * 1000) / 1000;
    if (!dragBackup) persistPanel('bilingualRatio', bilingualRatio);
  }

  function beginResize(target: 'left' | 'right' | 'bilingual' | 'browser') {
    const value = target === 'left' ? leftWidth : target === 'right' ? rightWidth : target === 'browser' ? browserWidth : bilingualRatio;
    if (target === 'right') {
      const pane = workbenchEl?.querySelector('.pane-right');
      const measured = pane ? Math.round(pane.getBoundingClientRect().width) : 0;
      dragStartWidth = measured > 0 ? measured : rightWidth;
    }
    dragBackup = { target, value };
  }

  function cancelResize() {
    pendingWidth = null;
    const backup = dragBackup;
    dragBackup = null;
    if (!backup) return;
    if (backup.target === 'left') {
      leftWidth = backup.value;
      persistPanel('leftWidth', leftWidth);
    } else if (backup.target === 'right') {
      rightWidth = backup.value;
      persistPanel('rightWidth', rightWidth);
    } else if (backup.target === 'browser') {
      browserWidth = backup.value;
      persistPanel('browserWidth', browserWidth);
    } else {
      bilingualRatio = backup.value;
      persistPanel('bilingualRatio', bilingualRatio);
    }
  }

  function finishResize() {
    if (pendingWidth !== null) {
      rightWidth = pendingWidth;
      pendingWidth = null;
      persistPanel('rightWidth', rightWidth);
    }
    const backup = dragBackup;
    dragBackup = null;
    if (!backup) return;

    // Dragging a preview/translation pane past ~80% of the workspace collapses it and hands the
    // space back to the main reading column.
    if (backup.target === 'left') {
      persistPanel('leftWidth', leftWidth);
    } else if (backup.target === 'bilingual') {
      if (bilingualRatio >= BILINGUAL_COLLAPSE_AT && viewMode !== 'aligned' && viewMode !== 'markdown' && viewMode !== 'html') {
        bilingualOn = false;
        bilingualRatio = BILINGUAL_WIDTH_DEFAULT;
      }
      persistPanel('bilingualRatio', bilingualRatio);
    } else if (backup.target === 'right' && rightOpen) {
      const wbWidth = workbenchWidth();
      if (rightWidth <= RIGHT_WIDTH_COLLAPSE || (wbWidth > 0 && rightWidth / wbWidth >= BILINGUAL_COLLAPSE_AT)) {
        setRightOpen(false);
        rightWidth = RIGHT_WIDTH_DEFAULT;
        persistPanel('rightWidth', rightWidth);
      }
    } else if (backup.target === 'browser' && browserOpen) {
      const wbWidth = workbenchWidth();
      if (wbWidth > 0 && browserWidth / wbWidth >= BILINGUAL_COLLAPSE_AT) {
        setBrowserOpen(false);
        browserWidth = BROWSER_WIDTH_DEFAULT;
      }
      persistPanel('browserWidth', browserWidth);
    }
  }

  function resetBrowserToHalf() {
    const nav = leftOpen && !focusMode ? leftWidth + HANDLE_W : 0;
    const chat = rightOpen && !isNarrow ? rightWidth + HANDLE_W : 0;
    const available = Math.max(0, workbenchWidth() - nav - chat - HANDLE_W * 2);
    browserWidth = Math.max(BROWSER_WIDTH_MIN, Math.round(available / 2));
    persistPanel('browserWidth', browserWidth);
  }

  function resetRightToHalf() {
    const wbWidth = workbenchWidth();
    const leftPart = !isNarrow && leftOpen ? leftWidth + HANDLE_W : 0;
    const available = Math.max(0, wbWidth - leftPart - HANDLE_W);
    const half = Math.round(available / 2);
    const maxWidth = Math.max(
      RIGHT_WIDTH_MAX,
      Math.ceil(wbWidth * BILINGUAL_COLLAPSE_AT) + 1
    );
    rightWidth = Math.min(maxWidth, Math.max(RIGHT_WIDTH_MIN, half));
    persistPanel('rightWidth', rightWidth);
  }

  function resetBilingualToHalf() {
    bilingualRatio = BILINGUAL_WIDTH_DEFAULT;
    persistPanel('bilingualRatio', bilingualRatio);
  }

  function toggleChat() {
    if (isNarrow) {
      mobileDrawer = mobileDrawer === 'chat' ? 'none' : 'chat';
      return;
    }
    setRightOpen(!rightOpen);
  }

  function handleRecallFromSelection() {
    const text = toolbarText.trim();
    if (!text) return;
    recallRequest = {
      id: ++recallRequestId,
      text,
      ...(selectionPage !== null ? { page: selectionPage } : {}),
      ...(selectionBlockIndex !== null ? { blockIndex: selectionBlockIndex } : {})
    };
    if (isNarrow) mobileDrawer = 'chat';
    else setRightOpen(true);
    closeToolbar();
    window.getSelection()?.removeAllRanges();
  }

  $effect(() =>
    registerCompanionToggle(() => {
      toggleChat();
      return isNarrow ? mobileDrawer === 'chat' : rightOpen;
    })
  );

  $effect(() => {
    if (typeof window === 'undefined') return;
    const onChatCommand = (event: Event) => {
      const action = (event as CustomEvent<{ action?: string }>).detail?.action;
      if (action !== 'open' && action !== 'focus') return;
      if (isNarrow) mobileDrawer = 'chat';
      else setRightOpen(true);
      void loadChatPanel();
      if (action === 'focus') {
        focusChatInput();
      }
    };
    window.addEventListener('ice-reader-chat-command', onChatCommand);
    return () => window.removeEventListener('ice-reader-chat-command', onChatCommand);
  });

  $effect(() => {
    if (typeof window === 'undefined') return;
    const title = article?.title ?? '';
    const page = currentPage;
    const count = pageCount;
    void title;
    void page;
    void count;
    window.dispatchEvent(new Event('ice-reader-context'));
  });

  function toggleNav() {
    if (isNarrow) {
      mobileDrawer = mobileDrawer === 'nav' ? 'none' : 'nav';
      return;
    }
    setLeftOpen(!leftOpen);
  }

  // ---- R3 多视图 ----
  let viewMode = $state<ViewMode>('text');
  /** Reading exercises sit below the text column; PDF view opens them in an overlay panel. */
  let showExercises = $derived(exercisesAvailable && viewMode !== 'pdf');

  $effect(() => {
    if (!exercisesAvailable || viewMode !== 'pdf' || focusMode) {
      pdfExercisesOpen = false;
    }
  });
  let pdfBlob = $state<MaterialBlob | null>(null);
  let pdfData = $state<ArrayBuffer | null>(null);
  let imageBlob = $state<MaterialBlob | null>(null);
  let imageUrl = $state<string | null>(null);

  $effect(() => {
    const cur = imageBlob;
    if (!cur?.data) {
      imageUrl = null;
      return;
    }
    const url = URL.createObjectURL(new Blob([cur.data], { type: cur.mimeType || 'image/jpeg' }));
    imageUrl = url;
    return () => {
      URL.revokeObjectURL(url);
    };
  });
  let pages = $state<MaterialPage[]>([]);
  let currentPage = $state(1);
  let pageCount = $state(0);
  let pdfNumPages = $state(0);
  let pdfRestored = false;

  let hasPdfView = $derived(pdfData !== null);
  function articleMarkdownSource(a: Article | undefined): string | undefined {
    if (!a) return undefined;
    if (a.rawMarkdown?.trim()) return a.rawMarkdown;
    const joined = a.blocks.map((b) => {
      if (b.type === 'h1') return `# ${b.text}`;
      if (b.type === 'h2') return `## ${b.text}`;
      if (b.type === 'h3') return `### ${b.text}`;
      if (b.type === 'li') return `- ${b.text}`;
      if (b.type === 'quote') return `> ${b.text}`;
      if (b.type === 'pre') return '```\n' + b.text + '\n```';
      return b.text;
    }).join('\n\n');
    if (a.kind === 'markdown') return joined;
    const rawText = a.blocks.map((b) => b.text).join('\n');
    if (/(?:^|\n)\s*#{1,6}\s+\S|\*\*[^*\n]+\*\*|`[^`\n]+`|(?:^|\n)\s*[-*]\s+\S|```[\s\S]*?```|(?:^|\n)\s*\|.+\|/.test(rawText)) return joined;
    return undefined;
  }
  let markdownSource = $derived(articleMarkdownSource(article));
  let hasMarkdownView = $derived(Boolean(markdownSource));
  let hasHtmlView = $derived(Boolean(article?.rawHtml));
  let showTextReading = $derived(!hasMarkdownView && !hasHtmlView);
  /** Markdown/网页资料以渲染阅读或源码为主，不显示逐页译文工具。 */
  let showTranslationTools = $derived(viewMode !== 'markdown' && viewMode !== 'html');

  // ---- 逐页对齐译文状态（原地开关，不跳转副本）----
  let toolsOpen = $state(false);
  let docSourceOpen = $state(false);
  let sourceCopied = $state(false);
  let alignedModalOpen = $state(false);
  let alignedAbsorbedOpen = $state(false);
  let alignedCarriedOpen = $state(false);
  let openingAligned = $state(false);
  let browserWebVisible = $derived(
    (browserOpen || mobileDrawer === 'browser') &&
      !focusMode &&
      !cardOpen &&
      !translationOpen &&
      !alignedModalOpen &&
      !toolbarOpen &&
      (mobileDrawer === 'browser' || !isNarrow)
  );
  /** Text/markdown reading keeps the original layout and shows translations under each block. */
  let inlineTranslationOn = $state(false);
  let lastNonAlignedView: Exclude<ViewMode, 'aligned'> = 'text';
  let lastNonAlignedPage = 1;

  let continuingAligned = $state(false);
  let continueProgress = $state<AlignedTranslationProgress | null>(null);
  let continueError = $state('');
  let continueAbort: AbortController | null = null;
  let continueMode = $state<'window' | 'all'>('window');
  let alignedWindowCenter = 1;
  let alignedWindowTargets: number[] = [];
  let alignedWindowPaused = false;

  let retranslatingPage = $state<number | null>(null);
  let retranslatingPartial = $state('');
  let retranslateError = $state('');
  let retranslateAbort: AbortController | null = null;

  let isAlignedCopy = $derived(Boolean(article?.alignedPages?.length));
  /** Legacy aligned copy created by the old "复制生成对齐译本" flow. */
  let isDedicatedAlignedCopy = $derived(Boolean(article?.sourceArticleId && article?.alignedPages?.length));
  let alignedPages = $derived<AlignedPageRecord[]>(article?.alignedPages ?? []);
  let alignedDoneCount = $derived(alignedPages.filter((p) => p.status === 'done').length);
  let alignedPendingOrErrorCount = $derived(
    alignedPages.filter((p) => p.status === 'pending' || p.status === 'error').length
  );
  let currentAligned = $derived.by<AlignedPageRecord | null>(() => {
    if (!isAlignedCopy) return null;
    return alignedPages.find((p) => p.page === currentPage) ?? alignedPages[0] ?? null;
  });
  let currentAlignedOrigParagraphs = $derived.by<string[]>(() => {
    const raw = currentAligned?.originalText?.trim() ?? '';
    if (!raw) return [];
    return raw
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
  });
  let activeAlignedSource = $derived.by<string>(() => {
    if (!currentAligned) return '';
    const reconstructed = reconstructAlignedSourceText(currentAligned);
    return reconstructed || currentAligned.originalText.trim();
  });
  let activeAlignedTranslation = $derived.by<string>(() => {
    if (!currentAligned) return '';
    if (retranslatingPage === currentPage) {
      return retranslatingPartial;
    }
    return currentAligned.translatedText;
  });
  let useAlignedPairGrid = $derived.by<boolean>(() => {
    if (pdfData || !currentAligned) return false;
    if (retranslatingPage === currentPage && Boolean(retranslatingPartial.trim())) return true;
    if (currentAligned.status === 'done') return true;
    return Boolean(currentAligned.translatedText.trim());
  });
  let alignedParagraphPairs = $derived.by<AlignedParagraphPair[]>(() => {
    if (!useAlignedPairGrid || !currentAligned) return [];
    return buildAlignedPairs(activeAlignedSource, activeAlignedTranslation);
  });
  let currentAlignedTranslationPairs = $derived.by<AlignedParagraphPair[]>(() => {
    if (!currentAligned) return [];
    const translation =
      retranslatingPage === currentPage ? retranslatingPartial : currentAligned.translatedText;
    if (!translation.trim()) return [];
    return buildAlignedPairs(activeAlignedSource, translation);
  });

  // Map translated page paragraphs back onto the original article blocks so the text view
  // keeps its original typography and simply appends the translation under each block.
  let inlineTranslationByBlock = $derived.by<Record<number, string>>(() => {
    if (!inlineTranslationOn || !article || isDedicatedAlignedCopy || hasPdfView) return {};
    const blocks = article.blocks;
    if (blocks.length === 0 || alignedPages.length === 0) return {};
    const normalize = (value: string) =>
      value.replace(/\s+/g, ' ').trim().toLowerCase();
    const blockNorms = blocks.map((block) => normalize(block.text));
    const map: Record<number, string> = {};
    let cursor = 0;
    const sorted = [...alignedPages].sort((a, b) => a.page - b.page);

    for (const record of sorted) {
      if (!record.translatedText.trim()) continue;
      const source = reconstructAlignedSourceText(record);
      const pairs = buildAlignedPairs(source, record.translatedText);
      for (const pair of pairs) {
        const translated = pair.translated.trim();
        if (!translated) continue;
        const origParas = (pair.original || '')
          .split(/\n\s*\n/)
          .map((part) => normalize(part))
          .filter(Boolean);
        let lastMatched = -1;
        for (const pn of origParas) {
          let matched = -1;
          for (let j = cursor; j < blocks.length; j++) {
            const bn = blockNorms[j];
            if (!bn) continue;
            if (bn === pn || bn.includes(pn) || pn.includes(bn)) {
              matched = j;
              break;
            }
          }
          if (matched < 0) {
            const from = Math.max(0, cursor - 2);
            const to = Math.min(blocks.length, cursor + 4);
            for (let j = from; j < to; j++) {
              const bn = blockNorms[j];
              if (bn && (bn === pn || bn.includes(pn) || pn.includes(bn))) {
                matched = j;
                break;
              }
            }
          }
          if (matched >= 0) {
            lastMatched = matched;
            cursor = matched + 1;
          }
        }
        if (lastMatched < 0 && cursor < blocks.length) {
          // Paragraph split mismatch fallback: attach to the next unassigned block.
          lastMatched = cursor;
          cursor++;
        }
        if (lastMatched >= 0) {
          map[lastMatched] = map[lastMatched]
            ? `${map[lastMatched]}\n\n${translated}`
            : translated;
        }
      }
    }
    return map;
  });

  function splitPairOriginalBlocks(text: string): string[] {
    return text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  function stripHeadingHashes(text: string): string {
    return text.replace(/^#{1,6}\s+/, '').trim();
  }

  let showPageBar = $derived(viewMode === 'aligned' || viewMode === 'pdf' || pageCount > 1);

  let effectivePageCount = $derived(
    viewMode === 'aligned'
      ? Math.max(alignedPages.length, 1)
      : viewMode === 'pdf'
        ? Math.max(pdfNumPages, pageCount, 1)
        : Math.max(pageCount, 1)
  );

  function abortAlignedTasks() {
    if (continueAbort) {
      continueAbort.abort();
      continueAbort = null;
    }
    if (retranslateAbort) {
      retranslateAbort.abort();
      retranslateAbort = null;
    }
  }

  $effect(() => {
    void [article?.id, currentPage];
    alignedAbsorbedOpen = false;
    alignedCarriedOpen = false;
    retranslateError = '';
  });

  $effect(() => {
    if (viewMode !== 'aligned' || hasPdfView || !currentAligned) return;
    void [
      currentAligned.page,
      currentAligned.status,
      currentAligned.translatedText,
      retranslatingPage,
      useAlignedPairGrid
    ];
    void tick().then(() => refreshSavedHighlights());
  });

  function handleOpenAlignedCopy(copyId: string) {
    alignedModalOpen = false;
    toolsOpen = false;
    if (typeof window !== 'undefined') {
      window.location.hash = `#/read/${encodeURIComponent(copyId)}`;
    }
  }

  function handleOpenSourceArticle() {
    if (!article?.sourceArticleId) return;
    toolsOpen = false;
    if (typeof window !== 'undefined') {
      window.location.hash = `#/read/${encodeURIComponent(article.sourceArticleId)}?page=${currentPage}`;
    }
  }

  function handleExportAligned(mode: 'bilingual' | 'translation') {
    if (!article) return;
    const md = exportAlignedMarkdown(article, mode);
    const safeName = article.title.replace(/[\\/:*?"<>|]+/g, '_').trim() || '对齐译本';
    const suffix = mode === 'bilingual' ? '双语对齐' : '纯译文';
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}-${suffix}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toolsOpen = false;
  }

  function inlineAlignedDirection(a: Article): BilingualDirection {
    if (a.translationDirection) return a.translationDirection;
    const sample = a.blocks.slice(0, 12).map((b) => b.text).join(' ');
    if (sample) {
      try {
        return detectBilingualDirection(sample);
      } catch {
        // Fall through to the UI direction state.
      }
    }
    return bilingualDirection;
  }

  async function persistAlignedRecords(
    articleId: string,
    records: AlignedPageRecord[],
    direction?: BilingualDirection
  ): Promise<void> {
    const cloned = records.map((record) => ({ ...record }));
    await updateArticleMeta(articleId, {
      alignedPages: cloned,
      ...(direction ? { translationDirection: direction } : {})
    }).catch(() => undefined);
    if (article && article.id === articleId) {
      article = {
        ...article,
        alignedPages: cloned,
        ...(direction ? { translationDirection: direction } : {})
      };
    }
  }

  /** One-click toggle: show/hide the aligned translation version without leaving the article. */
  async function toggleAlignedTranslation(): Promise<void> {
    if (!article || openingAligned) return;
    const inlineLayout = !isDedicatedAlignedCopy && !hasPdfView;

    if (inlineLayout) {
      if (viewMode === 'aligned') {
        if (continuingAligned) handlePauseContinueAligned();
        inlineTranslationOn = false;
        const targetView: Exclude<ViewMode, 'aligned'> =
          lastNonAlignedView === 'pdf' && !hasPdfView
            ? 'text'
            : lastNonAlignedView === 'markdown' && !hasMarkdownView
              ? 'text'
              : lastNonAlignedView === 'html' && !hasHtmlView
                ? 'text'
                : lastNonAlignedView;
        switchView(targetView);
        currentPage = Math.min(Math.max(1, lastNonAlignedPage), Math.max(pageCount, 1));
        return;
      }
      if (inlineTranslationOn) {
        inlineTranslationOn = false;
        if (continuingAligned) handlePauseContinueAligned();
        return;
      }

      const targetId = article.id;
      if (viewMode === 'markdown' || viewMode === 'html') {
        switchView('text');
      }
      if (!article.alignedPages?.length) {
        openingAligned = true;
        try {
          const sourcePages =
            pages.length > 0
              ? pages
              : await getArticlePages(targetId).catch(() => [] as MaterialPage[]);
          if (!article || article.id !== targetId) return;
          const records = buildInlineAlignedRecords(article, sourcePages);
          const direction = inlineAlignedDirection(article);
          await persistAlignedRecords(targetId, records, direction);
        } finally {
          openingAligned = false;
        }
      }
      if (!article || article.id !== targetId) return;

      closeCard(false);
      closeToolbar();
      closeTranslation();
      inlineTranslationOn = true;
      alignedWindowPaused = false;
      scheduleAlignedWindow(currentPage);
      return;
    }

    if (viewMode === 'aligned') {
      if (continuingAligned) handlePauseContinueAligned();
      const targetView: Exclude<ViewMode, 'aligned'> =
        lastNonAlignedView === 'pdf' && !hasPdfView
          ? 'text'
          : lastNonAlignedView === 'markdown' && !hasMarkdownView
            ? 'text'
            : lastNonAlignedView;
      switchView(targetView);
      currentPage = Math.min(Math.max(1, lastNonAlignedPage), Math.max(pageCount, 1));
      return;
    }

    const targetId = article.id;
    lastNonAlignedView = viewMode === 'pdf' || viewMode === 'markdown' || viewMode === 'html' ? viewMode : 'text';
    lastNonAlignedPage = currentPage;

    if (!article.alignedPages?.length) {
      openingAligned = true;
      try {
        const sourcePages =
          pages.length > 0
            ? pages
            : await getArticlePages(targetId).catch(() => [] as MaterialPage[]);
        if (!article || article.id !== targetId) return;
        const records = buildInlineAlignedRecords(article, sourcePages);
        const direction = inlineAlignedDirection(article);
        await persistAlignedRecords(targetId, records, direction);
      } finally {
        openingAligned = false;
      }
    }
    if (!article || article.id !== targetId) return;

    closeCard(false);
    closeToolbar();
    closeTranslation();
    stopReading();
    inlineTranslationOn = false;
    viewMode = 'aligned';
    currentPage = Math.min(Math.max(1, currentPage), Math.max(alignedPages.length, 1));
    alignedWindowPaused = false;
    scheduleAlignedWindow(currentPage);
  }

  /**
   * Windowed aligned-translation scheduler: translate a few pages around the page being read.
   * Already translated pages are reused from `alignedPages`; revisiting a page in the window
   * never triggers another API call.
   */
  function scheduleAlignedWindow(center: number) {
    if (!article) return;
    if (alignedWindowPaused) return;
    if (!(inlineTranslationOn || viewMode === 'aligned')) return;
    if (alignedPages.length === 0) return;
    alignedWindowCenter = center;
    const wanted = alignedWindowPages(alignedPages, center);
    const merged = new Set<number>(
      alignedWindowTargets.filter((p) => wanted.includes(p) || p === retranslatingPage)
    );
    for (const p of wanted) {
      if (p === retranslatingPage) continue;
      merged.add(p);
    }
    alignedWindowTargets = [...merged].sort(
      (a, b) => Math.abs(a - center) - Math.abs(b - center) || a - b
    );
    if (alignedWindowTargets.length > 0 && !continuingAligned && retranslateAbort === null) {
      void runAlignedWindowWorker();
    }
  }

  function isFatalAlignedError(error: unknown): boolean {
    if (!(error instanceof AiError)) return false;
    if (error.code === 'no-key') return true;
    if (error.code === 'http') {
      if (error.status === 401 || error.status === 402 || error.status === 403) return true;
      if (error.status === 429 && /上限|预算|额度|余额|quota|budget|limit/i.test(error.message)) {
        return true;
      }
    }
    return false;
  }

  async function runAlignedWindowWorker() {
    if (!article) return;
    const targetId = article.id;
    continuingAligned = true;
    continueMode = 'window';
    continueError = '';
    const controller = new AbortController();
    continueAbort = controller;
    try {
      while (!controller.signal.aborted) {
        const fresh = await getArticle(targetId);
        if (continueAbort !== controller || !fresh || article?.id !== targetId) break;
        if (!fresh.alignedPages?.length) break;
        const records = fresh.alignedPages.map((record) => ({ ...record }));
        const wanted = alignedWindowPages(records, alignedWindowCenter);
        alignedWindowTargets = alignedWindowTargets.filter((p) => wanted.includes(p));
        for (const p of wanted) {
          if (!alignedWindowTargets.includes(p)) alignedWindowTargets.push(p);
        }
        alignedWindowTargets.sort(
          (a, b) => Math.abs(a - alignedWindowCenter) - Math.abs(b - alignedWindowCenter) || a - b
        );
        const nextPage = alignedWindowTargets.shift();
        if (nextPage === undefined) break;

        const direction = inlineAlignedDirection(fresh);
        retranslatingPage = nextPage;
        retranslatingPartial = '';
        continueProgress = {
          copyArticleId: targetId,
          totalPages: records.length,
          completedPages: records.filter((r) => r.status === 'done').length,
          failedPages: records.filter((r) => r.status === 'error').length,
          currentPage: nextPage,
          stitchedCount: records.filter((r) => Boolean(r.carriedFromNext)).length,
          cachedPages: 0,
          status: 'running',
          message: `正在翻译第 ${nextPage} 页附近`
        };

        const { record: updated, error } = await retranslateInlineAlignedPage(
          fresh,
          records,
          nextPage,
          {
            direction,
            // Reuse the locally cached translation when the source text is unchanged.
            force: false,
            signal: controller.signal,
            onDelta: (partial) => {
              if (continueAbort === controller && retranslatingPage === nextPage) {
                retranslatingPartial = partial;
              }
            }
          }
        );
        if (continueAbort !== controller || article?.id !== targetId) break;

        const nextRecords = records.map((record) =>
          record.page === nextPage ? updated : record
        );
        await persistAlignedRecords(targetId, nextRecords, direction);
        retranslatingPage = null;
        retranslatingPartial = '';

        if (error) {
          if (error instanceof AiError && error.code === 'aborted') break;
          if (isFatalAlignedError(error)) {
            continueError = error instanceof Error ? error.message : '对齐译文翻译失败';
            break;
          }
        }
      }
    } catch (err) {
      if (continueAbort === controller && !(err instanceof AiError && err.code === 'aborted')) {
        continueError = err instanceof Error ? err.message : '对齐译文翻译失败，请稍后重试。';
      }
    } finally {
      if (continueAbort === controller) {
        continueAbort = null;
        continuingAligned = false;
        continueProgress = null;
        if (retranslatingPage !== null) {
          retranslatingPage = null;
          retranslatingPartial = '';
        }
        // A page change may have happened while the last page was finishing.
        setTimeout(() => {
          if (continueAbort === null) scheduleAlignedWindow(alignedWindowCenter);
        }, 0);
      }
    }
  }

  $effect(() => {
    const active = Boolean(article) && (inlineTranslationOn || viewMode === 'aligned');
    const page = currentPage;
    const articleId = article?.id;
    const count = alignedPages.length;
    if (!active || !articleId || count === 0) return;
    untrack(() => scheduleAlignedWindow(page));
  });

  async function handleContinueAligned() {
    if (!article || continuingAligned || retranslatingPage !== null) return;
    const targetId = article.id;
    continuingAligned = true;
    continueMode = 'all';
    alignedWindowPaused = false;
    alignedWindowTargets = [];
    continueError = '';
    continueProgress = null;
    const controller = new AbortController();
    continueAbort = controller;
    try {
      if (isDedicatedAlignedCopy) {
        const updated = await continueAlignedTranslation(targetId, {
          signal: controller.signal,
          onProgress: (p) => {
            if (continueAbort !== controller || article?.id !== targetId) return;
            continueProgress = p;
            if (p.status === 'error' && p.message) {
              continueError = p.message;
            }
            void getArticle(targetId).then((fresh) => {
              if (fresh && article?.id === targetId && continueAbort === controller) {
                article = fresh;
              }
            });
          }
        });
        if (continueAbort === controller && article?.id === targetId) {
          article = updated;
        }
        return;
      }

      const fresh = await getArticle(targetId);
      if (continueAbort !== controller || !fresh || article?.id !== targetId) return;
      if (!fresh.alignedPages?.length) throw new Error('还没有生成对齐译文');
      const direction = inlineAlignedDirection(fresh);
      const result = await runInlineAlignedTranslation({
        article: fresh,
        records: fresh.alignedPages,
        direction,
        signal: controller.signal,
        onProgress: (p) => {
          if (continueAbort !== controller || article?.id !== targetId) return;
          continueProgress = p;
          if (p.status === 'error' && p.message) {
            continueError = p.message;
          }
          if (p.status === 'running' && retranslatingPage !== p.currentPage) {
            retranslatingPage = p.currentPage;
            retranslatingPartial = '';
          }
        },
        onRecords: async (records, progress) => {
          if (continueAbort !== controller || article?.id !== targetId) return;
          await persistAlignedRecords(targetId, records, direction);
          if (continueAbort !== controller || article?.id !== targetId) return;
          const active = records.find((record) => record.page === progress.currentPage);
          if (
            retranslatingPage === progress.currentPage &&
            (progress.status !== 'running' ||
              !active ||
              active.status === 'done' ||
              active.status === 'error' ||
              active.status === 'pending')
          ) {
            retranslatingPage = null;
            retranslatingPartial = '';
          }
        },
        onDelta: (page, partial) => {
          if (continueAbort !== controller || article?.id !== targetId) return;
          retranslatingPage = page;
          retranslatingPartial = partial;
        }
      });
      if (continueAbort === controller && article?.id === targetId) {
        if (result.stopped === 'error' && result.errorMessage) {
          continueError = result.errorMessage;
        }
      }
    } catch (err) {
      if (continueAbort === controller && !(err instanceof AiError && err.code === 'aborted')) {
        continueError = err instanceof Error ? err.message : '继续补译失败，请稍后重试。';
      }
    } finally {
      if (continueAbort === controller) {
        continueAbort = null;
        continuingAligned = false;
        if (retranslatingPage !== null) {
          retranslatingPage = null;
          retranslatingPartial = '';
        }
        // After a full run the sliding window has nothing left to do.
        if (continueMode === 'all') continueMode = 'window';
      }
    }
  }

  function handlePauseContinueAligned() {
    alignedWindowTargets = [];
    // A user pause must stick: stop the window from restarting itself.
    alignedWindowPaused = true;
    continueAbort?.abort();
  }

  async function handleRetranslatePage(targetPage: number) {
    if (!article || continuingAligned) return;
    const targetId = article.id;
    retranslateAbort?.abort();
    const controller = new AbortController();
    retranslateAbort = controller;
    retranslatingPage = targetPage;
    retranslatingPartial = '';
    retranslateError = '';
    try {
      if (isDedicatedAlignedCopy) {
        const updatedRecord = await retranslateAlignedPage(targetId, targetPage, {
          signal: controller.signal,
          onDelta: (partial) => {
            if (retranslateAbort === controller && retranslatingPage === targetPage) {
              retranslatingPartial = partial;
            }
          }
        });
        if (retranslateAbort === controller && article?.id === targetId) {
          const fresh = await getArticle(targetId);
          if (retranslateAbort === controller && fresh && article?.id === targetId) {
            article = fresh;
          } else if (retranslateAbort === controller && article?.alignedPages) {
            article = {
              ...article,
              alignedPages: article.alignedPages.map((p) =>
                p.page === targetPage ? updatedRecord : p
              )
            };
          }
        }
        return;
      }

      const fresh = await getArticle(targetId);
      if (retranslateAbort !== controller || !fresh || article?.id !== targetId) return;
      if (!fresh.alignedPages?.length) throw new Error('还没有生成对齐译文');
      const records = fresh.alignedPages.map((record) => ({ ...record }));
      const direction = inlineAlignedDirection(fresh);
      const { record: updatedRecord, error: retranslateFailure } = await retranslateInlineAlignedPage(
        fresh,
        records,
        targetPage,
        {
          direction,
          signal: controller.signal,
          onDelta: (partial) => {
            if (retranslateAbort === controller && retranslatingPage === targetPage) {
              retranslatingPartial = partial;
            }
          }
        }
      );
      if (retranslateAbort === controller && article?.id === targetId) {
        const next = records.map((record) => (record.page === targetPage ? updatedRecord : record));
        await persistAlignedRecords(targetId, next, direction);
        if (
          retranslateFailure &&
          !(retranslateFailure instanceof AiError && retranslateFailure.code === 'aborted')
        ) {
          retranslateError =
            retranslateFailure instanceof Error
              ? retranslateFailure.message
              : '重译本页失败，请稍后重试。';
        }
      }
    } catch (err) {
      if (retranslateAbort === controller && !(err instanceof AiError && err.code === 'aborted')) {
        retranslateError = err instanceof Error ? err.message : '重译本页失败，请稍后重试。';
        const fresh = await getArticle(targetId).catch(() => undefined);
        if (retranslateAbort === controller && fresh && article?.id === targetId) {
          article = fresh;
        }
      }
    } finally {
      if (retranslateAbort === controller) {
        retranslateAbort = null;
        if (retranslatingPage === targetPage) {
          retranslatingPage = null;
          retranslatingPartial = '';
        }
      }
    }
  }

  function handleAbortRetranslate() {
    if (!retranslateAbort && continuingAligned && continueMode === 'window') {
      handlePauseContinueAligned();
      return;
    }
    retranslateAbort?.abort();
  }

  // ---- R9 双栏 ----
  let visibleIndices = $state<number[]>([]);
  let hoverBlockIndex = $state<number | null>(null);
  let bilingualDirection = $state<BilingualDirection>('en-zh');
  let bilingualMounted = $state(false);

  $effect(() => {
    if (!bilingualOn) {
      bilingualMounted = false;
      return;
    }
    let cancelled = false;
    void import('../components/reader/BilingualPane.svelte').then((m) => {
      if (cancelled) return;
      LoadedBilingualPane = m.default;
      bilingualMounted = true;
    });
    return () => {
      cancelled = true;
    };
  });

  // ---- R6 摘录所需上下文 ----
  let knowledgePoints = $state<KnowledgePoint[]>([]);
  let selectionBlockIndex = $state<number | null>(null);
  let selectionPage = $state<number | null>(null);

  $effect(() => {
    const spaceId = article?.spaceId;
    if (!spaceId) {
      knowledgePoints = [];
      return;
    }
    let cancelled = false;
    void listKnowledgePoints(spaceId)
      .then((list) => {
        if (!cancelled) knowledgePoints = list;
      })
      .catch(() => {
        if (!cancelled) knowledgePoints = [];
      });
    return () => {
      cancelled = true;
    };
  });

  // ---- R7 学习状态与续读 ----
  let studyStatus = $state<MaterialStudyStatus | undefined>(undefined);
  let studyBusy = $state(false);

  function persistLocation(page?: number, progress?: number) {
    if (!article) return;
    try {
      saveLastLearningLocation({
        route: `#/read/${encodeURIComponent(article.id)}`,
        label: article.title,
        articleId: article.id,
        spaceId: article.spaceId,
        page,
        scrollProgress: progress
      });
    } catch {
      // Ignore storage errors
    }
  }

  // 每页首个段落在全文 blocks 中的索引（用于文本视图下按页跳转）
  let pageStartIndex = $derived.by<number[]>(() => {
    const out: number[] = [];
    let cursor = 0;
    for (const p of pages) {
      out.push(cursor);
      cursor += (p.blocks ?? [{ type: 'p' as const, text: p.text }]).length;
    }
    return out;
  });

  function goToPage(page: number, scroll = true) {
    const safe = Math.max(1, Math.min(effectivePageCount, Math.round(page)));
    const changed = safe !== currentPage;
    currentPage = safe;
    if (article) {
      const inlineAligned = viewMode === 'aligned' && !article.sourceArticleId;
      if (!inlineAligned) {
        void updateArticleMeta(article.id, { lastPage: safe }).catch(() => {});
      }
      persistLocation(safe, articleScrollProgress);
    }
    // Only an actual page change asks the PDF view to jump; a clamped/out-of-range swipe at the
    // first/last page must not bump the token and scroll back to the current page's top.
    if (scroll && changed && hasPdfView && (viewMode === 'pdf' || viewMode === 'aligned')) {
      pdfJumpToken += 1;
    }
    if (!scroll || viewMode === 'pdf') return;
    if (viewMode === 'aligned') {
      if (typeof window !== 'undefined' && window.scrollY > 80) {
        markProgrammaticScroll(520);
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
      }
      return;
    }
    markProgrammaticScroll(650);
    const startIdx = pageCount > 1 ? (pageStartIndex[safe - 1] ?? 0) : safe - 1;
    const el = articleEl?.querySelector<HTMLElement>(`[data-block-index="${startIdx}"]`);
    el?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  }

  /** PDF continuous scroll reported a new visible page; keep currentPage/progress in sync without jumping. */
  function handlePdfVisiblePage(next: number) {
    const safe = Math.max(1, Math.min(effectivePageCount, Math.round(next)));
    if (inlineTranslationOn || viewMode === 'aligned') scheduleAlignedWindow(safe);
    if (safe === currentPage) return;
    currentPage = safe;
    if (article) {
      pendingPdfSavePage = safe;
      if (pdfPageSaveTimer) clearTimeout(pdfPageSaveTimer);
      pdfPageSaveTimer = setTimeout(() => {
        pdfPageSaveTimer = null;
        const pageToSave = pendingPdfSavePage;
        pendingPdfSavePage = null;
        if (!article || pageToSave === null) return;
        const inlineAligned = viewMode === 'aligned' && !article.sourceArticleId;
        if (!inlineAligned) {
          void updateArticleMeta(article.id, { lastPage: pageToSave }).catch(() => {});
        }
        persistLocation(pageToSave, articleScrollProgress);
      }, 350);
    }
  }

  function handlePdfProgress(progress: number) {
    const p = Math.min(1, Math.max(0, progress));
    latestPdfProgress = p;
    articleScrollProgress = p;
    readingProgress = p;
    if (pdfProgressSaveTimer) clearTimeout(pdfProgressSaveTimer);
    pdfProgressSaveTimer = setTimeout(() => {
      pdfProgressSaveTimer = null;
      if (!article) return;
      const value = latestPdfProgress;
      void updateProgress(article.id, value).catch(() => {});
      persistLocation(currentPage, value);
    }, 350);
  }

  function flushPdfProgress() {
    const hasProgress = Boolean(pdfProgressSaveTimer);
    const hasPage = Boolean(pdfPageSaveTimer);
    if (pdfProgressSaveTimer) {
      clearTimeout(pdfProgressSaveTimer);
      pdfProgressSaveTimer = null;
    }
    if (pdfPageSaveTimer) {
      clearTimeout(pdfPageSaveTimer);
      pdfPageSaveTimer = null;
    }
    const pageToSave = pendingPdfSavePage;
    pendingPdfSavePage = null;
    if (!article || (!hasProgress && !hasPage)) return;
    if (hasPage && pageToSave !== null) {
      const inlineAligned = viewMode === 'aligned' && !article.sourceArticleId;
      if (!inlineAligned) {
        void updateArticleMeta(article.id, { lastPage: pageToSave }).catch(() => {});
      }
    }
    if (hasProgress) {
      void updateProgress(article.id, latestPdfProgress).catch(() => {});
    }
    persistLocation(pageToSave ?? currentPage, latestPdfProgress);
  }

  function updateReadingProgressFromWindow() {
    if (progressRaf) return;
    progressRaf = requestAnimationFrame(() => {
      progressRaf = 0;
      if (viewMode === 'pdf') return;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const p = maxScroll <= 0 ? 0 : Math.min(1, Math.max(0, window.scrollY / maxScroll));
      readingProgress = p;
      articleScrollProgress = p;
    });
  }

  function scrollWindowBy(delta: number) {
    if (typeof window !== 'undefined' && typeof window.scrollBy === 'function') {
      try {
        window.scrollBy({ top: delta, left: 0, behavior: 'auto' });
        return;
      } catch {
        // fall through to scrollingElement
      }
    }
    const se = document.scrollingElement || document.documentElement;
    if (se) se.scrollTop = Math.max(0, se.scrollTop + delta);
  }

  function scrollPdfViewportBy(delta: number) {
    const vp = document.querySelector<HTMLElement>('.pdf-viewport');
    if (!vp) return;
    if (typeof vp.scrollBy === 'function') {
      try {
        vp.scrollBy({ top: delta, left: 0, behavior: 'auto' });
        return;
      } catch {
        // fall through to scrollTop
      }
    }
    vp.scrollTop = Math.max(0, vp.scrollTop + delta);
  }

  function visibleTextBlockIndex(): number | null {
    if (!articleEl) return null;
    const line = (window.innerHeight || document.documentElement.clientHeight || 600) * 0.35;
    let best: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const el of articleEl.querySelectorAll<HTMLElement>('[data-block-index]')) {
      const r = el.getBoundingClientRect();
      if (r.height === 0 && r.width === 0) continue;
      const dist = r.top <= line && r.bottom >= line ? 0 : Math.min(Math.abs(r.top - line), Math.abs(r.bottom - line));
      if (dist < bestDist) {
        bestDist = dist;
        best = Number(el.dataset.blockIndex);
      }
    }
    return best;
  }

  /** Map the block currently at the reading line to the aligned page containing it. */
  function alignedPageForVisibleBlock(): number | null {
    if (!article || alignedPages.length === 0) return null;
    const idx = visibleTextBlockIndex();
    if (idx === null) return null;
    return alignedPageForBlock(alignedPages, article.blocks, idx);
  }

  /** Inline translation follows the reader's scroll position, translating the next pages ahead. */
  function followInlineAlignedScroll() {
    if (!article || !inlineTranslationOn || hasPdfView) return;
    const page = alignedPageForVisibleBlock();
    if (page === null || page === alignedWindowCenter) return;
    scheduleAlignedWindow(page);
  }

  function headingItemsForNavigation() {
    if (!article) return [];
    return article.blocks
      .map((block, index) => ({ index, type: block.type }))
      .filter((item) => item.type === 'h1' || item.type === 'h2' || item.type === 'h3');
  }

  /** Whether a left/right step can actually move; used to avoid swallowing edge gestures. */
  function canStepReadingPage(direction: -1 | 1): boolean {
    if (effectivePageCount > 1 && (viewMode === 'pdf' || viewMode === 'aligned' || viewMode === 'text' || viewMode === 'markdown')) {
      const target = currentPage + direction;
      return target >= 1 && target <= effectivePageCount;
    }
    if ((viewMode !== 'text' && viewMode !== 'markdown' && viewMode !== 'html') || !article) return false;
    if (viewMode === 'html') {
      const headings = articleEl ? Array.from(articleEl.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) : [];
      if (!headings.length) return true;
      const center = window.innerHeight / 2;
      const current = headings.findIndex((el) => el.getBoundingClientRect().top >= center);
      return direction > 0 ? current !== -1 && current < headings.length : current !== 0;
    }
    const headingItems = headingItemsForNavigation();
    if (headingItems.length > 0 && articleEl) {
      const currentBlock = visibleTextBlockIndex() ?? blockIndexNearestCenter() ?? 0;
      return pickAdjacentHeadingIndex(headingItems, currentBlock, direction) !== null;
    }
    return true;
  }

  /**
   * Left/right only: switch to the previous/next page (or chapter heading in a single-page long
   * text). Vertical keys and wheels never call this.
   */
  function stepReadingPage(direction: -1 | 1) {
    if (effectivePageCount > 1 && (viewMode === 'pdf' || viewMode === 'aligned' || viewMode === 'text' || viewMode === 'markdown')) {
      const target = currentPage + direction;
      if (target >= 1 && target <= effectivePageCount) goToPage(target);
      return;
    }
    if ((viewMode !== 'text' && viewMode !== 'markdown' && viewMode !== 'html') || !article) return;
    if (viewMode === 'html') {
      const headings = articleEl ? Array.from(articleEl.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) : [];
      if (!headings.length) return;
      const center = window.innerHeight / 2;
      const index = headings.findIndex((el) => el.getBoundingClientRect().top >= center);
      const target = direction > 0
        ? (index === -1 ? undefined : headings[index])
        : headings[Math.max(0, (index === -1 ? headings.length : index) - 1)];
      if (target) target.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
      return;
    }
    const headingItems = headingItemsForNavigation();
    if (headingItems.length > 0 && articleEl) {
      const currentBlock = visibleTextBlockIndex() ?? blockIndexNearestCenter() ?? 0;
      const heading = pickAdjacentHeadingIndex(headingItems, currentBlock, direction);
      if (heading === null) return;
      markProgrammaticScroll(650);
      const el = articleEl.querySelector<HTMLElement>(`[data-block-index="${heading}"]`);
      el?.scrollIntoView({
        block: 'start',
        behavior: prefersReducedMotion() ? 'instant' : 'smooth'
      });
      return;
    }
    // No chapter headings (or markdown view): step one reading screen like a page.
    const viewportH = window.innerHeight || document.documentElement.clientHeight || 600;
    markProgrammaticScroll(320);
    scrollWindowBy(direction * Math.max(160, Math.round(viewportH * 0.85)));
  }

  function jumpToBlock(blockIndex: number) {
    if (viewMode === 'pdf') {
      let cursor = 0;
      for (const p of pages) {
        const len = (p.blocks ?? [{ type: 'p' as const, text: p.text }]).length;
        if (blockIndex < cursor + len) {
          goToPage(p.page);
          return;
        }
        cursor += len;
      }
      return;
    }
    const el = articleEl?.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`);
    el?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  }

  async function setStudyStatus(next: MaterialStudyStatus) {
    if (!article || studyBusy) return;
    studyBusy = true;
    try {
      await updateArticleMeta(article.id, { studyStatus: next });
      if (next === 'completed') iceCue('read_09');
      studyStatus = next;
      article.studyStatus = next;
    } catch {
      // Ignore failures; the button stays available
    } finally {
      studyBusy = false;
    }
  }

  type ReaderTabSnapshot = {
    article: Article;
    pages: MaterialPage[];
    pageCount: number;
    currentPage: number;
    pdfNumPages: number;
    pdfRestored: boolean;
    pdfBlob: MaterialBlob | null;
    pdfData: ArrayBuffer | null;
    imageBlob: MaterialBlob | null;
    viewMode: ViewMode;
    lastNonAlignedView: Exclude<ViewMode, 'aligned'>;
    lastNonAlignedPage: number;
    articleScrollProgress: number;
    latestPdfProgress: number;
    readingProgress: number;
    courseMode: boolean;
    courseChat: boolean;
    bilingualDirection: BilingualDirection;
    studyStatus: MaterialStudyStatus | undefined;
  };

  const READER_TAB_SNAPSHOT_LIMIT = 3;
  const readerTabSnapshots = new Map<string, ReaderTabSnapshot>();
  let lastReaderEffectArticleId = '';

  function saveReaderTabSnapshot(id: string): void {
    if (!article || article.id !== id) return;
    const snapshot: ReaderTabSnapshot = {
      article,
      pages,
      pageCount,
      currentPage,
      pdfNumPages,
      pdfRestored,
      pdfBlob,
      pdfData,
      imageBlob,
      viewMode,
      lastNonAlignedView,
      lastNonAlignedPage,
      articleScrollProgress,
      latestPdfProgress,
      readingProgress,
      courseMode,
      courseChat,
      bilingualDirection,
      studyStatus
    };
    readerTabSnapshots.delete(id);
    readerTabSnapshots.set(id, snapshot);
    while (readerTabSnapshots.size > READER_TAB_SNAPSHOT_LIMIT) {
      const oldest = readerTabSnapshots.keys().next().value;
      if (oldest === undefined) break;
      readerTabSnapshots.delete(oldest);
    }
  }

  function takeReaderTabSnapshot(id: string): ReaderTabSnapshot | undefined {
    const hit = readerTabSnapshots.get(id);
    if (!hit) return undefined;
    readerTabSnapshots.delete(id);
    readerTabSnapshots.set(id, hit);
    return hit;
  }

  let pdfCacheKey = $derived.by(() => {
    if (!pdfBlob || !article || routeInitialPage) return undefined;
    const sourceId = pdfBlob.articleId || article.id;
    return `${sourceId}:${pdfBlob.updatedAt ?? 0}:${pdfBlob.size ?? 0}`;
  });

  // Load article when articleId changes
  $effect(() => {
    void retryLoad;
    needsOriginal = false;
    loadFailed = false;
    focusMode = false;
    const id = articleId;
    const sameArticleReload = lastReaderEffectArticleId === id;
    lastReaderEffectArticleId = id;
    let cancelled = false;
    loading = true;
    notFound = false;
    progressRestored = false;
    floatingFolded = false;
    autoCollapsedForEntry = false;
    chromeDormant = false;
    chromeHover = false;
    chromeFocus = false;
    readingProgress = 0;
    articleScrollProgress = 0;
    latestPdfProgress = 0;
    pdfJumpToken = 0;
    routeInitialPage = false;
    if (pdfProgressSaveTimer) {
      clearTimeout(pdfProgressSaveTimer);
      pdfProgressSaveTimer = null;
    }
    if (pdfPageSaveTimer) {
      clearTimeout(pdfPageSaveTimer);
      pdfPageSaveTimer = null;
    }
    pendingPdfSavePage = null;
    textTouchStart = null;
    textWheelAccumX = 0;
    article = undefined;
    untrack(() => {
      kbCursor = null;
      kbFocused = false;
      kbAnnouncement = '';
      lastLookupViaKeyboard = false;
      skipAutoKbOnFocus = false;
      pdfBlob = null;
      pdfData = null;
      imageBlob = null;
      pages = [];
      currentPage = 1;
      pageCount = 0;
      pdfNumPages = 0;
      pdfRestored = false;
      viewMode = 'text';
      studyStatus = undefined;
      visibleIndices = [];
      alignedModalOpen = false;
      openingAligned = false;
      inlineTranslationOn = false;
      lastNonAlignedView = 'text';
      lastNonAlignedPage = 1;
      continuingAligned = false;
      continueProgress = null;
      continueError = '';
      continueMode = 'window';
      alignedWindowCenter = 1;
      alignedWindowTargets = [];
      alignedWindowPaused = false;
      retranslatingPage = null;
      retranslatingPartial = '';
      retranslateError = '';
      abortAlignedTasks();
      closeCard(false);
      closeToolbar();
      closeTranslation();
      stopReading();
    });

    const cachedSnapshot = sameArticleReload ? undefined : takeReaderTabSnapshot(id);
    if (sameArticleReload) readerTabSnapshots.delete(id);
    if (cachedSnapshot) {
      untrack(() => {
        article = cachedSnapshot.article;
        pages = cachedSnapshot.pages;
        pageCount = cachedSnapshot.pageCount;
        currentPage = cachedSnapshot.currentPage;
        pdfNumPages = cachedSnapshot.pdfNumPages;
        pdfRestored = cachedSnapshot.pdfRestored;
        pdfBlob = cachedSnapshot.pdfBlob;
        pdfData = cachedSnapshot.pdfData;
        imageBlob = cachedSnapshot.imageBlob;
        viewMode = cachedSnapshot.viewMode;
        lastNonAlignedView = cachedSnapshot.lastNonAlignedView;
        lastNonAlignedPage = cachedSnapshot.lastNonAlignedPage;
        articleScrollProgress = cachedSnapshot.articleScrollProgress;
        latestPdfProgress = cachedSnapshot.latestPdfProgress;
        readingProgress = cachedSnapshot.readingProgress;
        courseMode = cachedSnapshot.courseMode;
        courseChat = cachedSnapshot.courseChat;
        bilingualDirection = cachedSnapshot.bilingualDirection;
        studyStatus = cachedSnapshot.studyStatus;
        loading = false;
        progressRestored = true;
      });
      void updateArticleMeta(id, { lastOpenedAt: Date.now() }).catch(() => {});
      void (async () => {
        await tick();
        if (cancelled) return;
        await (document.fonts?.ready ?? Promise.resolve());
        if (cancelled) return;
        if (cachedSnapshot.viewMode !== 'pdf') {
          restoreProgress(cachedSnapshot.articleScrollProgress);
          if (cachedSnapshot.articleScrollProgress > 0.001) {
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            });
            if (cancelled) return;
            restoreProgress(cachedSnapshot.articleScrollProgress);
          }
          if (cachedSnapshot.pageCount > 1) {
            syncPageFromTextScroll();
            requestAnimationFrame(() => {
              if (!cancelled) syncPageFromTextScroll();
            });
          }
        }
        persistLocation(cachedSnapshot.currentPage, cachedSnapshot.articleScrollProgress);
        if (!cachedSnapshot.courseMode) void refreshSavedHighlights();
        if (exercisesAvailable) void loadExercisesSection();
        saveReaderTabSnapshot(id);
      })();
      return () => {
        cancelled = true;
        untrack(() => {
          flushPdfProgress();
          saveReaderTabSnapshot(id);
          abortAlignedTasks();
          closeToolbar();
          closeTranslation();
          stopReading();
          clearAllHighlights();
        });
      };
    }

    void Promise.all([getArticle(id), getArticleSummary(id)]).then(async ([loaded, summary]) => {
      if (cancelled) return;
      if (summary?.readability === 'missing-original') {
        needsOriginal = true;
        loading = false;
        return;
      }
      if (!loaded) {
        notFound = true;
        loading = false;
        return;
      }
      studyStatus = loaded.studyStatus;

      // R3: 探测原版 PDF / 分页文本 / Markdown 能力
      const needsLinkedLookup = !loaded.alignedPages?.length && !loaded.sourceArticleId;
      const [ownBlob, loadedPages] = await Promise.all([
        getArticleBlob(id).catch(() => undefined),
        getArticlePages(id).catch(() => [] as MaterialPage[])
      ]);
      // An aligned copy keeps no file of its own: show its source's original PDF, so the
      // copy can also be read in the original layout instead of only as extracted text.
      const blob = ownBlob ?? (loaded.sourceArticleId
        ? await getArticleBlob(loaded.sourceArticleId).catch(() => undefined)
        : undefined);
      if (cancelled) return;
      if (!blob && !loaded.blocks.some(b => b.text.trim()) && !loadedPages.some(p => p.text?.trim() || p.blocks?.some(b => b.text.trim()))) {
        loadFailed = true;
        loading = false;
        return;
      }
      courseMode = !!loaded.spaceId ||
        (summary?.role === 'course-material' && loaded.readingNamespace !== 'reading' ||
          summary?.roleOverride === 'course-material');
      bilingualOn = false;
      courseChat = !!loaded.spaceId || courseMode;
      // No explicit choice: keep the chat pane folded until AI is configured, so an
      // unconfigured reader is not squeezed by an empty assistant panel.
      const openChatFromRoute = initialTab === 'chat' || Boolean(chatSessionId);
      rightOpen = openChatFromRoute
        ? true
        : loadFlag(
            courseChat ? 'courseChat' : 'englishChat',
            readerChatDefaultOpen() && aiConfigured()
          );
      mobileDrawer = openChatFromRoute && isNarrow ? 'chat' : 'none';
      article = loaded;
      loading = false;
      if (loaded.kind === 'sample') iceCue('start_01');
      void updateArticleMeta(id, { lastOpenedAt: Date.now() }).catch(() => {});
      if (needsLinkedLookup) {
        // Adopt an existing aligned copy's pages onto the original so the inline
        // translation toggle works without opening the copy.
        const linked = await findLinkedAlignedArticle(id).catch(() => undefined);
        if (cancelled) return;
        if (linked?.alignedPages?.length) {
          const records = linked.alignedPages.map((record) => ({ ...record }));
          loaded.alignedPages = records;
          if (linked.translationDirection) {
            loaded.translationDirection = linked.translationDirection;
          }
          article = { ...loaded };
          void updateArticleMeta(id, {
            alignedPages: records,
            ...(loaded.translationDirection
              ? { translationDirection: loaded.translationDirection }
              : {})
          }).catch(() => {});
        }
      }
      const isPdfBlob =
        blob && (blob.mimeType === 'application/pdf' || /\.pdf$/i.test(blob.fileName ?? ''));
      const isImageBlob =
        blob &&
        (loaded.kind === 'image' ||
          blob.mimeType?.startsWith('image/') ||
          /\.(?:jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(blob.fileName ?? ''));
      if (blob && isPdfBlob) {
        pdfBlob = blob;
        pdfData = blob.data;
        imageBlob = null;
      } else if (blob && isImageBlob) {
        imageBlob = blob;
        pdfBlob = null;
        pdfData = null;
      }
      pages = loadedPages ?? [];
      const alignedCount = loaded.alignedPages?.length ?? 0;
      const dedicatedCopy = Boolean(loaded.sourceArticleId && alignedCount > 0);
      pageCount = Math.max(
        loadedPages?.length ?? 0,
        loaded.pageCount ?? 0,
        dedicatedCopy ? alignedCount : 0
      );
      lastNonAlignedView = isPdfBlob ? 'pdf' : 'text';
      docSourceOpen = false;
      sourceCopied = false;
      const loadedMarkdown = articleMarkdownSource(loaded);
      const loadedHtml = Boolean(loaded.rawHtml);
      viewMode = isPdfBlob ? 'pdf' : dedicatedCopy ? 'aligned' : loadedHtml ? 'html' : loadedMarkdown ? 'markdown' : 'text';
      if (viewMode === 'html' || viewMode === 'markdown') lastNonAlignedView = viewMode;
      if (loaded.translationDirection) {
        bilingualDirection = loaded.translationDirection;
      }
      const startPage = Math.max(
        1,
        Math.round(initialPage ?? loaded.lastPage ?? 1)
      );
      currentPage = Math.min(Math.max(startPage, 1), Math.max(pageCount, 1));
      routeInitialPage = initialPage !== undefined;
      articleScrollProgress = loaded.progress;
      latestPdfProgress = loaded.progress;
      readingProgress = Math.min(1, Math.max(0, loaded.progress));

      await tick();
      if (cancelled) return;
      await (document.fonts?.ready ?? Promise.resolve());
      if (cancelled) return;
      restoreProgress(loaded.progress);
      if (loaded.progress > 0.001) {
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
          });
        });
        if (cancelled) return;
        restoreProgress(loaded.progress);
      }
      progressRestored = true;
      // Restoring scroll is programmatic; sync the page bar once the restored layout is measured.
      if (pageCount > 1 && viewMode !== 'pdf') {
        syncPageFromTextScroll();
        requestAnimationFrame(() => {
          if (!cancelled) syncPageFromTextScroll();
        });
      }
      persistLocation(currentPage, loaded.progress);
      if (!courseMode) await refreshSavedHighlights();
      if (exercisesAvailable) void loadExercisesSection();
      saveReaderTabSnapshot(id);
    }).catch(() => {
      if (!cancelled && !article) {
        loading = false;
        loadFailed = true;
      }
    });

    return () => {
      cancelled = true;
      untrack(() => {
        flushPdfProgress();
        saveReaderTabSnapshot(id);
        abortAlignedTasks();
        closeToolbar();
        closeTranslation();
        stopReading();
        clearAllHighlights();
      });
    };
  });

  // Recompute saved underlines when words change
  $effect(() => {
    const unsub = onWordsChanged(() => {
      void refreshSavedHighlights();
      void syncActiveSavedState();
    });
    return unsub;
  });

  // Recompute saved underlines when the rendered HTML article root mounts or changes.
  $effect(() => {
    const root = articleEl;
    const current = article;
    const mode = viewMode;
    if (!root || !current || courseMode || mode !== 'html') return;
    void tick().then(() => {
      if (articleEl === root) void refreshSavedHighlights();
    });
  });

  // Top reading progress bar for text/markdown/aligned: rAF-throttled window scroll ratio.
  $effect(() => {
    const current = article;
    const mode = viewMode;
    if (!current || mode === 'pdf' || (mode === 'aligned' && hasPdfView)) return;
    const onScroll = () => updateReadingProgressFromWindow();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    updateReadingProgressFromWindow();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (progressRaf) {
        cancelAnimationFrame(progressRaf);
        progressRaf = 0;
      }
    };
  });

  /** Sync the page bar to the block at the reading line after a text scroll or restore. */
  function syncPageFromTextScroll() {
    if (viewMode === 'pdf') return;
    const idx = visibleTextBlockIndex();
    if (idx === null) return;
    const page = resolvePageForBlockIndex(idx, pageStartIndex);
    const safe = Math.max(1, Math.min(effectivePageCount, page));
    if (safe !== currentPage) {
      currentPage = safe;
      if (article) {
        persistLocation(safe, articleScrollProgress);
        void updateArticleMeta(article.id, { lastPage: safe }).catch(() => {});
      }
    }
  }

  // Inline translation follows continuous text scrolling even when the article has only one
  // visible page (pageCount is 0/1 for most web and text articles). The aligned virtual pages
  // are independent of the reader's page bar, so scroll position must drive the translation window.
  $effect(() => {
    const current = article;
    if (!current || !inlineTranslationOn || hasPdfView) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        followInlineAlignedScroll();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  });

  // Paginated text keeps continuous vertical scrolling; when a page boundary scrolls into view
  // the page bar follows without jumping (debounced so smooth scroll-to-page settles first).
  $effect(() => {
    const current = article;
    const mode = viewMode;
    const restoredNow = progressRestored;
    const count = pageCount;
    if (!current || !restoredNow || mode === 'pdf' || count <= 1) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        syncPageFromTextScroll();
      }, 140);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (timer) clearTimeout(timer);
    };
  });

  // Persist scroll progress (for scroll restoration) and track viewport-based reading progress via IntersectionObserver
  $effect(() => {
    const current = article;
    const rootEl = articleEl;
    if (!current || !rootEl || !progressRestored) return;

    const targetId = current.id;
    // Reading ratio follows display units (characters for Chinese, words for English);
    // reading log still reports English word counts.
    const unitCounts = readingUnitsFromBlocks(current.blocks);
    const computedTotal = unitCounts.reduce((sum, w) => sum + w, 0);
    const blockWordCounts = current.blocks.map((b) => countWords(b.text));
    const computedWordTotal = blockWordCounts.reduce((sum, w) => sum + w, 0);
    const totalWords = current.wordCount > 0 ? current.wordCount : computedWordTotal;

    // 1. Scroll restoration state (kept separate from reading statistics)
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;
    let lastSavedScroll = current.progress;
    let latestArticleScroll = current.progress;
    let hasDirtyScroll = false;

    function isCurrentArticleHash(): boolean {
      const h = window.location.hash;
      if (!h || h === '#') return true;
      if (!h.startsWith('#/read/')) return false;
      try {
        const rawRest = h.slice('#/read/'.length).split('?')[0];
        const idPart = decodeURIComponent(rawRest).split('/')[0];
        return idPart === targetId;
      } catch {
        return false;
      }
    }

    function computeScrollProgress(): number {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll <= 0) return 0;
      return Math.min(1, Math.max(0, window.scrollY / maxScroll));
    }

    // 2. Viewport dwell reading tracker (1.5s dwell with block bottom in viewport).
    // A scrollable article must be scrolled before first-screen blocks count as read:
    // merely opening it must not report 43% progress. A short article that fits one
    // screen has no scroll to make, so its visible blocks can count after the dwell.
    const topbarEl = document.querySelector<HTMLElement>('.reader-topbar');
    let viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    let minViewportY = 0;
    const measureViewport = () => {
      viewportHeight = window.innerHeight || document.documentElement.clientHeight;
      minViewportY = topbarEl ? Math.max(0, topbarEl.getBoundingClientRect().bottom - 4) : 0;
    };
    measureViewport();
    let dwellRaf = 0;
    let pendingDwellIndices = new Set<number>();

    const readBlocks = loadReadBlocks(targetId, current.blocks.length, current.progress);
    let reportedWords = 0;
    for (const idx of readBlocks) {
      reportedWords += blockWordCounts[idx] ?? 0;
    }
    if (reportedWords > totalWords) reportedWords = totalWords;
    const readBlockUnits = () => [...readBlocks].reduce((n, i) => n + (unitCounts[i] ?? 0), 0);
    const persistReadRatio = (ratio: number) => {
      setReadRatio(targetId, ratio);
      setReadRatioV2(targetId, ratio);
    };
    if (computedTotal > 0) persistReadRatio(readBlockUnits() / computedTotal);
    const needsScrollToCount = () =>
      document.documentElement.scrollHeight - window.innerHeight > 24;
    let hasUserScrolled = current.progress > 0.001;

    const blockEls = new Map<number, HTMLElement>();
    for (const el of rootEl.querySelectorAll<HTMLElement>('[data-block-index]')) {
      const idx = Number(el.dataset.blockIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < current.blocks.length) {
        blockEls.set(idx, el);
      }
    }

    interface DwellEntry {
      timer: ReturnType<typeof setTimeout> | null;
      startedAt: number | null;
      remainingMs: number;
    }
    const activeDwells = new Map<number, DwellEntry>();
    const intersectingBlocks = new Set<number>();
    let dwellCheckTimer: ReturnType<typeof setTimeout> | null = null;

    function isBlockBottomInViewport(el: HTMLElement): boolean {
      const rect = el.getBoundingClientRect();
      if (rect.height === 0 && rect.width === 0) return false;
      return rect.bottom > minViewportY && rect.bottom <= viewportHeight + 2 && rect.top < viewportHeight;
    }

    function markBlockRead(idx: number) {
      activeDwells.delete(idx);
      if (readBlocks.has(idx)) return;
      readBlocks.add(idx);
      persistReadBlocks(targetId, readBlocks);
      if (computedTotal > 0) persistReadRatio(readBlockUnits() / computedTotal);

      if (totalWords <= 0 || reportedWords >= totalWords) return;
      const blockWords = blockWordCounts[idx] ?? 0;
      const deltaWords = Math.min(blockWords, totalWords - reportedWords);
      if (deltaWords >= 1) {
        reportedWords += deltaWords;
        void logReading(targetId, deltaWords);
      }
    }

    function clearBlockDwell(idx: number) {
      const entry = activeDwells.get(idx);
      if (!entry) return;
      if (entry.timer) clearTimeout(entry.timer);
      activeDwells.delete(idx);
    }

    function pauseAllDwells() {
      const now = Date.now();
      for (const entry of activeDwells.values()) {
        if (entry.timer) {
          clearTimeout(entry.timer);
          entry.timer = null;
        }
        if (entry.startedAt !== null) {
          entry.remainingMs = Math.max(0, entry.remainingMs - (now - entry.startedAt));
          entry.startedAt = null;
        }
      }
    }

    function startOrResumeDwell(idx: number, el: HTMLElement) {
      if (document.hidden || readBlocks.has(idx)) return;
      let entry = activeDwells.get(idx);
      if (!entry) {
        entry = { timer: null, startedAt: null, remainingMs: DWELL_MS };
        activeDwells.set(idx, entry);
      }
      if (entry.timer !== null) return;

      const waitMs = Math.max(0, entry.remainingMs);
      entry.startedAt = Date.now();
      entry.timer = setTimeout(() => {
        const cur = activeDwells.get(idx);
        if (!cur) return;
        cur.timer = null;
        cur.startedAt = null;
        if (document.hidden || !isBlockBottomInViewport(el)) return;
        if (!canRecordDwellRead({ hasUserScrolled, scrollable: needsScrollToCount() })) return;
        markBlockRead(idx);
      }, waitMs);
    }

    function evaluateBlocks(candidateIndices: Iterable<number>) {
      if (document.hidden) return;
      if (!canRecordDwellRead({ hasUserScrolled, scrollable: needsScrollToCount() })) return;
      for (const idx of candidateIndices) {
        if (readBlocks.has(idx)) {
          clearBlockDwell(idx);
          continue;
        }
        const el = blockEls.get(idx);
        if (!el) continue;
        if (isBlockBottomInViewport(el)) {
          startOrResumeDwell(idx, el);
        } else {
          clearBlockDwell(idx);
        }
      }
    }

    function evaluateAllIntersecting() {
      evaluateBlocks(
        intersectingBlocks.size > 0 ? intersectingBlocks : blockEls.keys()
      );
    }

    function scheduleEvaluate(indices: Iterable<number>) {
      for (const idx of indices) pendingDwellIndices.add(idx);
      if (dwellRaf) return;
      dwellRaf = requestAnimationFrame(() => {
        dwellRaf = 0;
        const batch = pendingDwellIndices;
        pendingDwellIndices = new Set();
        evaluateBlocks(batch);
      });
    }

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const changed: number[] = [];
          for (const ioEntry of entries) {
            const idx = Number((ioEntry.target as HTMLElement).dataset.blockIndex);
            if (!Number.isInteger(idx)) continue;
            if (ioEntry.isIntersecting) {
              intersectingBlocks.add(idx);
            } else {
              intersectingBlocks.delete(idx);
            }
            changed.push(idx);
          }
          if (changed.length > 0) scheduleEvaluate(changed);
        },
        { threshold: [0, 0.5, 1] }
      );
      for (const el of blockEls.values()) {
        observer.observe(el);
      }
    } else {
      scheduleEvaluate(blockEls.keys());
    }

    function onVisibilityChange() {
      if (document.hidden) {
        pauseAllDwells();
      } else {
        evaluateAllIntersecting();
      }
    }

    function onScroll() {
      if (!hasUserScrolled && (window.scrollY > 8 || document.documentElement.scrollTop > 8)) {
        hasUserScrolled = true;
      }
      if (cardOpen && activeRange) {
        const rect = activeRange.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) {
          closeCard(false);
        } else {
          activeRect = {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom
          };
        }
      }

      if (toolbarOpen) {
        closeToolbar();
      }

      if (translationOpen && translationRange && window.innerWidth >= 720) {
        const rect = translationRange.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) {
          closeTranslation();
        } else {
          translationRect = {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom
          };
        }
      }

      if (!dwellCheckTimer) {
        dwellCheckTimer = setTimeout(() => {
          dwellCheckTimer = null;
          scheduleEvaluate(intersectingBlocks.size > 0 ? intersectingBlocks : blockEls.keys());
        }, 150);
      }

      // No layout reads during scroll: compute progress only after scrolling settles.
      if (isCurrentArticleHash()) {
        hasDirtyScroll = true;
        if (!scrollTimer) {
          scrollTimer = setTimeout(() => {
            scrollTimer = null;
            if (!isCurrentArticleHash()) return;
            const p = computeScrollProgress();
            latestArticleScroll = p;
            if (Math.abs(p - lastSavedScroll) >= 0.005) {
              lastSavedScroll = p;
              hasDirtyScroll = false;
              void updateProgress(targetId, p);
            }
          }, 350);
        }
      }
    }

    function onResize() {
      measureViewport();
      scheduleEvaluate(intersectingBlocks.size > 0 ? intersectingBlocks : blockEls.keys());
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (scrollTimer) clearTimeout(scrollTimer);
      if (dwellCheckTimer) clearTimeout(dwellCheckTimer);
      if (dwellRaf) cancelAnimationFrame(dwellRaf);
      for (const entry of activeDwells.values()) {
        if (entry.timer) clearTimeout(entry.timer);
      }
      activeDwells.clear();

      if (hasDirtyScroll) {
        const p = computeScrollProgress();
        if (Math.abs(p - lastSavedScroll) >= 0.005) void updateProgress(targetId, p);
      }
    };
  });

  function restoreProgress(progress: number) {
    if (progress <= 0.001) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    if (maxScroll > 0) {
      window.scrollTo({ top: Math.round(progress * maxScroll), behavior: 'instant' });
      readingProgress = Math.min(1, Math.max(0, progress));
      articleScrollProgress = Math.min(1, Math.max(0, progress));
    }
  }

  function closeCard(returnFocus = true) {
    cardOpen = false;
    lookupLoading = false;
    activeRange = null;
    activeRect = null;
    lookupBlockIndex = null;
    setHighlight('lo-active', []);
    if (returnFocus && articleEl) {
      if (!lastLookupViaKeyboard) {
        skipAutoKbOnFocus = true;
      }
      untrack(() => {
        articleEl?.focus({ preventScroll: true });
      });
    }
  }

  function closeToolbar() {
    toolbarOpen = false;
    toolbarRect = null;
    toolbarRange = null;
    toolbarCopied = false;
    if (!translationOpen) selectionSpan = null;
    if (copyFeedbackTimer) {
      clearTimeout(copyFeedbackTimer);
      copyFeedbackTimer = null;
    }
  }

  function cancelSelection() {
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  }

  function closeTranslation() {
    translateAbort?.abort();
    translateAbort = null;
    translationOpen = false;
    translationLoading = false;
    translationResult = null;
    translationError = '';
    translationErrorCode = null;
    translationRange = null;
    translationRect = null;
    translationOrigin = null;
    selectionSpan = null;
  }

  function getValidSelection(): {
    text: string;
    context: string;
    range: Range;
    rect: AnchorRect;
    span: [number, number] | null;
  } | null {
    if (!articleEl || !article) return null;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return null;

    // Only allow selections wholly inside the article body
    if (!articleEl.contains(range.startContainer) || !articleEl.contains(range.endContainer)) {
      return null;
    }

    const text = selectionTextFromRange(range);
    // Ignore empty selections or single-word selections (single word uses click-to-lookup)
    if (!text || !hasSelectableText(text)) return null;

    const r = range.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;

    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement;
    const endEl =
      range.endContainer.nodeType === Node.ELEMENT_NODE
        ? (range.endContainer as HTMLElement)
        : range.endContainer.parentElement;
    if (startEl?.closest('[data-aligned-trans]') || endEl?.closest('[data-aligned-trans]')) {
      return null;
    }
    const startBlock = startEl?.closest<HTMLElement>('[data-block-index]');
    const endBlock = endEl?.closest<HTMLElement>('[data-block-index]');
    const idxA = startBlock ? Number(startBlock.dataset.blockIndex) : -1;
    const idxB = endBlock ? Number(endBlock.dataset.blockIndex) : -1;

    let context = text;
    if (idxA >= 0 && idxB >= 0) {
      const lo = Math.min(idxA, idxB);
      const hi = Math.max(idxA, idxB);
      const domBlocks: HTMLElement[] = [];
      for (let i = lo; i <= hi; i++) {
        const el = articleEl.querySelector<HTMLElement>(`[data-block-index="${i}"]`);
        if (el) domBlocks.push(el);
      }
      // Formula blocks render MathML; use the rendered DOM text so context matches the clean selection.
      if (domBlocks.length > 0 && domBlocks.some((el) => Boolean(el.querySelector('math')))) {
        context = domBlocks
          .map((el) => normalizeSelectionText(el.textContent ?? ''))
          .filter(Boolean)
          .join('\n\n');
      } else {
        context = article.blocks
          .slice(lo, hi + 1)
          .map((b) => b.text)
          .join('\n\n');
      }
    } else if (idxA >= 0 && article.blocks[idxA]) {
      context = article.blocks[idxA].text;
    } else {
      const origPara = startEl?.closest<HTMLElement>('.aligned-orig-para, .aligned-orig-heading');
      if (origPara?.textContent?.trim()) {
        context = origPara.textContent.trim();
      } else {
        const unitSelector = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, figcaption';
        const startUnit = startEl?.closest<HTMLElement>(unitSelector);
        const endUnit = endEl?.closest<HTMLElement>(unitSelector);
        if (startUnit && endUnit && startUnit !== endUnit) {
          context = `${startUnit.textContent?.trim() ?? ''}\n\n${endUnit.textContent?.trim() ?? ''}`;
        } else if (startUnit?.textContent?.trim()) {
          context = startUnit.textContent.trim();
        }
      }
    }

    const known = [idxA, idxB].filter((n) => n >= 0);
    selectionBlockIndex = known.length > 0 ? Math.min(...known) : null;
    let page: number | null = viewMode === 'pdf' || viewMode === 'aligned' ? currentPage : null;
    if (page === null && articleEl && pageCount > 1 && (viewMode === 'markdown' || viewMode === 'html') && startEl) {
      const hrs = Array.from(articleEl.querySelectorAll('hr'));
      if (hrs.length > 0) {
        let before = 0;
        for (const hr of hrs) {
          if (hr === startEl || hr.contains(startEl)) continue;
          if ((hr.compareDocumentPosition(startEl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) before++;
        }
        page = Math.min(Math.max(1, before + 1), pageCount);
      }
    }
    selectionPage = page;
    return {
      text,
      context,
      range: range.cloneRange(),
      rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      span: known.length > 0 ? [Math.min(...known), Math.max(...known)] : null
    };
  }

  function isToolbarFormOrFocused(): boolean {
    const active = document.activeElement as HTMLElement | null;
    if (active?.closest('.selection-toolbar')) return true;
    return Boolean(document.querySelector('.selection-toolbar.is-form'));
  }

  function syncSelectionToolbar() {
    const valid = getValidSelection();
    if (!valid) {
      lastPinnedSelection = '';
      if (toolbarOpen && !isToolbarFormOrFocused()) closeToolbar();
      return;
    }
    if (cardOpen) closeCard(false);
    selectionSpan = valid.span;
    if (toolbarText !== valid.text) {
      toolbarCopied = false;
    }
    toolbarText = valid.text;
    toolbarContext = valid.context;
    toolbarRange = valid.range;
    toolbarRect = valid.rect;
    toolbarOpen = true;
    wakeChrome();
    void loadSelectionToolbar();
    // Speculatively warm up translation card once user makes a valid selection
    void loadTranslationCard();
  }

  function focusChatInput() {
    const started = Date.now();
    const tryFocus = () => {
      const input = document.querySelector<HTMLTextAreaElement>('#reader-chat-input');
      if (input) {
        input.focus();
        return;
      }
      if (Date.now() - started < 3000) setTimeout(tryFocus, 30);
    };
    setTimeout(tryFocus, 30);
  }

  function handleToolbarAsk() {
    const text = toolbarText.trim();
    if (!text) return;
    const range = toolbarRange ?? cloneCurrentSelectionRange();
    pinMaterialSelection(text, toolbarContext, selectionPage, selectionBlockIndex);
    iceCue('read_02', 'start_08');
    markQuoteRange(range);
    if (isNarrow) mobileDrawer = 'chat';
    else setRightOpen(true);
    void loadChatPanel();
    cancelSelection();
    focusChatInput();
  }

  async function runTranslation(text: string, context: string) {
    translateAbort?.abort();
    const controller = new AbortController();
    translateAbort = controller;
    translationLoading = true;
    translationResult = null;
    translationError = '';
    translationErrorCode = null;
    try {
      const res = await translateText(text, context, controller.signal);
      if (translateAbort === controller) {
        translationResult = res;
        iceCue('read_07');
      }
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      if (translateAbort === controller) {
        translationErrorCode = err instanceof AiError ? err.code : null;
        translationError = err instanceof Error ? err.message : '翻译失败，请重试。';
      }
    } finally {
      if (translateAbort === controller) {
        translationLoading = false;
      }
    }
  }

  function handleToolbarTranslate() {
    if (!toolbarText) return;
    const text = toolbarText;
    const context = toolbarContext;
    const rect = toolbarRect;
    const range = toolbarRange;
    const span = selectionSpan;
    // The translation panel grows out of the toolbar pill, on the same side of the selection.
    const bar = document.querySelector('.selection-toolbar')?.getBoundingClientRect();
    const origin = bar ? { left: bar.left, right: bar.right, top: bar.top, bottom: bar.bottom } : null;

    translationOpen = true;
    closeToolbar();
    closeCard(false);

    selectionSpan = span;
    translationOrigin = origin;
    translationPrefer = origin && rect && origin.bottom <= rect.top + 1 ? 'above' : 'below';
    translationSource = text;
    translationContext = context;
    translationRect = rect;
    translationRange = range;
    void loadTranslationCard();
    void runTranslation(text, context);
  }

  /** Collapse the translation panel back into the selection toolbar. */
  function handleTranslationBack() {
    const text = translationSource;
    const context = translationContext;
    const rect = translationRect;
    const range = translationRange;
    const span = selectionSpan;
    closeTranslation();
    if (!rect || !range) return;
    toolbarText = text;
    toolbarContext = context;
    toolbarRect = rect;
    toolbarRange = range;
    toolbarCopied = false;
    selectionSpan = span;
    toolbarOpen = true;
    void loadSelectionToolbar();
  }

  function handleToolbarSpeak() {
    if (!toolbarText) return;
    speakWord(toolbarText);
  }

  const PRACTICE_MODES: {
    mode: EnglishCoachMode;
    label: string;
    hint: string;
    icon: 'translate' | 'headphones' | 'mic' | 'pen';
  }[] = [
    { mode: 'translation', label: '翻译', hint: '逐句译成英语草稿', icon: 'translate' },
    { mode: 'listening', label: '精听', hint: '盲听、逐句精听', icon: 'headphones' },
    { mode: 'speaking', label: '跟读', hint: '示范朗读并录音对比', icon: 'mic' },
    { mode: 'writing', label: '写作', hint: '围绕材料写一段并批改', icon: 'pen' }
  ];

  let practiceMenu = $state<{
    scope: 'selection' | 'article';
    text: string;
    blockIndex: number | null;
    page: number | null;
    anchor: { left: number; right: number; top: number; bottom: number } | null;
  } | null>(null);

  let articlePracticeText = $derived.by(() => {
    if (!article) return '';
    const raw = article.blocks
      .map((block) => block.text.trim())
      .filter(Boolean)
      .join('\n\n');
    return raw.length > 8000 ? `${raw.slice(0, 8000).trimEnd()}…` : raw;
  });

  function practiceMenuStyle(): string {
    const anchor = practiceMenu?.anchor;
    if (!anchor) return 'left: 50%; top: 16%; transform: translateX(-50%);';
    const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
    const width = 248;
    const estimatedHeight = 268;
    const centerX = (anchor.left + anchor.right) / 2;
    const left = Math.max(12, Math.min(centerX - width / 2, vw - width - 12));
    const below = anchor.bottom + 10;
    const top = below + estimatedHeight > vh - 12 ? Math.max(12, anchor.top - estimatedHeight - 10) : below;
    return `left: ${Math.round(left)}px; top: ${Math.round(top)}px;`;
  }

  function handleToolbarPractice() {
    if (!article || !onOpenEnglishPractice) return;
    const text = toolbarText.trim();
    if (!text) return;
    practiceMenu = {
      scope: 'selection',
      text,
      blockIndex: selectionBlockIndex,
      page: selectionPage,
      anchor: toolbarRect
    };
    closeToolbar();
    window.getSelection()?.removeAllRanges();
  }

  function handleArticlePractice() {
    if (!article || !onOpenEnglishPractice) return;
    const text = articlePracticeText.trim();
    if (!text) return;
    practiceMenu = { scope: 'article', text, blockIndex: null, page: null, anchor: null };
  }

  function launchEnglishPractice(mode: EnglishCoachMode) {
    if (!article || !onOpenEnglishPractice || !practiceMenu) return;
    const menu = practiceMenu;
    practiceMenu = null;
    onOpenEnglishPractice({
      articleId: article.id,
      articleTitle: article.title,
      text: menu.text,
      mode,
      ...(menu.blockIndex !== null ? { blockIndex: menu.blockIndex } : {}),
      ...(menu.page !== null ? { page: menu.page } : {})
    });
  }

  async function handleToolbarCopy() {
    if (!toolbarText) return;
    try {
      await navigator.clipboard.writeText(toolbarText);
      toolbarCopied = true;
      if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
      copyFeedbackTimer = setTimeout(() => {
        toolbarCopied = false;
        copyFeedbackTimer = null;
      }, 1500);
    } catch {
      // Ignore clipboard failures
    }
  }

  // Listen for text selection changes (supports mouse drag, keyboard selection, and mobile touch handles)
  $effect(() => {
    void article;

    function onSelectionChange() {
      if (pointerSelecting || isToolbarFormOrFocused()) return;
      if (selectionDebounceTimer) clearTimeout(selectionDebounceTimer);
      selectionDebounceTimer = setTimeout(() => {
        selectionDebounceTimer = null;
        syncSelectionToolbar();
      }, 150);
    }

    function onWindowPointerUp() {
      if (!pointerSelecting) return;
      pointerSelecting = false;
      requestAnimationFrame(() => syncSelectionToolbar());
    }

    document.addEventListener('selectionchange', onSelectionChange);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId = 0;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const warmReaderChunks = () => {
      if (!article) return;
      void loadSelectionToolbar();
      if (courseMode) return;
      void loadWordCard();
      void loadTranslationCard();
      if (exercisesAvailable) void loadExercisesSection();
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(warmReaderChunks, { timeout: 1500 });
    } else {
      idleTimer = setTimeout(warmReaderChunks, 400);
    }

    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      if (selectionDebounceTimer) {
        clearTimeout(selectionDebounceTimer);
        selectionDebounceTimer = null;
      }
      if (idleId && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (idleTimer !== null) clearTimeout(idleTimer);
    };
  });

  const BLOCK_LAYOUT_BLOCK_TAGS = new Set([
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'pre', 'tr', 'div', 'section',
    'article', 'figure', 'figcaption', 'details', 'summary', 'dt', 'dd', 'hr', 'table', 'ul', 'ol', 'br'
  ]);

  interface BlockTextLayout {
    text: string;
    positions: Array<{ node: Text; offset: number }>;
  }

  const blockLayoutCache = new WeakMap<HTMLElement, BlockTextLayout>();

  function buildBlockTextLayout(root: HTMLElement): BlockTextLayout {
    const positions: Array<{ node: Text; offset: number }> = [];
    let text = '';
    let started = false;
    let pendingSpace = false;
    let pendingPos: { node: Text; offset: number } | null = null;
    let lastPos: { node: Text; offset: number } | null = null;
    const requestSpace = (pos: { node: Text; offset: number } | null) => {
      if (!started || pendingSpace) return;
      pendingSpace = true;
      pendingPos = pos ?? lastPos;
    };
    const pushChar = (ch: string, node: Text, offset: number) => {
      if (pendingSpace) {
        text += ' ';
        positions.push(pendingPos ?? { node, offset });
        pendingSpace = false;
        pendingPos = null;
      }
      text += ch;
      const pos = { node, offset };
      positions.push(pos);
      lastPos = pos;
      started = true;
    };
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const textNode = node as Text;
        for (let i = 0; i < textNode.data.length; i++) {
          const ch = textNode.data[i];
          if (/\s/.test(ch)) requestSpace({ node: textNode, offset: i });
          else pushChar(ch, textNode, i);
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      const tag = el.localName.toLowerCase();
      if (tag === 'br' || tag === 'hr') {
        requestSpace(null);
        return;
      }
      const boundary = BLOCK_LAYOUT_BLOCK_TAGS.has(tag) || tag === 'td' || tag === 'th';
      if (boundary) requestSpace(null);
      for (const child of Array.from(el.childNodes)) walk(child);
      if (boundary) requestSpace(null);
    };
    for (const child of Array.from(root.childNodes)) walk(child);
    return { text, positions };
  }

  function blockTextLayout(blockIndex: number): BlockTextLayout | null {
    if (!articleEl || !article) return null;
    const blockEl = articleEl.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`);
    const expected = article.blocks[blockIndex];
    if (!blockEl || !expected || expected.type === 'pre') return null;
    let layout = blockLayoutCache.get(blockEl);
    if (!layout) {
      layout = buildBlockTextLayout(blockEl);
      blockLayoutCache.set(blockEl, layout);
    }
    return layout.text === expected.text ? layout : null;
  }

  function rangesFromLayout(layout: BlockTextLayout, start: number, end: number): Range[] {
    const from = Math.max(0, Math.min(start, layout.positions.length));
    const to = Math.max(from, Math.min(end, layout.positions.length));
    if (to <= from) return [];
    const ranges: Range[] = [];
    let i = from;
    while (i < to) {
      const first = layout.positions[i];
      let j = i + 1;
      while (j < to && layout.positions[j].node === first.node) j++;
      const last = layout.positions[j - 1];
      if (last.offset >= first.offset) {
        const range = document.createRange();
        range.setStart(first.node, first.offset);
        range.setEnd(last.node, last.offset + 1);
        ranges.push(range);
      }
      i = j;
    }
    return ranges;
  }

  function findBlockTextNodes(blockIndex: number): Text[] {
    if (!articleEl) return [];
    const blockEl = articleEl.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`);
    if (!blockEl) return [];
    const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const node = n as Text;
      if (node.data.trim()) nodes.push(node);
    }
    return nodes;
  }

  function findBlockTextNode(blockIndex: number): Text | null {
    return findBlockTextNodes(blockIndex)[0] ?? null;
  }

  function blockRangesForOffsets(blockIndex: number, start: number, end: number): Range[] {
    const layout = blockTextLayout(blockIndex);
    if (layout) return rangesFromLayout(layout, start, end);
    const node = findBlockTextNode(blockIndex);
    if (!node) return [];
    const safeStart = Math.max(0, Math.min(start, node.data.length));
    const safeEnd = Math.max(safeStart, Math.min(end, node.data.length));
    if (safeEnd <= safeStart) return [];
    const range = document.createRange();
    range.setStart(node, safeStart);
    range.setEnd(node, safeEnd);
    return [range];
  }

  function blockTokenSpan(blockIndex: number, start: number, end: number): { node: Text; start: number; end: number } | null {
    const layout = blockTextLayout(blockIndex);
    if (layout) {
      const from = Math.max(0, Math.min(start, layout.positions.length - 1));
      const to = Math.max(from + 1, Math.min(end, layout.positions.length));
      const first = layout.positions[from];
      const last = layout.positions[to - 1];
      if (first && last) {
        if (first.node === last.node) return { node: first.node, start: first.offset, end: last.offset + 1 };
        return { node: first.node, start: first.offset, end: first.node.data.length };
      }
    }
    const node = findBlockTextNode(blockIndex);
    if (!node) return null;
    const safeStart = Math.max(0, Math.min(start, node.data.length));
    const safeEnd = Math.max(safeStart, Math.min(end, node.data.length));
    if (safeEnd <= safeStart) return null;
    return { node, start: safeStart, end: safeEnd };
  }

  function startReadAloud(startIndex: number) {
    if (courseMode || !article || !hasTts) return;
    ttsError = '';
    ttsController?.stop();
    const blocks = article.blocks;
    if (startIndex < 0 || startIndex >= blocks.length) return;

    ttsState = 'loading';
    readingBlockIndex = startIndex;
    ttsPendingText = pendingSummaryText(blocks.slice(startIndex).map((block) => block.text));

    ttsController = readAloud(
      blocks,
      startIndex,
      {
        onStart() {
          if (ttsState === 'loading') {
            ttsState = 'playing';
            ttsPendingText = '';
          }
        },
        onBlock(index) {
          readingBlockIndex = index;
          const nodes = findBlockTextNodes(index);
          if (nodes.length > 0) {
            const ranges = nodes.map((node) => {
              const range = document.createRange();
              range.setStart(node, 0);
              range.setEnd(node, node.data.length);
              return range;
            });
            setHighlight('lo-reading', ranges);
          } else {
            setHighlight('lo-reading', []);
          }
          setHighlight('lo-reading-word', []);
          const blockEl = articleEl?.querySelector<HTMLElement>(`[data-block-index="${index}"]`);
          if (blockEl) {
            const rect = blockEl.getBoundingClientRect();
            if (rect.top < 72 || rect.bottom > window.innerHeight - 60) {
              blockEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }
          }
        },
        onWord(blockIndex, start, end) {
          setHighlight('lo-reading-word', blockRangesForOffsets(blockIndex, start, end));
        },
        onEnd() {
          ttsState = 'idle';
          ttsPendingText = '';
          readingBlockIndex = null;
          ttsController = null;
          setHighlight('lo-reading', []);
          setHighlight('lo-reading-word', []);
        },
        onError(msg) {
          ttsError = msg;
          ttsState = 'idle';
          ttsPendingText = '';
          readingBlockIndex = null;
          ttsController = null;
          setHighlight('lo-reading', []);
          setHighlight('lo-reading-word', []);
        }
      },
      ttsRate
    );
    void maybeShowTtsPackPrompt();
  }

  async function maybeShowTtsPackPrompt() {
    if (showTtsPackPrompt) return;
    const token = ++ttsPackPromptToken;
    const show = await shouldShowTtsPackPromptNow();
    if (token === ttsPackPromptToken) showTtsPackPrompt = show;
  }

  function closeTtsPackPrompt() {
    dismissTtsPackPrompt();
    ttsPackPromptToken++;
    showTtsPackPrompt = false;
  }

  function togglePlayPause() {
    if (courseMode || !article || !hasTts) return;
    if (ttsState === 'idle') {
      startReadAloud(0);
    } else if (ttsState === 'loading') {
      stopReading();
    } else if (ttsState === 'playing') {
      ttsController?.pause();
      ttsState = 'paused';
    } else {
      ttsController?.resume();
      ttsState = 'playing';
    }
  }

  function stopReading() {
    ttsController?.stop();
    ttsController = null;
    ttsState = 'idle';
    ttsPendingText = '';
    readingBlockIndex = null;
    setHighlight('lo-reading', []);
    setHighlight('lo-reading-word', []);
  }

  function changeRate(rate: number) {
    ttsRate = rate;
    if ((ttsState === 'playing' || ttsState === 'loading') && readingBlockIndex !== null) {
      startReadAloud(readingBlockIndex);
    }
  }

  function cycleRate() {
    const idx = RATES.indexOf(ttsRate as (typeof RATES)[number]);
    const next = RATES[(idx + 1) % RATES.length];
    changeRate(next);
  }

  function blockWords(blockIndex: number): WordToken[] {
    const layout = blockTextLayout(blockIndex);
    const text = layout ? layout.text : findBlockTextNode(blockIndex)?.data ?? '';
    if (!text) return [];
    const tokens: WordToken[] = [];
    for (const m of text.matchAll(WORD_PATTERN)) {
      tokens.push({
        start: m.index,
        end: m.index + m[0].length,
        word: m[0]
      });
    }
    return tokens;
  }

  function applyKbHighlight(cursor: KbCursor | null, ensureVisible = true) {
    kbCursor = cursor;
    kbBlockIndex = cursor ? cursor.blockIndex : null;
    if (!cursor) {
      setHighlight('lo-kb-word', []);
      kbAnnouncement = '';
      return;
    }
    const ranges = blockRangesForOffsets(cursor.blockIndex, cursor.token.start, cursor.token.end);
    if (ranges.length === 0) return;
    setHighlight('lo-kb-word', ranges);
    kbAnnouncement = `${cursor.token.word}，第 ${cursor.blockIndex + 1} 段第 ${cursor.wordIndex + 1} 词`;
    if (ensureVisible && typeof ranges[0].getBoundingClientRect === 'function') {
      const rect = ranges[0].getBoundingClientRect();
      if (rect.height > 0) {
        if (rect.top < 76) {
          window.scrollBy({ top: rect.top - 96, behavior: 'instant' });
        } else if (rect.bottom > window.innerHeight - 48) {
          window.scrollBy({ top: rect.bottom - window.innerHeight + 68, behavior: 'instant' });
        }
      }
    }
  }

  function findWordInBlocks(startBlock: number, direction: 1 | -1, atEnd = false): KbCursor | null {
    if (!article) return null;
    for (let i = startBlock; i >= 0 && i < article.blocks.length; i += direction) {
      const tokens = blockWords(i);
      if (tokens.length > 0) {
        const wordIndex = atEnd ? tokens.length - 1 : 0;
        return { blockIndex: i, wordIndex, token: tokens[wordIndex] };
      }
    }
    return null;
  }

  function findFirstVisibleWord(): KbCursor | null {
    if (!article || !articleEl) return null;
    for (const el of articleEl.querySelectorAll<HTMLElement>('[data-block-index]')) {
      const idx = Number(el.dataset.blockIndex);
      if (!Number.isInteger(idx)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom > 76) {
        const tokens = blockWords(idx);
        if (tokens.length > 0) {
          return { blockIndex: idx, wordIndex: 0, token: tokens[0] };
        }
      }
    }
    return findWordInBlocks(0, 1, false);
  }

  async function openWordLookup(
    node: Text,
    start: number,
    end: number,
    word: string,
    viaKeyboard = false,
    customSentence?: string
  ) {
    if (!article) return;
    lastLookupViaKeyboard = viaKeyboard;

    if (article.kind === 'sample') dismissSampleHint();
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const rect = range.getBoundingClientRect();

    activeRange = range;
    activeRect = {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom
    };
    setHighlight('lo-active', [range]);

    const blockEl = node.parentElement?.closest<HTMLElement>('[data-block-index]');
    const blockIdx = blockEl ? Number(blockEl.dataset.blockIndex) : -1;
    const origParaEl = node.parentElement?.closest<HTMLElement>('.aligned-orig-para, .aligned-orig-heading');
    const blockText =
      blockIdx >= 0 && article.blocks[blockIdx]
        ? article.blocks[blockIdx].text
        : origParaEl?.textContent?.trim() || node.data;

    lookupBlockIndex = blockIdx >= 0 ? blockIdx : null;
    activeQuery = word;
    let sentenceOffset = start;
    if (blockIdx >= 0 && blockEl) {
      try {
        // Formula-bearing blocks split into several text nodes; map the click back to the
        // block's full text so the sentence context stays complete.
        const before = document.createRange();
        before.selectNodeContents(blockEl);
        before.setEnd(node, start);
        sentenceOffset = before.toString().length;
      } catch {
        sentenceOffset = start;
      }
    }
    activeSentence = customSentence?.trim() || sentenceAt(blockText, sentenceOffset);
    activeResult = null;
    activeSaved = false;
    lookupLoading = true;
    cardOpen = true;
    void loadWordCard();

    const seq = ++lookupSeq;
    try {
      const res = await lookup(word);
      if (seq !== lookupSeq) return;
      activeResult = res;
      if (res.entry) {
        const saved = await getSavedWord(res.entry.word);
        if (seq !== lookupSeq) return;
        activeSaved = Boolean(saved);
      }
    } finally {
      if (seq === lookupSeq) {
        lookupLoading = false;
      }
    }
  }

  function handleArticleFocus() {
    if (courseMode) return;
    if (pointerPressedArticle) {
      pointerPressedArticle = false;
      return;
    }
    if (skipAutoKbOnFocus) {
      skipAutoKbOnFocus = false;
      return;
    }
    kbFocused = true;
    if (kbCursor) {
      applyKbHighlight(kbCursor, false);
    } else {
      applyKbHighlight(findFirstVisibleWord(), false);
    }
  }

  function handleArticleBlur() {
    kbFocused = false;
    setHighlight('lo-kb-word', []);
  }

  function handleArticleKeyDown(e: KeyboardEvent) {
    if (courseMode) return;
    if (!article || cardOpen || translationOpen || toolbarOpen) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Shift + arrows extend a text selection / move the caret and must not be intercepted.
    if (e.shiftKey) return;
    // Arrow keys keep the reader's direction semantics (scroll / page turn) unless the user has
    // explicitly entered keyboard word-lookup mode (Tab focus or Enter).
    if (!kbFocused && e.key !== 'Enter') return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      kbFocused = true;
      if (!kbCursor) {
        applyKbHighlight(findFirstVisibleWord(), true);
        return;
      }
      const tokens = blockWords(kbCursor.blockIndex);
      if (kbCursor.wordIndex + 1 < tokens.length) {
        const nextIdx = kbCursor.wordIndex + 1;
        applyKbHighlight(
          { blockIndex: kbCursor.blockIndex, wordIndex: nextIdx, token: tokens[nextIdx] },
          true
        );
      } else {
        const next = findWordInBlocks(kbCursor.blockIndex + 1, 1, false);
        if (next) applyKbHighlight(next, true);
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      kbFocused = true;
      if (!kbCursor) {
        applyKbHighlight(findFirstVisibleWord(), true);
        return;
      }
      if (kbCursor.wordIndex > 0) {
        const tokens = blockWords(kbCursor.blockIndex);
        const prevIdx = Math.min(kbCursor.wordIndex - 1, tokens.length - 1);
        if (prevIdx >= 0 && tokens[prevIdx]) {
          applyKbHighlight(
            { blockIndex: kbCursor.blockIndex, wordIndex: prevIdx, token: tokens[prevIdx] },
            true
          );
        }
      } else {
        const prev = findWordInBlocks(kbCursor.blockIndex - 1, -1, true);
        if (prev) applyKbHighlight(prev, true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      kbFocused = true;
      if (!kbCursor) {
        applyKbHighlight(findFirstVisibleWord(), true);
        return;
      }
      const next = findWordInBlocks(kbCursor.blockIndex + 1, 1, false);
      if (next) applyKbHighlight(next, true);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      kbFocused = true;
      if (!kbCursor) {
        applyKbHighlight(findFirstVisibleWord(), true);
        return;
      }
      const prev = findWordInBlocks(kbCursor.blockIndex - 1, -1, false);
      if (prev) applyKbHighlight(prev, true);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      kbFocused = true;
      const cursor = kbCursor ?? findFirstVisibleWord();
      if (!cursor) return;
      applyKbHighlight(cursor, true);
      const span = blockTokenSpan(cursor.blockIndex, cursor.token.start, cursor.token.end);
      if (span) {
        void openWordLookup(span.node, span.start, span.end, cursor.token.word, true);
      }
    }
  }

  async function handleArticleClick(e: MouseEvent) {
    if (courseMode) return;
    pointerPressedArticle = false;
    if (!articleEl || !article) return;

    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-aligned-trans]')) {
      if (cardOpen) closeCard(false);
      return;
    }

    const selection = window.getSelection()?.toString().trim();
    if (selection) return;

    if (toolbarOpen) closeToolbar();
    if (translationOpen) closeTranslation();

    if (ttsState === 'playing' || ttsState === 'loading') {
      const blockEl = targetEl?.closest<HTMLElement>('[data-block-index]');
      if (blockEl) {
        const idx = Number(blockEl.dataset.blockIndex);
        if (Number.isInteger(idx)) {
          closeCard(false);
          startReadAloud(idx);
          return;
        }
      }
    }

    const hit = wordAtPoint(e.clientX, e.clientY, articleEl);
    if (!hit) {
      if (cardOpen) closeCard(false);
      return;
    }

    kbFocused = false;
    kbCursor = null;
    setHighlight('lo-kb-word', []);
    await openWordLookup(hit.node, hit.start, hit.end, hit.word, false);
  }

  function handleExerciseLookupWord(e: MouseEvent, container: HTMLElement, sentence?: string) {
    if (!article) return;
    const selection = window.getSelection()?.toString().trim();
    if (selection) return;
    if (toolbarOpen) closeToolbar();
    if (translationOpen) closeTranslation();
    const hit = wordAtPoint(e.clientX, e.clientY, container);
    if (!hit) {
      if (cardOpen) closeCard(false);
      return;
    }
    void openWordLookup(hit.node, hit.start, hit.end, hit.word, false, sentence);
  }

  async function scrollToExercises() {
    await loadExercisesSection();
    if (viewMode === 'pdf') {
      pdfExercisesOpen = !pdfExercisesOpen;
      return;
    }
    await tick();
    const el =
      document.getElementById('reader-exercises') ??
      document.querySelector<HTMLElement>('.exercises-section');
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }

  function handleWindowPointerDown(e: PointerEvent) {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (practiceMenu && !target.closest('.practice-menu')) {
      practiceMenu = null;
    }

    if (typePanelOpen && !target.closest('.type-settings')) {
      typePanelOpen = false;
    }

    if (toolbarOpen && !target.closest('.selection-toolbar')) {
      cancelSelection();
    }

    if (translationOpen && window.innerWidth >= 720) {
      if (
        !target.closest('.translation-card') &&
        !target.closest('.card-skeleton') &&
        !target.closest('.selection-toolbar') &&
        !articleEl?.contains(target)
      ) {
        closeTranslation();
      }
    }

    if (!cardOpen || window.innerWidth < 720) return;
    if (target.closest('.word-card') || target.closest('.card-skeleton')) return;
    if (articleEl?.contains(target) || target.closest('.exercise-lookup-text')) return;
    closeCard(false);
  }

  function isTypingTarget(target: HTMLElement | null): boolean {
    return (
      !!target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    );
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (document.querySelector('dialog[open]')) return;
    if (e.defaultPrevented || alignedModalOpen || dragBackup) return;

    if (e.key === 'Escape' && pdfExercisesOpen) {
      e.preventDefault();
      pdfExercisesOpen = false;
      return;
    }

    if (e.key === 'Escape' && practiceMenu) {
      e.preventDefault();
      practiceMenu = null;
      return;
    }

    if (e.key === 'Escape' && focusMode && !cardOpen && !translationOpen && !toolbarOpen) {
      e.preventDefault();
      toggleFocusMode();
      return;
    }
    if (e.key === 'Escape' && typePanelOpen) {
      e.preventDefault();
      typePanelOpen = false;
      (document.querySelector('.type-btn') as HTMLElement | null)?.focus();
      return;
    }

    const keyTarget = e.target instanceof HTMLElement ? e.target : null;
    const readingKeysAllowed =
      !cardOpen &&
      !translationOpen &&
      !toolbarOpen &&
      !alignedModalOpen &&
      !typePanelOpen &&
      !pdfExercisesOpen &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      !isTypingTarget(keyTarget) &&
      !keyTarget?.closest('.exercises-section') &&
      !keyTarget?.closest('dialog');
    if (readingKeysAllowed && article) {
      // Left/right only switch page or chapter; they are the only page-turn keys.
      const turn = pageTurnForKey(e.key);
      if (turn !== 0) {
        e.preventDefault();
        stepReadingPage(turn);
        return;
      }
      // Up/down/PageUp/PageDown only move the reading position, never turn a page.
      const viewportH = window.innerHeight || document.documentElement.clientHeight || 600;
      const scrollDelta = verticalScrollForKey(e.key, viewportH);
      if (scrollDelta !== 0) {
        e.preventDefault();
        if (viewMode === 'pdf' || (viewMode === 'aligned' && hasPdfView)) {
          scrollPdfViewportBy(scrollDelta);
        } else {
          scrollWindowBy(scrollDelta);
        }
        return;
      }
    }

    if (
      focusMode &&
      article &&
      !cardOpen &&
      !translationOpen &&
      (e.key === 'j' || e.key === 'k') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !isTypingTarget(e.target as HTMLElement | null) &&
      !(e.target as HTMLElement | null)?.closest('.exercises-section')
    ) {
      e.preventDefault();
      focusStep(e.key === 'j' ? 1 : -1);
      return;
    }

    if (
      !courseMode && !focusMode && (e.key === 'b' || e.key === 'B') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !isTypingTarget(e.target as HTMLElement | null) &&
      !(e.target as HTMLElement | null)?.closest('.exercises-section')
    ) {
      e.preventDefault();
      void toggleAlignedTranslation();
      return;
    }

    if (e.key === 'Escape') {
      if (translationOpen) {
        e.preventDefault();
        closeTranslation();
        return;
      }
      if (toolbarOpen) {
        e.preventDefault();
        cancelSelection();
        return;
      }
      if (cardOpen) {
        e.preventDefault();
        closeCard(true);
        return;
      }
    }

    if (courseMode || !article || !hasTts || cardOpen || translationOpen) return;
    if (e.code !== 'Space' || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (isTypingTarget(target) ||
        target.tagName === 'BUTTON' ||
        target.tagName === 'A' ||
        target.closest('.exercises-section'))
    ) {
      return;
    }
    e.preventDefault();
    togglePlayPause();
  }

  // ---- R9 可见段落追踪（IntersectionObserver + 向下预取 2–3 段）----
  $effect(() => {
    const root = articleEl;
    const on = bilingualOn;
    const mode = viewMode;
    if (!root || !on || mode === 'pdf' || mode === 'aligned') {
      visibleIndices = [];
      return;
    }
    const seen = new Set<number>();
    const apply = () => {
      if (seen.size === 0) {
        visibleIndices = [];
        return;
      }
      const sorted = [...seen].sort((a, b) => a - b);
      const max = sorted[sorted.length - 1];
      const prefetch = [max + 1, max + 2, max + 3].filter(
        (i) => article !== undefined && i < article.blocks.length
      );
      visibleIndices = [...new Set([...sorted, ...prefetch])].sort((a, b) => a - b);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idx = Number((entry.target as HTMLElement).dataset.blockIndex);
          if (!Number.isInteger(idx)) continue;
          if (entry.isIntersecting) seen.add(idx);
          else seen.delete(idx);
        }
        apply();
      },
      { rootMargin: '0px 0px 25% 0px', threshold: 0.01 }
    );
    root.querySelectorAll('[data-block-index]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  });

  function toggleBilingual() {
    bilingualOn = !bilingualOn;
    if (bilingualOn) announceSubview('bilingual');
  }

  let lastMobileDrawer = $state<'none' | 'nav' | 'chat' | 'browser'>('none');
  $effect(() => {
    const drawer = mobileDrawer;
    if (drawer === lastMobileDrawer) return;
    lastMobileDrawer = drawer;
    if (drawer === 'nav') announceSubview('readerToc');
    else if (drawer === 'chat') announceSubview('chat');
    else if (drawer === 'browser') announceSubview('readerBrowserPane');
  });

  let lastCardOpen = $state(false);
  $effect(() => {
    if (cardOpen && !lastCardOpen) announceSubview('readerWordCard');
    lastCardOpen = cardOpen;
  });
  let lastToolbarOpen = $state(false);
  $effect(() => {
    if (toolbarOpen && !lastToolbarOpen) announceSubview('readerSelection');
    lastToolbarOpen = toolbarOpen;
  });
  let lastSentenceCardOpen = $state(false);
  $effect(() => {
    if (translationOpen && !lastSentenceCardOpen) announceSubview('readerSentenceCard');
    lastSentenceCardOpen = translationOpen;
  });
  let lastTranslationView = $state(false);
  $effect(() => {
    const on = viewMode === 'aligned' || inlineTranslationOn;
    if (on && !lastTranslationView) announceSubview('translation');
    lastTranslationView = on;
  });

  function handlePdfWordClick(word: string, sentence: string, rect: PdfRectBox) {
    void openExternalLookup(word, sentence, rect, null);
  }

  function handlePdfTextSelect(text: string, rect: PdfRectBox) {
    const trimmed = normalizeSelectionText(text);
    if (!trimmed || !hasSelectableText(trimmed)) return;
    wakeChrome();
    if (cardOpen) closeCard(false);
    closeTranslation();
    toolbarText = trimmed;
    toolbarContext = trimmed;
    toolbarRect = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    toolbarRange = null;
    toolbarCopied = false;
    selectionSpan = null;
    selectionBlockIndex = null;
    selectionPage = currentPage;
    toolbarOpen = true;
    void loadSelectionToolbar();
    void loadTranslationCard();
  }

  async function openExternalLookup(
    word: string,
    sentence: string,
    rect: PdfRectBox,
    blockIdx: number | null
  ) {
    if (!article) return;
    lastLookupViaKeyboard = false;
    wakeChrome();
    if (toolbarOpen) closeToolbar();
    if (translationOpen) closeTranslation();
    activeRange = null;
    activeRect = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    lookupBlockIndex = blockIdx;
    activeQuery = word;
    activeSentence = sentence.trim() || word;
    activeResult = null;
    activeSaved = false;
    lookupLoading = true;
    cardOpen = true;
    void loadWordCard();
    const seq = ++lookupSeq;
    try {
      const res = await lookup(word);
      if (seq !== lookupSeq) return;
      activeResult = res;
      if (res.entry) {
        const saved = await getSavedWord(res.entry.word);
        if (seq !== lookupSeq) return;
        activeSaved = Boolean(saved);
      }
    } finally {
      if (seq === lookupSeq) lookupLoading = false;
    }
  }

  // ---- R2 左栏导航条目 ----
  let jumpInput = $state('1');
  let bilingualPaneEl = $state<HTMLElement | null>(null);

  $effect(() => {
    jumpInput = String(currentPage);
  });

  function handleBlockPointerOver(e: PointerEvent) {
    if (!bilingualOn) return;
    const target = e.target as HTMLElement | null;
    const blockEl = target?.closest<HTMLElement>('[data-block-index]');
    hoverBlockIndex = blockEl ? Number(blockEl.dataset.blockIndex) : null;
  }

  // 双向高亮：把悬停段索引同步到左栏原文与右栏双语里同索引的段落。
  $effect(() => {
    const idx = hoverBlockIndex;
    const articleRoot = articleEl;
    const pane = bilingualPaneEl;
    for (const root of [articleRoot, pane]) {
      if (!root) continue;
      root.querySelectorAll('.is-hover').forEach((el) => el.classList.remove('is-hover'));
    }
    if (idx === null || !Number.isInteger(idx)) return;
    for (const root of [articleRoot, pane]) {
      if (!root) continue;
      root
        .querySelectorAll<HTMLElement>(`[data-block-index="${idx}"]`)
        .forEach((el) => el.classList.add('is-hover'));
    }
  });

  interface NavItem {
    index: number;
    label: string;
    level: number;
  }

  let navItems = $derived.by<NavItem[]>(() => {
    if (!article) return [];
    const out: NavItem[] = [];
    article.blocks.forEach((b, i) => {
      if (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') {
        out.push({ index: i, label: b.text.slice(0, 80), level: Number(b.type.slice(1)) });
      }
    });
    if (out.length === 0) {
      article.blocks.forEach((b, i) => {
        if (b.text.trim()) out.push({ index: i, label: b.text.slice(0, 46), level: 3 });
      });
    }
    return out;
  });

  function switchView(next: ViewMode) {
    if (next === viewMode) return;
    if (next === 'aligned' && alignedPages.length === 0) return;
    if (next === 'pdf' && !hasPdfView) return;
    if (next === 'markdown' && !hasMarkdownView) return;
    if (next === 'html' && !hasHtmlView) return;
    docSourceOpen = false;
    sourceCopied = false;
    flushPdfProgress();
    closeCard(false);
    closeToolbar();
    closeTranslation();
    stopReading();
    if (next !== 'text') {
      inlineTranslationOn = false;
    }
    const normal = (mode: ViewMode): Exclude<ViewMode, 'aligned'> => mode === 'pdf' || mode === 'markdown' || mode === 'html' ? mode : 'text';
    if (next === 'aligned' && viewMode !== 'aligned') {
      lastNonAlignedView = normal(viewMode);
      lastNonAlignedPage = currentPage;
    } else if (next !== 'aligned') {
      lastNonAlignedView = normal(next);
    }
    viewMode = next;
  }

  async function copyDocSource(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      sourceCopied = true;
      setTimeout(() => { sourceCopied = false; }, 1600);
    } catch {
      sourceCopied = false;
    }
  }

  function handlePdfPages(n: number) {
    pdfNumPages = n;
    if (!pdfRestored && article) {
      pdfRestored = true;
      const want = Math.max(1, Math.round(initialPage ?? article.lastPage ?? 1));
      if (want > 1) currentPage = Math.min(want, n);
    }
  }

  let bilingualBlocks = $derived<Block[]>(article?.blocks ?? []);

  let currentPageBlocks = $derived.by<Block[]>(() => {
    const page = pages.find((p) => p.page === currentPage);
    if (!page) return [];
    return page.blocks ?? [{ type: 'p', text: page.text }];
  });

  $effect(() => {
    if (article?.translationDirection) {
      bilingualDirection = article.translationDirection;
      return;
    }
    const source = article?.blocks.slice(0, 12).map((b) => b.text).join(' ') ?? '';
    if (!source) return;
    try {
      bilingualDirection = detectBilingualDirection(source);
    } catch {
      bilingualDirection = 'en-zh';
    }
  });

  function articleSourceText(a: Article): string {
    if (a.siteName) return a.siteName;
    if (a.source) {
      try {
        return new URL(a.source).hostname.replace(/^www\./, '');
      } catch {
        return a.source;
      }
    }
    return '';
  }

  const VIEW_LABELS: Record<ViewMode, string> = {
    aligned: '逐页对齐对照',
    pdf: '原版 PDF',
    text: '精读文本',
    markdown: 'Markdown 渲染',
    html: '网页阅读'
  };

  const STUDY_LABELS: Record<MaterialStudyStatus, string> = {
    not_started: '未标记',
    in_progress: '学习中',
    completed: '已学习'
  };
</script>

<svelte:window
  onpointermove={handleWindowPointerMove}
  onpointerdown={handleWindowPointerDown}
  onkeydown={handleWindowKeyDown}
  onfocusin={handleWindowFocusIn}
  onfocusout={handleWindowFocusOut}
/>

{#snippet readerBlockText(text: string, formula: boolean, inlineOnly: boolean)}
  {#if formula}
    <ReaderRichText source={text} {inlineOnly} />
  {:else}
    {text}
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="reader-page"
  class:immersive={focusMode}
  class:folded={floatingFolded}
  class:chrome-dormant={chromeDormant && !focusMode}
  class:has-left-browser={!isNarrow && !focusMode && browserOpen && browserSide === 'left'}
  class:split-view={seamlessReading}
  data-paper-tone={paperTone}
  data-ice-article-title={article?.title ?? undefined}
  data-ice-page={article ? currentPage : undefined}
  data-ice-page-count={article ? pageCount : undefined}
  style:--dock-left={leftOpen && !isNarrow ? leftWidth + HANDLE_W + 'px' : '0px'}
  style:--browser-left={!isNarrow && browserOpen && browserSide === 'left' ? browserWidth + HANDLE_W + 'px' : '0px'}
  style:--pane-right={paneRightOffset + 'px'}
  onwheel={handleReaderWheel}
  ontouchstart={handleTextTouchStart}
  ontouchend={handleTextTouchEnd}
  ontouchcancel={() => (textTouchStart = null)}
>
  {#if article}
    <Guide bind:this={guide} trigger={false} id={readerHelp}/>
    {#if attachOriginalOpen && article}
      <MissingOriginal id={article.sourceArticleId ?? article.id} hasText
        onClose={(outcome) => { attachOriginalOpen = false; if (outcome === 'restored') retryLoad++; }}/>
    {/if}
  {/if}
  {#if article && !loading && !notFound && !loadFailed && !needsOriginal}
    <ReaderProgress value={readingProgress} height={3} />
  {/if}
  {#if article && !loading && !focusMode && chromeDormant}
    <button
      type="button"
      class="chrome-dot"
      style:--dot-right={!isNarrow && rightOpen ? rightWidth + 21 + 'px' : '12px'}
      aria-label="显示阅读工具"
      title="显示阅读工具"
      onclick={(e) => {
        e.stopPropagation();
        wakeChrome();
        focusStableChromeControl();
      }}
    >
      <span class="chrome-dot-dots" aria-hidden="true">•••</span>
    </button>
  {/if}
  <!-- chrome dot position respects an open right pane without covering its header -->

  {#if focusMode}
    <div class="exit-focus" class:visible={showExit}>
      <button class="btn btn-sm" onclick={toggleFocusMode}><Icon name="close" size={16} />退出专注 · Esc</button>
      {#if viewMode === 'text'}
        <GlassSwitch size="sm" label="段落调淡" bind:checked={dimParagraphs} onchange={(on) => persistPanel('dimParagraphs', on)}>段落调淡</GlassSwitch>
      {/if}
    </div>
    {#if isNarrow ? mobileDrawer === 'none' : !rightOpen}
      <button class="chat-edge" class:hint={edgeHint} data-ice-reader-chat-toggle aria-label="展开边读边问" onclick={toggleChat}>
        <span class="edge-slide"><span class="edge-glass" use:liquid={EDGE_GLASS}>问</span></span>
      </button>
      {#if edgeHint}
        <p class="edge-tip" role="status">问答栏收在这里，鼠标移到右边缘即可展开</p>
      {/if}
    {/if}
  {:else}
  <!-- No bar of its own: two floating glass capsules over the material column, like the left dock. -->
  <header
    class="reader-topbar"
    data-tour="reader-toolbar"
    style:--top-right={paneRightOffset + 'px'}
    style:--top-left={!isNarrow && browserOpen && browserSide === 'left' ? browserWidth + HANDLE_W + 'px' : '0px'}
    onpointerenter={() => {
      chromeHover = true;
      wakeChrome();
    }}
    onpointerleave={() => {
      chromeHover = false;
    }}
  >
    {#if floatingFolded && !seamlessReading}
      <button
        type="button"
        class="top-ball top-left"
        aria-label="返回{directCourse ? '课程' : backLabel}"
        title="返回{directCourse ? '课程' : backLabel}"
        onclick={() =>
          directCourse
            ? (onDirectBack ? onDirectBack(directCourse) : onOpenSpace?.(directCourse, 'materials'))
            : onBack()}
        use:liquid={BALL_GLASS}
      >
        <Icon name="back" size={16} />
      </button>
    {:else}
      <div class="top-pill top-left" use:liquid={TOP_GLASS}>
        <button
          type="button"
          class="topbar-btn back-btn"
          data-tour="reader-back"
          aria-label="返回{directCourse ? '课程' : backLabel}"
          onclick={() =>
            directCourse
              ? (onDirectBack ? onDirectBack(directCourse) : onOpenSpace?.(directCourse, 'materials'))
              : onBack()}
        >
          <Icon name="back" size={16} />
          <span class="back-label">{directCourse ? '课程' : backLabel}</span>
        </button>
        {#if article && titleShown}
          <span class="topbar-title">{article.title}</span>
        {/if}
      </div>
    {/if}

    {#if readerTabs && readerTabs.length > 1}
      <nav class="reader-tabbar" aria-label="已打开的阅读标签" data-tour="reader-tabs" use:liquid={TOP_GLASS}>
        {#each readerTabs as tab (tab.id)}
          <div class="reader-tab" class:is-active={tab.id === currentReaderTabId}>
            <button
              type="button"
              class="reader-tab-main"
              title={tab.title ?? '打开的文章'}
              aria-current={tab.id === currentReaderTabId ? 'page' : undefined}
              onclick={() => {
                if (tab.id !== currentReaderTabId) onSelectReaderTab?.(tab.id);
              }}
            >
              <span class="reader-tab-title">{tab.title ?? '打开的文章'}</span>
            </button>
            <button
              type="button"
              class="reader-tab-close"
              aria-label={`关闭 ${tab.title ?? '文章'}`}
              title="关闭标签"
              onclick={(event) => {
                event.stopPropagation();
                onCloseReaderTab?.(tab.id);
              }}
            >
              <Icon name="close" size={11} />
            </button>
          </div>
        {/each}
      </nav>
    {/if}

    {#if article && floatingFolded && !seamlessReading}
      <button
        type="button"
        class="top-ball top-right"
        aria-label="展开顶部工具"
        title="展开顶部工具（目录、问答、学习工具）"
        onclick={() => foldTop(false)}
        use:liquid={BALL_GLASS}
      >•••</button>
    {:else}
    <div class="top-pill top-right topbar-tools" use:liquid={TOP_GLASS}>
      {#if article}
        {#if !courseMode && isAlignedCopy}
          <span class="aligned-top-badge" title={isDedicatedAlignedCopy ? '逐页对齐翻译副本' : '原地对齐译文（可随时关闭）'}>
            {isDedicatedAlignedCopy ? '对齐译本' : '对齐译文'} · {alignedDoneCount}/{alignedPages.length} 页
          </span>
        {/if}

        <button
          type="button"
          class="topbar-btn"
          data-tour="reader-toc"
          class:is-on={isNarrow ? mobileDrawer === 'nav' : leftOpen}
          aria-pressed={isNarrow ? mobileDrawer === 'nav' : leftOpen}
          aria-label="目录与页码导航"
          title="目录与页码导航"
          onclick={toggleNav}
        >
          <Icon name="panel-left" size={16} />
          <span class="topbar-btn-label">目录</span>
        </button>

        {#if !courseMode}
        <button
          type="button"
          class="topbar-btn"
          data-tour="reader-translation"
          class:is-on={viewMode === 'aligned' || inlineTranslationOn}
          aria-pressed={viewMode === 'aligned' || inlineTranslationOn}
          aria-label={viewMode === 'aligned' || inlineTranslationOn ? '关闭译文，返回原文' : '一键开启译文'}
          title={viewMode === 'aligned' || inlineTranslationOn ? '关闭译文，返回原文 (B)' : '一键开启译文，保留原排版 (B)'}
          onclick={() => void toggleAlignedTranslation()}
        >
          <Icon name="translate" size={16} />
          <span class="topbar-btn-label">译文</span>
        </button>
        {/if}

        <button
          type="button"
          class="topbar-btn"
          data-tour="reader-chat"
          class:is-on={isNarrow ? mobileDrawer === 'chat' : rightOpen}
          aria-pressed={isNarrow ? mobileDrawer === 'chat' : rightOpen}
          aria-label="边读边问 AI"
          title="边读边问 AI（Ctrl + J）"
          data-ice-reader-chat-toggle
          onclick={toggleChat}
        >
          <Icon name="panel-right" size={16} />
          <span class="topbar-btn-label">问答</span>
        </button>

        <button
          type="button"
          class="topbar-btn"
          data-tour="reader-browser"
          class:is-on={isNarrow ? mobileDrawer === 'browser' : browserOpen}
          aria-pressed={isNarrow ? mobileDrawer === 'browser' : browserOpen}
          aria-label="学习浏览器"
          title="学习浏览器（与阅读、边读边问同屏）"
          onclick={toggleBrowser}
        >
          <Icon name="compass" size={16} />
          <span class="topbar-btn-label">浏览器</span>
        </button>

        {#if !isNarrow}
        <div class="layout-switch" role="group" aria-label="分栏布局" data-tour="reader-layout">
          <button
            type="button"
            class="layout-btn"
            class:is-on={columnCount === 1}
            aria-pressed={columnCount === 1}
            title="单栏：仅显示阅读"
            onclick={() => applyLayout(1)}
          >单栏</button>
          <button
            type="button"
            class="layout-btn"
            class:is-on={columnCount === 2}
            aria-pressed={columnCount === 2}
            title="双栏：阅读 + 学习浏览器或边读边问"
            onclick={() => applyLayout(2)}
          >双栏</button>
          <button
            type="button"
            class="layout-btn"
            class:is-on={columnCount === 3}
            aria-pressed={columnCount === 3}
            title="三栏：学习浏览器 + 阅读 + 边读边问"
            onclick={() => applyLayout(3)}
          >三栏</button>
        </div>
        {/if}

        <span class="tour-anchor" data-tour="reader-tools">
        <FloatingTools
          bind:open={toolsOpen}
          onOpenChange={(open) => { if (open) announceSubview('readerToolsPanel'); }}
          label="学习工具"
          badge={!courseMode && isAlignedCopy ? `${alignedDoneCount}/${alignedPages.length} 页` : studyStatus ? STUDY_LABELS[studyStatus] : ''}
        >
          <div class="tools-group" role="group" aria-label="视图切换">
            {#each ['aligned', 'pdf', 'text', 'markdown', 'html'] as const as mode}
              {#if mode === 'aligned' ? isAlignedCopy && !courseMode : mode === 'pdf' ? hasPdfView : mode === 'markdown' ? hasMarkdownView : mode === 'html' ? hasHtmlView : mode === 'text' ? showTextReading : true}
                <button
                  type="button"
                  class="tools-chip"
                  class:is-active={viewMode === mode}
                  aria-pressed={viewMode === mode}
                  onclick={() => {
                    switchView(mode);
                    toolsOpen = false;
                  }}
                >
                  {VIEW_LABELS[mode]}
                </button>
              {/if}
            {/each}
            {#if !courseMode && showTranslationTools}
            <button
              type="button"
              class="tools-chip"
              class:is-active={bilingualOn}
              aria-pressed={bilingualOn}
              onclick={() => {
                toggleBilingual();
                toolsOpen = false;
              }}
            >
              实时双语栏
            </button>
            {/if}
          </div>

          {#if !courseMode && showTranslationTools}
          <div class="tools-section">
            <span class="tools-section-label">对齐译文</span>
            <button
              type="button"
              class="tools-action-btn is-accent"
              onclick={() => {
                toolsOpen = false;
                void toggleAlignedTranslation();
              }}
            >
              <Icon name="columns" size={14} />
              <span>
                {viewMode === 'aligned' || inlineTranslationOn
                  ? '关闭译文'
                  : isAlignedCopy
                    ? '开启译文'
                    : '一键生成并开启译文'}
              </span>
            </button>
            <button
              type="button"
              class="tools-chip"
              onclick={() => {
                toolsOpen = false;
                alignedModalOpen = true;
              }}
              title="保留原材料不动，按原文件分页生成一份独立的对齐译本副本"
            >
              复制生成独立译本副本…
            </button>
            {#if isAlignedCopy}
              <div class="tools-group">
                {#if article.sourceArticleId}
                  <button type="button" class="tools-chip" onclick={handleOpenSourceArticle}>
                    查看原版（第 {currentPage} 页）
                  </button>
                {/if}
                <button type="button" class="tools-chip" onclick={() => handleExportAligned('bilingual')}>
                  导出双语 .md
                </button>
                <button type="button" class="tools-chip" onclick={() => handleExportAligned('translation')}>
                  导出纯译文 .md
                </button>
              </div>
            {/if}
          </div>

          {/if}
          <div class="tools-group" role="group" aria-label="学习状态">
            <button
              type="button"
              class="tools-chip"
              class:is-active={studyStatus === 'completed'}
              disabled={studyBusy}
              onclick={() => void setStudyStatus('completed')}
            >
              标记已学习
            </button>
            <button
              type="button"
              class="tools-chip"
              disabled={studyBusy}
              onclick={() => void setStudyStatus('in_progress')}
            >
              重新学习
            </button>
          </div>

          {#if article.spaceId && onOpenSpace}
            <button
              type="button"
              class="tools-link"
              onclick={() => onOpenSpace?.(article?.spaceId ?? '')}
            >
              打开所属课程
            </button>
          {/if}
          <div class="tools-group" role="group" aria-label="怎么用">
            {#each [['focus','专注'],['chat','问答'],['translation','译文'],['bilingual','双语栏']] as const as feature}
              {#if !courseMode || feature[0] === 'focus' || feature[0] === 'chat'}
                <button class="tools-chip" onclick={() => {toolsOpen = false; guide?.replay(feature[0]);}}>{feature[1]}怎么用</button>
              {/if}
            {/each}
          </div>
        </FloatingTools>
        </span>
        <button type="button" class="dock-fold top-fold" aria-label="收起顶部工具" title="收起顶部工具" onclick={() => foldTop(true)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      {/if}
    </div>
    {/if}
  </header>
  {/if}

  {#if !focusMode && article && !isNarrow && !rightOpen && !(browserOpen && browserSide === 'right')}
    <button class="chat-edge" data-ice-reader-chat-toggle aria-label="展开边读边问" onclick={toggleChat}>
      <span class="edge-slide"><span class="edge-glass" use:liquid={EDGE_GLASS}>问</span></span>
    </button>
  {/if}

  {#if !focusMode && ttsError}
    <div class="reader-alert">
      <p class="alert alert-error" role="alert">{ttsError}</p>
    </div>
  {/if}

  <span class="sr-only" aria-live="polite" aria-atomic="true">{kbAnnouncement}</span>

  {#if kbFocused && !cardOpen && !translationOpen}
    <p class="kb-hint" aria-hidden="true">键盘查词：← → 逐词 · ↑ ↓ 换段 · Enter 查词 · Esc 关闭</p>
  {/if}

  {#if loading}
    <div class="reader-state">正在打开文章…</div>
  {:else if loadFailed}
    <div class="reader-state" role="alert">正文或原件暂时无法读取。<button class="btn" onclick={() => retryLoad++}>重试</button></div>
  {:else if needsOriginal}
    <MissingOriginal id={articleId} onClose={(outcome) => { if (outcome === 'restored') retryLoad++; else onBack(); }}/>
  {:else if notFound || !article}
    <div class="reader-state">
      <p>找不到这篇文章，可能已被删除。</p>
      <button type="button" class="btn" onclick={onBack}>返回{backLabel}</button>
    </div>
  {:else}
    {@const originSource = articleSourceText(article)}
    <div class="edge-fade edge-top" class:is-on={edgeFade} aria-hidden="true"></div>
    <div class="edge-fade edge-bottom" class:is-on={edgeFade} aria-hidden="true"></div>

    <div class="workbench" bind:this={workbenchEl} class:is-narrow={isNarrow}>
      {#if !focusMode && !isNarrow && leftOpen}
        <aside class="pane pane-left" style="width: {leftWidth}px;" aria-label="页码与章节导航" data-tour="reader-nav-panel">
          <div class="pane-head">
            <span class="pane-title">导航</span>
            <button type="button" class="pane-close" aria-label="收起导航栏" onclick={() => setLeftOpen(false)}>
              <Icon name="close" size={14} />
            </button>
          </div>
          <div class="pane-body">
            {#if viewMode === 'aligned' && isAlignedCopy && alignedPages.length > 0}
              <form
                class="nav-jump"
                onsubmit={(e) => {
                  e.preventDefault();
                  const num = Number(jumpInput);
                  if (Number.isFinite(num) && num >= 1) goToPage(num);
                }}
              >
                <label class="sr-only" for="reader-nav-jump">跳转到页码</label>
                <input id="reader-nav-jump" type="text" inputmode="numeric" bind:value={jumpInput} />
                <button type="submit" class="btn btn-sm">跳转</button>
              </form>
              <ul class="nav-list" data-tour="reader-nav-list">
                {#each alignedPages as rec (rec.page)}
                  <li>
                    <button
                      type="button"
                      class="nav-item"
                      class:is-active={rec.page === currentPage}
                      onclick={() => goToPage(rec.page)}
                    >
                      <span class="nav-page-row">
                        <span class="nav-page">第 {rec.page} 页</span>
                        <span
                          class="nav-status-dot is-{rec.status}"
                          title={rec.status === 'done' ? '已译完' : rec.status === 'error' ? '翻译失败' : '待翻译'}
                        ></span>
                        {#if rec.carriedFromNext}
                          <span class="nav-stitch-tag">跨页续句</span>
                        {/if}
                      </span>
                      <span class="nav-text">
                        {(rec.translatedText || rec.originalText || '（空白页）').slice(0, 40)}
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            {:else if pageCount > 1}
              <form
                class="nav-jump"
                onsubmit={(e) => {
                  e.preventDefault();
                  const num = Number(jumpInput);
                  if (Number.isFinite(num) && num >= 1) goToPage(num);
                }}
              >
                <label class="sr-only" for="reader-nav-jump">跳转到页码</label>
                <input id="reader-nav-jump" type="text" inputmode="numeric" bind:value={jumpInput} />
                <button type="submit" class="btn btn-sm">跳转</button>
              </form>
              <ul class="nav-list" data-tour="reader-nav-list">
                {#each pages as p (p.page)}
                  <li>
                    <button
                      type="button"
                      class="nav-item"
                      class:is-active={p.page === currentPage}
                      onclick={() => goToPage(p.page)}
                    >
                      <span class="nav-page">第 {p.page} 页</span>
                      <span class="nav-text">{(p.blocks?.[0]?.text ?? p.text).slice(0, 40)}</span>
                    </button>
                  </li>
                {/each}
              </ul>
            {:else}
              <ul class="nav-list" data-tour="reader-nav-list">
                {#each navItems as item (item.index)}
                  <li>
                    <button
                      type="button"
                      class="nav-item level-{item.level}"
                      onclick={() => jumpToBlock(item.index)}
                    >
                      <span class="nav-text">{item.label}</span>
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </aside>
        <ResizeHandle
          orientation="vertical"
          label="调整导航栏宽度"
          onDelta={resizeLeft}
          onDragStart={() => beginResize('left')}
          onDragCancel={cancelResize}
          onDragEnd={finishResize}
          onReset={() => {
            leftWidth = LEFT_WIDTH_DEFAULT;
            persistPanel('leftWidth', leftWidth);
          }}
        />
      {/if}

      {#if !focusMode && !isNarrow && browserOpen && browserSide === 'left'}
        <aside class="pane pane-browser is-left" style="width: {browserWidth}px;" aria-label="学习浏览器" data-tour="reader-browser-pane">
          <div class="pane-head pane-browser-head">
            <span class="pane-title">学习浏览器</span>
            <div class="pane-head-actions">
              <button type="button" class="pane-tool" aria-label="左右交换学习浏览器位置" title="换到右侧" data-tour="reader-browser-swap" onclick={swapBrowserSide}>
                ⇄
              </button>
              <button type="button" class="pane-close" aria-label="关闭学习浏览器" onclick={() => setBrowserOpen(false)}>
                <Icon name="close" size={14} />
              </button>
            </div>
          </div>
          <div class="pane-browser-body">
            {#if LoadedBrowserSurface}
              <LoadedBrowserSurface
                surface="pane"
                initialUrl={browserLastUrl}
                visible={browserWebVisible}
                onUrlChange={onBrowserUrlChange}
              />
            {:else}
              <div class="pane-empty">正在加载学习浏览器…</div>
            {/if}
          </div>
        </aside>
        <ResizeHandle
          orientation="vertical"
          label="调整学习浏览器宽度"
          onDelta={resizeBrowser}
          onDragStart={() => beginResize('browser')}
          onDragCancel={cancelResize}
          onDragEnd={finishResize}
          onReset={resetBrowserToHalf}
        />
      {/if}

      <div class="pane-center" class:has-pdf={viewMode === 'pdf' && !!pdfData} class:has-side-pane={seamlessReading} data-tour="reader-content">
        <div
          class="reader-column"
          class:is-sans={fontFamily === 'sans'}
          class:is-aligned-view={viewMode === 'aligned'}
          class:is-pdf-view={viewMode === 'pdf' && !!pdfData}
          class:is-split={!focusMode && bilingualOn && bilingualMounted && viewMode !== 'markdown' && viewMode !== 'aligned' && viewMode !== 'html'}
          style="--reader-font-size: {fontSize}px; --reader-line-height: {lineHeight}; --bilingual-ratio: {bilingualRatio};"
        >
        <div class="reader-main">
          {#if viewMode === 'aligned' && currentAligned}
            <div class="aligned-view-shell" data-tour="reader-aligned-view">
              <div class="aligned-banner" bind:this={articleHeaderEl}>
                <div class="aligned-banner-main">
                  <div class="aligned-banner-badges">
                    <span class="aligned-pill is-primary">
                      {isDedicatedAlignedCopy ? '对齐译本' : '对齐译文'} · 已译 {alignedDoneCount}/{alignedPages.length} 页
                    </span>
                    <span class="aligned-pill">
                      {article.translationDirection === 'zh-en' ? '中 → 英' : '英 → 中'}
                    </span>
                    <span class="aligned-pill">第 {currentPage} / {alignedPages.length} 页</span>
                  </div>
                  <h1 class="aligned-doc-title">{article.title}</h1>
                </div>
                <div class="aligned-banner-actions">
                  {#if article.sourceArticleId}
                    <button type="button" class="aligned-bar-btn" onclick={handleOpenSourceArticle}>
                      <Icon name="external" size={13} />
                      <span>查看原版</span>
                    </button>
                  {:else}
                    <button
                      type="button"
                      class="aligned-bar-btn"
                      onclick={() => void toggleAlignedTranslation()}
                    >
                      <Icon name="back" size={13} />
                      <span>返回原文</span>
                    </button>
                  {/if}
                  <button type="button" class="aligned-bar-btn" onclick={() => handleExportAligned('bilingual')}>
                    <span>导出双语 .md</span>
                  </button>
                  <button type="button" class="aligned-bar-btn" onclick={() => handleExportAligned('translation')}>
                    <span>导出纯译文 .md</span>
                  </button>
                </div>
              </div>

              {#if useAlignedPairGrid}
                <section class="aligned-pair-sheet" aria-label={`第 ${currentPage} 页逐段双语对照`}>
                  <header class="aligned-pair-head" class:is-stacked={isNarrow}>
                    <div class="aligned-pair-head-orig">
                      <span class="aligned-col-title">第 {currentPage} 页原文</span>
                      <span class="aligned-col-hint">点击英文单词查词，划选句子可翻译或摘录</span>
                    </div>

                    <div class="aligned-pair-head-trans">
                      <div class="aligned-trans-title-row">
                        <span class="aligned-trans-icon" aria-hidden="true">
                          <Icon name="translate" size={15} />
                        </span>
                        <span class="aligned-trans-title">第 {currentPage} 页对齐译文</span>
                        {#if retranslatingPage === currentPage}
                          <span class="aligned-status-tag is-running">重译中…</span>
                        {:else if currentAligned.status === 'done'}
                          <span class="aligned-status-tag is-done">已离线保存</span>
                        {:else if currentAligned.status === 'error'}
                          <span class="aligned-status-tag is-error">翻译失败</span>
                        {:else}
                          <span class="aligned-status-tag is-pending">待翻译</span>
                        {/if}
                      </div>

                      <div class="aligned-trans-actions">
                        {#if continuingAligned}
                          <button
                            type="button"
                            class="aligned-action-btn is-warn"
                            onclick={handlePauseContinueAligned}
                          >
                            <Icon name="pause" size={12} />
                            <span>暂停补译</span>
                          </button>
                        {:else if alignedPendingOrErrorCount > 0}
                          <button
                            type="button"
                            class="aligned-action-btn is-primary"
                            disabled={retranslatingPage !== null}
                            onclick={() => void handleContinueAligned()}
                          >
                            <Icon name="play" size={12} />
                            <span>继续补译剩余 {alignedPendingOrErrorCount} 页</span>
                          </button>
                        {/if}

                        {#if retranslatingPage === currentPage}
                          <button
                            type="button"
                            class="aligned-action-btn is-warn"
                            onclick={handleAbortRetranslate}
                          >
                            <Icon name="stop" size={12} />
                            <span>停止重译</span>
                          </button>
                        {:else}
                          <button
                            type="button"
                            class="aligned-action-btn"
                            disabled={continuingAligned}
                            onclick={() => void handleRetranslatePage(currentPage)}
                            title="使用 AI 强制重新翻译并覆盖保存本页译文"
                          >
                            <Icon name="rotate" size={12} />
                            <span>重译本页</span>
                          </button>
                        {/if}
                      </div>
                    </div>
                  </header>

                  {#if continuingAligned && continueProgress}
                    {@const pct = Math.min(
                      100,
                      Math.round(
                        ((continueProgress.completedPages + continueProgress.failedPages) /
                          Math.max(1, continueProgress.totalPages)) *
                          100
                      )
                    )}
                    <div class="aligned-continue-bar" role="status" aria-live="polite">
                      <div class="continue-bar-head">
                        <span>
                          {#if continueMode === 'window'}
                            正在翻译第 {currentPage} 页附近 · 已完成 {continueProgress.completedPages} / {continueProgress.totalPages} 页
                          {:else}
                            正在补译第 {continueProgress.currentPage} / {continueProgress.totalPages} 页 · 已完成 {continueProgress.completedPages} 页
                            {#if continueProgress.cachedPages > 0}· 缓存 {continueProgress.cachedPages} 页{/if}
                          {/if}
                        </span>
                        <span class="continue-bar-pct">{pct}%</span>
                      </div>
                      <div class="continue-track">
                        <div class="continue-fill" style="width: {pct}%"></div>
                      </div>
                    </div>
                  {/if}

                  {#if continueError}
                    <div class="aligned-inline-alert is-error" role="alert">
                      <span>{continueError}</span>
                      <div class="inline-alert-btns">
                        <button type="button" class="inline-alert-btn" onclick={() => onGoSettings('ai')}>
                          前往设置
                        </button>
                        <button type="button" class="inline-alert-close" aria-label="关闭提示" onclick={() => (continueError = '')}>
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    </div>
                  {/if}

                  {#if retranslateError}
                    <div class="aligned-inline-alert is-error" role="alert">
                      <span>{retranslateError}</span>
                      <div class="inline-alert-btns">
                        <button type="button" class="inline-alert-btn" onclick={() => onGoSettings('ai')}>
                          前往设置
                        </button>
                        <button type="button" class="inline-alert-close" aria-label="关闭提示" onclick={() => (retranslateError = '')}>
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    </div>
                  {/if}

                  <div class="aligned-pair-body">
                    {#if currentAligned.absorbedFromStart}
                      <div class="aligned-stitch-capsule is-absorbed">
                        <button
                          type="button"
                          class="aligned-stitch-toggle"
                          aria-expanded={alignedAbsorbedOpen}
                          onclick={() => (alignedAbsorbedOpen = !alignedAbsorbedOpen)}
                        >
                          <span>开头残句已并入第 {Math.max(1, currentPage - 1)} 页完整译出</span>
                          <Icon name={alignedAbsorbedOpen ? 'chevron-up' : 'chevron-down'} size={13} />
                        </button>
                        {#if alignedAbsorbedOpen}
                          <div class="aligned-stitch-excerpt">{currentAligned.absorbedFromStart}</div>
                        {/if}
                      </div>
                    {/if}

                    {#if retranslatingPage === currentPage && !retranslatingPartial}
                      <div class="aligned-placeholder aligned-pair-stream-banner" role="status" aria-live="polite">
                        <span class="aligned-pulse-dot" aria-hidden="true"></span>
                        <span>正在流式重译第 {currentPage} 页…</span>
                      </div>
                    {/if}

                    <!-- Keep native <article> landmark semantics while supporting click-to-lookup & text selection -->
                    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
                    <article
                      bind:this={articleEl}
                      class="reader-article aligned-pair-article"
                      tabindex="0"
                      aria-label={`第 ${currentPage} 页逐段对照正文`}
                      onpointerdown={(e) => {
                        if ((e.target as HTMLElement | null)?.closest('[data-aligned-trans]')) return;
                        pointerPressedArticle = true;
                        pointerSelecting = true;
                        kbFocused = false;
                        kbCursor = null;
                        setHighlight('lo-kb-word', []);
                      }}
                      onkeydown={(e) => {
                        if (e.key === 'Escape' && cardOpen) {
                          e.preventDefault();
                          closeCard(true);
                        }
                      }}
                      onclick={handleArticleClick}
                    >
                      {#if alignedParagraphPairs.length > 0}
                        {#each alignedParagraphPairs as pair (pair.index)}
                          <div
                            class="aligned-pair-row"
                            class:is-heading={Boolean(pair.isHeading)}
                            class:is-stacked={isNarrow}
                          >
                            <div class="aligned-pair-orig">
                              {#if pair.original}
                                {#if pair.isHeading}
                                  <h3 class="reader-block aligned-orig-heading">
                                    {stripHeadingHashes(pair.original)}
                                  </h3>
                                {:else}
                                  {#each splitPairOriginalBlocks(pair.original) as para, pIdx (pIdx)}
                                    <p class="reader-block block-p aligned-orig-para">{para}</p>
                                  {/each}
                                {/if}
                              {:else}
                                <span class="aligned-pair-dash" aria-hidden="true">—</span>
                              {/if}
                            </div>

                            <div class="aligned-pair-trans" data-aligned-trans="1">
                              {#if pair.translated}
                                <SafeMarkdown source={pair.translated} />
                              {:else if retranslatingPage === currentPage}
                                <span class="aligned-pair-streaming">
                                  <span class="aligned-pulse-dot" aria-hidden="true"></span>
                                  <span>正在译出…</span>
                                </span>
                              {:else}
                                <span class="aligned-pair-dash" aria-hidden="true">—</span>
                              {/if}
                            </div>
                          </div>
                        {/each}

                        {#if retranslatingPage === currentPage && retranslatingPartial}
                          <div class="aligned-pair-stream-foot" data-aligned-trans="1" role="status" aria-live="polite">
                            <span class="aligned-pulse-dot" aria-hidden="true"></span>
                            <span>正在流式重译第 {currentPage} 页</span>
                            <span class="aligned-stream-caret" aria-hidden="true"></span>
                          </div>
                        {/if}
                      {:else if currentAligned.status === 'done' && currentAligned.absorbedFromStart}
                        <div class="aligned-empty-card" data-aligned-trans="1">
                          <p class="aligned-empty-title">本页内容已并入第 {Math.max(1, currentPage - 1)} 页完整译出</p>
                          <p class="aligned-empty-desc">跨页断句自动拼接已将本页残句完整归入上一页翻译。</p>
                        </div>
                      {:else}
                        <p class="aligned-empty-note">本页暂无可显示的对照文本。</p>
                      {/if}
                    </article>

                    {#if currentAligned.carriedFromNext}
                      <div class="aligned-stitch-capsule is-carried">
                        <button
                          type="button"
                          class="aligned-stitch-toggle"
                          aria-expanded={alignedCarriedOpen}
                          onclick={() => (alignedCarriedOpen = !alignedCarriedOpen)}
                        >
                          <span>
                            已自动衔接第 {currentPage + 1} 页续句完成翻译{currentAligned.hyphenJoined ? '（含跨页连字符拼词）' : ''}
                          </span>
                          <Icon name={alignedCarriedOpen ? 'chevron-up' : 'chevron-down'} size={13} />
                        </button>
                        {#if alignedCarriedOpen}
                          <div class="aligned-stitch-excerpt">{currentAligned.carriedFromNext}</div>
                        {/if}
                      </div>
                    {/if}

                    {#if currentAligned.model}
                      <div class="aligned-trans-foot">
                        <span class="aligned-model-meta">模型：{currentAligned.model}</span>
                      </div>
                    {/if}
                  </div>
                </section>
              {:else}
                <div class="aligned-split" class:is-stacked={isNarrow}>
                <section class="aligned-col aligned-col-source" aria-label={`第 ${currentPage} 页原文`}>
                  {#if pdfData}
                    <div class="pdf-stage">
                      <PdfCanvasReader
                        data={pdfData}
                        page={currentPage}
                        title={article.title}
                        collapsed={floatingFolded}
                        hideWhenCollapsed
                        onToggleCollapsed={() => setFloatingFolded(!floatingFolded)}
                        onNumPages={handlePdfPages}
                        onWordClick={courseMode ? undefined : handlePdfWordClick}
                        onTextSelect={handlePdfTextSelect}
                        onPrevPage={() => goToPage(currentPage - 1)}
                        onNextPage={() => goToPage(currentPage + 1)}
                        onPageChange={handlePdfVisiblePage}
                        onProgress={handlePdfProgress}
                        onProgrammaticScroll={() => markProgrammaticScroll(260)}
                        initialProgress={0}
                        jumpToken={pdfJumpToken}
                        cacheKey={pdfCacheKey}
                      />
                    </div>
                  {:else}
                    <div class="reader-paper page aligned-orig-paper">
                      <div class="aligned-col-head">
                        <span class="aligned-col-title">第 {currentPage} 页原文</span>
                        <span class="aligned-col-hint">点击英文单词可查词，划选句子可翻译或摘录</span>
                      </div>
                      <!-- Keep native <article> landmark semantics while supporting click-to-lookup & text selection -->
                      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
                      <article
                        bind:this={articleEl}
                        class="reader-article"
                        tabindex="0"
                        aria-label={`第 ${currentPage} 页原文`}
                        onpointerdown={() => {
                          pointerPressedArticle = true;
                          pointerSelecting = true;
                          kbFocused = false;
                          kbCursor = null;
                          setHighlight('lo-kb-word', []);
                        }}
                        onkeydown={(e) => {
                          if (e.key === 'Escape' && cardOpen) {
                            e.preventDefault();
                            closeCard(true);
                          }
                        }}
                        onclick={handleArticleClick}
                      >
                        {#if currentAlignedOrigParagraphs.length > 0}
                          {#each currentAlignedOrigParagraphs as para, pIdx (pIdx)}
                            <p class="reader-block block-p aligned-orig-para">{para}</p>
                          {/each}
                        {:else}
                          <p class="aligned-empty-note">本页暂无可显示的原文文本。</p>
                        {/if}
                      </article>
                    </div>
                  {/if}
                </section>

                {#if !isNarrow}
                  <ResizeHandle
                    orientation="vertical"
                    label="调整对齐双栏宽度"
                    onDelta={resizeBilingual}
                    onDragStart={() => beginResize('bilingual')}
                    onDragCancel={cancelResize}
                    onDragEnd={finishResize}
                    onReset={resetBilingualToHalf}
                  />
                {/if}

                <section
                  class="aligned-col aligned-col-trans"
                  style="--bilingual-width: {Math.round(bilingualRatio * 100)}%;"
                  aria-label={`第 ${currentPage} 页对齐译文`}
                >
                  <header class="aligned-trans-head">
                    <div class="aligned-trans-title-row">
                      <span class="aligned-trans-icon" aria-hidden="true">
                        <Icon name="translate" size={15} />
                      </span>
                      <span class="aligned-trans-title">第 {currentPage} 页对齐译文</span>
                      {#if retranslatingPage === currentPage}
                        <span class="aligned-status-tag is-running">重译中…</span>
                      {:else if currentAligned.status === 'done'}
                        <span class="aligned-status-tag is-done">已离线保存</span>
                      {:else if currentAligned.status === 'error'}
                        <span class="aligned-status-tag is-error">翻译失败</span>
                      {:else}
                        <span class="aligned-status-tag is-pending">待翻译</span>
                      {/if}
                    </div>

                    <div class="aligned-trans-actions">
                      {#if continuingAligned}
                        <button
                          type="button"
                          class="aligned-action-btn is-warn"
                          onclick={handlePauseContinueAligned}
                        >
                          <Icon name="pause" size={12} />
                          <span>暂停补译</span>
                        </button>
                      {:else if alignedPendingOrErrorCount > 0}
                        <button
                          type="button"
                          class="aligned-action-btn is-primary"
                          disabled={retranslatingPage !== null}
                          onclick={() => void handleContinueAligned()}
                        >
                          <Icon name="play" size={12} />
                          <span>继续补译剩余 {alignedPendingOrErrorCount} 页</span>
                        </button>
                      {/if}

                      {#if retranslatingPage === currentPage}
                        <button
                          type="button"
                          class="aligned-action-btn is-warn"
                          onclick={handleAbortRetranslate}
                        >
                          <Icon name="stop" size={12} />
                          <span>停止重译</span>
                        </button>
                      {:else}
                        <button
                          type="button"
                          class="aligned-action-btn"
                          disabled={continuingAligned}
                          onclick={() => void handleRetranslatePage(currentPage)}
                          title="使用 AI 强制重新翻译并覆盖保存本页译文"
                        >
                          <Icon name="rotate" size={12} />
                          <span>重译本页</span>
                        </button>
                      {/if}
                    </div>
                  </header>

                  {#if continuingAligned && continueProgress}
                    {@const pct = Math.min(
                      100,
                      Math.round(
                        ((continueProgress.completedPages + continueProgress.failedPages) /
                          Math.max(1, continueProgress.totalPages)) *
                          100
                      )
                    )}
                    <div class="aligned-continue-bar" role="status" aria-live="polite">
                      <div class="continue-bar-head">
                        <span>
                          {#if continueMode === 'window'}
                            正在翻译第 {currentPage} 页附近 · 已完成 {continueProgress.completedPages} / {continueProgress.totalPages} 页
                          {:else}
                            正在补译第 {continueProgress.currentPage} / {continueProgress.totalPages} 页 · 已完成 {continueProgress.completedPages} 页
                            {#if continueProgress.cachedPages > 0}· 缓存 {continueProgress.cachedPages} 页{/if}
                          {/if}
                        </span>
                        <span class="continue-bar-pct">{pct}%</span>
                      </div>
                      <div class="continue-track">
                        <div class="continue-fill" style="width: {pct}%"></div>
                      </div>
                    </div>
                  {/if}

                  {#if continueError}
                    <div class="aligned-inline-alert is-error" role="alert">
                      <span>{continueError}</span>
                      <div class="inline-alert-btns">
                        <button type="button" class="inline-alert-btn" onclick={() => onGoSettings('ai')}>
                          前往设置
                        </button>
                        <button type="button" class="inline-alert-close" aria-label="关闭提示" onclick={() => (continueError = '')}>
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    </div>
                  {/if}

                  {#if retranslateError}
                    <div class="aligned-inline-alert is-error" role="alert">
                      <span>{retranslateError}</span>
                      <div class="inline-alert-btns">
                        <button type="button" class="inline-alert-btn" onclick={() => onGoSettings('ai')}>
                          前往设置
                        </button>
                        <button type="button" class="inline-alert-close" aria-label="关闭提示" onclick={() => (retranslateError = '')}>
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    </div>
                  {/if}

                  <div class="aligned-trans-body">
                    {#if currentAligned.absorbedFromStart}
                      <div class="aligned-stitch-capsule is-absorbed">
                        <button
                          type="button"
                          class="aligned-stitch-toggle"
                          aria-expanded={alignedAbsorbedOpen}
                          onclick={() => (alignedAbsorbedOpen = !alignedAbsorbedOpen)}
                        >
                          <span>开头残句已并入第 {Math.max(1, currentPage - 1)} 页完整译出</span>
                          <Icon name={alignedAbsorbedOpen ? 'chevron-up' : 'chevron-down'} size={13} />
                        </button>
                        {#if alignedAbsorbedOpen}
                          <div class="aligned-stitch-excerpt">{currentAligned.absorbedFromStart}</div>
                        {/if}
                      </div>
                    {/if}

                    {#if retranslatingPage === currentPage}
                      {#if retranslatingPartial}
                        <div class="aligned-md-card">
                          <SafeMarkdown source={retranslatingPartial} />
                          <span class="aligned-stream-caret" aria-hidden="true"></span>
                        </div>
                      {:else}
                        <div class="aligned-placeholder">
                          <span class="aligned-pulse-dot" aria-hidden="true"></span>
                          <span>正在流式重译第 {currentPage} 页…</span>
                        </div>
                      {/if}
                    {:else if currentAlignedTranslationPairs.length > 0}
                      <div class="aligned-md-card is-pairs">
                        {#each currentAlignedTranslationPairs as pair (pair.index)}
                          <div class="aligned-trans-row" class:is-heading={Boolean(pair.isHeading)}>
                            {#if pair.original}
                              <p class="aligned-trans-orig">{stripHeadingHashes(pair.original)}</p>
                            {/if}
                            {#if pair.translated}
                              <SafeMarkdown source={pair.translated} compact={true} />
                            {:else}
                              <span class="aligned-pair-dash" aria-hidden="true">—</span>
                            {/if}
                          </div>
                        {/each}
                      </div>
                    {:else if currentAligned.translatedText.trim()}
                      <div class="aligned-md-card">
                        <SafeMarkdown source={currentAligned.translatedText} />
                      </div>
                    {:else if currentAligned.status === 'done' && currentAligned.absorbedFromStart}
                      <div class="aligned-empty-card">
                        <p class="aligned-empty-title">本页内容已并入第 {Math.max(1, currentPage - 1)} 页完整译出</p>
                        <p class="aligned-empty-desc">跨页断句自动拼接已将本页残句完整归入上一页翻译。</p>
                      </div>
                    {:else if currentAligned.status === 'error'}
                      <div class="aligned-empty-card is-error">
                        <p class="aligned-empty-title">第 {currentPage} 页翻译失败</p>
                        <p class="aligned-empty-desc">{currentAligned.error || '服务请求失败，可点击下方按钮重试本页。'}</p>
                        <div class="aligned-empty-btns">
                          <button
                            type="button"
                            class="aligned-action-btn is-primary"
                            disabled={continuingAligned}
                            onclick={() => void handleRetranslatePage(currentPage)}
                          >
                            重试本页
                          </button>
                          <button type="button" class="aligned-action-btn" onclick={() => onGoSettings('ai')}>
                            检查 AI 设置
                          </button>
                        </div>
                      </div>
                    {:else}
                      <div class="aligned-empty-card">
                        <p class="aligned-empty-title">第 {currentPage} 页尚未翻译</p>
                        <p class="aligned-empty-desc">可单页即时翻译，或一键继续补译所有剩余未完成页面。</p>
                        <div class="aligned-empty-btns">
                          <button
                            type="button"
                            class="aligned-action-btn is-primary"
                            disabled={continuingAligned}
                            onclick={() => void handleRetranslatePage(currentPage)}
                          >
                            翻译本页
                          </button>
                          {#if alignedPendingOrErrorCount > 1}
                            <button
                              type="button"
                              class="aligned-action-btn"
                              disabled={retranslatingPage !== null}
                              onclick={() => void handleContinueAligned()}
                            >
                              继续补译剩余 {alignedPendingOrErrorCount} 页
                            </button>
                          {/if}
                        </div>
                      </div>
                    {/if}

                    {#if currentAligned.carriedFromNext}
                      <div class="aligned-stitch-capsule is-carried">
                        <button
                          type="button"
                          class="aligned-stitch-toggle"
                          aria-expanded={alignedCarriedOpen}
                          onclick={() => (alignedCarriedOpen = !alignedCarriedOpen)}
                        >
                          <span>
                            已自动衔接第 {currentPage + 1} 页续句完成翻译{currentAligned.hyphenJoined ? '（含跨页连字符拼词）' : ''}
                          </span>
                          <Icon name={alignedCarriedOpen ? 'chevron-up' : 'chevron-down'} size={13} />
                        </button>
                        {#if alignedCarriedOpen}
                          <div class="aligned-stitch-excerpt">{currentAligned.carriedFromNext}</div>
                        {/if}
                      </div>
                    {/if}

                    {#if currentAligned.model}
                      <div class="aligned-trans-foot">
                        <span class="aligned-model-meta">模型：{currentAligned.model}</span>
                      </div>
                    {/if}
                  </div>
                </section>
              </div>
              {/if}
            </div>
          {:else if viewMode === 'pdf' && pdfData}
            <div class="pdf-stage">
              <PdfCanvasReader
                data={pdfData}
                page={currentPage}
                title={article.title}
                collapsed={floatingFolded}
                hideWhenCollapsed
                onToggleCollapsed={() => setFloatingFolded(!floatingFolded)}
                onNumPages={handlePdfPages}
                onWordClick={handlePdfWordClick}
                onTextSelect={handlePdfTextSelect}
                onPrevPage={() => goToPage(currentPage - 1)}
                onNextPage={() => goToPage(currentPage + 1)}
                onPageChange={handlePdfVisiblePage}
                onProgress={handlePdfProgress}
                onProgrammaticScroll={() => markProgrammaticScroll(260)}
                initialProgress={routeInitialPage ? 0 : articleScrollProgress}
                jumpToken={pdfJumpToken}
                cacheKey={pdfCacheKey}
              />
            </div>
          {:else if viewMode === 'html'}
            <div class="reader-paper page html-paper">
              <div class="article-header" bind:this={articleHeaderEl}>
                <h1 class="article-title">{article.title}</h1>
                {#if originSource || article.byline}
                  <div class="article-meta-bar">
                    {#if originSource}
                      <span class="article-origin">{originSource}</span>
                    {/if}
                    {#if article.byline}
                      <span class="article-byline">{article.byline}</span>
                    {/if}
                  </div>
                {/if}
              </div>
              {#if article.rawHtml}
                {#if ttsState === 'playing'}
                  <p class="reading-hint">正在朗读 · 点击任意段落可从该处继续，按空格键暂停</p>
                {:else if ttsState === 'loading'}
                  <p class="reading-hint" role="status"><SynthesisWait text={ttsPendingText} rate={ttsRate} spinner /></p>
                {/if}
                <div class="doc-source-bar">
                  <button
                    type="button"
                    class="tools-chip"
                    aria-pressed={docSourceOpen}
                    onclick={() => {
                      docSourceOpen = !docSourceOpen;
                      sourceCopied = false;
                    }}
                  >
                    {docSourceOpen ? '返回网页阅读' : '查看网页源码'}
                  </button>
                  {#if docSourceOpen}
                    <button
                      type="button"
                      class="tools-chip"
                      onclick={() => void copyDocSource(article?.rawHtml ?? '')}
                    >
                      {sourceCopied ? '已复制' : '复制源码'}
                    </button>
                    <span class="doc-source-hint">只读查看清洗后的网页 HTML</span>
                  {/if}
                </div>
                {#if docSourceOpen}
                  <pre class="doc-source">{article.rawHtml}</pre>
                {:else}
                  <!-- Keep native <article> landmark semantics while supporting click-to-lookup, selection and TTS -->
                  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
                  <article
                    bind:this={articleEl}
                    class="markdown-body html-body"
                    class:is-focusing={readingFocus !== null}
                    class:is-soft-focus={readingFocus?.soft}
                    class:is-kb-focused={kbFocused}
                    tabindex="0"
                    aria-label={article.title ? `正文：${article.title}` : '文章正文'}
                    onpointerdown={(e) => {
                      if ((e.target as HTMLElement | null)?.closest('[data-aligned-trans]')) return;
                      pointerPressedArticle = true;
                      pointerSelecting = true;
                      kbFocused = false;
                      kbCursor = null;
                      setHighlight('lo-kb-word', []);
                    }}
                    onpointerover={handleBlockPointerOver}
                    onpointerleave={() => (hoverBlockIndex = null)}
                    onfocus={handleArticleFocus}
                    onblur={handleArticleBlur}
                    onkeydown={handleArticleKeyDown}
                    onclick={handleArticleClick}
                  >
                    <HtmlReader
                      source={article.rawHtml}
                      title={article.title}
                      blocks={article.blocks}
                      readingBlockIndex={readingBlockIndex}
                      focusBlocks={readingFocus?.blocks ?? null}
                    />
                  </article>
                {/if}
              {:else}
                <p class="html-paper-empty" role="note">这份网页资料没有可渲染的网页正文，请回到书架重新导入。</p>
              {/if}
            </div>
          {:else if viewMode === 'markdown' && markdownSource}
            <div class="reader-paper page markdown-paper">
              <div class="article-header" bind:this={articleHeaderEl}>
                <h1 class="article-title">{article.title}</h1>
                {#if originSource || article.byline}
                  <div class="article-meta-bar">
                    {#if originSource}
                      <span class="article-origin">{originSource}</span>
                    {/if}
                    {#if article.byline}
                      <span class="article-byline">{article.byline}</span>
                    {/if}
                  </div>
                {/if}
              </div>
              <div class="doc-source-bar">
                <button
                  type="button"
                  class="tools-chip"
                  aria-pressed={docSourceOpen}
                  onclick={() => {
                    docSourceOpen = !docSourceOpen;
                    sourceCopied = false;
                  }}
                >
                  {docSourceOpen ? '返回渲染' : '查看 Markdown 源码'}
                </button>
                {#if docSourceOpen}
                  <button
                    type="button"
                    class="tools-chip"
                    onclick={() => void copyDocSource(markdownSource ?? '')}
                  >
                    {sourceCopied ? '已复制' : '复制源码'}
                  </button>
                  <span class="doc-source-hint">只读查看原始 Markdown</span>
                {/if}
              </div>
              {#if docSourceOpen}
                <pre class="doc-source">{markdownSource ?? ''}</pre>
              {:else}
                <!-- Markdown rendering shares the article selection/lookup surface with other reader modes. -->
                <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
                <article
                  bind:this={articleEl}
                  class="markdown-body"
                  class:is-focusing={readingFocus !== null}
                  class:is-soft-focus={readingFocus?.soft}
                  class:is-kb-focused={kbFocused}
                  tabindex="0"
                  aria-label={article.title ? `正文：${article.title}` : '文章正文'}
                  onpointerdown={(e) => {
                    if ((e.target as HTMLElement | null)?.closest('[data-aligned-trans]')) return;
                    pointerPressedArticle = true;
                    pointerSelecting = true;
                    kbFocused = false;
                    kbCursor = null;
                    setHighlight('lo-kb-word', []);
                  }}
                  onpointerover={handleBlockPointerOver}
                  onpointerleave={() => (hoverBlockIndex = null)}
                  onfocus={handleArticleFocus}
                  onblur={handleArticleBlur}
                  onkeydown={handleArticleKeyDown}
                  onclick={handleArticleClick}
                >
                  <SafeMarkdown source={markdownSource ?? ''} strict={true} />
                </article>
              {/if}
            </div>
          {:else}
            <div class="reader-paper page">
              <div class="article-header" bind:this={articleHeaderEl}>
                <h1 class="article-title">{article.title}</h1>
                {#if originSource || article.byline}
                  <div class="article-meta-bar">
                    {#if originSource}
                      <span class="article-origin">{originSource}</span>
                    {/if}
                    {#if article.byline}
                      <span class="article-byline">{article.byline}</span>
                    {/if}
                  </div>
                {/if}
                {#if ttsState === 'playing'}
                  <p class="reading-hint">正在朗读 · 点击任意段落可从该处继续，按空格键暂停</p>
                {:else if ttsState === 'loading'}
                  <p class="reading-hint" role="status"><SynthesisWait text={ttsPendingText} rate={ttsRate} spinner /></p>
                {/if}
              </div>
              {#if sampleHintVisible}
                <div class="sample-lookup-hint" role="note">
                  <span class="sample-hint-icon" aria-hidden="true"><Icon name="sparkles" size={14} /></span>
                  <span class="sample-hint-text">点一个词看释义</span>
                  <span class="sample-hint-sub">收藏后可去词本核对原句</span>
                  <button type="button" class="sample-hint-dismiss" onclick={dismissSampleHint}>知道了</button>
                </div>
              {/if}
              {#if article.kind === 'pdf' && !pdfData}
                <div class="original-note" role="note">
                  <span>这份 PDF 的原件不在本机，现在显示的是提取出来的文字，上下标、公式和版式可能不准确。</span>
                  <button type="button" class="btn btn-sm" onclick={() => (attachOriginalOpen = true)}><Icon name="upload" size={16} />补回原件，按原版阅读</button>
                </div>
              {:else if article.kind === 'image'}
                {#if imageUrl}
                  <figure class="reader-image-stage">
                    <img class="reader-image-img" src={imageUrl} alt={article.title} />
                  </figure>
                {:else}
                  <div class="original-note" role="note">
                    <span>这张图片的原件不在本机，请从电脑同步勾选下载，或手动补回原图。</span>
                    <button type="button" class="btn btn-sm" onclick={() => (attachOriginalOpen = true)}><Icon name="upload" size={16} />补回原图</button>
                  </div>
                {/if}
              {/if}

              {#if inlineTranslationOn && !isDedicatedAlignedCopy && !hasPdfView}
                {#if continuingAligned}
                  {@const pct = continueProgress
                    ? Math.min(
                        100,
                        Math.round(
                          ((continueProgress.completedPages + continueProgress.failedPages) /
                            Math.max(1, continueProgress.totalPages)) *
                            100
                        )
                      )
                    : 0}
                  <div class="inline-trans-status" role="status" aria-live="polite">
                    <div class="inline-trans-status-head">
                      <span>
                        {#if continueProgress}
                          {#if continueMode === 'window'}
                            正在翻译第 {currentPage} 页附近 · 已完成 {continueProgress.completedPages} / {continueProgress.totalPages} 页
                          {:else}
                            正在翻译第 {continueProgress.currentPage} / {continueProgress.totalPages} 页 · 已完成 {continueProgress.completedPages} 页
                            {#if continueProgress.cachedPages > 0}· 缓存 {continueProgress.cachedPages} 页{/if}
                          {/if}
                        {:else}
                          正在准备对齐译文…
                        {/if}
                      </span>
                      <button
                        type="button"
                        class="inline-trans-btn is-warn"
                        onclick={handlePauseContinueAligned}
                      >
                        <Icon name="pause" size={12} />
                        <span>暂停</span>
                      </button>
                    </div>
                    <div class="continue-track">
                      <div class="continue-fill" style="width: {pct}%"></div>
                    </div>
                  </div>
                {:else if continueError}
                  <div class="aligned-inline-alert is-error" role="alert">
                    <span>{continueError}</span>
                    <div class="inline-alert-btns">
                      <button type="button" class="inline-alert-btn" onclick={() => onGoSettings('ai')}>
                        前往设置
                      </button>
                      <button type="button" class="inline-alert-close" aria-label="关闭提示" onclick={() => (continueError = '')}>
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                  </div>
                {:else if alignedPendingOrErrorCount > 0}
                  <div class="inline-trans-status">
                    <div class="inline-trans-status-head">
                      <span>对齐译文已完成 {alignedDoneCount}/{alignedPages.length} 页</span>
                      <button
                        type="button"
                        class="inline-trans-btn"
                        disabled={retranslatingPage !== null}
                        onclick={() => void handleContinueAligned()}
                      >
                        继续补译剩余 {alignedPendingOrErrorCount} 页
                      </button>
                    </div>
                  </div>
                {/if}
              {/if}

              <!-- Keep native <article> landmark semantics for headings/paragraphs while enabling keyboard word navigation -->
              <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
              <article
                bind:this={articleEl}
                class="reader-article"
                class:is-kb-focused={kbFocused}
                class:is-focusing={readingFocus !== null}
                class:is-soft-focus={readingFocus?.soft}
                tabindex="0"
                aria-label={article.title ? `正文：${article.title}` : '文章正文'}
                onpointerdown={(e) => {
                  if ((e.target as HTMLElement | null)?.closest('[data-aligned-trans]')) return;
                  pointerPressedArticle = true;
                  pointerSelecting = true;
                  kbFocused = false;
                  kbCursor = null;
                  setHighlight('lo-kb-word', []);
                }}
                onpointerover={handleBlockPointerOver}
                onpointerleave={() => (hoverBlockIndex = null)}
                onfocus={handleArticleFocus}
                onblur={handleArticleBlur}
                onkeydown={handleArticleKeyDown}
                onclick={handleArticleClick}
              >
                {#each article.blocks as block, idx}
                  {@const blockFormula = block.type !== 'pre' && hasFormulaText(block.text)}
                  {#if block.type === 'h1'}
                    <h1 class="reader-block block-h1" class:has-formula={blockFormula} class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{@render readerBlockText(block.text, blockFormula, true)}</h1>
                  {:else if block.type === 'h2'}
                    <h2 class="reader-block block-h2" class:has-formula={blockFormula} class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{@render readerBlockText(block.text, blockFormula, true)}</h2>
                  {:else if block.type === 'h3'}
                    <h3 class="reader-block block-h3" class:has-formula={blockFormula} class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{@render readerBlockText(block.text, blockFormula, true)}</h3>
                  {:else if block.type === 'quote'}
                    <blockquote class="reader-block block-quote" class:has-formula={blockFormula} class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{@render readerBlockText(block.text, blockFormula, false)}</blockquote>
                  {:else if block.type === 'pre'}
                    <pre class="reader-block block-pre" class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{block.text}</pre>
                  {:else if block.type === 'li'}
                    <ul class="block-list"><li class="reader-block block-li" class:has-formula={blockFormula} class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{@render readerBlockText(block.text, blockFormula, true)}</li></ul>
                  {:else if blockFormula}
                    <div
                      class="reader-block block-p has-formula"
                      class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)}
                      data-block-index={idx}
                    >{@render readerBlockText(block.text, true, false)}</div>
                  {:else}
                    <p
                      class="reader-block block-p"
                      class:is-dropcap={dropcapAllowed && idx === firstParagraphIndex}
                      class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)}
                      data-block-index={idx}
                    >{block.text}</p>
                  {/if}
                  {#if inlineTranslationOn && inlineTranslationByBlock[idx]}
                    <div class="inline-translation" data-aligned-trans>
                      <SafeMarkdown source={inlineTranslationByBlock[idx] ?? ''} />
                    </div>
                  {/if}
                {/each}
              </article>
            </div>
          {/if}

          {#if !focusMode && showExercises}
          {#if LoadedExercisesSection}
            <LoadedExercisesSection
              {article}
              {onGoSettings}
              onLookupWord={handleExerciseLookupWord}
              onBeforeSpeak={stopReading}
            />
          {:else}
            <section id="reader-exercises" class="exercises-placeholder" aria-label="文章练习">
              <span>正在加载练习模块…</span>
            </section>
          {/if}
          {/if}

          {#if !focusMode && exercisesAvailable && viewMode === 'pdf' && pdfExercisesOpen}
            <div
              class="pdf-exercises-overlay"
              role="dialog"
              aria-modal="true"
              aria-label="文章练习"
              tabindex="-1"
              onclick={(e) => {
                if (e.target === e.currentTarget) pdfExercisesOpen = false;
              }}
              onkeydown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  pdfExercisesOpen = false;
                }
              }}
            >
              <div class="pdf-exercises-sheet">
                <div class="pdf-exercises-head">
                  <span class="pdf-exercises-kicker">基于本文提取的英文正文出题</span>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost pdf-exercises-close"
                    aria-label="关闭文章练习"
                    onclick={() => {
                      pdfExercisesOpen = false;
                    }}
                  >
                    <Icon name="close" size={15} />
                    <span>关闭</span>
                  </button>
                </div>
                <div class="pdf-exercises-body">
                  {#if LoadedExercisesSection}
                    <LoadedExercisesSection
                      {article}
                      {onGoSettings}
                      onLookupWord={handleExerciseLookupWord}
                      onBeforeSpeak={stopReading}
                    />
                  {:else}
                    <section id="reader-exercises" class="exercises-placeholder" aria-label="文章练习">
                      <span>正在加载练习模块…</span>
                    </section>
                  {/if}
                </div>
              </div>
            </div>
          {/if}
        </div>

        {#if !focusMode && bilingualOn && bilingualMounted && LoadedBilingualPane && viewMode !== 'markdown' && viewMode !== 'aligned' && viewMode !== 'html'}
          <ResizeHandle
            orientation="vertical"
            label="调整双语栏宽度"
            onDelta={resizeBilingual}
            onDragStart={() => beginResize('bilingual')}
            onDragCancel={cancelResize}
            onDragEnd={finishResize}
            onReset={resetBilingualToHalf}
          />
          <aside
            class="pane pane-bilingual"
            class:is-stacked={isNarrow}
            bind:this={bilingualPaneEl}
            style="--bilingual-width: {Math.round(bilingualRatio * 100)}%;"
            aria-label="实时中英文对照"
            data-tour="reader-bilingual-pane"
            data-hover-index={hoverBlockIndex ?? ''}
            onpointerover={handleBlockPointerOver}
            onpointerleave={() => (hoverBlockIndex = null)}
          >
            <LoadedBilingualPane
              articleId={article.id}
              spaceId={article.spaceId}
              mode={viewMode === 'pdf' ? 'page' : 'blocks'}
              page={currentPage}
              {pages}
              blocks={viewMode === 'pdf' ? currentPageBlocks : bilingualBlocks}
              {visibleIndices}
              direction={bilingualDirection}
              autoPrefetch={true}
              onDirectionChange={(d: BilingualDirection) => (bilingualDirection = d)}
              {onGoSettings}
              onRequestAlignedCopy={() => {
                bilingualOn = false;
                void toggleAlignedTranslation();
              }}
              onRequestAlignedCopyModal={() => {
                bilingualOn = false;
                alignedModalOpen = true;
              }}
            />
          </aside>
        {/if}
      </div>
    </div>

    {#if glassSide && pendingWidth != null}
      <div aria-hidden="true" class="drag-glass" class:chat-glass={glassSide === 'chat'}
        style:--preview={pendingWidth + 'px'}></div>
    {/if}
    {#if !focusMode && !isNarrow && browserOpen && browserSide === 'right'}
      <ResizeHandle
        orientation="vertical"
        label="调整学习浏览器宽度"
        onDelta={resizeBrowser}
        onDragStart={() => beginResize('browser')}
        onDragCancel={cancelResize}
        onDragEnd={finishResize}
        onReset={resetBrowserToHalf}
      />
      <aside class="pane pane-browser is-right" style="width: {browserWidth}px;" aria-label="学习浏览器" data-tour="reader-browser-pane">
        <div class="pane-head pane-browser-head">
          <span class="pane-title">学习浏览器</span>
          <div class="pane-head-actions">
            <button type="button" class="pane-tool" aria-label="左右交换学习浏览器位置" title="换到左侧" data-tour="reader-browser-swap" onclick={swapBrowserSide}>
              ⇄
            </button>
            <button type="button" class="pane-close" aria-label="关闭学习浏览器" onclick={() => setBrowserOpen(false)}>
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>
        <div class="pane-browser-body">
          {#if LoadedBrowserSurface}
            <LoadedBrowserSurface
              surface="pane"
              initialUrl={browserLastUrl}
              visible={browserWebVisible}
              onUrlChange={onBrowserUrlChange}
            />
          {:else}
            <div class="pane-empty">正在加载学习浏览器…</div>
          {/if}
        </div>
      </aside>
    {/if}
    {#if !isNarrow && rightOpen}
      <ResizeHandle
        orientation="vertical"
        label="调整问答栏宽度"
        onDelta={resizeRight}
        onDragStart={() => beginResize('right')}
        onDragCancel={cancelResize}
        onDragEnd={finishResize}
        onReset={resetRightToHalf}
      />
      <aside class="pane pane-right" style="width: {rightWidth}px;" aria-label="边读边问" data-tour="reader-chat-panel">
        {#if LoadedChatPanel}
          <LoadedChatPanel
            articleId={article.id}
            spaceId={article.spaceId}
            initialSessionId={chatSessionId}
            currentPage={currentPage}
            selection={toolbarOpen ? toolbarText : undefined}
            {materialSelection}
            onClearMaterialSelection={clearMaterialSelection}
            {recallRequest}
            onRecallRequestHandled={() => (recallRequest = null)}
            onJumpToPage={(p: number) => goToPage(p)}
            onJumpToBlock={jumpToBlock}
            onClose={() => setRightOpen(false)}
            onSplitChange={handleChatSplitChange}
            {onGoSettings}
          />
        {:else}
          <div class="pane-empty">正在加载问答面板…</div>
        {/if}
      </aside>
    {/if}
    </div>

    {#if isNarrow && mobileDrawer !== 'none'}
      <div class="drawer-backdrop" role="presentation" onclick={() => (mobileDrawer = 'none')}></div>
      <aside
        class="pane pane-drawer"
        class:is-chat={mobileDrawer === 'chat'}
        class:is-browser={mobileDrawer === 'browser'}
        aria-label={mobileDrawer === 'chat' ? '边读边问' : mobileDrawer === 'browser' ? '学习浏览器' : '页码与章节导航'}
        data-tour={mobileDrawer === 'chat' ? 'reader-chat-panel' : mobileDrawer === 'browser' ? 'reader-browser-pane' : 'reader-nav-panel'}
      >
        {#if mobileDrawer === 'nav' || mobileDrawer === 'browser'}
        <div class="pane-head">
          <span class="pane-title">{mobileDrawer === 'browser' ? '学习浏览器' : '导航'}</span>
          <button type="button" class="pane-close" aria-label="关闭面板" onclick={() => (mobileDrawer = 'none')}>
            <Icon name="close" size={14} />
          </button>
        </div>
        {/if}
        <div class="pane-body">
          {#if mobileDrawer === 'browser'}
            <div class="pane-browser-body">
              {#if LoadedBrowserSurface}
                <LoadedBrowserSurface
                  surface="pane"
                  initialUrl={browserLastUrl}
                  visible={mobileDrawer === 'browser'}
                  onUrlChange={onBrowserUrlChange}
                />
              {:else}
                <div class="pane-empty">正在加载学习浏览器…</div>
              {/if}
            </div>
          {:else if mobileDrawer === 'chat'}
            {#if LoadedChatPanel}
              <LoadedChatPanel
                articleId={article.id}
                spaceId={article.spaceId}
                initialSessionId={chatSessionId}
                currentPage={currentPage}
                selection={toolbarOpen ? toolbarText : undefined}
                {materialSelection}
                onClearMaterialSelection={clearMaterialSelection}
                {recallRequest}
                onRecallRequestHandled={() => (recallRequest = null)}
                onJumpToPage={(p: number) => {
                  goToPage(p);
                  mobileDrawer = 'none';
                }}
                onJumpToBlock={(i: number) => {
                  jumpToBlock(i);
                  mobileDrawer = 'none';
                }}
                onClose={() => (mobileDrawer = 'none')}
                onSplitChange={handleChatSplitChange}
                onGoSettings={(focus) => {
                  mobileDrawer = 'none';
                  onGoSettings(focus);
                }}
              />
            {:else}
              <div class="pane-empty">正在加载问答面板…</div>
            {/if}
          {:else if viewMode === 'aligned' && isAlignedCopy && alignedPages.length > 0}
            <ul class="nav-list" data-tour="reader-nav-list">
              {#each alignedPages as rec (rec.page)}
                <li>
                  <button
                    type="button"
                    class="nav-item"
                    class:is-active={rec.page === currentPage}
                    onclick={() => {
                      goToPage(rec.page);
                      mobileDrawer = 'none';
                    }}
                  >
                    <span class="nav-page-row">
                      <span class="nav-page">第 {rec.page} 页</span>
                      <span class="nav-status-dot is-{rec.status}"></span>
                      {#if rec.carriedFromNext}
                        <span class="nav-stitch-tag">跨页续句</span>
                      {/if}
                    </span>
                    <span class="nav-text">
                      {(rec.translatedText || rec.originalText || '（空白页）').slice(0, 40)}
                    </span>
                  </button>
                </li>
              {/each}
            </ul>
          {:else if pageCount > 1}
            <ul class="nav-list" data-tour="reader-nav-list">
              {#each pages as p (p.page)}
                <li>
                  <button
                    type="button"
                    class="nav-item"
                    class:is-active={p.page === currentPage}
                    onclick={() => {
                      goToPage(p.page);
                      mobileDrawer = 'none';
                    }}
                  >
                    <span class="nav-page">第 {p.page} 页</span>
                    <span class="nav-text">{(p.blocks?.[0]?.text ?? p.text).slice(0, 40)}</span>
                  </button>
                </li>
              {/each}
            </ul>
          {:else}
            <ul class="nav-list" data-tour="reader-nav-list">
              {#each navItems as item (item.index)}
                <li>
                  <button
                    type="button"
                    class="nav-item level-{item.level}"
                    onclick={() => {
                      jumpToBlock(item.index);
                      mobileDrawer = 'none';
                    }}
                  >
                    <span class="nav-text">{item.label}</span>
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </aside>
    {/if}

    {#if !focusMode && showPageBar && effectivePageCount > 1}
      <FloatingPageBar
        page={currentPage}
        pageCount={effectivePageCount}
        onPageChange={(p) => goToPage(p)}
        storageKey="lo.floatingPageBar"
        sleeping={chromeDormant && !focusMode}
        onWake={wakeChrome}
      />
    {/if}

    {#if viewMode !== 'pdf'}
      <GlassScrollThumb
        bottom={isNarrow ? 60 : 0}
        right={!isNarrow && rightOpen ? rightWidth + 8 : 6}
      />
    {/if}

    {#if !focusMode}
    <div
      class="reader-dock"
      role="group"
      aria-label="阅读工具"
      onpointerenter={() => {
        chromeHover = true;
        wakeChrome();
      }}
      onpointerleave={() => {
        chromeHover = false;
      }}
    >
      {#if floatingFolded}
        {#if ttsState === 'idle'}
          <button class="type-btn" aria-label="展开阅读工具" title="展开阅读工具" onclick={() => foldDock(false)} use:liquid={BALL_GLASS}>•••</button>
        {:else}
          <button class="type-btn" title="点击暂停或继续，右键展开工具" aria-label={ttsState === 'loading' ? '正在合成语音，点击取消' : ttsState === 'playing' ? '暂停朗读' : '继续朗读'} use:liquid={BALL_GLASS}
            onclick={togglePlayPause} oncontextmenu={(e) => {e.preventDefault(); foldDock(false);}}>
            {#if ttsState === 'loading'}
              <span class="tts-spinner" aria-hidden="true"></span>
            {:else}
              <Icon name={ttsState === 'playing' ? 'pause' : 'play'} size={18}/>
            {/if}
          </button>
          <button class="unfold" aria-label="展开阅读工具" onclick={() => foldDock(false)}>＋</button>
        {/if}
      {:else}
      <div class="dock-pill" use:liquid={{ bezel: 16, refraction: 22, blur: 2 }}>
        {#if !courseMode && hasTts}
          <StateButton
            class="dock-tts"
            mode={ttsState === 'loading' ? 'loading' : ttsState === 'playing' ? 'active' : ttsState === 'paused' ? 'paused' : 'idle'}
            icon={ttsState === 'playing' ? 'pause' : ttsState === 'loading' ? 'volume' : 'play'}
            size={30}
            label={ttsState === 'loading' ? '合成中' : ttsState === 'playing' ? '暂停' : ttsState === 'paused' ? '继续' : '朗读'}
            ariaLabel={ttsState === 'loading'
              ? '正在合成语音，点击取消'
              : ttsState === 'playing'
                ? '暂停朗读 (Space)'
                : ttsState === 'paused'
                  ? '继续朗读 (Space)'
                  : '朗读文章 (Space)'}
            onclick={togglePlayPause}
          />
          {#if ttsState !== 'idle'}
            <button
              type="button"
              class="dock-btn dock-rate"
              aria-label={`朗读语速 ${ttsRate} 倍，点击切换`}
              title="切换朗读语速"
              onclick={cycleRate}
            >
              {ttsRate}×
            </button>
            <button
              type="button"
              class="dock-btn dock-icon-only"
              aria-label="停止朗读"
              title="停止朗读"
              onclick={stopReading}
            >
              <Icon name="stop" size={14} />
            </button>
          {/if}
          <span class="dock-sep" aria-hidden="true"></span>
        {/if}

        {#if !courseMode && onOpenEnglishPractice && articlePracticeText}
          <button
            type="button"
            class="dock-btn"
            data-tour="reader-practice"
            aria-haspopup="menu"
            aria-expanded={practiceMenu?.scope === 'article'}
            aria-label="用这篇练"
            title="用这篇练：翻译 / 精听 / 跟读 / 写作"
            onclick={handleArticlePractice}
          >
            <Icon name="pen" size={15} />
            <span class="dock-label">用这篇练</span>
          </button>
        {/if}

        <button
          type="button"
          class="dock-btn"
          data-tour="reader-focus"
          class:is-on={focusMode}
          aria-pressed={focusMode}
          aria-label="专注模式，按 Esc 退出"
          title="专注模式，隐藏全部浮动控件（J / K 换段）"
          onclick={toggleFocusMode}
        >
          <!-- Drawn here rather than in Icon.svelte, which ships in the first-load bundle. -->
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
            <path d="M8 10h8M8 14h5" />
          </svg>
          <span class="dock-label">专注</span>
        </button>

        {#if exercisesAvailable}
        <button
          type="button"
          class="dock-btn"
          class:is-on={viewMode === 'pdf' && pdfExercisesOpen}
          aria-pressed={viewMode === 'pdf' ? pdfExercisesOpen : undefined}
          aria-label={viewMode === 'pdf' ? '打开或关闭文章练习' : '跳转到文章练习'}
          title={viewMode === 'pdf' ? '打开或关闭文章练习' : '跳转到文章练习'}
          onclick={() => void scrollToExercises()}
        >
          <Icon name="sparkles" size={16} />
          <span class="dock-label">出题</span>
        </button>
        {/if}

        <button type="button" class="dock-fold" aria-label="收起阅读工具" title="收起阅读工具" onclick={() => foldDock(true)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6" /></svg>
        </button>
      </div>

      <div class="type-settings">
        <button
          type="button"
          class="type-btn"
          class:is-open={typePanelOpen}
          aria-expanded={typePanelOpen}
          aria-controls="reader-type-panel"
          aria-label="字号与字体"
          title="字号与字体"
          onclick={() => (typePanelOpen = !typePanelOpen)}
          use:liquid={BALL_GLASS}
        >
          <span class="type-aa" aria-hidden="true">Aa</span>
        </button>

        {#if typePanelOpen}
          <div id="reader-type-panel" class="type-panel" role="group" aria-label="字号与字体">
            <div class="type-row">
              <div class="type-row-head">
                <span class="type-row-label">字号</span>
                <span class="stepper-value" aria-hidden="true">
                  <span class="stepper-num" bind:this={stepperNumEl}>{fontSize}</span>
                </span>
              </div>
              <GlassSlider
                label="字号"
                min={MIN_FONT_SIZE}
                max={MAX_FONT_SIZE}
                step={1}
                bind:value={() => fontSize, setFontSize}
              />
            </div>
            <div class="type-row">
              <div class="type-row-head">
                <span class="type-row-label">行距</span>
                <span class="stepper-value" aria-hidden="true">{lineHeight.toFixed(2)}</span>
              </div>
              <GlassSlider
                label="行距"
                min={MIN_LINE_HEIGHT}
                max={MAX_LINE_HEIGHT}
                step={0.05}
                bind:value={() => lineHeight, setLineHeight}
              />
            </div>

            {#if !courseMode && hasTts}
              <div class="type-row">
                <div class="type-row-head">
                  <span class="type-row-label">朗读语速</span>
                  <span class="stepper-value" aria-hidden="true">{ttsRate}×</span>
                </div>
                <div class="rate-options" role="group" aria-label="朗读语速">
                  {#each RATES as r}
                    <button
                      type="button"
                      class="rate-option"
                      class:is-active={ttsRate === r}
                      aria-pressed={ttsRate === r}
                      onclick={() => changeRate(r)}
                    >
                      {r}×
                    </button>
                  {/each}
                </div>
              </div>
            {/if}

            <div class="type-fonts" role="group" aria-label="正文字体">
              {#each FONT_FAMILIES as f (f.id)}
                <button
                  type="button"
                  class="font-option"
                  class:is-active={fontFamily === f.id}
                  aria-pressed={fontFamily === f.id}
                  onclick={() => setFontFamily(f.id)}
                >
                  <span class="font-aa ff-{f.id}" aria-hidden="true">Aa</span>
                  <span class="font-name">{f.label}</span>
                  <span class="font-hint">{f.hint}</span>
                  {#if fontFamily === f.id}
                    <Icon name="check" size={14} />
                  {/if}
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
      {/if}
    </div>
    {/if}

    {#if showTtsPackPrompt}
      <div class="tts-pack-prompt" role="note">
        <span class="tts-prompt-text">当前使用系统语音，下载离线英语语音包后发音更清晰</span>
        <span class="tts-prompt-sep" aria-hidden="true">·</span>
        <a class="tts-prompt-link" href="#/settings?tab=reading">选择语音</a>
        <button
          type="button"
          class="tts-prompt-close"
          aria-label="关闭语音提示"
          title="不再提示"
          onclick={closeTtsPackPrompt}
        >×</button>
      </div>
    {/if}
  {/if}
</div>

{#if article}
  <AlignedCopyModal
    open={alignedModalOpen}
    articleId={article.id}
    articleTitle={article.title}
    spaceId={article.spaceId}
    defaultDirection={bilingualDirection}
    onClose={() => (alignedModalOpen = false)}
    onOpenCopy={handleOpenAlignedCopy}
    {onGoSettings}
  />
{/if}

{#if toolbarOpen && toolbarRect && article && LoadedSelectionToolbar}
  <LoadedSelectionToolbar
    anchorRect={toolbarRect}
    copied={toolbarCopied}
    onAsk={handleToolbarAsk}
    onCancel={cancelSelection}
    onTranslate={courseMode ? undefined : handleToolbarTranslate}
    onSpeak={courseMode ? undefined : handleToolbarSpeak}
    onPractice={!courseMode && onOpenEnglishPractice ? handleToolbarPractice : undefined}
    onRecall={handleRecallFromSelection}
    onCopy={handleToolbarCopy}
    articleId={article.id}
    articleTitle={article.title}
    spaceId={article.spaceId}
    page={selectionPage ?? undefined}
    blockIndex={selectionBlockIndex ?? undefined}
    {knowledgePoints}
    onCaptured={() => {
      iceCue('read_06');
      closeToolbar();
      window.getSelection()?.removeAllRanges();
    }}
  />
{/if}

{#if practiceMenu && article && onOpenEnglishPractice}
  <div class="practice-menu" role="menu" aria-label={practiceMenu.scope === 'article' ? '用这篇练' : '用选段练'} style={practiceMenuStyle()}>
    <span class="practice-menu-title">{practiceMenu.scope === 'article' ? '用这篇练' : '这段怎么练'}</span>
    {#each PRACTICE_MODES as option (option.mode)}
      <button
        type="button"
        role="menuitem"
        class="practice-mode-btn"
        onclick={() => launchEnglishPractice(option.mode)}
      >
        <Icon name={option.icon} size={15} />
        <span class="practice-mode-text">
          <span class="practice-mode-label">{option.label}</span>
          <span class="practice-mode-hint">{option.hint}</span>
        </span>
      </button>
    {/each}
    <button type="button" class="practice-menu-cancel" onclick={() => (practiceMenu = null)}>取消</button>
  </div>
{/if}

{#if translationOpen && article}
  {#if LoadedTranslationCard}
    <LoadedTranslationCard
      sourceText={translationSource}
      anchorRect={translationRect}
      originRect={translationOrigin}
      prefer={translationPrefer}
      onBack={handleTranslationBack}
      loading={translationLoading}
      result={translationResult}
      errorMessage={translationError}
      errorCode={translationErrorCode}
      onRetry={() => void runTranslation(translationSource, translationContext)}
      onClose={closeTranslation}
      onGoSettingsAi={() => {
        closeTranslation();
        onGoSettings('ai');
      }}
    />
  {:else}
    {@const mobileSheet = typeof window !== 'undefined' && window.innerWidth < 720}
    <div
      class="card-skeleton"
      class:is-mobile={mobileSheet}
      class:is-desktop={!mobileSheet}
      data-tab="译文"
      style={skeletonPopoverStyle(translationRect, 420)}
      role="status"
      aria-label="正在加载译文卡片"
    >
      <div class="skel-head">
        {#if mobileSheet}<span class="skel-tag">译文</span>{/if}
        <span class="skel-muted">正在加载…</span>
      </div>
      <span class="skel-line w-100"></span>
      <span class="skel-line w-85"></span>
      <span class="skel-line w-60"></span>
    </div>
  {/if}
{/if}

{#if cardOpen && article}
  {#if LoadedWordCard}
    <LoadedWordCard
      query={activeQuery}
      result={activeResult}
      loading={lookupLoading}
      anchorRect={activeRect}
      sentence={activeSentence}
      articleId={article.id}
      articleTitle={article.title}
      saved={activeSaved}
      onSavedChange={(val) => {
        activeSaved = val;
        void refreshSavedHighlights();
      }}
      onClose={() => closeCard(true)}
      onGoSettings={() => {
        closeCard(false);
        onGoSettings('ai');
      }}
    />
  {:else}
    {@const mobileSheet = typeof window !== 'undefined' && window.innerWidth < 720}
    <div
      class="card-skeleton"
      class:is-mobile={mobileSheet}
      class:is-desktop={!mobileSheet}
      data-tab="词条"
      style={skeletonPopoverStyle(activeRect, 350)}
      role="status"
      aria-label="正在加载释义卡片"
    >
      <div class="skel-head">
        {#if mobileSheet}<span class="skel-tag">词条</span>{/if}
        <span class="skel-hw">{activeQuery}</span>
      </div>
      <span class="skel-line w-100"></span>
      <span class="skel-line w-75"></span>
    </div>
  {/if}
{/if}

<style>
  .reader-page {
    --reader-topbar-h: 0px;
    --reader-top: calc(var(--titlebar-h, 0px) + var(--reader-topbar-h));
    --reader-room: calc(100dvh - var(--reader-top));
    min-height: calc(100dvh - var(--titlebar-h, 0px));
    background: var(--paper);
    color: var(--ink);
  }

  .reader-page[data-paper-tone='sepia'] {
    --paper: #f5efe2;
    --card: #f8f3e7;
    --paper-2: #efe7d5;
    --ink: #2c2419;
    --ink-2: #4f4333;
    --ink-3: #776954;
    --rule: #dfd3bc;
    --rule-strong: #c9b999;
    --green-wash: #e9e0cd;
    background: #f5efe2;
    color: #2c2419;
  }

  .reader-page[data-paper-tone='night'] {
    --paper: #0d1218;
    --card: #141b24;
    --paper-2: #10161e;
    --ink: #dce5f0;
    --ink-2: #b6c3d3;
    --ink-3: #8595a8;
    --rule: #263140;
    --rule-strong: #39485c;
    --green-wash: color-mix(in srgb, #2c7a66 28%, #0d1218);
    --accent: #7dd3fc;
    background: #0d1218;
    color: #dce5f0;
  }

  /* ---- R2 三栏工作台 ---- */
  .workbench {
    display: flex;
    align-items: stretch;
    gap: 0;
    min-height: var(--reader-room);
  }

  .pane-center {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* With a study side pane open, the reading surface runs edge to edge up to the divider instead of
     floating as a rounded card with a wide blank gutter. */
  .pane-center.has-side-pane {
    background: var(--card);
  }

  .pane-center.has-side-pane .reader-column:not(.is-pdf-view) {
    max-width: none;
    margin: 0;
    padding-left: 0;
    padding-right: 0;
  }

  .pane-center.has-side-pane .reader-paper {
    border-radius: 0;
    border-left: 0;
    border-right: 0;
    box-shadow: none;
    padding-left: max(56px, calc((100% - 760px) / 2));
    padding-right: max(56px, calc((100% - 760px) / 2));
  }

  .workbench :global(.resize-handle.is-vertical) {
    background: var(--card);
  }

  .pane {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: var(--reader-room);
    position: sticky;
    top: var(--reader-top);
    background: var(--card);
    border-right: 1px solid var(--rule);
  }

  .pane-right {
    max-width:max(280px, calc(100% - var(--dock-left) - 320px));
    border-right: none;
    border-left: 1px solid var(--rule);
  }

  .pane-browser {
    max-width: max(280px, calc(100% - var(--dock-left) - 320px));
    overflow: hidden;
  }

  .pane-browser.is-left {
    border-right: 1px solid var(--rule);
    border-left: none;
  }

  .pane-browser.is-right {
    border-right: none;
    border-left: 1px solid var(--rule);
  }

  .pane-browser-head {
    padding: 6px 8px 6px 12px;
  }

  .pane-head-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .pane-tool {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--ink-3);
    font-size: 13px;
    line-height: 1;
  }

  .pane-tool:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .pane-browser-body {
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
    display: flex;
    overflow: hidden;
  }

  .pane-browser-body :global(.sb-surface) {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    height: 100%;
  }

  .pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 40px;
    padding: 0 10px;
    box-sizing: border-box;
    flex-shrink: 0;
    background: var(--card);
    border-bottom: 1px solid var(--rule);
  }

  /* 边读边问栏头与浏览器、阅读栏头统一为 40px 单行，窄栏里保留关键信息与操作。 */
  .pane-right :global(.chat-head) {
    height: 40px;
    padding: 0 8px 0 10px;
    box-sizing: border-box;
    flex-wrap: nowrap;
  }

  .pane-right :global(.chat-title-wrap) {
    flex-wrap: nowrap;
    align-items: center;
    height: 100%;
    gap: 5px;
    overflow: hidden;
  }

  .pane-right :global(.chat-title) { white-space: nowrap; }
  .pane-right :global(.chat-title-icon) { flex-shrink: 0; }
  .pane-right :global(.reading-pill) { display: none; }
  .pane-right :global(.memory-pill) {
    width: 24px;
    height: 24px;
    padding: 0;
    justify-content: center;
    flex-shrink: 0;
  }
  .pane-right :global(.memory-pill span) { display: none; }
  .pane-right :global(.recall-entry) { flex-shrink: 0; }
  .pane-right :global(.chat-head > .icon-btn) { flex-shrink: 0; }

  .pane-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .pane-close {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--ink-3);
  }

  .pane-close:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .pane-body {
    flex: 1 1 auto;
    overflow-y: auto;
    padding: 8px;
  }

  .pane-empty {
    padding: 24px 16px;
    font-size: 13px;
    color: var(--ink-3);
  }

  .nav-jump {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 4px 10px;
  }

  .nav-jump input {
    flex: 1 1 auto;
    min-width: 0;
    height: 30px;
    padding: 0 8px;
    border-radius: 7px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-size: 13px;
  }

  .nav-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .nav-item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    padding: 7px 9px;
    border-radius: 8px;
    text-align: left;
    color: var(--ink-2);
    font-size: 13px;
  }

  .nav-item:hover,
  .nav-item.is-active {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .nav-item.level-1 {
    font-weight: 600;
  }

  .nav-item.level-2 {
    padding-left: 18px;
  }

  .nav-item.level-3 {
    padding-left: 28px;
    font-size: 12.5px;
  }

  .nav-page {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .nav-text {
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .reader-main {
    min-width: 0;
  }

  .reader-column {
    flex: 1 1 auto;
    min-width: 0;
    max-width: var(--content-document);
    margin: 0 auto;
    padding: 40px 24px 24px;
  }

  .reader-column.is-split {
    display: flex;
    align-items: flex-start;
    max-width: none;
  }

  .reader-column.is-aligned-view {
    max-width: none;
    padding: 20px 24px 28px;
  }

  .reader-column.is-pdf-view {
    max-width: none;
    width: 100%;
    padding: 6px 8px 8px 4px;
  }

  .reader-column.is-pdf-view .pdf-stage {
    height: calc(var(--reader-room) - 14px);
  }

  .reader-column.is-split .reader-main {
    flex: 1 1 0;
    min-width: 0;
  }

  /* ---- 逐页对齐译本专属双栏视图 ---- */
  .aligned-top-badge {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    border-radius: 99px;
    background: var(--green-wash);
    border: 1px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    color: var(--green-800);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .tools-section {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding-top: 8px;
    border-top: 1px solid var(--rule);
  }

  .tools-section-label {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .tools-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 34px;
    padding: 0 12px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-size: 12.5px;
    font-weight: 600;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .tools-action-btn.is-accent {
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 45%, var(--rule));
    color: var(--brass-ink);
  }

  .tools-action-btn.is-accent:hover {
    background: var(--brass-soft);
  }

  .nav-page-row {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .nav-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ink-3);
    opacity: 0.45;
  }

  .nav-status-dot.is-done {
    background: var(--success);
    opacity: 1;
  }

  .nav-status-dot.is-error {
    background: var(--danger);
    opacity: 1;
  }

  .nav-stitch-tag {
    padding: 0 5px;
    border-radius: 99px;
    background: var(--brass-wash);
    color: var(--brass-ink);
    font-size: 10px;
    font-weight: 600;
  }

  .aligned-view-shell {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .aligned-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 14px 18px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--card);
    box-shadow: var(--shadow);
  }

  .aligned-banner-main {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .aligned-banner-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .aligned-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .aligned-pill.is-primary {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 32%, var(--rule));
    color: var(--green-800);
  }

  .aligned-doc-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(18px, 2.2vw, 22px);
    font-weight: 600;
    line-height: 1.3;
    color: var(--ink);
    word-break: break-word;
  }

  .aligned-banner-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .aligned-bar-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 11px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }

  .aligned-bar-btn:hover {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  /* ---- 非 PDF 逐段同行 Grid 对齐画纸 ---- */
  .aligned-pair-sheet {
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--card);
    box-shadow: var(--page-shadow);
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .aligned-pair-head {
    position: sticky;
    top: var(--reader-top);
    z-index: 8;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, var(--aligned-trans-fr, 1fr));
    gap: 28px;
    align-items: center;
    padding: 12px 24px;
    border-bottom: 1px solid var(--rule);
    border-radius: 12px 12px 0 0;
    background: color-mix(in srgb, var(--card) 94%, var(--paper-2));
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }

  .aligned-pair-head.is-stacked {
    grid-template-columns: 1fr;
    gap: 10px;
    padding: 12px 16px;
  }

  .aligned-pair-head-orig {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .aligned-pair-head-trans {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .aligned-pair-body {
    padding: 18px 20px 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .aligned-pair-article {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .aligned-pair-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, var(--aligned-trans-fr, 1fr));
    gap: 28px;
    padding: 14px 12px;
    border-bottom: 1px dashed color-mix(in srgb, var(--rule) 55%, transparent);
    border-radius: 10px;
    align-items: start;
    transition: background-color 140ms ease;
  }

  .aligned-pair-row:last-of-type {
    border-bottom: none;
  }

  .aligned-pair-row:hover {
    background: color-mix(in srgb, var(--primary-wash) 45%, transparent);
  }

  .aligned-pair-row.is-stacked {
    grid-template-columns: 1fr;
    gap: 8px;
    padding: 12px 8px;
  }

  .aligned-pair-row.is-heading {
    padding-top: 18px;
    padding-bottom: 12px;
    border-bottom-style: solid;
    border-bottom-color: color-mix(in srgb, var(--rule) 75%, transparent);
  }

  .aligned-pair-orig {
    min-width: 0;
  }

  .aligned-pair-orig .aligned-orig-para {
    margin: 0 0 0.78em;
    padding: 0;
    line-height: 1.72;
  }

  .aligned-pair-orig .aligned-orig-para:last-child {
    margin-bottom: 0;
  }

  .aligned-orig-heading {
    margin: 0;
    padding: 0;
    font-size: 1.18em;
    font-weight: 600;
    line-height: 1.38;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .aligned-pair-trans {
    min-width: 0;
    font-family: var(--sans);
    font-size: calc(var(--reader-font-size, 19px) * 0.92);
    line-height: 1.78;
    color: var(--ink);
  }

  .aligned-pair-trans :global(.safe-md) {
    font-size: calc(var(--reader-font-size, 19px) * 0.92);
    line-height: 1.78;
    color: var(--ink);
  }

  .aligned-pair-trans :global(.safe-md > *:first-child) {
    margin-top: 0;
  }

  .aligned-pair-trans :global(.safe-md > *:last-child) {
    margin-bottom: 0;
  }

  .aligned-pair-trans :global(.safe-md .md-p) {
    margin: 0 0 0.78em;
  }

  .aligned-pair-trans :global(.safe-md .md-p:last-child) {
    margin-bottom: 0;
  }

  .aligned-pair-row.is-heading .aligned-pair-trans :global(.safe-md) {
    font-weight: 600;
    line-height: 1.42;
  }

  .aligned-pair-row.is-heading .aligned-pair-trans :global(.md-h1),
  .aligned-pair-row.is-heading .aligned-pair-trans :global(.md-h2),
  .aligned-pair-row.is-heading .aligned-pair-trans :global(.md-h3),
  .aligned-pair-row.is-heading .aligned-pair-trans :global(.md-h4) {
    margin: 0;
    padding-bottom: 0;
    border-bottom: none;
    font-size: 1.14em;
    line-height: 1.38;
  }

  .aligned-pair-dash {
    color: var(--ink-3);
    opacity: 0.5;
    user-select: none;
  }

  .aligned-pair-streaming {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--ink-3);
  }

  .aligned-pair-stream-banner {
    padding: 10px 14px;
    border-radius: 9px;
    border: 1px solid color-mix(in srgb, var(--green-700) 25%, var(--rule));
    background: var(--green-wash);
  }

  .aligned-pair-stream-foot {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px 2px;
    font-size: 12.5px;
    color: var(--green-800);
  }

  .aligned-split {
    display: flex;
    align-items: flex-start;
    gap: 0;
    min-width: 0;
  }

  .aligned-split.is-stacked {
    flex-direction: column;
    gap: 14px;
  }

  .aligned-col {
    min-width: 0;
  }

  .aligned-col-source {
    flex: 1 1 0;
  }

  .aligned-split .aligned-col-source .pdf-stage {
    height: calc(var(--reader-room) - 48px);
    min-height: 0;
    overflow: hidden;
  }

  .aligned-split.is-stacked .aligned-col-source .pdf-stage {
    height: min(72dvh, calc(var(--reader-room) - 48px));
  }

  .aligned-split.is-stacked .aligned-col-source,
  .aligned-split.is-stacked .aligned-col-trans {
    flex: 1 1 auto;
    width: 100%;
    max-width: none;
  }

  .aligned-orig-paper {
    padding: 26px 32px;
  }

  .aligned-col-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-bottom: 12px;
    margin-bottom: 16px;
    border-bottom: 1px solid var(--rule);
  }

  .aligned-col-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }

  .aligned-col-hint {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .aligned-empty-note {
    font-size: 13.5px;
    color: var(--ink-3);
    text-align: center;
    padding: 32px 12px;
  }

  .aligned-col-trans {
    flex: 0 0 var(--bilingual-width, 50%);
    width: var(--bilingual-width, 50%);
    max-width: 85%;
    border-radius: 10px;
    border: var(--hairline, 1px) solid var(--rule);
    background: var(--card);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .aligned-trans-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 12px 14px;
    border-bottom: 1px solid var(--rule);
    background: color-mix(in srgb, var(--card) 94%, var(--paper-2));
  }

  .aligned-trans-title-row {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .aligned-trans-icon {
    display: inline-flex;
    color: var(--green-700);
  }

  .aligned-trans-title {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--ink);
  }

  .aligned-status-tag {
    padding: 1px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .aligned-status-tag.is-done {
    background: var(--success-wash);
    border-color: color-mix(in srgb, var(--success) 30%, var(--rule));
    color: var(--success);
  }

  .aligned-status-tag.is-running {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .aligned-status-tag.is-error {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
    color: var(--danger);
  }

  .aligned-status-tag.is-pending {
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 35%, var(--rule));
    color: var(--brass-ink);
  }

  .aligned-trans-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .aligned-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 29px;
    padding: 0 10px;
    border-radius: 7px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }

  .aligned-action-btn:hover:not(:disabled) {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .aligned-action-btn.is-primary {
    background: var(--btn-bg);
    color: var(--btn-fg);
    border-color: transparent;
  }

  .aligned-action-btn.is-primary:hover:not(:disabled) {
    background: var(--btn-hover-bg);
    color: var(--btn-fg);
  }

  .aligned-action-btn.is-warn {
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 45%, var(--rule));
    color: var(--brass-ink);
  }

  .aligned-continue-bar {
    padding: 10px 14px;
    border-bottom: 1px solid var(--rule);
    background: var(--green-wash);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .continue-bar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--green-800);
    font-variant-numeric: tabular-nums;
  }

  .continue-bar-pct {
    font-family: var(--font-mono);
  }

  .continue-track {
    height: 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--green-700) 18%, var(--card));
    overflow: hidden;
  }

  .continue-fill {
    height: 100%;
    border-radius: 99px;
    background: var(--green-700);
    transition: width 200ms ease;
  }

  .inline-trans-status {
    margin: 0 0 18px;
    padding: 9px 12px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2, var(--card));
    font-size: 12px;
    color: var(--ink-2);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .inline-trans-status-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .inline-trans-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    border-radius: 7px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .inline-trans-btn.is-warn {
    border-color: transparent;
    background: var(--brass, var(--green-700));
    color: var(--btn-fg);
  }

  .inline-trans-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .inline-translation {
    margin: -0.55em 0 1.35em;
    padding: 0.5em 0 0.5em 0.9em;
    border-left: 2px solid var(--brass, var(--green-700));
    color: var(--ink-2);
    font-size: calc(var(--reader-font-size, 19px) * 0.9);
    line-height: 1.78;
  }

  .inline-translation :global(.safe-md) {
    font-size: inherit;
    line-height: inherit;
    color: inherit;
  }

  .inline-translation :global(.safe-md p) {
    margin: 0;
  }

  .inline-translation :global(.safe-md p + p) {
    margin-top: 0.55em;
  }

  .aligned-inline-alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 14px;
    font-size: 12px;
    border-bottom: 1px solid var(--rule);
  }

  .aligned-inline-alert.is-error {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .inline-alert-btns {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .inline-alert-btn {
    padding: 2px 8px;
    border-radius: 6px;
    border: 1px solid currentColor;
    background: var(--card);
    color: inherit;
    font-size: 11.5px;
    font-weight: 600;
  }

  .inline-alert-close {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    color: inherit;
  }

  .aligned-trans-body {
    padding: 14px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .aligned-md-card {
    padding: 14px 16px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .aligned-md-card.is-pairs {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .aligned-trans-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-bottom: 12px;
    border-bottom: 1px dashed color-mix(in srgb, var(--rule) 60%, transparent);
  }

  .aligned-trans-row:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }

  .aligned-trans-row.is-heading {
    padding-top: 4px;
  }

  .aligned-trans-orig {
    margin: 0;
    font-family: var(--serif);
    font-size: calc(var(--reader-font-size, 19px) * 0.72);
    line-height: 1.5;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .aligned-col-trans .aligned-md-card :global(.safe-md) {
    font-size: calc(var(--reader-font-size, 19px) * 0.9);
    line-height: 1.78;
  }

  .aligned-stitch-capsule {
    border-radius: 9px;
    border: 1px solid var(--rule);
    overflow: hidden;
  }

  .aligned-stitch-capsule.is-absorbed {
    background: color-mix(in srgb, var(--brass-wash) 70%, var(--paper-2));
    border-color: color-mix(in srgb, var(--brass) 35%, var(--rule));
  }

  .aligned-stitch-capsule.is-carried {
    background: color-mix(in srgb, var(--green-wash) 75%, var(--paper-2));
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
  }

  .aligned-stitch-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    font-size: 12px;
    font-weight: 600;
    text-align: left;
  }

  .aligned-stitch-capsule.is-absorbed .aligned-stitch-toggle {
    color: var(--brass-ink);
  }

  .aligned-stitch-capsule.is-carried .aligned-stitch-toggle {
    color: var(--green-800);
  }

  .aligned-stitch-excerpt {
    padding: 8px 12px 10px;
    border-top: 1px dashed color-mix(in srgb, var(--rule) 80%, transparent);
    font-family: var(--serif);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    white-space: pre-wrap;
    word-break: break-word;
  }

  .aligned-placeholder {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 20px 12px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .aligned-pulse-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--green-700);
    animation: aligned-pulse 1s ease-in-out infinite;
  }

  .aligned-stream-caret {
    display: inline-block;
    width: 6px;
    height: 13px;
    margin-left: 3px;
    vertical-align: text-bottom;
    border-radius: 2px;
    background: var(--green-700);
    animation: aligned-pulse 0.8s ease-in-out infinite;
  }

  @keyframes aligned-pulse {
    0%,
    100% {
      opacity: 0.25;
    }
    50% {
      opacity: 1;
    }
  }

  .aligned-empty-card {
    padding: 24px 16px;
    border-radius: 10px;
    border: 1px dashed var(--rule);
    background: var(--paper-2);
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .aligned-empty-card.is-error {
    border-color: color-mix(in srgb, var(--danger) 35%, var(--rule));
    background: var(--danger-wash);
  }

  .aligned-empty-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .aligned-empty-desc {
    font-size: 12.5px;
    color: var(--ink-3);
    max-width: 38ch;
    line-height: 1.5;
  }

  .aligned-empty-btns {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 6px;
  }

  .aligned-trans-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    font-size: 11px;
    color: var(--ink-3);
  }

  .aligned-model-meta {
    font-family: var(--font-mono);
  }

  @media (max-width: 1079px) {
    .aligned-top-badge {
      display: none;
    }
  }

  .pane-bilingual {
    flex: 0 0 var(--bilingual-width, 50%);
    width: var(--bilingual-width, 50%);
    max-width: 85%;
    border-right: none;
    border-left: 1px solid var(--rule);
    height:auto;
    max-height: none;
    position: static;
  }

  .pane-bilingual.is-stacked {
    flex: 1 1 100%;
    width: 100%;
    max-width: none;
    border-left: none;
    border-top: 1px solid var(--rule);
  }

  .reader-block.is-hover {
    background: var(--green-wash);
    border-radius: 6px;
  }

  .pane-bilingual :global(.is-hover) {
    background: var(--green-wash);
    border-radius: 6px;
  }

  .pdf-stage {
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    overflow: hidden;
  }

  .markdown-body {
    font-family: var(--serif);
    font-size: var(--reader-font-size);
    line-height: var(--reader-line-height);
    color: var(--ink);
  }

  .markdown-body :global(.safe-md > *) {
    content-visibility: auto;
    contain-intrinsic-block-size: auto 1.8em;
  }

  .doc-source-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }

  .doc-source-hint {
    font-size: 12px;
    color: var(--ink-3);
  }

  .doc-source {
    margin: 0;
    padding: 16px 18px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 70vh;
    overflow: auto;
  }

  .topbar-tools {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    white-space: nowrap;
  }
  .tour-anchor { display: inline-flex; align-items: center; }

  .topbar-tools :global(.floating-tools-wrap),
  .topbar-tools :global(.floating-tools-trigger) {
    flex-shrink: 0;
    white-space: nowrap;
  }

  .topbar-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 32px;
    padding: 0 10px;
    border-radius: 99px;
    border: 1px solid transparent;
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    flex-shrink: 0;
    white-space: nowrap;
  }

  .topbar-btn:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  .topbar-btn.is-on {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .layout-switch {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    height: 32px;
    padding: 2px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--paper-2) 72%, transparent);
    flex-shrink: 0;
  }

  .layout-btn {
    height: 26px;
    padding: 0 8px;
    border-radius: 99px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }

  .layout-btn:hover {
    color: var(--ink);
    background: var(--paper-2);
  }

  .layout-btn.is-on {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
    font-weight: 600;
  }

  @media (max-width: 1240px) {
    .layout-btn {
      padding: 0 6px;
      font-size: 11.5px;
    }
  }

  .tools-group {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .tools-chip {
    height: 30px;
    padding: 0 12px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
  }

  .tools-chip:hover:not(:disabled) {
    color: var(--ink);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
  }

  .tools-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    color: var(--green-800);
  }

  .tools-chip:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .tools-link {
    align-self: flex-start;
    font-size: 12.5px;
    color: var(--green-800);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .drawer-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: color-mix(in srgb, var(--ink) 32%, transparent);
  }

  .pane-drawer {
    position: fixed;
    z-index: 41;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    top: auto;
    max-height: min(72dvh, var(--reader-room));
    border-right: none;
    border-top: 1px solid var(--rule);
    border-radius: 16px 16px 0 0;
    box-shadow: var(--shadow-card);
  }

  .pane-drawer.is-chat .pane-body { padding:0; min-height:0; overflow:hidden; }
  .pane-drawer.is-chat {
    max-height: min(86dvh, var(--reader-room));
  }

  .pane-drawer.is-browser {
    max-height: min(86dvh, var(--reader-room));
  }

  .pane-drawer.is-browser .pane-body {
    padding: 0;
    min-height: 0;
    overflow: hidden;
    display: flex;
  }

  /* After a reading scroll the chrome tucks away; only a small pill stays as the reveal handle.
     Transitions use opacity/transform only and are disabled under reduced motion. */
  .reader-page.chrome-dormant .reader-topbar {
    opacity: 0;
    transform: translateY(-8px);
    pointer-events: none;
  }

  .reader-page.chrome-dormant .reader-dock {
    opacity: 0;
    transform: translateY(8px);
    pointer-events: none;
  }

  .reader-page.chrome-dormant .reader-topbar .top-pill,
  .reader-page.chrome-dormant .reader-topbar .top-ball {
    pointer-events: none;
  }

  .chrome-dot {
    position: fixed;
    top: calc(var(--titlebar-h, 0px) + 12px);
    right: var(--dot-right, 12px);
    z-index: 31;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 36px;
    height: 36px;
    padding: 0 12px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: color-mix(in srgb, var(--card) 88%, transparent);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    color: var(--ink-2);
    box-shadow: var(--shadow-soft);
    opacity: 0.76;
    transition: opacity 0.18s ease, transform 0.18s ease;
  }

  .chrome-dot:hover,
  .chrome-dot:focus-visible {
    opacity: 1;
    color: var(--ink);
    transform: translateY(1px);
  }

  .chrome-dot-dots {
    font-size: 11px;
    letter-spacing: 1px;
    line-height: 1;
  }

  @media (max-width: 719px) {
    .chrome-dot {
      top: calc(var(--titlebar-h, 0px) + 8px);
      min-width: 44px;
      height: 44px;
      padding: 0 14px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .chrome-dot {
      transition: none;
    }
    .chrome-dot:hover,
    .chrome-dot:focus-visible {
      transform: none;
    }
  }

  /* The top row is not a bar: it takes no room. Two glass capsules float over the material column
     (left: back and title; right: tools), styled like the left reading dock, and fold into balls. */
  .reader-topbar {
    position: fixed;
    top: calc(var(--titlebar-h, 0px) + 10px);
    left: calc(var(--top-left, 0px) + var(--dock-left) + 12px);
    right: calc(var(--top-right, 0px) + 12px);
    z-index: 20;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
    height: 0;
    pointer-events: none;
    transition: opacity 220ms ease, translate 220ms ease, transform 220ms ease;
  }

  .top-pill,
  .top-ball {
    pointer-events: auto;
    --lg-tint: color-mix(in srgb, var(--glass-fill) 50%, transparent);
  }

  .top-pill {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    padding: 4px;
    border-radius: 99px;
  }

  .top-left {
    flex: 0 1 auto;
    max-width: min(52%, 420px);
  }

  .top-right {
    margin-left: auto;
    flex-shrink: 0;
  }

  .reader-tabbar {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
    max-width: min(36vw, 460px);
    padding: 4px;
    border-radius: 99px;
    overflow-x: auto;
    scrollbar-width: none;
    --lg-tint: color-mix(in srgb, var(--glass-fill) 50%, transparent);
  }

  .reader-tabbar::-webkit-scrollbar { display: none; }

  .reader-tab {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    max-width: 190px;
    height: 32px;
    border-radius: 99px;
    color: var(--ink-2);
    transition: background-color 140ms ease, color 140ms ease;
  }

  .reader-tab:hover {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }

  .reader-tab.is-active {
    background: color-mix(in srgb, var(--ink) 11%, transparent);
    color: var(--ink);
    box-shadow: inset 0 1px 2px color-mix(in srgb, var(--ink) 12%, transparent);
  }

  .reader-tab-main {
    display: flex;
    align-items: center;
    min-width: 0;
    height: 100%;
    padding: 0 6px 0 11px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
  }

  .reader-tab.is-active .reader-tab-main { font-weight: 600; }

  .reader-tab-title {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .reader-tab-close {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 24px;
    height: 24px;
    margin-right: 3px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-3);
    cursor: pointer;
  }

  .reader-tab-close:hover {
    background: color-mix(in srgb, var(--ink) 12%, transparent);
    color: var(--ink);
  }

  @media (max-width: 719px) {
    .reader-tabbar {
      position: fixed;
      top: calc(var(--titlebar-h, 0px) + 56px);
      left: 10px;
      right: 10px;
      max-width: none;
      z-index: 21;
    }
  }

  .top-ball {
    display: inline-grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    color: var(--ink);
    font-size: 12px;
    letter-spacing: 1px;
  }

  .top-ball.top-right {
    margin-left: auto;
  }

  .top-ball:hover {
    --lg-tint: color-mix(in srgb, var(--glass-fill) 85%, transparent);
  }

  .back-btn {
    flex-shrink: 0;
  }

  .topbar-title {
    min-width: 0;
    padding: 0 10px 0 2px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-family: var(--font-display);
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink);
    animation: title-in 220ms ease;
  }

  @keyframes title-in {
    from { opacity: 0; translate: 0 4px; }
  }

  .top-fold {
    width: 24px;
    height: 28px;
    margin: 0;
  }

  /* Inside the glass the tools trigger is a plain button like its neighbours. */
  .topbar-tools :global(.floating-tools-trigger) {
    border-color: transparent;
    background: transparent;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  /* Room under the capsules at the very top of the material (scrolls away with it). */
  .reader-page:not(.immersive) .reader-column:not(.is-pdf-view) {
    padding-top: 64px;
  }
  .reader-page:not(.immersive) .reader-column.is-pdf-view .pdf-stage :global(.pdf-viewport) {
    padding-top: 54px;
  }
  .reader-page:not(.immersive) .reader-column.is-pdf-view .pdf-stage :global(.pdf-zoom-capsule) {
    top: 54px;
  }

  @media (prefers-reduced-motion: reduce) {
    .reader-topbar,
    .reader-dock,
    .chrome-dot { transition: none; }
    .topbar-title { animation: none; }
  }
  /* Reading dock */
  .reader-dock {
    position: fixed;
    left: 50%;
    bottom: calc(20px + env(safe-area-inset-bottom));
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 10px;
    translate: -50% 0;
    transition: opacity 180ms ease, transform 180ms ease;
    animation: dock-in 420ms cubic-bezier(0.2, 0.9, 0.3, 1.1);
  }

  @keyframes dock-in {
    from {
      opacity: 0;
      transform: translateY(18px) scale(0.96);
    }
  }

  /* Clear liquid glass (use:liquid → .lg in styles/glass.css): no hue of its own, only a thin
     veil of the theme's glass fill so the labels stay readable over the article. */
  .dock-pill,
  .type-btn {
    --lg-tint: color-mix(in srgb, var(--glass-fill) 50%, transparent);
  }

  .dock-pill {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 5px;
    border-radius: 99px;
  }

  .dock-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 40px;
    padding: 0 14px;
    border-radius: 99px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      box-shadow var(--duration-fast) ease;
  }

  .dock-btn:hover {
    background: color-mix(in srgb, var(--ink) 7%, transparent);
    color: var(--ink);
  }

  .dock-btn.is-on {
    background: color-mix(in srgb, var(--ink) 13%, transparent);
    color: var(--ink);
    box-shadow: inset 0 1px 3px color-mix(in srgb, var(--ink) 14%, transparent);
  }

  .dock-rate {
    min-width: 44px;
    padding: 0 8px;
    font-variant-numeric: tabular-nums;
  }

  .dock-icon-only {
    width: 40px;
    padding: 0;
  }

  .dock-sep {
    width: 1px;
    height: 22px;
    margin: 0 4px;
    background: var(--rule);
  }

  .dock-pill :global(.dock-tts.has-label) {
    height: 40px;
    padding: 4px 14px 4px 5px;
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }

  .dock-pill :global(.dock-tts.has-label:hover) {
    background: var(--paper-2);
  }

  /* ---- 字号与字体 ---- */
  .type-settings {
    position: relative;
  }

  .type-btn {
    display: inline-grid;
    place-items: center;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    color: var(--ink);
  }

  .type-btn:hover,
  .type-btn.is-open {
    --lg-tint: color-mix(in srgb, var(--glass-fill) 85%, transparent);
  }

  .type-aa {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .type-panel {
    position: absolute;
    bottom: calc(100% + 10px);
    right: 0;
    z-index: 30;
    width: 248px;
    padding: 12px;
    border-radius: 14px;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 12px;
    transform-origin: bottom right;
    animation: type-panel-pop 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  @keyframes type-panel-pop {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.96);
    }
  }

  .type-row {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .type-row-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .type-row-label {
    font-size: 13px;
    color: var(--ink-2);
  }

  .rate-options {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 5px;
    margin-top: 6px;
  }

  .rate-option {
    height: 28px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
  }

  .rate-option.is-active {
    background: var(--primary-wash, var(--green-wash));
    border-color: color-mix(in srgb, var(--green-700) 32%, var(--rule));
    color: var(--green-800);
  }

  .stepper-value {
    display: inline-grid;
    place-items: center;
    min-width: 30px;
    height: 24px;
    overflow: hidden;
    font-size: 14px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .stepper-num {
    grid-area: 1 / 1;
  }

  .type-fonts {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
  }

  .font-option {
    display: grid;
    grid-template-columns: 30px auto 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 7px 8px;
    border-radius: 8px;
    text-align: left;
    color: var(--ink);
  }

  .font-option:hover {
    background: var(--paper-2);
  }

  .font-option.is-active {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .font-aa {
    font-size: 17px;
    font-weight: 600;
  }

  .ff-serif {
    font-family: var(--serif);
  }

  .ff-sans {
    font-family: var(--sans);
  }

  .font-name {
    font-size: 13.5px;
    font-weight: 500;
  }

  .font-hint {
    font-size: 12px;
    color: var(--ink-3);
  }

  .font-option.is-active .font-hint {
    color: inherit;
    opacity: 0.75;
  }

  /* ---- 聚焦阅读 ---- */
  .reader-block {
    transition: opacity 320ms ease;
  }

  .reader-article.is-focusing .reader-block {
    opacity: 0.46;
  }

  .reader-article.is-focusing.is-soft-focus .reader-block {
    opacity: 0.68;
  }

  .reader-article.is-focusing .reader-block.is-focus {
    opacity: 1;
  }

  .html-body :global([data-block-index]) {
    transition: opacity 320ms ease;
  }

  .html-body.is-focusing :global([data-block-index]) {
    opacity: 0.46;
  }

  .html-body.is-focusing.is-soft-focus :global([data-block-index]) {
    opacity: 0.68;
  }

  .html-body.is-focusing :global([data-block-index].is-focus) {
    opacity: 1;
  }

  .html-body :global([data-block-index].is-reading) {
    background-color: var(--reading-wash);
    border-radius: 4px;
  }

  .edge-fade {
    position: fixed;
    left: 0;
    right: 0;
    z-index: 15;
    pointer-events: none;
    backdrop-filter: blur(2.5px);
    -webkit-backdrop-filter: blur(2.5px);
    background: color-mix(in srgb, var(--card) 22%, transparent);
    opacity: 0;
    visibility: hidden;
    transition:
      opacity 240ms ease,
      visibility 0s linear 240ms;
  }

  .edge-fade.is-on {
    opacity: 1;
    visibility: visible;
    transition:
      opacity 240ms ease,
      visibility 0s;
  }

  .edge-top {
    top: 0;
    height: 124px;
    mask-image: linear-gradient(to bottom, #000 45%, transparent);
    -webkit-mask-image: linear-gradient(to bottom, #000 45%, transparent);
  }

  .edge-bottom {
    bottom: 0;
    height: 72px;
    mask-image: linear-gradient(to top, #000, transparent);
    -webkit-mask-image: linear-gradient(to top, #000, transparent);
  }

  .reader-column.is-sans .reader-article {
    font-family: var(--sans);
  }

  @media (prefers-reduced-motion: reduce) {
    .reader-block,
    .edge-fade,
    .edge-fade.is-on {
      transition: none;
    }

    .type-panel,
    .reader-dock {
      animation: none;
    }

    .topbar-title {
      transition: none;
    }
  }

  .reader-alert {
    max-width: var(--content-document);
    margin: 16px auto 0;
    padding: 0 24px;
  }

  .reader-state {
    max-width: var(--content-document);
    margin: 48px auto;
    padding: 0 24px;
    color: var(--ink-2);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .reader-paper {
    background: var(--card);
    border: 1px solid transparent;
    border-radius: 12px;
    padding: 44px 56px 52px;
    box-shadow: var(--shadow-soft);
    position: relative;
  }

  .reader-paper::before {
    display: none;
  }

  .article-header {
    margin-bottom: 28px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--rule);
  }

  .article-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(28px, 3.6vw, 42px);
    font-weight: 700;
    line-height: 1.18;
    letter-spacing: -0.02em;
    color: var(--ink);
    word-break: break-word;
  }

  .article-meta-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 14px;
    margin-top: 10px;
    font-size: 13.5px;
  }

  .article-origin {
    color: var(--ink-2);
    font-weight: 500;
  }

  .article-byline {
    color: var(--ink-3);
  }

  .reading-hint {
    margin: 10px 0 0;
    font-size: 12.5px;
    color: var(--green-800);
  }

  .tts-spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 6px;
    vertical-align: -2px;
    border: 2px solid color-mix(in srgb, var(--green-700) 24%, transparent);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: tts-spin 0.8s linear infinite;
  }

  @keyframes tts-spin {
    to {
      rotate: 360deg;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tts-spinner {
      animation: none;
    }
  }

  .tts-pack-prompt {
    position: fixed;
    left: 50%;
    bottom: calc(86px + env(safe-area-inset-bottom));
    z-index: 29;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    max-width: calc(100vw - 28px);
    padding: 8px 12px;
    border: 1px solid var(--rule);
    border-radius: 16px;
    background: color-mix(in srgb, var(--card) 94%, transparent);
    box-shadow: var(--shadow-soft);
    color: var(--ink-2);
    font-size: 12.5px;
    line-height: 1.5;
    translate: -50% 0;
  }

  .tts-prompt-text { color: var(--ink-2); }
  .tts-prompt-sep { color: var(--ink-3); }
  .tts-prompt-link {
    color: var(--green-700);
    font-weight: 600;
    text-decoration: none;
  }
  .tts-prompt-link:hover { text-decoration: underline; }
  .tts-prompt-close {
    width: 22px;
    height: 22px;
    padding: 0;
    border-radius: 999px;
    color: var(--ink-3);
    font-size: 16px;
    line-height: 1;
  }
  .tts-prompt-close:hover {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: var(--ink);
  }
  .tts-prompt-close:focus-visible,
  .tts-prompt-link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .sample-lookup-hint {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin: 0 0 22px;
    padding: 9px 12px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 72%, var(--card));
    color: var(--ink);
    font-size: 13px;
  }

  .sample-hint-icon {
    display: inline-flex;
    color: var(--green-700);
  }

  .sample-hint-text {
    font-weight: 650;
    color: var(--green-800);
  }

  .sample-hint-sub {
    font-size: 12px;
    color: var(--ink-2);
  }

  .sample-hint-dismiss {
    margin-left: auto;
    padding: 3px 9px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
  }

  .sample-hint-dismiss:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .kb-hint {
    position: fixed;
    top: 62px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 25;
    margin: 0;
    padding: 5px 14px;
    border-radius: 99px;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow);
    font-size: 12px;
    color: var(--ink-2);
    max-width: calc(100vw - 24px);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
  }

  .reader-article {
    font-family: var(--serif);
    font-size: var(--reader-font-size);
    line-height: var(--reader-line-height);
    color: var(--ink);
    outline: none;
    cursor: text;
    border-radius: 6px;
  }

  .reader-article:focus-visible,
  .reader-article.is-kb-focused:focus {
    outline: 2px solid var(--green-700);
    outline-offset: 10px;
  }

  .reader-block,
  .inline-translation {
    content-visibility: auto;
    contain-intrinsic-block-size: auto 1.8em;
  }

  .reader-block {
    margin: 0 0 1.08em;
    padding: 2px 4px;
    margin-left: -4px;
    margin-right: -4px;
    overflow-wrap: anywhere;
    scroll-margin-top: 76px;
  }

  .block-p.is-dropcap::first-letter {
    float: left;
    font-size: 3em;
    line-height: 0.88;
    padding: 4px 10px 0 0;
    color: var(--green-700);
    font-weight: 600;
  }


  .block-h1 {
    font-size: 1.38em;
    font-weight: 600;
    line-height: 1.32;
    margin-top: 1.5em;
    margin-bottom: 0.6em;
  }

  .block-h2 {
    font-size: 1.2em;
    font-weight: 600;
    line-height: 1.35;
    margin-top: 1.4em;
    margin-bottom: 0.55em;
  }

  .block-h3 {
    font-size: 1.08em;
    font-weight: 600;
    line-height: 1.4;
    margin-top: 1.2em;
    margin-bottom: 0.5em;
  }

  .block-quote {
    border-left: 3px solid var(--brass);
    padding-left: 16px;
    margin-left: 0;
    color: var(--ink-2);
    font-style: italic;
  }

  .block-pre {
    font-family: var(--font-mono);
    font-size: 0.8em;
    line-height: 1.55;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 8px;
    padding: 12px 14px;
    overflow-x: auto;
    white-space: pre-wrap;
  }

  .block-list {
    margin: 0 0 0.7em;
    padding-left: 1.35em;
  }

  .block-li {
    margin-bottom: 0.35em;
  }

  .exercises-placeholder {
    margin-top: 28px;
    padding: 20px 24px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 14px;
    scroll-margin-top: 72px;
  }

  @media (max-width: 719px) {
    .reader-topbar {
      padding: 4px 10px;
      gap: 4px;
    }

    .back-btn {
      min-width: 36px;
      min-height: 36px;
      padding: 0;
      flex-shrink: 0;
    }

    .back-label {
      font-size: 12px;
    }

    .edge-top {
      height: 96px;
    }

    .edge-bottom {
      bottom: calc(var(--tabbar-height, 58px) + env(safe-area-inset-bottom));
    }

    .topbar-title {
      font-size: 14px;
    }

    .aligned-pair-body {
      padding: 12px 12px 16px;
    }

    .aligned-pair-head {
      top: 50px;
    }

    /* Sits above the app's bottom tab bar; labels collapse except 朗读. */
    .reader-dock {
      bottom: calc(var(--tabbar-height, 58px) + env(safe-area-inset-bottom) + 12px);
      gap: 8px;
    }

    .dock-pill {
      padding: 4px;
    }

    .dock-btn {
      height: 38px;
      padding: 0 11px;
    }

    .dock-label {
      display: none;
    }

    .dock-rate {
      min-width: 38px;
      padding: 0 4px;
    }

    .dock-icon-only {
      width: 38px;
    }

    .dock-sep {
      margin: 0 2px;
    }

    .dock-pill :global(.dock-tts.has-label) {
      height: 38px;
      padding: 4px 11px 4px 4px;
    }

    .type-btn {
      width: 46px;
      height: 46px;
    }

    .reader-column {
      padding: 16px 12px 24px;
    }

    .reader-column.is-pdf-view {
      padding: 6px 6px 8px;
    }

    .reader-column.is-pdf-view .pdf-stage {
      height: calc(var(--reader-room) - 14px);
    }

    .reader-paper {
      padding: 24px 20px;
    }

    .reader-paper::before {
      inset: 6px;
    }
  }

  .card-skeleton {
    position: fixed;
    z-index: 50;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .card-skeleton.is-desktop {
    border-radius: 4px 14px 14px 14px;
    padding: 18px 20px 16px;
  }

  .card-skeleton.is-desktop::before {
    content: attr(data-tab);
    position: absolute;
    top: -25px;
    left: -1px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
    font-size: 12px;
    font-weight: 500;
    padding: 4px 14px 7px;
    border-radius: 8px 8px 0 0;
    line-height: 1.2;
  }

  .card-skeleton.is-mobile {
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    border-radius: 18px 18px 0 0;
    border-bottom: none;
    padding: 18px 20px calc(22px + env(safe-area-inset-bottom));
  }

  .skel-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .skel-tag {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
  }

  .skel-hw {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 26px;
    font-weight: 600;
    color: var(--green-800);
    line-height: 1.15;
  }

  .skel-muted {
    font-size: 13px;
    color: var(--ink-3);
  }

  .skel-line {
    display: block;
    height: 13px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--rule) 75%, var(--paper-2));
  }

  .w-100 {
    width: 100%;
  }

  .w-85 {
    width: 85%;
  }

  .w-75 {
    width: 75%;
  }

  .w-60 {
    width: 60%;
  }
  .reader-page.immersive { --reader-topbar-h: 0px; --dock-left: 0px !important; }
  .immersive :global(.pdf-zoom-capsule), .immersive :global(.pdf-footer-hint),
  .immersive .aligned-banner, .immersive .inline-trans-status, .immersive .kb-hint { display:none; }
  .exit-focus, .chat-edge { position:fixed; z-index:32; }
  .exit-focus {
    top:calc(var(--titlebar-h, 0px) + 10px); left:12px; display:flex; align-items:center;
    gap:10px; padding:5px 12px 5px 5px; border-radius:20px; font-size:12px;
    background:var(--card); box-shadow:var(--shadow-soft); opacity:0;
  }
  .exit-focus.visible { opacity:.78; }
  .exit-focus:hover, .exit-focus:focus-within { opacity:1; }
  /* The hit zone is a tall strip on the right edge ("mouse near the edge"); inside it a clear
     liquid-glass half-sphere peeks out and slides in fully on hover, focus or the first-use hint. */
  .chat-edge { inset:30% 0 30% auto; width:30px; padding:0; background:none; overflow:visible; }
  .edge-slide {
    position:absolute; right:0; top:50%; margin-top:-32px; display:block;
    transform:translateX(58%);
  }
  .edge-glass {
    --lg-tint: color-mix(in srgb, var(--glass-fill) 50%, transparent);
    display:grid; place-items:center; width:34px; height:64px; padding-left:2px;
    border-radius:32px 0 0 32px; color:var(--ink); font-size:14px; font-weight:600;
  }
  .chat-edge:hover .edge-slide, .chat-edge:focus-visible .edge-slide, .chat-edge.hint .edge-slide { transform:none; }
  .chat-edge:hover .edge-glass { --lg-sx:1.06; --lg-sy:1.06; }
  @media (hover:none) { .edge-slide { transform:none; } }
  .edge-tip {
    position:fixed; z-index:32; right:46px; top:50%; transform:translateY(-50%); margin:0;
    max-width:220px; padding:8px 12px; border-radius:12px; font-size:13px; line-height:1.5;
    color:var(--ink); background:var(--card); box-shadow:var(--shadow-soft); pointer-events:none;
  }
  @media (prefers-reduced-motion:no-preference) {
    .edge-slide { transition: transform .34s cubic-bezier(.2,1.3,.4,1); }
    .chat-edge.hint .edge-glass { animation: edge-nudge 1.1s .45s 2 ease-in-out; }
    .edge-tip { animation: edge-tip 3.8s ease both; }
    .exit-focus { transition: opacity .2s; }
  }
  @keyframes edge-nudge { 0%, 100% { translate:0 0; } 35% { translate:-9px 0; } 65% { translate:0 0; } }
  @keyframes edge-tip {
    0% { opacity:0; transform:translate(10px,-50%); }
    10%, 85% { opacity:1; transform:translate(0,-50%); }
    100% { opacity:0; transform:translate(0,-50%); }
  }
  .original-note {
    display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; margin:0 0 20px; padding:10px 14px;
    border-radius:12px; font-size:13px; line-height:1.6; color:var(--ink-2);
    background:color-mix(in srgb, var(--accent) 8%, transparent);
    border:1px solid color-mix(in srgb, var(--accent) 22%, transparent);
  }
  .original-note span { flex:1 1 260px; }
  .immersive .original-note { display:none; }
  /* Focus mode: the PDF stage takes the whole room, edge to edge, with no card frame around it. */
  .immersive .reader-column.is-pdf-view { padding:0; }
  .immersive .reader-column.is-pdf-view .pdf-stage { height:var(--reader-room); border:0; border-radius:0; }
  .immersive .pdf-stage :global(.pdf-reader-shell) { border-radius:0; }
  .drag-glass {
    pointer-events:none; position:fixed; inset:var(--reader-top) var(--preview) 0 var(--dock-left);
    z-index:35; background:color-mix(in srgb,var(--paper) 68%,transparent);
    border-right:3px solid var(--green-800); box-shadow:inset 1px 1px 1px #fff9, inset 0 -8px 30px #1232;
  }
  .drag-glass.chat-glass { inset:var(--reader-top) 0 0 auto; width:var(--preview); border:0; border-left:3px solid var(--green-800); }
  @supports (backdrop-filter:blur(1px)) {
    /* Light enough that the live reflow underneath stays readable while dragging. */
    .drag-glass { backdrop-filter:blur(2.5px) saturate(135%); background:linear-gradient(125deg,#fff8,#fff1 36%,#fff4 72%,#fff1); }
  }
  .dock-fold {
    display:inline-flex; align-items:center; justify-content:center; align-self:center;
    width:28px; height:20px; margin:2px 0 0; padding:0; border:0; border-radius:10px;
    background:transparent; color:var(--ink-3); cursor:pointer;
  }
  .dock-fold:hover { background:var(--paper-2); color:var(--ink); }
  .dock-fold:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
  @media (max-width:719px) { .dock-fold svg { rotate:90deg; } .dock-fold { width:20px; height:28px; margin:0 0 0 2px; } }
  .unfold { position:absolute; top:-6px; right:-4px; background:var(--card); border-radius:50%; box-shadow:var(--shadow-soft); }
  @media (min-width:720px) {
    /* A constant rail width keeps the article/PDF from reflowing (and re-rendering) when the
       left dock folds or unfolds. */
    .reader-page:not(.immersive) .pane-center { padding-left:64px; }
    .reader-page:not(.immersive) .pane-center.has-pdf { padding-left:60px; }
    /* In split layouts the reading surface sits right against its neighbours; the dock floats over
       the paper's left margin (bottom-left) instead of reserving a vertical gutter. */
    .reader-page.split-view:not(.immersive) .pane-center,
    .reader-page.split-view:not(.immersive) .pane-center.has-pdf { padding-left:0; }
    /* Keep the first column of text clear of the floating dock that now sits on the paper. */
    .reader-page.split-view .pane-center.has-side-pane .reader-paper {
      padding-left:max(68px, calc((100% - 760px) / 2));
    }
    .reader-dock {
      left:calc(var(--dock-left) + var(--browser-left, 0px) + 6px); bottom:auto; top:calc(var(--reader-top) + var(--reader-room) / 2);
      translate:0 -50%; flex-direction:column; gap:4px;
    }
    .dock-pill { flex-direction:column; border-radius:23px; gap:1px; }
    .dock-btn, .dock-pill :global(.dock-tts.has-label) { width:46px; padding:3px; justify-content:center; }
    .dock-btn { flex-direction:column; height:auto; font-size:11.5px; gap:1px; }
    .dock-pill :global(.dock-tts.has-label) { flex-direction:column; height:auto; font-size:11.5px; }
    .dock-sep { width:24px; height:1px; margin:2px 0; }
    .type-panel { bottom:0; left:calc(100% + 12px); right:auto; transform-origin:bottom left; }
    .reader-dock .type-btn { width:44px; height:44px; }
    .reader-dock :global(.type-aa) { font-size:15px; }
  }

  /* ---- 双栏 / 三栏：浏览器、阅读、问答三栏共用 40px 顶部栏，内容紧贴顶部，边框与留白收窄 ---- */
  .reader-page.split-view .reader-topbar {
    top: var(--titlebar-h, 0px);
    left: calc(var(--dock-left, 0px) + var(--browser-left, 0px));
    right: var(--pane-right, 0px);
    height: 40px;
    padding: 0 8px;
    align-items: center;
    background: var(--card);
    border-bottom: 1px solid var(--rule);
    pointer-events: auto;
    container-type: inline-size;
  }
  .reader-page.split-view .reader-topbar .top-pill,
  .reader-page.split-view .reader-topbar .reader-tabbar {
    background: transparent;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    border-radius: 0;
    padding: 0;
  }
  .reader-page.split-view .reader-topbar .top-pill::before,
  .reader-page.split-view .reader-topbar .reader-tabbar::before { display: none; }
  .reader-page.split-view .reader-topbar .top-left { max-width: min(36%, 360px); }
  .reader-page.split-view .reader-topbar .topbar-tools { gap: 2px; }
  .reader-page.split-view .reader-topbar .topbar-btn { height: 30px; padding: 0 8px; font-size: 12px; gap: 4px; }
  .reader-page.split-view .reader-topbar .layout-switch { height: 30px; }
  .reader-page.split-view .reader-topbar .layout-btn { height: 24px; padding: 0 7px; font-size: 11.5px; }
  .reader-page.split-view .reader-topbar .top-fold { display: none; }
  .reader-page.split-view .reader-topbar .topbar-title { font-size: 13px; }
  .reader-page.split-view .reader-topbar .reader-tab { height: 30px; }
  /* 三栏较窄时顶部按钮只留图标，避免挤压或溢出到相邻栏。 */
  @container (max-width: 560px) {
    .reader-page.split-view .reader-topbar .topbar-btn-label { display: none; }
    .reader-page.split-view .reader-topbar .topbar-btn { padding: 0 7px; }
  }
  .reader-page.split-view.chrome-dormant .reader-topbar { opacity: 1; transform: none; pointer-events: auto; }
  .reader-page.split-view .chrome-dot { display: none; }
  .reader-page.split-view:not(.immersive) .reader-column:not(.is-pdf-view) { padding-top: 40px; }
  .reader-page.split-view .reader-column.is-pdf-view { padding-top: 40px; }
  .reader-page.split-view .reader-column.is-pdf-view .pdf-stage { height: calc(var(--reader-room) - 48px); }
  .reader-page.split-view .reader-column.is-pdf-view .pdf-stage :global(.pdf-viewport) {
    padding-top: 10px;
    padding-left: 8px;
    padding-right: 8px;
  }
  .reader-page.split-view .reader-column.is-pdf-view .pdf-stage :global(.pdf-zoom-capsule) { top: 10px; }
  /* 阅读悬浮工具条在分栏时收到底部左侧，不再占据正文视觉中心。 */
  .reader-page.split-view .reader-dock {
    top: auto;
    bottom: calc(14px + env(safe-area-inset-bottom));
    translate: 0 0;
  }
  @media (max-width:719px) {
    .reader-page:not(.immersive) { padding-bottom:120px; }
    .topbar-btn-label, .aligned-top-badge, .topbar-title { display:none; }
    .topbar-tools :global(.floating-tools-trigger > span:not(.trigger-badge)) { display:none; }
    .top-fold { width:24px; height:28px; margin:0; }
    .top-fold svg { rotate:none; }
    .topbar-tools { gap:2px; }
    .reader-dock { gap:4px; max-width:calc(100vw - 12px); }
    .dock-btn { padding:4px; }
    .type-panel { right:0; max-width:calc(100vw - 24px); }
  }
  .practice-menu {
    position: fixed;
    z-index: 90;
    width: 248px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px;
    border-radius: 14px;
    border: 1px solid var(--glass-edge, var(--rule));
    background: var(--paper);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.18);
  }

  .practice-menu-title {
    padding: 2px 6px 4px;
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--ink-3);
  }

  .practice-mode-btn {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    padding: 8px 9px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--ink);
    text-align: left;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .practice-mode-btn:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .practice-mode-btn:focus-visible,
  .practice-menu-cancel:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .practice-mode-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .practice-mode-label {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.35;
  }

  .practice-mode-hint {
    font-size: 11.5px;
    line-height: 1.4;
    color: var(--ink-3);
  }

  .practice-menu-cancel {
    margin-top: 2px;
    padding: 6px 9px;
    border: 0;
    border-top: 1px dashed var(--rule);
    border-radius: 0 0 8px 8px;
    background: transparent;
    color: var(--ink-2);
    font-size: 12.5px;
    text-align: center;
  }

  .pdf-exercises-overlay {
    position: fixed;
    inset: 0;
    z-index: 62;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: color-mix(in srgb, var(--ink) 32%, transparent);
    backdrop-filter: blur(4px);
  }

  .pdf-exercises-sheet {
    width: min(820px, 100%);
    max-height: min(86dvh, 880px);
    display: flex;
    flex-direction: column;
    border-radius: 18px;
    border: 1px solid var(--rule);
    background: var(--paper);
    box-shadow: var(--shadow-lg, 0 18px 48px rgba(15, 23, 42, 0.22));
    overflow: hidden;
  }

  .pdf-exercises-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 18px;
    border-bottom: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .pdf-exercises-kicker {
    font-size: 13px;
    color: var(--ink-2);
  }

  .pdf-exercises-close {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .pdf-exercises-body {
    flex: 1 1 auto;
    overflow-y: auto;
    padding: 4px 20px 24px;
  }

  .pdf-exercises-body :global(.exercises-section) {
    margin-top: 12px;
  }

  @media (max-width: 719px) {
    .pdf-exercises-overlay {
      padding: 12px;
    }

    .pdf-exercises-body {
      padding: 4px 14px 18px;
    }
  }

  .reader-image-stage {
    margin: 18px 0 24px;
    padding: 12px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    justify-content: center;
    align-items: center;
  }

  .reader-image-img {
    display: block;
    max-width: 100%;
    max-height: 78vh;
    width: auto;
    height: auto;
    border-radius: 8px;
    object-fit: contain;
  }

  @media (prefers-reduced-motion:reduce) {
    .reader-dock, .type-panel { animation:none; }
  }
</style>
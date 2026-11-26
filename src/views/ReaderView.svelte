<script lang="ts">
  import { tick, untrack } from 'svelte';
  import {
    AiError,
    countWords,
    findFormRanges,
    getArticle,
    getSavedWord,
    logReading,
    lookup,
    onWordsChanged,
    readAloud,
    savedForms,
    sentenceAt,
    speakWord,
    translateText,
    ttsSupported,
    updateProgress,
    wordAtPoint,
    type AiErrorCode,
    type Article,
    type LookupResult,
    type ReadAloudController,
    type TranslationResult
  } from '../lib';
  import Icon from '../components/Icon.svelte';
  import StateButton from '../components/StateButton.svelte';
  import type { AnchorRect } from '../components/WordCard.svelte';
  import { setReadRatio } from '../components/format';

  interface Props {
    articleId: string;
    onBack: () => void;
    onGoSettings: (focus?: 'ai') => void;
  }

  let { articleId, onBack, onGoSettings }: Props = $props();

  const FONT_SIZE_KEY = 'lo.readerFontSize';
  const FONT_FAMILY_KEY = 'lo.readerFont';
  const FOCUS_MODE_KEY = 'lo.readerFocus';
  const READ_BLOCKS_KEY_PREFIX = 'lo.readBlocks.';
  const DWELL_MS = 1500;
  const DEFAULT_FONT_SIZE = 19;
  const MIN_FONT_SIZE = 16;
  const MAX_FONT_SIZE = 25;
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

  function loadFontSize(): number {
    try {
      const raw = Number(localStorage.getItem(FONT_SIZE_KEY));
      if (Number.isFinite(raw) && raw >= MIN_FONT_SIZE && raw <= MAX_FONT_SIZE) {
        return Math.round(raw);
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_FONT_SIZE;
  }

  type FontFamily = 'serif' | 'sans';
  const FONT_FAMILIES: { id: FontFamily; label: string; hint: string }[] = [
    { id: 'serif', label: '衬线', hint: 'Literata' },
    { id: 'sans', label: '无衬线', hint: 'Instrument Sans' }
  ];

  function loadFontFamily(): FontFamily {
    try {
      return localStorage.getItem(FONT_FAMILY_KEY) === 'sans' ? 'sans' : 'serif';
    } catch {
      return 'serif';
    }
  }

  function loadFocusMode(): boolean {
    try {
      return localStorage.getItem(FOCUS_MODE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  let article = $state<Article | undefined>(undefined);
  let loading = $state(true);
  let notFound = $state(false);
  let progressRestored = $state(false);
  let fontSize = $state(loadFontSize());
  let fontStepDir = $state<1 | -1>(1);
  let fontFamily = $state<FontFamily>(loadFontFamily());
  let typePanelOpen = $state(false);

  // Focus reading: the block being read aloud, the selected passage, or (in focus mode) the block
  // under the middle of the viewport stays at full ink; the rest fades back.
  let focusMode = $state(loadFocusMode());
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
  let ttsState = $state<'idle' | 'playing' | 'paused'>('idle');
  let ttsRate = $state<number>(1);
  let readingBlockIndex = $state<number | null>(null);
  let ttsError = $state('');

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
  }

  function adjustFontSize(delta: 1 | -1) {
    const next = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, fontSize + delta));
    if (next === fontSize) return;
    fontStepDir = delta;
    fontSize = next;
    try {
      localStorage.setItem(FONT_SIZE_KEY, String(next));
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
    try {
      localStorage.setItem(FOCUS_MODE_KEY, focusMode ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }

  /** Strong focus dims everything else a lot; soft focus (a text selection) only a little. */
  let readingFocus = $derived.by<{ blocks: Set<number>; soft: boolean } | null>(() => {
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

  let edgeFade = $derived(focusMode || ttsState !== 'idle');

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
    if (!articleEl || !article) return;
    const forms = await savedForms();
    if (!articleEl) return;
    const ranges = findFormRanges(articleEl, forms);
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

  // Load article when articleId changes
  $effect(() => {
    const id = articleId;
    let cancelled = false;
    loading = true;
    notFound = false;
    progressRestored = false;
    article = undefined;
    untrack(() => {
      kbCursor = null;
      kbFocused = false;
      kbAnnouncement = '';
      lastLookupViaKeyboard = false;
      skipAutoKbOnFocus = false;
      closeCard(false);
      closeToolbar();
      closeTranslation();
      stopReading();
    });

    void getArticle(id).then(async (loaded) => {
      if (cancelled) return;
      if (!loaded) {
        notFound = true;
        loading = false;
        return;
      }
      article = loaded;
      loading = false;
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
      await refreshSavedHighlights();
      void loadExercisesSection();
    });

    return () => {
      cancelled = true;
      untrack(() => {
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

  // Persist scroll progress (for scroll restoration) and track viewport-based reading progress via IntersectionObserver
  $effect(() => {
    const current = article;
    const rootEl = articleEl;
    if (!current || !rootEl || !progressRestored) return;

    const targetId = current.id;
    const blockWordCounts = current.blocks.map((b) => countWords(b.text));
    const computedTotal = blockWordCounts.reduce((sum, w) => sum + w, 0);
    const totalWords = current.wordCount > 0 ? current.wordCount : computedTotal;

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
        const idPart = decodeURIComponent(h.slice('#/read/'.length)).split('/')[0];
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

    // 2. Viewport dwell reading tracker (1.5s dwell with block bottom in viewport)
    const readBlocks = loadReadBlocks(targetId, current.blocks.length, current.progress);
    let reportedWords = 0;
    for (const idx of readBlocks) {
      reportedWords += blockWordCounts[idx] ?? 0;
    }
    if (reportedWords > totalWords) reportedWords = totalWords;
    const readBlockWords = () => [...readBlocks].reduce((n, i) => n + (blockWordCounts[i] ?? 0), 0);
    if (computedTotal > 0) setReadRatio(targetId, readBlockWords() / computedTotal);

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
      const vh = window.innerHeight || document.documentElement.clientHeight;
      const topbar = document.querySelector('.reader-topbar');
      const minY = topbar ? Math.max(0, topbar.getBoundingClientRect().bottom - 4) : 0;
      return rect.bottom > minY && rect.bottom <= vh + 2 && rect.top < vh;
    }

    function markBlockRead(idx: number) {
      activeDwells.delete(idx);
      if (readBlocks.has(idx)) return;
      readBlocks.add(idx);
      persistReadBlocks(targetId, readBlocks);
      if (computedTotal > 0) setReadRatio(targetId, readBlockWords() / computedTotal);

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
        markBlockRead(idx);
      }, waitMs);
    }

    function evaluateBlocks(candidateIndices: Iterable<number>) {
      if (document.hidden) return;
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
          if (changed.length > 0) evaluateBlocks(changed);
        },
        { threshold: [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1] }
      );
      for (const el of blockEls.values()) {
        observer.observe(el);
      }
    } else {
      evaluateBlocks(blockEls.keys());
    }

    function onVisibilityChange() {
      if (document.hidden) {
        pauseAllDwells();
      } else {
        evaluateAllIntersecting();
      }
    }

    function onScroll() {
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
          evaluateAllIntersecting();
        }, 120);
      }

      if (isCurrentArticleHash()) {
        const liveProgress = computeScrollProgress();
        latestArticleScroll = liveProgress;
        hasDirtyScroll = Math.abs(liveProgress - lastSavedScroll) >= 0.005;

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
      evaluateAllIntersecting();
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
      for (const entry of activeDwells.values()) {
        if (entry.timer) clearTimeout(entry.timer);
      }
      activeDwells.clear();

      if (hasDirtyScroll && Math.abs(latestArticleScroll - lastSavedScroll) >= 0.005) {
        void updateProgress(targetId, latestArticleScroll);
      }
    };
  });

  function restoreProgress(progress: number) {
    if (progress <= 0.001) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    if (maxScroll > 0) {
      window.scrollTo({ top: Math.round(progress * maxScroll), behavior: 'instant' });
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

    const text = sel.toString().trim();
    // Ignore empty selections or single-word selections (single word uses click-to-lookup)
    if (!text || countWords(text) <= 1) return null;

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
    const startBlock = startEl?.closest<HTMLElement>('[data-block-index]');
    const endBlock = endEl?.closest<HTMLElement>('[data-block-index]');
    const idxA = startBlock ? Number(startBlock.dataset.blockIndex) : -1;
    const idxB = endBlock ? Number(endBlock.dataset.blockIndex) : -1;

    let context = text;
    if (idxA >= 0 && idxB >= 0) {
      const lo = Math.min(idxA, idxB);
      const hi = Math.max(idxA, idxB);
      context = article.blocks
        .slice(lo, hi + 1)
        .map((b) => b.text)
        .join('\n\n');
    } else if (idxA >= 0 && article.blocks[idxA]) {
      context = article.blocks[idxA].text;
    }

    const known = [idxA, idxB].filter((n) => n >= 0);
    return {
      text,
      context,
      range: range.cloneRange(),
      rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      span: known.length > 0 ? [Math.min(...known), Math.max(...known)] : null
    };
  }

  function syncSelectionToolbar() {
    const valid = getValidSelection();
    if (!valid) {
      if (toolbarOpen) closeToolbar();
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
    void loadSelectionToolbar();
    // Speculatively warm up translation card once user makes a valid selection
    void loadTranslationCard();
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
      if (pointerSelecting) return;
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
      void loadWordCard();
      void loadSelectionToolbar();
      void loadTranslationCard();
      void loadExercisesSection();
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

  function findBlockTextNode(blockIndex: number): Text | null {
    if (!articleEl) return null;
    const blockEl = articleEl.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`);
    if (!blockEl) return null;
    const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
    return walker.nextNode() as Text | null;
  }

  function startReadAloud(startIndex: number) {
    if (!article || !hasTts) return;
    ttsError = '';
    ttsController?.stop();
    const blocks = article.blocks;
    if (startIndex < 0 || startIndex >= blocks.length) return;

    ttsState = 'playing';
    readingBlockIndex = startIndex;

    ttsController = readAloud(
      blocks,
      startIndex,
      {
        onBlock(index) {
          readingBlockIndex = index;
          const node = findBlockTextNode(index);
          if (node) {
            const range = document.createRange();
            range.setStart(node, 0);
            range.setEnd(node, node.data.length);
            setHighlight('lo-reading', [range]);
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
          const node = findBlockTextNode(blockIndex);
          if (!node) return;
          const safeStart = Math.max(0, Math.min(start, node.data.length));
          const safeEnd = Math.max(safeStart, Math.min(end, node.data.length));
          if (safeEnd <= safeStart) return;
          const range = document.createRange();
          range.setStart(node, safeStart);
          range.setEnd(node, safeEnd);
          setHighlight('lo-reading-word', [range]);
        },
        onEnd() {
          ttsState = 'idle';
          readingBlockIndex = null;
          ttsController = null;
          setHighlight('lo-reading', []);
          setHighlight('lo-reading-word', []);
        },
        onError(msg) {
          ttsError = msg;
          ttsState = 'idle';
          readingBlockIndex = null;
          ttsController = null;
          setHighlight('lo-reading', []);
          setHighlight('lo-reading-word', []);
        }
      },
      ttsRate
    );
  }

  function togglePlayPause() {
    if (!article || !hasTts) return;
    if (ttsState === 'idle') {
      startReadAloud(0);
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
    readingBlockIndex = null;
    setHighlight('lo-reading', []);
    setHighlight('lo-reading-word', []);
  }

  function changeRate(rate: number) {
    ttsRate = rate;
    if (ttsState === 'playing' && readingBlockIndex !== null) {
      startReadAloud(readingBlockIndex);
    }
  }

  function cycleRate() {
    const idx = RATES.indexOf(ttsRate as (typeof RATES)[number]);
    const next = RATES[(idx + 1) % RATES.length];
    changeRate(next);
  }

  function blockWords(blockIndex: number): WordToken[] {
    const node = findBlockTextNode(blockIndex);
    if (!node) return [];
    const tokens: WordToken[] = [];
    for (const m of node.data.matchAll(WORD_PATTERN)) {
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
    const node = findBlockTextNode(cursor.blockIndex);
    if (!node) return;
    const safeStart = Math.max(0, Math.min(cursor.token.start, node.data.length));
    const safeEnd = Math.max(safeStart, Math.min(cursor.token.end, node.data.length));
    if (safeEnd <= safeStart) return;
    const range = document.createRange();
    range.setStart(node, safeStart);
    range.setEnd(node, safeEnd);
    setHighlight('lo-kb-word', [range]);
    kbAnnouncement = `${cursor.token.word}，第 ${cursor.blockIndex + 1} 段第 ${cursor.wordIndex + 1} 词`;
    if (ensureVisible && typeof range.getBoundingClientRect === 'function') {
      const rect = range.getBoundingClientRect();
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
    const blockText =
      blockIdx >= 0 && article.blocks[blockIdx] ? article.blocks[blockIdx].text : node.data;

    lookupBlockIndex = blockIdx >= 0 ? blockIdx : null;
    activeQuery = word;
    activeSentence = customSentence?.trim() || sentenceAt(blockText, start);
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
    if (!article || cardOpen || translationOpen || toolbarOpen) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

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
      const node = findBlockTextNode(cursor.blockIndex);
      if (node) {
        void openWordLookup(node, cursor.token.start, cursor.token.end, cursor.token.word, true);
      }
    }
  }

  async function handleArticleClick(e: MouseEvent) {
    pointerPressedArticle = false;
    if (!articleEl || !article) return;

    const selection = window.getSelection()?.toString().trim();
    if (selection) return;

    if (toolbarOpen) closeToolbar();
    if (translationOpen) closeTranslation();

    if (ttsState === 'playing') {
      const targetEl = e.target as HTMLElement | null;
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
    await tick();
    const el = document.getElementById('reader-exercises');
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }

  function handleWindowPointerDown(e: PointerEvent) {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (typePanelOpen && !target.closest('.type-settings')) {
      typePanelOpen = false;
    }

    if (toolbarOpen && !target.closest('.selection-toolbar')) {
      if (!articleEl?.contains(target)) {
        closeToolbar();
      }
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
    if (e.key === 'Escape' && typePanelOpen) {
      e.preventDefault();
      typePanelOpen = false;
      (document.querySelector('.type-btn') as HTMLElement | null)?.focus();
      return;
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

    if (e.key === 'Escape') {
      if (translationOpen) {
        e.preventDefault();
        closeTranslation();
        return;
      }
      if (toolbarOpen) {
        e.preventDefault();
        closeToolbar();
        return;
      }
      if (cardOpen) {
        e.preventDefault();
        closeCard(true);
        return;
      }
    }

    if (!article || !hasTts || cardOpen || translationOpen) return;
    if (e.code !== 'Space' || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'BUTTON' ||
        target.tagName === 'A' ||
        target.closest('.exercises-section'))
    ) {
      return;
    }
    e.preventDefault();
    togglePlayPause();
  }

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
</script>

<svelte:window onpointerdown={handleWindowPointerDown} onkeydown={handleWindowKeyDown} />

<div class="reader-page">
  <header class="reader-topbar">
    <button
      type="button"
      class="btn btn-sm btn-ghost back-btn"
      aria-label="返回书架"
      onclick={onBack}
    >
      <Icon name="back" size={16} />
      <span class="back-label">书架</span>
    </button>

    {#if article}
      <span class="topbar-title" class:is-shown={titleShown} aria-hidden={!titleShown}>{article.title}</span>
    {/if}
    <span class="topbar-spacer" aria-hidden="true"></span>
  </header>

  {#if ttsError}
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
  {:else if notFound || !article}
    <div class="reader-state">
      <p>找不到这篇文章，可能已被删除。</p>
      <button type="button" class="btn" onclick={onBack}>返回书架</button>
    </div>
  {:else}
    {@const originSource = articleSourceText(article)}
    <div class="edge-fade edge-top" class:is-on={edgeFade} aria-hidden="true"></div>
    <div class="edge-fade edge-bottom" class:is-on={edgeFade} aria-hidden="true"></div>
    <div class="reader-column" class:is-sans={fontFamily === 'sans'} style="--reader-font-size: {fontSize}px;">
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
          {/if}
        </div>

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
          onpointerdown={() => {
            pointerPressedArticle = true;
            pointerSelecting = true;
            kbFocused = false;
            kbCursor = null;
            setHighlight('lo-kb-word', []);
          }}
          onfocus={handleArticleFocus}
          onblur={handleArticleBlur}
          onkeydown={handleArticleKeyDown}
          onclick={handleArticleClick}
        >
          {#each article.blocks as block, idx}
            {#if block.type === 'h1'}
              <h1 class="reader-block block-h1" class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{block.text}</h1>
            {:else if block.type === 'h2'}
              <h2 class="reader-block block-h2" class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{block.text}</h2>
            {:else if block.type === 'h3'}
              <h3 class="reader-block block-h3" class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{block.text}</h3>
            {:else if block.type === 'quote'}
              <blockquote class="reader-block block-quote" class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{block.text}</blockquote>
            {:else if block.type === 'pre'}
              <pre class="reader-block block-pre" class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{block.text}</pre>
            {:else if block.type === 'li'}
              <ul class="block-list"><li class="reader-block block-li" class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)} data-block-index={idx}>{block.text}</li></ul>
            {:else}
              <p
                class="reader-block block-p"
                class:is-dropcap={idx === firstParagraphIndex}
                class:is-reading={readingBlockIndex === idx} class:is-focus={readingFocus?.blocks.has(idx)}
                data-block-index={idx}
              >{block.text}</p>
            {/if}
          {/each}
        </article>
      </div>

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

    <!-- Floating reading dock: read aloud, focus, exercises in one pill; type settings on its own. -->
    <div class="reader-dock" role="group" aria-label="阅读工具">
      <div class="dock-pill">
        {#if hasTts}
          <StateButton
            class="dock-tts"
            mode={ttsState === 'playing' ? 'active' : ttsState === 'paused' ? 'paused' : 'idle'}
            icon={ttsState === 'playing' ? 'pause' : 'play'}
            size={30}
            label={ttsState === 'playing' ? '暂停' : ttsState === 'paused' ? '继续' : '朗读'}
            ariaLabel={ttsState === 'playing'
              ? '暂停朗读 (Space)'
              : ttsState === 'paused'
                ? '继续朗读 (Space)'
                : '朗读文章 (Space)'}
            onclick={togglePlayPause}
          />
          <button
            type="button"
            class="dock-btn dock-rate"
            aria-label={`朗读语速 ${ttsRate} 倍，点击切换`}
            title="切换朗读语速"
            onclick={cycleRate}
          >
            {ttsRate}×
          </button>
          {#if ttsState !== 'idle'}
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

        <button
          type="button"
          class="dock-btn"
          class:is-on={focusMode}
          aria-pressed={focusMode}
          aria-label="专注模式：淡化当前段以外的正文，J / K 换段"
          title="专注模式（J / K 换段）"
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

        <button
          type="button"
          class="dock-btn"
          aria-label="跳转到文章练习"
          title="跳转到文章练习"
          onclick={() => void scrollToExercises()}
        >
          <Icon name="sparkles" size={16} />
          <span class="dock-label">出题</span>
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
        >
          <span class="type-aa" aria-hidden="true">Aa</span>
        </button>

        {#if typePanelOpen}
          <div id="reader-type-panel" class="type-panel" role="group" aria-label="字号与字体">
            <div class="type-row">
              <span class="type-row-label" id="type-size-label">字号</span>
              <div class="stepper" role="group" aria-labelledby="type-size-label">
                <button
                  type="button"
                  class="stepper-btn"
                  aria-label="减小字号"
                  disabled={fontSize <= MIN_FONT_SIZE}
                  onclick={() => adjustFontSize(-1)}
                >
                  <Icon name="minus" size={14} />
                </button>
                <span class="stepper-value" aria-live="polite" aria-atomic="true">
                  <span class="stepper-num" bind:this={stepperNumEl}>{fontSize}</span>
                </span>
                <button
                  type="button"
                  class="stepper-btn"
                  aria-label="增大字号"
                  disabled={fontSize >= MAX_FONT_SIZE}
                  onclick={() => adjustFontSize(1)}
                >
                  <Icon name="plus" size={14} />
                </button>
              </div>
            </div>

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
    </div>
  {/if}
</div>

{#if toolbarOpen && toolbarRect && article && LoadedSelectionToolbar}
  <LoadedSelectionToolbar
    anchorRect={toolbarRect}
    copied={toolbarCopied}
    onTranslate={handleToolbarTranslate}
    onSpeak={handleToolbarSpeak}
    onCopy={handleToolbarCopy}
  />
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
    min-height: 100dvh;
    background: var(--paper);
    /* Room for the floating dock so the last lines never sit under it. */
    padding-bottom: 120px;
  }

  .reader-topbar {
    position: sticky;
    top: 0;
    z-index: 20;
    display: grid;
    grid-template-columns: 1fr minmax(0, auto) 1fr;
    align-items: center;
    gap: 10px;
    min-height: 54px;
    padding: 10px 32px;
    background: color-mix(in srgb, var(--paper) 88%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--rule);
  }

  .back-btn {
    justify-self: start;
    padding-left: 8px;
    padding-right: 12px;
  }

  .topbar-title {
    max-width: min(52vw, 560px);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-family: var(--serif);
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
    opacity: 0;
    transform: translateY(6px);
    transition:
      opacity 220ms ease,
      transform 220ms ease;
  }

  .topbar-title.is-shown {
    opacity: 1;
    transform: none;
  }

  /* ---- 底部悬浮工具栏 ---- */
  .reader-dock {
    position: fixed;
    left: 50%;
    bottom: calc(20px + env(safe-area-inset-bottom));
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 10px;
    translate: -50% 0;
    animation: dock-in 420ms cubic-bezier(0.2, 0.9, 0.3, 1.1);
  }

  @keyframes dock-in {
    from {
      opacity: 0;
      transform: translateY(18px) scale(0.96);
    }
  }

  .dock-pill,
  .type-btn {
    background: color-mix(in srgb, var(--card) 88%, transparent);
    backdrop-filter: blur(16px) saturate(1.2);
    -webkit-backdrop-filter: blur(16px) saturate(1.2);
    border: 1px solid var(--rule);
    box-shadow:
      var(--shadow-card),
      0 1px 0 color-mix(in srgb, #fff 40%, transparent) inset;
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
    background: var(--paper-2);
    color: var(--ink);
  }

  .dock-btn.is-on {
    background: var(--green-wash);
    color: var(--green-800);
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
    transition: background-color var(--duration-fast) ease;
  }

  .type-btn:hover,
  .type-btn.is-open {
    background: var(--green-wash);
  }

  .type-aa {
    font-family: var(--serif);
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
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .type-row-label {
    font-size: 13px;
    color: var(--ink-2);
  }

  .stepper {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: 99px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .stepper-btn {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    color: var(--ink);
  }

  .stepper-btn:hover:not(:disabled) {
    background: var(--card);
  }

  .stepper-btn:disabled {
    color: var(--ink-3);
    cursor: not-allowed;
  }

  .stepper-value {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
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
    max-width: 820px;
    margin: 16px auto 0;
    padding: 0 24px;
  }

  .reader-state {
    max-width: 820px;
    margin: 48px auto;
    padding: 0 24px;
    color: var(--ink-2);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .reader-column {
    max-width: 820px;
    margin: 0 auto;
    padding: 32px 24px 24px;
  }

  .reader-paper {
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 8px;
    padding: 42px 54px;
    box-shadow: var(--page-shadow);
    position: relative;
  }

  .reader-paper::before {
    content: '';
    position: absolute;
    inset: 10px;
    border: 1px solid var(--page-frame);
    border-radius: 4px;
    pointer-events: none;
  }

  .article-header {
    margin-bottom: 28px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--rule);
  }

  .article-title {
    margin: 0;
    font-family: var(--serif);
    font-size: clamp(24px, 3.5vw, 32px);
    font-weight: 600;
    font-variation-settings: 'opsz' 36;
    line-height: 1.25;
    letter-spacing: -0.015em;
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

  .reader-block {
    margin: 0 0 1.08em;
    padding: 2px 4px;
    margin-left: -4px;
    margin-right: -4px;
    overflow-wrap: anywhere;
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
      min-height: 50px;
      gap: 4px;
    }

    .back-btn {
      min-width: 36px;
      min-height: 36px;
      padding: 0;
      flex-shrink: 0;
    }

    .back-label {
      display: none;
    }

    .edge-top {
      height: 96px;
    }

    .edge-bottom {
      bottom: calc(var(--tabbar-height, 58px) + env(safe-area-inset-bottom));
    }

    .topbar-title {
      font-size: 14px;
      max-width: 62vw;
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
    font-family: var(--serif);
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
</style>
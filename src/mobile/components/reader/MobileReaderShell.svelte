<script module lang="ts">
  export interface ReaderLookupInfo {
    word: string;
    phonetic?: string;
    definition: string;
  }

  export type ReaderMaterialKind = 'pdf' | 'image' | 'text';

  export interface ReaderMaterialBlobLike {
    data?: ArrayBuffer | ArrayBufferView;
    mimeType?: string;
    mime?: string;
    type?: string;
  }

  export interface ReaderWordSelection {
    word: string;
    context: string;
    paragraphIndex: number;
    anchor: { left: number; top: number; width: number; height: number };
  }

  export type { ReaderParagraphToken } from './readerTokenizer';
  export { tokenizeReaderParagraph } from './readerTokenizer';
</script>

<script lang="ts">
  import { onDestroy, type Component } from 'svelte';
  import { androidBridge, type MobileFormFactor } from '../../bridge';
  import Icon from '../../../components/Icon.svelte';
  import ParagraphIndex from './ParagraphIndex.svelte';
  import MobilePdfCanvas from './MobilePdfCanvas.svelte';
  import MobileImageCanvas from './MobileImageCanvas.svelte';
  import MobileHtmlReader from './MobileHtmlReader.svelte';
  import { tokenizeReaderParagraph } from './readerTokenizer';
  import { openExternalLink } from '../../../lib';
  import MobileWordLookupPopover, {
    type IceWordQuestionContext
  } from './MobileWordLookupPopover.svelte';
  import {
    readReaderFontSize,
    readReaderPaperTone,
    type ReaderPaperTone
  } from './readerPrefs';

  interface Props {
    title: string;
    paragraphs: string[];
    /** Sanitized HTML source for HTML / web articles; rendered through a whitelist AST. */
    html?: string;
    subtitle?: string;
    comparing?: boolean;
    formFactor?: MobileFormFactor;
    /** Original material modality. PDF/image render the real original first; text keeps prose. */
    kind?: ReaderMaterialKind | string;
    articleId?: string;
    pdfBlob?: Blob | ReaderMaterialBlobLike | null;
    imageBlob?: Blob | ReaderMaterialBlobLike | null;
    initialProgress?: number;
    safeTop?: number;
    safeBottom?: number;
    focusMode?: boolean;
    fitWidth?: boolean;
    savedWords?: string[];
    /** Lazily loaded Ice panel component embedded in the tablet study rail. */
    icePanel?: Component<any> | null;
    /** Only the visible single pane may own the tablet study rail. */
    allowStudyRail?: boolean;
    resolveLookup?: (
      word: string,
      context: string
    ) => ReaderLookupInfo | null | Promise<ReaderLookupInfo | null>;
    vocabSaved?: boolean;
    onSpeakWord?: (word: string) => void;
    onToggleVocab?: (word: string, next: boolean) => void;
    onAskIce?: (context: IceWordQuestionContext, selection: ReaderWordSelection) => void;
    onBack?: () => void;
    onOpenSettings?: () => void;
    onSelectWord?: (selection: ReaderWordSelection | null) => void;
    onFocusParagraphChange?: (index: number) => void;
    /** 顶/底栏显隐变化（滚动收起或轻点切换）时通知外层，用于同步收起阅读标签栏。 */
    onChromeChange?: (visible: boolean) => void;
    /** Translate one English paragraph into Simplified Chinese. */
    translateParagraph?: (text: string, context?: string) => Promise<string> | string;
  }

  const READABLE_PARAGRAPH_RE = /[A-Za-z]{2,}/;

  function splitReadableSentences(text: string): string[] {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const matches = clean.match(/[^.!?。！？]+(?:[.!?。！？]+["'”’)\]]*|$)/g);
    const parts = (matches ?? [clean]).map((part) => part.trim()).filter(Boolean);
    return parts.length > 0 ? parts : [clean];
  }

  function describeTranslationError(error: unknown): string {
    const message = error instanceof Error ? error.message.trim() : '';
    if (!message) return '翻译暂时不可用，请稍后重试';
    if (/^aborted$/i.test(error instanceof Error ? error.name : '')) return '翻译已取消';
    if (/no-key|还没有设置 AI|未配置 AI|没有可用的翻译/i.test(message)) {
      return '还没有可用的翻译引擎，请先连接电脑伴侣或配置 AI 接口';
    }
    return message;
  }

  const FOCUS_KEY = 'lo.mobile.reader.focus.v1';
  const FIT_KEY = 'lo.mobile.reader.fit.v1';
  const RAIL_KEY = 'lo.mobile.reader.rail.v1';
  const ICE_QUICK_PROMPTS = [
    '解释这篇文章的核心观点',
    '用简单的语言讲讲难句',
    '给我出 3 道自测题'
  ];

  type RailTab = 'lookup' | 'outline' | 'ice';

  function readStoredRail(): boolean {
    try {
      const raw = localStorage.getItem(RAIL_KEY);
      if (raw === '0') return false;
      if (raw === '1') return true;
    } catch {
      // storage unavailable
    }
    return true;
  }

  function readStoredFlag(key: string, fallback = false): boolean {
    try {
      const raw = localStorage.getItem(key);
      if (raw === '1') return true;
      if (raw === '0') return false;
    } catch {
      // storage unavailable
    }
    return fallback;
  }

  let {
    title,
    paragraphs,
    html = '',
    subtitle = '',
    comparing = false,
    formFactor = 'phone',
    kind = 'text',
    articleId = '',
    pdfBlob = null,
    imageBlob = null,
    initialProgress = 0,
    safeTop = 0,
    safeBottom = 0,
    focusMode = $bindable(readStoredFlag(FOCUS_KEY, false)),
    fitWidth = $bindable(readStoredFlag(FIT_KEY, false)),
    savedWords = [],
    icePanel = null,
    allowStudyRail = true,
    resolveLookup,
    vocabSaved = false,
    onSpeakWord,
    onToggleVocab,
    onAskIce,
    onBack,
    onOpenSettings,
    onSelectWord,
    onFocusParagraphChange,
    onChromeChange,
    translateParagraph
  }: Props = $props();

  let chromeVisible = $state(true);
  let paperTone = $state<ReaderPaperTone>(readReaderPaperTone());
  let fontSizePx = $state<number>(readReaderFontSize());
  let scrollEl = $state<HTMLDivElement | null>(null);
  let stageEl = $state<HTMLDivElement | null>(null);
  let progress = $state(0);
  let lastScrollTop = 0;
  let revealDelta = 0;
  let activeParagraph = $state(0);
  let selection = $state<ReaderWordSelection | null>(null);
  let nearParagraphs = $state<Set<number>>(new Set());
  let lazyReady = $state(false);
  let highlightedWordEl: HTMLElement | null = null;
  let articleEl = $state<HTMLElement | null>(null);
  let lookup = $state<ReaderLookupInfo | null>(null);
  let lookupPending = $state(false);
  let lookupToken = 0;
  let showCanvas = $state(true);
  let canvasPage = $state(1);
  let canvasTotal = $state(0);

  // 平板伴学栏（查词 / 段落 / 问 Ice）
  let railOpen = $state(readStoredRail());
  let railTab = $state<RailTab>('lookup');
  let manualQuery = $state('');
  let manualWord = $state('');
  let manualLookup = $state<ReaderLookupInfo | null>(null);
  let manualPending = $state(false);
  let manualToken = 0;
  let iceContext = $state<{ label: string; detail?: string } | null>(null);
  let iceMounted = $state(false);

  // 逐段中文翻译与全文朗读
  let translateOn = $state(false);
  let translations = $state<Record<number, string>>({});
  let translationPending = $state<Record<number, boolean>>({});
  let translationError = $state('');
  let translationToken = 0;
  let speaking = $state(false);
  let speakingIndex = $state<number | null>(null);
  let readError = $state('');
  let readToken = 0;

  const hasHtml = $derived(Boolean(html.trim()));
  const translatableIndexes = $derived.by(() => {
    const indexes: number[] = [];
    paragraphs.forEach((paragraph, index) => {
      if (READABLE_PARAGRAPH_RE.test(paragraph)) indexes.push(index);
    });
    return indexes;
  });
  const translatableSet = $derived(new Set(translatableIndexes));
  const hasTranslatable = $derived(translatableIndexes.length > 0);
  const canTranslate = $derived(hasTranslatable && Boolean(translateParagraph));

  function showTranslationFor(index: number): boolean {
    if (!translateOn || !translatableSet.has(index)) return false;
    return Boolean(translations[index] || translationPending[index]);
  }

  const originalKind = $derived.by<'pdf' | 'image' | null>(() => {
    const raw = String(kind ?? '').toLowerCase();
    if (raw === 'pdf') return 'pdf';
    if (raw === 'image') return 'image';
    if (pdfBlob) return 'pdf';
    if (imageBlob) return 'image';
    return null;
  });

  const hasOriginal = $derived(
    originalKind === 'pdf'
      ? Boolean(pdfBlob || articleId)
      : originalKind === 'image'
        ? Boolean(imageBlob || articleId)
        : false
  );

  const canvasActive = $derived(hasOriginal && showCanvas);

  let showIndex = $state<boolean | null>(null);
  const railAvailable = $derived(
    formFactor === 'tablet-landscape' && !comparing && allowStudyRail
  );
  const useRail = $derived(railAvailable && railOpen);
  const canRailOutline = $derived(!canvasActive && paragraphs.length > 1);
  const canIndex = $derived(
    !canvasActive && !comparing && formFactor === 'tablet-portrait' && paragraphs.length > 1
  );
  const indexed = $derived(canIndex && (showIndex ?? false));
  let pins = $state<number[]>([]);

  const savedList = $derived(
    [...new Set(savedWords.map((word) => word.trim().toLowerCase()).filter(Boolean))]
  );
  const savedListSet = $derived(new Set(savedList));
  const railWord = $derived(selection?.word ?? manualWord);
  const railPhonetic = $derived(selection ? lookup?.phonetic : manualLookup?.phonetic);
  const railDefinition = $derived(
    selection
      ? lookupPending
        ? '正在查词…'
        : lookup?.definition ?? '离线词典未命中该词'
      : manualPending
        ? '正在查词…'
        : manualLookup?.definition ?? (resolveLookup ? '离线词典未命中该词' : '当前环境暂未接入离线词典')
  );
  const railContext = $derived(selection?.context ?? '');

  function isRailWordSaved(word: string): boolean {
    if (!word) return false;
    const key = word.trim().toLowerCase();
    if (selection && selection.word.trim().toLowerCase() === key) return vocabSaved || savedListSet.has(key);
    return savedListSet.has(key);
  }

  function jumpToParagraph(index: number) {
    const target = scrollEl?.querySelector<HTMLElement>(`[data-para-index="${index}"]`);
    if (!target) return;
    activeParagraph = index;
    onFocusParagraphChange?.(index);
    target.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    androidBridge.haptic('selection');
  }

  function toggleSourceView() {
    showCanvas = !showCanvas;
    androidBridge.haptic('toggle');
    if (!showCanvas) onFocusParagraphChange?.(activeParagraph);
  }

  function handleCanvasProgress(value: number) {
    if (!Number.isFinite(value)) return;
    progress = Math.min(1, Math.max(0, value));
  }

  function handleCanvasPageChange(nextPage: number, total: number) {
    const prevPage = canvasPage;
    canvasPage = Math.max(1, Math.floor(nextPage));
    canvasTotal = Math.max(0, Math.floor(total));
    if (prevPage !== canvasPage && chromeVisible) {
      chromeVisible = false;
    }
  }

  const hasIntersectionObserver = typeof IntersectionObserver !== 'undefined';
  const LAZY_WORDIFY_MIN_PARAS = 24;
  const LAZY_WORDIFY_SEED = 4;
  const LAZY_WORDIFY_MARGIN = '600px 0px 600px 0px';
  const lazyWordify = $derived(
    !hasHtml && paragraphs.length > LAZY_WORDIFY_MIN_PARAS && hasIntersectionObserver
  );
  const progressPercent = $derived(Math.round(progress * 100));

  function shouldWordify(index: number): boolean {
    if (!lazyWordify) return true;
    if (!lazyReady && index < LAZY_WORDIFY_SEED) return true;
    return nearParagraphs.has(index);
  }

  $effect(() => {
    const value = focusMode;
    try {
      localStorage.setItem(FOCUS_KEY, value ? '1' : '0');
    } catch {
      // storage unavailable
    }
  });

  $effect(() => {
    const value = fitWidth;
    try {
      localStorage.setItem(FIT_KEY, value ? '1' : '0');
    } catch {
      // storage unavailable
    }
  });

  $effect(() => {
    const value = railOpen;
    try {
      localStorage.setItem(RAIL_KEY, value ? '1' : '0');
    } catch {
      // storage unavailable
    }
  });

  $effect(() => {
    if (!canRailOutline && railTab === 'outline') railTab = 'lookup';
  });

  $effect(() => {
    const count = paragraphs.length;
    const tracksParagraph = focusMode || indexed || (railAvailable && canRailOutline);
    if (!tracksParagraph || !scrollEl || count === 0 || !hasIntersectionObserver) return;
    const root = scrollEl;
    const paras = Array.from(root.querySelectorAll<HTMLElement>('.m-reader-para'));
    if (paras.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        let best: { index: number; ratio: number } | null = null;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target as HTMLElement;
          const idx = Number(target.dataset.paraIndex ?? -1);
          if (idx < 0) continue;
          if (!best || entry.intersectionRatio > best.ratio) {
            best = { index: idx, ratio: entry.intersectionRatio };
          }
        }
        if (best && best.index !== activeParagraph) {
          activeParagraph = best.index;
          onFocusParagraphChange?.(best.index);
        }
      },
      {
        root,
        rootMargin: '-40% 0px -40% 0px',
        threshold: [0, 0.5]
      }
    );
    for (const node of paras) observer.observe(node);
    return () => observer.disconnect();
  });

  $effect(() => {
    const lazy = lazyWordify;
    const count = paragraphs.length;
    if (!lazy || !scrollEl || count === 0) {
      lazyReady = false;
      nearParagraphs = new Set();
      return;
    }
    const root = scrollEl;
    const observer = new IntersectionObserver(
      (changes) => {
        if (changes.length === 0) return;
        lazyReady = true;
        const next = new Set(nearParagraphs);
        for (const change of changes) {
          const target = change.target as HTMLElement;
          const idx = Number(target.dataset.paraIndex ?? -1);
          if (idx < 0) continue;
          if (change.isIntersecting) next.add(idx);
          else next.delete(idx);
        }
        nearParagraphs = next;
      },
      { root, rootMargin: LAZY_WORDIFY_MARGIN, threshold: 0 }
    );
    lazyReady = false;
    nearParagraphs = new Set();
    const paras = Array.from(root.querySelectorAll<HTMLElement>('.m-reader-para[data-para-index]'));
    for (const node of paras) observer.observe(node);
    return () => observer.disconnect();
  });

  $effect(() => {
    const el = articleEl;
    if (!el) return;
    el.addEventListener('click', handleArticleClick);
    return () => el.removeEventListener('click', handleArticleClick);
  });

  function updateProgress() {
    const el = scrollEl;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const next = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
    if (next !== progress) progress = next;
  }

  function updateActiveParagraphByScroll() {
    const el = scrollEl;
    if (!el) return;
    const paras = Array.from(el.querySelectorAll<HTMLElement>('.m-reader-para'));
    if (paras.length === 0) return;
    const midpoint = el.scrollTop + el.clientHeight / 2;
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    paras.forEach((node, idx) => {
      const center = node.offsetTop + node.offsetHeight / 2;
      const distance = Math.abs(center - midpoint);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = idx;
      }
    });
    if (bestIndex !== activeParagraph) {
      activeParagraph = bestIndex;
      onFocusParagraphChange?.(bestIndex);
    }
  }

  function handleScroll() {
    const el = scrollEl;
    if (!el) return;
    updateProgress();
    const delta = el.scrollTop - lastScrollTop;
    lastScrollTop = el.scrollTop;
    if (delta > 0) {
      revealDelta = 0;
      if (delta > 6 && chromeVisible) chromeVisible = false;
    } else if (delta < 0 && !chromeVisible) {
      revealDelta += delta;
      if (revealDelta <= -12) {
        revealDelta = 0;
        chromeVisible = true;
      }
    }
    if ((focusMode || indexed || (railAvailable && canRailOutline)) && !hasIntersectionObserver) {
      updateActiveParagraphByScroll();
    }
  }

  function toggleChrome() {
    chromeVisible = !chromeVisible;
    revealDelta = 0;
    androidBridge.haptic('selection');
  }

  $effect(() => {
    onChromeChange?.(chromeVisible);
  });

  function handleStageClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('.m-reader-word')) return;
    if (target?.closest('button, input, select, textarea, a, label')) return;
    if (selection) {
      closeLookup();
      return;
    }
    const stage = stageEl;
    if (stage) {
      const rect = stage.getBoundingClientRect();
      if (rect.width > 0) {
        const relX = (e.clientX - rect.left) / rect.width;
        if (relX < 0.18 || relX > 0.82) return;
      }
    }
    toggleChrome();
  }

  function handleBack() {
    androidBridge.haptic('tap');
    onBack?.();
  }

  function toggleFitWidth() {
    fitWidth = !fitWidth;
    androidBridge.haptic('toggle');
  }

  function revealProse() {
    if (!canvasActive) return;
    showCanvas = false;
    onFocusParagraphChange?.(activeParagraph);
  }

  async function startTranslations() {
    if (!translateParagraph || !hasTranslatable) return;
    const token = ++translationToken;
    translationError = '';
    translationPending = {};
    const queue = translatableIndexes.filter((index) => !translations[index]);
    if (queue.length === 0) return;
    const worker = async () => {
      while (queue.length > 0) {
        if (token !== translationToken) return;
        const index = queue.shift()!;
        translationPending = { ...translationPending, [index]: true };
        try {
          const value = await translateParagraph(paragraphs[index] ?? '', title);
          if (token !== translationToken) return;
          const cleaned = String(value ?? '').trim();
          if (!cleaned) {
            translationError = '这一段的译文为空，可以稍后重试';
            translationToken += 1;
            translationPending = {};
            queue.length = 0;
            return;
          }
          translations = { ...translations, [index]: cleaned };
        } catch (error) {
          if (token !== translationToken) return;
          translationError = describeTranslationError(error);
          translationToken += 1;
          translationPending = {};
          queue.length = 0;
          return;
        } finally {
          if (token === translationToken) {
            const nextPending = { ...translationPending };
            delete nextPending[index];
            translationPending = nextPending;
          }
        }
      }
    };
    await Promise.all([worker(), worker()]);
  }

  function toggleTranslation() {
    if (!canTranslate) return;
    androidBridge.haptic('toggle');
    if (translateOn) {
      translateOn = false;
      translationToken += 1;
      translationPending = {};
      return;
    }
    revealProse();
    translateOn = true;
    void startTranslations();
  }

  function retryTranslation() {
    if (!canTranslate) return;
    androidBridge.haptic('tap');
    if (!translateOn) translateOn = true;
    void startTranslations();
  }

  function scrollToParagraphCenter(index: number) {
    const target = scrollEl?.querySelector<HTMLElement>(`[data-para-index="${index}"]`);
    target?.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'smooth' });
  }

  function stopReadAloud(notify = true) {
    const wasActive = speaking || speakingIndex !== null;
    readToken += 1;
    if (wasActive) androidBridge.stopSpeaking();
    speaking = false;
    speakingIndex = null;
    if (notify && wasActive) androidBridge.haptic('toggle');
  }

  async function toggleReadAloud() {
    if (!hasTranslatable) return;
    if (speaking) {
      stopReadAloud();
      return;
    }
    androidBridge.haptic('toggle');
    readError = '';
    revealProse();
    if (selection) closeLookup();
    const token = ++readToken;
    speaking = true;
    const startAt = translatableIndexes.findIndex((index) => index >= activeParagraph);
    const order = startAt >= 0 ? translatableIndexes.slice(startAt) : translatableIndexes;
    for (const index of order) {
      if (token !== readToken) return;
      const source = (paragraphs[index] ?? '').trim();
      if (!source) continue;
      speakingIndex = index;
      activeParagraph = index;
      onFocusParagraphChange?.(index);
      scrollToParagraphCenter(index);
      for (const sentence of splitReadableSentences(source)) {
        if (token !== readToken) return;
        let result: { ok: boolean; error?: string };
        try {
          result = await androidBridge.speakEnglish(sentence, { voiceId: 'ljspeech', rate: 1 });
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : '朗读失败' };
        }
        if (token !== readToken) return;
        if (!result?.ok) {
          readError = result?.error?.trim() || '当前环境暂不支持朗读';
          speaking = false;
          speakingIndex = null;
          return;
        }
      }
    }
    if (token !== readToken) return;
    speaking = false;
    speakingIndex = null;
  }

  function toggleFocusMode() {
    focusMode = !focusMode;
    androidBridge.haptic('toggle');
    if (focusMode) onFocusParagraphChange?.(activeParagraph);
  }

  function handleHtmlLink(href: string) {
    const value = href.trim();
    if (!value) return;
    if (value.startsWith('#')) {
      const id = value.slice(1);
      const target = id ? scrollEl?.querySelector<HTMLElement>(`[id="${id}"]`) : null;
      if (target) {
        target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        androidBridge.haptic('selection');
      }
      return;
    }
    if (androidBridge.openExternal(value)) {
      androidBridge.haptic('tap');
      return;
    }
    void openExternalLink(value)
      .then(() => androidBridge.haptic('tap'))
      .catch(() => {});
  }

  function setHighlightedWord(el: HTMLElement | null) {
    if (highlightedWordEl && highlightedWordEl !== el) {
      highlightedWordEl.classList.remove('is-selected');
    }
    highlightedWordEl = el;
    if (el) el.classList.add('is-selected');
  }

  function handleArticleClick(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    const wordEl = target?.closest<HTMLElement>('.m-reader-word');
    if (!wordEl) return;
    const blockEl = wordEl.closest<HTMLElement>('[data-para-index]');
    const index = Number(blockEl?.dataset.paraIndex ?? -1);
    if (index < 0) return;
    const word = wordEl.dataset.word ?? wordEl.textContent ?? '';
    if (!word) return;
    handleWordClick(event, word, paragraphs[index] ?? '', index);
  }

  function handleWordClick(
    e: MouseEvent,
    word: string,
    context: string,
    paragraphIndex: number
  ) {
    e.stopPropagation();
    const target = e.target as HTMLElement | null;
    const el = target?.closest<HTMLElement>('.m-reader-word') ?? (e.currentTarget as HTMLElement);
    setHighlightedWord(el);
    const rect = el.getBoundingClientRect();
    const next: ReaderWordSelection = {
      word,
      context,
      paragraphIndex,
      anchor: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      }
    };
    selection = next;
    onSelectWord?.(next);
    androidBridge.haptic('selection');
    if (useRail) {
      railTab = 'lookup';
      manualToken += 1;
      manualWord = '';
      manualLookup = null;
      manualPending = false;
    }
    lookupToken += 1;
    const token = lookupToken;
    const result = resolveLookup ? resolveLookup(word, context) : null;
    if (result && typeof (result as Promise<ReaderLookupInfo | null>).then === 'function') {
      lookup = null;
      lookupPending = true;
      void Promise.resolve(result)
        .then((value) => {
          if (token !== lookupToken) return;
          lookupPending = false;
          lookup = value;
        })
        .catch(() => {
          if (token !== lookupToken) return;
          lookupPending = false;
          lookup = null;
        });
    } else {
      lookupPending = false;
      lookup = result as ReaderLookupInfo | null;
    }
  }

  function closeLookup() {
    if (!selection) return;
    lookupToken += 1;
    lookupPending = false;
    selection = null;
    lookup = null;
    setHighlightedWord(null);
    onSelectWord?.(null);
  }

  function handleSpeakWord(wordOverride?: string) {
    const word = wordOverride ?? selection?.word ?? lookup?.word ?? manualWord;
    if (word) {
      if (speaking) stopReadAloud(false);
      androidBridge.haptic('tap');
      onSpeakWord?.(word);
    }
  }

  function handleToggleVocab(next: boolean, wordOverride?: string) {
    const word = wordOverride ?? selection?.word ?? lookup?.word ?? manualWord;
    if (!word) return;
    androidBridge.haptic('toggle');
    onToggleVocab?.(word, next);
  }

  function handleAskIce(ctx: IceWordQuestionContext) {
    if (!selection) return;
    onAskIce?.(ctx, selection);
  }

  function syntheticSelection(word: string, context: string): ReaderWordSelection {
    return {
      word,
      context,
      paragraphIndex: activeParagraph,
      anchor: { left: 0, top: 0, width: 0, height: 0 }
    };
  }

  function toggleRail() {
    if (!railAvailable) return;
    railOpen = !railOpen;
    androidBridge.haptic('toggle');
  }

  function selectRailTab(next: RailTab) {
    if (next === 'outline' && !canRailOutline) return;
    if (next === 'ice' && !icePanel) {
      const paragraph = paragraphs[activeParagraph]?.trim() ?? '';
      const prompt = paragraph
        ? `我在读《${title}》第 ${activeParagraph + 1} 段：“${paragraph}”。请帮我理解这段话的意思、结构和表达。`
        : `请帮我梳理《${title}》的核心观点和结构。`;
      onAskIce?.(
        {
          word: title,
          definition: '',
          quote: paragraph,
          prompt,
          label: `阅读：${title}`
        },
        selection ?? syntheticSelection(title, paragraph)
      );
      return;
    }
    if (next !== railTab) androidBridge.haptic('selection');
    railTab = next;
    if (next === 'ice') iceMounted = true;
  }

  function askIceForWord() {
    const word = railWord.trim();
    if (!word) return;
    const definition = railDefinition || '离线词典未命中';
    const quote = railContext.trim();
    const prompt = quote
      ? `我在阅读时遇到单词「${word}」（${definition}）。原文语境是：“${quote}”。请结合语境帮我讲讲这个词的用法、搭配和近义表达。`
      : `我在阅读时遇到单词「${word}」（${definition}）。请帮我讲讲这个词的用法、搭配和近义表达。`;
    const ctx: IceWordQuestionContext = {
      word,
      phonetic: railPhonetic || undefined,
      definition,
      quote,
      prompt,
      label: `查词：${word}`
    };
    if (icePanel) {
      iceMounted = true;
      iceContext = { label: ctx.label, detail: prompt };
      railTab = 'ice';
      androidBridge.haptic('tap');
      return;
    }
    onAskIce?.(ctx, selection ?? syntheticSelection(word, quote));
  }

  function askIceAboutParagraph() {
    if (!icePanel) return;
    const paragraph = paragraphs[activeParagraph]?.trim() ?? '';
    const prompt = paragraph
      ? `我正在读《${title}》第 ${activeParagraph + 1} 段：“${paragraph}”。请帮我理解这段话的意思、结构和表达，并指出值得注意的用法。`
      : `我正在读《${title}》，请帮我梳理这篇文章的核心观点和结构。`;
    iceContext = {
      label: paragraph ? `第 ${activeParagraph + 1} / ${paragraphs.length} 段` : title,
      detail: prompt
    };
    iceMounted = true;
    railTab = 'ice';
    androidBridge.haptic('tap');
  }

  function handleManualSubmit(event: SubmitEvent) {
    event.preventDefault();
    const word = manualQuery.trim();
    if (!word) return;
    runManualLookup(word);
  }

  function runManualLookup(rawWord: string) {
    const word = rawWord.trim();
    if (!word) return;
    androidBridge.haptic('selection');
    selection = null;
    lookup = null;
    lookupPending = false;
    lookupToken += 1;
    setHighlightedWord(null);
    onSelectWord?.(null);
    manualQuery = word;
    manualWord = word;
    manualLookup = null;
    manualToken += 1;
    const token = manualToken;
    const result = resolveLookup ? resolveLookup(word, '') : null;
    if (result && typeof (result as Promise<ReaderLookupInfo | null>).then === 'function') {
      manualPending = true;
      void Promise.resolve(result)
        .then((value) => {
          if (token !== manualToken) return;
          manualPending = false;
          manualLookup = value;
        })
        .catch(() => {
          if (token !== manualToken) return;
          manualPending = false;
          manualLookup = null;
        });
    } else {
      manualPending = false;
      manualLookup = result as ReaderLookupInfo | null;
    }
  }

  function handleSavedWordPick(word: string) {
    runManualLookup(word);
  }

  function clearRailLookup() {
    androidBridge.haptic('selection');
    manualToken += 1;
    manualPending = false;
    manualQuery = '';
    manualWord = '';
    manualLookup = null;
    if (selection) closeLookup();
  }

  function isDimmed(index: number): boolean {
    if (!focusMode) return false;
    if (selection && selection.paragraphIndex === index) return false;
    return index !== activeParagraph;
  }

  let articleKey = '';
  $effect(() => {
    const key = `${articleId}|${title}|${paragraphs.length}`;
    if (articleKey && key !== articleKey) {
      setHighlightedWord(null);
      lazyReady = false;
      nearParagraphs = new Set();
      translateOn = false;
      translations = {};
      translationPending = {};
      translationError = '';
      translationToken += 1;
      readError = '';
      if (speaking) stopReadAloud(false);
    }
    articleKey = key;
  });

  onDestroy(() => {
    translationToken += 1;
    readToken += 1;
    if (speaking) androidBridge.stopSpeaking();
  });
</script>

<div
  class="m-reader-shell"
  class:has-index={indexed}
  class:has-rail={useRail}
  class:has-canvas={canvasActive}
  class:is-chrome-hidden={!chromeVisible}
  class:is-focus={focusMode}
  class:is-fit-width={fitWidth}
  class:is-split-pane={formFactor === 'tablet-landscape'}
  data-paper-tone={canvasActive ? 'sky' : paperTone}
  data-reader-layout={formFactor}
  style={`--m-reader-safe-top: calc(var(--m-safe-top) + ${safeTop}px); --m-reader-safe-bottom: calc(var(--m-safe-bottom) + ${safeBottom}px); --m-reader-fs: ${fontSizePx}px;`}
>
  <div class="m-reader-main">
    <div class="m-reader-progress-track" aria-hidden="true">
      <div
        class="m-reader-progress-fill"
        data-progress={progress.toFixed(3)}
        style:transform={`scaleX(${progress})`}
      ></div>
    </div>

    <header class="m-reader-topbar m-glass-pill">
      <button
        type="button"
        class="m-reader-icon-btn m-pressable"
        aria-label="返回"
        onclick={handleBack}
      >
        <Icon name="back" size={20} />
      </button>

      <div class="m-reader-heading">
        <div class="m-reader-title">{title}</div>
        {#if subtitle}
          <div class="m-reader-subtitle">{subtitle}</div>
        {/if}
      </div>

      {#if canTranslate}
        <button
          type="button"
          class="m-reader-translate-toggle m-pressable"
          class:is-on={translateOn}
          data-action="toggle-translation"
          aria-pressed={translateOn}
          aria-label={translateOn ? '隐藏逐段中文翻译' : '显示逐段中文翻译'}
          onclick={toggleTranslation}
        >
          <Icon name="translate" size={14} />
          <span>翻译</span>
        </button>
      {/if}
      {#if hasTranslatable}
        <button
          type="button"
          class="m-reader-read-toggle m-pressable"
          class:is-on={speaking}
          data-action="toggle-read-aloud"
          aria-pressed={speaking}
          aria-label={speaking ? '停止朗读' : '朗读全文'}
          onclick={toggleReadAloud}
        >
          <Icon name={speaking ? 'stop' : 'volume'} size={14} />
          <span>{speaking ? '停止' : '朗读'}</span>
        </button>
      {/if}

      {#if railAvailable}
        <button
          type="button"
          class="m-reader-rail-toggle m-pressable"
          class:is-on={railOpen}
          data-action="toggle-rail"
          aria-pressed={railOpen}
          aria-label={railOpen ? '收起伴学栏' : '展开伴学栏'}
          onclick={toggleRail}
        >
          <Icon name="sparkles" size={14} />
          <span>伴学</span>
        </button>
      {/if}
      {#if canIndex}
        <button
          type="button"
          class="m-reader-para-toggle m-pressable"
          class:is-on={indexed}
          aria-pressed={indexed}
          onclick={() => (showIndex = !indexed)}
        >段落</button>
      {/if}
      {#if hasOriginal}
        <button
          type="button"
          class="m-reader-source-toggle m-pressable"
          class:is-on={!canvasActive}
          aria-pressed={canvasActive}
          aria-label={canvasActive ? '切换到纯文本提要' : '切换到原文画布'}
          onclick={toggleSourceView}
        >
          <Icon name={originalKind === 'image' ? 'image' : 'note'} size={14} />
          <span>{canvasActive ? '纯文本提要' : '原文画布'}</span>
        </button>
      {/if}

      {#if !canvasActive}
        <button
          type="button"
          class="m-reader-fit-toggle m-pressable"
          class:is-on={fitWidth}
          aria-pressed={fitWidth}
          aria-label={fitWidth ? '恢复舒适行宽' : '适应文字宽度'}
          onclick={toggleFitWidth}
        >
          <Icon name="columns" size={14} />
          <span>适应宽度</span>
        </button>
      {/if}
    </header>

    {#if indexed}
      <div class="m-reader-index-host">
        <ParagraphIndex
          {paragraphs}
          bind:pins
          active={activeParagraph}
          onJump={jumpToParagraph}
          onClose={() => (showIndex = false)}
        />
      </div>
    {/if}

    <div class="m-reader-stage" role="presentation" bind:this={stageEl} onclick={handleStageClick}>
      {#if canvasActive && originalKind}
        <div class="m-reader-canvas-host" data-reader-mode="canvas" data-reader-kind={originalKind}>
          {#if originalKind === 'pdf'}
            <MobilePdfCanvas
              {articleId}
              blob={pdfBlob}
              {title}
              {initialProgress}
              onProgress={handleCanvasProgress}
              onPageChange={handleCanvasPageChange}
            />
          {:else}
            <MobileImageCanvas
              {articleId}
              blob={imageBlob}
              {title}
              {initialProgress}
              onProgress={handleCanvasProgress}
            />
          {/if}
        </div>
      {:else}
        <div
          class="m-reader-scroll"
          class:is-focus={focusMode}
          bind:this={scrollEl}
          onscroll={handleScroll}
        >
          {#if translateOn && translationError}
            <div class="m-reader-tool-banner" data-translation-error role="alert">
              <span>{translationError}</span>
              <button
                type="button"
                class="m-reader-banner-btn m-pressable"
                data-action="retry-translation"
                onclick={retryTranslation}
              >重试</button>
            </div>
          {/if}
          {#if readError}
            <div class="m-reader-tool-banner is-warn" data-read-error role="status">
              <span>{readError}</span>
              <button
                type="button"
                class="m-reader-banner-btn m-pressable"
                data-action="dismiss-read-error"
                onclick={() => (readError = '')}
              >知道了</button>
            </div>
          {/if}
          <article
            class="m-reader-article"
            class:is-html={hasHtml}
            bind:this={articleEl}
          >
            {#if hasHtml}
              <MobileHtmlReader
                {html}
                {title}
                {activeParagraph}
                {focusMode}
                translationOn={translateOn}
                {translations}
                {translationPending}
                readingParagraph={speaking ? speakingIndex : null}
                selectedParagraphIndex={selection?.paragraphIndex ?? null}
                onWordClick={handleWordClick}
                onLink={handleHtmlLink}
              />
            {:else}
              {#each paragraphs as paragraph, index (index)}
                <p
                  class="m-reader-para"
                  class:is-dimmed={isDimmed(index)}
                  class:is-reading={speaking && speakingIndex === index}
                  class:has-translation={showTranslationFor(index)}
                  data-para-index={index}
                >
                  {#if shouldWordify(index)}
                    {#each tokenizeReaderParagraph(paragraph) as token, tokenIndex (tokenIndex)}
                      {#if token.isWord}
                        <span
                          class="m-reader-word"
                          data-word={token.text}
                          class:space-before={token.before}
                          class:space-after={token.after}
                        >{token.text}</span>
                      {:else}{token.text}{/if}
                    {/each}
                  {:else}{paragraph}{/if}
                </p>
                {#if translateOn && translatableSet.has(index)}
                  {#if translations[index]}
                    <div
                      class="m-reader-translation"
                      class:is-dimmed={isDimmed(index)}
                      lang="zh-CN"
                      data-translation-index={index}
                    >{translations[index]}</div>
                  {:else if translationPending[index]}
                    <div
                      class="m-reader-translation is-pending"
                      lang="zh-CN"
                      data-translation-index={index}
                      role="status"
                    >正在翻译…</div>
                  {/if}
                {/if}
              {/each}
            {/if}
          </article>
        </div>
      {/if}
    </div>

    <footer class="m-reader-bottombar">
      {#if canvasActive}
        <div class="m-reader-canvas-bar m-glass-pill">
          <div class="m-reader-canvas-meta">
            <span class="m-reader-focus-icon" aria-hidden="true">
              <Icon name={originalKind === 'pdf' ? 'note' : 'image'} size={15} />
            </span>
            <span class="m-reader-bar-label">
              {originalKind === 'pdf'
                ? `原版 PDF · 第 ${canvasPage} / ${canvasTotal || '…'} 页`
                : '高清原图'}
            </span>
          </div>
          <span class="m-reader-progress-text" aria-hidden="true">{progressPercent}%</span>
        </div>
      {:else}
        <button
          type="button"
          class="m-reader-focus-ball m-glass-pill m-pressable"
          class:is-on={focusMode}
          data-action="toggle-focus"
          aria-pressed={focusMode}
          aria-label={`${focusMode ? '关闭聚焦阅读' : '开启聚焦阅读'}，已读 ${progressPercent}%`}
          onclick={toggleFocusMode}
        >
          {#if progress > 0.001}
            <svg class="m-reader-focus-ring" viewBox="0 0 44 44" aria-hidden="true">
              <circle
                cx="22"
                cy="22"
                r="20.5"
                stroke-dasharray={`${(progress * 128.8).toFixed(1)} 128.8`}
              />
            </svg>
          {/if}
          <Icon name="eye" size={18} />
        </button>
      {/if}
    </footer>
  </div>

  {#if railAvailable}
    <aside
      class="m-reader-rail"
      class:is-hidden={!railOpen}
      aria-label="伴学与查词"
      data-region="study-rail"
    >
      <div class="m-rail-tabs" role="tablist" aria-label="伴学工具">
        <button
          type="button"
          role="tab"
          class="m-rail-tab m-pressable"
          class:is-active={railTab === 'lookup'}
          aria-selected={railTab === 'lookup'}
          data-rail-tab="lookup"
          onclick={() => selectRailTab('lookup')}
        >查词</button>
        {#if canRailOutline}
          <button
            type="button"
            role="tab"
            class="m-rail-tab m-pressable"
            class:is-active={railTab === 'outline'}
            aria-selected={railTab === 'outline'}
            data-rail-tab="outline"
            onclick={() => selectRailTab('outline')}
          >段落</button>
        {/if}
        <button
          type="button"
          role="tab"
          class="m-rail-tab m-pressable"
          class:is-active={railTab === 'ice'}
          aria-selected={railTab === 'ice'}
          data-rail-tab="ice"
          onclick={() => selectRailTab('ice')}
        >
          <Icon name="sparkles" size={14} />
          <span>问 Ice</span>
        </button>
      </div>

      <div class="m-rail-body">
        <section class="m-rail-panel" data-rail-panel="lookup" hidden={railTab !== 'lookup'}>
          <form class="m-rail-search" onsubmit={handleManualSubmit}>
            <input
              type="search"
              data-rail-lookup-input
              aria-label="输入单词查词"
              placeholder="输入单词查词"
              bind:value={manualQuery}
            />
            <button type="submit" data-rail-lookup-submit disabled={!manualQuery.trim()}>查词</button>
          </form>

          {#if railWord}
            <section class="m-rail-word-card" data-rail-lookup-word={railWord}>
              <div class="m-rail-word-head">
                <div class="m-rail-word-title">
                  <strong>{railWord}</strong>
                  {#if railPhonetic}
                    <span class="m-rail-phonetic">{railPhonetic}</span>
                  {/if}
                </div>
                <div class="m-rail-word-actions">
                  <button
                    type="button"
                    class="m-rail-icon-btn m-pressable"
                    data-action="rail-speak-word"
                    aria-label={`朗读 ${railWord}`}
                    onclick={() => handleSpeakWord(railWord)}
                  >
                    <Icon name="volume" size={16} />
                  </button>
                  <button
                    type="button"
                    class="m-rail-icon-btn is-close m-pressable"
                    aria-label="清除查词"
                    onclick={clearRailLookup}
                  >
                    <Icon name="close" size={15} />
                  </button>
                </div>
              </div>
              {#if railContext}
                <p class="m-rail-quote">{railContext}</p>
              {/if}
              <p class="m-rail-def">{railDefinition}</p>
              <div class="m-rail-actions">
                <button
                  type="button"
                  class="m-rail-btn m-pressable"
                  class:is-saved={isRailWordSaved(railWord)}
                  aria-pressed={isRailWordSaved(railWord)}
                  data-action="rail-toggle-vocab"
                  onclick={() => handleToggleVocab(!isRailWordSaved(railWord), railWord)}
                >
                  {isRailWordSaved(railWord) ? '已在生词本' : '加入生词本'}
                </button>
                <button
                  type="button"
                  class="m-rail-btn is-ice m-pressable"
                  data-action="rail-ask-ice-word"
                  onclick={askIceForWord}
                >
                  <Icon name="sparkles" size={13} />
                  <span>向 Ice 提问</span>
                </button>
              </div>
            </section>
          {:else}
            <p class="m-rail-hint">
              轻点正文里的英文单词，释义、朗读、生词本与问 Ice 会在这里展开；也可以直接输入单词查词。
            </p>
          {/if}

          {#if savedList.length}
            <section class="m-rail-words" aria-label="本文生词">
              <p class="m-rail-kicker">本文生词</p>
              <div class="m-rail-word-chips">
                {#each savedList as word (word)}
                  <button
                    type="button"
                    class="m-rail-word-chip m-pressable"
                    data-saved-word={word}
                    onclick={() => handleSavedWordPick(word)}
                  >{word}</button>
                {/each}
              </div>
            </section>
          {/if}
        </section>

        {#if canRailOutline}
          <section
            class="m-rail-panel m-rail-outline"
            data-rail-panel="outline"
            hidden={railTab !== 'outline'}
          >
            <ParagraphIndex
              {paragraphs}
              bind:pins
              active={activeParagraph}
              onJump={jumpToParagraph}
              onClose={() => selectRailTab('lookup')}
              embedded
            />
          </section>
        {/if}

        <section
          class="m-rail-panel m-rail-ice"
          data-rail-panel="ice"
          hidden={railTab !== 'ice'}
        >
          {#if icePanel}
            <div class="m-rail-ice-bar">
              <button
                type="button"
                class="m-rail-context-btn m-pressable"
                data-action="ask-ice-paragraph"
                onclick={askIceAboutParagraph}
              >
                <Icon name="sparkles" size={14} />
                <span>问当前第 {activeParagraph + 1} 段</span>
              </button>
              <span class="m-rail-ice-hint">{title}</span>
            </div>
            {#if iceMounted}
              {@const IcePanel = icePanel}
              <div class="m-rail-ice-host">
                <IcePanel
                  scene="reading"
                  contextRef={iceContext}
                  autoSendContext={true}
                  quickPrompts={ICE_QUICK_PROMPTS}
                  placeholder="问 Ice：这处怎么理解？"
                  fill={true}
                  onDismissContext={() => (iceContext = null)}
                  onOpenSettings={onOpenSettings}
                />
              </div>
            {:else}
              <p class="m-rail-hint">轻点上方按钮，或选择单词后向 Ice 提问。</p>
            {/if}
          {:else}
            <p class="m-rail-hint">轻点顶部「问 Ice」或在正文中选中单词向 Ice 提问。</p>
          {/if}
        </section>
      </div>
    </aside>
  {/if}

  {#if selection && !useRail}
    <MobileWordLookupPopover
      anchor={selection.anchor}
      word={selection.word}
      phonetic={lookup?.phonetic}
      definition={lookupPending ? '正在查词…' : lookup?.definition ?? '离线词典未命中该词'}
      context={selection.context}
      saved={vocabSaved}
      safeTop={safeTop}
      safeBottom={safeBottom}
      onSpeak={() => handleSpeakWord()}
      onToggleSave={(next) => handleToggleVocab(next)}
      onAskIce={handleAskIce}
      onClose={closeLookup}
    />
  {/if}
</div>

<style>
  .m-reader-shell {
    --m-reader-paper: var(--m-bg);
    position: relative;
    display: flex;
    width: 100%;
    height: 100dvh;
    overflow: hidden;
    background: var(--m-bg);
    color: var(--m-ink);
    transition: background-color 280ms ease, color 280ms ease;
  }

  .m-reader-main {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 100%;
    overflow: hidden;
  }

  .m-reader-shell[data-paper-tone='sepia'] {
    --m-reader-paper: #f5efe2;
    background: #f5efe2;
    color: #2c2419;
  }

  .m-reader-shell[data-paper-tone='night'] {
    --m-reader-paper: #0d1218;
    background: #0d1218;
    color: #dce5f0;
  }

  .m-reader-progress-track {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 30;
    height: 2.5px;
    background: transparent;
    pointer-events: none;
  }

  .m-reader-progress-fill {
    width: 100%;
    height: 100%;
    background: linear-gradient(90deg, var(--m-primary), var(--m-accent));
    transform-origin: 0 50%;
    transform: scaleX(0);
    transition: transform 90ms linear;
  }

  .m-reader-topbar {
    position: absolute;
    top: calc(var(--m-reader-safe-top, 0px) + 10px);
    left: 12px;
    right: 12px;
    max-width: 780px;
    margin-inline: auto;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    min-height: 50px;
    border-radius: 26px;
    transition:
      transform 400ms var(--m-spring-smooth),
      opacity 240ms ease,
      visibility 0s linear 0s;
  }

  .m-reader-bottombar {
    position: absolute;
    right: 24px;
    bottom: calc(var(--m-reader-safe-bottom, 0px) + 16px);
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    transition:
      transform 400ms var(--m-spring-smooth),
      opacity 240ms ease,
      visibility 0s linear 0s;
  }

  .m-reader-focus-ball {
    width: var(--m-touch-min);
    height: var(--m-touch-min);
    padding: 0;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--m-ink-2);
    cursor: pointer;
    transition: color 180ms ease;
  }

  .m-reader-focus-ball.is-on {
    color: var(--m-primary);
  }

  .m-reader-focus-ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
    pointer-events: none;
  }

  .m-reader-focus-ring circle {
    fill: none;
    stroke: var(--m-accent);
    stroke-width: 2;
    stroke-linecap: round;
    transition: stroke-dasharray 120ms linear;
  }

  .m-reader-canvas-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: calc(100vw - 48px);
    min-height: 40px;
    padding: 5px 14px;
    border-radius: 22px;
  }

  .m-reader-shell.is-chrome-hidden .m-reader-topbar {
    opacity: 0;
    transform: translate3d(0, -18px, 0) scale(0.97);
    pointer-events: none;
    visibility: hidden;
    transition:
      transform 400ms var(--m-spring-smooth),
      opacity 240ms ease,
      visibility 0s linear 240ms;
  }

  .m-reader-shell.is-chrome-hidden .m-reader-bottombar {
    opacity: 0;
    transform: translate3d(0, 18px, 0) scale(0.97);
    pointer-events: none;
    visibility: hidden;
    transition:
      transform 400ms var(--m-spring-smooth),
      opacity 240ms ease,
      visibility 0s linear 240ms;
  }

  .m-reader-icon-btn {
    width: var(--m-touch-min);
    height: var(--m-touch-min);
    flex-shrink: 0;
    border: 1px solid var(--m-rule-soft);
    border-radius: 50%;
    background: var(--m-surface);
    color: var(--m-primary);
    font-size: var(--m-type-body);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-shadow: var(--m-card-shadow);
    cursor: pointer;
  }

  .m-reader-heading {
    flex: 1;
    min-width: 0;
  }

  .m-reader-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-reader-subtitle {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-reader-fit-toggle,
  .m-reader-source-toggle,
  .m-reader-rail-toggle,
  .m-reader-para-toggle,
  .m-reader-translate-toggle,
  .m-reader-read-toggle {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-ink-2);
    font-family: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      border-color 180ms ease;
  }

  .m-reader-fit-toggle.is-on,
  .m-reader-source-toggle.is-on,
  .m-reader-rail-toggle.is-on,
  .m-reader-para-toggle.is-on,
  .m-reader-translate-toggle.is-on,
  .m-reader-read-toggle.is-on {
    background: var(--m-accent-wash);
    border-color: var(--m-accent-soft);
    color: var(--m-primary);
  }

  .m-reader-rail-toggle.is-on {
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-reader-stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .m-reader-stage::before,
  .m-reader-stage::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: 48px;
    z-index: 12;
    pointer-events: none;
    opacity: 0;
    transition: opacity 240ms ease;
  }

  .m-reader-stage::before {
    top: 0;
    background: linear-gradient(to bottom, var(--m-reader-paper), transparent);
  }

  .m-reader-stage::after {
    bottom: 0;
    background: linear-gradient(to top, var(--m-reader-paper), transparent);
  }

  .m-reader-shell.is-focus:not(.has-canvas) .m-reader-stage::before,
  .m-reader-shell.is-focus:not(.has-canvas) .m-reader-stage::after {
    opacity: 1;
  }

  /* 100% 满屏无边画布容器，彻底去除上下死板扣边 */
  .has-index .m-reader-stage {
    left: var(--index-width);
  }

  .m-reader-shell.has-index {
    --index-width: clamp(224px, 30%, 296px);
  }

  .has-index .m-reader-scroll {
    padding-inline: 24px;
  }

  .m-reader-index-host {
    position: absolute;
    inset: calc(var(--m-reader-safe-top) + 88px) auto calc(var(--m-reader-safe-bottom) + 96px) 16px;
    width: calc(var(--index-width) - 16px);
    z-index: 15;
    display: flex;
    flex-direction: column;
    padding: 16px;
    border-radius: 20px;
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
    box-shadow: var(--m-air-shadow);
    overflow: hidden;
  }

  .m-reader-shell:not(.is-chrome-hidden) .m-reader-canvas-host {
    top: calc(var(--m-reader-safe-top) + 80px);
    bottom: calc(var(--m-reader-safe-bottom) + 80px);
  }

  .m-reader-canvas-host {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .m-reader-canvas-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .m-reader-canvas-meta .m-reader-bar-label {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-reader-scroll {
    width: 100%;
    height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: calc(var(--m-reader-safe-top, 0px) + 88px) var(--m-margin)
      calc(var(--m-reader-safe-bottom, 0px) + 96px);
    scrollbar-width: none;
  }

  .m-reader-shell[data-reader-layout='tablet-landscape'] .m-reader-scroll,
  .m-reader-shell[data-reader-layout='tablet-portrait'] .m-reader-scroll {
    padding-inline: 24px;
  }

  .m-reader-scroll::-webkit-scrollbar {
    display: none;
  }

  .m-reader-article {
    width: 100%;
    max-width: var(--m-measure-prose);
    margin-inline: auto;
  }

  .m-reader-tool-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    max-width: var(--m-measure-prose);
    margin: 0 auto 16px;
    padding: 8px 8px 8px 16px;
    border-radius: 16px;
    border: 1px solid color-mix(in srgb, var(--m-danger) 35%, var(--m-rule));
    background: var(--m-danger-wash);
    color: var(--m-danger);
    font-family: var(--m-font-sans);
    font-size: var(--m-type-meta);
    font-weight: 500;
    line-height: 1.55;
  }

  .m-reader-tool-banner.is-warn {
    border-color: color-mix(in srgb, var(--m-warning) 35%, var(--m-rule));
    background: var(--m-warning-wash);
    color: var(--m-ink-2);
  }

  .m-reader-banner-btn {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid currentColor;
    background: var(--m-surface);
    color: inherit;
    font-family: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-reader-shell.is-fit-width .m-reader-article {
    max-width: 100%;
  }

  .m-reader-para {
    content-visibility: auto;
    contain-intrinsic-size: auto 120px;
    margin: 0 0 24px;
    text-autospace: no-autospace;
    font-family: var(--m-font-serif);
    font-size: var(--m-reader-fs, var(--m-type-title));
    line-height: 1.82;
    letter-spacing: 0.012em;
    color: inherit;
    overflow-wrap: anywhere;
    opacity: 1;
    transition: opacity 320ms var(--m-ease-smooth);
  }

  .m-reader-para:last-child {
    margin-bottom: 0;
  }

  .m-reader-para.has-translation {
    margin-bottom: 8px;
  }

  .m-reader-para.is-dimmed {
    opacity: 0.4;
  }

  .m-reader-para.is-reading {
    border-radius: 4px;
    background: var(--m-accent-wash);
    box-shadow: 0 0 0 8px var(--m-accent-wash);
  }

  .m-reader-translation {
    margin: 0 0 24px;
    padding: 0 0 0 8px;
    border-left: 2px solid var(--m-accent-soft);
    color: var(--m-ink-2);
    font-family: var(--m-font-sans);
    font-size: var(--m-type-body);
    font-weight: 400;
    line-height: 1.7;
    letter-spacing: 0;
    overflow-wrap: anywhere;
    opacity: 1;
    transition: opacity 320ms var(--m-ease-smooth);
  }

  .m-reader-translation.is-pending {
    color: var(--m-ink-3);
  }

  .m-reader-translation.is-dimmed {
    opacity: 0.4;
  }

  .m-reader-word.space-before { padding-inline-start: 0.25em; }
  .m-reader-word.space-after { padding-inline-end: 0.25em; }
  .m-reader-word {
    display: inline;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    line-height: inherit;
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    transition:
      background-color 160ms ease,
      color 160ms ease;
  }

  .m-reader-word:global(.is-selected) {
    background: var(--m-accent-wash);
    color: var(--m-primary);
    outline: none;
  }

  .m-reader-focus-icon {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-accent-wash);
    color: var(--m-accent);
  }

  .m-reader-bar-label {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
  }

  .m-reader-progress-text {
    font-size: var(--m-type-meta);
    font-variant-numeric: tabular-nums;
    color: var(--m-ink-3);
  }

  /* 平板横屏伴学栏：查词 / 段落 / 问 Ice 同屏常驻，零模糊通透纸面 */
  .m-reader-rail {
    width: clamp(320px, 34vw, 372px);
    flex-shrink: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px;
    border-left: 1px solid var(--m-air-border);
    background: var(--m-veil-strong);
    color: var(--m-ink);
    overflow: hidden;
  }

  .m-reader-rail.is-hidden {
    display: none;
  }

  .m-rail-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
    padding: 4px;
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-muted);
  }

  .m-rail-tab {
    flex: 1;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 36px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--m-radius-pill);
    background: transparent;
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease;
  }

  .m-rail-tab.is-active {
    background: var(--m-surface);
    color: var(--m-primary);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(19, 57, 106, 0.08);
  }

  .m-rail-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .m-rail-panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .m-rail-panel[hidden] {
    display: none;
  }

  .m-rail-outline {
    overflow: hidden;
  }

  .m-rail-ice {
    overflow: hidden;
  }

  .m-rail-search {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .m-rail-search input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
  }

  .m-rail-search input::placeholder {
    color: var(--m-ink-3);
  }

  .m-rail-search input[type='search']::-webkit-search-cancel-button {
    display: none;
  }

  .m-rail-search input:focus-visible {
    outline: none;
    border-color: var(--m-accent-soft);
  }

  .m-rail-search button {
    flex-shrink: 0;
    min-height: 40px;
    padding: 0 16px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-rail-search button:disabled {
    border-color: transparent;
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    cursor: default;
  }

  .m-rail-word-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
    padding: 16px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
  }

  .m-rail-word-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-rail-word-title {
    min-width: 0;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-rail-word-title strong {
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-rail-phonetic {
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-rail-word-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .m-rail-icon-btn {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .m-rail-icon-btn.is-close {
    border-color: var(--m-air-border);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
  }

  .m-rail-quote {
    margin: 0;
    padding-left: 8px;
    border-left: 2px solid var(--m-accent-soft);
    color: var(--m-ink-2);
    font-family: var(--m-font-serif);
    font-size: var(--m-type-meta);
    line-height: 1.55;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
  }

  .m-rail-def {
    margin: 0;
    color: var(--m-ink);
    font-size: var(--m-type-body);
    line-height: 1.65;
    max-height: 180px;
    overflow-y: auto;
    overflow-wrap: anywhere;
  }

  .m-rail-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 8px;
  }

  .m-rail-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-surface-soft);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      border-color 180ms ease;
  }

  .m-rail-btn.is-saved {
    border-color: transparent;
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-rail-btn.is-ice {
    border-color: var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-rail-hint {
    margin: 0;
    padding: 16px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-veil-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.65;
  }

  .m-rail-words {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
    padding-top: 8px;
  }

  .m-rail-kicker {
    margin: 0;
    padding-inline: 8px;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.015em;
  }

  .m-rail-word-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-rail-word-chip {
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-rail-ice-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    min-width: 0;
  }

  .m-rail-context-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 12px;
    border-radius: var(--m-radius-pill);
    border: 1px solid var(--m-accent-soft);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-rail-ice-hint {
    min-width: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-rail-ice-host {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 8px;
    border-radius: 16px;
    border: 1px solid var(--m-air-border);
    background: var(--m-surface);
  }

  .m-rail-ice-host :global(.ice-chat-list) {
    max-height: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .m-reader-topbar,
    .m-reader-bottombar,
    .m-reader-progress-fill,
    .m-reader-para,
    .m-reader-translation,
    .m-reader-stage::before,
    .m-reader-stage::after {
      transition-duration: 1ms;
      transition-delay: 0s;
    }

    .m-reader-shell.is-chrome-hidden .m-reader-topbar,
    .m-reader-shell.is-chrome-hidden .m-reader-bottombar {
      transition-delay: 0s;
    }
  }

  @media (max-width: 599px) {
    .m-reader-topbar {
      gap: 8px;
    }

    .m-reader-translate-toggle,
    .m-reader-read-toggle,
    .m-reader-fit-toggle {
      width: 44px;
      min-height: 44px;
      justify-content: center;
      gap: 0;
      padding: 0;
    }

    .m-reader-translate-toggle span,
    .m-reader-read-toggle span,
    .m-reader-fit-toggle span {
      display: none;
    }
  }
</style>

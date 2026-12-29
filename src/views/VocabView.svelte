<script lang="ts">
  import WordSections from '../components/english/WordSections.svelte';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import { announceSubview } from '../components/tour/tour-events';
  import type { Feature } from '../components/tour/tours';
  import VocabListStudy from '../components/VocabListStudy.svelte';
  import VocabImmersive from '../components/VocabImmersive.svelte';
  import VocabStudyLauncher from '../components/VocabStudyLauncher.svelte';
  import VocabMetaBadges from '../components/VocabMetaBadges.svelte';
  import VocabWordPicker from '../components/VocabWordPicker.svelte';
  import ReviewView from './ReviewView.svelte';
  import { formatDueDelta } from '../components/format';
  import { cleanMeaning, phoneticText, shapeEntry } from '../components/english/dictionary/senses';
  import LearnerExtension from '../components/english/dictionary/LearnerExtension.svelte';
  import TransitionPanel from '../components/motion/TransitionPanel.svelte';
  import { openWordInCoach } from '../components/english/coach/handoff';
  import {
    addVocabBook,
    chooseVocabGoals,
    getVocabBookToday,
    getVocabGoalState,
    learnVocabBookWord,
    listMyVocabBooks,
    listVocabBooks,
    lookupLearnerExtension,
    onVocabChanged,
    onWordsChanged,
    removeVocabBook,
    reviewWord,
    setActiveVocabBook,
    setVocabDailyNew,
    speakWord,
    stopSpeaking,
    ttsSupported,
    type DictLearnerExtension,
    type Rating,
    type SavedWord,
    type VocabBookStatus,
    type VocabBookToday,
    type VocabBookWord,
    type VocabGoal,
    type VocabGoalState
  } from '../lib';

  interface Props {
    tab?: 'learn' | 'words' | 'books' | 'cards';
    onOpenArticle: (id: string, page?: number) => void;
    onGoLibrary: () => void;
    onReviewed: () => void;
    onTabChange?: (tab: 'learn' | 'words' | 'books') => void;
    /** When present, a finished 今日复习 round returns to where it was opened from (e.g. 今天). */
    onGoDone?: () => void;
  }

  let { tab: routeTab, onTabChange, onOpenArticle, onGoLibrary, onReviewed, onGoDone }: Props = $props();

  type Tab = 'review' | 'learn' | 'books';
  type ViewMode = 'card' | 'list';

  function routeTabToInternal(raw: string | undefined): Tab {
    if (raw === 'words' || raw === 'review') return 'review';
    if (raw === 'books') return 'books';
    return 'learn';
  }

  function internalToRouteTab(value: Tab): 'learn' | 'words' | 'books' {
    if (value === 'review') return 'words';
    if (value === 'books') return 'books';
    return 'learn';
  }

  const GOAL_ORDER: VocabGoal[] = ['cet4', 'cet6', 'kaoyan', 'ielts', 'toefl'];
  const GOAL_LABELS: Record<VocabGoal, string> = {
    cet4: '四级',
    cet6: '六级',
    kaoyan: '考研',
    ielts: '雅思',
    toefl: '托福'
  };
  const GOAL_CARDS: { id: VocabGoal; label: string; en: string; desc: string }[] = [
    { id: 'cet4', label: '四级', en: 'CET-4', desc: '大学英语四级：先背真题高频词，再补大纲词。' },
    { id: 'cet6', label: '六级', en: 'CET-6', desc: '大学英语六级：高频词、大纲新增词与全量词。' },
    { id: 'kaoyan', label: '考研', en: '考研英语', desc: '考研英语一 / 二：高频词与大纲词。' },
    { id: 'ielts', label: '雅思', en: 'IELTS', desc: '雅思阅读与写作：学术核心词与高频词。' },
    { id: 'toefl', label: '托福', en: 'TOEFL', desc: '托福阅读与听力：核心高频词与大纲词。' }
  ];
  const RATINGS: { rating: Rating; label: string; tone: string }[] = [
    { rating: 1, label: '忘了', tone: 'again' },
    { rating: 2, label: '困难', tone: 'hard' },
    { rating: 3, label: '记得', tone: 'good' },
    { rating: 4, label: '容易', tone: 'easy' }
  ];

  const initialRouteTab = routeTabToInternal(untrack(() => routeTab));
  let tab = $state<Tab>(initialRouteTab);
  let lastRouteTabProp = initialRouteTab;
  let loading = $state(true);
  let loadError = $state('');
  let goalState = $state<VocabGoalState>({ onboarded: false, goals: [] });
  let catalog = $state<VocabBookStatus[]>([]);
  let myBooks = $state<VocabBookStatus[]>([]);
  let today = $state<VocabBookToday>({
    book: null,
    newWords: [],
    learnedToday: 0,
    dailyNew: 10,
    dueCount: 0,
    otherBooks: []
  });

  const SHUFFLE_KEY = 'lo.vocab.shuffle.v1';

  function loadShufflePref(): boolean {
    try {
      return localStorage.getItem(SHUFFLE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function shuffleItems<T>(items: readonly T[]): T[] {
    const next = [...items];
    for (let i = next.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const value = next[i];
      next[i] = next[j];
      next[j] = value;
    }
    return next;
  }

  let view = $state<ViewMode>('card');
  let immersive = $state(false);
  let shuffleOn = $state(loadShufflePref());
  let shuffleOrder = $state<string[]>([]);
  let pickedMode = $state(false);
  let pickedWords = $state<VocabBookWord[]>([]);
  let pickedKinds = $state<Record<string, 'new' | 'review'>>({});
  let pickedTotal = $state(0);
  let pickerOpen = $state(false);
  let difficultWords = $state<VocabBookWord[]>([]);
  let revealedDifficult = $state<string | null>(null);
  let vocabSubviewTour: Feature = $derived(
    immersive
      ? 'vocabImmersive'
      : tab === 'review'
        ? 'vocabReview'
        : tab === 'learn'
          ? 'vocabLearn'
          : 'vocabBooks'
  );
  $effect(() => {
    announceSubview(vocabSubviewTour);
  });
  let revealed = $state(false);
  let ratingBusy = $state(false);
  let studyError = $state('');
  let lastReviewNotice = $state('');

  function reviewIntervalText(saved: SavedWord | null | undefined): string {
    const due = saved?.srs?.due;
    if (typeof due !== 'number' || !Number.isFinite(due)) return '';
    return `「${saved?.word ?? ''}」已加入背诵 · 下次复习：${formatDueDelta(due)}`;
  }
  let goalBusy = $state<VocabGoal | null>(null);
  let goalError = $state('');
  let bookBusy = $state<string | null>(null);
  let bookError = $state('');
  let actionNotice = $state('');
  let catalogGoal = $state<VocabGoal | 'all'>('all');
  const MAX_DAILY_NEW = 200;
  let dailyNew = $state(10);
  let dailyNewDirty = $state(false);
  let dailySaving = $state(false);
  let dailyNewError = $state('');

  let todayWords = $derived.by(() => {
    if (!shuffleOn) return today.newWords;
    const rank = new Map(shuffleOrder.map((key, index) => [key, index]));
    const ordered = today.newWords
      .filter((item) => rank.has(item.word.toLowerCase()))
      .sort((a, b) => rank.get(a.word.toLowerCase())! - rank.get(b.word.toLowerCase())!);
    const rest = today.newWords.filter((item) => !rank.has(item.word.toLowerCase()));
    return [...ordered, ...rest];
  });
  let studyWords = $derived(pickedMode ? pickedWords : todayWords);
  let current = $derived(studyWords[0]);
  let currentExt = $state<DictLearnerExtension | null>(null);
  let currentExtLoading = $state(false);
  let currentIpa = $derived(
    current
      ? phoneticText(current.entry.phonetic) ||
        phoneticText(currentExt?.pronunciations?.[0]?.ipa)
      : ''
  );
  let currentShape = $derived(current ? shapeEntry(current.entry) : null);

  $effect(() => {
    const word = current?.entry.word;
    if (!word) {
      currentExt = null;
      currentExtLoading = false;
      return;
    }
    let active = true;
    currentExt = null;
    currentExtLoading = true;
    void lookupLearnerExtension(word)
      .then((ext) => {
        if (active) currentExt = ext;
      })
      .catch(() => {
        if (active) currentExt = null;
      })
      .finally(() => {
        if (active) currentExtLoading = false;
      });
    return () => {
      active = false;
    };
  });
  let showGoalChooser = $derived(!goalState.onboarded || myBooks.length === 0);
  let bookFinished = $derived(
    today.book !== null &&
      today.book.wordCount > 0 &&
      today.book.memorizedCount >= today.book.wordCount
  );
  let nextBook = $derived.by(() => {
    const active = today.book;
    if (!active) return null;
    return (
      myBooks
        .filter((book) => book.id !== active.id)
        .filter((book) => !(book.wordCount > 0 && book.memorizedCount >= book.wordCount))
        .sort((a, b) => a.recommendedOrder - b.recommendedOrder)[0] ?? null
    );
  });
  let filteredCatalog = $derived(
    catalog
      .filter((book) => catalogGoal === 'all' || book.goal === catalogGoal)
      .sort((a, b) => a.recommendedOrder - b.recommendedOrder)
  );
  // Only the visible card in immersive「学新词」reads aloud; the hub and list mode stay silent.
  let cardWord = $derived(
    immersive && tab === 'learn' && !loading && !showGoalChooser && view === 'card' && today.book && current
      ? current.word
      : undefined
  );

  let immersiveTotal = $derived(today.learnedToday + today.newWords.length);
  let immersivePct = $derived(
    pickedMode
      ? pickedTotal > 0
        ? ((pickedTotal - pickedWords.length) / pickedTotal) * 100
        : 0
      : immersiveTotal > 0
        ? (today.learnedToday / immersiveTotal) * 100
        : 0
  );

  $effect(() => {
    if (!cardWord) return;
    speakWord(cardWord);
    return () => stopSpeaking();
  });

  $effect(() => {
    if (immersive && (loading || !current)) {
      immersive = false;
      revealed = false;
      pickedMode = false;
      pickedWords = [];
      pickedKinds = {};
      pickedTotal = 0;
    }
  });

  onMount(() => {
    void init();
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (loading || ratingBusy || goalBusy || bookBusy || immersive) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void applyCoreData().catch(() => {});
      }, 250);
    };
    const offVocab = onVocabChanged(scheduleRefresh);
    const offWords = onWordsChanged(scheduleRefresh);
    return () => {
      offVocab();
      offWords();
      if (refreshTimer) clearTimeout(refreshTimer);
    };
  });

  onDestroy(() => stopSpeaking());

  function errorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  function ratioPercent(progress: number): number {
    const raw = Number.isFinite(progress) ? progress : 0;
    const ratio = raw > 1 ? raw / 100 : raw;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  }

  function progressPercent(book: {
    progress: number;
    wordCount: number;
    memorizedCount: number;
  }): number {
    if (
      book.wordCount > 0 &&
      book.memorizedCount > 0 &&
      (!Number.isFinite(book.progress) || book.progress === 0)
    ) {
      return Math.max(0, Math.min(100, Math.round((book.memorizedCount / book.wordCount) * 100)));
    }
    return ratioPercent(book.progress);
  }

  function booksForGoal(goal: VocabGoal): VocabBookStatus[] {
    return catalog
      .filter((book) => book.goal === goal)
      .sort((a, b) => a.recommendedOrder - b.recommendedOrder);
  }

  function goalLabel(goal: VocabGoal): string {
    return GOAL_LABELS[goal] ?? goal;
  }

  async function applyCoreData() {
    const [nextGoalState, nextCatalog, nextMine, nextToday] = await Promise.all([
      getVocabGoalState(),
      listVocabBooks(),
      listMyVocabBooks(),
      getVocabBookToday()
    ]);
    goalState = nextGoalState;
    catalog = nextCatalog;
    myBooks = nextMine;
    today = nextToday;
    if (!dailyNewDirty) dailyNew = nextToday.dailyNew;
    reshuffleToday();
  }

  function reshuffleToday() {
    shuffleOrder = shuffleOn
      ? shuffleItems(today.newWords.map((item) => item.word.toLowerCase()))
      : [];
  }

  async function refreshBookData() {
    const [nextCatalog, nextMine, nextToday] = await Promise.all([
      listVocabBooks(),
      listMyVocabBooks(),
      getVocabBookToday()
    ]);
    catalog = nextCatalog;
    myBooks = nextMine;
    today = nextToday;
    if (!dailyNewDirty) dailyNew = nextToday.dailyNew;
  }

  async function init() {
    loading = true;
    loadError = '';
    try {
      await applyCoreData();
    } catch (error) {
      loadError = errorText(error, '读取词书数据失败，请重试。');
    } finally {
      loading = false;
    }
  }

  // The address is the source of truth: external route changes switch the visible tab while the
  // component stays mounted, and internal switches report back so App can replace the hash.
  $effect(() => {
    const incoming = routeTabToInternal(routeTab);
    if (incoming === lastRouteTabProp) return;
    lastRouteTabProp = incoming;
    if (incoming === tab) return;
    applyTabSwitch(incoming);
  });

  function applyTabSwitch(next: Tab) {
    if (tab === next) return;
    stopSpeaking();
    tab = next;
    immersive = false;
    view = 'card';
    revealed = false;
    studyError = '';
    bookError = '';
    actionNotice = '';
    lastReviewNotice = '';
    goalError = '';
    dailyNewError = '';
    pickerOpen = false;
    resetStudyRound();
    reshuffleToday();
    if (!loading && !loadError && next !== 'review') {
      void refreshBookData().catch((error) => {
        const message = errorText(error, '刷新词书进度失败，请重试。');
        if (next === 'books') bookError = message;
        else studyError = message;
      });
    }
  }

  function selectTab(next: Tab) {
    if (tab === next) return;
    applyTabSwitch(next);
    onTabChange?.(internalToRouteTab(next));
  }

  function syncLearnTab() {
    if (tab === 'learn') return;
    tab = 'learn';
    onTabChange?.('learn');
  }

  async function openBooks(section: 'my' | 'add') {
    if (tab !== 'books') selectTab('books');
    await tick();
    const targetId = section === 'add' ? 'vocab-book-catalog' : 'my-vocab-books';
    try {
      document.getElementById(targetId)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    } catch {
      // Scrolling to a section is a progressive enhancement.
    }
  }

  function setView(next: ViewMode) {
    if (view === next) return;
    stopSpeaking();
    view = next;
    revealed = false;
    studyError = '';
  }

  function enterImmersive(next: ViewMode) {
    if (!current) return;
    stopSpeaking();
    view = next;
    revealed = false;
    studyError = '';
    immersive = true;
  }

  function exitImmersive() {
    stopSpeaking();
    immersive = false;
    revealed = false;
    studyError = '';
    resetPickedDeck();
  }

  function resetPickedDeck() {
    pickedMode = false;
    pickedWords = [];
    pickedKinds = {};
    pickedTotal = 0;
  }

  function resetStudyRound() {
    resetPickedDeck();
    difficultWords = [];
    revealedDifficult = null;
  }

  function reshuffleQueue() {
    if (pickedMode) {
      pickedWords = shuffleItems(pickedWords);
    } else {
      shuffleOrder = shuffleItems(today.newWords.map((item) => item.word.toLowerCase()));
    }
    revealed = false;
  }

  function toggleShuffle() {
    shuffleOn = !shuffleOn;
    try {
      localStorage.setItem(SHUFFLE_KEY, shuffleOn ? '1' : '0');
    } catch {
      // Storage may be unavailable in private contexts.
    }
    if (pickedMode) {
      if (shuffleOn) reshuffleQueue();
      else pickedWords = [...pickedWords];
    } else {
      reshuffleToday();
    }
    revealed = false;
  }

  function markDifficult(item: VocabBookWord) {
    difficultWords = [
      item,
      ...difficultWords.filter((word) => word.word.toLowerCase() !== item.word.toLowerCase())
    ];
    revealedDifficult = null;
  }

  function retryDifficult() {
    if (difficultWords.length === 0) return;
    const words = [...difficultWords];
    const kinds = Object.fromEntries(
      words.map((item) => [item.word.toLowerCase(), 'review' as const])
    );
    startPicked(words, kinds);
  }

  function startPicked(words: VocabBookWord[], kinds: Record<string, 'new' | 'review'>) {
    if (words.length === 0) return;
    pickerOpen = false;
    stopSpeaking();
    pickedMode = true;
    pickedKinds = { ...kinds };
    pickedTotal = words.length;
    pickedWords = shuffleOn ? shuffleItems(words) : [...words];
    revealed = false;
    studyError = '';
    revealedDifficult = null;
    immersive = true;
  }

  async function persistRating(
    word: string,
    rating: Rating,
    kind: 'new' | 'review'
  ): Promise<SavedWord> {
    if (kind === 'review') return reviewWord(word, rating);
    return learnVocabBookWord(word, rating);
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!immersive || tab !== 'learn' || view !== 'card' || !current || ratingBusy) return;
    if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if (e.code === 'Space' && !revealed) {
      e.preventDefault();
      revealed = true;
      return;
    }
    if (revealed && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
      e.preventDefault();
      void rateCard(Number(e.key) as Rating);
    }
  }

  function onDailyInput() {
    dailyNewDirty = true;
    dailyNewError = '';
  }

  async function saveDailyNew() {
    if (dailySaving || loading) return;
    const raw = Number(dailyNew);
    if (!Number.isFinite(raw)) {
      dailyNewError = `每日新词数量需为 1–${MAX_DAILY_NEW} 之间的整数。`;
      return;
    }
    const count = Math.round(raw);
    if (count < 1 || count > MAX_DAILY_NEW) {
      dailyNewError = `每日新词数量需为 1–${MAX_DAILY_NEW} 之间的整数。`;
      return;
    }
    dailyNewError = '';
    if (!dailyNewDirty && count === today.dailyNew) {
      dailyNew = count;
      return;
    }
    dailySaving = true;
    try {
      await setVocabDailyNew(count);
      dailyNewDirty = false;
      dailyNew = count;
      today = { ...today, dailyNew: count };
      try {
        const day = await getVocabBookToday();
        today = day;
        dailyNew = day.dailyNew;
      } catch (error) {
        dailyNewError = errorText(error, '已保存每日新词数量，但刷新今日新词失败，请稍后重试。');
      }
    } catch (error) {
      dailyNewError = errorText(error, '保存每日新词数量失败，请重试。');
      dailyNewDirty = true;
    } finally {
      dailySaving = false;
    }
  }

  async function chooseGoal(goal: VocabGoal) {
    if (goalBusy) return;
    goalBusy = goal;
    goalError = '';
    try {
      await chooseVocabGoals([goal]);
    } catch (error) {
      goalError = errorText(error, '保存学习用途失败，请重试。');
      goalBusy = null;
      return;
    }
    try {
      await applyCoreData();
      syncLearnTab();
      view = 'card';
      revealed = false;
      studyError = '';
      resetStudyRound();
    } catch (error) {
      goalError = errorText(error, '已保存用途，但刷新词书失败，请重试。');
    } finally {
      goalBusy = null;
    }
  }

  async function rateCard(rating: Rating) {
    if (ratingBusy || !current) return;
    const item = current;
    const word = item.word;
    const kind: 'new' | 'review' = pickedMode
      ? (pickedKinds[word.toLowerCase()] ?? 'new')
      : 'new';
    ratingBusy = true;
    studyError = '';
    stopSpeaking();
    let saved: SavedWord | null = null;
    try {
      saved = await persistRating(word, rating, kind);
    } catch (error) {
      studyError = errorText(error, '记录新词失败，请重试。');
      ratingBusy = false;
      return;
    }
    if (rating <= 2) markDifficult(item);
    if (pickedMode) {
      pickedWords = pickedWords.filter((entry) => entry.word.toLowerCase() !== word.toLowerCase());
    }
    lastReviewNotice = reviewIntervalText(saved) || `「${word}」已加入背诵。`;
    revealed = false;
    try {
      onReviewed();
    } catch {
      // Parent notification is best-effort; the word is already saved.
    }
    try {
      await refreshBookData();
    } catch (error) {
      today = {
        ...today,
        newWords: today.newWords.filter((item) => item.word.toLowerCase() !== word.toLowerCase())
      };
      studyError = errorText(error, '新词已记录，但刷新学习进度失败，请重试。');
    } finally {
      ratingBusy = false;
    }
  }

  async function rateListWord(word: string, rating: Rating) {
    if (ratingBusy) return;
    const key = word.toLowerCase();
    const item =
      studyWords.find((entry) => entry.word.toLowerCase() === key) ??
      today.newWords.find((entry) => entry.word.toLowerCase() === key);
    const kind: 'new' | 'review' = pickedMode
      ? (pickedKinds[key] ?? 'new')
      : 'new';
    ratingBusy = true;
    studyError = '';
    let saved: SavedWord | null = null;
    try {
      saved = await persistRating(word, rating, kind);
    } catch (error) {
      ratingBusy = false;
      throw new Error(errorText(error, '记录新词失败，请重试。'));
    }
    if (rating <= 2 && item) markDifficult(item);
    if (pickedMode) {
      pickedWords = pickedWords.filter((entry) => entry.word.toLowerCase() !== key);
    }
    lastReviewNotice = reviewIntervalText(saved) || `「${word}」已加入背诵。`;
    try {
      onReviewed();
    } catch {
      // Parent notification is best-effort; the word is already saved.
    }
    try {
      await refreshBookData();
    } catch (error) {
      today = {
        ...today,
        newWords: today.newWords.filter((item) => item.word.toLowerCase() !== key)
      };
      studyError = errorText(error, '新词已记录，但刷新学习进度失败，请重试。');
    } finally {
      ratingBusy = false;
    }
  }

  async function activateBook(bookId: string, goLearn = false) {
    if (bookBusy) return;
    stopSpeaking();
    bookBusy = bookId;
    bookError = '';
    actionNotice = '';
    try {
      await setActiveVocabBook(bookId);
      revealed = false;
      view = 'card';
      resetStudyRound();
      await refreshBookData();
      reshuffleToday();
      if (goLearn) {
        syncLearnTab();
        studyError = '';
      }
    } catch (error) {
      const message = errorText(error, '切换当前词书失败，请重试。');
      if (goLearn) bookError = message;
      else studyError = message;
    } finally {
      bookBusy = null;
    }
  }

  async function startNextBook(bookId: string) {
    if (bookBusy) return;
    stopSpeaking();
    bookBusy = bookId;
    studyError = '';
    try {
      await setActiveVocabBook(bookId);
      revealed = false;
      view = 'card';
      resetStudyRound();
      await refreshBookData();
      reshuffleToday();
    } catch (error) {
      studyError = errorText(error, '切换到下一本词书失败，请重试。');
    } finally {
      bookBusy = null;
    }
  }

  async function addBook(bookId: string) {
    if (bookBusy) return;
    bookBusy = bookId;
    bookError = '';
    actionNotice = '';
    try {
      await addVocabBook(bookId);
      await refreshBookData();
      const added = catalog.find((book) => book.id === bookId);
      actionNotice = added ? `已添加《${added.title}》到我的词书。` : '已添加到我的词书。';
    } catch (error) {
      bookError = errorText(error, '添加词书失败，请重试。');
    } finally {
      bookBusy = null;
    }
  }

  async function removeBook(book: VocabBookStatus) {
    if (bookBusy) return;
    const ok = confirm(
      `从「我的词书」移出《${book.title}》？\n\n只移出词书列表，不影响总词库中已加入背诵的状态，也不影响其他词书。`
    );
    if (!ok) return;
    stopSpeaking();
    bookBusy = book.id;
    bookError = '';
    actionNotice = '';
    try {
      await removeVocabBook(book.id);
      await refreshBookData();
      actionNotice = `已从我的词书移出《${book.title}》。`;
    } catch (error) {
      bookError = errorText(error, '移除词书失败，请重试。');
    } finally {
      bookBusy = null;
    }
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

<div class="page vocab" data-tour={tab === 'books' ? 'vocab-books-page' : tab === 'learn' ? 'vocab-learn' : 'vocab-review'}>
  <header class="page-head" data-tour="vocab-head"><h1 class="page-title">词汇 <Guide id={vocabSubviewTour}/></h1></header>
  <WordSections active={tab === 'books' ? 'books' : 'learn'} select={selectTab} />
  {#if tab !== 'books'}
    <div class="study-mode-switch" data-tour="vocab-study-modes">
      <strong class="study-mode-label">{tab === 'learn' ? '学新词' : '今日复习'}</strong>
      <button type="button" class="btn btn-sm btn-ghost study-mode-btn" onclick={() => selectTab(tab === 'learn' ? 'review' : 'learn')}>
        {tab === 'learn' ? '今日复习' : '学新词'}
        {#if tab === 'learn' && today.dueCount > 0}<span class="study-mode-count">{today.dueCount}</span>{/if}
      </button>
    </div>
  {/if}

  <TransitionPanel panelKey={tab} label="背单词内容">
  {#if tab === 'review'}
    <ReviewView {onOpenArticle} {onGoLibrary} {onReviewed} {onGoDone} />
  {:else if loading}
    <p class="status-text" role="status">正在读取词书…</p>
  {:else if loadError}
    <div class="load-error alert alert-error" role="alert">
      <span>{loadError}</span>
      <button type="button" class="btn btn-sm" onclick={() => void init()}>
        <Icon name="rotate" size={15} />重试
      </button>
    </div>
  {:else if tab === 'learn'}
    {#if showGoalChooser}
      <section class="goal-onboarding" aria-labelledby="goal-title" data-tour="vocab-goal">
        <div class="goal-intro">
          <h2 id="goal-title" class="goal-title">你主要用英语做什么？</h2>
          <p class="goal-desc">
            选择后添加对应词书，可一本一本背；已加入背诵的单词会在所有词书和总词库同步；之后可在「我的词书」切换或添加其他词书。
          </p>
        </div>
        {#if goalError}<p class="alert alert-error" role="alert">{goalError}</p>{/if}
        {#if goalBusy}<p class="v-hint" role="status">正在添加词书…</p>{/if}
        <div class="goal-grid">
          {#each GOAL_CARDS as card (card.id)}
            {@const books = booksForGoal(card.id)}
            {@const totalWords = books.reduce((sum, book) => sum + book.wordCount, 0)}
            <button
              type="button"
              class="goal-card"
              disabled={goalBusy !== null}
              aria-label={`选择${card.label}用途并添加对应词书`}
              onclick={() => void chooseGoal(card.id)}
            >
              <span class="goal-card-head">
                <span class="goal-name">{card.label}</span>
                <span class="goal-en">{card.en}</span>
              </span>
              <span class="goal-card-desc">{card.desc}</span>
              <span class="goal-books">
                <span class="goal-books-summary">
                  {#if books.length > 0}
                    {books.length} 本词书 · 共 {totalWords} 词
                  {:else}
                    暂无词书
                  {/if}
                </span>
                {#if books.length > 0}
                  <span class="goal-book-names">{books.map((book) => book.title).join('、')}</span>
                {/if}
              </span>
              <span class="goal-cta">
                {#if goalBusy === card.id}
                  正在添加…
                {:else}
                  选择并开始背
                {/if}
              </span>
            </button>
          {/each}
        </div>
      </section>
    {:else if !today.book}
      <div class="done-card tile-card">
        <p class="done-title">还没有当前词书</p>
        <p class="done-desc">从「我的词书」里选一本作为当前背诵，就可以开始学新词了。</p>
        <button type="button" class="btn btn-primary" onclick={() => void openBooks('my')}>
          <Icon name="bookmark" size={16} />去我的词书选择
        </button>
      </div>
    {:else}
      {@const book = today.book}
      {@const pct = progressPercent(book)}
      <section class="book-bar tile-card" aria-label="当前词书" data-tour="vocab-bookbar">
        <div class="book-bar-main">
          <div class="book-bar-title-row">
            <h2 class="book-bar-title">{book.title}</h2>
            <span class="goal-chip">{goalLabel(book.goal)}</span>
            {#if book.active}<span class="active-chip">当前背诵</span>{/if}
          </div>
          <p class="book-bar-sub">{book.subtitle}</p>
          <p class="book-bar-desc">{book.description}</p>
          <div class="book-bar-tags">
            <span class="meta-tag">{book.frequencyLabel}</span>
            <span class="meta-tag">{book.difficultyLabel}</span>
            <span class="book-total">共 {book.wordCount} 词</span>
          </div>
          <div class="book-progress">
            <div class="progress-text">
              <span>已加入背诵 {book.memorizedCount} / {book.wordCount}</span>
              <span>{pct}%</span>
            </div>
            <div
              class="progress-track"
              role="progressbar"
              aria-label="词书已加入背诵进度"
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={pct}
            >
              <div class="progress-fill" style:width={`${pct}%`}></div>
            </div>
          </div>
          <p class="book-source">{book.sourceNote}</p>
        </div>
        <div class="book-bar-actions">
          <button type="button" class="btn btn-sm" onclick={() => void openBooks('my')}>
            <Icon name="sync" size={15} />切换词书
          </button>
          <button type="button" class="btn btn-sm" onclick={() => void openBooks('add')}>
            <Icon name="plus" size={15} />添加词书
          </button>
        </div>
      </section>

      {#if today.otherBooks.length > 0}
        <div class="other-books" aria-label="其他在学词书">
          <span class="other-books-label">其他在学词书</span>
          {#each today.otherBooks as other (other.id)}
            <button
              type="button"
              class="other-book"
              disabled={bookBusy !== null}
              onclick={() => void activateBook(other.id)}
            >
              <span class="other-book-title">{other.title}</span>
              <span class="other-book-meta">
                {bookBusy === other.id
                  ? '切换中…'
                  : `已加入背诵 ${ratioPercent(other.progress)}% · 剩 ${other.remaining} 词`}
              </span>
            </button>
          {/each}
        </div>
      {/if}

      <div class="study-toolbar">
        <p class="study-stats">
          今日已学 <b>{today.learnedToday}</b> 词 · 剩余 <b>{today.newWords.length}</b> 词 · 待复习
          <b>{today.dueCount}</b> 词
        </p>
        <div class="study-tools" role="group" aria-label="背词工具">
          <button
            type="button"
            class="btn btn-sm tool-toggle"
            class:is-active={shuffleOn}
            aria-pressed={shuffleOn}
            data-action="vocab-shuffle"
            title="随机打乱剩余单词顺序"
            onclick={toggleShuffle}
          >
            <Icon name="sync" size={15} />随机
          </button>
          <button
            type="button"
            class="btn btn-sm"
            data-action="vocab-picker"
            title="从当前词书里挑词背诵"
            onclick={() => (pickerOpen = true)}
          >
            <Icon name="search" size={15} />选词
          </button>
        </div>
        <form
          class="daily-form"
          data-tour="vocab-daily"
          onsubmit={(event) => {
            event.preventDefault();
            void saveDailyNew();
          }}
        >
          <label for="vocab-daily-new">每日新词</label>
          <input
            id="vocab-daily-new"
            type="number"
            min="1"
            max={MAX_DAILY_NEW}
            step="1"
            inputmode="numeric"
            bind:value={dailyNew}
            disabled={dailySaving || ratingBusy}
            aria-describedby="vocab-daily-hint"
            oninput={onDailyInput}
            onchange={() => void saveDailyNew()}
            onblur={() => void saveDailyNew()}
          />
          <button type="submit" class="btn btn-sm" disabled={dailySaving || ratingBusy}>
            {dailySaving ? '保存中…' : '保存'}
          </button>
          <span id="vocab-daily-hint" class="daily-hint">1–{MAX_DAILY_NEW}</span>
        </form>
      </div>
      {#if dailyNewError}<p class="alert alert-error" role="alert">{dailyNewError}</p>{/if}
      {#if studyError}<p class="alert alert-error" role="alert">{studyError}</p>{/if}
      {#if lastReviewNotice}<p class="review-interval-notice" role="status">{lastReviewNotice}</p>{/if}

      {#if difficultWords.length > 0}
        <section class="recall-card tile-card" aria-label="本轮难词" data-recall-list="true">
          <header class="recall-head">
            <strong>本轮难词</strong>
            <span class="recall-count">{difficultWords.length} 词</span>
          </header>
          <div class="recall-items">
            {#each difficultWords as item (item.word)}
              {@const key = item.word.toLowerCase()}
              {@const open = revealedDifficult === key}
              <button
                type="button"
                class="recall-item"
                aria-expanded={open}
                data-recall-word={item.word}
                onclick={() => (revealedDifficult = open ? null : key)}
              >
                <span class="recall-word" lang="en">{item.word}</span>
                <span class="recall-action">{open ? '收起' : '看释义'}</span>
                {#if open}
                  <span class="recall-meaning">
                    {cleanMeaning(item.entry.senses.map((sense) => sense.meaning).join('；')) || '暂无释义'}
                  </span>
                  {#if item.example}<span class="recall-example" lang="en">{item.example}</span>{/if}
                {/if}
              </button>
            {/each}
          </div>
          <button
            type="button"
            class="btn btn-sm recall-retry"
            data-action="retry-difficult"
            onclick={retryDifficult}
          >
            <Icon name="rotate" size={14} />回背这 {difficultWords.length} 词
          </button>
        </section>
      {/if}

      {#if current && !immersive}
        <VocabStudyLauncher
          title="选一种方式，进入专注背词"
          desc={`今天还有 ${today.newWords.length} 个新词。进入后会收起词书说明、侧栏和其他设置，只留下这一轮单词；可随时退出。`}
          onCard={() => enterImmersive('card')}
          onList={() => enterImmersive('list')}
        />
      {:else if current && immersive}
        <VocabImmersive
          title={pickedMode ? '选词背诵' : '学新词'}
          subtitle={today.book?.title ?? ''}
          progressText={pickedMode ? `剩余 ${pickedWords.length} 词` : `剩余 ${today.newWords.length} 词`}
          progressPercent={immersivePct}
          mode={view}
          onModeChange={setView}
          onExit={exitImmersive}
        >
          {#if studyError}<p class="alert alert-error" role="alert">{studyError}</p>{/if}
          {#if lastReviewNotice}<p class="review-interval-notice" role="status">{lastReviewNotice}</p>{/if}
          {#if view === 'list'}
            <VocabListStudy
              words={studyWords}
              onRate={rateListWord}
              emptyText={pickedMode ? '这组词已背完。' : '今天没有剩余新词了。'}
            />
          {:else}
            <article class="study-card" aria-label="新词卡片" aria-live="polite" data-tour="vocab-card">
            <div class="card-top">
              <div class="word-title-row">
                <h2 class="word-title" lang="en">{current.word}</h2>
                {#if currentIpa}<span class="ipa" lang="en">{currentIpa}</span>{/if}
              </div>
              {#if current.meta || ttsSupported()}
                <div class="card-sub">
                  {#if current.meta}<VocabMetaBadges meta={current.meta} />{/if}
                  {#if ttsSupported()}
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm speak-word-btn"
                      aria-label={`听发音 ${current.word}`}
                      onclick={() => current && speakWord(current.word)}
                    >
                      <Icon name="volume" size={16} />听发音
                    </button>
                  {/if}
                </div>
              {/if}
            </div>

            {#if current.example}
              <blockquote class="card-example" lang="en">{current.example}</blockquote>
            {/if}

            {#if revealed}
              <div class="answer-area">
                {#if currentShape && currentShape.common.length > 0}
                  <ul class="senses" aria-label="中文释义">
                    {#each currentShape.common as group, gi (group.pos + ':' + gi)}
                      {#each group.meanings as meaning, mi (mi)}
                        <li class="sense-item">
                          {#if mi === 0 && group.pos}<em lang="en">{group.pos}</em>{:else}<span class="sense-indent" aria-hidden="true"></span>{/if}
                          <span>{cleanMeaning(meaning)}</span>
                        </li>
                      {/each}
                    {/each}
                  </ul>
                {/if}
                {#if currentShape && currentShape.domain.length > 0}
                  {#if currentShape.common.length > 0}
                    <details class="domain-details">
                      <summary>专业释义 · {currentShape.domain.length}</summary>
                      <ul class="senses is-domain">
                        {#each currentShape.domain as itemSense, di (di)}
                          <li class="sense-item">
                            <em class="domain-tag">[{itemSense.label}]</em>
                            {#if itemSense.pos}<em lang="en">{itemSense.pos}</em>{/if}
                            <span>{cleanMeaning(itemSense.meaning)}</span>
                          </li>
                        {/each}
                      </ul>
                    </details>
                  {:else}
                    <ul class="senses" aria-label="专业释义">
                      {#each currentShape.domain as itemSense, di (di)}
                        <li class="sense-item">
                          <em class="domain-tag">[{itemSense.label}]</em>
                          {#if itemSense.pos}<em lang="en">{itemSense.pos}</em>{/if}
                          <span>{cleanMeaning(itemSense.meaning)}</span>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                {/if}
                {#if currentShape && currentShape.common.length === 0 && currentShape.domain.length === 0}
                  <p class="v-hint">暂无释义</p>
                {/if}
                {#if currentExt || currentExtLoading}
                  <LearnerExtension extension={currentExt} loading={currentExtLoading} compact />
                {/if}
                {#if current}
                  <div class="coach-study-row">
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => openWordInCoach(current.entry.word)}
                    >
                      <Icon name="sparkles" size={14} />用 Coach 学这个词
                    </button>
                  </div>
                {/if}
                <div class="ratings" role="group" aria-label="回忆程度评分" data-tour="vocab-ratings">
                  {#each RATINGS as item (item.rating)}
                    <button
                      type="button"
                      class="rating-btn tone-{item.tone}"
                      disabled={ratingBusy}
                      onclick={() => void rateCard(item.rating)}
                    >{item.label}</button>
                  {/each}
                </div>
                {#if ratingBusy}<p class="v-hint" role="status">正在记录…</p>{/if}
              </div>
            {:else}
              <div class="reveal-area">
                <button
                  type="button"
                  class="btn btn-primary reveal-btn"
                  disabled={ratingBusy}
                  onclick={() => (revealed = true)}
                >
                  <Icon name="eye" size={16} />查看释义
                </button>
              </div>
            {/if}
          </article>
          {/if}
        </VocabImmersive>
      {:else if bookFinished}
        <div class="done-card tile-card">
          <p class="done-title">本书已背完</p>
          <p class="done-desc">《{book.title}》的 {book.wordCount} 个单词已全部加入背诵。</p>
          {#if lastReviewNotice}<p class="review-interval-notice" role="status">{lastReviewNotice}</p>{/if}
          {#if nextBook}
            <div class="next-book">
              <span class="next-label">下一本推荐</span>
              <strong>{nextBook.title}</strong>
              <span class="v-hint">
                {nextBook.subtitle} · 还剩 {Math.max(0, nextBook.wordCount - nextBook.memorizedCount)} 词
              </span>
            </div>
            <button
              type="button"
              class="btn btn-primary"
              disabled={bookBusy !== null}
              onclick={() => nextBook && void startNextBook(nextBook.id)}
            >
              <Icon name="bookmark" size={16} />{bookBusy === nextBook.id ? '正在切换…' : '开始下一本'}
            </button>
          {:else}
            <p class="done-desc">已添加的词书都已背完，可以到「我的词书」添加新的词书。</p>
            <button type="button" class="btn btn-primary" onclick={() => void openBooks('add')}>
              <Icon name="library" size={16} />去我的词书
            </button>
          {/if}
          <button type="button" class="btn btn-sm btn-ghost" onclick={() => selectTab('review')}>
            <Icon name="review" size={15} />去复习
          </button>
        </div>
      {:else}
        <div class="done-card tile-card">
          <p class="done-title">今天的新词已学完</p>
          <p class="done-desc">
            {#if today.dailyNew >= MAX_DAILY_NEW}
              今天没有剩余新词：今日已学 {today.learnedToday} 词 · 已达每日新词上限（{MAX_DAILY_NEW} 词）。可以先去复习到期单词，或明天再继续。
            {:else}
              今天没有剩余新词：今日已学 {today.learnedToday} 词 · 每日新词 {today.dailyNew} 词。可以调高每日新词数量，或先去复习到期单词。
            {/if}
          </p>
          <div class="done-actions">
            <button type="button" class="btn btn-primary" onclick={() => selectTab('review')}>
              <Icon name="review" size={16} />去复习
            </button>
            {#if today.dueCount > 0}<span class="v-hint">待复习 {today.dueCount} 词</span>{/if}
          </div>
        </div>
      {/if}
    {/if}
  {:else}
    {#if bookError}<p class="alert alert-error" role="alert">{bookError}</p>{/if}
    {#if actionNotice}<p class="alert alert-success" role="status">{actionNotice}</p>{/if}
    <p class="books-note">
      同一单词可能出现在多本词书；是否加入背诵全局同步：在任一词书或总词库标记后，其他词书也会同步显示。
    </p>

    <section class="books-section" id="my-vocab-books" aria-labelledby="my-books-title">
      <div class="section-head">
        <h2 id="my-books-title" class="section-title">我的词书 <small>{myBooks.length} 本</small></h2>
      </div>
      {#if myBooks.length === 0}
        <div class="empty-card tile-card">
          <p class="empty-title">还没有添加词书</p>
          <p class="empty-desc">先在「学新词」里选择用途，或从下面的词书目录里添加一本。</p>
          <button type="button" class="btn btn-primary" onclick={() => selectTab('learn')}>
            <Icon name="compass" size={16} />去选择用途
          </button>
        </div>
      {:else}
        <div class="my-books" data-tour="vocab-books">
          {#each myBooks as book (book.id)}
            {@const pct = progressPercent(book)}
            <article class="my-book tile-card" class:is-active={book.active} aria-label={book.title}>
              <div class="book-head">
                <div class="book-head-main">
                  <h3 class="book-title">{book.title}</h3>
                  <div class="book-chips">
                    <span class="goal-chip">{goalLabel(book.goal)}</span>
                    {#if book.active}<span class="active-chip">当前背诵</span>{/if}
                  </div>
                </div>
                <span class="book-count">共 {book.wordCount} 词</span>
              </div>
              <p class="book-subtitle">{book.subtitle}</p>
              <p class="book-desc">{book.description}</p>
              <div class="book-tags">
                <span class="meta-tag">{book.frequencyLabel}</span>
                <span class="meta-tag">{book.difficultyLabel}</span>
              </div>
              <div class="book-progress">
                <div class="progress-text">
                  <span>已加入背诵 {book.memorizedCount} / {book.wordCount}</span>
                  <span>{pct}%</span>
                </div>
                <div
                  class="progress-track"
                  role="progressbar"
                  aria-label={`${book.title} 已加入背诵进度`}
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={pct}
                >
                  <div class="progress-fill" style:width={`${pct}%`}></div>
                </div>
              </div>
              {#if book.sourceNote}
                <details class="book-source-details">
                  <summary>词表来源</summary>
                  <p class="book-source">{book.sourceNote}</p>
                </details>
              {/if}
              <div class="book-actions">
                {#if book.active}
                  <span class="in-study-tag"><Icon name="check" size={14} />在学中</span>
                {:else}
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    disabled={bookBusy !== null}
                    onclick={() => void activateBook(book.id, true)}
                  >
                    <Icon name="play" size={14} />{bookBusy === book.id ? '切换中…' : '设为当前'}
                  </button>
                {/if}
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  disabled={bookBusy !== null}
                  onclick={() => void removeBook(book)}
                >
                  <Icon name="trash" size={14} />移除
                </button>
              </div>
            </article>
          {/each}
        </div>
      {/if}
    </section>

    <section class="books-section" id="vocab-book-catalog" aria-labelledby="catalog-title" data-tour="vocab-catalog">
      <div class="section-head">
        <h2 id="catalog-title" class="section-title">添加词书 <small>{catalog.length} 本词书</small></h2>
      </div>
      <div class="filter-chips" role="group" aria-label="按用途筛选词书">
        <button
          type="button"
          class="filter-chip"
          class:is-active={catalogGoal === 'all'}
          aria-pressed={catalogGoal === 'all'}
          onclick={() => (catalogGoal = 'all')}
        >全部</button>
        {#each GOAL_ORDER as goal (goal)}
          <button
            type="button"
            class="filter-chip"
            class:is-active={catalogGoal === goal}
            aria-pressed={catalogGoal === goal}
            onclick={() => (catalogGoal = goal)}
          >{GOAL_LABELS[goal]}</button>
        {/each}
      </div>
      {#if filteredCatalog.length === 0}
        <p class="v-empty">这个分类下暂时没有词书。</p>
      {:else}
        <div class="catalog-grid">
          {#each filteredCatalog as book (book.id)}
            <article class="catalog-book tile-card" aria-label={book.title}>
              <div class="book-head">
                <h3 class="book-title">{book.title}</h3>
                <span class="goal-chip">{goalLabel(book.goal)}</span>
              </div>
              <p class="book-subtitle">{book.subtitle}</p>
              <p class="book-desc">{book.description}</p>
              <div class="book-tags">
                <span class="meta-tag">共 {book.wordCount} 词</span>
                <span class="meta-tag">{book.frequencyLabel}</span>
                <span class="meta-tag">{book.difficultyLabel}</span>
              </div>
              {#if book.sourceNote}
                <details class="book-source-details">
                  <summary>词表来源</summary>
                  <p class="book-source">{book.sourceNote}</p>
                </details>
              {/if}
              <div class="book-actions">
                {#if book.added}
                  <button type="button" class="btn btn-sm is-added" disabled aria-disabled="true">
                    <Icon name={book.active ? 'check' : 'bookmark'} size={14} />{book.active ? '在学中' : '已添加'}
                  </button>
                {:else}
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    disabled={bookBusy !== null}
                    onclick={() => void addBook(book.id)}
                  >
                    <Icon name="plus" size={14} />{bookBusy === book.id ? '添加中…' : '添加'}
                  </button>
                {/if}
              </div>
            </article>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
  </TransitionPanel>
  {#if pickerOpen && today.book}
    <VocabWordPicker
      book={today.book}
      onStart={startPicked}
      onClose={() => (pickerOpen = false)}
    />
  {/if}
</div>

<style>
  .vocab {
    max-width: var(--content-document);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter, 24px) 72px;
  }

  .page-head {
    margin-bottom: 18px;
  }

  .page-title {
    font: 700 var(--page-title-size, 34px) / var(--page-title-line, 1.2) var(--font-display);
  }

  .study-mode-switch { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; }
  .study-mode-count {
    padding: 0 6px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 11.5px;
  }

  .vocab :global(h2.page-title) {
    font-size: 22px;
  }

  .vocab :global(.page) {
    padding: 0;
  }

  .status-text {
    font-size: 14px;
    color: var(--ink-2);
  }

  .review-interval-notice {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--green-800);
  }

  .load-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  /* ---- 用途选择 ---- */
  .goal-onboarding {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .goal-intro {
    max-width: 700px;
  }

  .goal-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(22px, 2.4vw, 28px);
    font-weight: 700;
    line-height: 1.25;
    color: var(--ink);
  }

  .goal-desc {
    margin: 8px 0 0;
    font-size: 14px;
    line-height: 1.7;
    color: var(--ink-2);
  }

  .goal-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 12px;
  }

  .goal-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    min-width: 0;
    padding: 16px 18px 14px;
    text-align: left;
    color: var(--ink);
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 14px;
    box-shadow: var(--shadow);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      transform var(--duration-fast) ease,
      box-shadow var(--duration-fast) ease;
  }

  .goal-card:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 45%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 38%, var(--card));
    transform: translateY(-2px);
    box-shadow: var(--shadow-card);
  }

  .goal-card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .goal-card:disabled {
    opacity: 0.62;
  }

  .goal-card-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .goal-name {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    color: var(--green-800);
  }

  .goal-en {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
    letter-spacing: 0.02em;
  }

  .goal-card-desc {
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .goal-books {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .goal-books-summary {
    font-weight: 600;
    color: var(--ink-2);
  }

  .goal-book-names {
    overflow-wrap: anywhere;
  }

  .goal-cta {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-top: auto;
    padding-top: 6px;
    font-size: 13px;
    font-weight: 700;
    color: var(--green-700);
  }

  /* ---- 当前词书栏 ---- */
  .book-bar {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px 18px;
    flex-wrap: wrap;
    padding: 18px 20px;
    margin-bottom: 14px;
  }

  .book-bar-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .book-bar-title-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .book-bar-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 21px;
    font-weight: 700;
    line-height: 1.3;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .goal-chip,
  .active-chip {
    display: inline-flex;
    align-items: center;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.5;
    white-space: nowrap;
  }

  .goal-chip {
    background: var(--surface-subtle);
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .active-chip {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .book-bar-sub {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .book-bar-desc {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .book-bar-tags,
  .book-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .meta-tag {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 6px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 11.5px;
    line-height: 1.5;
  }

  .book-total {
    font-size: 12px;
    color: var(--ink-3);
  }

  .book-progress {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin-top: 2px;
  }

  .progress-text {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .progress-track {
    height: 7px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--green-700), var(--green-500));
    transition: width var(--duration-card) var(--ease-out-spring);
  }

  .book-source-details {
    margin-top: 2px;
  }
  .book-source-details summary {
    font-size: 12px;
    color: var(--ink-3);
    cursor: pointer;
    user-select: none;
    width: fit-content;
  }
  .book-source-details summary:hover {
    color: var(--ink-2);
  }
  .book-source-details .book-source {
    margin-top: 6px;
  }

  .book-source {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .book-bar-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    flex-shrink: 0;
  }

  .other-books {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
    margin: 0 0 14px;
  }

  .other-books-label {
    font-size: 12px;
    color: var(--ink-3);
  }

  .other-book {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--card);
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.5;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .other-book:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
  }

  .other-book-title {
    font-weight: 600;
    color: var(--ink);
  }

  .other-book-meta {
    color: var(--ink-3);
  }

  /* ---- 今日学习条 ---- */
  .study-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px 18px;
    flex-wrap: wrap;
    margin: 0 0 4px;
  }

  .study-stats {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .study-stats b {
    color: var(--green-800);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .daily-form {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .daily-form label {
    font-weight: 600;
  }

  .daily-form input {
    width: 68px;
    padding: 5px 8px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    font-size: 13px;
    text-align: center;
  }

  .daily-form input:focus {
    outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent);
    outline-offset: 1px;
    border-color: transparent;
  }

  .daily-hint {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .study-tools {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .tool-toggle.is-active {
    border-color: color-mix(in srgb, var(--green-700) 45%, var(--rule));
    background: var(--green-wash);
    color: var(--green-800);
  }

  .recall-card {
    margin: 10px 0 4px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .recall-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 13px;
    color: var(--ink);
  }

  .recall-count {
    font-size: 12px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .recall-items {
    display: grid;
    gap: 6px;
    max-height: 220px;
    overflow: auto;
  }

  .recall-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 10px;
    padding: 8px 10px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .recall-item:hover {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
  }

  .recall-word {
    font-family: var(--font-display);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .recall-action {
    font-size: 12px;
    color: var(--green-800);
    white-space: nowrap;
  }

  .recall-meaning,
  .recall-example {
    grid-column: 1 / -1;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .recall-example {
    color: var(--ink-3);
  }

  .recall-retry {
    align-self: flex-start;
  }

  .vocab :global(.alert) {
    margin: 10px 0;
  }

  /* ---- 新词卡片 ---- */
  .study-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 18px;
    margin-top: 28px;
    padding: 26px 28px 24px;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 4px 16px 16px 16px;
    box-shadow: var(--shadow-card);
    animation: card-enter var(--duration-card) var(--ease-out-spring);
  }

  .study-card::before {
    content: '新词卡';
    position: absolute;
    top: -25px;
    left: -1px;
    padding: 4px 14px 7px;
    border-radius: 8px 8px 0 0;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.2;
  }

  @keyframes card-enter {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .card-top {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .word-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 10px;
  }

  .word-title {
    margin: 0;
    font-family: var(--font-display);
    font-style: italic;
    font-size: clamp(30px, 4vw, 40px);
    font-weight: 600;
    line-height: 1.12;
    color: var(--green-800);
    overflow-wrap: anywhere;
  }

  .ipa {
    font-size: 14px;
    color: var(--ink-2);
  }

  .card-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }

  .speak-word-btn {
    color: var(--green-700);
  }

  .card-example {
    margin: 0;
    padding: 14px 16px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 12px;
    font-family: var(--font-display);
    font-size: 16px;
    line-height: 1.65;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .reveal-area {
    display: flex;
    justify-content: flex-start;
  }

  .reveal-btn {
    min-height: 42px;
    padding: 10px 22px;
  }

  .answer-area {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-top: 16px;
    border-top: 1px dashed var(--rule);
    animation: answer-fade var(--duration-fast) ease-out;
  }

  @keyframes answer-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .senses {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .sense-item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 15px;
    line-height: 1.65;
    color: var(--ink);
  }

  .sense-item em {
    min-width: 26px;
    font-family: var(--font-display);
    font-style: italic;
    font-size: 14px;
    color: var(--brass-ink);
  }

  .sense-item em.domain-tag {
    min-width: 0;
    font-family: var(--sans);
    font-style: normal;
    font-size: 11.5px;
    line-height: 1.6;
    padding: 0 5px;
    border-radius: 5px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-3);
    white-space: nowrap;
  }

  .sense-indent {
    display: inline-block;
    width: 26px;
    flex: none;
  }

  .domain-details {
    font-size: 13px;
    color: var(--ink-2);
  }

  .domain-details > summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .domain-details > summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .domain-details .senses {
    margin-top: 8px;
  }

  .coach-study-row {
    display: flex;
    margin: 10px 0 2px;
  }

  .ratings {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .rating-btn {
    flex: 1;
    min-width: 64px;
    min-height: 42px;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 600;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      transform var(--duration-fast) ease;
  }

  .rating-btn:hover:not(:disabled) {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    transform: translateY(-1px);
  }

  .rating-btn.tone-again:hover:not(:disabled) {
    border-color: var(--danger);
    background: var(--danger-wash);
  }

  .rating-btn.tone-hard:hover:not(:disabled) {
    border-color: var(--brass);
    background: var(--brass-wash);
  }

  .rating-btn.tone-good:hover:not(:disabled),
  .rating-btn.tone-easy:hover:not(:disabled) {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .rating-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  /* ---- 完成状态 ---- */
  .done-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    margin-top: 22px;
    padding: 36px 28px;
    text-align: center;
  }

  .done-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    color: var(--ink);
  }

  .done-desc {
    margin: 0;
    max-width: 460px;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .done-actions {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .next-book {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    max-width: 100%;
    padding: 12px 16px;
    border-radius: 12px;
    border: 1px dashed var(--rule);
    background: var(--paper-2);
  }

  .next-book strong {
    font-family: var(--font-display);
    font-size: 16px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .next-label {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--green-700);
    letter-spacing: 0.02em;
  }

  /* ---- 我的词书 / 添加词书 ---- */
  .books-note {
    margin: 0 0 18px;
    padding: 10px 14px;
    border-radius: 10px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 12.5px;
    line-height: 1.6;
  }

  .books-section {
    margin-bottom: 30px;
  }

  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 12px;
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 700;
    color: var(--ink);
  }

  .section-title small {
    margin-left: 8px;
    font-family: var(--sans);
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-3);
  }

  .my-books {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .my-book,
  .catalog-book {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding: 18px 20px;
  }

  .my-books .my-book.is-active {
    border-color: color-mix(in srgb, var(--green-700) 42%, var(--rule));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--green-700) 12%, transparent);
  }

  .book-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px 10px;
  }

  .book-head-main {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .book-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    line-height: 1.35;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .book-chips {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .book-count {
    font-size: 12px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .book-subtitle {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .book-desc {
    margin: 0;
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .book-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 4px;
  }

  .in-study-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px 12px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 12.5px;
    font-weight: 600;
  }

  .filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-bottom: 14px;
  }

  .filter-chip {
    padding: 5px 13px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .filter-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .filter-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .filter-chip:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .catalog-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
    gap: 12px;
  }

  .empty-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 30px 24px;
    text-align: center;
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
  }

  .empty-desc {
    margin: 0 0 4px;
    max-width: 420px;
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .btn.is-added {
    color: var(--ink-2);
    opacity: 0.8;
  }

  @media (max-width: 719px) {
    .vocab {
      padding: var(--page-top-pad, 18px) 16px 40px;
    }

    .page-title {
      font-size: 26px;
    }

    .goal-grid,
    .catalog-grid {
      grid-template-columns: 1fr;
    }

    .book-bar {
      padding: 16px;
    }

    .book-bar-actions {
      width: 100%;
    }

    .book-bar-actions .btn {
      flex: 1;
    }

    .study-toolbar {
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }

    .daily-form {
      width: 100%;
    }

    .study-card {
      margin-top: 26px;
      padding: 20px 16px 18px;
    }

    .word-title {
      font-size: 32px;
    }

    .ratings {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
    }

    .my-book,
    .catalog-book {
      padding: 16px;
    }
  }
</style>

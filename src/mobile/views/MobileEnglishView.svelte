<script lang="ts">
  import { mobileToast } from '../theme/toast.svelte';
  /**
   * 英语 · 居中专注 + M3 Supporting Pane
   * - 顶部「背词 / 听说 / Coach」三段胶囊
   * - 背词：真实挂载 MobileVocabDeck，4 档大拇指评分写入 FSRS
   * - 听说：逐段同屏双语流 + 单手音频条（原生 speakEnglish）+ 口语测评卡
   * - Coach：真实会话列表与 Ice 英语 Coach 入口
   * - 平板横屏：右侧 360px 固定栏展示词书与进度
   */
  import { onDestroy, onMount } from 'svelte';
  import Icon, { type IconName } from '../../components/Icon.svelte';
  import MobileVocabDeck from '../components/english/MobileVocabDeck.svelte';
  import MobileVocabListStudy from '../components/english/MobileVocabListStudy.svelte';
  import MobileVocabPicker from '../components/english/MobileVocabPicker.svelte';
  import {
    buildStudyCards,
    shuffleItems,
    vocabRatingToFsrs,
    type VocabDeckCard,
    type VocabRating
  } from '../components/english/mobileVocabStudy';
  import MobileBilingualStream, {
    type BilingualPair
  } from '../components/english/MobileBilingualStream.svelte';
  import MobileAudioThumbBar, {
    type AudioRate,
    type MobileVoiceId
  } from '../components/english/MobileAudioThumbBar.svelte';
  import MobileSpeakingEvalCard, {
    type SpeakingEvalMode
  } from '../components/english/MobileSpeakingEvalCard.svelte';
  import {
    JOE_UNAVAILABLE_NOTICE,
    createEnglishAudioController
  } from '../components/english/englishAudioController';
  import {
    addVocabBook,
    chooseVocabGoals,
    dueCount,
    getVocabBookToday,
    getVocabGoalState,
    listEnglishCoachSessions,
    listMyVocabBooks,
    listVocabBooks,
    lookupLearnerExtension,
    setActiveVocabBook,
    setVocabDailyNew,
    type DictLearnerExtension,
    type EnglishCoachSession,
    type Rating,
    type VocabBookStatus,
    type VocabBookToday,
    type VocabGoal,
    type VocabGoalState
  } from '../../lib';
  import { androidBridge, type MobileFormFactor } from '../bridge';

  type EnglishSegment = 'vocab' | 'listen' | 'coach';
  type StudyMode = 'card' | 'list';

  const STUDY_MODE_KEY = 'lo.mobile.vocab.mode.v1';
  const SHUFFLE_KEY = 'lo.mobile.vocab.shuffle.v1';
  const DAILY_NEW_MAX = 200;

  interface Props {
    formFactor: MobileFormFactor;
    initialEnglishSegment?: EnglishSegment | null;
    initialCoachSessionId?: string | null;
    onWordsDueChange?: (count: number) => void;
    onNavigate: (route: string) => void;
    onOpenIce: (context?: { prompt?: string; label?: string }) => void;
  }

  let {
    formFactor,
    onWordsDueChange,
    initialEnglishSegment = null,
    initialCoachSessionId = null,
    onNavigate,
    onOpenIce
  }: Props = $props();

  const isLandscape = $derived(formFactor === 'tablet-landscape');
  const margin = $derived(formFactor === 'phone' ? '16' : '24');
  const columns = $derived(isLandscape ? '2' : '1');

  const SEGMENTS: { key: EnglishSegment; label: string; icon: IconName }[] = [
    { key: 'vocab', label: '背词', icon: 'words' },
    { key: 'listen', label: '听说', icon: 'headphones' },
    { key: 'coach', label: 'Coach', icon: 'sparkles' }
  ];

  const MODE_LABELS: Record<EnglishCoachSession['mode'], string> = {
    listening: '精听',
    speaking: '口语',
    writing: '写作',
    translation: '翻译',
    expressions: '表达'
  };

  const MODE_ICONS: Record<EnglishCoachSession['mode'], IconName> = {
    listening: 'headphones',
    speaking: 'mic',
    writing: 'pen',
    translation: 'translate',
    expressions: 'sparkles'
  };

  const VOCAB_TO_FSRS: Record<VocabRating, Rating> = {
    forgot: 1,
    fuzzy: 2,
    remembered: 3,
    easy: 4
  };

  const GOAL_OPTIONS: { id: VocabGoal; label: string; en: string; desc: string }[] = [
    { id: 'cet4', label: '四级', en: 'CET-4', desc: '真题高频词 + 完整大纲词' },
    { id: 'cet6', label: '六级', en: 'CET-6', desc: '高频词、新增词与全量词' },
    { id: 'kaoyan', label: '考研', en: '考研英语', desc: '高频词与考研大纲词' },
    { id: 'ielts', label: '雅思', en: 'IELTS', desc: '学术核心词与高频词' },
    { id: 'toefl', label: '托福', en: 'TOEFL', desc: '核心高频词与大纲词' }
  ];

  const GOAL_LABELS: Record<VocabGoal, string> = {
    cet4: '四级',
    cet6: '六级',
    kaoyan: '考研',
    ielts: '雅思',
    toefl: '托福'
  };

  const LISTEN_TITLE = '校园晨听 · 精听练习';
  const LISTEN_PAIRS: BilingualPair[] = [
    {
      en: 'Good listening starts with noticing the rhythm of a sentence, not every single word.',
      zh: '好的精听，从感受句子的节奏开始，而不是死盯每一个单词。'
    },
    {
      en: 'Listen to the whole line once, then read the Chinese right below to check what you caught.',
      zh: '先把整句听一遍，再顺着下方紧接的中文检查自己听懂了什么。'
    },
    {
      en: 'Tap any pair to hear it again, slow it down when a phrase feels blurry, and repeat the tricky part.',
      zh: '轻点任意一段即可重听；遇到模糊的词组就放慢语速，把难点单独重复。'
    },
    {
      en: 'When you feel ready, move to the speaking check and try to read the same line aloud.',
      zh: '准备好后，切换到口语测评，试着把同一句话大声读出来。'
    }
  ];

  let segment = $state<EnglishSegment>('vocab');
  let lastSyncedSegment: EnglishSegment | null = null;
  let lastOpenedCoachId: string | null = null;

  $effect(() => {
    const next = initialEnglishSegment;
    if (next && next !== lastSyncedSegment) {
      lastSyncedSegment = next;
      segment = next;
    }
  });

  $effect(() => {
    const sid = initialCoachSessionId;
    if (!sid || sid === lastOpenedCoachId || loading) return;
    lastOpenedCoachId = sid;
    const hit = coachSessions.find((item) => item.id === sid);
    onOpenIce({
      label: hit ? `英语 Coach · ${hit.title}` : '英语 Coach',
      prompt: hit
        ? `请继续这轮英语 Coach 练习（${hit.title}，模式：${MODE_LABELS[hit.mode] ?? hit.mode}），先给我一句热身引导或下一步任务。`
        : '请帮我继续刚才的英语 Coach 练习，直接给出下一步训练。'
    });
  });
  let vocabToday = $state<VocabBookToday | null>(null);
  let totalDue = $state(0);
  let coachSessions = $state<EnglishCoachSession[]>([]);
  let loading = $state(true);
  let vocabCards = $state<VocabDeckCard[]>([]);
  let difficult = $state<VocabDeckCard[]>([]);
  let revealed = $state<string | null>(null);
  let deckIndex = $state(0);
  let studyMode = $state<StudyMode>(
    typeof localStorage !== 'undefined' && localStorage.getItem(STUDY_MODE_KEY) === 'list' ? 'list' : 'card'
  );
  let shuffleOn = $state(
    typeof localStorage !== 'undefined' && localStorage.getItem(SHUFFLE_KEY) === '1'
  );
  let pickerOpen = $state(false);
  let extensions = $state<Record<string, DictLearnerExtension | null>>({});
  let extLoadingWord = $state<string | null>(null);
  let goalState = $state<VocabGoalState>({ onboarded: false, goals: [] });
  let catalog = $state<VocabBookStatus[]>([]);
  let myBooks = $state<VocabBookStatus[]>([]);
  let goalBusy = $state<VocabGoal | null>(null);
  let bookBusy = $state<string | null>(null);
  let bookMessage = $state('');
  let bookError = $state('');
  let dailyNew = $state(10);
  let dailyNewSaving = $state(false);
  let dailyNewError = $state('');
  let dueHydrated = false;

  let playing = $state(false);
  let audioRate = $state<AudioRate>(1);
  let sentenceLoop = $state(false);
  let voice = $state<MobileVoiceId>('ljspeech');
  let joeAvailable = $state(false);
  let pronPackInstalled = $state(false);
  let companionConfigured = $state(false);
  let companionOnline = $state(false);
  let activePairIndex = $state(0);
  let ttsNotice = $state('');

  const audio = createEnglishAudioController({
    onChange: (snap) => {
      voice = snap.voiceId;
      playing = snap.playing;
      sentenceLoop = snap.loop;
      audioRate = (snap.rate === 0.75 || snap.rate === 1 || snap.rate === 1.25
        ? snap.rate
        : 1) as AudioRate;
      joeAvailable = snap.joeAvailable;
      pronPackInstalled = snap.pronPackInstalled;
      ttsNotice = snap.notice;
    }
  });

  onMount(() => {
    void load();
  });

  onDestroy(() => {
    audio.dispose();
  });

  async function refreshVocab() {
    try {
      const today = await getVocabBookToday();
      vocabToday = today;
      totalDue = today.dueCount;
      if (!dueHydrated) dailyNew = today.dailyNew;
    } catch {
      // The book snapshot already includes the global review queue.
      totalDue = await dueCount().catch(() => totalDue);
    }
    onWordsDueChange?.(totalDue);
  }

  async function refreshBooks() {
    const safe = <T,>(fn: (() => Promise<T>) | undefined, fallback: T): Promise<T> =>
      typeof fn === 'function' ? Promise.resolve().then(fn).catch(() => fallback) : Promise.resolve(fallback);
    const [catalogRes, mineRes, goalRes] = await Promise.all([
      safe<VocabBookStatus[]>(typeof listVocabBooks === 'function' ? listVocabBooks : undefined, []),
      safe<VocabBookStatus[]>(typeof listMyVocabBooks === 'function' ? listMyVocabBooks : undefined, []),
      safe<VocabGoalState>(
        typeof getVocabGoalState === 'function' ? getVocabGoalState : undefined,
        { onboarded: false, goals: [] }
      )
    ]);
    catalog = Array.isArray(catalogRes) ? catalogRes : [];
    myBooks = Array.isArray(mineRes) ? mineRes : [];
    goalState = goalRes ?? { onboarded: false, goals: [] };
  }

  async function load() {
    loading = true;
    const [, coachRes] = await Promise.allSettled([
      Promise.all([refreshVocab(), refreshBooks()]),
      listEnglishCoachSessions(3)
    ]);
    coachSessions = coachRes.status === 'fulfilled' ? coachRes.value : [];
    resetQueue(vocabToday ? buildStudyCards(vocabToday) : []);
    loading = false;
    void hydrateExtras();
  }

  function resetQueue(cards: VocabDeckCard[]) {
    vocabCards = shuffleOn ? shuffleItems(cards) : cards;
    deckIndex = 0;
    revealed = null;
  }

  async function hydrateExtras() {
    try {
      const mod = (await import('../../lib')) as unknown as {
        dueWords?: () => Promise<unknown[]>;
      };
      if (typeof mod.dueWords === 'function' && vocabToday) {
        const dueList = await mod.dueWords();
        const safeList = Array.isArray(dueList) ? (dueList as Parameters<typeof buildStudyCards>[1]) : [];
        const base = buildStudyCards(vocabToday, safeList);
        dueHydrated = true;
        if (deckIndex === 0 && difficult.length === 0 && !pickerOpen) resetQueue(base);
      }
    } catch {
      // 离线或测试桩缺少接口时仅展示今日新词，不阻塞页面
    }
    try {
      const availability = await audio.resolveAvailability();
      joeAvailable = availability.joeAvailable;
      pronPackInstalled = availability.localPackInstalled;
      companionConfigured = availability.companionConfigured;
      companionOnline = availability.companionOnline;
    } catch {
      joeAvailable = false;
      pronPackInstalled = false;
      companionOnline = false;
    }
  }

  function errorText(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  function markDifficult(card: VocabDeckCard) {
    difficult = [card, ...difficult.filter(item => item.word !== card.word)];
    revealed = null;
  }

  async function persistRating(card: VocabDeckCard, rating: VocabRating): Promise<boolean> {
    const fsrsRating = VOCAB_TO_FSRS[rating] ?? vocabRatingToFsrs(rating);
    try {
      const mod = (await import('../../lib')) as unknown as {
        learnVocabBookWord?: (word: string, rating: Rating) => Promise<unknown>;
        reviewWord?: (word: string, rating: Rating) => Promise<unknown>;
      };
      let wrote = false;
      if (card.kind === 'review') {
        if (typeof mod.reviewWord === 'function') {
          await mod.reviewWord(card.word, fsrsRating);
          wrote = true;
        }
      } else if (typeof mod.learnVocabBookWord === 'function') {
        await mod.learnVocabBookWord(card.word, fsrsRating);
        wrote = true;
      }
      if (wrote) {
        await refreshVocab();
        void refreshBooks();
      }
      return true;
    } catch {
      mobileToast.warning('未能保存评分', card.word + ' · 请稍后重新复习');
      return false;
    }
  }

  async function handleVocabRate(payload: {
    card: VocabDeckCard;
    rating: VocabRating;
    index: number;
  }) {
    if (payload.rating === 'forgot' || payload.rating === 'fuzzy') markDifficult(payload.card);
    await persistRating(payload.card, payload.rating);
  }

  async function handleListRate(payload: { card: VocabDeckCard; rating: VocabRating }) {
    if (payload.rating === 'forgot' || payload.rating === 'fuzzy') markDifficult(payload.card);
    const ok = await persistRating(payload.card, payload.rating);
    if (!ok) return;
    const key = payload.card.word.toLowerCase();
    vocabCards = vocabCards.filter((card) => card.word.toLowerCase() !== key);
  }

  function persistPref(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage may be unavailable in private/embedded contexts.
    }
  }

  function switchMode(next: StudyMode) {
    if (studyMode === next) return;
    const remaining = studyMode === 'card'
      ? vocabCards.slice(Math.min(deckIndex, vocabCards.length))
      : vocabCards;
    studyMode = next;
    persistPref(STUDY_MODE_KEY, next);
    vocabCards = shuffleOn ? shuffleItems(remaining) : remaining;
    deckIndex = 0;
    revealed = null;
    androidBridge.haptic('selection');
  }

  function reshuffleRemaining() {
    if (studyMode === 'card') {
      const cut = Math.min(deckIndex, vocabCards.length);
      vocabCards = [...vocabCards.slice(0, cut), ...shuffleItems(vocabCards.slice(cut))];
    } else {
      vocabCards = shuffleItems(vocabCards);
    }
    revealed = null;
  }

  function toggleShuffle() {
    shuffleOn = !shuffleOn;
    persistPref(SHUFFLE_KEY, shuffleOn ? '1' : '0');
    if (shuffleOn) reshuffleRemaining();
    androidBridge.haptic('selection');
  }

  function openPicker() {
    pickerOpen = true;
    androidBridge.haptic('tap');
  }

  function closePicker() {
    pickerOpen = false;
    androidBridge.haptic('selection');
  }

  function startPicked(cards: VocabDeckCard[]) {
    pickerOpen = false;
    resetQueue(cards);
    androidBridge.haptic('tap');
  }

  function retryDifficult() {
    if (difficult.length === 0) return;
    resetQueue(difficult);
    androidBridge.haptic('tap');
  }

  async function handleReveal(card: VocabDeckCard) {
    const word = card.word;
    if (Object.hasOwn(extensions, word) || extLoadingWord === word) return;
    extLoadingWord = word;
    try {
      const ext = typeof lookupLearnerExtension === 'function'
        ? await lookupLearnerExtension(word)
        : null;
      extensions = { ...extensions, [word]: ext };
    } catch {
      extensions = { ...extensions, [word]: null };
    } finally {
      if (extLoadingWord === word) extLoadingWord = null;
    }
  }

  function handleSpeak(word: string) {
    try {
      void androidBridge.speakEnglish(word, { voiceId: voice, rate: audioRate }).catch(() => {});
    } catch {
      // Browser preview without speech synthesis is a silent no-op.
    }
  }

  async function reloadVocab() {
    await Promise.all([refreshVocab(), refreshBooks()]);
    difficult = [];
    dueHydrated = false;
    resetQueue(vocabToday ? buildStudyCards(vocabToday) : []);
    void hydrateExtras();
  }

  async function chooseGoal(goal: VocabGoal) {
    if (goalBusy || typeof chooseVocabGoals !== 'function') return;
    goalBusy = goal;
    bookError = '';
    bookMessage = '';
    try {
      await chooseVocabGoals([goal]);
      await reloadVocab();
    } catch (error) {
      bookError = errorText(error, '保存学习目标失败，请重试。');
    } finally {
      goalBusy = null;
    }
  }

  async function addBookById(bookId: string) {
    if (bookBusy || typeof addVocabBook !== 'function') return;
    bookBusy = bookId;
    bookError = '';
    bookMessage = '';
    try {
      await addVocabBook(bookId);
      await reloadVocab();
      const added = catalog.find((item) => item.id === bookId) ?? myBooks.find((item) => item.id === bookId);
      bookMessage = added ? `已添加《${added.title}》` : '已添加到我的词书';
    } catch (error) {
      bookError = errorText(error, '添加词书失败，请重试。');
    } finally {
      bookBusy = null;
    }
  }

  async function activateBook(bookId: string) {
    if (bookBusy || typeof setActiveVocabBook !== 'function') return;
    bookBusy = bookId;
    bookError = '';
    bookMessage = '';
    try {
      await setActiveVocabBook(bookId);
      pickerOpen = false;
      await reloadVocab();
    } catch (error) {
      bookError = errorText(error, '切换当前词书失败，请重试。');
    } finally {
      bookBusy = null;
    }
  }

  async function saveDailyNew() {
    if (dailyNewSaving) return;
    const count = Math.round(Number(dailyNew));
    if (!Number.isSafeInteger(count) || count < 1 || count > DAILY_NEW_MAX) {
      dailyNewError = `每日新词需为 1–${DAILY_NEW_MAX} 的整数`;
      return;
    }
    if (typeof setVocabDailyNew !== 'function') {
      dailyNewError = '当前环境暂不支持修改每日新词';
      return;
    }
    dailyNewSaving = true;
    dailyNewError = '';
    try {
      await setVocabDailyNew(count);
      await reloadVocab();
      bookMessage = `每日新词已设为 ${count}`;
    } catch (error) {
      dailyNewError = errorText(error, '保存每日新词失败，请重试。');
    } finally {
      dailyNewSaving = false;
    }
  }

  const segmentIndex = $derived(SEGMENTS.findIndex((item) => item.key === segment));
  const book = $derived(vocabToday?.book ?? null);
  const bookProgress = $derived(
    typeof book?.progress === 'number' ? Math.min(1, Math.max(0, book.progress)) : 0
  );
  const BOOK_RING_C = 2 * Math.PI * 24;
  const bookRingOffset = $derived(+(BOOK_RING_C * (1 - bookProgress)).toFixed(2));
  const activePair = $derived(LISTEN_PAIRS[activePairIndex] ?? LISTEN_PAIRS[0]);
  const evalMode = $derived<SpeakingEvalMode>(
    pronPackInstalled
      ? 'local'
      : companionConfigured && companionOnline
        ? 'companion'
        : 'unavailable'
  );

  const dueStat = $derived(totalDue > 0 ? String(totalDue) : '已清空');
  const newStat = $derived((vocabToday?.newWords?.length ?? 0) > 0 ? String(vocabToday!.newWords.length) : '待抽取');
  const learnedStat = $derived(
    vocabToday && vocabToday.dailyNew > 0
      ? `${vocabToday.learnedToday}/${vocabToday.dailyNew}`
      : '未设目标'
  );

  function selectSegment(next: EnglishSegment) {
    if (next === segment) return;
    androidBridge.haptic('selection');
    if (segment === 'listen' && next !== 'listen') {
      audio.stop();
    }
    segment = next;
  }

  // 在精听 / Coach 子页或选词面板按系统返回键时先回到默认背词页，而不是直接跳出英语空间。
  $effect(() => {
    if (segment === 'vocab' && !pickerOpen) return;
    return androidBridge.onSystemBack(() => {
      if (pickerOpen) {
        pickerOpen = false;
        return true;
      }
      selectSegment('vocab');
      return true;
    });
  });

  function go(route: string, haptic: 'selection' | 'tap' = 'tap') {
    androidBridge.haptic(haptic);
    onNavigate(route);
  }

  function askIce(prompt: string, label: string) {
    androidBridge.haptic('tap');
    onOpenIce({ prompt, label });
  }

  async function startSentence(text: string) {
    const res = await audio.playSentence(text);
    if (!res.ok && !res.cancelled) androidBridge.haptic('error');
  }

  function handleAudioToggle(next: boolean) {
    if (!next) {
      audio.stop();
      return;
    }
    const pair = activePair;
    if (!pair || !pair.en.trim()) {
      playing = false;
      ttsNotice = '当前段落暂无可朗读英文';
      return;
    }
    void startSentence(pair.en);
  }

  function handleRateChange(next: AudioRate) {
    audioRate = next;
    audio.setRate(next);
  }

  function handleLoopChange(next: boolean) {
    sentenceLoop = next;
    audio.setLoop(next);
  }

  async function handleVoiceChange(next: MobileVoiceId) {
    const res = await audio.selectVoice(next);
    if (!res.ok) ttsNotice = res.notice || JOE_UNAVAILABLE_NOTICE;
  }

  function handleVoiceUnavailable() {
    ttsNotice = JOE_UNAVAILABLE_NOTICE;
  }

  function handleSelectPair(_index: number, pair: BilingualPair) {
    if (playing && pair.en.trim()) void startSentence(pair.en);
  }

  function installPronunciationPack() {
    go('settings');
  }

  function connectCompanion() {
    go('sync');
  }

  function formatDate(ts: number): string {
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
</script>

{#snippet recallList()}
  <section class="recall m-card" data-recall-list aria-label="本轮难词">
    <header><strong>本轮难词</strong><span>{difficult.length} 词</span></header>
    {#if difficult.length}
      <div class="recall-items">
        {#each difficult as card (card.word)}
          <button type="button" data-recall-word aria-expanded={revealed === card.word}
            onclick={() => revealed = revealed === card.word ? null : card.word}>
            <span>{card.word}</span>
            <span>{revealed === card.word ? '收起' : '看释义'}</span>
            {#if revealed === card.word}
              <span class="sense">{card.definition || '暂无释义'}</span>
              {#if card.example}<span class="sense" lang="en">{card.example}</span>{/if}
            {/if}
          </button>
        {/each}
      </div>
      <button type="button" class="recall-retry m-pressable" data-action="retry-difficult" onclick={retryDifficult}>
        <Icon name="rotate" size={14} />
        回背这 {difficult.length} 词
      </button>
    {:else}
      <p>选「忘了」或「模糊」的词会留在这里，回看不计分。</p>
    {/if}
  </section>
{/snippet}

{#snippet speakingEval()}
  <section class="m-eval-section" aria-label="口语发音评分">
    <h3 class="m-eval-title">口语发音测评</h3>
    <MobileSpeakingEvalCard
      result={null}
      mode={evalMode}
      targetText={activePair?.en ?? ''}
      onInstall={installPronunciationPack}
      onConnectCompanion={connectCompanion}
    />
  </section>
{/snippet}

{#snippet listenConsole()}
  <section class="m-listen-side m-card" data-listen-console="true" aria-label="精听段落控制台">
    <div class="m-side-head">
      <h3 class="m-side-title">精听段落</h3>
      <span class="m-side-count">{activePairIndex + 1} / {LISTEN_PAIRS.length}</span>
    </div>
    <div class="m-pair-list">
      {#each LISTEN_PAIRS as pair, index (index)}
        <button
          type="button"
          class="m-pair-item m-pressable"
          class:is-active={activePairIndex === index}
          data-pair-index={index}
          aria-pressed={activePairIndex === index}
          onclick={() => {
            androidBridge.haptic('selection');
            activePairIndex = index;
            handleSelectPair(index, pair);
          }}
        >
          <span class="m-pair-order" aria-hidden="true">{index + 1}</span>
          <span class="m-pair-preview" lang="en">{pair.en}</span>
        </button>
      {/each}
    </div>
  </section>
{/snippet}

{#snippet vocabSummary()}
  <section class="m-english-summary m-card" data-vocab-summary="true" aria-label="词书与进度">
    <div class="m-summary-head">
      <div class="m-summary-dial" aria-hidden="true">
        <svg viewBox="0 0 60 60" width="60" height="60">
          <circle class="m-dial-track" cx="30" cy="30" r="24" />
          <circle
            class="m-dial-fill"
            cx="30"
            cy="30"
            r="24"
            stroke-dasharray={BOOK_RING_C}
            stroke-dashoffset={bookRingOffset}
          />
        </svg>
        <span class="m-dial-pct">{book ? `${Math.round(bookProgress * 100)}%` : '待选'}</span>
      </div>
      <div class="m-summary-copy">
        <p class="m-summary-kicker">
          <Icon name="library" size={13} />
          当前词书
        </p>
        <h3 class="m-summary-title">{book ? book.title : '尚未选择词书'}</h3>
      </div>
    </div>

    <div class="m-summary-stats">
      <div class="m-stat">
        <span class="m-stat-value" class:is-soft={totalDue === 0}>{dueStat}</span>
        <span class="m-stat-label">今日到期</span>
      </div>
      <div class="m-stat">
        <span class="m-stat-value" class:is-soft={newStat === '待抽取'}>{newStat}</span>
        <span class="m-stat-label">今日新词</span>
      </div>
      <div class="m-stat">
        <span class="m-stat-value" class:is-soft={learnedStat === '未设目标'}>{learnedStat}</span>
        <span class="m-stat-label">今日已学</span>
      </div>
    </div>

    <details class="book-extras">
      <summary>词书管理与语音设置状态</summary>
    {#if bookError}<p class="m-book-error" role="alert">{bookError}</p>{/if}
    {#if bookMessage}<p class="m-book-notice" role="status">{bookMessage}</p>{/if}
    {#if myBooks.length > 0}
      <div class="m-other-books">
        <p class="m-other-title">我的词书</p>
        <ul class="m-other-list">
          {#each myBooks as item (item.id)}
            <li class="m-other-row">
              <button
                type="button"
                class="m-other-switch m-pressable"
                class:is-active={item.active}
                disabled={bookBusy !== null}
                data-book-switch={item.id}
                onclick={() => void activateBook(item.id)}
              >
                <span class="m-other-name">
                  <Icon name={item.active ? 'check' : 'bookmark'} size={13} />
                  {item.title}
                </span>
                <span class="m-other-meta">{item.memorizedCount}/{item.wordCount} · {Math.round(item.progress * 100)}%</span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {:else if vocabToday && vocabToday.otherBooks.length > 0}
      <div class="m-other-books">
        <p class="m-other-title">我的其他词书</p>
        <ul class="m-other-list">
          {#each vocabToday.otherBooks as other (other.id)}
            <li class="m-other-row">
              <button
                type="button"
                class="m-other-switch m-pressable"
                disabled={bookBusy !== null}
                data-book-switch={other.id}
                onclick={() => void activateBook(other.id)}
              >
                <span class="m-other-name">
                  <Icon name="bookmark" size={13} />
                  {other.title}
                </span>
                <span class="m-other-meta">{Math.round(other.progress * 100)}% · 剩 {other.remaining} 词</span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if catalog.length > 0}
      <div class="m-other-books">
        <p class="m-other-title">添加词书</p>
        <ul class="m-other-list">
          {#each catalog.filter((item) => !item.added) as item (item.id)}
            <li class="m-other-row">
              <span class="m-other-name">
                <Icon name="library" size={13} />
                {item.title}
              </span>
              <button
                type="button"
                class="m-book-add m-pressable"
                disabled={bookBusy !== null}
                data-book-add={item.id}
                onclick={() => void addBookById(item.id)}
              >{bookBusy === item.id ? '添加中…' : `+ 添加 · ${item.wordCount} 词`}</button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if book}
      <form
        class="m-daily-form"
        onsubmit={(event) => {
          event.preventDefault();
          void saveDailyNew();
        }}
      >
        <label for="mobile-vocab-daily">每日新词</label>
        <input
          id="mobile-vocab-daily"
          type="number"
          min="1"
          max={DAILY_NEW_MAX}
          step="1"
          inputmode="numeric"
          bind:value={dailyNew}
          disabled={dailyNewSaving}
        />
        <button type="submit" class="m-book-add m-pressable" disabled={dailyNewSaving}>
          {dailyNewSaving ? '保存中…' : '保存'}
        </button>
      </form>
      {#if dailyNewError}<p class="m-book-error" role="alert">{dailyNewError}</p>{/if}
    {/if}

    <div class="m-engine-strip" aria-label="离线语音与测评状态">
      <span class="m-engine-chip is-ready">
        <Icon name="volume" size={12} />
        LJSpeech 已内置
      </span>
      <span class="m-engine-chip" class:is-ready={joeAvailable}>
        Joe {joeAvailable ? '已就绪' : '可选'}
      </span>
      <span class="m-engine-chip" class:is-ready={evalMode !== 'unavailable'}>
        {evalMode === 'local' ? '离线评分' : evalMode === 'companion' ? '伴侣代评' : '发音包待装'}
      </span>
    </div>
    </details>
  </section>
{/snippet}

<div
  class="m-view m-english m-page"
  data-view="english"
  data-form-factor={formFactor}
  data-margin={margin}
  data-columns={columns}
  data-has-side-pane={isLandscape ? 'true' : 'false'}
>
  <div class="m-english-head-bar">
    <header class="m-english-head">
      <h1 class="m-page-title">英语</h1>
      {#if totalDue > 0}
        <span class="m-due-pill" data-due-pill="true">
          <Icon name="clock" size={13} />
          {totalDue} 词到期
        </span>
      {/if}
    </header>

    <div class="m-seg" role="tablist" aria-label="英语功能">
      <span
        class="m-seg-thumb"
        aria-hidden="true"
        style:transform={`translateX(${segmentIndex * 100}%)`}
      ></span>
      {#each SEGMENTS as item (item.key)}
        <button
          type="button"
          role="tab"
          class="m-seg-btn m-pressable"
          class:is-active={segment === item.key}
          aria-selected={segment === item.key}
          data-english-segment={item.key}
          onclick={() => selectSegment(item.key)}
        >
          <Icon name={item.icon} size={16} />
          <span>{item.label}</span>
        </button>
      {/each}
    </div>
  </div>

  <div class="m-english-layout" class:m-supporting-layout={isLandscape}>
    <div class="m-english-main">
      {#if segment === 'vocab'}
        <section class="m-vocab-stage m-form-measure" data-english-panel="vocab">
          {#if pickerOpen}
            <MobileVocabPicker book={book} mode={studyMode} onStart={startPicked} onClose={closePicker} onSpeak={handleSpeak} />
          {:else}
          <div class="m-vocab-deck-shell">
            {#if loading && !vocabToday}
              <div class="m-english-loading m-card" role="status">
                <span class="m-loading-orb" aria-hidden="true">
                  <Icon name="words" size={22} />
                </span>
                <p>正在整理今天的词单…</p>
              </div>
            {:else if !book && !loading}
              <div class="m-vocab-onboarding m-card" data-vocab-onboarding="true">
                <h2 class="m-onboard-title">选择你的背词目标</h2>
                <p class="m-onboard-desc">
                  {#if goalState.onboarded && goalState.goals.length > 0}
                    当前目标：{goalState.goals.map((goal) => GOAL_LABELS[goal] ?? goal).join('、')}。选择新的目标会加入对应词书，已背的词不会丢失。
                  {:else}
                    选一个主要用途，自动加入与电脑端相同的词书，按真题考频或词频顺序背词。
                  {/if}
                </p>
                {#if bookError}<p class="m-book-error" role="alert">{bookError}</p>{/if}
                <div class="goal-grid">
                  {#each GOAL_OPTIONS as option (option.id)}
                    {@const books = catalog.filter((item) => item.goal === option.id)}
                    <button
                      type="button"
                      class="goal-card m-pressable"
                      data-goal={option.id}
                      disabled={goalBusy !== null}
                      onclick={() => void chooseGoal(option.id)}
                    >
                      <span class="goal-head">
                        <strong>{option.label}</strong>
                        <span>{option.en}</span>
                      </span>
                      <span class="goal-desc">{option.desc}</span>
                      <span class="goal-meta">
                        {#if books.length > 0}
                          {books.length} 本词书 · {books.reduce((sum, item) => sum + item.wordCount, 0)} 词
                        {:else}
                          点击添加对应词书
                        {/if}
                      </span>
                      <span class="goal-cta">{goalBusy === option.id ? '正在添加…' : '选择并开始背'}</span>
                    </button>
                  {/each}
                </div>
                {#if catalog.length > 0}
                  <div class="m-onboard-catalog">
                    <p class="m-other-title">或者直接添加单本词书</p>
                    <ul class="m-other-list">
                      {#each catalog as item (item.id)}
                        <li class="m-other-row">
                          <span class="m-other-name">
                            <Icon name="library" size={13} />
                            {item.title}
                          </span>
                          <button
                            type="button"
                            class="m-book-add m-pressable"
                            disabled={bookBusy !== null || item.added}
                            data-book-add={item.id}
                            onclick={() => void addBookById(item.id)}
                          >{item.added ? '已添加' : bookBusy === item.id ? '添加中…' : `+ 添加 · ${item.wordCount} 词`}</button>
                        </li>
                      {/each}
                    </ul>
                  </div>
                {/if}
              </div>
            {:else}
              <div class="m-vocab-toolbar" data-vocab-toolbar="true">
                <div class="m-vocab-mode" role="group" aria-label="背诵形式">
                  <button
                    type="button"
                    class="m-vocab-tool m-pressable"
                    class:is-active={studyMode === 'card'}
                    aria-pressed={studyMode === 'card'}
                    data-study-mode="card"
                    onclick={() => switchMode('card')}
                  >
                    <Icon name="review" size={15} />
                    卡片
                  </button>
                  <button
                    type="button"
                    class="m-vocab-tool m-pressable"
                    class:is-active={studyMode === 'list'}
                    aria-pressed={studyMode === 'list'}
                    data-study-mode="list"
                    onclick={() => switchMode('list')}
                  >
                    <Icon name="columns" size={15} />
                    列表
                  </button>
                </div>
                <div class="m-vocab-tools" role="group" aria-label="背词工具">
                  <button
                    type="button"
                    class="m-vocab-tool m-pressable"
                    class:is-active={shuffleOn}
                    aria-pressed={shuffleOn}
                    data-action="vocab-shuffle"
                    title="随机打乱剩余单词顺序"
                    onclick={toggleShuffle}
                  >
                    <Icon name="rotate" size={15} />
                    随机
                  </button>
                  <button
                    type="button"
                    class="m-vocab-tool m-pressable"
                    data-action="vocab-pick"
                    onclick={openPicker}
                  >
                    <Icon name="search" size={15} />
                    选词
                  </button>
                </div>
              </div>

              {#if studyMode === 'list'}
                <MobileVocabListStudy
                  cards={vocabCards}
                  bookTitle={book?.title ?? '今日背词'}
                  extensions={extensions}
                  extLoadingWord={extLoadingWord}
                  onReveal={handleReveal}
                  onSpeak={handleSpeak}
                  onRate={handleListRate}
                  onBackToCard={() => switchMode('card')}
                />
              {:else}
                <MobileVocabDeck
                  cards={vocabCards}
                  bind:index={deckIndex}
                  bookTitle={book?.title ?? '今日背词'}
                  embedded={true}
                  numericRatingKeys={true}
                  extensions={extensions}
                  extLoadingWord={extLoadingWord}
                  onReveal={handleReveal}
                  onSpeak={handleSpeak}
                  onRate={handleVocabRate}
                />
              {/if}
            {/if}

            <div class="m-vocab-actions">
              <button
                type="button"
                class="m-vocab-ice-link m-pressable"
                data-action="vocab-ice"
                onclick={() => askIce('帮我安排今天的背词节奏', '背词')}
              >
                <Icon name="sparkles" size={14} />
                让 Ice 排今日词单
              </button>
            </div>
          </div>
          {/if}
          {#if !isLandscape}
            {#if formFactor !== 'phone'}{@render recallList()}{/if}
            {@render vocabSummary()}
          {/if}
        </section>
      {:else if segment === 'listen'}
        <section class="m-listen-stage m-form-measure" data-english-panel="listen">
          <div class="m-listen-bar">
            <h2 class="m-listen-title">逐段同屏双语精听</h2>
            <span class="m-listen-progress">第 {activePairIndex + 1} / {LISTEN_PAIRS.length} 段</span>
          </div>

          <MobileBilingualStream
            pairs={LISTEN_PAIRS}
            bind:activeIndex={activePairIndex}
            label="逐段同屏双语精听"
            onSelectPair={handleSelectPair}
          />

          {#if ttsNotice}
            <p class="m-tts-notice" role="status">
              <Icon name="alert" size={15} />
              {ttsNotice}
            </p>
          {/if}

          <div class="m-audio-dock">
            <MobileAudioThumbBar
              bind:playing
              bind:rate={audioRate}
              bind:sentenceLoop
              bind:voice
              joeAvailable={joeAvailable}
              title={`${LISTEN_TITLE} · 第 ${activePairIndex + 1} 段`}
              onToggle={handleAudioToggle}
              onRateChange={handleRateChange}
              onLoopChange={handleLoopChange}
              onVoiceChange={handleVoiceChange}
              onVoiceUnavailable={handleVoiceUnavailable}
            />
          </div>

          {#if !isLandscape}
            {@render speakingEval()}
          {/if}
        </section>
      {:else}
        <section class="m-coach-stage m-form-measure" data-english-panel="coach">
          <div class="m-coach-bar">
            <h2 class="m-coach-bar-title">英语 Coach</h2>
            <button
              type="button"
              class="m-coach-start m-pressable"
              data-action="start-coach"
              onclick={() => {
                androidBridge.haptic('tap');
                const recent = coachSessions[0];
                onOpenIce({
                  label: recent ? `英语 Coach · ${recent.title}` : '英语 Coach',
                  prompt: recent
                    ? `我想继续最近的英语 Coach 练习「${recent.title}」，请先带我进入下一轮互动训练。`
                    : `我想开始一轮英语 Coach 互动练习${book?.title ? `（当前词书：${book.title}）` : ''}，请先给我一道简短热身题或口语场景。`
                });
              }}
            >
              <Icon name="compass" size={16} />
              打开 Coach
            </button>
          </div>

          <div class="m-coach-sessions m-card">
            <div class="m-coach-sessions-head">
              <h3 class="m-coach-heading">最近对话</h3>
              {#if coachSessions.length > 0}
                <span class="m-session-count">{coachSessions.length}</span>
              {/if}
            </div>
            {#if loading}
              <p class="m-empty-line">正在读取对话…</p>
            {:else if coachSessions.length === 0}
              <div class="m-coach-empty">
                <span class="m-coach-ice" aria-hidden="true">
                  <img src="./ice/listen.webp" alt="" draggable="false" />
                </span>
                <h4 class="m-coach-empty-title">还没有 Coach 对话</h4>
                <p class="m-coach-empty-text">点上方按钮开始第一轮，Ice 会陪你从精听、口语到写作逐项练起来。</p>
                <button
                  type="button"
                  class="m-primary-btn m-pressable"
                  data-action="coach-empty-start"
                  onclick={() => askIce('我想开始一轮英语 Coach 练习', '英语 Coach')}
                >
                  <Icon name="sparkles" size={15} />
                  让 Ice 开启第一轮
                </button>
              </div>
            {:else}
              <div class="m-coach-list">
                {#each coachSessions as session (session.id)}
                  <button
                    type="button"
                    class="m-coach-row m-pressable"
                    data-coach-session={session.id}
                    onclick={() => {
                      androidBridge.haptic('tap');
                      onOpenIce({
                        label: `英语 Coach · ${session.title}`,
                        prompt: `继续这轮英语 Coach 对话「${session.title}」（${MODE_LABELS[session.mode] ?? session.mode}），请衔接上次进度开始下一题。`
                      });
                    }}
                  >
                    <span class="m-coach-icon" aria-hidden="true">
                      <Icon name={MODE_ICONS[session.mode] ?? 'sparkles'} size={17} />
                    </span>
                    <span class="m-coach-main">
                      <span class="m-coach-title">{session.title}</span>
                      <span class="m-coach-meta">
                        {MODE_LABELS[session.mode] ?? session.mode} · {formatDate(session.updatedAt)}
                      </span>
                    </span>
                    <span class="m-coach-arrow" aria-hidden="true">
                      <Icon name="back" size={17} />
                    </span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        </section>
      {/if}
    </div>

    {#if isLandscape}
      <aside
        class="m-side-pane m-english-side"
        data-side-pane="english"
        data-side-segment={segment}
        aria-label={segment === 'listen' ? '精听控制台' : segment === 'coach' ? '练习词书上下文' : '词书与进度'}
      >
        {#if segment === 'listen'}
          {@render listenConsole()}
          {@render speakingEval()}
        {:else if segment === 'coach'}
          {@render vocabSummary()}
        {:else}
          {@render recallList()}
          {@render vocabSummary()}
        {/if}
      </aside>
    {/if}
  </div>
</div>

<style>
  .m-english {
    padding-top: var(--m-space-2);
    overflow-x: clip;
    padding-bottom: var(--m-space-4);
  }

  .m-english-head-bar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 1080px;
    margin: 0 auto var(--m-space-4);
  }

  .m-english[data-form-factor='tablet-landscape'] .m-english-head-bar {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-english[data-form-factor='tablet-landscape'] .m-english-head {
    margin: 0;
    padding-inline: 0;
  }

  .m-english[data-form-factor='tablet-landscape'] .m-seg {
    margin: 0;
    width: 340px;
    flex-shrink: 0;
  }

  .m-english[data-form-factor='tablet-landscape'] .m-form-measure {
    max-width: 720px;
  }

  .m-english[data-form-factor='tablet-portrait'] .m-listen-stage,
  .m-english[data-form-factor='tablet-portrait'] .m-coach-stage {
    max-width: 720px;
  }

  .m-listen-side {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-side-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-side-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-side-count {
    flex-shrink: 0;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .m-pair-list {
    display: flex;
    flex-direction: column;
  }

  .m-pair-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 8px;
    border: none;
    border-top: 1px solid var(--m-rule-soft);
    border-radius: 0;
    background: transparent;
    color: var(--m-ink-2);
    text-align: left;
    cursor: pointer;
  }

  .m-pair-item:first-child {
    border-top: none;
  }

  .m-pair-item.is-active {
    border-radius: 8px;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-pair-order {
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-surface-muted);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-pair-item.is-active .m-pair-order {
    background: var(--m-accent);
    color: #ffffff;
  }

  .m-pair-preview {
    flex: 1;
    min-width: 0;
    font-size: var(--m-type-meta);
    line-height: 1.45;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .m-summary-dial {
    position: relative;
    width: 60px;
    height: 60px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .m-summary-dial svg {
    transform: rotate(-90deg);
  }

  .m-dial-track {
    fill: none;
    stroke: color-mix(in srgb, var(--m-accent) 16%, transparent);
    stroke-width: 5.5;
  }

  .m-dial-fill {
    fill: none;
    stroke: var(--m-accent);
    stroke-width: 5.5;
    stroke-linecap: round;
    transition: stroke-dashoffset 480ms var(--m-spring-smooth);
  }

  .m-dial-pct {
    position: absolute;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-primary);
  }

  .m-engine-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 8px;
    border-top: var(--m-hairline) solid var(--m-rule);
  }

  .m-engine-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px;
    border-radius: 999px;
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-engine-chip.is-ready {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-english-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
    max-width: 1080px;
    margin: 0 auto var(--m-space-4);
  }

  .m-english[data-form-factor='tablet-landscape'] .m-english-head {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-page-title {
    margin: 0;
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--m-ink);
  }

  .m-due-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent-wash);
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-seg {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0;
    padding: 8px;
    max-width: 480px;
    margin: 0 auto var(--m-space-4);
    border-radius: 999px;
    background: color-mix(in srgb, var(--m-surface-muted) 86%, transparent);
    border: var(--m-hairline) solid var(--m-crystal-border);
    box-shadow:
      inset 0 1px 3px rgba(19, 57, 106, 0.08),
      0 1px 0 rgba(255, 255, 255, 0.8);
  }

  .m-seg-thumb {
    position: absolute;
    top: 8px;
    bottom: 8px;
    left: 8px;
    width: calc((100% - 16px) / 3);
    border-radius: 999px;
    background: var(--m-crystal-bg);
    border: var(--m-hairline) solid var(--m-crystal-border);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.98),
      0 4px 12px -4px rgba(19, 57, 106, 0.16);
    transition: transform var(--m-dur-smooth) var(--m-ease-smooth);
    will-change: transform;
  }

  .m-seg-btn {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    transition: color 160ms ease;
  }

  .m-seg-btn.is-active {
    color: var(--m-primary);
    font-weight: 600;
  }

  .m-english-layout {
    max-width: 1080px;
    margin-inline: auto;
    min-width: 0;
  }

  .m-english[data-form-factor='tablet-landscape'] .m-english-layout {
    max-width: 1120px;
    padding-inline: 8px;
  }

  .m-english-main {
    min-width: 0;
  }

  .m-vocab-stage,
  .m-listen-stage,
  .m-coach-stage {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-4);
    min-width: 0;
  }

  .m-english[data-form-factor='phone'] .m-english-head {
    margin: 0;
    align-items: center;
  }

  .m-vocab-deck-shell {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-4);
    min-width: 0;
  }

  .m-english-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--card-gap);
    padding: var(--card-inset);
    text-align: center;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
  }

  .m-loading-orb {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-vocab-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  .m-vocab-ice-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 8px;
    border: none;
    border-radius: var(--m-radius-control);
    background: transparent;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 500;
    cursor: pointer;
  }

  .m-primary-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 16px;
    border-radius: 999px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    border: none;
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    box-shadow: var(--m-btn-primary-shadow);
  }

  .m-listen-bar,
  .m-coach-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    padding: 8px;
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
    border: var(--m-hairline) solid var(--m-rule);
  }

  .m-listen-title,
  .m-coach-bar-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    min-width: 0;
  }

  .m-listen-progress {
    flex-shrink: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .m-coach-start {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 16px;
    border: none;
    border-radius: var(--m-radius-control);
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-eval-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-tts-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-warning-wash);
    color: var(--m-warning);
    font-size: var(--m-type-meta);
    line-height: 1.5;
  }

  .m-audio-dock {
    position: relative;
  }

  .m-audio-dock :global(.m-audio-thumb) {
    bottom: calc(var(--m-bottomnav-h) + var(--m-safe-bottom) + var(--m-space-2));
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-md);
  }

  .m-eval-title {
    margin: 0;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
  }

  .m-coach-sessions {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-coach-sessions-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-coach-heading {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-summary-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-summary-copy {
    min-width: 0;
  }

  .m-summary-kicker {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-3);
  }

  .m-summary-title {
    margin: 8px 0 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-session-count {
    flex-shrink: 0;
    min-width: 38px;
    min-height: 28px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-accent-wash);
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-primary);
    font-variant-numeric: tabular-nums;
  }

  .m-english-summary {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-summary-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .m-stat {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 0;
    font-variant-numeric: tabular-nums;
  }

  .m-stat + .m-stat {
    border-inline-start: var(--m-hairline) solid var(--m-rule);
    padding-inline-start: 8px;
  }

  .m-stat-value {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }

  .m-stat-value.is-soft {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
  }

  .m-stat-label {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-other-title {
    margin: 0 0 8px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-3);
  }

  .m-other-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-other-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: var(--m-type-meta);
  }

  .m-other-name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--m-ink);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .m-other-meta {
    color: var(--m-ink-3);
    flex-shrink: 0;
  }

  .m-empty-line {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-coach-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 16px 8px;
    text-align: center;
  }

  .m-coach-ice {
    width: 60px;
    height: 60px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--m-accent-wash);
    border: var(--m-hairline) solid var(--m-rule);
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
  }

  .m-coach-ice img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
  }

  .m-coach-empty-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-coach-empty-text {
    margin: 0 0 8px;
    max-width: 34ch;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.55;
  }

  .m-coach-list {
    display: flex;
    flex-direction: column;
  }

  .m-coach-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 52px;
    padding: 8px 0;
    border: none;
    border-top: var(--m-hairline) solid var(--m-rule);
    background: transparent;
    color: var(--m-ink);
    cursor: pointer;
    text-align: left;
  }

  .m-coach-row:first-child {
    border-top-color: transparent;
    padding-top: 8px;
  }

  .m-coach-icon {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-surface-soft);
    color: var(--m-primary);
  }

  .m-coach-main {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    min-width: 0;
  }

  .m-coach-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-coach-meta {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-coach-arrow {
    color: var(--m-ink-3);
    flex-shrink: 0;
    display: inline-flex;
    transform: rotate(180deg);
  }

  .book-extras summary {
    padding-block: 8px;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    cursor: pointer;
  }
  .book-extras[open] .m-engine-strip { margin-top: 8px; }
  .m-english[data-form-factor='tablet-portrait'] .m-english-head-bar {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    max-width: 560px;
  }
  .m-english[data-form-factor='tablet-portrait'] .m-english-head,
  .m-english[data-form-factor='tablet-portrait'] .m-seg { margin: 0; }
  .m-english[data-form-factor='tablet-portrait'] .m-seg { width: 56%; }

  .recall {
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }
  .recall header, .recall button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .recall header span, .recall p, .recall button span:nth-child(2) {
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
  }
  .recall p { margin: 8px 0 0; }
  .recall-items { max-height: 24dvh; overflow: auto; margin-top: 8px; }
  .recall button {
    width: 100%;
    min-height: 48px;
    flex-wrap: wrap;
    text-align: left;
    padding: 8px;
    border: 0;
    border-top: 1px solid var(--m-rule-soft);
    background: transparent;
    color: var(--m-primary);
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  .recall button[aria-expanded='true'] { background: var(--m-accent-wash); border-radius: 8px; }
  .sense { flex-basis: 100%; color: var(--m-ink); font-weight: 400; }
  .recall-retry {
    width: 100%;
    min-height: 44px;
    margin-top: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-vocab-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .m-vocab-mode {
    display: inline-flex;
    gap: 8px;
    padding: 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
  }

  .m-vocab-tools {
    display: inline-flex;
    gap: 8px;
  }

  .m-vocab-tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink-2);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-vocab-mode .m-vocab-tool {
    padding: 0 16px;
    border: none;
    background: transparent;
  }

  .m-vocab-mode .m-vocab-tool.is-active {
    background: var(--m-surface);
    color: var(--m-primary);
    box-shadow: var(--m-card-shadow);
  }

  .m-vocab-tools .m-vocab-tool.is-active {
    border-color: transparent;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-vocab-onboarding {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
  }

  .m-onboard-title {
    margin: 0;
    color: var(--m-ink);
    font-size: var(--m-type-title);
    font-weight: 600;
  }

  .m-onboard-desc {
    margin: 0;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.55;
  }

  .goal-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 8px;
  }

  .goal-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    min-width: 0;
    padding: 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
    color: var(--m-ink);
    text-align: left;
    font: inherit;
    cursor: pointer;
  }

  .goal-card:disabled {
    opacity: 0.6;
  }

  .goal-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .goal-head strong {
    font-family: var(--m-font-serif);
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-primary);
  }

  .goal-head span,
  .goal-meta {
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
  }

  .goal-desc {
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.5;
  }

  .goal-cta {
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-onboard-catalog {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-book-error,
  .m-book-notice {
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    font-size: var(--m-type-meta);
    line-height: 1.5;
  }

  .m-book-error {
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-book-notice {
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-other-switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 0 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .m-other-switch.is-active {
    border-color: transparent;
    background: var(--m-accent-wash);
    color: var(--m-primary);
  }

  .m-other-switch:disabled {
    opacity: 0.6;
  }

  .m-book-add {
    flex-shrink: 0;
    min-height: 44px;
    padding: 0 16px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-primary);
    font: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-book-add:disabled {
    opacity: 0.55;
  }

  .m-daily-form {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
  }

  .m-daily-form label {
    font-weight: 600;
  }

  .m-daily-form input {
    width: 72px;
    min-height: 44px;
    padding: 0 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-size: var(--m-type-body);
    text-align: center;
  }

  .m-side-pane {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-4);
    position: sticky;
    top: calc(var(--m-safe-top) + 16px);
  }

  @media (min-width: 840px) {
    .m-english-layout.m-supporting-layout {
      grid-template-columns: minmax(0, 1fr) var(--m-side-pane);
      align-items: start;
      gap: var(--m-pane-gap);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-seg-thumb,
    .m-seg-btn {
      transition: none;
    }
  }
</style>

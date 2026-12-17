<script lang="ts">
  import MissingOriginal from '../components/MissingOriginal.svelte';
  let repairId = $state('');
  let manageId = $state('');
  import {
    accountAvailable,
    bookmarkletSource,
    deleteArticle,
    getArticle,
    getCurrentUser,
    getHomeStats,
    getLastLearningLocation,
    importFile,
    importText,
    listArticles,
    listSavedWords,
    listSpaces,
    lookup,
    onAccountChanged,
    onArticlesChanged,
    onSpacesChanged,
    onStatsChanged,
    onWordsChanged,
    saveWord,
    savedForms,
    sentenceAt,
    speakWord,
    ttsSupported,
    updateArticleMeta,
    validateLastLearningLocation,
    type AccountUser,
    type Article,
    type ArticleSummary,
    type DictEntry,
    type HomeStats,
    type LearningLocationRecord,
    type MaterialSourceType,
    type MaterialStudyStatus,
    type StudySpace
  } from '../lib';
  import Icon from '../components/Icon.svelte';
  import BookCover from '../components/BookCover.svelte';
  import { isFileMaterial } from '../components/bookCover';
  import { EXAM_LABELS, formatRelativeTime, readingProgress } from '../components/format';

  interface Props {
    onOpenArticle: (id: string, page?: number) => void;
    onOpenSpace?: (id: string, tab?: string) => void;
    onGoReview: () => void;
    onGoSettings: (focus?: 'ai' | 'account' | 'bookmarklet') => void;
    onPreloadReader?: () => void;
    onPreloadReview?: () => void;
    onPreloadSettings?: () => void;
  }

  let {
    onOpenArticle,
    onOpenSpace,
    onGoReview,
    onGoSettings,
    onPreloadReader,
    onPreloadReview,
    onPreloadSettings
  }: Props = $props();

  const MATERIAL_TYPE_OPTIONS: { id: MaterialSourceType; label: string }[] = [
    { id: 'textbook', label: '教材' },
    { id: 'slides', label: '讲义' },
    { id: 'notes', label: '笔记' },
    { id: 'exercise', label: '习题' },
    { id: 'article', label: '文章' },
    { id: 'other', label: '其他' }
  ];

  const MATERIAL_TYPE_LABELS: Record<MaterialSourceType, string> = {
    textbook: '教材',
    slides: '讲义',
    notes: '笔记',
    exercise: '习题',
    article: '文章',
    other: '其他'
  };

  const STUDY_STATUS_OPTIONS: { id: MaterialStudyStatus; label: string }[] = [
    { id: 'not_started', label: '未学习' },
    { id: 'in_progress', label: '学习中' },
    { id: 'completed', label: '已学习' }
  ];

  const FALLBACK_WORDS = [
    'glance',
    'retrieval',
    'consolidate',
    'vivid',
    'serendipity',
    'encounter',
    'curious',
    'interval',
    'anchor',
    'resonate',
    'linger',
    'eloquent',
    'nuance',
    'detour',
    'kindle'
  ];



  let articles = $state<ArticleSummary[]>([]);
  let loadingList = $state(true);
  let accountAvail = $state(false);
  let accountUser = $state<AccountUser | null>(null);
  let stats = $state<HomeStats>({
    todayWordsRead: 0,
    dailyGoal: 1000,
    streakDays: 0,
    last14Days: Array(14).fill(0),
    weekWordsRead: 0,
    lastWeekWordsRead: 0,
    dueCount: 0,
    savedCount: 0,
    weekNewWords: 0,
    weekNewByTag: {}
  });

  // "继续阅读": the article to pick up, an excerpt from it, and one word from that excerpt as a 词条 card.
  type ContinueMode = 'continue' | 'start' | 'again';
  let continueArticle = $state<Article | null>(null);
  let continueMode = $state<ContinueMode>('continue');
  let continueProgress = $state(0);
  let savedFormSet = $state<Set<string>>(new Set());
  let featured = $state<{ entry: DictEntry; sentence: string; saved: boolean } | null>(null);
  let featuredSaving = $state(false);
  const canSpeak = ttsSupported();

  // Function words and very common words never make an interesting 词条.
  const COMMON = new Set(
    'about after again against because before being between could during every first great might never other people should something still their there these thing think those through under where which while would years'.split(' ')
  );

  // Import state
  let quickInput = $state('');
  let pastedMultiline = $state('');
  let pasteTitle = $state('');
  let showAdvancedImport = $state(false);
  let demoOpen = $state(false);
  let showStats = $state(false);
  let showFilters = $state(false);
  let importing = $state(false);
  let importStatus = $state('');
  let importError = $state('');
  let dragDepth = $state(0);
  let fileInputEl = $state<HTMLInputElement | null>(null);

  // Web page bookmarklet (available right on the home import area)
  let bookmarkletCopied = $state(false);
  let bookmarkletHint = $state('');
  let appUrl = $derived(typeof window !== 'undefined' ? window.location.href.split('#')[0] : '');
  let bookmarkletHref = $derived(appUrl ? bookmarkletSource(appUrl) : 'javascript:void(0)');

  async function copyBookmarklet() {
    try {
      await navigator.clipboard.writeText(bookmarkletHref);
      bookmarkletCopied = true;
      bookmarkletHint =
        '脚本已复制。在书签栏右键「添加网页 / 新建书签」，名称填「导入 Learning OS」，网址粘贴并保存即可。';
      setTimeout(() => (bookmarkletCopied = false), 2200);
    } catch {
      bookmarkletHint = '无法自动写入剪贴板，请直接把「导入 Learning OS」按钮拖到书签栏。';
    }
  }

  // Study spaces, material classification & filters (R7 / R8)
  let spaces = $state<StudySpace[]>([]);
  let importSpaceId = $state('');
  let importSourceType = $state<MaterialSourceType | ''>('');
  let filterSpaceId = $state('');
  let filterSourceType = $state<MaterialSourceType | ''>('');
  let filterStudyStatus = $state<MaterialStudyStatus | ''>('');
  let assigningId = $state<string | null>(null);

  // A4: "继续上次学习"
  let lastLocation = $state<LearningLocationRecord | null>(null);

  async function refreshSpaces() {
    try {
      spaces = await listSpaces();
    } catch {
      spaces = [];
    }
  }

  async function refreshLastLocation() {
    try {
      const result = await validateLastLearningLocation(getLastLearningLocation());
      lastLocation = result.valid ? result.location : null;
    } catch {
      lastLocation = null;
    }
  }

  function spaceName(id: string | undefined): string {
    if (!id) return '未归属课程';
    return spaces.find((s) => s.id === id)?.name ?? '未知课程';
  }

  /** Three-state study status: explicit meta wins, otherwise inferred from reading progress. */
  function studyStatusOf(a: ArticleSummary): MaterialStudyStatus {
    if (a.studyStatus) return a.studyStatus;
    const p = readingProgress(a);
    if (p >= 0.99) return 'completed';
    if (p > 0 || (a.lastPage ?? 1) > 1) return 'in_progress';
    return 'not_started';
  }

  function studyStatusLabel(a: ArticleSummary): string {
    const status = studyStatusOf(a);
    if (status === 'completed') return '已学习';
    if (status === 'in_progress') {
      return a.lastPage && a.lastPage > 1 ? `学习中 · 第 ${a.lastPage} 页` : '学习中';
    }
    return '未学习';
  }

  function alignedCopyLabel(a: ArticleSummary): string | null {
    const kind = a.sourceArticleId ? '对齐译本' : '对齐译文';
    if (a.alignedPages && a.alignedPages.length > 0) {
      const done = a.alignedPages.filter((p) => p.status === 'done').length;
      return `${kind} · ${done}/${a.alignedPages.length} 页`;
    }
    if (a.sourceArticleId) {
      return '对齐译本';
    }
    return null;
  }

  let group = $state<'english-reading' | 'course-material'>('english-reading');

  async function regroup(id: string, value: string) {
    try {
      await updateArticleMeta(id, {roleOverride: value === 'english-reading' || value === 'course-material' ? value : undefined});
    } catch {
      importError = '分组保存失败，请重试。';
    }
  }

  let filteredArticles = $derived(
    articles.filter((a) => {
      if (a.role !== group) return false;
      if (filterSpaceId === '__none__' && a.spaceId) return false;
      if (filterSpaceId && filterSpaceId !== '__none__' && a.spaceId !== filterSpaceId) return false;
      if (filterSourceType && (a.sourceType ?? '') !== filterSourceType) return false;
      if (filterStudyStatus && studyStatusOf(a) !== filterStudyStatus) return false;
      return true;
    })
  );

  const hasActiveFilters = $derived(
    filterSpaceId !== '' || filterSourceType !== '' || filterStudyStatus !== ''
  );

  function clearFilters() {
    filterSpaceId = '';
    filterSourceType = '';
    filterStudyStatus = '';
  }

  async function assignSpace(articleId: string, spaceId: string) {
    if (assigningId) return;
    assigningId = articleId;
    try {
      await updateArticleMeta(articleId, { spaceId });
    } finally {
      assigningId = null;
    }
  }

  function importOptions(): { spaceId?: string; sourceType?: MaterialSourceType } {
    return {
      ...(importSpaceId ? { spaceId: importSpaceId } : {}),
      ...(importSourceType ? { sourceType: importSourceType } : {})
    };
  }

  // Delete confirmation state
  let confirmingId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);

  // Ambient & hero demo animation state
  let wordsLayerEl = $state<HTMLElement | null>(null);
  let demoEl = $state<HTMLElement | null>(null);
  let demoWordEl = $state<HTMLElement | null>(null);
  let demoPopEl = $state<HTMLElement | null>(null);
  let demoSvEl = $state<HTMLElement | null>(null);
  let demoCurEl = $state<SVGSVGElement | null>(null);

  let demoState = $state('');
  let demoPress = $state(false);
  let demoBonus = $state(0);
  let tabHidden = $state(typeof document !== 'undefined' ? document.hidden : false);
  let reducedMotion = $state(
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  let floatingPool = $state<string[]>([...FALLBACK_WORDS]);

  // Parallax & spotlight coordinates
  let mx = $state(0);
  let my = $state(0);
  let px = $state('50%');
  let py = $state('30%');

  async function refreshAll() {
    const [articleList, homeStats, savedList] = await Promise.all([
      listArticles(),
      getHomeStats(),
      listSavedWords()
    ]);
    articles = articleList;
    stats = homeStats;
    loadingList = false;

    // Build floating words pool: user's saved words first, padded with fallback words if < 8
    const userWords = savedList.map((w) => w.entry.word);
    if (userWords.length >= 8) {
      floatingPool = userWords;
    } else {
      const merged = new Set<string>(userWords);
      for (const fw of FALLBACK_WORDS) {
        merged.add(fw);
        if (merged.size >= 15) break;
      }
      floatingPool = Array.from(merged);
    }

    savedFormSet = await savedForms();
    await pickContinue(articleList.filter(a => a.role === 'english-reading' && a.readability === 'ok'));
    await refreshLastLocation();
  }

  // Prefer a half-read article; otherwise the newest unread one; otherwise the last one opened.
  async function pickContinue(list: ArticleSummary[]) {
    const byRecent = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
    const progressOf = (a: ArticleSummary) => readingProgress(a);
    let pick = byRecent.find((a) => progressOf(a) > 0 && progressOf(a) < 0.99);
    let mode: ContinueMode = 'continue';
    if (!pick) {
      pick = [...list].sort((a, b) => b.createdAt - a.createdAt).find((a) => progressOf(a) === 0);
      mode = 'start';
    }
    if (!pick) {
      pick = byRecent[0];
      mode = 'again';
    }
    if (!pick) {
      continueArticle = null;
      featured = null;
      return;
    }

    const full = continueArticle?.id === pick.id ? continueArticle : ((await getArticle(pick.id)) ?? null);
    continueArticle = full;
    continueMode = mode;
    continueProgress = progressOf(pick);
    if (full && featured?.sentence && excerptOf(full).includes(featured.sentence)) {
      // Same excerpt: keep the word, just refresh whether it is saved.
      featured = { ...featured, saved: isSaved(featured.entry) };
    } else {
      featured = full ? await pickFeaturedWord(full) : null;
    }
  }

  function isSaved(entry: DictEntry): boolean {
    return savedFormSet.has(entry.word.toLowerCase());
  }

  /** The first one or two body paragraphs, enough to fill the excerpt card. */
  function excerptOf(a: Article): string {
    const paras = a.blocks.filter((b) => b.type === 'p').map((b) => b.text);
    const text = paras[0] ?? a.blocks[0]?.text ?? '';
    return text.length < 160 && paras[1] ? `${text} ${paras[1]}` : text;
  }

  // An exam-tagged word from the excerpt that is not yet in the word book; longest words first.
  async function pickFeaturedWord(a: Article) {
    const text = excerptOf(a);
    const seen = new Set<string>();
    const candidates: { word: string; index: number }[] = [];
    for (const m of text.matchAll(/[A-Za-z][A-Za-z'-]{5,}/g)) {
      const lower = m[0].toLowerCase();
      if (seen.has(lower) || COMMON.has(lower)) continue;
      seen.add(lower);
      candidates.push({ word: m[0], index: m.index ?? 0 });
    }
    candidates.sort((x, y) => y.word.length - x.word.length);

    let fallback: { entry: DictEntry; sentence: string; saved: boolean } | null = null;
    for (const c of candidates.slice(0, 12)) {
      const { entry } = await lookup(c.word);
      if (!entry || entry.senses.length === 0) continue;
      const hit = { entry, sentence: sentenceAt(text, c.index), saved: isSaved(entry) };
      if (!hit.saved && entry.tags.length > 0) return hit;
      fallback ??= hit;
    }
    return fallback;
  }

  async function saveFeatured() {
    if (!featured || !continueArticle || featured.saved || featuredSaving) return;
    featuredSaving = true;
    try {
      await saveWord(featured.entry, {
        articleId: continueArticle.id,
        articleTitle: continueArticle.title,
        sentence: featured.sentence
      });
      featured = { ...featured, saved: true };
    } finally {
      featuredSaving = false;
    }
  }

  type Piece = { text: string; kind: '' | 'saved' | 'active' };
  /** Split the excerpt so saved words get the underline and the featured word gets the highlight. */
  let excerptPieces = $derived.by<Piece[]>(() => {
    if (!continueArticle) return [];
    const text = excerptOf(continueArticle);
    const featuredForms = new Set((featured?.entry.forms ?? []).map((f) => f.toLowerCase()));
    const out: Piece[] = [];
    let last = 0;
    let featuredShown = false;
    for (const m of text.matchAll(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)) {
      const lower = m[0].toLowerCase();
      const isFeatured = !featuredShown && featuredForms.has(lower);
      const kind: Piece['kind'] = isFeatured ? 'active' : savedFormSet.has(lower) ? 'saved' : '';
      if (!kind) continue;
      if (isFeatured) featuredShown = true;
      const i = m.index ?? 0;
      if (i > last) out.push({ text: text.slice(last, i), kind: '' });
      out.push({ text: m[0], kind });
      last = i + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last), kind: '' });
    return out;
  });

  const CONTINUE_COPY: Record<ContinueMode, { heading: string; button: string }> = {
    continue: { heading: '继续阅读', button: '继续阅读' },
    start: { heading: '开始阅读', button: '开始阅读' },
    again: { heading: '再读一遍', button: '再读一遍' }
  };

  $effect(() => {
    let alive = true;
    void refreshAll();
    void Promise.all([accountAvailable(), getCurrentUser()])
      .then(([avail, u]) => {
        if (!alive) return;
        accountAvail = avail;
        accountUser = u;
      })
      .catch(() => {
        if (!alive) return;
        accountAvail = false;
        accountUser = null;
      });
    const unsubArticles = onArticlesChanged(() => void refreshAll());
    const unsubWords = onWordsChanged(() => void refreshAll());
    const unsubStats = onStatsChanged(() => void refreshAll());
    const unsubSpaces = onSpacesChanged(() => void refreshSpaces());
    void refreshSpaces();
    const unsubAccount = onAccountChanged((u) => {
      accountUser = u;
      if (u) accountAvail = true;
    });
    return () => {
      alive = false;
      unsubArticles();
      unsubWords();
      unsubStats();
      unsubSpaces();
      unsubAccount();
    };
  });

  // Track visibility & prefers-reduced-motion
  $effect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = mq.matches;
    const onMqChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    const onVisChange = () => {
      tabHidden = document.hidden;
    };
    mq.addEventListener('change', onMqChange);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      mq.removeEventListener('change', onMqChange);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  });

  // Pointer parallax & spotlight (rAF smoothed, only on fine pointer devices)
  $effect(() => {
    if (reducedMotion) return;
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    if (!finePointer) return;

    let tx = 0.5;
    let ty = 0.3;
    let cx = 0.5;
    let cy = 0.3;
    let raf = 0;

    function step() {
      cx += (tx - cx) * 0.12;
      cy += (ty - cy) * 0.12;
      mx = Number((cx - 0.5).toFixed(3));
      my = Number((cy - 0.5).toFixed(3));
      px = `${(cx * 100).toFixed(1)}%`;
      py = `${(cy * 100).toFixed(1)}%`;
      raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.001 ? requestAnimationFrame(step) : 0;
    }

    function onPointerMove(e: PointerEvent) {
      if (document.hidden) return;
      tx = e.clientX / Math.max(1, window.innerWidth);
      ty = e.clientY / Math.max(1, window.innerHeight);
      if (!raf) raf = requestAnimationFrame(step);
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (raf) cancelAnimationFrame(raf);
    };
  });

  // Floating words spawner: a quiet, always-on backdrop of the shelf (paused when the tab is
  // hidden, off with reduced motion). Words come from the user's saved words first.
  $effect(() => {
    if (reducedMotion || tabHidden) return;
    const layer = wordsLayerEl;
    if (!layer) return;

    function spawnWord() {
      if (!layer || document.hidden || reducedMotion || layer.childElementCount >= 14) return;
      const pool = floatingPool.length > 0 ? floatingPool : FALLBACK_WORDS;
      const span = document.createElement('span');
      const size = 14 + Math.random() * 22;
      const dur = 18 + Math.random() * 14;
      span.className = 'floating-word';
      span.textContent = pool[(Math.random() * pool.length) | 0];
      span.style.left = `${(4 + Math.random() * 88).toFixed(1)}%`;
      span.style.fontSize = `${size.toFixed(1)}px`;
      span.style.setProperty('--o', (0.08 + ((size - 14) / 22) * 0.14).toFixed(2));
      span.style.setProperty('--sway', `${((Math.random() - 0.5) * 120).toFixed(0)}px`);
      span.style.animationDuration = `${dur.toFixed(1)}s`;
      span.addEventListener('animationend', () => span.remove(), { once: true });
      layer.appendChild(span);
    }

    const timer = setInterval(spawnWord, 1600);
    return () => {
      clearInterval(timer);
    };
  });

  // Hero product demo loop
  $effect(() => {
    if (!demoOpen) return;
    if (reducedMotion) {
      demoState = 's-saved';
      demoPress = false;
      demoBonus = 0;
      return;
    }
    if (tabHidden) return;

    let timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => {
      timers.push(setTimeout(fn, ms));
    };

    function playDemo() {
      timers.forEach(clearTimeout);
      timers = [];
      if (!demoEl || !demoWordEl || !demoPopEl || !demoSvEl || !demoCurEl) return;

      demoState = '';
      demoPress = false;
      demoBonus = 0;

      const st = demoEl.getBoundingClientRect();
      const wr = demoWordEl.getBoundingClientRect();
      const wx = wr.left - st.left + wr.width * 0.55;
      const wy = wr.top - st.top + wr.height * 0.6;

      demoCurEl.style.left = '78%';
      demoCurEl.style.top = '86%';

      at(400, () => {
        if (!demoCurEl) return;
        demoCurEl.style.left = `${wx}px`;
        demoCurEl.style.top = `${wy}px`;
      });
      at(1500, () => {
        demoPress = true;
      });
      at(1650, () => {
        demoPress = false;
        demoState = 's-hl';
        if (demoPopEl) {
          demoPopEl.style.left = `${Math.max(16, Math.min(st.width - 226, wr.left - st.left))}px`;
          demoPopEl.style.top = `${wr.bottom - st.top + 8}px`;
        }
      });
      at(1800, () => {
        demoState = 's-hl s-card';
      });
      at(2700, () => {
        if (!demoSvEl || !demoEl || !demoCurEl) return;
        const curSt = demoEl.getBoundingClientRect();
        const sv = demoSvEl.getBoundingClientRect();
        demoCurEl.style.left = `${sv.left - curSt.left + sv.width * 0.5}px`;
        demoCurEl.style.top = `${sv.top - curSt.top + sv.height * 0.5}px`;
      });
      at(3700, () => {
        demoPress = true;
        demoState = 's-hl s-card s-press';
      });
      at(3900, () => {
        demoPress = false;
      });
      at(4200, () => {
        demoState = 's-saved';
      });
      at(4700, () => {
        demoState = 's-saved s-bump';
        demoBonus = 1;
        if (demoCurEl) {
          demoCurEl.style.left = '82%';
          demoCurEl.style.top = '40%';
        }
      });
      at(7600, () => {
        if (!document.hidden && !reducedMotion) playDemo();
      });
    }

    const initial = setTimeout(playDemo, 300);
    return () => {
      clearTimeout(initial);
      timers.forEach(clearTimeout);
    };
  });

  let weekComparisonText = $derived.by(() => {
    const cur = stats.weekWordsRead;
    const prev = stats.lastWeekWordsRead;
    if (prev > 0) {
      const diffPct = Math.round(((cur - prev) / prev) * 100);
      if (diffPct > 0) return `，比上周多 ${diffPct}%。`;
      if (diffPct < 0) return `，上周读了 ${prev.toLocaleString()} 词。`;
      return `，与上周持平。`;
    }
    if (cur > 0) return `，保持良好的阅读节奏。`;
    return `，打开一篇文章开始今天的阅读吧。`;
  });

  // Goal ring calculations
  const RING_CIRC = 94.25;
  let goalPct = $derived(
    Math.min(100, Math.round((stats.todayWordsRead / Math.max(1, stats.dailyGoal)) * 100))
  );
  let ringDash = $derived(`${((goalPct / 100) * RING_CIRC).toFixed(1)} ${RING_CIRC}`);

  // Review estimate (20 seconds per word)
  let reviewEstimateText = $derived.by(() => {
    if (stats.dueCount <= 0) return '今日已完成';
    const mins = Math.max(1, Math.ceil((stats.dueCount * 20) / 60));
    return `约 ${mins} 分钟`;
  });

  function heatLevel(words: number): '' | 'a' | 'b' | 'c' {
    if (words <= 0) return '';
    const goal = Math.max(100, stats.dailyGoal);
    if (words < goal * 0.4) return 'a';
    if (words < goal * 0.85) return 'b';
    return 'c';
  }

  function hashArticleId(id: string): number {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function coverClasses(id: string): string {
    const h = hashArticleId(id);
    const colorIdx = (h % 4) + 1;
    const patIdx = ((h >> 3) % 4) + 1;
    return `cover c${colorIdx} pat${patIdx}`;
  }

  function articleOriginLabel(a: ArticleSummary): string {
    if (a.kind === 'sample') return '示例文章';
    if (a.kind === 'pdf') return a.siteName || 'PDF';
    if (a.siteName) return a.siteName;
    if (a.source) {
      try {
        const u = new URL(a.source);
        return u.hostname.replace(/^www\./, '');
      } catch {
        return a.source;
      }
    }
    return '粘贴文本';
  }

  function progressLabel(progress: number): string {
    const pct = Math.round(progress * 100);
    if (pct <= 0) return '未读';
    if (pct >= 99) return '已读完';
    return `读到 ${pct}%`;
  }

  function handleQuickPaste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (text.includes('\n')) {
      pastedMultiline = text;
    } else {
      pastedMultiline = '';
    }
  }

  async function handleImportSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (importing) return;
    importError = '';

    const rawText = (showAdvancedImport ? pastedMultiline : pastedMultiline || quickInput).trim();
    if (!rawText) {
      importError = '请先粘贴要阅读的英文正文，或选择文件导入。';
      return;
    }

    importing = true;
    importStatus = '正在导入文本…';
    try {
      const article = await importText(rawText, pasteTitle.trim() || undefined, importOptions());
      quickInput = '';
      pastedMultiline = '';
      pasteTitle = '';
      showAdvancedImport = false;
      onOpenArticle(article.id, article.lastPage);
    } catch (err) {
      importError = err instanceof Error ? err.message : '文本导入失败，请重试。';
    } finally {
      importing = false;
      importStatus = '';
    }
  }

  async function processFile(file: File) {
    if (importing) return;
    importError = '';
    importing = true;
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    importStatus = isPdf ? `正在解析 PDF「${file.name}」…` : `正在导入「${file.name}」…`;
    try {
      const article = await importFile(file, importOptions());
      onOpenArticle(article.id, article.lastPage);
    } catch (err) {
      importError = err instanceof Error ? err.message : '文件导入失败，请检查文件格式。';
    } finally {
      importing = false;
      importStatus = '';
      if (fileInputEl) fileInputEl.value = '';
    }
  }

  function onFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void processFile(file);
  }

  function hasFiles(e: DragEvent): boolean {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
  }

  function onWindowDragEnter(e: DragEvent) {
    if (repairId || !hasFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
  }

  function onWindowDragOver(e: DragEvent) {
    if (repairId || !hasFiles(e)) return;
    e.preventDefault();
  }

  function onWindowDragLeave(e: DragEvent) {
    if (repairId || !hasFiles(e)) return;
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
  }

  function onWindowDrop(e: DragEvent) {
    if (repairId || !hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    const file = e.dataTransfer?.files?.[0];
    if (file) void processFile(file);
  }

  async function confirmDelete(id: string) {
    if (deletingId) return;
    deletingId = id;
    try {
      await deleteArticle(id);
      confirmingId = null;
    } finally {
      deletingId = null;
    }
  }
</script>

<svelte:window
  ondragenter={onWindowDragEnter}
  ondragover={onWindowDragOver}
  ondragleave={onWindowDragLeave}
  ondrop={onWindowDrop}
/>

<!-- Ambient background layers (only on Home/Library view) -->
<div
  class="ambient"
  class:is-paused={tabHidden || reducedMotion}
  style="--mx: {mx}; --my: {my}; --px: {px}; --py: {py};"
  aria-hidden="true"
>
  <div class="spot"></div>
  <div class="words" bind:this={wordsLayerEl}></div>
</div>

<div
  class="sky-layer"
  class:is-paused={tabHidden || reducedMotion}
  style="--mx: {mx}; --my: {my};"
  aria-hidden="true"
>
  <div class="aurora">
    <i></i><i></i><i></i><i></i><i></i>
  </div>
  <div class="waves">
    <svg class="w1" viewBox="0 0 2880 140" preserveAspectRatio="none">
      <path
        d="M0 70 C 240 20 480 120 720 70 S 1200 20 1440 70 S 1920 120 2160 70 S 2640 20 2880 70 V140 H0Z"
        fill="var(--sky1)"
      />
    </svg>
    <svg class="w2" viewBox="0 0 2880 140" preserveAspectRatio="none">
      <path
        d="M0 90 C 360 50 720 130 1080 90 S 1800 50 2160 90 S 2520 130 2880 90 V140 H0Z"
        fill="color-mix(in srgb, var(--paper) 70%, var(--sky2))"
      />
    </svg>
    <svg class="w3" viewBox="0 0 2880 140" preserveAspectRatio="none">
      <path
        d="M0 110 C 300 85 600 135 960 110 S 1560 85 1920 110 S 2580 135 2880 110 V140 H0Z"
        fill="var(--paper)"
      />
    </svg>
  </div>
  <div class="grain"></div>
</div>

{#if dragDepth > 0}
  <div class="drop-overlay" aria-live="polite">
    <div class="drop-box">
      <Icon name="upload" size={28} />
      <p class="drop-title">松开即可导入文章</p>
      <p class="drop-hint">支持 PDF、Word、PPT、Excel、CSV、TXT、MD、HTML 文件</p>
    </div>
  </div>
{/if}

<div class="home-main">
  <header class="shelf-head">
    <h1>我的书架 <small>{articles.length} 篇</small></h1>
    <button type="button" class="btn btn-primary" disabled={importing} onclick={() => fileInputEl?.click()}>
      <Icon name="upload" size={16} />导入文件
    </button>
  </header>
  <section aria-label="快速导入">
    <form class="import-wrap" onsubmit={handleImportSubmit}>
      {#if !showAdvancedImport}
        <div class="import">
          <label class="sr-only" for="quick-import-input">粘贴英文正文</label>
          <input
            id="quick-import-input"
            type="text"
            placeholder="粘贴英文正文，或拖入文件"
            bind:value={quickInput}
            oninput={() => {
              pastedMultiline = '';
            }}
            onpaste={handleQuickPaste}
            disabled={importing}
          />
          <button type="submit" disabled={importing}>导入文本</button>
        </div>
      {:else}
        <div class="import-expanded">
          <label class="sr-only" for="import-title">文章标题（可选）</label>
          <input
            id="import-title"
            type="text"
            class="field-input"
            placeholder="文章标题（留空自动取首行）"
            bind:value={pasteTitle}
            disabled={importing}
          />
          <label class="sr-only" for="import-textarea">粘贴多段英文正文</label>
          <textarea
            id="import-textarea"
            class="field-textarea"
            rows="4"
            placeholder="粘贴英文文章、新闻段落或论文摘要……"
            bind:value={pastedMultiline}
            disabled={importing}
          ></textarea>
          <div class="expanded-actions">
            <button type="submit" class="btn btn-primary" disabled={importing}>导入文本</button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              onclick={() => (showAdvancedImport = false)}
            >
              收起
            </button>
          </div>
        </div>
      {/if}

      <div class="import-sub">
        <input
          bind:this={fileInputEl}
          id="import-file"
          type="file"
          accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.html,.htm"
          class="sr-only"
          tabindex="-1"
          aria-label="选择 PDF、Word、PPT、Excel、CSV、TXT、MD 或 HTML 文件导入"
          onchange={onFileChange}
        />
        {#if !showAdvancedImport}
          <button
            type="button"
            class="sub-link"
            onclick={() => {
              if (quickInput && !pastedMultiline) pastedMultiline = quickInput;
              showAdvancedImport = true;
            }}
          >
            多段文本
          </button>
        {/if}

        <button type="button" class="sub-link" aria-expanded={showStats} onclick={() => (showStats = !showStats)}>
          <Icon name="analytics" size={14} />阅读数据
        </button>
        <button type="button" class="sub-link" aria-expanded={demoOpen} onclick={() => (demoOpen = !demoOpen)}>
          <Icon name="play" size={14} />查词演示
        </button>
        <details>
          <summary>网页导入</summary>
          <div class="web-import">
            <div class="web-import-label">
              <strong>网页一键导入</strong>
              <span>把按钮拖到浏览器书签栏，读网页时点一下即可导入</span>
            </div>
            <div class="web-import-actions">
              <a
                href={bookmarkletHref}
                class="bookmarklet-pill"
                draggable="true"
                onclick={(e) => {
                  e.preventDefault();
                  void copyBookmarklet();
                }}
              >
                <Icon name="bookmark" size={14} />
                <span>导入 Learning OS</span>
                <span class="bookmarklet-drag-tag">拖到书签栏</span>
              </a>
              <button type="button" class="btn btn-sm" onclick={copyBookmarklet}>
                <Icon name={bookmarkletCopied ? 'check' : 'copy'} size={14} />
                <span>{bookmarkletCopied ? '已复制' : '复制脚本'}</span>
              </button>
              <button
                type="button"
                class="sub-link"
                onmouseenter={() => onPreloadSettings?.()}
                onfocusin={() => onPreloadSettings?.()}
                onclick={() => onGoSettings('bookmarklet')}
              >
                安装说明
              </button>
            </div>
            {#if bookmarkletHint}
              <p class="web-import-hint" role="status">{bookmarkletHint}</p>
            {/if}
          </div>

        </details>
        <div class="import-target">
          {#if spaces.length}
          <label class="sr-only" for="import-space">目标课程</label>
          <select id="import-space" bind:value={importSpaceId} disabled={importing}>
            <option value="">不归属课程</option>
            {#each spaces as space (space.id)}
              <option value={space.id}>{space.name}</option>
            {/each}
          </select>
          {/if}
          <label class="sr-only" for="import-source-type">资料类型</label>
          <select id="import-source-type" bind:value={importSourceType} disabled={importing}>
            <option value="">资料类型：自动</option>
            {#each MATERIAL_TYPE_OPTIONS as opt (opt.id)}
              <option value={opt.id}>{opt.label}</option>
            {/each}
          </select>
        </div>
      </div>

      {#if importStatus}
        <div class="import-status" role="status">
          <span class="spinner" aria-hidden="true"></span>
          <span>{importStatus}</span>
        </div>
      {/if}

      {#if importError}
        <div class="alert alert-error" role="alert">{importError}</div>
      {/if}
    </form>
  </section>

  {#if demoOpen}
    <div class="stage" aria-hidden="true">
      <div class="demo {demoState}" bind:this={demoEl}>
        <p class="pg">
          You meet an unfamiliar word, you
          <span class="w" bind:this={demoWordEl}>glance</span>
          at its meaning, and you return to the sentence.
        </p>
        <div class="pop" bind:this={demoPopEl}>
          <b>glance</b>
          <div class="m">v. 扫视，匆匆一看 · 四级</div>
          <div class="sv" bind:this={demoSvEl}>{demoState.includes('s-saved') ? '已收藏' : '收藏'}</div>
        </div>
        {#if !reducedMotion}
          <svg
            bind:this={demoCurEl}
            class="cur"
            class:press={demoPress}
            viewBox="0 0 24 24"
          >
            <path
              d="M4 2l15 9-6.5 1.5L16 20l-3 1.5-3.5-7.5L4 19z"
              fill="#00b2ff"
              stroke="#222222"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
          </svg>
        {/if}
        <span class="plus">+1</span>
        <div class="tally">
          示例词本 <b>{(stats.weekNewWords || 36) + demoBonus}</b>
        </div>
      </div>
    </div>

  {/if}
  {#if showStats}
    <p class="stats-title">本周已读 {stats.weekWordsRead.toLocaleString()} 词{weekComparisonText}</p>
    <section class="tiles" aria-label="学习数据概览">
      <div class="tile">
        <h2>今日目标</h2>
        <div class="ring">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <circle class="track" cx="18" cy="18" r="15" fill="none" stroke-width="4" />
            <circle
              class="val"
              cx="18"
              cy="18"
              r="15"
              fill="none"
              stroke-width="4"
              stroke-dasharray={ringDash}
              stroke-linecap="round"
              transform="rotate(-90 18 18)"
            />
          </svg>
          <div>
            <div class="num">{goalPct}%</div>
            <div class="sub">
              {stats.todayWordsRead.toLocaleString()} / {stats.dailyGoal.toLocaleString()} 词
            </div>
          </div>
        </div>
      </div>

      <div class="tile">
        <h2>连续阅读</h2>
        <div class="num tile-num-spaced">{stats.streakDays} 天</div>
        <div class="heat" aria-label="最近 14 天阅读热力">
          {#each stats.last14Days as dayWords}
            <i class={heatLevel(dayWords)} title={`${dayWords} 词`}></i>
          {/each}
        </div>
      </div>

      <div class="tile">
        <h2>待复习</h2>
        <div class="row">
          <div>
            <div class="num">{stats.dueCount}</div>
            <div class="sub">{reviewEstimateText}</div>
          </div>
          <button
            type="button"
            class="go"
            onmouseenter={() => onPreloadReview?.()}
            onfocusin={() => onPreloadReview?.()}
            onclick={onGoReview}
          >
            开始复习
          </button>
        </div>
      </div>

      <div class="tile">
        <h2>本周新词</h2>
        <div class="num tile-num-spaced">{stats.weekNewWords}</div>
        <div class="tagline">
          <span>四级 <b>{stats.weekNewByTag.cet4 ?? 0}</b></span>
          <span>六级 <b>{stats.weekNewByTag.cet6 ?? 0}</b></span>
          <span>考研 <b>{stats.weekNewByTag.ky ?? 0}</b></span>
        </div>
      </div>
    </section>

  {/if}

  <!-- Resume the most recently opened article -->
  {#if lastLocation?.articleId && articles.some(a => a.id === lastLocation?.articleId && a.readability === 'ok' && a.role === group)}
    {@const loc = lastLocation}
    {@const resumeId = lastLocation.articleId}
    <section aria-labelledby="resume-heading">
      <h2 class="sr-only" id="resume-heading">继续上次学习</h2>
      <div class="resume-card">
        <div class="resume-info">
          <span class="resume-label">{loc.label}</span>
          <span class="resume-meta">
            {#if loc.page}第 {loc.page} 页 · {/if}{formatRelativeTime(loc.updatedAt)}
            {#if loc.spaceId} · {spaceName(loc.spaceId)}{/if}
          </span>
        </div>
        <div class="resume-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            onmouseenter={() => onPreloadReader?.()}
            onfocusin={() => onPreloadReader?.()}
            onclick={() => onOpenArticle(resumeId, loc.page)}
          >
            继续阅读
          </button>
        </div>
      </div>
    </section>
  {/if}

  <!-- Bookshelf -->
  <section aria-label="我的书架">
    <div class="list-head">
      <div class="space-chips" style="margin-right:auto" role="group" aria-label="书架分组">
      {#each ['english-reading','course-material'] as const as role}
        <button class="chip" class:is-on={group === role} aria-pressed={group === role} onclick={() => {group = role; filterSpaceId = ''; filterStudyStatus = ''; filterSourceType = '';}}>
          {role === 'english-reading' ? '英文阅读' : '课程资料'} · {articles.filter(a => a.role === role).length}
        </button>
      {/each}
    </div>
    <h2 class:sr-only={!hasActiveFilters}>{hasActiveFilters ? `筛选结果 · ${filteredArticles.length} 篇` : '当前分组'}</h2>
      <button type="button" class="sub-link" aria-expanded={showFilters} onclick={() => (showFilters = !showFilters)}>
        {showFilters ? '收起筛选' : '筛选'} <Icon name={showFilters ? 'chevron-up' : 'chevron-down'} size={15} />
      </button>
      {#if hasActiveFilters}<button type="button" class="sub-link" onclick={clearFilters}>清除筛选</button>{/if}
    </div>
    {#if showFilters}
      {#if spaces.length > 0}
        <div class="space-chips" role="group" aria-label="按课程筛选">
          <button
            type="button"
            class="chip"
            class:is-on={filterSpaceId === ''}
            onclick={() => (filterSpaceId = '')}
          >
            全部课程
          </button>
          <button
            type="button"
            class="chip"
            class:is-on={filterSpaceId === '__none__'}
            onclick={() => (filterSpaceId = '__none__')}
          >
            未归属
          </button>
          {#each spaces as space (space.id)}
            <button
              type="button"
              class="chip"
              class:is-on={filterSpaceId === space.id}
              onclick={() => (filterSpaceId = filterSpaceId === space.id ? '' : space.id)}
            >
              {space.name}
            </button>
          {/each}
        </div>
      {/if}

      <div class="filter-row">
        <label class="sr-only" for="filter-source-type">按资料类型筛选</label>
        <select id="filter-source-type" bind:value={filterSourceType}>
          <option value="">全部类型</option>
          {#each MATERIAL_TYPE_OPTIONS as opt (opt.id)}
            <option value={opt.id}>{opt.label}</option>
          {/each}
        </select>
        <label class="sr-only" for="filter-study-status">按学习状态筛选</label>
        <select id="filter-study-status" bind:value={filterStudyStatus}>
          <option value="">全部状态</option>
          {#each STUDY_STATUS_OPTIONS as opt (opt.id)}
            <option value={opt.id}>{opt.label}</option>
          {/each}
        </select>
      </div>
    {/if}

    {#if loadingList}
      <p class="empty-hint">正在读取书架…</p>
    {:else if articles.length === 0}
      <div class="empty-state tile">
        <p class="empty-title">书架还是空的</p>
        <p class="empty-desc">
          在上方粘贴英文段落、拖入 PDF 或网页文件，即可生成你的第一本英文读物。
        </p>
      </div>
    {:else if filteredArticles.length === 0}
      <div class="empty-state tile">
        <p class="empty-title">{hasActiveFilters ? '没有符合筛选条件的资料' : group === 'course-material' ? '还没有课程资料' : '还没有英文读物'}</p>
        <p class="empty-desc">{hasActiveFilters ? '试着放宽课程、资料类型或学习状态筛选。' : '可以导入文件，或在另一组的资料卡片上更改分组。'}</p>
      </div>
    {:else}
      <div class="shelf">
        {#each filteredArticles as article (article.id)}
          {@const status = studyStatusOf(article)}
          <div class="book">
            <div class="cover-wrap">
              <button
                type="button"
                class={coverClasses(article.id)}
                class:is-file-cover={isFileMaterial(article)}
                onmouseenter={() => onPreloadReader?.()}
                onfocusin={() => onPreloadReader?.()}
                onclick={() => article.readability === 'missing-original' ? repairId = article.id : onOpenArticle(article.id, article.lastPage)}
              >
                <BookCover {article} originLabel={articleOriginLabel(article)} />
              </button>

              {#if confirmingId === article.id}
                <div class="book-confirm" role="group" aria-label="确认删除">
                  <span>确认删除？</span>
                  <div class="book-confirm-btns">
                    <button
                      type="button"
                      class="btn btn-sm btn-danger"
                      disabled={deletingId === article.id}
                      onclick={() => confirmDelete(article.id)}
                    >
                      删除
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => (confirmingId = null)}
                    >
                      取消
                    </button>
                  </div>
                </div>
              {:else}
                <button
                  type="button"
                  class="book-del"
                  aria-label={`删除 ${article.title}`}
                  title="删除文章"
                  onclick={(e) => {
                    e.stopPropagation();
                    confirmingId = article.id;
                  }}
                >
                  <Icon name="trash" size={14} />
                </button>
              {/if}
            </div>

            <div class="badges">
              {#if article.readability === 'missing-original'}<span class="badge">缺原件</span>{/if}
              <span class={`badge st-${status}`}>{studyStatusLabel(article)}</span>
              {#if alignedCopyLabel(article)}
                <span class="badge is-aligned">{alignedCopyLabel(article)}</span>
              {/if}
              {#if article.sourceType}
                <span class="badge">{MATERIAL_TYPE_LABELS[article.sourceType]}</span>
              {/if}
              {#if article.spaceId}
                <span class="badge">{spaceName(article.spaceId)}</span>
              {/if}
            </div>

            <div class="meta">
              <span>{article.wordCount.toLocaleString()} 词</span>
              <span>{progressLabel(readingProgress(article))}</span>
            </div>
            <div class="bar" aria-hidden="true">
              <i style="width: {Math.round(readingProgress(article) * 100)}%"></i>
            </div>

            <div class="book-foot">
              <button
                type="button"
                class="book-manage-toggle"
                aria-expanded={manageId === article.id}
                aria-label={`整理《${article.title}》：分组与归属课程`}
                onclick={() => (manageId = manageId === article.id ? '' : article.id)}
              >整理 <span aria-hidden="true">{manageId === article.id ? '▴' : '▾'}</span></button>
              {#if article.spaceId && onOpenSpace}
                <button
                  type="button"
                  class="sub-link"
                  onclick={() => onOpenSpace?.(article.spaceId as string)}
                >
                  进入课程
                </button>
              {/if}
              {#if manageId === article.id}
                <div class="book-actions">
                  <select aria-label={`调整《${article.title}》的分组`} value={article.roleOverride ?? ''} onchange={e => regroup(article.id, e.currentTarget.value)}>
                    <option value="">自动分组</option><option value="english-reading">英文阅读</option><option value="course-material">课程资料</option>
                  </select>
                  {#if spaces.length}
                    <label class="sr-only" for={`assign-${article.id}`}>归属课程</label>
                    <select
                      id={`assign-${article.id}`}
                      disabled={assigningId === article.id}
                      onchange={(e) => void assignSpace(article.id, e.currentTarget.value)}
                    >
                      <option value="" selected={!article.spaceId}>未归属课程</option>
                      {#each spaces as space (space.id)}
                        <option value={space.id} selected={article.spaceId === space.id}>{space.name}</option>
                      {/each}
                    </select>
                  {/if}
                </div>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <!-- 4. Continue reading: an excerpt of the article to pick up, and a 词条 card for one word in it -->
  {#if group === 'english-reading' && continueArticle}
    {@const targetId = continueArticle.id}
    {@const targetPage = continueArticle.lastPage}
    {@const copy = CONTINUE_COPY[continueMode]}
    {@const pct = Math.round(continueProgress * 100)}
    <section aria-labelledby="continue-heading">
      <h2 class="section-heading" id="continue-heading">{copy.heading}</h2>
      <div class="continue-reader">
        <article class="page continue-page">
          <p class="dropcap-p">
            {#each excerptPieces as piece}
              {#if piece.kind === 'active'}<span class="ex-active">{piece.text}</span>{:else if piece.kind === 'saved'}<span class="ex-saved">{piece.text}</span>{:else}{piece.text}{/if}
            {/each}
          </p>
          <footer class="continue-foot">
            <div class="continue-info">
              <span class="continue-src">{articleOriginLabel(continueArticle)}</span>
              <h3 class="continue-title">{continueArticle.title}</h3>
              <div class="continue-progress">
                <div class="bar continue-bar" aria-hidden="true"><i style="width: {pct}%"></i></div>
                <span>
                  {continueArticle.wordCount.toLocaleString()} 词{continueMode === 'continue' ? `，已读 ${pct}%` : continueMode === 'again' ? '，已读完' : ''}
                </span>
              </div>
            </div>
            <button
              type="button"
              class="btn btn-primary continue-btn"
              onmouseenter={() => onPreloadReader?.()}
              onfocusin={() => onPreloadReader?.()}
              onclick={() => onOpenArticle(targetId, targetPage)}
            >
              {copy.button}
            </button>
          </footer>
        </article>

        {#if featured}
          {@const entry = featured.entry}
          <aside class="entry-card" aria-label="词条：{entry.word}">
            <span class="entry-tab">词条</span>
            <div class="entry-hw">{entry.word}</div>
            <div class="entry-ipa">
              {#if entry.phonetic}<span>/{entry.phonetic}/</span>{/if}
              {#if canSpeak}
                <button type="button" class="entry-speak" aria-label="朗读 {entry.word}" onclick={() => speakWord(entry.word)}>
                  <Icon name="volume" size={15} />
                </button>
              {/if}
            </div>
            <div class="entry-senses">
              {#each entry.senses.slice(0, 3) as sense}
                <div class="entry-sense">
                  {#if sense.pos}<em>{sense.pos}</em>{/if}<span>{sense.meaning}</span>
                </div>
              {/each}
            </div>
            {#if entry.tags.length > 0}
              <div class="entry-chips">
                {#each entry.tags.filter((t) => t !== 'zk' && t !== 'gk').slice(0, 4) as tag}
                  <span>{EXAM_LABELS[tag]}</span>
                {/each}
              </div>
            {/if}
            <button
              type="button"
              class="btn entry-btn"
              class:btn-primary={!featured.saved}
              class:is-saved={featured.saved}
              disabled={featuredSaving}
              onmouseenter={() => {
                if (featured?.saved) onPreloadReview?.();
              }}
              onclick={featured.saved ? onGoReview : saveFeatured}
            >
              {featured.saved ? '已收入词本，去复习' : '收入词本'}
            </button>
          </aside>
        {/if}
      </div>
    </section>
  {/if}

  {#if accountAvail && !accountUser}
    <footer class="home-account-hint">
      <span>注册后可在多台设备同步生词与复习进度 · </span>
      <button
        type="button"
        class="home-account-link"
        onmouseenter={() => onPreloadSettings?.()}
        onfocusin={() => onPreloadSettings?.()}
        onclick={() => onGoSettings('account')}
      >
        前往账号设置
      </button>
    </footer>
  {/if}
</div>

{#if repairId}
  <MissingOriginal id={repairId} onClose={() => { repairId = '';  }} />
{/if}

<style>
  /* Keep the reading space's floating words; the aurora/sky layers stay retired. */
  .ambient {
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .sky-layer {
    display: none;
  }

  .aurora {
    position: absolute;
    inset: -20%;
    filter: blur(80px) saturate(1.15);
    transform: translate3d(calc(var(--mx, 0) * -30px), calc(var(--my, 0) * -20px), 0);
    transition: transform 1.2s cubic-bezier(0.2, 0.7, 0.2, 1);
  }

  .aurora i {
    position: absolute;
    border-radius: 45% 55% 60% 40% / 50% 40% 60% 50%;
    will-change: transform;
  }

  .aurora i:nth-child(1) {
    width: 52vw;
    height: 46vw;
    left: 50%;
    top: 0;
    background: var(--green-500);
    opacity: 0.55;
    animation:
      au1 16s ease-in-out infinite alternate,
      morph 11s ease-in-out infinite alternate;
  }

  .aurora i:nth-child(2) {
    width: 44vw;
    height: 44vw;
    left: 8%;
    top: 4%;
    background: var(--brass);
    opacity: 0.45;
    animation:
      au2 19s ease-in-out infinite alternate,
      morph 13s ease-in-out infinite alternate-reverse;
  }

  .aurora i:nth-child(3) {
    width: 46vw;
    height: 40vw;
    left: 30%;
    top: 22%;
    background: var(--sky1);
    opacity: 0.9;
    animation:
      au3 22s ease-in-out infinite alternate,
      morph 9s ease-in-out infinite alternate;
  }

  .aurora i:nth-child(4) {
    width: 38vw;
    height: 38vw;
    left: 70%;
    top: 40%;
    background: var(--cv3);
    opacity: 0.35;
    animation: au4 25s ease-in-out infinite alternate;
  }

  .aurora i:nth-child(5) {
    width: 40vw;
    height: 34vw;
    left: 0%;
    top: 50%;
    background: var(--sky2);
    opacity: 0.8;
    animation: au1 28s ease-in-out infinite alternate-reverse;
  }

  @keyframes au1 {
    0% {
      transform: translate(0, 0) rotate(0);
    }
    100% {
      transform: translate(-22vw, 14vh) rotate(40deg);
    }
  }

  @keyframes au2 {
    0% {
      transform: translate(0, 0) rotate(0);
    }
    100% {
      transform: translate(26vw, 18vh) rotate(-30deg);
    }
  }

  @keyframes au3 {
    0% {
      transform: translate(0, 0) scale(1);
    }
    100% {
      transform: translate(-14vw, -12vh) scale(1.3);
    }
  }

  @keyframes au4 {
    0% {
      transform: translate(0, 0) scale(1);
    }
    100% {
      transform: translate(-30vw, -20vh) scale(0.8);
    }
  }

  @keyframes morph {
    0% {
      border-radius: 45% 55% 60% 40% / 50% 40% 60% 50%;
    }
    100% {
      border-radius: 60% 40% 35% 65% / 40% 60% 45% 55%;
    }
  }

  .waves {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 150px;
  }

  .waves svg {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 200%;
    height: 100%;
  }

  .waves .w1 {
    animation: wave 18s linear infinite;
    opacity: 0.55;
  }

  .waves .w2 {
    animation: wave 26s linear infinite reverse;
    opacity: 0.7;
  }

  .waves .w3 {
    animation: wave 34s linear infinite;
  }

  @keyframes wave {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(-50%);
    }
  }

  .grain {
    position: absolute;
    inset: 0;
    opacity: 0.5;
    mix-blend-mode: soft-light;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.6'/%3E%3C/svg%3E");
  }

  .spot {
    position: absolute;
    inset: 0;
    display: none;
    background: radial-gradient(
      420px circle at var(--px, 50%) var(--py, 30%),
      color-mix(in srgb, var(--sky1) 85%, transparent),
      transparent 62%
    );
  }

  @media (pointer: fine) {
    .spot {
      display: block;
    }
  }

  .words {
    position: absolute;
    inset: 0;
  }

  :global(.floating-word) {
    position: absolute;
    bottom: -40px;
    font-family: var(--serif);
    font-style: italic;
    color: var(--green-700);
    white-space: nowrap;
    will-change: transform, opacity;
    animation: rise linear forwards;
  }

  @keyframes rise {
    0% {
      transform: translate3d(0, 0, 0);
      opacity: 0;
    }
    12% {
      opacity: var(--o, 0.12);
    }
    85% {
      opacity: var(--o, 0.12);
    }
    100% {
      transform: translate3d(var(--sway, 0px), -110vh, 0);
      opacity: 0;
    }
  }

  .is-paused .aurora i,
  .is-paused .waves svg,
  .is-paused :global(.floating-word) {
    animation-play-state: paused !important;
  }

  @media (prefers-reduced-motion: reduce) {
    .aurora i,
    .waves svg,
    :global(.floating-word) {
      animation: none !important;
    }
    .aurora {
      transition: none;
      transform: none;
    }
    .words,
    .spot {
      display: none !important;
    }
  }

  /* Main layout container */
  .home-main {
    position: relative;
    z-index: 1;
    padding: 24px var(--page-gutter) 72px;
    max-width: var(--content-max, 1440px);
    margin: 0 auto;
    width: 100%;
  }

  .shelf-head, .list-head {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
  }
  .shelf-head { justify-content: space-between; }
  .shelf-head h1 { font-size: clamp(24px, 2.5vw, 33px); }
  .shelf-head small { font-size: 14px; font-weight: 400; color: var(--ink-2); }
  .list-head { margin: 28px 0 14px; }
  .list-head h2 { font-size: 18px; margin-right: auto; }
  .stats-title { margin-top: 18px; color: var(--ink-2); font-size: 14px; }
  summary { font-size: 13px; color: var(--ink-2); cursor: pointer; }
  details[open] { order: 2; width: 100%; }
  .web-import, .resume-card, .stage { margin-top: 16px; }
  .import-target { margin-left: auto; min-width: 0; max-width: 100%; }
  .stage { max-width: 600px; }
  .stage {
    position: relative;
    height: 300px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid transparent;
    box-shadow: var(--shadow-float);
    overflow: hidden;
  }

  .demo {
    position: absolute;
    inset: 0;
  }

  .demo .pg {
    position: absolute;
    left: 40px;
    right: 40px;
    top: 46px;
    font-family: var(--serif);
    font-size: 21px;
    line-height: 1.75;
    color: var(--ink);
  }

  .demo .w {
    position: relative;
    border-radius: 3px;
    padding: 0 2px;
    transition:
      background 0.25s,
      box-shadow 0.25s;
  }

  .demo .w::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: 2px;
    height: 2px;
    border-radius: 2px;
    background: var(--brass);
    transform: scaleX(0);
    transform-origin: left;
    transition: transform 0.5s cubic-bezier(0.3, 0.7, 0.2, 1);
  }

  .demo.s-hl .w {
    background: var(--brass-wash);
    box-shadow: 0 0 0 1px var(--brass-soft);
  }

  .demo.s-saved .w {
    background: transparent;
    box-shadow: none;
  }

  .demo.s-saved .w::after {
    transform: scaleX(1);
  }

  .demo .cur {
    position: absolute;
    left: 70%;
    top: 85%;
    width: 18px;
    height: 18px;
    transition:
      left 1s cubic-bezier(0.5, 0, 0.2, 1),
      top 1s cubic-bezier(0.5, 0, 0.2, 1),
      transform 0.15s;
    z-index: 3;
    filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.25));
  }

  .demo .cur.press {
    transform: scale(0.82);
  }

  .demo .pop {
    position: absolute;
    width: 216px;
    padding: 14px 16px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 11px;
    box-shadow: var(--shadow-float);
    transform-origin: top left;
    transform: scale(0.6);
    opacity: 0;
    transition:
      transform 0.22s var(--ease-out-spring),
      opacity 0.18s;
    z-index: 2;
  }

  .demo.s-card .pop {
    transform: scale(1);
    opacity: 1;
  }

  .demo .pop b {
    font-family: var(--font-display);
    font-size: 22px;
    color: var(--ink);
    font-weight: 700;
  }

  .demo .pop .m {
    font-size: 13px;
    color: var(--ink-2);
    margin-top: 2px;
  }

  .demo .pop .sv {
    margin-top: 10px;
    font-size: 12px;
    font-weight: 600;
    text-align: center;
    padding: 6px;
    border-radius: 8px;
    background: var(--btn-bg);
    color: var(--btn-fg);
    transition:
      transform 0.15s,
      background 0.2s;
  }

  .demo.s-press .pop .sv {
    transform: scale(0.94);
    background: var(--brass);
  }

  .demo .tally {
    position: absolute;
    right: 22px;
    bottom: 16px;
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .demo .tally b {
    font-family: var(--font-display);
    font-size: 26px;
    color: var(--green-800);
    display: inline-block;
    transition: transform 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.4);
  }

  .demo.s-bump .tally b {
    transform: scale(1.25);
  }

  .demo .plus {
    position: absolute;
    right: 30px;
    bottom: 44px;
    font-weight: 700;
    color: var(--color-cyan, #00b2ff);
    opacity: 0;
  }

  .demo.s-bump .plus {
    animation: floatup 1s ease-out forwards;
  }

  @keyframes floatup {
    from {
      opacity: 1;
      transform: none;
    }
    to {
      opacity: 0;
      transform: translateY(-22px);
    }
  }

  .import-wrap {
    margin-top: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .import {
    display: flex;
    gap: 8px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    padding: 8px;
    border-radius: 14px;
    width: 100%;
  }

  .import:focus-within { border-color: var(--accent); }

  .import input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    font: inherit;
    font-size: 14px;
    padding: 0 14px;
    background: transparent;
    color: var(--ink);
  }

  .import input::placeholder {
    color: var(--ink-3);
  }

  .import button {
    border: 0;
    border-radius: 8px;
    font-size: 14px;
    padding: 8px 14px;
    font-weight: 600;
    color: var(--green-700);
    background: var(--primary-wash);
    flex-shrink: 0;
    transition:
      transform 0.24s var(--ease-out-spring),
      background-color var(--duration-fast) ease;
  }

  .import button:hover:not(:disabled) {
    color: var(--btn-fg);
    background: var(--btn-hover-bg);
    transform: scale(1.02);
  }

  .import button:active:not(:disabled) {
    transform: scale(0.98);
  }

  .import-expanded {
    background: var(--card);
    border: 1px solid transparent;
    border-radius: var(--radius-card, 11px);
    padding: 18px;
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .expanded-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .import-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    padding: 0 4px;
  }

  .sub-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .sub-link:hover {
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .web-import {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
    border-radius: var(--radius-card, 11px);
    border: 1px solid var(--color-cyan);
    background: var(--accent-wash);
  }

  .web-import-label {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 10px;
  }

  .web-import-label strong {
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }

  .web-import-label span {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .web-import-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .bookmarklet-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 9px 15px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 2px dashed var(--color-cyan);
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 700;
    cursor: grab;
    text-decoration: none;
    box-shadow: var(--shadow-soft);
    transition:
      transform var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .bookmarklet-pill:hover {
    background: var(--accent-wash);
    text-decoration: none;
    transform: translateY(-1px);
  }

  .bookmarklet-pill:active {
    cursor: grabbing;
    transform: translateY(0);
  }

  .bookmarklet-pill :global(svg) {
    color: var(--color-cyan);
  }

  .bookmarklet-drag-tag {
    padding: 2px 7px;
    border-radius: 99px;
    background: var(--color-cyan);
    color: #101010;
    font-size: 11px;
    font-weight: 700;
  }

  .web-import-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .import-status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* 4 Data Tiles */
  .tiles {
    margin-top: 44px;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 20px;
  }

  .tile {
    background: var(--card);
    border: 1px solid transparent;
    border-radius: var(--radius-card, 11px);
    padding: 22px 24px;
    box-shadow: var(--shadow);
  }

  .tile h2 {
    font-size: 12px;
    color: var(--ink-3);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .ring {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-top: 10px;
  }

  .ring svg {
    width: 58px;
    height: 58px;
    flex: none;
  }

  .ring circle.track {
    stroke: var(--ring-track);
  }

  .ring circle.val {
    stroke: var(--green-700);
    transition: stroke-dasharray 0.4s ease;
  }

  .num {
    font-family: var(--font-display);
    font-size: 32px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--ink);
    line-height: 1.1;
  }

  .tile-num-spaced {
    margin-top: 8px;
  }

  .sub {
    font-size: 12px;
    color: var(--ink-2);
    margin-top: 2px;
  }

  .heat {
    display: grid;
    grid-template-columns: repeat(14, 1fr);
    gap: 3px;
    margin-top: 10px;
  }

  .heat i {
    aspect-ratio: 1;
    border-radius: 3px;
    background: var(--h0);
  }

  .heat i.a {
    background: var(--h1);
  }

  .heat i.b {
    background: var(--h2);
  }

  .heat i.c {
    background: var(--brass);
  }

  .row {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    margin-top: 8px;
    gap: 8px;
  }

  .go {
    border-radius: 30px;
    padding: 9px 16px 7px;
    font-weight: 700;
    font-size: 12px;
    letter-spacing: 0.02em;
    color: var(--ink);
    background: var(--surface-subtle);
    border: 1px solid var(--rule);
    white-space: nowrap;
    transition:
      transform 0.24s var(--ease-out-spring),
      border-color var(--duration-fast) ease;
  }

  .go:hover {
    border-color: var(--color-cyan, #00b2ff);
    transform: scale(1.02);
  }

  .tagline {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    margin-top: 6px;
    font-size: 12px;
    color: var(--ink-2);
  }

  .tagline b {
    color: var(--ink);
    font-weight: 600;
  }

  /* Bookshelf */
  .shelf {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(185px, 1fr));
    gap: 22px;
  }

  .book {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .cover-wrap {
    position: relative;
  }

  .cover {
    width: 100%;
    aspect-ratio: 3 / 4;
    border-radius: var(--radius-card, 11px);
    position: relative;
    overflow: hidden;
    color: var(--color-inverse, #f0f0f0);
    padding: 20px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    text-align: left;
    box-shadow: var(--shadow-soft);
    transition:
      transform 0.24s var(--ease-out-spring),
      box-shadow var(--duration-fast) ease;
  }

  .cover.is-file-cover {
    padding: 0;
    background: #ffffff;
    color: var(--ink);
  }

  .book:hover .cover {
    transform: translateY(-4px);
    box-shadow: var(--shadow-float);
  }

  /* 4 cover colors × 4 patterns */
  .c1 {
    --bk-a: var(--cv1);
    --bk-b: var(--cv1b);
  }
  .c2 {
    --bk-a: var(--cv2);
    --bk-b: var(--cv2b);
  }
  .c3 {
    --bk-a: var(--cv3);
    --bk-b: var(--cv3b);
  }
  .c4 {
    --bk-a: var(--cv4);
    --bk-b: var(--cv4b);
  }

  .pat1 {
    background:
      radial-gradient(circle at 75% 25%, var(--cv1d) 0 18%, transparent 19%),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .pat2 {
    background:
      repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.1) 0 10px, transparent 10px 20px),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .pat3 {
    background:
      radial-gradient(circle at 30% 30%, rgba(255, 255, 255, 0.2) 0 22%, transparent 23%),
      radial-gradient(circle at 70% 55%, rgba(255, 255, 255, 0.12) 0 30%, transparent 31%),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .pat4 {
    background:
      repeating-radial-gradient(circle at 50% 120%, rgba(255, 255, 255, 0.18) 0 2px, transparent 2px 14px),
      linear-gradient(160deg, var(--bk-a), var(--bk-b));
  }

  .book-del {
    position: absolute;
    top: 10px;
    right: 10px;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: rgba(0, 0, 0, 0.32);
    color: rgba(255, 255, 255, 0.9);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.15s ease, background-color 0.15s ease;
  }

  .cover-wrap:hover .book-del,
  .book-del:focus-visible {
    opacity: 1;
  }

  .book-del:hover {
    background: rgba(184, 50, 39, 0.88);
  }

  .book-confirm {
    position: absolute;
    inset: 0;
    border-radius: 3px 10px 10px 3px;
    background: rgba(18, 21, 32, 0.88);
    backdrop-filter: blur(4px);
    color: #fff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 12px;
    font-size: 13px;
    font-weight: 600;
  }

  .book-confirm-btns {
    display: flex;
    gap: 6px;
  }

  .meta {
    margin-top: 10px;
    font-size: 12px;
    color: var(--ink-2);
    display: flex;
    justify-content: space-between;
  }

  .bar {
    height: 3px;
    background: var(--rule);
    border-radius: 3px;
    margin-top: 6px;
    overflow: hidden;
  }

  .bar i {
    display: block;
    height: 100%;
    background: var(--green-500);
  }

  /* Import target (space / material type) */
  .import-target {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }

  .import-target select,
  .filter-row select,
  .book-actions select {
    font: inherit;
    font-size: 12.5px;
    color: var(--ink);
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 7px;
    padding: 4px 8px;
    max-width: 100%;
  }

  /* A4 resume card */
  .resume-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 10px;
    padding: 14px 18px;
  }

  .resume-info {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .resume-label {
    font-weight: 600;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .resume-meta {
    font-size: 12px;
    color: var(--ink-2);
  }

  /* Space chips & filters */
  .space-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 10px 0 8px;
  }

  .chip {
    font-size: 12.5px;
    padding: 4px 11px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    cursor: pointer;
  }

  .chip.is-on {
    background: var(--primary);
    color: var(--btn-fg);
    border-color: transparent;
  }

  .filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 14px;
  }

  /* Per-book badges & actions */
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 8px;
  }

  .badge {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 11px;
    line-height: 1.4;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    color: var(--ink-2);
    white-space: nowrap;
  }

  .badge.st-in_progress {
    color: var(--primary-light);
    border-color: currentColor;
  }

  .badge.st-completed {
    color: var(--success);
    border-color: currentColor;
  }

  .badge.is-aligned {
    background: var(--green-wash);
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 32%, var(--rule));
    font-weight: 600;
  }

  .book-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    margin-top: 8px;
  }

  .book-actions select {
    flex: 1 1 auto;
    min-width: 0;
  }

  .book-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 10px;
    margin-top: 6px;
  }

  .book-manage-toggle {
    font: inherit;
    font-size: 12.5px;
    color: var(--ink-3);
    background: transparent;
    border: 0;
    border-radius: 6px;
    padding: 2px 4px;
    cursor: pointer;
  }

  .book-manage-toggle span {
    font-size: 10px;
  }

  .book-manage-toggle:hover {
    color: var(--ink);
    background: var(--paper-2);
  }

  .book-foot .book-actions {
    flex: 1 1 100%;
    flex-direction: column;
    align-items: stretch;
    margin-top: 2px;
  }

  /* Continue Reading section */
  .continue-reader {
    display: grid;
    /* minmax(0, …) lets the excerpt column shrink; a long one-line title must not widen it. */
    grid-template-columns: minmax(0, 1fr) 330px;
    gap: 28px;
    align-items: start;
  }

  .page {
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 6px;
    padding: 34px 42px;
    box-shadow: var(--page-shadow);
    position: relative;
  }

  .page::before {
    content: '';
    position: absolute;
    inset: 10px;
    border: 1px solid var(--page-frame);
    border-radius: 3px;
    pointer-events: none;
  }

  .dropcap-p {
    font-family: var(--font-display);
    font-size: 18px;
    line-height: 1.8;
    color: var(--ink);
  }

  .dropcap-p::first-letter {
    float: left;
    font-size: 54px;
    line-height: 0.9;
    padding: 6px 10px 0 0;
    color: var(--green-700);
    font-weight: 600;
  }

  /* Excerpt: saved words keep their underline, the featured word is lifted like a looked-up word */
  .ex-saved {
    background-image: linear-gradient(var(--brass), var(--brass));
    background-size: 100% 2px;
    background-position: 0 92%;
    background-repeat: no-repeat;
  }

  .ex-active {
    background: var(--brass-wash);
    box-shadow: 0 0 0 1px var(--brass-soft);
    border-radius: 3px;
    padding: 0 2px;
  }

  .continue-foot {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 20px;
    margin-top: 22px;
    padding-top: 18px;
    border-top: 1px dashed var(--rule);
  }

  .continue-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .continue-src {
    font-size: 12px;
    color: var(--ink-3);
  }

  .continue-title {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .continue-progress {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: var(--ink-2);
  }

  .continue-bar {
    width: 120px;
    margin-top: 0;
    flex: none;
  }

  .continue-btn {
    flex: none;
    padding: 10px 18px;
  }

  /* 词条 index card (mockup .card) */
  .entry-card {
    position: relative;
    margin-top: 26px;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 4px 14px 14px 14px;
    padding: 20px 22px 18px;
    box-shadow: 0 24px 48px -24px rgba(30, 20, 0, 0.45);
  }

  .entry-tab {
    position: absolute;
    top: -25px;
    left: -1px;
    background: var(--card-tag-bg);
    color: var(--card-tag-fg);
    font-size: 12px;
    padding: 4px 14px 7px;
    border-radius: 8px 8px 0 0;
  }

  .entry-hw {
    font-family: var(--font-display);
    font-style: italic;
    font-size: 32px;
    line-height: 1.15;
    color: var(--green-800);
    overflow-wrap: anywhere;
  }

  .entry-ipa {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 2px;
    font-size: 14px;
    color: var(--ink-2);
  }

  .entry-speak {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--green-500);
    cursor: pointer;
  }

  .entry-speak:hover {
    background: var(--green-wash);
  }

  .entry-senses {
    margin: 14px 0;
    padding: 12px 0;
    border-top: 1px dashed var(--rule);
    border-bottom: 1px dashed var(--rule);
    font-size: 14px;
    line-height: 1.9;
    color: var(--ink);
  }

  .entry-sense em {
    font-family: var(--font-display);
    color: var(--brass-ink);
    margin-right: 8px;
  }

  .entry-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .entry-chips span {
    font-size: 11px;
    padding: 3px 9px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .entry-btn {
    margin-top: 16px;
    width: 100%;
    padding: 11px;
    border: 0;
    border-radius: 10px;
    background: var(--btn-bg);
    color: var(--btn-fg);
    font-size: 14px;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.25);
    cursor: pointer;
  }

  .entry-btn:hover:not(:disabled) {
    background: var(--btn-hover-bg);
    border-color: transparent;
    color: var(--btn-fg);
  }

  .entry-btn.is-saved {
    background: var(--brass-wash);
    color: var(--green-800);
    box-shadow: inset 0 0 0 1px var(--brass-soft);
  }

  .entry-btn.is-saved:hover:not(:disabled) {
    background: var(--brass-soft);
    border-color: transparent;
    color: var(--green-800);
  }

  .entry-btn:disabled {
    opacity: 0.7;
    cursor: progress;
  }

  .empty-state {
    padding: 36px 20px;
    text-align: center;
  }

  .empty-title {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    margin-bottom: 6px;
  }

  .empty-desc,
  .empty-hint {
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .home-account-hint {
    margin-top: 40px;
    padding-top: 18px;
    border-top: 1px dashed var(--rule);
    text-align: center;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .home-account-link {
    color: var(--ink-2);
    text-decoration: underline;
    text-decoration-color: var(--rule-strong);
    text-underline-offset: 3px;
  }

  .home-account-link:hover {
    color: var(--green-700);
    text-decoration-color: var(--green-700);
  }

  .drop-overlay {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: var(--backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    pointer-events: none;
  }

  .drop-box {
    background: var(--card);
    border: 2px dashed var(--green-700);
    border-radius: 16px;
    padding: 36px 48px;
    text-align: center;
    color: var(--green-700);
    box-shadow: var(--shadow-card);
  }

  .drop-title {
    margin: 10px 0 4px;
    font-size: 17px;
    font-weight: 600;
    color: var(--ink);
  }

  .drop-hint {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  @media (max-width: 960px) {
    .home-main {
      padding: 24px 24px 48px;
    }

    .tiles {
      grid-template-columns: repeat(2, 1fr);
    }

    .shelf {
      grid-template-columns: repeat(3, 1fr);
    }

    .continue-reader {
      grid-template-columns: minmax(0, 1fr);
    }

    .continue-page {
      padding: 26px 22px;
    }

    .continue-foot {
      flex-direction: column;
      align-items: stretch;
    }

    .continue-btn {
      width: 100%;
    }
  }

  @media (max-width: 719px) {
    .import-target { margin-left: 0; }
    .tiles { grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); }
    .import input { padding: 0 5px; }
    .import button { padding: 8px; }
    .cover { padding: 12px; }
    .home-main {
      padding: 18px 16px 36px;
    }

    .stage {
      height: 215px;
    }

    .demo .pg {
      left: 18px;
      right: 18px;
      top: 24px;
      font-size: 16.5px;
      line-height: 1.75;
    }

    .tiles {
      gap: 12px;
    }

    .tile {
      padding: 14px;
    }

    .ring {
      gap: 10px;
    }

    .ring svg {
      width: 46px;
      height: 46px;
    }

    .num {
      font-size: 23px;
    }

    .shelf {
      grid-template-columns: repeat(2, 1fr);
      gap: 14px;
    }

    .book-del {
      opacity: 1;
    }

    .page {
      padding: 24px 22px;
    }
  }
</style>

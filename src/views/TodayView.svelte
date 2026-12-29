<script module lang="ts">
  import { listStudyTasks, type StudyTask } from '../lib/light';

  // TodayView remounts on every route switch. Short-lived per-course caching avoids
  // re-querying every course (N+1) unless the planner data actually changed.
  const TASK_CACHE_TTL_MS = 15_000;
  const taskCache = new Map<string, { at: number; tasks: StudyTask[] }>();
  const taskInflight = new Map<string, Promise<StudyTask[]>>();
  let taskCacheVersion = 0;

  function invalidateTaskCache(): void {
    taskCacheVersion += 1;
    taskCache.clear();
    taskInflight.clear();
  }

  async function loadTasksForSpaces(spaceIds: string[]): Promise<StudyTask[]> {
    const ids = [...new Set(spaceIds)];
    const now = Date.now();
    for (const cachedId of [...taskCache.keys()]) {
      if (!ids.includes(cachedId)) taskCache.delete(cachedId);
    }
    const version = taskCacheVersion;
    const batches = await Promise.all(
      ids.map(async (id) => {
        const hit = taskCache.get(id);
        if (hit && now - hit.at < TASK_CACHE_TTL_MS) return hit.tasks;
        const pending = taskInflight.get(id);
        if (pending) return pending;
        const request = listStudyTasks(id).then((tasks) => {
          if (version === taskCacheVersion) taskCache.set(id, { at: Date.now(), tasks });
          return tasks;
        });
        taskInflight.set(id, request);
        try {
          return await request;
        } finally {
          if (taskInflight.get(id) === request) taskInflight.delete(id);
        }
      })
    );
    return batches.flat();
  }
</script>

<script lang="ts">
  import { iceCue } from '../iceVoiceEvents';
  import { onMount, untrack } from 'svelte';
  import { nickname, initialGreeting, greetingPeriod, greetingEnabled } from '../components/greeting';
  import { scheduledCourses } from '../components/spaces/examDates';
  import { onboardingDirection, readOnboarding } from '../components/onboarding/onboarding';
  import BlurText from '../components/motion/BlurText.svelte';
  import {
    markAirIntroPlayed,
    notifyAirIntroDone,
    shouldAutoPlayAirIntro
  } from '../components/airIntro';

  let repairId = $state('');
  import {
    dueFlashcardCount,
    getHomeStats,
    getLastLearningLocation,
    getTodayDigest,
    listArticles,
    listDiagnosticSessions,
    listEnglishCoachSessions,
    listExamPlans,
    listExams,
    onExamPlansChanged,
    onInquiriesChanged,
    onPlannerChanged,
    listSpaces,
    onArticlesChanged,
    onFlashcardsChanged,
    onSpacesChanged,
    onStatsChanged,
    onWordsChanged,
    type ArticleSummary,
    type DiagnosticSession,
    type EnglishCoachSession,
    type HomeStats,
    type LearningLocationRecord,
    type MockExam,
    type TodayDigest
  } from '../lib/light';
  import { writeEnglishCoachHandoff } from '../components/english/coach/handoff';
  import AirSkyStage, { type AirSkyMood } from '../components/AirSkyStage.svelte';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import TodayReadingEntry from '../components/reading/TodayReadingEntry.svelte';

  const AIR_SKY_STORAGE_KEY = 'learningos.airSky';
  const AIR_SKY_OPTIONS: { id: AirSkyMood; label: string }[] = [
    { id: 'dawn', label: '晨曦' },
    { id: 'day', label: '晴昼' },
    { id: 'sunset', label: '晚霞' },
    { id: 'night', label: '星夜' }
  ];

  function loadInitialAirSky(): AirSkyMood {
    if (typeof window === 'undefined') return 'day';
    try {
      const saved = window.localStorage.getItem(AIR_SKY_STORAGE_KEY);
      if (saved === 'dawn' || saved === 'day' || saved === 'sunset' || saved === 'night') {
        return saved;
      }
    } catch {
      // Ignore storage access failures in restricted environments.
    }
    return 'day';
  }

  interface Props {
    atlas?: boolean;
    onOpenArticle: (id: string, page?: number) => void;
    onOpenSpace: (id: string, tab?: string, mode?: 'sprint') => void;
    onNavigate: (hash: string) => void;
    onGoReview: () => void;
    onPreloadReader?: () => void;
    onPreloadReview?: () => void;
    onPreloadSpaces?: () => void;
    onReplayTour?: () => void;
  }

  let {
    atlas = false,
    onOpenArticle,
    onOpenSpace,
    onNavigate,
    onGoReview,
    onPreloadReader,
    onPreloadReview,
    onPreloadSpaces,
    onReplayTour
  }: Props = $props();

  const savedSky = loadInitialAirSky();
  let manualSky = $state<AirSkyMood>();
  let dark = $state(typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark');
  let airSky = $derived(manualSky ?? (dark ? 'night' : savedSky));
  onMount(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => dark = root.dataset.theme === 'dark');
    observer.observe(root, {attributes:true, attributeFilter:['data-theme']});
    return () => observer.disconnect();
  });
  const autoIntro = !untrack(() => atlas) && shouldAutoPlayAirIntro();
  let airIntroActive = $state(autoIntro);
  let airIntroPlayKey = $state(autoIntro ? 1 : 0);

  $effect(() => {
    if (atlas && airIntroActive) {
      airIntroActive = false;
      notifyAirIntroDone();
    }
  });

  onMount(() => {
    if (autoIntro) markAirIntroPlayed();
    else notifyAirIntroDone();
    return () => notifyAirIntroDone();
  });

  function setAirSky(next: AirSkyMood) {
    manualSky = next;
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(AIR_SKY_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }

  function finishAirIntro() {
    airIntroActive = false;
    notifyAirIntroDone();
  }

  function replayAirIntro() {
    airIntroPlayKey += 1;
    airIntroActive = true;
  }

  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  interface TodayData {
    home: HomeStats;
    flashcardsDue: number;
    lastLocation: LearningLocationRecord | null;
    readingArticle: ArticleSummary | null;
    readingPage?: number;
    task?: StudyTask;
    firstCourse?: { id: string; name: string; empty: boolean };
    firstExam: boolean;
    firstRead: boolean;
    exam?: {id:string; title:string; days:number};
    coachSession?: EnglishCoachSession;
    unfinishedExam?: { kind: 'mock' | 'diagnostic'; planId: string; title: string; detail: string };
  }

  const name = nickname();
  const period = greetingPeriod(new Date().getHours());
  let greeting = $state('今天想学点什么？');
  let starting = $state(true);
  let greetingStarted = false;
  let voiceGreeted = false;
  let voiceAllDone = false;
  let voiceReviewDue = false;

  let loading = $state(true);
  let errorMsg = $state('');
  let data = $state<TodayData | null>(null);
  let digest = $state<TodayDigest | null>(null);
  let loadSeq = 0;

  async function refreshDigest(): Promise<void> {
    try {
      digest = await getTodayDigest();
    } catch {
      // The digest is an optional layer on top of the plan; keep the page usable without it.
      digest = null;
    }
  }

  const dateLabel = $derived.by(() => {
    const now = new Date();
    return `${now.getMonth() + 1}月${now.getDate()}日 · ${WEEKDAYS[now.getDay()]}`;
  });

  function localDateStr(date = new Date()): string {
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function localDate(dateStr: string): Date {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) throw new Error('invalid date');
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  function daysUntil(dateStr: string | null | undefined, todayStr: string): number | null {
    if (!dateStr) return null;
    try {
      const target = localDate(dateStr);
      const today = localDate(todayStr);
      return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
    } catch {
      return null;
    }
  }

  function pickReadingArticle(
    articles: ArticleSummary[],
    last: LearningLocationRecord | null
  ): ArticleSummary | null {
    if (articles.length === 0) return null;
    if (last?.articleId) {
      const current = articles.find((article) => article.id === last.articleId);
      if (current) return current;
    }
    const unfinished = articles
      .filter((article) => article.progress > 0 && article.progress < 0.98)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return unfinished[0] ?? [...articles].sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
  }

  let unavailable = $state<ArticleSummary[]>([]);
  async function refresh(): Promise<void> {
    const seq = ++loadSeq;
    try {
      const todayStr = localDateStr(new Date());
      const [home, articles, allSpaces, flashcardsDue, plans, coachSessions] = await Promise.all([
        getHomeStats(),
        listArticles(),
        listSpaces(),
        dueFlashcardCount(),
        listExamPlans(),
        listEnglishCoachSessions(1).catch(() => [] as EnglishCoachSession[])
      ]);
      const spaces = await scheduledCourses(allSpaces);
      if (seq !== loadSeq) return;
      const [examLists, diagnosticLists] = await Promise.all([
        Promise.all(spaces.map((space) => listExams(space.id).catch(() => [] as MockExam[]))),
        Promise.all(
          spaces.map((space) => listDiagnosticSessions(space.id).catch(() => [] as DiagnosticSession[]))
        )
      ]);
      if (seq !== loadSeq) return;
      const unfinishedDiag = diagnosticLists
        .flat()
        .filter(
          (item) =>
            item.status === 'in_progress' &&
            item.answers.length < item.targetQuestionCount &&
            !!item.examPlanId
        )
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      const unfinishedMock = examLists
        .flat()
        .filter(
          (item) =>
            !item.deletedAt &&
            item.status !== 'submitted' &&
            (item.status === 'in_progress' || item.items.length > 0) &&
            !!item.examPlanId
        )
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      let unfinishedExam: TodayData['unfinishedExam'];
      if (unfinishedDiag && (!unfinishedMock || unfinishedDiag.updatedAt >= unfinishedMock.updatedAt)) {
        unfinishedExam = {
          kind: 'diagnostic',
          planId: unfinishedDiag.examPlanId!,
          title: plans.find((plan) => plan.id === unfinishedDiag.examPlanId)?.title ?? '上次诊断',
          detail: `已完成 ${unfinishedDiag.answers.length}/${unfinishedDiag.targetQuestionCount} 题`
        };
      } else if (unfinishedMock) {
        unfinishedExam = {
          kind: 'mock',
          planId: unfinishedMock.examPlanId!,
          title: unfinishedMock.title || '上次模考',
          detail: '还没交卷'
        };
      }
      const coachSession = coachSessions[0];

      const lastLocation = getLastLearningLocation();
      unavailable = articles.filter(a => a.readability === 'missing-original');
      const choice = readOnboarding();
      // Only the first day prioritizes the chosen path over normal scheduling.
      const fresh = choice && choice.at <= Date.now() && Date.now() - choice.at < 86_400_000 ? choice : null;
      const course = fresh?.path === 'course'
        ? spaces.find(s => fresh.target === '/spaces/' + encodeURIComponent(s.id) + '?tab=materials') : undefined;
      const firstCourse = course?.status === 'active'
        ? { id: course.id, name: course.name, empty: !articles.some(a => a.spaceId === course.id) }
        : undefined;
      const firstRead = fresh?.path === 'read';
      const readable = articles.filter(a => a.readability === 'ok' && a.studyStatus !== 'completed' &&
        (a.progress < 0.98 || a.id === lastLocation?.articleId) &&
        (a.kind !== 'sample' || firstRead || lastLocation?.articleId === a.id || a.progress > 0));
      const readingArticle = pickReadingArticle(readable, lastLocation);
      const tasks = await loadTasksForSpaces(spaces.map(s => s.id));
      if (seq !== loadSeq) return;
      const end = new Date();
      end.setDate(end.getDate() + (7 - (end.getDay() || 7)));
      const until = localDateStr(end);
      const task = tasks.filter(t => (t.status === 'doing' || t.status === 'todo') && (!t.dueDate || t.dueDate <= until))
        .sort((a,b) => (a.dueDate || 'z').localeCompare(b.dueDate || 'z'))[0];
      const upcoming = plans.filter(p => p.date >= todayStr).sort((a,b) =>
        (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
      const chosenExam = fresh?.path === 'exam'
        ? upcoming.find(p => fresh.target === '/exam/' + encodeURIComponent(p.id)) : undefined;
      const next = chosenExam ?? upcoming[0];
      const exam = next ? {id:next.id, title:next.title, days:daysUntil(next.date,todayStr)!} : undefined;
      const hasLessonResume = /\/lessons\/|[?&]lesson=/.test(lastLocation?.route ?? '');
      const hasActivity = !!(lastLocation?.articleId || hasLessonResume || home.savedCount || home.dueCount || flashcardsDue || task ||
        coachSession || unfinishedExam ||
        articles.some(a => a.progress > 0 || (!a.builtIn && a.kind !== 'sample')));
      starting = !hasActivity && !exam && !firstCourse;
      if (chosenExam && exam) greeting = exam.days ? '距离' + exam.title + '还有 ' + exam.days + ' 天。' : '今天是' + exam.title + '。';
      else if (firstCourse?.empty) greeting = firstCourse.name + '已建好，添加第一份资料吧。';
      else if (firstRead && home.savedCount === 1) greeting = '第一个单词已经收好了，继续读下去吧。';
      else if (!hasActivity) greeting = '今天想学点什么？';
      else if (!greetingStarted) greeting = initialGreeting(todayStr, period);
      if (hasActivity && !fresh?.path && !greetingStarted && greetingEnabled()) {
        greetingStarted = true;
        const last = articles.find(a => a.id === lastLocation?.articleId) ??
          articles.filter(a => a.progress > 0).sort((a,b) => b.updatedAt - a.updatedAt)[0];

        void import('../components/generateGreeting').then(m => m.generateGreeting({
          day: todayStr, name, period, weekday: WEEKDAYS[new Date().getDay()],
          due: home.dueCount + flashcardsDue,
          exam: next ? { title: next.title, days: daysUntil(next.date, todayStr)! } : undefined,
          reading: last ? { title: last.title, page: (lastLocation?.articleId === last.id ? lastLocation.page : undefined) ?? last.lastPage } : undefined,
          direction: onboardingDirection()
        })).then(line => { if (line) greeting = line; }).catch(() => {});
      }
      data = {
        task,
        exam, firstExam: !!chosenExam, firstCourse, firstRead,
        coachSession,
        unfinishedExam,
        home,
        flashcardsDue,
        lastLocation,
        readingArticle,
        readingPage:
          readingArticle && lastLocation?.articleId === readingArticle.id ? lastLocation.page ?? readingArticle.lastPage : readingArticle?.lastPage,
      };
      const hour = new Date().getHours();
      if (!voiceGreeted) {
        voiceGreeted = true;
        if (hasActivity) {
          iceCue(
            hour >= 5 && hour < 11 ? 'today_01' : hour >= 11 && hour < 18 ? 'today_02' : hour >= 18 && hour < 22 ? 'today_03' : 'intro_12',
            'intro_02',
            'intro_10'
          );
        } else if (starting) {
          iceCue('today_05', 'intro_09', 'intro_11');
        } else {
          iceCue('intro_01');
        }
      }
      if (firstRead && home.savedCount === 1 && greeting === '第一个单词已经收好了，继续读下去吧。') {
        iceCue('start_11');
      }
      if (!voiceReviewDue && hasActivity && home.dueCount + flashcardsDue > 0) {
        voiceReviewDue = true;
        iceCue('task_07');
      }
      const openTasks = tasks.filter(t => t.deletedAt === undefined && (t.status === 'todo' || t.status === 'doing'));
      if (!voiceAllDone && hasActivity && tasks.some(t => t.status === 'done')
          && openTasks.length === 0 && home.dueCount === 0 && flashcardsDue === 0) {
        voiceAllDone = true;
        iceCue('today_07');
      }
      errorMsg = '';
    } catch (err) {
      if (seq === loadSeq) {
        errorMsg = err instanceof Error ? err.message : '读取本地学习数据失败';
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (refreshTimer !== null) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void refresh();
        void refreshDigest();
      }, 80);
    };
    void refresh();
    void refreshDigest();
    const unsubs = [
      onInquiriesChanged(schedule),
      onExamPlansChanged(schedule),
      onStatsChanged(schedule),
      onWordsChanged(schedule),
      onFlashcardsChanged(schedule),
      onSpacesChanged(schedule),
      onArticlesChanged(schedule),
      onPlannerChanged(() => {
        invalidateTaskCache();
        schedule();
      })
    ];
    return () => {
      for (const unsub of unsubs) unsub();
      if (refreshTimer !== null) clearTimeout(refreshTimer);
    };
  });

  type TodayResume = NonNullable<TodayDigest['resume']>;

  function safeDecode(value: string): string {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  function resumeReadingId(resume: TodayResume | null): string | undefined {
    if (!resume) return undefined;
    if (resume.location.articleId) return resume.location.articleId;
    const path = resume.location.route.replace(/^#/, '').split('?')[0];
    const match = path.match(/^\/read\/([^/?#]+)/);
    return match ? safeDecode(match[1]) : undefined;
  }

  // Canonical lesson route (including older `?lesson=` links) with its chat session restored.
  function lessonResumeRoute(resume: TodayResume): string {
    const raw = resume.location.route.replace(/^#/, '');
    const queryIndex = raw.indexOf('?');
    const path = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
    const params = new URLSearchParams(queryIndex >= 0 ? raw.slice(queryIndex + 1) : '');
    const rawId = resume.lessonId ?? params.get('lesson') ?? path.match(/^\/lessons\/([^/?#]+)/)?.[1] ?? '';
    const target = `/lessons/${encodeURIComponent(safeDecode(rawId))}`;
    const query = new URLSearchParams();
    if (params.get('mode') === 'sprint') query.set('mode', 'sprint');
    if (resume.sessionId) query.set('chat', resume.sessionId);
    const qs = query.toString();
    return qs ? `${target}?${qs}` : target;
  }

  function readingResumeRoute(articleId: string, page: number | undefined, sessionId: string): string {
    const query = new URLSearchParams();
    if (page && page > 1) query.set('page', String(page));
    query.set('tab', 'chat');
    query.set('session', sessionId);
    return `/read/${encodeURIComponent(articleId)}?${query.toString()}`;
  }

  const ACTION_LIMIT = 5;
  const RANK = { lead: -1, exam: 0, course: 1, english: 2, review: 3, reading: 4 } as const;
  type Action = {
    title: string;
    label: string;
    icon: IconName;
    open: () => void;
    warm?: () => void;
    rank: number;
    sprint?: boolean;
    readingSlot?: boolean;
  };

  let expanded = $state(false);
  let allActions = $derived.by(() => {
    if (!data) return [];
    const {exam, home, flashcardsDue, readingArticle: book, readingPage, task, coachSession, unfinishedExam} = data;
    const result: Action[] = [];
    const course = data.firstCourse;
    const resume = digest?.resume ?? null;
    const read: Action | null = book && {
      title: book.title + (readingPage ? ' · 第 ' + readingPage + ' 页' : ''),
      label: '继续阅读',
      icon: 'library',
      rank: data.firstRead ? RANK.lead : RANK.reading,
      readingSlot: true,
      open: () => {
        const resumeReadId = resumeReadingId(resume);
        if (resume?.sessionId && resumeReadId === book.id) {
          iceCue('read_01','today_04','intro_10');
          onNavigate(readingResumeRoute(book.id, readingPage, resume.sessionId));
        } else {
          onOpenArticle(book.id, readingPage);
        }
      },
      warm: onPreloadReader
    };

    if (course && (course.empty || !book)) result.push({
      title: course.name, label: course.empty ? '添加第一份资料' : '查看课程资料', icon: course.empty ? 'upload' : 'library',
      rank: RANK.lead,
      open: () => onOpenSpace(course.id, 'materials'), warm: onPreloadSpaces });

    const suggestion = digest?.suggestion;
    const sprintRoute = suggestion?.mode === 'sprint'
      ? suggestion.route ?? (suggestion.examPlanId ? '/exam/' + encodeURIComponent(suggestion.examPlanId) : null)
      : null;
    if (suggestion?.mode === 'sprint' && sprintRoute) result.push({
      title: suggestion.text,
      label: '冲刺备考',
      icon: 'exam',
      rank: RANK.exam,
      sprint: true,
      open: () => onNavigate(sprintRoute)
    });
    else if (exam && exam.days >= 0 && (data.firstExam || exam.days <= 14)) result.push({
      title: exam.title + (exam.days ? ' · 还有 ' + exam.days + ' 天' : ' · 今天'),
      label: '继续备考', icon: 'exam', rank: RANK.exam, open: () => onNavigate('/exam/' + encodeURIComponent(exam.id))
    });

    if (resume?.lessonId) {
      const label = resume.location.label?.trim();
      result.push({
        title: label ? '上次停在 · ' + label : '继续上次课堂',
        label: '继续上次课堂',
        icon: 'lesson',
        rank: RANK.course,
        open: () => { iceCue('today_04'); onNavigate(lessonResumeRoute(resume)); }
      });
    }

    if (unfinishedExam) {
      const isDiag = unfinishedExam.kind === 'diagnostic';
      result.push({
        title: (isDiag ? '上次诊断 · ' : '上次模考 · ') + unfinishedExam.title + ' · ' + unfinishedExam.detail,
        label: isDiag ? '继续诊断' : '继续模考',
        icon: 'exam',
        rank: RANK.exam,
        open: () => onNavigate('/exam/' + encodeURIComponent(unfinishedExam.planId))
      });
    }

    if (coachSession) {
      const coachTitle = coachSession.title?.trim();
      result.push({
        title: coachTitle ? '英语练习 · ' + coachTitle : '继续上次英语练习',
        label: '继续英语',
        icon: 'english',
        rank: RANK.english,
        open: () => {
          writeEnglishCoachHandoff({
            articleId: 'english-coach-session',
            articleTitle: '英语 Coach',
            text: '恢复已有英语会话',
            sessionId: coachSession.id
          });
          onNavigate('/english?from=today');
        }
      });
    }

    if (home.dueCount > 0) result.push({
      title: '待复习 ' + home.dueCount + ' 个英语生词',
      label: '去背单词',
      icon: 'review',
      rank: RANK.review,
      open: onGoReview,
      warm: onPreloadReview
    });
    if (flashcardsDue > 0) result.push({
      title: '待复习 ' + flashcardsDue + ' 张知识闪卡',
      label: '复习闪卡',
      icon: 'note',
      rank: RANK.review,
      open: () => onNavigate('/review?tab=cards'),
      warm: onPreloadReview
    });
    if (starting) {
      result.push({
        title: '从一篇文章或一份讲义开始', label: '导入第一份资料', icon: 'upload',
        rank: RANK.lead,
        open: () => onNavigate('/reading?tab=import')
      });
      result.push({
        title: '建一门课，把资料和课堂收进来', label: '建一门课', icon: 'spaces',
        rank: RANK.lead,
        open: () => onNavigate('/spaces?new=1')
      });
      result.push({
        title: '练一段英语：精听、跟读或翻译', label: '练一段英语', icon: 'english',
        rank: RANK.lead,
        open: () => onNavigate('/english')
      });
    } else if (!result.length && !read) result.push({
      title: '从一篇文章或一份讲义开始', label: '导入第一份资料', icon: 'upload',
      rank: RANK.lead, readingSlot: true,
      open: () => onNavigate('/reading?tab=import')
    });
    const question = digest?.revisit[0];
    if (question) result.push({
      title: '这几个问题，现在能独立讲清楚吗？', label: '试着讲讲', icon: 'question',
      rank: RANK.review,
      open: () => onNavigate('/footprints?inquiry=' + encodeURIComponent(question.id))
    });
    if (task) result.push({
      title: '本周任务 · ' + task.title, label: '打开任务', icon: 'calendar',
      rank: RANK.course,
      open: () => onOpenSpace(task.spaceId, 'plan'), warm: onPreloadSpaces
    });
    if (read) result.push(read);
    if (data.firstRead && home.savedCount) result.push({
      title: '词本 · 已收藏 ' + home.savedCount + ' 词',
      label: '查看词本', icon: 'library', rank: RANK.reading,
      open: () => onNavigate('/words')
    });

    result.sort((a, b) => a.rank - b.rank);
    return result;
  });
  let actions = $derived.by(() => {
    const result = allActions;
    if (expanded || result.length <= ACTION_LIMIT) return result;
    const readingSlot = result.find((action) => action.readingSlot);
    if (readingSlot) {
      const others = result.filter((action) => action !== readingSlot).slice(0, ACTION_LIMIT - 1);
      const kept = new Set<Action>([readingSlot, ...others]);
      return result.filter((action) => kept.has(action));
    }
    return result.slice(0, ACTION_LIMIT);
  });
</script>

<div class="today-page">
  <header class="today-head" data-tour="today-hero">
    {#if !atlas}
      <AirSkyStage
        mood={airSky}
        introActive={airIntroActive}
        playKey={airIntroPlayKey}
        onIntroComplete={finishAirIntro}
        onSkipIntro={finishAirIntro}
      />
    {/if}

    <div class="heading">
      <p><Icon name="calendar" size={16} />{dateLabel}</p>
      <h1>{period}{name ? '，' + name : ''}</h1>
      {#if atlas || !airIntroActive}
        <p class="greeting font-talk"><BlurText text={greeting} label={greeting} /></p>
      {/if}
    </div>
    {#if !atlas && airSky === 'night' && !airIntroActive}
      <img class="night-ice" src="./ice/skins/night.webp" alt="" />
    {/if}
    {#if atlas}
      <div class="atlas-today-actions">
        <button
          type="button"
          class="atlas-tour-btn"
          title="重播功能动画导览"
          aria-label="重播功能动画导览"
          data-tour="today-tour-replay"
          onclick={() => onReplayTour?.()}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M15.5 8.5 13.5 13l-4.5 2 2-4.5 4.5-2Z" />
          </svg>
          <span>功能导览</span>
        </button>
      </div>
    {:else}
      <aside class="air-sky-rail" aria-label="主页天空时辰切换" data-tour="today-sky">
      {#each AIR_SKY_OPTIONS as opt (opt.id)}
        <button
          type="button"
          class="air-sky-btn"
          class:is-active={airSky === opt.id}
          title={`切换天空氛围：${opt.label}`}
          aria-label={`切换天空氛围：${opt.label}`}
          aria-pressed={airSky === opt.id}
          onclick={() => setAirSky(opt.id)}
        >
          {#if opt.id === 'dawn'}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v3" />
              <path d="M5.6 9.6l2.1 2.1" />
              <path d="M18.4 9.6l-2.1 2.1" />
              <path d="M3 18h18" />
              <path d="M7 18a5 5 0 0 1 10 0" />
            </svg>
          {:else if opt.id === 'day'}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2" />
              <path d="M12 20v2" />
              <path d="m4.93 4.93 1.41 1.41" />
              <path d="m17.66 17.66 1.41 1.41" />
              <path d="M2 12h2" />
              <path d="M20 12h2" />
              <path d="m6.34 17.66-1.41 1.41" />
              <path d="m19.07 4.93-1.41 1.41" />
            </svg>
          {:else if opt.id === 'sunset'}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 10V4" />
              <path d="m4.93 10.93 1.41 1.41" />
              <path d="m17.66 12.34 1.41-1.41" />
              <path d="M2 18h20" />
              <path d="M16 18a4 4 0 0 0-8 0" />
              <path d="M6 21h12" />
            </svg>
          {:else}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          {/if}
        </button>
      {/each}
      <span class="air-sky-sep" aria-hidden="true"></span>
      <button
        type="button"
        class="air-sky-btn"
        title="重播功能动画导览"
        aria-label="重播功能动画导览"
        data-tour="today-tour-replay"
        onclick={() => onReplayTour?.()}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M15.5 8.5 13.5 13l-4.5 2 2-4.5 4.5-2Z" />
        </svg>
      </button>
      <button
        type="button"
        class="air-sky-btn"
        title="重播 Learning OS 开场动画"
        aria-label="重播 Learning OS 开场动画"
        onclick={replayAirIntro}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </svg>
      </button>
    </aside>
    {/if}
  </header>
  {#if errorMsg}
    <div class="today-error tile-card" role="alert">
      <p>{errorMsg}</p>
      <button type="button" class="btn btn-sm" onclick={() => void refresh()}>重试</button>
    </div>
  {:else if loading || !data}
    <p aria-busy="true">正在加载今天的学习安排…</p>
  {:else}
    <section class="next tile-card" data-tour="today-next">
      <h2>{starting ? '从这里开始' : '接着来'}</h2>
      {#each actions as action, i}
        {#if atlas && i === 1}
          <h3 class="queue-heading">后续安排 <small>{allActions.length - 1} 项</small></h3>
        {/if}
        <div class="action" class:lead={i === 0} class:is-sprint={action.sprint}>
          {#if atlas && i > 0}<i class="queue-icon" aria-hidden="true"><Icon name={action.icon} size={17} /></i>{/if}
          <span>{action.title}</span>
          <button class="btn" class:btn-primary={i === 0} class:btn-ghost={i !== 0}
            onmouseenter={action.warm} onfocus={action.warm} onclick={action.open}>{#if !atlas || i === 0}<Icon name={action.icon} size={16} />{/if}{action.label}</button>
        </div>
      {/each}
    {#if allActions.length > ACTION_LIMIT}
      <button type="button" class="btn btn-ghost btn-sm" aria-expanded={expanded} onclick={() => expanded = !expanded}>
        {expanded ? '收起' : `展开其余 ${allActions.length - ACTION_LIMIT} 项`}
      </button>
    {/if}
    {#if unavailable.length}
      <details class="tile-card" style="padding:12px 18px;margin-bottom:16px">
        <summary>缺原件 · {unavailable.length} 份资料未加入阅读安排</summary>
        {#each unavailable as a}<button class="btn btn-sm" onclick={() => repairId = a.id}><Icon name="upload" size={16} />{a.title} · 补回原件</button>{/each}
      </details>
    {/if}
    </section>
  {/if}
  <div data-tour="today-reading">
    <TodayReadingEntry {starting} onNavigate={onNavigate} onOpenArticle={onOpenArticle} primaryTaken={actions.length > 0} />
  </div>
</div>

{#if repairId}
  {#await import('../components/MissingOriginal.svelte') then module}
    {@const MissingOriginal = module.default}
    <MissingOriginal id={repairId} onClose={() => repairId = ''}/>
  {/await}
{/if}

<style>
  .next { padding:clamp(18px,3vw,32px); }
  .next h2 { color:var(--green-700); font-size:16px; }
  .action { display:flex; gap:12px; align-items:center; justify-content:space-between; padding:16px 0; border-top:1px solid var(--rule); }
  .action span { overflow-wrap:anywhere; }
  .action button { flex:none; }
  .lead { border:0; font-size:clamp(19px,2.5vw,25px); font-weight:600; padding-bottom:24px; }
  .action.is-sprint {
    margin: 2px 0 10px;
    padding: 16px 18px;
    border: 1px solid color-mix(in srgb, var(--green-700, #1e57a8) 18%, var(--rule, rgba(0,0,0,0.1)));
    border-radius: 14px;
    background: color-mix(in srgb, var(--green-wash, #e6f0fe) 42%, var(--card, #fff));
  }
  .action.is-sprint.lead { padding-bottom: 16px; }
  .action.is-sprint:last-child { padding-bottom: 16px; }
  .action.is-sprint > span {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    color: var(--ink, #1c2430);
    font-weight: 600;
  }
  .action.is-sprint > span::before {
    content: '备考';
    flex: none;
    padding: 2px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--green-700, #1e57a8) 10%, transparent);
    color: var(--green-700, #1e57a8);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.5;
    letter-spacing: 0.02em;
  }
  .action:last-child { padding-bottom:0; }
  @media(max-width:600px){ .lead { flex-direction:column; align-items:stretch; } }
  .today-page {
    max-width: var(--content-max);
    margin: auto;
    padding: 34px var(--page-gutter) 52px;
    display: grid;
    gap: 20px;
    grid-template-columns: minmax(0, 1fr);
  }
  .night-ice { position: absolute; inset: auto 19% 8% auto; height: 68%; z-index: 2; pointer-events: none; }
  @media (max-width: 880px) { .night-ice { display: none; } }
  .today-head {
    min-height: clamp(168px, 21vh, 224px);
    position: relative;
    display: flex;
    align-items: center;
    border-radius: var(--radius-card, 20px);
    background: #235394;
    color: white;
    padding: 32px 4%;
  }
  .today-head :global(.air-stage:not(.is-intro)) { border-radius: inherit; }
  .today-head::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    border-radius: inherit;
    background: linear-gradient(95deg, #082550b8, #153f8122 70%, #153f8100);
    pointer-events: none;
  }
  .heading { position: relative; z-index: 2; max-width: min(45rem, 64%); overflow-wrap: anywhere; }
  .greeting { margin-top: 8px; color: #ffffffeb; line-height: 1.55; }
  .heading p { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 500; }
  h1 { font-size: clamp(30px, 3vw, 42px); margin-top: 6px; line-height: 1.3; letter-spacing: -1px; }
  .air-sky-rail {
    position: absolute;
    right: 22px;
    bottom: 20px;
    display: flex;
    align-items: center;
    gap: 3px;
    background: #132f57bf;
    border-radius: 20px;
    padding: 4px;
    z-index: 2;
  }
  .air-sky-btn { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 50%; }
  .air-sky-btn:hover { background: #ffffff30; }
  .air-sky-btn.is-active { background: white; color: #1a56aa; }
  .air-sky-sep { height: 16px; width: 1px; margin: 0 3px; background: #ffffff60; }
  @media(max-width:740px) {
    .today-page { padding-block:16px 24px; }
    .today-head { min-height: 146px; align-items: flex-start; padding: 18px 22px 64px; }
    .heading { max-width: 100%; }
    .air-sky-rail { bottom: 10px; right: 12px; }
  }
</style>

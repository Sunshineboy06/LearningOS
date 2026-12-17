<script lang="ts">
  import { scheduledCourses } from '../components/spaces/examDates';

  let repairId = $state('');
  import {
    dueFlashcardCount,
    getHomeStats,
    getLastLearningLocation,
    getSpaceStats,
    getTodayDigest,
    listArticles,
    onExamPlansChanged,
    onInquiriesChanged,
    listSpaces,
    onArticlesChanged,
    onFlashcardsChanged,
    onSpacesChanged,
    onStatsChanged,
    onWordsChanged,
    type ArticleSummary,
    type HomeStats,
    type LearningLocationRecord,
    type SpaceStats,
    type StudySpace,
    type TodayDigest
  } from '../lib';
  import AirSkyStage, { type AirSkyMood } from '../components/AirSkyStage.svelte';
  import Icon from '../components/Icon.svelte';
  import { readingProgress } from '../components/format';
  import StudyArt from '../components/StudyArt.svelte';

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

  let airSky = $state<AirSkyMood>(loadInitialAirSky());
  let airIntroActive = $state(false);
  let airIntroPlayKey = $state(0);

  function setAirSky(next: AirSkyMood) {
    airSky = next;
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(AIR_SKY_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }

  function finishAirIntro() {
    airIntroActive = false;
  }

  function replayAirIntro() {
    airIntroPlayKey += 1;
    airIntroActive = true;
  }

  interface Props {
    onOpenArticle: (id: string, page?: number) => void;
    onOpenSpace: (id: string, tab?: string, mode?: 'sprint') => void;
    onNavigate: (hash: string) => void;
    onGoReview: () => void;
    onPreloadReader?: () => void;
    onPreloadReview?: () => void;
    onPreloadSpaces?: () => void;
  }

  let {
    onOpenArticle,
    onOpenSpace,
    onNavigate,
    onGoReview,
    onPreloadReader,
    onPreloadReview,
    onPreloadSpaces
  }: Props = $props();

  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  interface CourseNext {
    label: string;
    detail: string;
    open: () => void;
  }

  interface TodayData {
    home: HomeStats;
    flashcardsDue: number;
    lastLocation: LearningLocationRecord | null;
    readingArticle: ArticleSummary | null;
    readingPage?: number;
    course: StudySpace | null;
    courseStats: SpaceStats | null;
    courseNext: CourseNext | null;
    examDays: number | null;
  }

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

  function clampProgress(value: number): number {
    return Math.max(0, Math.min(1, value));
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

  function courseRank(a: StudySpace, b: StudySpace, todayStr: string): number {
    const fav = Number(b.isFavorite) - Number(a.isFavorite);
    if (fav !== 0) return fav;
    const aDays = daysUntil(a.examDate, todayStr);
    const bDays = daysUntil(b.examDate, todayStr);
    const rankExam = (days: number | null): number => {
      if (days === null) return 9999;
      if (days < 0) return 9000 + Math.abs(days);
      return days;
    };
    const examDiff = rankExam(aDays) - rankExam(bDays);
    if (examDiff !== 0) return examDiff;
    return b.updatedAt - a.updatedAt;
  }

  function pickCourse(spaces: StudySpace[], last: LearningLocationRecord | null, todayStr: string): StudySpace | null {
    if (spaces.length === 0) return null;
    if (last?.spaceId) {
      const current = spaces.find((space) => space.id === last.spaceId);
      if (current) return current;
    }
    return [...spaces].sort((a, b) => courseRank(a, b, todayStr))[0] ?? null;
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

  function buildCourseNext(
    course: StudySpace,
    stats: SpaceStats | null,
    articles: ArticleSummary[]
  ): CourseNext {
    if (stats?.pendingTasksCount) {
      return { label: '查看计划', detail: `${stats.pendingTasksCount} 项任务待完成`, open: () => onOpenSpace(course.id, 'plan') };
    }
    const material = articles
      .filter(a => a.readability === 'ok' && a.spaceId === course.id && (a.studyStatus ? a.studyStatus !== 'completed' : a.progress < 0.95))
      .sort((a, b) => Number(b.progress > 0) - Number(a.progress > 0) || b.updatedAt - a.updatedAt)[0];
    if (material) {
      return { label: material.progress ? '继续学习' : '阅读资料', detail: material.title, open: () => onOpenArticle(material.id, material.lastPage) };
    }
    if (stats?.weakKnowledgeCount) {
      return { label: '查看章节', detail: `${stats.weakKnowledgeCount} 个知识点需要巩固`, open: () => onOpenSpace(course.id, 'knowledge') };
    }
    if (stats?.dueFlashcardsCount) {
      return { label: '去复习', detail: `${stats.dueFlashcardsCount} 张课程闪卡到期`, open: () => onNavigate('/review?tab=cards') };
    }
    return stats?.materialsTotal
      ? { label: '安排任务', detail: '资料已读完，可以安排下一步计划。', open: () => onOpenSpace(course.id, 'plan') }
      : { label: '添加资料', detail: '从第一份课件或笔记开始。', open: () => onOpenSpace(course.id, 'materials') };
  }

  let unavailable = $state<ArticleSummary[]>([]);
  async function refresh(): Promise<void> {
    const seq = ++loadSeq;
    try {
      const todayStr = localDateStr(new Date());
      const [home, articles, spaces, flashcardsDue] = await Promise.all([
        getHomeStats(),
        listArticles(),
        listSpaces().then(scheduledCourses),
        dueFlashcardCount()
      ]);
      if (seq !== loadSeq) return;

      const lastLocation = getLastLearningLocation();
      unavailable = articles.filter(a => a.readability === 'missing-original');
      const readingArticle = pickReadingArticle(articles.filter(a => a.role === 'english-reading' && a.readability === 'ok'), lastLocation);
      const course = pickCourse(spaces, lastLocation, todayStr);
      const courseStats = course ? await getSpaceStats(course.id) : null;
      if (seq !== loadSeq) return;

      let courseNext: CourseNext | null = null;
      let examDays: number | null = null;
      if (course) {
        examDays = daysUntil(course.examDate, todayStr);
        courseNext = buildCourseNext(course, courseStats, articles);
      }

      data = {
        home,
        flashcardsDue,
        lastLocation,
        readingArticle,
        readingPage:
          readingArticle && lastLocation?.articleId === readingArticle.id ? lastLocation.page ?? readingArticle.lastPage : readingArticle?.lastPage,
        course,
        courseStats,
        courseNext,
        examDays
      };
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
      onArticlesChanged(schedule)
    ];
    return () => {
      for (const unsub of unsubs) unsub();
      if (refreshTimer !== null) clearTimeout(refreshTimer);
    };
  });

  let readingProgressPct = $derived.by(() => {
    const article = data?.readingArticle;
    return article ? Math.round(clampProgress(readingProgress(article)) * 100) : 0;
  });

  let courseTaskDone = $derived(data?.courseStats?.completedTasksCount ?? 0);
  let courseTaskTotal = $derived(courseTaskDone + (data?.courseStats?.pendingTasksCount ?? 0));

  let resumeCourse = $derived.by(() => {
    const last = data?.lastLocation;
    if (!data?.course || last?.spaceId !== data.course.id || last.articleId) return null;
    const prefix = `#/spaces/${encodeURIComponent(data.course.id)}?tab=`;
    if (!last.route.startsWith(prefix) || last.route === prefix + 'overview') return null;
    return last.route;
  });

  let reviewTotal = $derived((data?.home.dueCount ?? 0) + (data?.flashcardsDue ?? 0));

  let examUrgent = $derived(
    data?.examDays !== null && data?.examDays !== undefined && data.examDays >= 0 && data.examDays <= 27
  );
</script>

<div class="today-page">
  <header class="today-head">
    <AirSkyStage
      mood={airSky}
      introActive={airIntroActive}
      playKey={airIntroPlayKey}
      onIntroComplete={finishAirIntro}
      onSkipIntro={finishAirIntro}
    />

    <div class="heading">
      <p><Icon name="calendar" size={16} />{dateLabel}</p>
      <h1>今天的学习</h1>
    </div>
    <aside class="air-sky-rail" aria-label="主页天空时辰切换">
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
  </header>
  {#if errorMsg}
    <div class="today-error tile-card" role="alert">
      <p>{errorMsg}</p>
      <button type="button" class="btn btn-sm" onclick={() => void refresh()}>重试</button>
    </div>
  {:else if loading || !data}
    <div class="today-lines" aria-label="正在加载今天的学习安排" aria-busy="true">
      <div class="line-card skeleton"></div>
      <div class="line-card skeleton"></div>
    </div>
  {:else}
    {@const book = data.readingArticle}
    {@const course = data.course}
    {#if unavailable.length}
      <details class="tile-card" style="padding:12px 18px;margin-bottom:16px">
        <summary>缺原件 · {unavailable.length} 份资料未加入阅读安排</summary>
        {#each unavailable as a}<button class="btn btn-sm" onclick={() => repairId = a.id}>{a.title} · 补回原件</button>{/each}
      </details>
    {/if}
    <section class="today-lines" aria-label="学习主线">
      <article class="line-card">
        <header>
          <h2><Icon name="library" />英语阅读</h2>
          <a href="#/reading">我的书架 <span>→</span></a>
        </header>
        <div class="content">
          <div>
            <h3 class="book" title={book?.title}>{book?.title ?? '添加第一篇读物'}</h3>
            {#if book}
              <p>{book.wordCount.toLocaleString()} 词 · {readingProgressPct ? `已读 ${readingProgressPct}%` : '未开始'}</p>
            {:else}
              <p>导入英文正文、网页或 PDF。</p>
            {/if}
          </div>
          <StudyArt kind="reading" />
        </div>
        <footer>
          <button class="btn btn-primary" onmouseenter={() => onPreloadReader?.()} onfocus={() => onPreloadReader?.()}
            onclick={() => book ? onOpenArticle(book.id, data?.readingPage) : onNavigate('/reading')}>
            {book ? (readingProgressPct >= 98 ? '打开原文' : readingProgressPct ? '继续阅读' : '开始阅读') : '导入文章'}
          </button>
          <a href="#/words">英语词本</a>
        </footer>
      </article>
      <article class="line-card course">
        <header>
          <h2><Icon name="spaces" />课程学习</h2>
          <a href="#/spaces" onmouseenter={() => onPreloadSpaces?.()} onfocus={() => onPreloadSpaces?.()}>全部课程 <span>→</span></a>
        </header>
        <div class="content">
          <div>
            <h3 title={course?.name}>
              {#if course}
                <button onclick={() => onOpenSpace(course.id)}>{course.name}</button>
              {:else}
                开始一门新课程
              {/if}
            </h3>
            <p title={data.courseNext?.detail}>{data.courseNext?.detail ?? '按课程整理资料、规划任务和准备考试。'}</p>
          </div>
          <StudyArt kind="course" />
        </div>
        <footer>
          {#if course && data.courseNext}
            <button class="btn btn-primary" onclick={data.courseNext.open}>{data.courseNext.label}</button>
            {#if resumeCourse}
              <a href={resumeCourse} title={data.lastLocation?.label}>回到上次</a>
            {:else}
              <button class="link" onclick={() => onOpenSpace(course.id)}>课程总览</button>
            {/if}
            {#if examUrgent}
              <button class="exam" onclick={() => onOpenSpace(course.id, 'overview', 'sprint')}>
                {data.examDays ? `冲刺 · 剩 ${data.examDays} 天` : '今天考试'}
              </button>
            {/if}
          {:else}
            <button class="btn btn-primary" onclick={() => onNavigate('/spaces?new')}><Icon name="plus" size={16} />新建课程</button>
          {/if}
        </footer>
      </article>
    </section>
    {#if digest && (digest.suggestion || digest.revisit.length > 0 || digest.resume?.lessonId)}
      {@const sug = digest.suggestion}
      <section class="thread" class:is-sprint={sug?.mode === 'sprint'} aria-label="今天的提示">
        {#if sug}
          <div class="thread-lead">
            <Icon name={sug.mode === 'sprint' ? 'exam' : 'sparkles'} size={18} />
            <p>{sug.text}</p>
            {#if sug.route}
              <a class="btn btn-sm" class:btn-primary={sug.mode === 'sprint'} href={sug.route.startsWith('#') ? sug.route : `#${sug.route}`}>
                {sug.mode === 'sprint' ? '去备考' : '去看看'}
              </a>
            {:else if sug.examPlanId}
              <a class="btn btn-sm btn-primary" href={`#/exam/${encodeURIComponent(sug.examPlanId)}`}>去备考</a>
            {/if}
          </div>
        {/if}
        {#if digest.resume?.lessonId}
          <p class="thread-resume">
            <Icon name="lesson" size={15} />
            上次停在<a href={`#/lessons/${encodeURIComponent(digest.resume.lessonId)}`}>{digest.resume.location.label}</a>
          </p>
        {/if}
        {#if digest.revisit.length > 0}
          <div class="thread-revisit">
            <h3>这几个问题，现在能独立讲清楚吗？</h3>
            <ul>
              {#each digest.revisit as q (q.id)}
                <li><a href={`#/footprints?inquiry=${encodeURIComponent(q.id)}`}>{q.text}</a></li>
              {/each}
            </ul>
          </div>
        {/if}
      </section>
    {/if}
    <section class="review-band">
      <div class="review-mark"><Icon name={reviewTotal ? 'review' : 'check'} size={21} /></div>
      <div>
        <h2>{reviewTotal ? `待复习 ${reviewTotal} 项` : '暂无到期复习'}</h2>
        <p>英语生词 {data.home.dueCount} 个 · 课程闪卡 {data.flashcardsDue} 张</p>
      </div>
      <button class="btn" class:btn-primary={reviewTotal > 0} onmouseenter={() => onPreloadReview?.()}
        onfocus={() => onPreloadReview?.()} onclick={onGoReview}>
        {reviewTotal ? '开始复习' : '查看复习'}
      </button>
    </section>
    <section class="week">
      <header><h2>学习概览</h2><a href="#/analytics">查看统计 <span>→</span></a></header>
      <div class="numbers">
        <div>本周阅读<strong>{data.home.weekWordsRead.toLocaleString()} <small>词</small></strong></div>
        <div>连续阅读<strong>{data.home.streakDays} <small>天</small></strong></div>
        <div>本周新词<strong>{data.home.weekNewWords} <small>个</small></strong></div>
        <div title={data.course?.name}>当前课程任务<strong>{data.course ? courseTaskDone : '—'}{#if data.course} <small>/ {courseTaskTotal} 项</small>{/if}</strong></div>
      </div>
    </section>
  {/if}
</div>

{#if repairId}
  {#await import('../components/MissingOriginal.svelte') then module}
    {@const MissingOriginal = module.default}
    <MissingOriginal id={repairId} onClose={() => repairId = ''}/>
  {/await}
{/if}

<style>
  .thread {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px 22px;
    border-radius: 16px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }
  .thread.is-sprint { border-color: color-mix(in srgb, var(--phase-sunset-accent, #d9705a) 45%, var(--rule)); }
  .thread-lead { display: flex; align-items: center; gap: 12px; color: var(--ink); }
  .thread-lead p { flex: 1; margin: 0; font-size: 15px; line-height: 1.6; }
  .thread.is-sprint .thread-lead :global(svg) { color: var(--phase-sunset-accent, #d9705a); }
  .thread-resume { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 14px; color: var(--ink-2); }
  .thread-resume a { color: var(--ink); font-weight: 600; }
  .thread-revisit h3 { margin: 0 0 6px; font-size: 13.5px; font-weight: 600; color: var(--ink-2); }
  .thread-revisit ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
  .thread-revisit a { color: var(--ink); }
  .today-page {
    max-width: 1180px;
    margin: auto;
    padding: 34px var(--page-gutter) 52px;
    display: grid;
    gap: 20px;
    grid-template-columns: minmax(0, 1fr);
  }
  .today-head {
    min-height: clamp(168px, 21vh, 224px);
    position: relative;
    display: flex;
    align-items: center;
    border-radius: 20px;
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
  .heading { position: relative; z-index: 2; }
  .heading p { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 500; }
  h1 { font-size: clamp(30px, 3vw, 42px); margin-top: 6px; line-height: 1.3; letter-spacing: -1px; }
  .air-sky-rail {
    position: absolute;
    right: 22px;
    bottom: 20px;
    display: flex;
    align-items: center;
    gap: 3px;
    background: #132f577a;
    border-radius: 20px;
    padding: 4px;
    backdrop-filter: blur(12px);
    z-index: 2;
  }
  .air-sky-btn { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 50%; }
  .air-sky-btn:hover { background: #ffffff30; }
  .air-sky-btn.is-active { background: white; color: #1a56aa; }
  .air-sky-sep { height: 16px; width: 1px; margin: 0 3px; background: #ffffff60; }
  .today-lines { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 20px; }
  .line-card, .review-band, .week {
    background: var(--paper-2);
    border-radius: 17px;
    border: 1px solid var(--glass-edge);
    padding: 23px 26px;
    box-shadow: 0 3px 12px #25395904;
  }
  .line-card { display: flex; flex-direction: column; min-height: 238px; }
  header, footer, h2, .review-band, .content { display: flex; align-items: center; gap: 10px; }
  header, .content { justify-content: space-between; }
  h2 { font-size: 17px; font-weight: 650; }
  .line-card h2 :global(svg) { color: var(--green-700); }
  .course h2 :global(svg) { color: #279783; }
  /* Plain text links only: a link styled as a button keeps the button's own colours. */
  a:not(.btn), .link { font-size: 13px; color: var(--ink-2); text-decoration: none; }
  a:not(.btn) span { font-size: 16px; margin-left: 3px; }
  a:not(.btn):hover, .link:hover { color: var(--green-700); text-decoration: underline; }
  .content { flex: 1; padding-block: 20px; gap: 14px; }
  .content :global(svg) { width: 28%; height: auto; flex-shrink: 0; max-width: 138px; }
  h3, .content p {
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  h3 button { text-align: left; overflow-wrap: anywhere; }
  h3 button:hover { color: var(--green-700); }
  h3 { font-size: 22px; line-height: 1.38; }
  .book { font-family: var(--serif); font-size: 21px; font-weight: 600; }
  .content p, .review-band p { margin-top: 6px; color: var(--ink-2); font-size: 14px; }
  footer { gap: 16px; flex-wrap: wrap; }
  .exam { margin-left: auto; font-size: 13px; font-weight: 600; color: var(--brass-ink); }
  .review-band { gap: 16px; padding-block: 18px; }
  .review-mark { width: 42px; height: 42px; border-radius: 13px; display: grid; place-items: center; color: var(--green-700); background: var(--primary-wash); }
  .review-band p { margin-top: 2px; font-size: 13px; }
  .review-band button { margin-left: auto; }
  .week { padding-block: 19px 24px; }
  .numbers { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 18px; }
  .numbers div { color: var(--ink-2); font-size: 13px; }
  .numbers div + div { padding-left: 14%; border-left: 1px solid var(--rule); }
  strong { display: block; font-size: 25px; color: var(--ink); line-height: 1.3; margin-top: 4px; }
  small { font-size: 13px; color: var(--ink-2); font-weight: 400; }
  @media (max-width: 1050px) {
    .line-card, .week, .review-band { padding: 18px; }
    .today-lines, .today-page { gap: 14px; }
    .book, h3 { font-size: 19px; }
  }
  @media (max-width: 740px) {
    .today-page { padding-block: 16px 24px; }
    .today-lines { grid-template-columns: minmax(0,1fr); }
    .today-head { min-height: 146px; align-items: flex-start; padding: 18px 22px; }
    .air-sky-rail { bottom: 10px; right: 12px; }
    .line-card { min-height: 0; }
    .content { padding-block: 14px; }
    .content :global(svg) { width: 24%; }
    .numbers { grid-template-columns: repeat(2, minmax(0,1fr)); row-gap: 20px; }
    .numbers div:nth-child(3) { padding: 0; border: 0; }
    .review-band { gap: 8px; padding: 16px 14px; }
    .review-band h2 { font-size: 15px; }
    .review-band p { font-size: 12px; }
    .review-mark { display: none; }
    .review-band button { padding-inline: 10px; }
  }
</style>

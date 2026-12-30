<script lang="ts">
  import { importLocalFiles, LOCAL_IMPORT_ACCEPT, describeImportError } from '../components/reader/mobileFileImporter';
  import { localDateStamp, pullTodayDailyPush, todayPushNotificationBody } from '../components/reader/mobileDailyPush';
  import { mobileToast } from '../theme/toast.svelte';
  /**
   * 今天 · 平板级 Bento 模块化学习书桌 × 桌面旧皮肤纯净底色
   * - 背景保持桌面旧皮肤纯净 `#edf3f9` / `#0f1419` + 实景晴空氛围不变；
   * - 组件与板块彻底重新设计，告别纯文字清单：
   *   1. 顶部「晴空舞台」融合问候、伴侣状态、四时辰水银滑块，并与「焦点继续舱」形成视觉主轴；
   *   2. 左主区：
   *      - 焦点行动舱（「接着来」大焦点 + 一键开课/拍板书快捷胶囊）；
   *      - 双联功能模块卡（左：英语背词 SVG 环形进度仪表 + 背词/精听直达；右：在修课程学科卡组 / 听课快捷启动舱）；
   *      - 今日节奏时间轴（`data-metrics="today"`：备考倒计时大天数徽章 + 生词到期 + 未解疑问 + 最近阅读进度条）；
   *   3. 右专注副栏（`data-side-pane="today"`）：
   *      - 书脊风「今日轻读」可视化书架预览卡 + 导入/荐读；
   *      - 「多端伴侣 & 离线缓存」实时状态舱 + 待验证疑问聚焦卡。
   */
  import { onMount } from 'svelte';
  import Icon, { type IconName } from '../../components/Icon.svelte';
  import BlurText from '../../components/motion/BlurText.svelte';
  import SlidingNumber from '../../components/motion/SlidingNumber.svelte';
  import {
    dueCount,
    getAndroidRealtimeSyncState,
    getBookshelfDaily,
    getCompanionConfig,
    getTodayDigest,
    listArticles,
    listExamPlans,
    listInquiries,
    listLocalArticleIds,
    listSpaces,
    type AndroidRealtimeSyncState,
    type ArticleSummary,
    type BookshelfDaily,
    type BookshelfItem,
    type ExamPlan,
    type Inquiry,
    type SpaceCategory,
    type StudySpace,
    type TodayDigest
  } from '../../lib';
  import { androidBridge, type MobileFormFactor } from '../bridge';
  import { createMobileSpring, prefersReducedMotion } from '../theme/motion';

  type SkyMood = 'dawn' | 'day' | 'sunset' | 'night';

  interface Props {
    formFactor: MobileFormFactor;
    active?: boolean;
    skyMood?: SkyMood;
    onSkyMoodChange?: (mood: SkyMood) => void;
    onWordsDueChange?: (count: number) => void;
    onNavigate: (route: string) => void;
    onOpenIce: (context?: { prompt?: string; label?: string }) => void;
  }

  const SKY_OPTIONS: readonly { id: SkyMood; label: string }[] = [
    { id: 'dawn', label: '晨曦' },
    { id: 'day', label: '晴昼' },
    { id: 'sunset', label: '晚霞' },
    { id: 'night', label: '星夜' }
  ];

  const CATEGORY_LABELS: Record<SpaceCategory, string> = {
    general: '通识',
    math: '数学',
    science: '理工',
    language: '语言',
    programming: '编程',
    custom: '自定义'
  };

  let { formFactor, active = true, skyMood, onSkyMoodChange, onWordsDueChange, onNavigate, onOpenIce }: Props = $props();

  const isLandscape = $derived(formFactor === 'tablet-landscape');
  const margin = $derived(formFactor === 'phone' ? '16' : '24');
  const columns = $derived(formFactor === 'phone' ? '1' : '2');

  const AUTO_PUSH_SYNC_KEY = 'lo.mobile.today.push.auto.v1';
  const AUTO_PUSH_SYNC_INTERVAL_MS = 10 * 60 * 1000;

  let digest = $state<TodayDigest | null>(null);
  let pushSyncing = $state(false);
  let due = $state(0);
  let examPlans = $state<ExamPlan[]>([]);
  let daily = $state<BookshelfDaily | null>(null);
  let spaces = $state<StudySpace[]>([]);
  let articles = $state<ArticleSummary[]>([]);
  let cachedIds = $state<Set<string>>(new Set());
  let inquiries = $state<Inquiry[]>([]);
  let syncState = $state<AndroidRealtimeSyncState | null>(null);
  let hasCompanionConfig = $state(false);
  let loading = $state(true);
  let now = $state(new Date());
  let localSkyMood = $state<SkyMood | null>(null);
  let scrollY = $state(0);

  const resolvedSkyMood = $derived<SkyMood>(
    localSkyMood ??
      skyMood ??
      (() => {
        const hour = now.getHours();
        if (hour >= 5 && hour < 9) return 'dawn';
        if (hour >= 17 && hour < 20) return 'sunset';
        if (hour >= 21 || hour < 5) return 'night';
        return 'day';
      })()
  );

  const skyMoodIndex = $derived(
    Math.max(0, SKY_OPTIONS.findIndex((opt) => opt.id === resolvedSkyMood))
  );
  const skyPillSpring = createMobileSpring('bouncy', 1);

  $effect(() => {
    skyPillSpring.target = skyMoodIndex;
  });

  const skyPhotoUrl = $derived.by(() => {
    if (resolvedSkyMood === 'dawn') return '/sky/dawn.webp';
    if (resolvedSkyMood === 'sunset') return '/sky/sunset.webp';
    return '/sky/day.webp';
  });

  const parallaxOffset = $derived(Math.min(28, scrollY * 0.22));
  const parallaxScale = $derived(+(1 + Math.min(0.05, scrollY * 0.00025)).toFixed(4));

  onMount(() => {
    now = new Date();
    syncState = getAndroidRealtimeSyncState();
    hasCompanionConfig = Boolean(getCompanionConfig());
    const scheduleAutoPush = () => {
      if (!daily?.enabled || !hasCompanionConfig) return;
      if (!shouldAutoPullPush()) return;
      stampAutoPullPush();
      void refreshTodayPush(false);
    };
    void load().then(scheduleAutoPush);

    const onVisibility = () => {
      if (!active || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      hasCompanionConfig = Boolean(getCompanionConfig());
      scheduleAutoPush();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    let rafId = 0;
    const onScroll = () => {
      if (!active || rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        scrollY = Math.max(0, Math.min(200, window.scrollY));
      });
    };
    if (typeof window !== 'undefined' && !prefersReducedMotion()) {
      window.addEventListener('scroll', onScroll, { passive: true });
    }
    return () => {
      if (rafId && typeof window !== 'undefined') window.cancelAnimationFrame(rafId);
      if (typeof window !== 'undefined') window.removeEventListener('scroll', onScroll);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  });

  async function load() {
    loading = true;
    const [digestRes, dueRes, examRes, dailyRes, spaceRes, articleRes, cachedRes, inquiryRes] =
      await Promise.allSettled([
        getTodayDigest(),
        dueCount(),
        listExamPlans(),
        getBookshelfDaily(),
        listSpaces(),
        listArticles(),
        listLocalArticleIds(),
        listInquiries()
      ]);
    if (digestRes.status === 'fulfilled') digest = digestRes.value;
    if (dueRes.status === 'fulfilled') {
      due = dueRes.value;
      onWordsDueChange?.(due);
    }
    if (examRes.status === 'fulfilled') examPlans = examRes.value;
    if (dailyRes.status === 'fulfilled') daily = dailyRes.value;
    if (spaceRes.status === 'fulfilled') {
      spaces = spaceRes.value.filter((item) => !item.deletedAt);
    }
    if (articleRes.status === 'fulfilled') {
      articles = articleRes.value.filter((item) => !item.deletedAt);
    }
    if (cachedRes.status === 'fulfilled' && cachedRes.value) {
      cachedIds = cachedRes.value;
    }
    if (inquiryRes.status === 'fulfilled') {
      inquiries = inquiryRes.value.filter((item) => !item.deletedAt);
    }
    loading = false;
  }

  function todayDateStamp(): string {
    return localDateStamp(new Date());
  }

  function shouldAutoPullPush(): boolean {
    try {
      const raw = localStorage.getItem(AUTO_PUSH_SYNC_KEY);
      if (!raw) return true;
      const parsed = JSON.parse(raw) as { date?: string; at?: number };
      if (parsed.date !== todayDateStamp()) return true;
      const at = typeof parsed.at === 'number' ? parsed.at : 0;
      return Date.now() - at > AUTO_PUSH_SYNC_INTERVAL_MS;
    } catch {
      return true;
    }
  }

  function stampAutoPullPush(): void {
    try {
      localStorage.setItem(
        AUTO_PUSH_SYNC_KEY,
        JSON.stringify({ date: todayDateStamp(), at: Date.now() })
      );
    } catch {
      // Storage unavailable: an extra pull attempt is harmless.
    }
  }

  async function refreshTodayPush(manual: boolean): Promise<void> {
    if (pushSyncing) return;
    if (manual) androidBridge.haptic('tap');
    pushSyncing = true;
    try {
      const result = await pullTodayDailyPush({ date: todayDateStamp() });
      if (!result.paired) {
        if (manual) {
          mobileToast.info(
            '今日推送需要电脑伴侣',
            '每日推送由电脑端抓取，配对电脑伴侣后点「刷新」即可同步到本机'
          );
        }
        return;
      }
      if (result.pulled.length > 0) {
        await load();
        if (manual) {
          mobileToast.success('今日推送已同步', `已从电脑拉取今天 ${result.pulled.length} 篇推送`);
        } else {
          void androidBridge.notify(
            '今日推送已更新',
            todayPushNotificationBody(
              result.pulled.length,
              (daily?.items ?? []).map((item) => item.title)
            )
          );
        }
        return;
      }
      if (manual) {
        await load();
        if ((daily?.items.length ?? 0) > 0) {
          mobileToast.info('今日推送已是最新');
        } else {
          mobileToast.info(
            '电脑端今天还没有今日推送',
            '请在电脑端打开「阅读」刷新今日推送，再回来点「刷新」'
          );
        }
      }
    } catch (err) {
      if (manual) {
        mobileToast.warning(
          '暂未同步到今日推送',
          err instanceof Error && err.message ? err.message : '请确认电脑伴侣在线后重试'
        );
      }
    } finally {
      pushSyncing = false;
    }
  }

  function pickSkyMood(next: SkyMood) {
    if (next === resolvedSkyMood) return;
    androidBridge.haptic('selection');
    localSkyMood = next;
    onSkyMoodChange?.(next);
  }

  const greeting = $derived.by(() => {
    const hour = now.getHours();
    if (hour < 5) return '夜深了';
    if (hour < 11) return '早上好';
    if (hour < 14) return '中午好';
    if (hour < 18) return '下午好';
    return '晚上好';
  });

  const dateLabel = $derived.by(() => {
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `${now.getMonth() + 1}月${now.getDate()}日 · ${weekdays[now.getDay()]}`;
  });

  const companionOnline = $derived(
    Boolean(
      syncState &&
        syncState.enabled &&
        syncState.status !== 'offline' &&
        syncState.status !== 'error' &&
        (syncState.running || syncState.lastSyncAt !== null || hasCompanionConfig)
    )
  );

  const pendingCount = $derived(syncState?.pendingChanges ?? 0);

  const companionLabel = $derived(
    companionOnline
      ? pendingCount > 0
        ? `伴侣在线 · ${pendingCount}`
        : '伴侣在线'
      : hasCompanionConfig
        ? '伴侣离线'
        : '连接电脑'
  );

  function parseExamDate(date: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!match) return null;
    const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const upcomingExam = $derived.by(() => {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const candidates = examPlans
      .filter((plan) => !plan.deletedAt)
      .map((plan) => {
        const date = parseExamDate(plan.date);
        if (!date) return null;
        const daysLeft = Math.ceil((date.getTime() - today.getTime()) / 86_400_000);
        return { plan, daysLeft };
      })
      .filter((item): item is { plan: ExamPlan; daysLeft: number } => item !== null && item.daysLeft >= 0)
      .sort((a, b) => a.daysLeft - b.daysLeft);
    return candidates[0] ?? null;
  });

  const activeCourses = $derived(
    spaces
      .slice()
      .sort(
        (a, b) =>
          Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)) ||
          (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
      )
      .slice(0, 3)
  );

  const recentArticles = $derived(
    articles
      .slice()
      .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt ?? 0) - (a.lastOpenedAt ?? a.updatedAt ?? 0))
      .slice(0, 3)
  );

  const openInquiries = $derived(
    inquiries
      .filter((item) => item.status === 'open')
      .slice()
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  );

  const primaryRecentArticle = $derived(recentArticles[0] ?? null);
  const primaryCourse = $derived(activeCourses[0] ?? null);
  const hasResumeLocation = $derived(Boolean(digest?.resume?.location?.label));

  const resumeBadge = $derived(
    hasResumeLocation
      ? '接着学'
      : upcomingExam
        ? '备考冲刺'
        : due > 0
          ? '今日背词'
          : primaryRecentArticle
            ? '继续阅读'
            : primaryCourse
              ? '在学课程'
              : '学习书桌'
  );

  const resumeTitle = $derived(
    digest?.resume?.location?.label ||
      (upcomingExam
        ? `${upcomingExam.plan.title} 还有 ${upcomingExam.daysLeft} 天`
        : due > 0
          ? `今日到期 ${due} 个英语生词`
          : primaryRecentArticle
            ? primaryRecentArticle.title
            : primaryCourse
              ? primaryCourse.name
              : '选一件事，慢慢进入状态')
  );

  const resumeActionLabel = $derived(
    hasResumeLocation
      ? '继续学习'
      : upcomingExam
        ? '冲刺备考'
        : due > 0
          ? '去背单词'
          : primaryRecentArticle
            ? '继续阅读'
            : primaryCourse
              ? '查看课程'
              : '打开书架'
  );

  const resumeRoute = $derived(
    digest?.resume?.location?.route ||
      (upcomingExam
        ? `exam/${upcomingExam.plan.id}`
        : due > 0
          ? 'english'
          : primaryRecentArticle
            ? `read/${primaryRecentArticle.id}`
            : primaryCourse
              ? `lesson/${primaryCourse.id}`
              : 'reading')
  );

  const isDeskEmpty = $derived(
    !hasResumeLocation && !upcomingExam && due <= 0 && !primaryRecentArticle && !primaryCourse
  );

  const resumeActionIcon = $derived<IconName>(
    hasResumeLocation
      ? 'play'
      : upcomingExam
        ? 'exam'
        : due > 0
          ? 'words'
          : primaryRecentArticle
            ? 'library'
            : primaryCourse
              ? 'lesson'
              : 'library'
  );

  const secondaryArticle = $derived(
    primaryRecentArticle && resumeRoute !== 'read/' + primaryRecentArticle.id ? primaryRecentArticle : null
  );

  const greetingSub = $derived(
    digest?.suggestion?.text ||
      (now.getHours() < 5
        ? '把想问的问题留下，明天再慢慢想。'
        : '今天想从哪一段开始读？')
  );

  const dailyItems = $derived<BookshelfItem[]>(daily?.items ?? []);

  let picker: HTMLInputElement;
  let importing = $state(false);
  let progress = $state('');

  async function handleImport(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (importing || !files.length) return;
    importing = true;
    progress = '导入中…';
    try {
      const { imported, failed } = await importLocalFiles(files, {
        onProgress({ index, total }) {
          if (total > 1) progress = '导入 ' + (index + 1) + '/' + total;
        }
      });
      if (!imported.length) {
        mobileToast.error('导入失败', failed[0]?.message ?? '请选择支持的文件');
        return;
      }
      if (failed.length) {
        mobileToast.warning('已导入 ' + imported.length + ' 份，失败 ' + failed.length + ' 份',
          failed[0].fileName + ' · ' + failed[0].message);
      } else if (imported.length > 1 || !input.isConnected) {
        mobileToast.success('已导入 ' + imported.length + ' 份资料', '可在书架查看');
      }
      if (input.isConnected) go('read/' + imported[0].id, 'tap');
    } catch (err) {
      mobileToast.error('导入失败', describeImportError(err));
    } finally {
      importing = false;
    }
  }

  function go(route: string, haptic: 'selection' | 'tap' | 'press' = 'selection') {
    androidBridge.haptic(haptic);
    onNavigate(route);
  }

  function openResume() {
    go(resumeRoute, 'tap');
  }

  function openPush(item: BookshelfItem) {
    go(`read/${item.articleId}`, 'tap');
  }

  function askIce(prompt?: string) {
    androidBridge.haptic('tap');
    onOpenIce({
      prompt: prompt ?? '帮我挑一篇适合今天轻读的英文短文，或者规划今天的学习重点',
      label: '今天'
    });
  }

  function formatDuration(minutes: number): string {
    if (!Number.isFinite(minutes) || minutes <= 0) return '1 分钟';
    return `${Math.max(1, Math.round(minutes))} 分钟`;
  }

  function formatProgress(progress: number | undefined): string {
    if (typeof progress !== 'number' || !Number.isFinite(progress) || progress <= 0) return '0%';
    return `${Math.min(100, Math.round(progress * 100))}%`;
  }

  function progressRatio(progress: number | undefined): number {
    if (typeof progress !== 'number' || !Number.isFinite(progress)) return 0;
    return Math.min(1, Math.max(0, progress));
  }

  function formatExamDays(dateStr: string | null | undefined): string {
    if (!dateStr) return '随时开课';
    const parsed = parseExamDate(dateStr);
    if (!parsed) return dateStr;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.ceil((parsed.getTime() - today.getTime()) / 86_400_000);
    if (diff < 0) return '已结课';
    if (diff === 0) return '今天考试';
    return `距考试 ${diff} 天`;
  }

  function articleIcon(item: ArticleSummary): IconName {
    if (item.kind === 'image') return 'image';
    if (item.sourceType === 'slides' || item.kind === 'pptx') return 'columns';
    if (item.kind === 'web' || item.kind === 'html') return 'compass';
    return 'note';
  }
</script>

{#snippet sideReadingCockpit()}
  <!-- 右副栏模块 1：「今日轻读」 -->
  <section class="m-bento-card m-reading-module m-stagger-in" style:--m-stagger={2} aria-label="今日轻读">
    <div class="m-bento-head">
      <div class="m-bento-title-wrap">
        <h2 class="m-bento-title">今日轻读</h2>
      </div>
      <div class="m-reading-module-actions">
        <button
          type="button"
          class="m-text-pill m-pressable"
          data-action="refresh-daily-push"
          disabled={pushSyncing}
          onclick={() => void refreshTodayPush(true)}
        >
          {pushSyncing ? '同步中…' : '刷新'}
        </button>
        <button type="button" class="m-text-pill m-pressable" onclick={() => go('reading')}>
          书架{articles.length > 0 ? ` (${articles.length})` : ''}
        </button>
      </div>
    </div>

    {#if dailyItems.length > 0}
      <div class="m-push-grid" data-push-grid="true" data-columns={columns}>
        {#each dailyItems as item (item.articleId)}
          <button
            type="button"
            class="m-book-row m-pressable"
            onclick={() => openPush(item)}
          >
            <span class="m-book-body">
              <span class="m-book-title">{item.title}</span>
              <span class="m-book-meta">
                <span>{item.source || '每日英文'}</span>
                <span>{formatDuration(item.minutes)}</span>
              </span>
            </span>
            <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
          </button>
        {/each}
      </div>
    {:else if recentArticles.length > 0}
      <div class="m-recent-shelf">
        {#each recentArticles.slice(0, 2) as art (art.id)}
          {@const cached = cachedIds.has(art.id)}
          <button
            type="button"
            class="m-book-row m-pressable"
            onclick={() => go(`read/${art.id}`, 'tap')}
          >
            <span class="m-book-body">
              <span class="m-book-title">{art.title}</span>
              <span class="m-book-meta">
                <span class:is-cached={cached}>{cached ? '本机离线' : '云端原件'}</span>
                {#if progressRatio(art.progress) > 0}
                  <span>已读 {formatProgress(art.progress)}</span>
                {/if}
              </span>
            </span>
            <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
          </button>
        {/each}
      </div>
    {:else}
      <p class="m-empty-quiet" data-empty="daily-push">
        {loading ? '正在读取资料…' : '导入本机 PDF / 课件，或让 Ice 挑一篇英文短文；配对电脑伴侣后可点上方「刷新」同步今日推送。'}
      </p>
    {/if}

    <input hidden type="file" bind:this={picker} accept={LOCAL_IMPORT_ACCEPT} multiple onchange={handleImport} />
    <div class="m-bento-foot-actions">
      <button type="button" class="m-pill-btn is-tinted m-pressable" disabled={importing}
        data-action="import-local" onclick={() => picker.click()}>
        {importing ? progress : '导入资料'}
      </button>
      <button type="button" class="m-pill-btn m-pressable" onclick={() => askIce()}>问 Ice</button>
    </div>
  </section>

  <!-- 右副栏模块 2：待验证问题（无重复伴侣入口） -->
  {#if openInquiries.length > 0}
    <section class="m-bento-card m-companion-module m-stagger-in" style:--m-stagger={3} aria-label="待验证的问题">
      <div class="m-bento-head">
        <div class="m-bento-title-wrap">
          <h2 class="m-bento-title">待验证的问题</h2>
        </div>
        <span class="m-course-chip-meta">{openInquiries.length} 条</span>
      </div>

      <button type="button" class="m-inquiry-callout m-pressable" onclick={() => go('footprints', 'tap')}>
        <span class="m-inquiry-bar" aria-hidden="true"></span>
        <span class="m-inquiry-copy">
          <span class="m-inquiry-text">{openInquiries[0].text}</span>
          <span class="m-course-chip-meta">去足迹查看</span>
        </span>
        <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
      </button>
    </section>
  {:else if isLandscape}
    <section class="m-bento-card m-companion-module m-stagger-in" style:--m-stagger={3} aria-label="学习足迹">
      <button type="button" class="m-practice-row m-pressable" onclick={() => go('footprints', 'tap')}>
        <span class="m-course-chip-copy">
          <span class="m-course-chip-name">学习足迹</span>
          <span class="m-course-chip-meta">暂无待验证问题，回顾历史提问与笔记</span>
        </span>
        <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
      </button>
    </section>
  {/if}
{/snippet}

<div
  class="m-view m-today m-page"
  data-view="today"
  data-form-factor={formFactor}
  data-margin={margin}
  data-columns={columns}
  data-has-side-pane={isLandscape ? 'true' : 'false'}
>
  <div class="m-today-wrap">
    <!-- 标志性「晴空穹顶」：背景不变，保留四时云海摄影 + 视差 + 水银滑块 -->
    <header class="m-sky-window m-stagger-in" style:--m-stagger={0} data-mood={resolvedSkyMood}>
      <div class="m-sky-base" aria-hidden="true"></div>
      <div
        class="m-sky-img"
        aria-hidden="true"
        style:background-image={`url('${skyPhotoUrl}')`}
        style:transform={`translate3d(0, ${parallaxOffset}px, 0) scale(${parallaxScale})`}
      ></div>
      <div class="m-sky-scrim" aria-hidden="true"></div>

      <div class="m-sky-top-row">
        <p class="m-sky-date">
          <Icon name="calendar" size={14} />
          <span>{dateLabel}</span>
        </p>

        {#if !isLandscape}
          <button
            type="button"
            class="m-companion-pill m-pressable"
            class:is-online={companionOnline}
            class:has-pending={pendingCount > 0}
            data-action="companion-pill"
            aria-label="电脑伴侣与同步"
            onclick={() => go('sync')}
          >
            <span class="m-status-dot" aria-hidden="true"></span>
            <span>{companionLabel}</span>
          </button>
        {/if}
      </div>

      <div class="m-sky-main">
        <h1 class="m-sky-title">{greeting}</h1>
        <p class="m-sky-sub">
          <BlurText text={greetingSub} label={greetingSub} />
        </p>
      </div>

      <div class="m-sky-rail" role="group" aria-label="主页天空时辰切换">
        <span
          class="m-sky-thumb"
          aria-hidden="true"
          style:transform={`translate3d(${skyPillSpring.current * 30}px, 0, 0)`}
        ></span>
        {#each SKY_OPTIONS as opt (opt.id)}
          <button
            type="button"
            class="m-sky-mood-btn m-pressable"
            class:is-active={resolvedSkyMood === opt.id}
            title={`切换天空：${opt.label}`}
            aria-label={`切换天空：${opt.label}`}
            aria-pressed={resolvedSkyMood === opt.id}
            onclick={() => pickSkyMood(opt.id)}
          >
            {#if opt.id === 'dawn'}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3v3M5.6 9.6l2.1 2.1M18.4 9.6l-2.1 2.1M3 18h18M7 18a5 5 0 0 1 10 0" />
              </svg>
            {:else if opt.id === 'day'}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            {:else if opt.id === 'sunset'}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 10V4M4.93 10.93l1.41 1.41M17.66 12.34l1.41-1.41M2 18h20M16 18a4 4 0 0 0-8 0M6 21h12" />
              </svg>
            {:else}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            {/if}
          </button>
        {/each}
      </div>
    </header>

    <!-- 平板级 Bento 模块网格：左工作主区 + 右轻读/协同专注栏 -->
    <div class="m-today-grid">
      <div class="m-today-main">
        <!-- 主模块 1：「接着来」焦点行动舱（整块可点击大焦点 + 行动胶囊 + 节奏快捷条） -->
        <section class="m-bento-card m-focus-pod m-stagger-in" class:is-empty={isDeskEmpty} style:--m-stagger={1} aria-label="接着来">
          <button
            type="button"
            class="m-focus-pod-top m-pressable"
            data-action="resume"
            onclick={openResume}
          >
            {#if isDeskEmpty}
              <span class="m-focus-emblem" aria-hidden="true">
                <img src="./ice/academy.webp" alt="" draggable="false" />
              </span>
            {/if}
            <span class="m-focus-copy">
              <span class="m-focus-kicker">
                <span class="m-focus-kicker-dot" aria-hidden="true"></span>
                <span>{resumeBadge}</span>
              </span>
              <span class="m-focus-title">{resumeTitle}</span>
            </span>

            <span class="m-focus-cta">
              <Icon name={resumeActionIcon} size={18} />
              <span>{resumeActionLabel}</span>
            </span>
          </button>

          <!-- 今日学习节奏条（仅在存在非重复信号时展示） -->
          {#if (upcomingExam && hasResumeLocation) || secondaryArticle}
            <div class="m-rhythm-strip" data-metrics="today">
              {#if upcomingExam && hasResumeLocation}
                <button
                  type="button"
                  class="m-rhythm-pill is-exam m-pressable"
                  data-metric="exam-countdown"
                  onclick={() => go(`exam/${upcomingExam.plan.id}`, 'tap')}
                >
                  <span class="m-rhythm-num"><SlidingNumber value={upcomingExam.daysLeft} /> 天</span>
                  <span class="m-rhythm-text">{upcomingExam.plan.title}</span>
                </button>
              {/if}

              {#if secondaryArticle}
                <button
                  type="button"
                  class="m-rhythm-pill m-pressable"
                  onclick={() => go(`read/${secondaryArticle.id}`, 'tap')}
                >
                  <Icon name={articleIcon(secondaryArticle)} size={16} />
                  <span class="m-rhythm-text">{secondaryArticle.title}</span>
                </button>
              {/if}
            </div>
          {:else}
            <div class="m-rhythm-strip is-empty" data-metrics="today"></div>
          {/if}
        </section>

        <!-- 主模块 2：双联可视化功能模块（左：英语练习 / 右：课堂工作台 & 在修课程） -->
        <div class="m-bento-pair m-stagger-in" style:--m-stagger={2}>
          <!-- 左：背词与精听 -->
          <section class="m-bento-card m-vocab-widget" aria-label="今日英语">
            <div class="m-bento-head">
              <div class="m-bento-title-wrap">
                <h2 class="m-bento-title">英语练习</h2>
              </div>

            </div>

            <div class="m-course-stack">
              <button type="button" class="m-practice-row m-pressable" data-metric="due-words" onclick={() => go('english', 'tap')}>
                <span class="m-course-chip-copy">
                  <span class="m-course-chip-name">{due > 0 ? '复习生词' : '学习新词'}</span>
                  <span class="m-course-chip-meta">
                    {#if loading}读取词书…{:else if due > 0}<SlidingNumber value={due} /> 词待复习{:else}暂无到期词{/if}
                  </span>
                </span>
                <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
              </button>
              <button type="button" class="m-practice-row m-pressable" onclick={() => go('english/listen', 'tap')}>
                <span class="m-course-chip-copy">
                  <span class="m-course-chip-name">双语精听</span>
                  <span class="m-course-chip-meta">逐句听读与跟读</span>
                </span>
                <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
              </button>
            </div>
          </section>

          <!-- 右：在修课程 / 平板课堂快启舱 -->
          <section class="m-bento-card m-course-widget" aria-label="课程与听课">
            <div class="m-bento-head">
              <div class="m-bento-title-wrap">
                <h2 class="m-bento-title">在学课程</h2>
              </div>
              <button type="button" class="m-text-pill m-pressable" onclick={() => go('courses')}>
                {spaces.length > 0 ? `全部 ${spaces.length} 门` : '管理'}
              </button>
            </div>

            {#if activeCourses.length > 0}
              <div class="m-course-stack">
                {#each activeCourses as course (course.id)}
                  <button
                    type="button"
                    class="m-course-chip-row m-pressable"
                    data-metric={course.id === primaryCourse?.id ? "quick-class" : undefined}
                    onclick={() => go(`lesson/${course.id}`, 'tap')}
                  >
                    <span class="m-course-chip-copy">
                      <span class="m-course-chip-name">{course.name}</span>
                      <span class="m-course-chip-meta">
                        {CATEGORY_LABELS[course.category] ?? course.category} · {formatExamDays(course.examDate)}
                      </span>
                    </span>
                    <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
                  </button>
                {/each}
              </div>
            {:else}
              <div class="m-course-stack">
                <button
                  type="button"
                  class="m-course-chip-row m-pressable"
                  onclick={() => go('sync', 'tap')}
                >
                  <span class="m-course-chip-copy">
                    <span class="m-course-chip-name">同步电脑端课程</span>
                    <span class="m-course-chip-meta">连上电脑伴侣后自动拉取</span>
                  </span>
                  <span class="m-card-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
                </button>
              </div>
            {/if}
          </section>
        </div>
      </div>

      {#if isLandscape}
        <aside class="m-today-side" data-side-pane="today" aria-label="今日轻读与协同">
          {@render sideReadingCockpit()}
        </aside>
      {:else}
        {@render sideReadingCockpit()}
      {/if}
    </div>
  </div>
</div>

<style>
  .m-today {
    padding-top: var(--m-space-2);
    overflow-x: clip;
  }

  .m-today-wrap {
    max-width: 1200px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding-bottom: var(--m-space-4);
  }

  .m-today[data-form-factor='tablet-landscape'] .m-today-wrap {
    padding-bottom: 80px;
  }

  /* 标志性「晴空穹顶」：背景不变 + 视差呼吸 + 弹簧水银滑块 */
  .m-sky-window {
    position: relative;
    overflow: hidden;
    border-radius: 28px;
    min-height: 152px;
    padding: 16px 24px;
    color: #ffffff;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    background: #1a54a6;
    border: 1px solid rgba(255, 255, 255, 0.36);
    box-shadow:
      inset 0 1.5px 0 rgba(255, 255, 255, 0.45),
      0 18px 40px -16px rgba(19, 57, 106, 0.32),
      0 4px 12px -4px rgba(19, 57, 106, 0.14);
  }

  .m-today[data-form-factor='tablet-landscape'] .m-sky-window {
    min-height: 160px;
    padding: 16px 24px;
  }

  .m-sky-base {
    position: absolute;
    inset: 0;
    z-index: 0;
    background: linear-gradient(180deg, #0b5ed7 0%, #1c82f2 46%, #52b8f7 86%, #7fd1fb 100%);
  }

  .m-sky-window[data-mood='dawn'] .m-sky-base {
    background: linear-gradient(180deg, #27447d 0%, #5b78b5 42%, #b5a7c8 76%, #f1ccb8 100%);
  }

  .m-sky-window[data-mood='sunset'] .m-sky-base {
    background: linear-gradient(180deg, #1a2d5e 0%, #485492 38%, #ab6d88 70%, #e8966b 100%);
  }

  .m-sky-window[data-mood='night'] .m-sky-base {
    background: linear-gradient(180deg, #07142b 0%, #0e2852 46%, #183e75 80%, #24528e 100%);
  }

  .m-sky-img {
    position: absolute;
    inset: -16px 0;
    z-index: 0;
    background-size: cover;
    background-position: center 24%;
    background-repeat: no-repeat;
    opacity: 0.96;
    will-change: transform;
    transition: opacity 320ms ease;
  }

  .m-sky-window[data-mood='dawn'] .m-sky-img,
  .m-sky-window[data-mood='sunset'] .m-sky-img {
    background-position: center 60%;
  }

  .m-sky-window[data-mood='night'] .m-sky-img {
    opacity: 0.42;
    filter: saturate(0.75) brightness(0.34) contrast(1.15);
  }

  .m-sky-scrim {
    position: absolute;
    inset: 0;
    z-index: 1;
    pointer-events: none;
    background:
      linear-gradient(100deg, rgba(8, 37, 80, 0.72) 0%, rgba(19, 57, 106, 0.22) 64%, rgba(19, 57, 106, 0.04) 100%);
  }

  .m-sky-top-row {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-sky-date {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 0 8px;
    border-radius: 999px;
    background: rgba(11, 34, 72, 0.28);
    border: 1px solid rgba(255, 255, 255, 0.24);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28);
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: rgba(255, 255, 255, 0.96);
  }

  .m-companion-pill {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 29px;
    padding: 0 8px;
    border-radius: var(--m-radius-pill);
    border: 1px solid rgba(255, 255, 255, 0.34);
    background: rgba(11, 34, 72, 0.36);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.32);
    color: #ffffff;
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-status-dot {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.55);
  }

  .m-companion-pill.is-online .m-status-dot {
    background: #86efac;
  }

  .m-companion-pill.has-pending .m-status-dot {
    background: #fcd34d;
  }

  .m-sky-main {
    position: relative;
    z-index: 2;
    padding-right: 136px;
  }

  .m-today[data-form-factor='phone'] .m-sky-main {
    padding-right: 0;
    padding-bottom: 32px;
  }

  .m-sky-title {
    margin: 0;
    font-size: var(--m-type-hero);
    font-weight: 600;
    letter-spacing: -0.028em;
    line-height: 1.18;
    color: #ffffff;
    text-shadow: 0 2px 14px rgba(8, 34, 78, 0.28);
  }

  .m-sky-sub {
    margin: 8px 0 0;
    font-family: var(--m-font-talk);
    font-size: var(--m-type-meta);
    line-height: 1.5;
    color: rgba(255, 255, 255, 0.92);
  }

  .m-sky-rail {
    position: absolute;
    right: 16px;
    bottom: 14px;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: rgba(11, 34, 72, 0.46);
    border: 1px solid rgba(255, 255, 255, 0.3);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.26);
  }

  .m-sky-thumb {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 2px 8px rgba(8, 34, 78, 0.24);
    pointer-events: none;
    z-index: 0;
  }

  .m-sky-mood-btn {
    position: relative;
    z-index: 1;
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: rgba(255, 255, 255, 0.84);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: color 200ms ease;
  }

  .m-sky-mood-btn.is-active {
    color: #13396a;
  }

  /* Bento 网格结构 */
  .m-today-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    align-items: start;
  }

  .m-today[data-form-factor='tablet-landscape'] .m-today-grid {
    grid-template-columns: minmax(0, 1fr) var(--m-side-pane);
    gap: 16px;
  }

  .m-today-main,
  .m-today-side {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  /* 通用琉璃 Bento 模块卡 */
  .m-bento-card {
    padding: var(--card-inset);
    border-radius: var(--m-radius-md);
    background: var(--m-crystal-bg);
    border: var(--m-hairline) solid var(--m-crystal-border);
    box-shadow: var(--m-card-shadow);
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    min-width: 0;
  }

  .m-bento-head {
    min-height: 48px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-bento-title-wrap {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .m-bento-title {
    margin: 0;
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .m-text-pill {
    flex-shrink: 0;
    padding: 0 8px;
    min-height: 48px;
    border: none;
    background: transparent;
    color: var(--m-primary);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-text-pill:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .m-reading-module-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  /* 主焦点行动舱 */
  .m-focus-pod {
    position: relative;
    overflow: hidden;
    padding: 18px 24px;
    border-color: color-mix(in srgb, var(--m-accent) 12%, var(--m-crystal-border));
    background:
      radial-gradient(110% 130% at 92% -20%, rgba(43, 127, 255, 0.14) 0%, rgba(43, 127, 255, 0) 56%),
      radial-gradient(80% 90% at 0% 110%, rgba(125, 211, 252, 0.16) 0%, rgba(125, 211, 252, 0) 58%),
      linear-gradient(152deg, #ffffff 0%, #f3f9ff 56%, #e7f2ff 100%);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.94),
      0 18px 40px -28px rgba(19, 57, 106, 0.42),
      var(--m-card-shadow);
  }

  .m-focus-pod.is-empty {
    padding: 22px 24px;
  }

  :global(html[data-theme='dark']) .m-focus-pod {
    border-color: var(--m-crystal-border);
    background:
      radial-gradient(110% 130% at 92% -20%, rgba(125, 211, 252, 0.10) 0%, rgba(125, 211, 252, 0) 56%),
      var(--m-sky-panel);
    box-shadow: var(--m-card-shadow);
  }

  .m-today[data-form-factor='phone'] .m-focus-pod {
    padding: 18px 20px;
  }

  .m-today[data-form-factor='phone'] .m-focus-pod.is-empty {
    padding: 24px 20px 22px;
  }

  .m-focus-pod-top {
    width: 100%;
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
    color: inherit;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .m-today[data-form-factor='phone'] .m-focus-pod-top {
    flex-direction: column;
    align-items: stretch;
    gap: 14px;
  }

  /* 手机端空态与阅读、课程空卡片同构：居中徽章 + 眉标 + 标题 + 单主行动 */
  .m-today[data-form-factor='phone'] .m-focus-pod.is-empty .m-focus-pod-top {
    align-items: center;
    gap: 12px;
    text-align: center;
  }

  .m-focus-emblem {
    flex: none;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    overflow: hidden;
    display: grid;
    place-items: center;
    align-self: flex-start;
    background:
      radial-gradient(circle at 32% 24%, rgba(255, 255, 255, 0.98) 0%, rgba(244, 250, 255, 0.94) 46%, var(--m-accent-wash) 100%);
    border: var(--m-hairline) solid color-mix(in srgb, var(--m-accent) 16%, var(--m-crystal-border));
    box-shadow:
      0 0 0 5px rgba(255, 255, 255, 0.62),
      0 0 0 9px color-mix(in srgb, var(--m-accent) 7%, transparent),
      0 12px 24px -14px rgba(19, 57, 106, 0.42);
  }

  :global(html[data-theme='dark']) .m-focus-emblem {
    background: radial-gradient(circle at 32% 24%, rgba(52, 72, 96, 0.96) 0%, var(--m-accent-wash) 72%);
    box-shadow:
      0 0 0 5px rgba(22, 27, 34, 0.72),
      0 0 0 9px rgba(125, 211, 252, 0.06),
      0 12px 24px -14px rgba(0, 0, 0, 0.6);
  }

  .m-focus-emblem img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
  }

  .m-focus-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-focus-kicker {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 7px;
    padding: 4px 10px 4px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--m-accent-wash) 86%, transparent);
    border: var(--m-hairline) solid color-mix(in srgb, var(--m-accent) 14%, transparent);
    font-size: var(--m-type-meta);
    font-weight: 600;
    line-height: 1.25;
    color: var(--m-primary);
  }

  .m-focus-kicker-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--m-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--m-accent) 18%, transparent);
  }

  .m-focus-title {
    margin: 0;
    font-size: var(--m-type-title);
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.28;
    color: var(--m-ink);
  }

  .m-focus-pod.is-empty .m-focus-title {
    font-size: var(--m-type-section);
    max-width: 16em;
    text-wrap: balance;
  }

  .m-today[data-form-factor='phone'] .m-focus-pod.is-empty .m-focus-emblem {
    width: 76px;
    height: 76px;
    align-self: center;
  }

  .m-today[data-form-factor='phone'] .m-focus-pod.is-empty .m-focus-copy {
    flex: none;
    align-items: center;
    gap: 6px;
  }

  .m-today[data-form-factor='phone'] .m-focus-pod.is-empty .m-focus-kicker {
    align-self: center;
  }

  .m-today[data-form-factor='phone'] .m-focus-pod.is-empty .m-focus-cta {
    width: 100%;
    max-width: 248px;
    margin-top: 8px;
  }

  .m-today[data-form-factor='tablet-landscape'] .m-focus-pod.is-empty {
    padding: 20px 24px;
  }

  .m-today[data-form-factor='tablet-landscape'] .m-focus-pod.is-empty .m-focus-pod-top {
    gap: 12px;
  }

  .m-today[data-form-factor='tablet-landscape'] .m-focus-emblem {
    width: 52px;
    height: 52px;
  }

  .m-today[data-form-factor='tablet-landscape'] .m-focus-pod.is-empty .m-focus-title {
    font-size: var(--m-type-body);
  }

  .m-focus-cta {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    flex-shrink: 0;
    min-height: 50px;
    padding: 0 22px;
    border-radius: var(--m-radius-pill);
    background: var(--m-btn-primary-bg);
    color: var(--m-primary-fg);
    font-size: var(--m-type-body);
    font-weight: 600;
    letter-spacing: 0.015em;
    line-height: 1;
    box-shadow: var(--m-btn-primary-shadow);
  }

  .m-today[data-form-factor='tablet-landscape'] .m-focus-cta {
    padding: 0 18px;
  }

  .m-focus-cta :global(svg) {
    flex-shrink: 0;
  }

  /* 节奏横向快捷胶囊条（替代老套纯文字列表） */
  .m-rhythm-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 0;
  }

  .m-rhythm-strip.is-empty {
    display: none;
  }

  .m-rhythm-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    max-width: 100%;
    padding: 0 8px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-rhythm-pill:not(.is-exam) { flex: 1 1 144px; min-width: 0; }

  .m-rhythm-pill.is-exam {
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-rhythm-pill :global(svg) { flex-shrink: 0; }

  .m-rhythm-num {
    font-weight: 600;
  }

  .m-rhythm-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(html[data-theme='dark']) .m-rhythm-pill {
    background: rgba(34, 46, 62, 0.82);
    color: var(--m-ink-2);
  }

  /* 双联功能模块卡（平板横屏左右并排，手机单列） */
  .m-bento-pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 16px;
    align-items: stretch;
  }

  .m-today[data-form-factor='phone'] .m-bento-pair {
    grid-template-columns: minmax(0, 1fr);
  }

  .m-course-stack {
    display: grid;
    gap: 8px;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
  }

  .m-practice-row,
  .m-course-chip-row {
    padding: 8px 0;
    border: 0;
    background: transparent;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    text-align: left;
    cursor: pointer;
  }

  .m-practice-row + .m-practice-row,
  .m-course-chip-row + .m-course-chip-row {
    border-top: var(--m-hairline) solid var(--m-rule);
  }

  .m-course-chip-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .m-course-chip-name {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-course-chip-meta {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-card-chevron {
    display: flex;
    color: var(--m-ink-3);
    transform: rotate(-90deg);
  }

  .m-bento-foot-actions {
    display: flex;
    gap: 8px;
    margin-top: auto;
  }

  .m-pill-btn {
    flex: 1;
    min-height: 48px;
    padding: 0 8px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--m-primary);
    font-size: var(--m-type-body);
    font-weight: 500;
    cursor: pointer;
  }

  .m-pill-btn.is-tinted { background: var(--m-accent-wash); }

  /* 今日轻读清爽列表行 */
  .m-push-grid,
  .m-recent-shelf {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }

  .m-today[data-form-factor='tablet-portrait'] .m-push-grid[data-columns='2'] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .m-push-grid > :only-child {
    grid-column: 1 / -1;
  }

  .m-book-row {
    width: 100%;
    min-height: 48px;
    padding: 8px 0;
    border: 0;
    background: transparent;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    color: inherit;
    cursor: pointer;
  }

  .m-book-row + .m-book-row {
    border-top: var(--m-hairline) solid var(--m-rule);
  }

  .m-book-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .m-book-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    line-height: 1.38;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .m-book-meta {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-book-meta .is-cached {
    color: var(--m-success);
    font-weight: 500;
  }

  .m-empty-quiet {
    margin: 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    line-height: 1.55;
  }

  /* 待验证问题条 */
  .m-inquiry-callout {
    width: 100%;
    min-height: 48px;
    padding: 8px 0;
    border: 0;
    background: transparent;
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
    color: inherit;
    cursor: pointer;
  }

  .m-inquiry-bar {
    width: 3px;
    height: 28px;
    border-radius: 99px;
    background: var(--m-warning);
    flex-shrink: 0;
  }

  .m-inquiry-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .m-inquiry-text {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-today[data-form-factor='tablet-landscape'] .m-bento-card {
    background: var(--m-surface);
    box-shadow: none;
    border: none;
    padding: 24px;
    gap: 16px;
  }

  .m-today[data-form-factor='tablet-landscape'] :is(.m-text-pill, .m-rhythm-pill:not(.is-exam)) {
    background: transparent;
    box-shadow: none;
    border: none;
    padding-inline: 0;
  }

  .m-today[data-form-factor='tablet-landscape'] .m-bento-pair .m-bento-card {
    padding: 16px;
    gap: 8px;
  }
</style>

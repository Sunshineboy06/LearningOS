<script lang="ts">
  import { untrack } from 'svelte';
  import {
    aiConfigured,
    generateWeeklyReport,
    getAnalyticsOverview,
    listExams,
    onExamsChanged,
    onKnowledgeChanged,
    onProvidersChanged,
    onSpacesChanged,
    onStatsChanged,
    type AiFeatureKind,
    type ExtendedAnalyticsOverview,
    type MockExam,
    type WeeklyReport
  } from '../lib';
  import Icon from '../components/Icon.svelte';
  import CountUp from '../components/motion/CountUp.svelte';
  import InView from '../components/motion/InView.svelte';
  import TextShimmer from '../components/motion/TextShimmer.svelte';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';

  interface Props {
    onNavigate?: (hash: string) => void;
    onOpenSpace?: (id: string, tab?: string) => void;
    /**
     * B6: the standalone statistics page is gone. Its parts live elsewhere:
     * - 'growth' → 足迹 › 成长 (trend and accuracy, course mastery, weekly report);
     * - 'ai'     → 设置 › AI › 高级 (AI usage and performance).
     * 'all' keeps the old full page for any caller that still mounts it directly.
     */
    part?: 'all' | 'growth' | 'ai';
  }

  let {
    onNavigate = (hash: string) => { location.hash = hash; },
    onOpenSpace = (id: string, tab?: string) => {
      location.hash = `#/spaces/${encodeURIComponent(id)}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
    },
    part = 'all'
  }: Props = $props();
  let embedded = $derived(part !== 'all');
  let showGrowth = $derived(part !== 'ai');
  let showAi = $derived(part !== 'growth');

  const WINDOWS: Array<{ days: 7 | 30 | 90; label: string }> = [
    { days: 7, label: '近 7 天' },
    { days: 30, label: '近 30 天' },
    { days: 90, label: '近 90 天' }
  ];

  const FEATURE_LABELS: Record<AiFeatureKind, string> = {
    chat: '伴读问答',
    bilingual: '双语对照',
    translate: '划句翻译',
    explain: '语境释义',
    exercise: '阅读练习',
    exam: '模拟考试',
    diagnostic: '能力诊断',
    planner: '学习规划',
    memory: '长期记忆',
    report: '学习周报',
    lesson: '课堂整理',
    insight: '盲区洞察',
    note: '知识整理',
    exam_prep: '备考资料',
    writing: '写译批改',
    speaking: '口语复盘',
    ocr: '图片识字',
    other: '其他任务'
  };

  const USD_TO_CNY = 7.2;

  let windowDays = $state<7 | 30 | 90>(30);
  let overview = $state<ExtendedAnalyticsOverview | null>(null);
  let dailyExamAccuracy = $state<Map<string, { accuracy: number; count: number }>>(new Map());
  let loading = $state(true);
  let errorMsg = $state('');

  // Chart interaction & view toggles
  let barMetric = $state<'activity' | 'words'>('activity');
  let hoverIndex = $state<number | null>(null);
  let aiTab = $state<'model' | 'feature'>('model');

  // Weekly report state
  let reportUseAi = $state(false);
  let reportSpaceId = $state('');
  let reportLoading = $state(false);
  let report = $state<WeeklyReport | null>(null);
  let reportError = $state('');
  let reportFallbackNotice = $state('');
  let reportCopied = $state(false);
  let hasAi = $state(aiConfigured());

  let loadSeq = 0;
  let reportAbort: AbortController | null = null;
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  function toLocalDateKey(ts: number): string {
    const d = new Date(ts);
    const y = String(d.getFullYear()).padStart(4, '0');
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function examAccuracyPct(exam: MockExam): number | null {
    if (exam.status !== 'submitted') return null;
    if (typeof exam.score === 'number' && exam.totalPoints > 0) {
      return Math.min(100, Math.max(0, (exam.score / exam.totalPoints) * 100));
    }
    const graded = exam.items.filter((i) => typeof i.correct === 'boolean');
    if (graded.length === 0) return null;
    const correct = graded.filter((i) => i.correct).length;
    return (correct / graded.length) * 100;
  }

  async function loadAnalytics(days: 7 | 30 | 90) {
    const seq = ++loadSeq;
    loading = true;
    errorMsg = '';
    try {
      const data = await getAnalyticsOverview(days);
      if (seq !== loadSeq) return;
      overview = data;
      hasAi = aiConfigured();

      // Build daily accuracy map from submitted exams across all spaces
      const dateSet = new Set(data.dailySeries.map((d) => d.date));
      const examLists = await Promise.all(
        data.bySpace.map((sp) => listExams(sp.spaceId).catch(() => [] as MockExam[]))
      );
      if (seq !== loadSeq) return;

      const accBuckets = new Map<string, { sum: number; count: number }>();
      for (const exams of examLists) {
        for (const exam of exams) {
          const pct = examAccuracyPct(exam);
          if (pct === null) continue;
          const ts = exam.submittedAt ?? exam.updatedAt;
          const dk = toLocalDateKey(ts);
          if (!dateSet.has(dk)) continue;
          const cur = accBuckets.get(dk) ?? { sum: 0, count: 0 };
          cur.sum += pct;
          cur.count += 1;
          accBuckets.set(dk, cur);
        }
      }
      const nextMap = new Map<string, { accuracy: number; count: number }>();
      for (const [dk, b] of accBuckets.entries()) {
        nextMap.set(dk, { accuracy: Math.round((b.sum / b.count) * 10) / 10, count: b.count });
      }
      dailyExamAccuracy = nextMap;
    } catch (err) {
      if (seq !== loadSeq) return;
      errorMsg = err instanceof Error ? err.message : '加载学情分析数据失败。';
    } finally {
      if (seq === loadSeq) {
        loading = false;
      }
    }
  }

  $effect(() => {
    const days = windowDays;
    hoverIndex = null;
    void untrack(() => loadAnalytics(days));
  });

  $effect(() => {
    const refresh = () => {
      hasAi = aiConfigured();
      void loadAnalytics(windowDays);
    };
    const u1 = onStatsChanged(refresh);
    const u2 = onExamsChanged(refresh);
    const u3 = onKnowledgeChanged(refresh);
    const u4 = onSpacesChanged(refresh);
    const u5 = onProvidersChanged(refresh);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      reportAbort?.abort();
      if (copyTimer) clearTimeout(copyTimer);
    };
  });

  // Derived summary values
  let dueTotal = $derived(overview ? overview.flashcardsDue + overview.wordsDue : 0);
  let unresolvedWrongs = $derived(
    overview ? overview.wrongDistribution.open + overview.wrongDistribution.reviewing : 0
  );

  let sortedSpaces = $derived.by(() => {
    if (!overview) return [];
    return [...overview.bySpace].sort((a, b) => {
      // Weakest / highest unresolved first so learner immediately sees priorities
      if (b.weakPoints.length !== a.weakPoints.length) return b.weakPoints.length - a.weakPoints.length;
      return a.averageMastery - b.averageMastery;
    });
  });

  // Chart geometry (pure SVG dual-axis chart)
  const SVG_W = 760;
  const SVG_H = 250;
  const PAD = { top: 20, right: 48, bottom: 34, left: 52 };
  const PLOT_W = SVG_W - PAD.left - PAD.right;
  const PLOT_H = SVG_H - PAD.top - PAD.bottom;

  let chartPoints = $derived.by(() => {
    if (!overview) return [];
    const series = overview.dailySeries;
    return series.map((pt, idx) => {
      const activityVal = pt.reviewsCompleted + pt.eventsCount;
      const barVal = barMetric === 'words' ? pt.wordsRead : activityVal;
      const accInfo = dailyExamAccuracy.get(pt.date);
      return {
        idx,
        date: pt.date,
        shortDate: pt.date.slice(5),
        wordsRead: pt.wordsRead,
        studyMinutes: pt.studyMinutes,
        reviewsCompleted: pt.reviewsCompleted,
        eventsCount: pt.eventsCount,
        activityVal,
        barVal,
        accuracy: accInfo ? accInfo.accuracy : null,
        examCount: accInfo ? accInfo.count : 0
      };
    });
  });

  let maxBarVal = $derived.by(() => {
    let max = 0;
    for (const p of chartPoints) {
      if (p.barVal > max) max = p.barVal;
    }
    return max > 0 ? max : 10;
  });

  let hasAccuracyPoints = $derived(chartPoints.some((p) => p.accuracy !== null));

  let chartGeometry = $derived.by(() => {
    const n = chartPoints.length;
    if (n === 0) return { bars: [], linePath: '', dots: [], xTicks: [] as Array<{ x: number; label: string }> };

    const slotW = PLOT_W / n;
    const barW = Math.max(2, Math.min(22, slotW * 0.64));
    const bars = chartPoints.map((p, i) => {
      const cx = PAD.left + slotW * i + slotW / 2;
      const h = Math.max(p.barVal > 0 ? 3 : 0, (p.barVal / maxBarVal) * PLOT_H);
      const y = PAD.top + PLOT_H - h;
      const accY = p.accuracy !== null ? PAD.top + PLOT_H - (p.accuracy / 100) * PLOT_H : null;
      return { ...p, cx, x: cx - barW / 2, w: barW, y, h, accY };
    });

    const dots = bars.filter((b): b is typeof b & { accY: number; accuracy: number } => b.accY !== null);
    const linePath = dots
      .map((d, i) => `${i === 0 ? 'M' : 'L'} ${d.cx.toFixed(1)} ${d.accY.toFixed(1)}`)
      .join(' ');

    const step = n <= 7 ? 1 : n <= 30 ? 5 : 14;
    const xTicks: Array<{ x: number; label: string }> = [];
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n - 1 || i % step === 0) {
        xTicks.push({ x: bars[i].cx, label: bars[i].shortDate });
      }
    }

    return { bars, linePath, dots, xTicks };
  });

  let hoveredPoint = $derived(
    hoverIndex !== null && chartPoints[hoverIndex] ? chartPoints[hoverIndex] : null
  );

  // Wrong question bar percentages
  let wrongBar = $derived.by(() => {
    if (!overview || overview.wrongDistribution.total === 0) {
      return { openPct: 0, reviewingPct: 0, masteredPct: 0 };
    }
    const total = overview.wrongDistribution.total;
    return {
      openPct: Math.round((overview.wrongDistribution.open / total) * 1000) / 10,
      reviewingPct: Math.round((overview.wrongDistribution.reviewing / total) * 1000) / 10,
      masteredPct: Math.round((overview.wrongDistribution.mastered / total) * 1000) / 10
    };
  });

  let maxSpaceWrong = $derived.by(() => {
    if (!overview || overview.wrongDistribution.bySpace.length === 0) return 1;
    return Math.max(1, ...overview.wrongDistribution.bySpace.map((s) => s.count));
  });

  function formatUsd(usd: number): string {
    if (usd <= 0) return '$0.00';
    if (usd < 0.01) return `$${usd.toFixed(4)}`;
    return `$${usd.toFixed(3)}`;
  }

  function formatCny(usd: number): string {
    const cny = usd * USD_TO_CNY;
    if (cny <= 0) return '¥0.00';
    if (cny < 0.01) return `¥${cny.toFixed(4)}`;
    return `¥${cny.toFixed(2)}`;
  }

  function formatCompactNumber(val: number): string {
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 10_000) return `${(val / 1_000).toFixed(1)}k`;
    return val.toLocaleString();
  }

  function masteryTone(score: number): 'good' | 'mid' | 'weak' {
    if (score >= 80) return 'good';
    if (score >= 60) return 'mid';
    return 'weak';
  }

  async function handleGenerateReport() {
    if (reportLoading) return;
    reportAbort?.abort();
    const controller = new AbortController();
    reportAbort = controller;

    reportLoading = true;
    reportError = '';
    reportFallbackNotice = '';
    reportCopied = false;

    const requestedAi = reportUseAi;
    const aiReady = aiConfigured();

    try {
      const res = await generateWeeklyReport(windowDays, {
        useAi: requestedAi,
        ...(reportSpaceId ? { spaceId: reportSpaceId } : {}),
        signal: controller.signal
      });
      if (reportAbort !== controller) return;
      report = res;

      if (requestedAi && res.source === 'local') {
        if (!aiReady) {
          reportFallbackNotice = '还没配好 AI。可以用账号登录，也可以自己填 API Key；已自动降级为基于本地真实数据的规则周报。';
        } else {
          reportFallbackNotice = 'AI 深度润色请求未成功或超时，已自动降级为本地规则周报，数据零丢失。';
        }
      }
    } catch (err) {
      if (reportAbort !== controller) return;
      reportError = err instanceof Error ? err.message : '生成学习周报失败，请稍后重试。';
    } finally {
      if (reportAbort === controller) {
        reportLoading = false;
      }
    }
  }

  async function copyReportMarkdown() {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.summaryText);
      reportCopied = true;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        reportCopied = false;
      }, 2000);
    } catch {
      reportError = '无法写入剪贴板，请手动选中周报内容复制。';
    }
  }
</script>

{#snippet windowTabs()}
  <div class="window-tabs" role="group" aria-label="统计时间窗口">
    {#each WINDOWS as w (w.days)}
      <button
        type="button"
        class="window-btn"
        class:is-active={windowDays === w.days}
        aria-pressed={windowDays === w.days}
        onclick={() => (windowDays = w.days)}
      >
        {w.label}
      </button>
    {/each}
  </div>
{/snippet}

{#snippet spacesMastery()}
  <section class="tile-card section-card" aria-labelledby="spaces-heading">
    <div class="card-head">
      <div>
        <h2 id="spaces-heading" class="card-title">各课程掌握度与薄弱点</h2>
        <p class="card-desc">优先按薄弱知识点数量排序，点击任一课程直达知识图谱。</p>
      </div>
      <button type="button" class="btn btn-sm btn-ghost" onclick={() => onNavigate('#/spaces')}>
        全部课程
      </button>
    </div>

    {#if sortedSpaces.length === 0}
      <div class="inline-empty">
        <p>还没有创建课程。创建课程并导入资料后，这里会自动追踪掌握度与薄弱点。</p>
        <button type="button" class="btn btn-sm btn-primary" onclick={() => onNavigate('#/spaces')}>
          <Icon name="plus" size={16} />前往创建课程
        </button>
      </div>
    {:else}
      <ul class="space-list">
        {#each sortedSpaces as sp (sp.spaceId)}
          <li class="space-item">
            <button
              type="button"
              class="space-card-btn"
              onclick={() => onOpenSpace(sp.spaceId, 'knowledge')}
            >
              <div class="space-row-top">
                <span class="space-name">{sp.spaceName}</span>
                <span class="mastery-badge tone-{masteryTone(sp.averageMastery)}">
                  掌握度 {sp.averageMastery}%
                </span>
              </div>

              <div class="progress-track" aria-hidden="true">
                <div
                  class="progress-fill tone-{masteryTone(sp.averageMastery)}"
                  style="width: {Math.min(100, Math.max(0, sp.averageMastery))}%;"
                ></div>
              </div>

              <div class="space-metrics">
                <span>资料 {sp.materialsCount}</span>
                <span>任务 {sp.tasksDone}/{sp.tasksTotal}</span>
                <span>正确率 {sp.accuracy > 0 ? `${sp.accuracy}%` : '—'}</span>
                <span>待复习 {sp.dueFlashcards}</span>
                <span>未解错题 {sp.openWrongQuestions}</span>
              </div>

              {#if sp.weakPoints.length > 0}
                <div class="weak-row">
                  <span class="weak-prefix">薄弱点：</span>
                  {#each sp.weakPoints as wp (wp.id)}
                    <span class="weak-chip">{wp.name} · {wp.masteryScore}%</span>
                  {/each}
                </div>
              {/if}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/snippet}

{#snippet trendSection()}
  <InView label="每日学习与正确率趋势">
  <section class="tile-card section-card" aria-labelledby="trend-heading" data-tour="stats-trend">
    <div class="card-head">
      <div>
        <h2 id="trend-heading" class="card-title">每日学习与正确率趋势</h2>
        <p class="card-desc">
          左轴为每日{barMetric === 'words' ? '阅读词数' : '练习 / 复习与学习活动数'}柱状图，右轴为每日提交测验的平均正确率折线（0%–100%）。
        </p>
      </div>

      <div class="chart-toggle" role="group" aria-label="切换柱状图维度">
        <button
          type="button"
          class="toggle-chip"
          class:is-active={barMetric === 'activity'}
          onclick={() => (barMetric = 'activity')}
        >
          练习 / 复习柱
        </button>
        <button
          type="button"
          class="toggle-chip"
          class:is-active={barMetric === 'words'}
          onclick={() => (barMetric = 'words')}
        >
          阅读词数柱
        </button>
      </div>
    </div>

    <div class="chart-legend">
      <span class="legend-item">
        <span class="legend-swatch swatch-bar"></span>
        {barMetric === 'words' ? '每日阅读词数（左轴）' : '每日练习与复习活动（左轴）'}
      </span>
      <span class="legend-item">
        <span class="legend-swatch swatch-line"></span>
        每日测验正确率（右轴{hasAccuracyPoints ? '' : ' · 周期内暂无提交测验'}）
      </span>
    </div>

    <div class="chart-wrap">
      <svg
        class="trend-svg"
        viewBox="0 0 {SVG_W} {SVG_H}"
        role="img"
        aria-label="近 {windowDays} 天学习量与正确率双轴趋势图"
      >
        <!-- Horizontal gridlines & dual axis labels -->
        {#each [0, 0.25, 0.5, 0.75, 1] as ratio (ratio)}
          {@const y = PAD.top + PLOT_H * (1 - ratio)}
          {@const leftVal = Math.round(maxBarVal * ratio)}
          {@const rightVal = Math.round(100 * ratio)}
          <line
            x1={PAD.left}
            y1={y}
            x2={SVG_W - PAD.right}
            y2={y}
            class="grid-line"
          />
          <text x={PAD.left - 8} y={y + 4} text-anchor="end" class="axis-text">
            {leftVal >= 1000 ? `${(leftVal / 1000).toFixed(1)}k` : leftVal}
          </text>
          <text x={SVG_W - PAD.right + 8} y={y + 4} text-anchor="start" class="axis-text axis-right">
            {rightVal}%
          </text>
        {/each}

        <!-- Bars -->
        {#each chartGeometry.bars as bar (bar.date)}
          <rect
            x={bar.x}
            y={bar.y}
            width={bar.w}
            height={bar.h}
            rx={Math.min(4, bar.w / 2)}
            class="trend-bar"
            class:is-hovered={hoverIndex === bar.idx}
          />
        {/each}

        <!-- Accuracy line & points -->
        {#if chartGeometry.linePath}
          <path d={chartGeometry.linePath} class="trend-line" />
        {/if}
        {#each chartGeometry.dots as dot (dot.date)}
          <circle
            cx={dot.cx}
            cy={dot.accY}
            r={hoverIndex === dot.idx ? 5.5 : 4}
            class="trend-dot"
          />
        {/each}

        <!-- X-axis date ticks -->
        {#each chartGeometry.xTicks as tick (tick.label + tick.x)}
          <text x={tick.x} y={SVG_H - 10} text-anchor="middle" class="axis-text">
            {tick.label}
          </text>
        {/each}

        <!-- Transparent interactive hit bands per day -->
        {#each chartGeometry.bars as bar (bar.date)}
          {@const bandW = PLOT_W / Math.max(1, chartGeometry.bars.length)}
          <rect
            x={bar.cx - bandW / 2}
            y={PAD.top}
            width={bandW}
            height={PLOT_H}
            fill="transparent"
            role="presentation"
            onmouseenter={() => (hoverIndex = bar.idx)}
            onmouseleave={() => {
              if (hoverIndex === bar.idx) hoverIndex = null;
            }}
          />
        {/each}
      </svg>
    </div>

    <div class="chart-tooltip-bar" aria-live="polite">
      {#if hoveredPoint}
        <span><strong>{hoveredPoint.date}</strong></span>
        <span>阅读 {hoveredPoint.wordsRead.toLocaleString()} 词</span>
        <span>复习 {hoveredPoint.reviewsCompleted} 次 · 活动 {hoveredPoint.eventsCount} 次</span>
        <span>时长 {hoveredPoint.studyMinutes} 分钟</span>
        <span>
          正确率：{hoveredPoint.accuracy !== null
            ? `${hoveredPoint.accuracy}%（${hoveredPoint.examCount} 场）`
            : '当日无测验'}
        </span>
      {:else}
        <span class="muted-text">将鼠标移到趋势图任意日期柱上，查看当日阅读词数、复习次数与测验正确率明细。</span>
      {/if}
    </div>
  </section>
  </InView>
{/snippet}

{#snippet reportSection()}
  <InView label="一键生成学习周报">
  <section class="tile-card section-card report-card" aria-labelledby="report-heading" data-tour="stats-report">
    <div class="card-head">
      <div>
        <h2 id="report-heading" class="card-title">一键生成学习周报</h2>
        <p class="card-desc">
          基于近 {windowDays} 天真实学习记录生成结构化总结，支持纯本地规则或 AI 深度润色。
        </p>
      </div>
    </div>

    <div class="report-controls">
      <div class="report-field">
        <label class="field-label" for="report-space-select">统计范围</label>
        <select id="report-space-select" class="field-select compact-select" bind:value={reportSpaceId}>
          <option value="">全课程汇总</option>
          {#each overview?.bySpace ?? [] as sp (sp.spaceId)}
            <option value={sp.spaceId}>{sp.spaceName}</option>
          {/each}
        </select>
      </div>

      <div class="report-mode-group" role="group" aria-label="周报生成方式">
        <button
          type="button"
          class="toggle-chip"
          class:is-active={!reportUseAi}
          onclick={() => (reportUseAi = false)}
        >
          本地规则周报
        </button>
        <button
          type="button"
          class="toggle-chip"
          class:is-active={reportUseAi}
          onclick={() => (reportUseAi = true)}
        >
          <Icon name="sparkles" size={13} />
          <span>AI 深度总结</span>
        </button>
      </div>

      <button
        type="button"
        class="btn btn-primary"
        disabled={reportLoading}
        onclick={() => void handleGenerateReport()}
      >
        <Icon name="sparkles" size={15} />
        <span>{reportLoading ? '正在生成周报…' : '一键生成周报'}</span>
      </button>
    </div>

    {#if reportUseAi && !hasAi}
      <div class="alert report-hint-bar">
        <span>还没配好 AI。可以用账号登录，也可以自己填 API Key；直接生成时会自动降级为本地规则周报。</span>
        <button type="button" class="btn btn-sm" onclick={() => onNavigate('#/settings?tab=ai')}><Icon name="settings" size={16} />
          去设置
        </button>
      </div>
    {/if}

    {#if reportError}
      <div class="alert alert-error" role="alert">{reportError}</div>
    {/if}

    {#if reportFallbackNotice}
      <div class="alert report-fallback" role="status">
        <span>{reportFallbackNotice}</span>
        {#if !hasAi}
          <button type="button" class="btn btn-sm" onclick={() => onNavigate('#/settings?tab=ai')}><Icon name="settings" size={16} />
            去设置
          </button>
        {/if}
      </div>
    {/if}

    {#if report}
      <div class="report-output">
        <div class="report-output-bar">
          <div class="report-badges">
            <span class="source-pill" class:is-ai={report.source === 'ai'}>
              {report.source === 'ai' ? 'AI 深度润色' : '本地规则生成'}
            </span>
            <span class="period-text">{report.weekStart} 至 {report.weekEnd}</span>
          </div>
          <button type="button" class="btn btn-sm" onclick={() => void copyReportMarkdown()}>
            <Icon name={reportCopied ? 'check' : 'copy'} size={14} />
            <span>{reportCopied ? '已复制 Markdown' : '复制周报'}</span>
          </button>
        </div>

        <div class="report-body">
          <SafeMarkdown source={report.summaryText} />
        </div>
      </div>
    {/if}
  </section>
  </InView>
{/snippet}

<div class="page" class:is-embedded={embedded}>
  {#if part !== 'growth'}
  <header class="page-head" data-tour="stats-kpi">
    {#if !embedded}
      <div class="head-main">
        <h1 class="page-title">分析统计</h1>
        <p class="page-subtitle">
          汇总各课程掌握度、每日学习趋势、错题分布与本地 AI 用量成本，一键生成学习周报。
        </p>
      </div>
    {:else}
      <!-- part="ai": the card below carries the heading; only the window picker sits above it. -->
      <span class="embedded-title is-label">统计范围</span>
    {/if}

    <div class="head-controls">
      {@render windowTabs()}
      {#if !embedded}
        <button type="button" class="btn btn-sm" onclick={() => onNavigate('#/timeline')}><Icon name="footprints" size={16} />
          学习足迹
        </button>
      {/if}
    </div>
  </header>
  {/if}

  {#if errorMsg}
    <div class="alert alert-error block-gap" role="alert">{errorMsg}</div>
  {/if}

  {#if loading && !overview}
    <div class="tile-card loading-box"><TextShimmer text={`正在统计近 ${windowDays} 天学习数据…`} /></div>
  {:else if overview}
    {#if part === 'all'}
    <!-- Top KPI cards -->
    <section class="kpi-grid" aria-label="核心学情指标" data-tour="stats-kpi">
      <article class="kpi-card">
        <span class="kpi-label">活跃课程</span>
        <strong class="kpi-value"><CountUp value={overview.bySpace.length} label={`活跃课程 ${overview.bySpace.length}`} /></strong>
        <span class="kpi-sub">近 {windowDays} 天活跃 {overview.activeDays} 天</span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">平均掌握度</span>
        <strong class="kpi-value tone-{masteryTone(overview.averageMastery)}">
          <CountUp
            value={overview.averageMastery}
            decimals={Number.isInteger(overview.averageMastery) ? 0 : 1}
            suffix="%"
            label={`平均掌握度 ${overview.averageMastery}%`}
          />
        </strong>
        <span class="kpi-sub">覆盖全部有效知识点</span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">练习正确率</span>
        <strong class="kpi-value">
          {#if overview.examsCompleted > 0}
            <CountUp
              value={overview.averageExamAccuracy}
              decimals={Number.isInteger(overview.averageExamAccuracy) ? 0 : 1}
              suffix="%"
              label={`练习正确率 ${overview.averageExamAccuracy}%`}
            />
          {:else}
            —
          {/if}
        </strong>
        <span class="kpi-sub">周期完成 {overview.examsCompleted} 场测验</span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">待复习总数</span>
        <strong class="kpi-value" class:is-warn={dueTotal > 0}><CountUp value={dueTotal} label={`待复习总数 ${dueTotal}`} /></strong>
        <span class="kpi-sub">闪卡 {overview.flashcardsDue} · 生词 {overview.wordsDue}</span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">未解决错题</span>
        <strong class="kpi-value" class:is-danger={unresolvedWrongs > 0}><CountUp value={unresolvedWrongs} label={`未解决错题 ${unresolvedWrongs}`} /></strong>
        <span class="kpi-sub">
          待攻克 {overview.wrongDistribution.open} · 复习中 {overview.wrongDistribution.reviewing}
        </span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">阅读词数</span>
        <strong class="kpi-value">{formatCompactNumber(overview.totalWordsRead)}</strong>
        <span class="kpi-sub">累计投入约 {overview.totalStudyMinutes} 分钟</span>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">连续学习</span>
        <strong class="kpi-value is-accent"><CountUp value={overview.streakDays} suffix=" 天" label={`连续学习 ${overview.streakDays} 天`} /></strong>
        <span class="kpi-sub">资料 {overview.materialsCount} 份 · 摘录 {overview.capturesCount} 条</span>
      </article>
    </section>
    {/if}

    {#if part === 'growth'}
      {@render spacesMastery()}
      <details class="more-data tile-card" data-tour="stats-more">
        <summary>
          <span class="more-data-title">更多数据</span>
          <span class="more-data-hint">学习趋势、学习周报 · 近 {windowDays} 天</span>
        </summary>
        <div class="more-data-body">
          <div class="more-data-controls">{@render windowTabs()}</div>
          {@render trendSection()}
          {@render reportSection()}
        </div>
      </details>
    {:else if showGrowth}
    <!-- Two-column middle row: Spaces mastery & Wrong question distribution -->
    <div class="two-col" class:is-single={part !== 'all'}>
      <!-- Spaces mastery & weak points -->
      {@render spacesMastery()}

      {#if part === 'all'}
      <!-- Wrong question distribution -->
      <section class="tile-card section-card" aria-labelledby="wrong-heading">
        <div class="card-head">
          <div>
            <h2 id="wrong-heading" class="card-title">错题状态与课程分布</h2>
            <p class="card-desc">追踪错题从「待攻克」到「已掌握」的消化进度。</p>
          </div>
        </div>

        {#if overview.wrongDistribution.total === 0}
          <div class="inline-empty">
            <p>暂无错题记录。完成课程练习或模拟测验后，错题会自动沉淀在此处并追踪复习状态。</p>
          </div>
        {:else}
          <div class="wrong-summary-nums">
            <div class="wrong-stat">
              <span class="dot dot-danger"></span>
              <span>待攻克 <strong>{overview.wrongDistribution.open}</strong></span>
            </div>
            <div class="wrong-stat">
              <span class="dot dot-accent"></span>
              <span>复习中 <strong>{overview.wrongDistribution.reviewing}</strong></span>
            </div>
            <div class="wrong-stat">
              <span class="dot dot-success"></span>
              <span>已掌握 <strong>{overview.wrongDistribution.mastered}</strong></span>
            </div>
          </div>

          <div class="stacked-bar" role="img" aria-label="错题状态占比分布条">
            {#if wrongBar.openPct > 0}
              <div
                class="seg seg-danger"
                style="width: {wrongBar.openPct}%;"
                title="待攻克：{wrongBar.openPct}%"
              ></div>
            {/if}
            {#if wrongBar.reviewingPct > 0}
              <div
                class="seg seg-accent"
                style="width: {wrongBar.reviewingPct}%;"
                title="复习中：{wrongBar.reviewingPct}%"
              ></div>
            {/if}
            {#if wrongBar.masteredPct > 0}
              <div
                class="seg seg-success"
                style="width: {wrongBar.masteredPct}%;"
                title="已掌握：{wrongBar.masteredPct}%"
              ></div>
            {/if}
          </div>

          <div class="wrong-sub-head">各课程未解决错题分布</div>
          {#if overview.wrongDistribution.bySpace.length === 0}
            <p class="muted-text">所有错题均已标记为已掌握，继续保持！</p>
          {:else}
            <ul class="wrong-space-list">
              {#each overview.wrongDistribution.bySpace as item (item.spaceId)}
                <li>
                  <button
                    type="button"
                    class="wrong-space-btn"
                    onclick={() => onOpenSpace(item.spaceId, 'exams')}
                  >
                    <div class="wrong-space-top">
                      <span class="wrong-space-name">{item.spaceName}</span>
                      <span class="wrong-space-count">{item.count} 道</span>
                    </div>
                    <div class="progress-track">
                      <div
                        class="progress-fill tone-weak"
                        style="width: {Math.round((item.count / maxSpaceWrong) * 100)}%;"
                      ></div>
                    </div>
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </section>
      {/if}
    </div>
    {/if}

    {#if showAi}
    <!-- AI usage analytics by model & feature -->
    <section class="tile-card section-card" aria-labelledby="ai-usage-heading">
      <div class="card-head">
        <div>
          <h2 id="ai-usage-heading" class="card-title">AI 用量与性能统计</h2>
          <p class="card-desc">
            统计近 {windowDays} 天各模型与任务维度的调用次数、成功率、平均耗时与估算费用。
          </p>
        </div>

        <div class="chart-toggle" role="group" aria-label="切换 AI 统计维度">
          <button
            type="button"
            class="toggle-chip"
            class:is-active={aiTab === 'model'}
            onclick={() => (aiTab = 'model')}
          >
            按模型 ({overview.aiStats.byModel.length})
          </button>
          <button
            type="button"
            class="toggle-chip"
            class:is-active={aiTab === 'feature'}
            onclick={() => (aiTab = 'feature')}
          >
            按任务 ({overview.aiStats.byFeature.length})
          </button>
        </div>
      </div>

      <div class="ai-kpi-strip">
        <div class="mini-stat">
          <span class="mini-label">总调用</span>
          <strong>{overview.aiStats.totalCalls} 次</strong>
        </div>
        <div class="mini-stat">
          <span class="mini-label">成功率</span>
          <strong>{overview.aiStats.totalCalls > 0 ? `${overview.aiStats.successRate}%` : '—'}</strong>
        </div>
        <div class="mini-stat">
          <span class="mini-label">平均延迟</span>
          <strong>{overview.aiStats.avgLatencyMs > 0 ? `${overview.aiStats.avgLatencyMs} ms` : '—'}</strong>
        </div>
        <div class="mini-stat">
          <span class="mini-label">总 Token</span>
          <strong>{formatCompactNumber(overview.aiStats.totalTokens)}</strong>
        </div>
        <div class="mini-stat">
          <span class="mini-label">估算费用</span>
          <strong>
            {formatUsd(overview.aiStats.estimatedCostUsd)}
            <small>（约 {formatCny(overview.aiStats.estimatedCostUsd)}）</small>
          </strong>
        </div>
      </div>

      {#if overview.aiStats.totalCalls === 0}
        <div class="inline-empty">
          <p>近 {windowDays} 天暂无 AI 调用记录。使用语境释义、双语翻译、伴读对话或出题后会自动记录到本地。</p>
          <button type="button" class="btn btn-sm" onclick={() => onNavigate('#/settings?tab=ai')}><Icon name="settings" size={16} />
            去设置
          </button>
        </div>
      {:else}
        {@const rows = aiTab === 'model' ? overview.aiStats.byModel : overview.aiStats.byFeature}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>{aiTab === 'model' ? '模型名称' : '任务类型'}</th>
                <th class="num">调用数</th>
                <th class="num">成功率</th>
                <th class="num">均延迟</th>
                <th class="num">输入 Token</th>
                <th class="num">输出 Token</th>
                <th class="num">总 Token</th>
                <th class="num">估算成本</th>
              </tr>
            </thead>
            <tbody>
              {#each rows as row (row.key)}
                <tr>
                  <td class="primary-cell">
                    {#if aiTab === 'feature'}
                      {FEATURE_LABELS[row.key as AiFeatureKind] ?? row.key}
                    {:else}
                      <code>{row.key}</code>
                    {/if}
                  </td>
                  <td class="num">
                    {row.calls}
                    {#if row.failedCalls > 0}
                      <span class="fail-tag">({row.failedCalls} 失败)</span>
                    {/if}
                  </td>
                  <td class="num">{row.successRate}%</td>
                  <td class="num">{row.avgLatencyMs > 0 ? `${row.avgLatencyMs} ms` : '—'}</td>
                  <td class="num">{row.promptTokens.toLocaleString()}</td>
                  <td class="num">{row.completionTokens.toLocaleString()}</td>
                  <td class="num"><strong>{row.totalTokens.toLocaleString()}</strong></td>
                  <td class="num">
                    {formatUsd(row.estimatedCostUsd)}
                    <span class="cny-sub">{formatCny(row.estimatedCostUsd)}</span>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>
    {/if}

    {@render reportSection()}
  {/if}
</div>

<style>
  .page {
    max-width: var(--content-max, 1680px);
    width: 100%;
    margin: 0 auto;
    padding: 28px var(--page-gutter, 48px) 72px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  /* Embedded in 足迹 › 成长 or 设置 › AI › 高级: the host page owns the gutter and the title. */
  .page.is-embedded {
    max-width: none;
    padding: 0;
    gap: 16px;
  }

  .page.is-embedded .page-head {
    align-items: center;
  }

  .more-data {
    padding: 0;
    overflow: hidden;
  }

  .more-data > summary {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    padding: 14px 18px;
    cursor: pointer;
    list-style: none;
  }

  .more-data > summary::-webkit-details-marker {
    display: none;
  }

  .more-data > summary:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: -2px;
  }

  .more-data[open] > summary {
    border-bottom: 1px solid var(--rule);
  }

  .more-data-title {
    font-size: 14px;
    font-weight: 650;
    color: var(--ink);
  }

  .more-data-hint {
    font-size: 12px;
    color: var(--ink-3);
  }

  .more-data-body {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 16px 18px 18px;
  }

  .more-data-body .section-card {
    box-shadow: none;
  }

  .more-data-controls {
    display: flex;
    justify-content: flex-end;
  }

  .embedded-title {
    margin: 0;
    font-size: 17px;
    font-weight: 650;
    color: var(--ink);
  }
  .embedded-title.is-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .page-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(32px, 3.2vw, 43.7px); line-height: 1.1;
    font-weight: 700;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .page-subtitle {
    margin: 6px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .head-controls {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .window-tabs {
    display: inline-flex;
    padding: 3px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    gap: 2px;
  }

  .window-btn {
    padding: 6px 12px;
    border-radius: 7px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .window-btn:hover {
    color: var(--ink);
  }

  .window-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    font-weight: 600;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
  }

  .block-gap {
    margin-bottom: 4px;
  }

  .loading-box {
    text-align: center;
    padding: 40px 24px;
    color: var(--ink-2);
  }

  /* KPI cards */
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 12px;
  }

  .kpi-card {
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 14px;
    padding: 14px 16px;
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .kpi-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .kpi-value {
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.2;
    color: var(--ink);
  }

  .kpi-value.tone-good {
    color: var(--success);
  }

  .kpi-value.tone-mid {
    color: var(--brass-ink);
  }

  .kpi-value.tone-weak,
  .kpi-value.is-danger {
    color: var(--danger);
  }

  .kpi-value.is-warn,
  .kpi-value.is-accent {
    color: var(--green-800);
  }

  .kpi-sub {
    font-size: 11.5px;
    color: var(--ink-3);
    line-height: 1.4;
  }

  /* Section cards */
  .section-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .card-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .card-desc {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .chart-toggle {
    display: inline-flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .toggle-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 12px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    transition:
      background-color var(--duration-fast) ease,
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .toggle-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .toggle-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 45%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  /* Dual-axis SVG chart */
  .chart-legend {
    display: flex;
    align-items: center;
    gap: 18px;
    flex-wrap: wrap;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .legend-item {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }

  .legend-swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }

  .swatch-bar {
    background: var(--green-500);
  }

  .swatch-line {
    height: 3px;
    width: 16px;
    background: var(--brass);
    border-radius: 99px;
  }

  .chart-wrap {
    width: 100%;
    overflow-x: auto;
  }

  .trend-svg {
    width: 100%;
    min-width: 520px;
    height: auto;
    display: block;
  }

  .grid-line {
    stroke: var(--rule);
    stroke-width: 1;
    stroke-dasharray: 3 3;
  }

  .axis-text {
    fill: var(--ink-3);
    font-size: 11px;
    font-family: var(--sans);
  }

  .axis-right {
    fill: var(--brass-ink);
  }

  .trend-bar {
    fill: var(--green-500);
    opacity: 0.78;
    transition: opacity var(--duration-fast) ease, fill var(--duration-fast) ease;
  }

  .trend-bar.is-hovered {
    fill: var(--green-800);
    opacity: 1;
  }

  .trend-line {
    fill: none;
    stroke: var(--brass);
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .trend-dot {
    fill: var(--card);
    stroke: var(--brass);
    stroke-width: 2.2;
  }

  .chart-tooltip-bar {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    font-size: 12.5px;
    color: var(--ink);
  }

  .muted-text {
    color: var(--ink-3);
    font-size: 12.5px;
    margin: 0;
  }

  /* Two column grid */
  .two-col.is-single {
    grid-template-columns: minmax(0, 1fr);
  }

  .two-col {
    display: grid;
    grid-template-columns: 1.35fr 1fr;
    gap: 18px;
    align-items: start;
  }

  .inline-empty {
    padding: 20px 16px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px dashed var(--rule);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .inline-empty p {
    margin: 0;
    line-height: 1.55;
  }

  /* Spaces list */
  .space-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .space-card-btn {
    width: 100%;
    text-align: left;
    padding: 13px 15px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .space-card-btn:hover {
    border-color: var(--green-700);
    background: var(--card);
  }

  .space-row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .space-name {
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }

  .mastery-badge {
    font-size: 12px;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: 99px;
  }

  .mastery-badge.tone-good {
    background: var(--success-wash);
    color: var(--success);
  }

  .mastery-badge.tone-mid {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .mastery-badge.tone-weak {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .progress-track {
    width: 100%;
    height: 6px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    border-radius: 99px;
    transition: width 0.25s ease;
  }

  .progress-fill.tone-good {
    background: var(--success);
  }

  .progress-fill.tone-mid {
    background: var(--brass);
  }

  .progress-fill.tone-weak {
    background: var(--danger);
  }

  .space-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .weak-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-top: 4px;
    border-top: 1px dashed var(--rule);
  }

  .weak-prefix {
    font-size: 12px;
    color: var(--ink-3);
  }

  .weak-chip {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11.5px;
    background: var(--danger-wash);
    color: var(--danger);
    font-weight: 500;
  }

  /* Wrong distribution */
  .wrong-summary-nums {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
    font-size: 13px;
    color: var(--ink-2);
  }

  .wrong-stat {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .wrong-stat strong {
    color: var(--ink);
  }

  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    display: inline-block;
  }

  .dot-danger {
    background: var(--danger);
  }

  .dot-accent {
    background: var(--brass);
  }

  .dot-success {
    background: var(--success);
  }

  .stacked-bar {
    width: 100%;
    height: 12px;
    border-radius: 99px;
    background: var(--ring-track);
    overflow: hidden;
    display: flex;
  }

  .seg {
    height: 100%;
  }

  .seg-danger {
    background: var(--danger);
  }

  .seg-accent {
    background: var(--brass);
  }

  .seg-success {
    background: var(--success);
  }

  .wrong-sub-head {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    margin-top: 4px;
  }

  .wrong-space-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .wrong-space-btn {
    width: 100%;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    transition: border-color var(--duration-fast) ease;
  }

  .wrong-space-btn:hover {
    border-color: var(--danger);
  }

  .wrong-space-top {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
  }

  .wrong-space-name {
    color: var(--ink);
    font-weight: 500;
  }

  .wrong-space-count {
    color: var(--danger);
    font-weight: 600;
  }

  /* AI usage section */
  .ai-kpi-strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 10px;
  }

  .mini-stat {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .mini-label {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .mini-stat strong {
    font-size: 15px;
    color: var(--ink);
  }

  .mini-stat small {
    font-size: 11.5px;
    font-weight: 400;
    color: var(--ink-3);
  }

  .table-wrap {
    width: 100%;
    overflow-x: auto;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--card);
  }

  .data-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }

  .data-table th,
  .data-table td {
    padding: 9px 12px;
    border-bottom: 1px solid var(--rule);
    text-align: left;
    white-space: nowrap;
  }

  .data-table tbody tr:last-child td {
    border-bottom: none;
  }

  .data-table th {
    background: var(--paper-2);
    color: var(--ink-3);
    font-weight: 600;
    font-size: 12px;
  }

  .data-table th.num,
  .data-table td.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .primary-cell code {
    font-family: var(--font-mono);
    font-size: 12px;
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .fail-tag {
    color: var(--danger);
    font-size: 11.5px;
    margin-left: 4px;
  }

  .cny-sub {
    display: inline-block;
    margin-left: 5px;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  /* Weekly report */
  .report-controls {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    flex-wrap: wrap;
  }

  .report-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 180px;
  }

  .field-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .compact-select {
    padding: 7px 11px;
    font-size: 13.5px;
  }

  .report-mode-group {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }

  .report-hint-bar,
  .report-fallback {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    background: var(--brass-wash);
    border-color: var(--brass-soft);
    color: var(--brass-ink);
  }

  .report-output {
    border: 1px solid var(--rule);
    border-radius: 12px;
    overflow: hidden;
    background: var(--paper-2);
  }

  .report-output-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--rule);
    background: var(--card);
    flex-wrap: wrap;
  }

  .report-badges {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .source-pill {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 12px;
    font-weight: 600;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .source-pill.is-ai {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .period-text {
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .report-body {
    padding: 18px 20px;
    background: var(--card);
  }

  @media (max-width: 860px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 40px;
    }

    .page-title {
      font-size: 24px;
    }

    .kpi-grid {
      grid-template-columns: repeat(2, 1fr);
    }

    .report-controls {
      flex-direction: column;
      align-items: stretch;
    }
  }
</style>

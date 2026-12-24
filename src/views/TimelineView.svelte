<script module lang="ts">
  import type { TimelineEvent } from '../lib';

  function parseRouteParts(raw: string): { path: string; params: URLSearchParams } | null {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('#/') && !trimmed.startsWith('/')) return null;
    const withoutHash = trimmed.replace(/^#/, '');
    const qIdx = withoutHash.indexOf('?');
    const path = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash).replace(/\/+$/, '') || '/';
    const query = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '';
    return { path, params: new URLSearchParams(query) };
  }

  function encodeQuery(pairs: Array<[string, string | undefined]>): string {
    return pairs
      .filter(([, v]) => Boolean(v?.trim()))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v!.trim())}`)
      .join('&');
  }

  function buildReviewCardsRoute(cardId?: string, spaceId?: string): string {
    const qs = encodeQuery([
      ['tab', 'cards'],
      ['space', spaceId],
      ['card', cardId]
    ]);
    return `#/review?${qs}`;
  }

  function normalizeLegacyMetaRoute(raw: string, ev: TimelineEvent): string | null {
    const parsed = parseRouteParts(raw);
    if (!parsed) return null;
    const { path, params } = parsed;

    // 1. Bare /review without tab -> infer from event type
    if (path === '/review' && !params.get('tab')) {
      if (ev.type === 'flashcard_created' || ev.type === 'flashcard_reviewed') {
        return buildReviewCardsRoute(params.get('card') || ev.entityId, params.get('space') || ev.spaceId);
      }
      return '#/review?tab=words';
    }

    // 2. Retired /spaces/<id>?tab=flashcards -> /review?tab=cards[&space=<id>][&card=<cid>]
    if (path.startsWith('/spaces/') && params.get('tab') === 'flashcards') {
      const segId = decodeURIComponent(path.slice('/spaces/'.length).split('/')[0] ?? '');
      const space = segId || ev.spaceId;
      const card = params.get('card') || ev.entityId;
      return buildReviewCardsRoute(card, space);
    }

    // 3. Legacy /spaces/<id>?tab=exams&wrong=<wid> -> /spaces/<id>?tab=wrongs&wrong=<wid>
    if (path.startsWith('/spaces/') && params.get('tab') === 'exams' && params.get('wrong')) {
      params.set('tab', 'wrongs');
      const qs = encodeQuery([...params.entries()]);
      return `#${path}?${qs}`;
    }

    // 4. Dead /chat/<sessionId> -> redirect to article or space chat if available, else let event fallback handle
    if (path.startsWith('/chat/')) {
      const sid = decodeURIComponent(path.slice('/chat/'.length).split('/')[0] ?? '');
      if (!sid) return null;
      if (ev.articleId) {
        return `#/read/${encodeURIComponent(ev.articleId)}?tab=chat&session=${encodeURIComponent(sid)}`;
      }
      if (ev.spaceId) {
        return `#/spaces/${encodeURIComponent(ev.spaceId)}?tab=chat&session=${encodeURIComponent(sid)}`;
      }
      return null;
    }

    const qs = encodeQuery([...params.entries()]);
    return `#${path}${qs ? `?${qs}` : ''}`;
  }

  export function resolveEventRoute(ev: TimelineEvent): string | null {
    // N08: Flashcard events always prioritize entityId over any legacy meta.route
    if (ev.type === 'flashcard_created' || ev.type === 'flashcard_reviewed') {
      const cardId = ev.entityId?.trim();
      if (cardId) {
        return buildReviewCardsRoute(cardId, ev.spaceId);
      }
      const metaRaw = typeof ev.meta?.route === 'string' ? ev.meta.route : '';
      const metaParsed = metaRaw ? parseRouteParts(metaRaw) : null;
      const metaCard = metaParsed?.params.get('card')?.trim();
      const metaSpace = metaParsed?.params.get('space')?.trim()
        || (metaParsed?.path.startsWith('/spaces/')
          ? decodeURIComponent(metaParsed.path.slice('/spaces/'.length).split('/')[0] ?? '')
          : undefined);
      return buildReviewCardsRoute(metaCard || undefined, ev.spaceId ?? (metaSpace || undefined));
    }

    const metaRoute = ev.meta?.route;
    if (typeof metaRoute === 'string') {
      const normalized = normalizeLegacyMetaRoute(metaRoute, ev);
      if (normalized) return normalized;
    }

    const page = typeof ev.meta?.page === 'number' && ev.meta.page > 0 ? Math.floor(ev.meta.page) : undefined;
    const articleRoute = ev.articleId
      ? `#/read/${encodeURIComponent(ev.articleId)}${page ? `?page=${page}` : ''}`
      : null;

    switch (ev.type) {
      case 'material_import':
      case 'material_read':
      case 'capture_created':
      case 'translation_used':
      case 'exercise_completed':
        return articleRoute ?? (ev.spaceId ? `#/spaces/${encodeURIComponent(ev.spaceId)}` : '#/reading');
      case 'chat_asked': {
        const sessionId = typeof ev.meta?.sessionId === 'string' ? ev.meta.sessionId.trim() : '';
        const lessonId = typeof ev.meta?.lessonId === 'string' ? ev.meta.lessonId.trim() : '';
        const examPlanId = typeof ev.meta?.examPlanId === 'string' ? ev.meta.examPlanId.trim() : '';
        if (ev.articleId) {
          const qs = encodeQuery([['tab', 'chat'], ['session', sessionId]]);
          return `#/read/${encodeURIComponent(ev.articleId)}?${qs}`;
        }
        if (lessonId) {
          const qs = encodeQuery([['chat', sessionId]]);
          return `#/lessons/${encodeURIComponent(lessonId)}${qs ? `?${qs}` : ''}`;
        }
        if (examPlanId) {
          const qs = encodeQuery([['chat', sessionId]]);
          return `#/exam/${encodeURIComponent(examPlanId)}${qs ? `?${qs}` : ''}`;
        }
        if (ev.spaceId) {
          const qs = encodeQuery([['tab', 'chat'], ['session', sessionId]]);
          return `#/spaces/${encodeURIComponent(ev.spaceId)}?${qs}`;
        }
        return '#/reading';
      }
      case 'word_saved':
        return ev.entityId?.trim() ? `#/words?q=${encodeURIComponent(ev.entityId.trim())}` : '#/words';
      case 'word_reviewed':
        return '#/review?tab=words';
      case 'exam_completed':
      case 'diagnostic_completed':
        return ev.spaceId ? `#/spaces/${encodeURIComponent(ev.spaceId)}?tab=exams` : '#/spaces';
      case 'task_completed':
        return ev.spaceId ? `#/spaces/${encodeURIComponent(ev.spaceId)}?tab=plan` : '#/spaces';
      case 'knowledge_updated':
        if (!ev.spaceId) return '#/spaces';
        return ev.entityId?.trim()
          ? `#/spaces/${encodeURIComponent(ev.spaceId)}?tab=knowledge&kp=${encodeURIComponent(ev.entityId.trim())}`
          : `#/spaces/${encodeURIComponent(ev.spaceId)}?tab=knowledge`;
      case 'memory_confirmed':
        return ev.spaceId ? `#/spaces/${encodeURIComponent(ev.spaceId)}?tab=memory` : '#/spaces';
      case 'space_created':
        return ev.spaceId || ev.entityId
          ? `#/spaces/${encodeURIComponent(ev.spaceId ?? ev.entityId!)}`
          : '#/spaces';
      case 'document_converted':
        return '#/convert';
      case 'lesson_created':
      case 'lesson_organized':
        return ev.entityId
          ? `#/lessons/${encodeURIComponent(ev.entityId)}`
          : ev.spaceId ? `#/spaces/${encodeURIComponent(ev.spaceId)}?tab=lessons` : '#/spaces';
      case 'inquiry_resolved':
        return ev.entityId ? `#/footprints?inquiry=${encodeURIComponent(ev.entityId)}` : '#/footprints';
      case 'note_confirmed':
        return ev.entityId ? `#/footprints/notes/${encodeURIComponent(ev.entityId)}` : '#/footprints?tab=notes';
      case 'exam_plan_created':
        return ev.entityId ? `#/exam/${encodeURIComponent(ev.entityId)}` : '#/exam';
      case 'writing_graded':
        return ev.title.startsWith('汉译英') ? '#/english?tab=translate' : '#/english?tab=writing';
      default:
        return articleRoute ?? (ev.spaceId ? `#/spaces/${encodeURIComponent(ev.spaceId)}` : null);
    }
  }
</script>

<script lang="ts">
  import {
    clearTimeline,
    listSpaces,
    listTimelineEvents,
    onSpacesChanged,
    onTimelineChanged,
    type StudySpace,
    type TimelineEventType
  } from '../lib';
  import { formatRelativeTime } from '../components/format';
  import Icon from '../components/Icon.svelte';

  interface Props {
    onNavigate: (hash: string) => void;
  }

  let { onNavigate }: Props = $props();

  const PAGE_SIZE = 25;

  type Tone = 'primary' | 'accent' | 'success' | 'neutral';

  interface EventTypeMeta {
    label: string;
    shortLabel: string;
    tone: Tone;
  }

  const EVENT_META: Record<TimelineEventType, EventTypeMeta> = {
    material_import: { label: '资料导入', shortLabel: '导入', tone: 'primary' },
    material_read: { label: '阅读记录', shortLabel: '阅读', tone: 'primary' },
    capture_created: { label: '阅读摘录', shortLabel: '摘录', tone: 'accent' },
    flashcard_created: { label: '创建闪卡', shortLabel: '制卡', tone: 'accent' },
    flashcard_reviewed: { label: '闪卡复习', shortLabel: '闪卡', tone: 'success' },
    word_saved: { label: '收藏生词', shortLabel: '生词', tone: 'accent' },
    word_reviewed: { label: '单词复习', shortLabel: '背词', tone: 'success' },
    chat_asked: { label: '伴读问答', shortLabel: '问答', tone: 'primary' },
    translation_used: { label: '双语翻译', shortLabel: '翻译', tone: 'primary' },
    exercise_completed: { label: '文章练习', shortLabel: '练习', tone: 'success' },
    exam_completed: { label: '模拟考试', shortLabel: '模考', tone: 'success' },
    diagnostic_completed: { label: '能力诊断', shortLabel: '诊断', tone: 'accent' },
    task_completed: { label: '完成任务', shortLabel: '任务', tone: 'success' },
    knowledge_updated: { label: '知识点更新', shortLabel: '知识', tone: 'primary' },
    memory_confirmed: { label: '确认记忆', shortLabel: '记忆', tone: 'accent' },
    space_created: { label: '创建课程', shortLabel: '课程', tone: 'primary' },
    document_converted: { label: '文档转换', shortLabel: '转换', tone: 'neutral' },
    lesson_created: { label: '新建课堂', shortLabel: '课堂', tone: 'primary' },
    lesson_organized: { label: '课堂整理', shortLabel: '整理', tone: 'success' },
    inquiry_resolved: { label: '问题想通', shortLabel: '想通', tone: 'success' },
    note_confirmed: { label: '沉淀知识', shortLabel: '知识', tone: 'accent' },
    exam_plan_created: { label: '新建考试', shortLabel: '备考', tone: 'primary' },
    writing_graded: { label: '写译批改', shortLabel: '写译', tone: 'accent' },
    wrong_question_added: { label: '整理错题', shortLabel: '错题', tone: 'accent' },
    custom: { label: '学习动态', shortLabel: '动态', tone: 'neutral' }
  };

  const QUICK_TYPES: TimelineEventType[] = [
    'material_read',
    'material_import',
    'capture_created',
    'flashcard_reviewed',
    'word_reviewed',
    'exam_completed',
    'diagnostic_completed',
    'task_completed',
    'knowledge_updated',
    'chat_asked',
    'document_converted'
  ];

  const ALL_TYPES = Object.keys(EVENT_META) as TimelineEventType[];

  let spaces = $state<StudySpace[]>([]);
  let events = $state<TimelineEvent[]>([]);
  let loading = $state(true);
  let loadingMore = $state(false);
  let hasMore = $state(false);

  let selectedSpaceId = $state('');
  let selectedType = $state<TimelineEventType | ''>('');
  let confirmClear = $state(false);
  let clearing = $state(false);
  let notice = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

  let loadSeq = 0;

  let spaceMap = $derived(new Map(spaces.map((s) => [s.id, s])));

  async function loadSpaces() {
    spaces = await listSpaces({ includeArchived: true });
  }

  async function loadEvents(reset: boolean) {
    const seq = ++loadSeq;
    const offset = reset ? 0 : events.length;
    if (reset) {
      loading = true;
    } else {
      loadingMore = true;
    }
    try {
      const batch = await listTimelineEvents({
        ...(selectedSpaceId ? { spaceId: selectedSpaceId } : {}),
        ...(selectedType ? { type: selectedType } : {}),
        offset,
        limit: PAGE_SIZE + 1
      });
      if (seq !== loadSeq) return;
      hasMore = batch.length > PAGE_SIZE;
      const sliced = batch.slice(0, PAGE_SIZE);
      events = reset ? sliced : [...events, ...sliced];
    } finally {
      if (seq === loadSeq) {
        loading = false;
        loadingMore = false;
      }
    }
  }

  $effect(() => {
    void loadSpaces();
    const unsubSpaces = onSpacesChanged(() => {
      void loadSpaces();
    });
    const unsubTimeline = onTimelineChanged(() => {
      void loadEvents(true);
    });
    return () => {
      unsubSpaces();
      unsubTimeline();
    };
  });

  $effect(() => {
    // Re-run whenever filter values change.
    selectedSpaceId;
    selectedType;
    confirmClear = false;
    void loadEvents(true);
  });

  function formatDateKey(ts: number): string {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatGroupHeading(dateKey: string): string {
    const today = new Date();
    const todayKey = formatDateKey(today.getTime());
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const yesterdayKey = formatDateKey(yesterday.getTime());

    const [yStr, mStr, dStr] = dateKey.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const d = Number(dStr);
    const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const wd = weekdayNames[new Date(y, m - 1, d).getDay()];

    if (dateKey === todayKey) return `今天 · ${m}月${d}日 ${wd}`;
    if (dateKey === yesterdayKey) return `昨天 · ${m}月${d}日 ${wd}`;
    if (y === today.getFullYear()) return `${m}月${d}日 · ${wd}`;
    return `${y}年${m}月${d}日 · ${wd}`;
  }

  function formatClock(ts: number): string {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds} 秒`;
    const mins = Math.floor(seconds / 60);
    const rem = seconds % 60;
    if (mins < 60) return rem > 0 ? `${mins} 分 ${rem} 秒` : `${mins} 分钟`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hours} 小时 ${remMins} 分` : `${hours} 小时`;
  }

  interface MetricBadge {
    label: string;
    tone: Tone;
  }

  function extractBadges(ev: TimelineEvent): MetricBadge[] {
    const badges: MetricBadge[] = [];
    const meta = ev.meta ?? {};

    if (typeof ev.durationSeconds === 'number' && ev.durationSeconds > 0) {
      badges.push({ label: formatDuration(ev.durationSeconds), tone: 'neutral' });
    }

    const masteryBefore = typeof meta.masteryBefore === 'number' ? meta.masteryBefore : null;
    const masteryAfter = typeof meta.masteryAfter === 'number' ? meta.masteryAfter : null;
    const masteryDelta = typeof meta.masteryDelta === 'number' ? meta.masteryDelta : null;
    const masteryScore = typeof meta.masteryScore === 'number' ? meta.masteryScore : null;

    if (masteryBefore !== null && masteryAfter !== null) {
      const delta = Math.round(masteryAfter - masteryBefore);
      const sign = delta > 0 ? '+' : '';
      badges.push({
        label: `掌握度 ${Math.round(masteryBefore)}% → ${Math.round(masteryAfter)}% (${sign}${delta}%)`,
        tone: delta >= 0 ? 'success' : 'accent'
      });
    } else if (masteryDelta !== null) {
      const sign = masteryDelta > 0 ? '+' : '';
      badges.push({
        label: `掌握度 ${sign}${Math.round(masteryDelta)}%`,
        tone: masteryDelta >= 0 ? 'success' : 'accent'
      });
    } else if (masteryScore !== null) {
      badges.push({ label: `掌握度 ${Math.round(masteryScore)}%`, tone: 'primary' });
    }

    const score = typeof meta.score === 'number' ? meta.score : null;
    const totalPoints = typeof meta.totalPoints === 'number' ? meta.totalPoints : null;
    const accuracy = typeof meta.accuracy === 'number' ? meta.accuracy : null;
    if (score !== null && totalPoints !== null && totalPoints > 0) {
      badges.push({ label: `得分 ${Math.round(score * 10) / 10} / ${totalPoints}`, tone: 'success' });
    } else if (score !== null) {
      badges.push({ label: `得分 ${Math.round(score * 10) / 10}`, tone: 'success' });
    }
    if (accuracy !== null) {
      const pct = accuracy <= 1 && accuracy > 0 ? Math.round(accuracy * 100) : Math.round(accuracy);
      badges.push({ label: `正确率 ${pct}%`, tone: pct >= 70 ? 'success' : 'accent' });
    }

    const page = typeof meta.page === 'number' ? meta.page : null;
    const pageCount = typeof meta.pageCount === 'number' ? meta.pageCount : null;
    if (page !== null && page > 0) {
      badges.push({ label: `第 ${page} 页`, tone: 'primary' });
    } else if (pageCount !== null && pageCount > 0) {
      badges.push({ label: `共 ${pageCount} 页`, tone: 'neutral' });
    }

    const words =
      typeof meta.wordsRead === 'number'
        ? meta.wordsRead
        : typeof meta.words === 'number'
          ? meta.words
          : null;
    if (words !== null && words > 0) {
      badges.push({ label: `${words.toLocaleString()} 词`, tone: 'primary' });
    }

    if (typeof meta.target === 'string' && meta.target) {
      badges.push({ label: `目标 ${meta.target.toUpperCase()}`, tone: 'neutral' });
    }

    if (typeof meta.rating === 'number') {
      const ratingLabels: Record<number, string> = { 1: '重来', 2: '困难', 3: '良好', 4: '简单' };
      const rLabel = ratingLabels[meta.rating];
      if (rLabel) badges.push({ label: `自评 · ${rLabel}`, tone: meta.rating >= 3 ? 'success' : 'accent' });
    }

    return badges.slice(0, 4);
  }

  function jumpLabel(ev: TimelineEvent): string {
    if (ev.type === 'flashcard_created' || ev.type === 'flashcard_reviewed') {
      if (ev.entityId?.trim()) return '查看原卡';
      return ev.spaceId ? '查看课程闪卡' : '查看闪卡';
    }
    return '直达页面';
  }

  let groupedEvents = $derived.by(() => {
    const groups: Array<{ dateKey: string; heading: string; items: TimelineEvent[] }> = [];
    const byDate = new Map<string, TimelineEvent[]>();
    for (const ev of events) {
      const key = formatDateKey(ev.createdAt);
      const list = byDate.get(key) ?? [];
      list.push(ev);
      byDate.set(key, list);
    }
    for (const [dateKey, items] of byDate.entries()) {
      groups.push({ dateKey, heading: formatGroupHeading(dateKey), items });
    }
    return groups;
  });

  function resetFilters() {
    selectedSpaceId = '';
    selectedType = '';
  }

  async function handleClearConfirm() {
    if (clearing) return;
    clearing = true;
    notice = null;
    try {
      const removed = await clearTimeline(selectedSpaceId || undefined);
      confirmClear = false;
      notice = {
        kind: 'success',
        text:
          removed > 0
            ? `已清空 ${removed} 条${selectedSpaceId ? '该课程' : '全部'}学习足迹。`
            : '当前范围没有可清空的足迹记录。'
      };
      await loadEvents(true);
    } catch (err) {
      notice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '清空足迹失败，请稍后重试。'
      };
    } finally {
      clearing = false;
    }
  }
</script>

<div class="page">
  <header class="page-head">
    <div class="head-main">
      <h1 class="page-title">
        学习足迹
        {#if !loading && events.length > 0}
          <small>已显示 {events.length}{hasMore ? '+' : ''} 条</small>
        {/if}
      </h1>
      <p class="page-subtitle">
        按日期倒序记录阅读、摘录、闪卡复习、模考诊断与知识演进，点击任意足迹直达原位置。
      </p>
    </div>

    <div class="head-actions">
      <button type="button" class="btn btn-sm" onclick={() => onNavigate('#/footprints?tab=stats')}><Icon name="analytics" size={16} />
        学习数据
      </button>
      {#if events.length > 0}
        <button
          type="button"
          class="btn btn-sm btn-danger"
          onclick={() => {
            confirmClear = !confirmClear;
            notice = null;
          }}
        >
          <Icon name="trash" size={14} />
          <span>{selectedSpaceId ? '清空该课程足迹' : '清空足迹'}</span>
        </button>
      {/if}
    </div>
  </header>

  {#if confirmClear}
    <div class="confirm-bar" role="alert">
      <div class="confirm-text">
        确认要清空{selectedSpaceId
          ? `「${spaceMap.get(selectedSpaceId)?.name ?? '所选课程'}」的`
          : '全站所有'}学习足迹记录吗？此操作仅清除时间线日志，不会删除文章、闪卡或错题数据，但清空后不可撤销。
      </div>
      <div class="confirm-actions">
        <button type="button" class="btn btn-sm" onclick={() => (confirmClear = false)}>取消</button>
        <button
          type="button"
          class="btn btn-sm btn-danger"
          disabled={clearing}
          onclick={() => void handleClearConfirm()}
        ><Icon name="trash" size={16} />
          {clearing ? '正在清空…' : '确认清空'}
        </button>
      </div>
    </div>
  {/if}

  {#if notice}
    <div
      class="alert notice-box"
      class:alert-success={notice.kind === 'success'}
      class:alert-error={notice.kind === 'error'}
      role={notice.kind === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </div>
  {/if}

  <!-- Filters -->
  <section class="tile-card filter-bar" aria-label="筛选学习足迹" data-tour="timeline-filter">
    <div class="filter-row">
      <div class="filter-select-group">
        <label class="filter-label" for="timeline-space-filter">课程</label>
        <select id="timeline-space-filter" class="field-select compact-select" bind:value={selectedSpaceId}>
          <option value="">全部课程</option>
          {#each spaces as sp (sp.id)}
            <option value={sp.id}>
              {sp.name}{sp.status === 'archived' ? '（已归档）' : ''}
            </option>
          {/each}
        </select>
      </div>

      <div class="filter-select-group">
        <label class="filter-label" for="timeline-type-filter">事件类型</label>
        <select id="timeline-type-filter" class="field-select compact-select" bind:value={selectedType}>
          <option value="">全部事件类型</option>
          {#each ALL_TYPES as t (t)}
            <option value={t}>{EVENT_META[t].label}</option>
          {/each}
        </select>
      </div>

      {#if selectedSpaceId || selectedType}
        <button type="button" class="btn btn-ghost btn-sm reset-btn" onclick={resetFilters}><Icon name="rotate" size={16} />
          重置筛选
        </button>
      {/if}
    </div>

    <div class="type-chips" role="group" aria-label="快捷按事件类型筛选">
      <button
        type="button"
        class="chip"
        class:is-active={selectedType === ''}
        onclick={() => (selectedType = '')}
      >
        全部
      </button>
      {#each QUICK_TYPES as type (type)}
        <button
          type="button"
          class="chip"
          class:is-active={selectedType === type}
          onclick={() => (selectedType = selectedType === type ? '' : type)}
        >
          {EVENT_META[type].label}
        </button>
      {/each}
    </div>
  </section>

  <!-- Feed -->
  {#if loading}
    <div class="empty-state tile-card" role="status">
      <p class="empty-title">正在加载学习足迹…</p>
    </div>
  {:else if groupedEvents.length === 0}
    <div class="empty-state tile-card">
      <div class="empty-icon" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15.5 14" />
        </svg>
      </div>
      <h2 class="empty-title">
        {selectedSpaceId || selectedType ? '当前筛选条件下暂无足迹' : '还没有学习足迹'}
      </h2>
      <p class="empty-desc">
        {selectedSpaceId || selectedType
          ? '试试切换其他课程或清空类型筛选。'
          : '导入阅读材料、记录摘录、完成复习或模拟测验后，这里会自动串联起你的学习历程。'}
      </p>
      <div class="empty-actions">
        {#if selectedSpaceId || selectedType}
          <button type="button" class="btn btn-primary" onclick={resetFilters}><Icon name="footprints" size={16} />查看全部足迹</button>
        {:else}
          <button type="button" class="btn btn-primary" onclick={() => onNavigate('#/reading')}><Icon name="library" size={16} />去阅读</button>
          <button type="button" class="btn" onclick={() => onNavigate('#/spaces')}><Icon name="lesson" size={16} />打开课程</button>
        {/if}
      </div>
    </div>
  {:else}
    <div class="timeline-groups" data-tour="timeline-groups">
      {#each groupedEvents as group (group.dateKey)}
        <section class="day-group" aria-labelledby="day-{group.dateKey}">
          <div class="day-header">
            <h2 id="day-{group.dateKey}" class="day-title">{group.heading}</h2>
            <span class="day-count">{group.items.length} 条记录</span>
          </div>

          <ol class="event-list">
            {#each group.items as ev (ev.id)}
              {@const metaInfo = EVENT_META[ev.type] ?? EVENT_META.custom}
              {@const badges = extractBadges(ev)}
              {@const route = resolveEventRoute(ev)}
              {@const sp = ev.spaceId ? spaceMap.get(ev.spaceId) : undefined}
              <li class="event-row">
                <div class="rail" aria-hidden="true">
                  <span class="node-dot tone-{metaInfo.tone}"></span>
                  <span class="rail-line"></span>
                </div>

                {#if route}
                  <button
                    type="button"
                    class="event-card is-clickable"
                    onclick={() => onNavigate(route)}
                  >
                    <div class="event-top">
                      <div class="event-tags">
                        <span class="type-pill tone-{metaInfo.tone}">{metaInfo.label}</span>
                        {#if sp}
                          <span class="space-pill">{sp.name}</span>
                        {/if}
                      </div>
                      <time class="event-time" title={formatRelativeTime(ev.createdAt)}>
                        {formatClock(ev.createdAt)} · {formatRelativeTime(ev.createdAt)}
                      </time>
                    </div>

                    <div class="event-body">
                      <h3 class="event-title">{ev.title}</h3>
                      {#if ev.detail}
                        <p class="event-detail">{ev.detail}</p>
                      {/if}
                    </div>

                    <div class="event-foot">
                      <div class="metric-badges">
                        {#each badges as b}
                          <span class="metric-badge tone-{b.tone}">{b.label}</span>
                        {/each}
                      </div>
                      <span class="jump-hint">
                        <span>{jumpLabel(ev)}</span>
                        <Icon name="external" size={13} />
                      </span>
                    </div>
                  </button>
                {:else}
                  <article class="event-card">
                    <div class="event-top">
                      <div class="event-tags">
                        <span class="type-pill tone-{metaInfo.tone}">{metaInfo.label}</span>
                        {#if sp}
                          <span class="space-pill">{sp.name}</span>
                        {/if}
                      </div>
                      <time class="event-time" title={formatRelativeTime(ev.createdAt)}>
                        {formatClock(ev.createdAt)} · {formatRelativeTime(ev.createdAt)}
                      </time>
                    </div>

                    <div class="event-body">
                      <h3 class="event-title">{ev.title}</h3>
                      {#if ev.detail}
                        <p class="event-detail">{ev.detail}</p>
                      {/if}
                    </div>

                    {#if badges.length > 0}
                      <div class="event-foot">
                        <div class="metric-badges">
                          {#each badges as b}
                            <span class="metric-badge tone-{b.tone}">{b.label}</span>
                          {/each}
                        </div>
                      </div>
                    {/if}
                  </article>
                {/if}
              </li>
            {/each}
          </ol>
        </section>
      {/each}
    </div>

    {#if hasMore}
      <div class="load-more-wrap">
        <button
          type="button"
          class="btn"
          disabled={loadingMore}
          onclick={() => void loadEvents(false)}
        ><Icon name="footprints" size={16} />
          {loadingMore ? '正在加载更多…' : '加载更多足迹'}
        </button>
      </div>
    {/if}
  {/if}
</div>

<style>
  .page {
    max-width: var(--content-max, 1680px);
    width: 100%;
    margin: 0 auto;
    padding: 28px var(--page-gutter, 48px) 72px;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
    flex-wrap: wrap;
  }

  .page-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(32px, 3.2vw, 43.7px); line-height: 1.1;
    font-weight: 700;
    letter-spacing: -0.015em;
    color: var(--ink);
    display: flex;
    align-items: baseline;
    gap: 10px;
  }

  .page-title small {
    font-family: var(--sans);
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-3);
  }

  .page-subtitle {
    margin: 6px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .confirm-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 12px 16px;
    margin-bottom: 16px;
    border-radius: 12px;
    background: var(--danger-wash);
    border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
    color: var(--danger);
    font-size: 13.5px;
    flex-wrap: wrap;
  }

  .confirm-text {
    flex: 1;
    min-width: 220px;
    line-height: 1.5;
  }

  .confirm-actions {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }

  .notice-box {
    margin-bottom: 16px;
  }

  .filter-bar {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 24px;
  }

  .filter-row {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    flex-wrap: wrap;
  }

  .filter-select-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 190px;
    flex: 1;
    max-width: 260px;
  }

  .filter-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .compact-select {
    padding: 7px 11px;
    font-size: 13.5px;
  }

  .reset-btn {
    margin-left: auto;
  }

  .type-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .chip {
    padding: 4px 12px;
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

  .chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .timeline-groups {
    display: flex;
    flex-direction: column;
    gap: 26px;
  }

  .day-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
  }

  .day-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    color: var(--ink);
  }

  .day-count {
    font-size: 12px;
    color: var(--ink-3);
    background: var(--paper-2);
    border: 1px solid var(--rule);
    padding: 2px 10px;
    border-radius: 99px;
  }

  .event-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .event-row {
    display: grid;
    grid-template-columns: 24px 1fr;
    gap: 12px;
    align-items: stretch;
  }

  .rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-top: 18px;
  }

  .node-dot {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    flex-shrink: 0;
    border: 2px solid var(--card);
    box-shadow: 0 0 0 2px var(--rule);
    background: var(--green-700);
  }

  .node-dot.tone-primary {
    background: var(--green-700);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--green-700) 28%, transparent);
  }

  .node-dot.tone-accent {
    background: var(--brass);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--brass) 30%, transparent);
  }

  .node-dot.tone-success {
    background: var(--success);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--success) 28%, transparent);
  }

  .node-dot.tone-neutral {
    background: var(--ink-3);
  }

  .rail-line {
    width: 2px;
    flex: 1;
    background: var(--rule);
    margin-top: 6px;
    border-radius: 2px;
  }

  .event-row:last-child .rail-line {
    background: linear-gradient(180deg, var(--rule), transparent);
  }

  .event-card {
    width: 100%;
    text-align: left;
    margin-bottom: 12px;
    padding: 14px 18px;
    border-radius: 14px;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition:
      border-color var(--duration-fast) ease,
      transform var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .event-card.is-clickable:hover {
    border-color: var(--green-700);
    transform: translateY(-1px);
  }

  .event-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .event-tags {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .type-pill {
    font-size: 11.5px;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: 99px;
  }

  .type-pill.tone-primary {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .type-pill.tone-accent {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .type-pill.tone-success {
    background: var(--success-wash);
    color: var(--success);
  }

  .type-pill.tone-neutral {
    background: var(--paper-2);
    color: var(--ink-2);
    border: 1px solid var(--rule);
  }

  .space-pill {
    font-size: 11.5px;
    font-weight: 500;
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .event-time {
    font-size: 12px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .event-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.45;
  }

  .event-detail {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.55;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .event-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 2px;
  }

  .metric-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .metric-badge {
    font-size: 11.5px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--paper-2);
    color: var(--ink-2);
    border: 1px solid var(--rule);
  }

  .metric-badge.tone-success {
    background: var(--success-wash);
    color: var(--success);
    border-color: color-mix(in srgb, var(--success) 25%, transparent);
  }

  .metric-badge.tone-accent {
    background: var(--brass-wash);
    color: var(--brass-ink);
    border-color: color-mix(in srgb, var(--brass) 25%, transparent);
  }

  .metric-badge.tone-primary {
    background: var(--green-wash);
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 25%, transparent);
  }

  .jump-hint {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 500;
    color: var(--green-700);
  }

  .load-more-wrap {
    margin-top: 18px;
    display: flex;
    justify-content: center;
  }

  .empty-state {
    padding: 44px 24px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .empty-icon {
    width: 52px;
    height: 52px;
    border-radius: 14px;
    background: var(--green-wash);
    color: var(--green-700);
    display: grid;
    place-items: center;
    margin-bottom: 4px;
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 19px;
    color: var(--ink);
  }

  .empty-desc {
    margin: 0;
    max-width: 460px;
    font-size: 14px;
    color: var(--ink-2);
  }

  .empty-actions {
    margin-top: 8px;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: center;
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 40px;
    }

    .page-title {
      font-size: 24px;
    }

    .filter-select-group {
      max-width: none;
    }

    .event-card {
      padding: 12px 14px;
    }
  }
</style>

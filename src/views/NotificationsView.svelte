<script module lang="ts">
  import type { AppNotification } from '../lib';

  function resolveReviewDueFallback(item: AppNotification): string {
    if (item.dedupeKey?.startsWith('review_due_words:')) return '#/review?tab=words';
    if (item.dedupeKey?.startsWith('review_due_cards:')) return '#/review?tab=cards';
    const text = `${item.title ?? ''} ${item.message ?? ''}`;
    if (text.includes('闪卡') || text.includes('卡片')) return '#/review?tab=cards';
    return '#/review?tab=words';
  }

  function resolveFallbackByType(item: AppNotification): string {
    switch (item.type) {
      case 'review_due':
        return resolveReviewDueFallback(item);
      case 'task_due':
        return item.spaceId ? `#/spaces/${encodeURIComponent(item.spaceId)}?tab=plan` : '#/spaces';
      case 'exam_upcoming':
        return item.spaceId ? `#/spaces/${encodeURIComponent(item.spaceId)}` : '#/spaces';
      case 'budget_warning':
        return '#/settings?tab=ai';
      case 'system':
        if (item.dedupeKey?.startsWith('background:')) return '#/notifications?tab=tasks';
        return '#/settings?tab=ai';
      case 'backup_reminder':
        return '#/settings?tab=backup';
      case 'memory_candidate':
        return item.spaceId ? `#/spaces/${encodeURIComponent(item.spaceId)}?tab=memory` : '#/spaces';
      case 'sync_status':
        return '#/settings?tab=account';
      default:
        return item.articleId
          ? `#/read/${encodeURIComponent(item.articleId)}`
          : item.spaceId
            ? `#/spaces/${encodeURIComponent(item.spaceId)}`
            : '#/reading';
    }
  }

  function encodeQuery(pairs: Array<[string, string | undefined]>): string {
    return pairs
      .filter(([, v]) => Boolean(v?.trim()))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v!.trim())}`)
      .join('&');
  }

  function parseNotificationRoute(raw: string): { path: string; params: URLSearchParams } | null {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('#/') && !trimmed.startsWith('/')) return null;
    if (/[\s{}[\]"]/.test(trimmed.split('?')[0] ?? '')) return null;
    const withoutHash = trimmed.replace(/^#/, '');
    const qIdx = withoutHash.indexOf('?');
    const path = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash).replace(/\/+$/, '') || '/';
    const query = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '';
    return { path, params: new URLSearchParams(query) };
  }

  export function resolveNotificationRoute(item: AppNotification): string {
    if (typeof item.actionRoute === 'string' && item.actionRoute.trim()) {
      const parsed = parseNotificationRoute(item.actionRoute);
      if (parsed) {
        const { path, params } = parsed;

        // Bare /review on legacy review_due alerts must not return bare #/review
        if (path === '/review' && !params.get('tab') && item.type === 'review_due') {
          return resolveReviewDueFallback(item);
        }

        // Legacy /spaces/<id>?tab=flashcards -> /review?tab=cards&space=<id>
        if (path.startsWith('/spaces/') && params.get('tab') === 'flashcards') {
          const spaceSeg = decodeURIComponent(path.slice('/spaces/'.length).split('/')[0] ?? '') || item.spaceId;
          const card = params.get('card')?.trim();
          const qs = encodeQuery([
            ['tab', 'cards'],
            ['space', spaceSeg],
            ['card', card]
          ]);
          return `#/review?${qs}`;
        }

        // Legacy /spaces/<id>?tab=exams&wrong=<wid> -> /spaces/<id>?tab=wrongs&wrong=<wid>
        if (path.startsWith('/spaces/') && params.get('tab') === 'exams' && params.get('wrong')) {
          params.set('tab', 'wrongs');
          return `#${path}?${encodeQuery([...params.entries()])}`;
        }

        // Dead /chat/<sessionId> -> redirect to article or space chat if known, else type fallback
        if (path.startsWith('/chat/')) {
          const sid = decodeURIComponent(path.slice('/chat/'.length).split('/')[0] ?? '');
          if (sid && item.articleId) {
            return `#/read/${encodeURIComponent(item.articleId)}?tab=chat&session=${encodeURIComponent(sid)}`;
          }
          if (sid && item.spaceId) {
            return `#/spaces/${encodeURIComponent(item.spaceId)}?tab=chat&session=${encodeURIComponent(sid)}`;
          }
          return resolveFallbackByType(item);
        }

        // Never drop to Today (#/) when an explicit notification target exists
        if (path !== '/') {
          const qs = encodeQuery([...params.entries()]);
          return `#${path}${qs ? `?${qs}` : ''}`;
        }
      }
    }
    return resolveFallbackByType(item);
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import {
    dismissNotification,
    listIceTasks,
    listNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    notificationCategory,
    onIceTasksChanged,
    onNotificationsChanged,
    refreshNotifications,
    sortNotificationsByLevel,
    updateSpace,
    type NotificationCategory,
    type NotificationLevel,
    type NotificationType
  } from '../lib';
  import { formatRelativeTime } from '../components/format';
  import IceTasksPane from '../components/ice/IceTasksPane.svelte';
  import Icon from '../components/Icon.svelte';
  import SegmentedTabs from '../components/motion/SegmentedTabs.svelte';
  import Guide from '../components/Guide.svelte';

  interface Props {
    initialTab?: 'alerts' | 'tasks';
    onNavigate: (hash: string) => void;
    onUpdated?: () => void;
  }

  let { initialTab = 'alerts', onNavigate, onUpdated }: Props = $props();

  const TYPE_LABELS: Record<NotificationType, string> = {
    review_due: '复习到期',
    task_due: '任务截止',
    exam_upcoming: '考试倒计时',
    budget_warning: '预算预警',
    system: '模型异常 / 系统',
    backup_reminder: '备份提醒',
    memory_candidate: '记忆候选',
    sync_status: '同步状态'
  };

  const CATEGORY_ORDER: NotificationCategory[] = [
    'study',
    'course',
    'ai',
    'background',
    'system'
  ];

  const CATEGORY_LABELS: Record<NotificationCategory, string> = {
    study: '学习任务',
    course: '考试与课程',
    ai: 'AI 与预算',
    background: '后台任务',
    system: '系统与数据'
  };

  const CATEGORY_ICONS: Record<NotificationCategory, 'lesson' | 'exam' | 'sparkles' | 'clock' | 'settings'> = {
    study: 'lesson',
    course: 'exam',
    ai: 'sparkles',
    background: 'clock',
    system: 'settings'
  };

  const LEVEL_ORDER: NotificationLevel[] = ['urgent', 'warning', 'info', 'success'];

  const LEVEL_LABELS: Record<NotificationLevel, string> = {
    urgent: '紧急',
    warning: '注意',
    info: '提示',
    success: '完成'
  };

  const LEVEL_HINTS: Record<NotificationLevel, string> = {
    urgent: '需要尽快处理',
    warning: '近期留意',
    info: '了解即可',
    success: '已完成'
  };

  let section = $state<'alerts' | 'tasks'>(untrack(() => (initialTab === 'tasks' ? 'tasks' : 'alerts')));
  let lastInitialTab = untrack(() => initialTab);
  let activeTaskCount = $state(0);
  let items = $state<AppNotification[]>([]);
  let loading = $state(true);
  let refreshing = $state(false);
  let activeTab = $state<'all' | 'unread'>('all');
  let selectedCategory = $state<NotificationCategory | ''>('');
  let selectedLevel = $state<NotificationLevel | ''>('');
  let statusBanner = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

  $effect(() => {
    if (initialTab !== lastInitialTab) {
      lastInitialTab = initialTab;
      section = initialTab === 'tasks' ? 'tasks' : 'alerts';
    }
  });

  async function refreshTaskCount() {
    try {
      const list = await listIceTasks({ includeCompleted: false });
      activeTaskCount = list.length;
    } catch {
      activeTaskCount = 0;
    }
  }

  let unreadCount = $derived(items.filter((n) => !n.read).length);
  let sectionTabItems = $derived([
    {
      key: 'alerts',
      label: '提醒',
      count: unreadCount > 0 ? unreadCount : null,
      countClass: 'section-num'
    },
    {
      key: 'tasks',
      label: '任务',
      count: activeTaskCount > 0 ? activeTaskCount : null,
      countClass: 'section-num'
    }
  ]);

  let visibleItems = $derived.by(() => {
    const filtered = items.filter((n) => {
      if (activeTab === 'unread' && n.read) return false;
      if (selectedCategory && notificationCategory(n) !== selectedCategory) return false;
      if (selectedLevel && n.level !== selectedLevel) return false;
      return true;
    });
    return sortNotificationsByLevel(filtered);
  });

  let groupedItems = $derived.by(() => {
    const levels = selectedLevel ? [selectedLevel] : LEVEL_ORDER;
    return levels
      .map((level) => ({
        level,
        items: visibleItems.filter((item) => item.level === level)
      }))
      .filter((group) => group.items.length > 0);
  });

  let categoryCounts = $derived.by(() => {
    const map = new Map<NotificationCategory, number>();
    for (const item of items) {
      if (activeTab === 'unread' && item.read) continue;
      if (selectedLevel && item.level !== selectedLevel) continue;
      const category = notificationCategory(item);
      map.set(category, (map.get(category) ?? 0) + 1);
    }
    return map;
  });

  let levelCounts = $derived.by(() => {
    const map = new Map<NotificationLevel, number>();
    for (const item of items) {
      if (activeTab === 'unread' && item.read) continue;
      if (selectedCategory && notificationCategory(item) !== selectedCategory) continue;
      map.set(item.level, (map.get(item.level) ?? 0) + 1);
    }
    return map;
  });

  async function loadList() {
    items = await listNotifications();
    loading = false;
  }

  async function runRefresh(silent = false) {
    if (refreshing) return;
    refreshing = true;
    if (!silent) statusBanner = null;
    try {
      items = await refreshNotifications();
      loading = false;
      onUpdated?.();
      if (!silent) {
        const unread = items.filter((i) => !i.read).length;
        statusBanner = {
          kind: 'success',
          text:
            items.length > 0
              ? `已完成重新检测，当前共 ${items.length} 条提醒（${unread} 条未读）。`
              : '已完成重新检测，目前没有待处理的提醒事项。'
        };
      }
    } catch (err) {
      if (!silent) {
        statusBanner = {
          kind: 'error',
          text: err instanceof Error ? err.message : '重新检测失败，请稍后再试。'
        };
      }
    } finally {
      refreshing = false;
    }
  }

  $effect(() => {
    let mounted = true;
    void loadList().then(() => {
      if (mounted) void runRefresh(true);
    });
    void refreshTaskCount();
    const unsub = onNotificationsChanged(() => {
      void loadList();
    });
    const unsubTasks = onIceTasksChanged(() => {
      void refreshTaskCount();
    });
    return () => {
      mounted = false;
      unsub();
      unsubTasks();
    };
  });

  function switchSection(next: 'alerts' | 'tasks') {
    section = next;
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#/notifications')) {
      const targetHash = next === 'tasks' ? '#/notifications?tab=tasks' : '#/notifications';
      if (window.location.hash !== targetHash) {
        try {
          window.history.replaceState(window.history.state, '', targetHash);
        } catch {
          // Ignore history errors in restricted environments.
        }
      }
    }
  }

  function resolveRoute(item: AppNotification): string {
    return resolveNotificationRoute(item);
  }

  function actionLabel(item: AppNotification): string {
    switch (item.type) {
      case 'review_due':
        return '前往复习';
      case 'task_due':
        return '查看计划';
      case 'exam_upcoming':
        return '进入课程';
      case 'budget_warning':
        return '前往 AI 设置';
      case 'system':
        if (item.dedupeKey?.startsWith('course_auto_archived:')) {
          return '查看课程';
        }
        if (item.dedupeKey?.startsWith('background:') || item.actionRoute?.includes('tab=tasks')) {
          return '查看任务结果';
        }
        return '前往 AI 设置';
      case 'backup_reminder':
        return '前往备份设置';
      case 'memory_candidate':
        return '审核记忆';
      default:
        return '立即查看';
    }
  }

  async function handleOpen(item: AppNotification) {
    if (!item.read) {
      await markNotificationRead(item.id);
      items = items.map((n) => (n.id === item.id ? { ...n, read: true, readAt: Date.now() } : n));
      onUpdated?.();
    }
    onNavigate(resolveRoute(item));
  }

  let restoringCourseId = $state<string | null>(null);
  let restoredNotifIds = $state<Record<string, boolean>>({});

  async function handleRestoreCourse(item: AppNotification, e: MouseEvent) {
    e.stopPropagation();
    if (!item.spaceId || restoringCourseId) return;
    restoringCourseId = item.spaceId;
    try {
      const updated = await updateSpace(item.spaceId, { status: 'active' });
      if (!updated) {
        statusBanner = { kind: 'error', text: '课程不存在或已移入回收站。' };
        return;
      }
      if (!item.read) {
        await markNotificationRead(item.id);
        items = items.map((n) => (n.id === item.id ? { ...n, read: true, readAt: Date.now() } : n));
        onUpdated?.();
      }
      restoredNotifIds = { ...restoredNotifIds, [item.id]: true };
      statusBanner = { kind: 'success', text: `已恢复课程「${updated.name}」到进行中，不会再因本次期末考自动归档。` };
    } catch {
      statusBanner = { kind: 'error', text: '恢复课程失败，请稍后重试。' };
    } finally {
      restoringCourseId = null;
    }
  }

  async function handleMarkRead(item: AppNotification, e: MouseEvent) {
    e.stopPropagation();
    if (item.read) return;
    await markNotificationRead(item.id);
    items = items.map((n) => (n.id === item.id ? { ...n, read: true, readAt: Date.now() } : n));
    onUpdated?.();
  }

  async function handleDismiss(item: AppNotification, e: MouseEvent) {
    e.stopPropagation();
    await dismissNotification(item.id);
    items = items.filter((n) => n.id !== item.id);
    onUpdated?.();
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0) return;
    const count = await markAllNotificationsRead();
    const now = Date.now();
    items = items.map((n) => (n.read ? n : { ...n, read: true, readAt: now }));
    onUpdated?.();
    if (count > 0) {
      statusBanner = { kind: 'success', text: `已将 ${count} 条提醒全部标为已读。` };
    }
  }
</script>

<div class="page">
  <header class="page-head" data-tour="notif-head">
    <div class="head-main">
      <h1 class="page-title">
        {section === 'tasks' ? '任务与计划' : '消息提醒'}
        {#if section === 'alerts' && unreadCount > 0}
          <span class="unread-badge">{unreadCount} 未读</span>
        {/if}
        <Guide id="notifications" />
      </h1>
      <p class="page-subtitle">
        {section === 'tasks'
          ? '统一查看 Ice 后台定时与周期计划，以及可继续的课程、备考、英语练习与中断任务。'
          : '按紧急程度分级、按学习任务 / 考试课程 / AI 预算 / 后台任务 / 系统分类整理，自动监测任务截止、考试倒计时、预算阈值与模型异常。'}
      </p>
    </div>

    {#if section === 'alerts'}
      <div class="head-actions">
        <button
          type="button"
          class="btn btn-sm"
          disabled={refreshing}
          onclick={() => void runRefresh(false)}
        >
          <span class:spin={refreshing} class="icon-wrap">
            <Icon name="sync" size={14} />
          </span>
          <span>{refreshing ? '检测中…' : '重新检测'}</span>
        </button>

        <button
          type="button"
          class="btn btn-sm btn-primary"
          disabled={unreadCount === 0}
          onclick={() => void handleMarkAllRead()}
        >
          <Icon name="check" size={14} />
          <span>全部标为已读</span>
        </button>
      </div>
    {/if}
  </header>

  <SegmentedTabs
    items={sectionTabItems}
    value={section}
    ariaLabel="通知中心分区"
    role="tablist"
    dataTour="notif-sections"
    class="section-switch v-tabs"
    itemClass="section-tab v-tab"
    onSelect={(key) => switchSection(key as 'alerts' | 'tasks')}
  />

  {#if section === 'tasks'}
    <IceTasksPane {onNavigate} onCountChange={(n) => (activeTaskCount = n)} />
  {:else}
  {#if statusBanner}
    <div
      class="alert status-banner"
      class:alert-success={statusBanner.kind === 'success'}
      class:alert-error={statusBanner.kind === 'error'}
      role={statusBanner.kind === 'error' ? 'alert' : 'status'}
    >
      {statusBanner.text}
    </div>
  {/if}

  <!-- Filter toolbar -->
  <div class="toolbar" data-tour="notif-filters">
    <div class="filter-row">
      <SegmentedTabs
        items={[
          { key: 'all', label: '全部', count: items.length },
          { key: 'unread', label: '未读', count: unreadCount }
        ]}
        value={activeTab}
        ariaLabel="提醒状态筛选"
        role="tablist"
        class="tab-group"
        itemClass="tab-btn"
        onSelect={(key) => (activeTab = key as 'all' | 'unread')}
      />

      <div class="level-filter" role="group" aria-label="按提醒级别筛选">
        <button
          type="button"
          class="level-pill is-all"
          class:is-active={selectedLevel === ''}
          aria-pressed={selectedLevel === ''}
          onclick={() => (selectedLevel = '')}
        >
          全部级别
        </button>
        {#each LEVEL_ORDER as level (level)}
          {@const cnt = levelCounts.get(level) ?? 0}
          <button
            type="button"
            class="level-pill level-{level}"
            class:is-active={selectedLevel === level}
            aria-pressed={selectedLevel === level}
            onclick={() => (selectedLevel = selectedLevel === level ? '' : level)}
          >
            <span class="level-dot" aria-hidden="true"></span>
            <span>{LEVEL_LABELS[level]}</span>
            <span class="chip-num">{cnt}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="type-filters" role="group" aria-label="按提醒分类筛选">
      <button
        type="button"
        class="filter-chip"
        class:is-active={selectedCategory === ''}
        onclick={() => (selectedCategory = '')}
      >
        全部分类
      </button>
      {#each CATEGORY_ORDER as cat (cat)}
        {@const cnt = categoryCounts.get(cat) ?? 0}
        <button
          type="button"
          class="filter-chip cat-{cat}"
          class:is-active={selectedCategory === cat}
          onclick={() => (selectedCategory = selectedCategory === cat ? '' : cat)}
        >
          <Icon name={CATEGORY_ICONS[cat]} size={13} />
          <span>{CATEGORY_LABELS[cat]}</span>
          {#if cnt > 0}
            <span class="chip-num">{cnt}</span>
          {/if}
        </button>
      {/each}
    </div>
  </div>

  <!-- Notification List -->
  {#if loading}
    <div class="empty-card tile-card" role="status">
      <p class="empty-title">正在读取提醒列表…</p>
    </div>
  {:else if visibleItems.length === 0}
    <div class="empty-card tile-card">
      <div class="empty-icon" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      </div>
      <h2 class="empty-title">
        {activeTab === 'unread'
          ? '没有未读提醒'
          : selectedCategory || selectedLevel
            ? '当前筛选下暂无提醒'
            : '一切井然有序'}
      </h2>
      <p class="empty-desc">
        {activeTab === 'unread'
          ? '所有待办提醒都已查看完毕，可切换至「全部」回看历史提醒。'
          : '点击右上角「重新检测」可立即扫描最新复习队列、学习计划与预算状态。'}
      </p>
      {#if activeTab === 'unread' || selectedCategory || selectedLevel}
        <button
          type="button"
          class="btn btn-sm"
          onclick={() => {
            activeTab = 'all';
            selectedCategory = '';
            selectedLevel = '';
          }}
        ><Icon name="bell" size={16} />
          查看全部提醒
        </button>
      {/if}
    </div>
  {:else}
    <ul class="notif-list" data-tour="notif-list">
      {#each groupedItems as group (group.level)}
        <li class="notif-group-head" data-notif-group={group.level}>
          <span class="level-badge level-{group.level}">{LEVEL_LABELS[group.level]}</span>
          <span class="group-hint">{LEVEL_HINTS[group.level]}</span>
          <span class="group-count">{group.items.length} 条</span>
        </li>
        {#each group.items as item (item.id)}
          {@const category = notificationCategory(item)}
          <li
            class="notif-card level-{item.level}"
            class:is-unread={!item.read}
          >
            <div class="level-stripe" aria-hidden="true"></div>

            <button
              type="button"
              class="notif-main"
              onclick={() => void handleOpen(item)}
            >
              <div class="notif-meta">
                {#if !item.read}
                  <span class="unread-dot" aria-label="未读"></span>
                {/if}
                <span class="level-badge level-{item.level}">{LEVEL_LABELS[item.level]}</span>
                <span class="cat-badge cat-{category}">
                  <Icon name={CATEGORY_ICONS[category]} size={12} />
                  {CATEGORY_LABELS[category]}
                </span>
                <span class="type-badge">{TYPE_LABELS[item.type] ?? item.type}</span>
                <time class="notif-time">{formatRelativeTime(item.createdAt)}</time>
              </div>

              <h2 class="notif-title">{item.title}</h2>
              <p class="notif-msg">{item.message}</p>

              <div class="notif-cta">
                <span>{actionLabel(item)}</span>
                <Icon name="external" size={13} />
              </div>
            </button>

            <div class="notif-actions">
              {#if item.dedupeKey?.startsWith('course_auto_archived:') && item.spaceId && !restoredNotifIds[item.id]}
                <button
                  type="button"
                  class="btn btn-sm restore-course-btn"
                  data-restore-course={item.spaceId}
                  disabled={restoringCourseId === item.spaceId}
                  onclick={(e) => void handleRestoreCourse(item, e)}
                >
                  {restoringCourseId === item.spaceId ? '恢复中…' : '一键恢复课程'}
                </button>
              {/if}
              {#if !item.read}
                <button
                  type="button"
                  class="icon-btn"
                  title="标为已读"
                  aria-label="标为已读"
                  onclick={(e) => void handleMarkRead(item, e)}
                >
                  <Icon name="check" size={16} />
                </button>
              {/if}
              <button
                type="button"
                class="icon-btn dismiss-btn"
                title="忽略此提醒"
                aria-label="忽略此提醒"
                onclick={(e) => void handleDismiss(item, e)}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          </li>
        {/each}
      {/each}
    </ul>
  {/if}
  {/if}
</div>

<style>
  .page {
    max-width: var(--content-max);
    width: 100%;
    margin: 0 auto;
    padding: 28px var(--page-gutter, 48px) 72px;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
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
    align-items: center;
    gap: 10px;
  }

  .unread-badge {
    font-family: var(--sans);
    font-size: 12px;
    font-weight: 700;
    padding: 2px 10px;
    border-radius: 99px;
    background: var(--danger-wash);
    color: var(--danger);
    border: 1px solid color-mix(in srgb, var(--danger) 28%, transparent);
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

  .icon-wrap {
    display: inline-flex;
  }

  .spin {
    animation: spin-rot 0.8s linear infinite;
  }

  @keyframes spin-rot {
    to {
      transform: rotate(360deg);
    }
  }

  .status-banner {
    margin-bottom: 16px;
  }





  .section-num {
    font-size: 11.5px;
    padding: 0 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--paper) 85%, transparent);
    color: var(--ink-3);
    font-weight: 600;
  }

  .toolbar {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 20px;
  }

  .filter-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .level-filter {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .level-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 11px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 550;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .level-pill:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .level-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ink-3);
  }

  .level-pill.level-urgent .level-dot {
    background: var(--danger);
  }

  .level-pill.level-warning .level-dot {
    background: var(--brass);
  }

  .level-pill.level-info .level-dot {
    background: var(--green-700);
  }

  .level-pill.level-success .level-dot {
    background: var(--success);
  }

  .level-pill.is-active {
    background: var(--paper-2);
    border-color: var(--rule-strong);
    color: var(--ink);
    font-weight: 650;
  }

  .level-pill.level-urgent.is-active {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 35%, transparent);
    color: var(--danger);
  }

  .level-pill.level-warning.is-active {
    background: var(--brass-wash);
    border-color: color-mix(in srgb, var(--brass) 40%, transparent);
    color: var(--brass-ink);
  }

  .level-pill.level-info.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 35%, transparent);
    color: var(--green-800);
  }

  .level-pill.level-success.is-active {
    background: var(--success-wash);
    border-color: color-mix(in srgb, var(--success) 35%, transparent);
    color: var(--success);
  }

  .notif-group-head {
    list-style: none;
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 4px 2px 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .notif-group-head:first-child {
    margin-top: 0;
  }

  .group-hint {
    color: var(--ink-2);
  }

  .group-count {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
  }

  .cat-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11.5px;
    font-weight: 600;
    padding: 1px 8px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
    border: 1px solid var(--rule);
  }

  .cat-badge.cat-study {
    background: var(--green-wash);
    color: var(--green-800);
    border-color: color-mix(in srgb, var(--green-700) 22%, transparent);
  }

  .cat-badge.cat-course {
    background: var(--brass-wash);
    color: var(--brass-ink);
    border-color: color-mix(in srgb, var(--brass) 24%, transparent);
  }

  .cat-badge.cat-ai {
    background: color-mix(in srgb, var(--cv3) 14%, var(--card));
    color: var(--ink);
    border-color: color-mix(in srgb, var(--cv3) 28%, transparent);
  }

  .cat-badge.cat-background {
    background: color-mix(in srgb, var(--cv4) 13%, var(--card));
    color: var(--ink);
    border-color: color-mix(in srgb, var(--cv4) 26%, transparent);
  }

  .cat-badge.cat-system {
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .filter-chip.cat-study :global(svg) {
    color: var(--green-700);
  }

  .filter-chip.cat-course :global(svg) {
    color: var(--brass);
  }





  .tab-count {
    font-size: 11.5px;
    padding: 0 6px;
    border-radius: 99px;
    background: var(--paper);
    color: var(--ink-3);
  }

  .tab-count.has-unread {
    background: var(--danger-wash);
    color: var(--danger);
    font-weight: 700;
  }

  .type-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .filter-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .filter-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .chip-num {
    font-size: 11px;
    font-weight: 700;
    padding: 0 6px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .filter-chip.is-active .chip-num {
    background: var(--card);
    color: var(--green-800);
  }

  .notif-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .notif-card {
    position: relative;
    display: flex;
    align-items: stretch;
    border-radius: 15px;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow);
    overflow: hidden;
    transition:
      border-color var(--duration-fast) ease,
      transform var(--duration-fast) ease;
  }

  .notif-card:hover {
    border-color: var(--rule-strong);
    transform: translateY(-1px);
  }

  .notif-card.is-unread {
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
  }

  .notif-card.is-unread.level-urgent {
    border-color: color-mix(in srgb, var(--danger) 42%, var(--rule));
  }

  .notif-card.is-unread.level-warning {
    border-color: color-mix(in srgb, var(--brass) 45%, var(--rule));
  }

  .level-stripe {
    width: 4px;
    flex-shrink: 0;
    background: var(--green-700);
  }

  .notif-card.level-urgent .level-stripe {
    background: var(--danger);
  }

  .notif-card.level-warning .level-stripe {
    background: var(--brass);
  }

  .notif-card.level-success .level-stripe {
    background: var(--success);
  }

  .notif-card:not(.is-unread) .level-stripe {
    opacity: 0.45;
  }

  .notif-main {
    flex: 1;
    min-width: 0;
    padding: 15px 16px;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .notif-meta {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .unread-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--danger);
    flex-shrink: 0;
  }

  .level-badge {
    font-size: 11px;
    font-weight: 700;
    padding: 1px 8px;
    border-radius: 99px;
  }

  .level-badge.level-urgent {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .level-badge.level-warning {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .level-badge.level-info {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .level-badge.level-success {
    background: var(--success-wash);
    color: var(--success);
  }

  .type-badge {
    font-size: 11.5px;
    font-weight: 500;
    padding: 1px 8px;
    border-radius: 99px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .notif-time {
    font-size: 12px;
    color: var(--ink-3);
    margin-left: auto;
  }

  .notif-title {
    margin: 0;
    font-size: 15.5px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.4;
  }

  .notif-card:not(.is-unread) .notif-title {
    font-weight: 500;
    color: var(--ink-2);
  }

  .notif-msg {
    margin: 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.55;
  }

  .notif-cta {
    margin-top: 2px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--green-700);
  }

  .notif-actions {
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 4px;
    padding: 10px 10px 10px 0;
    flex-shrink: 0;
  }

  .dismiss-btn:hover {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .empty-card {
    padding: 44px 24px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .empty-icon {
    width: 50px;
    height: 50px;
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
    max-width: 440px;
    font-size: 14px;
    color: var(--ink-2);
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 40px;
    }

    .page-title {
      font-size: 24px;
    }

    .notif-main {
      padding: 13px 12px;
    }
  }
</style>

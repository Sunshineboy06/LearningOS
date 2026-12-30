import { formatMonthKey, getMonthlyAiUsage } from './ai-providers';
import { db } from './db';
import { notificationsChanged } from './events';
import type { AppNotification, NotificationLevel, NotificationType } from './types';

export const onNotificationsChanged = notificationsChanged.subscribe;

const DAY_MS = 24 * 60 * 60 * 1000;
const EXAM_LOOKAHEAD_DAYS = 14;
const TASK_LOOKAHEAD_DAYS = 3;
const FINAL_EXAM_AUTO_ARCHIVE_DAYS = 3;
const AI_CONSECUTIVE_FAIL_THRESHOLD = 3;
const AI_CONSECUTIVE_FAIL_URGENT = 5;

export type NotificationCategory = 'study' | 'course' | 'ai' | 'background' | 'system';

const LEVEL_RANK: Record<NotificationLevel, number> = {
  urgent: 0,
  warning: 1,
  info: 2,
  success: 3
};

/** Maps any notification (including legacy/background rows) into a stable UI category. */
export function notificationCategory(item: AppNotification): NotificationCategory {
  const key = item.dedupeKey ?? '';
  if (item.type === 'task_due' || item.type === 'review_due') return 'study';
  if (item.type === 'exam_upcoming' || key.startsWith('course_auto_archived:')) return 'course';
  if (item.type === 'budget_warning' || key.startsWith('ai_fail:')) return 'ai';
  if (key.startsWith('background:')) return 'background';
  return 'system';
}

/** Highest urgency first; within the same level newest first. */
export function sortNotificationsByLevel(items: AppNotification[]): AppNotification[] {
  return [...items].sort(
    (a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || b.createdAt - a.createdAt
  );
}
const DERIVED_DEDUPE_PREFIXES = [
  'review_due:',
  'review_due_words:',
  'review_due_cards:',
  'task_due:',
  'exam_upcoming:',
  'budget_warning:',
  'budget_exceeded:',
  'budget_daily_warning:',
  'budget_daily_exceeded:',
  'ai_fail:'
] as const;

function isDerivedDedupeKey(dedupeKey: string | undefined): boolean {
  if (!dedupeKey) return false;
  return DERIVED_DEDUPE_PREFIXES.some((prefix) => dedupeKey.startsWith(prefix));
}

export interface ListNotificationsOptions {
  unreadOnly?: boolean;
  includeDismissed?: boolean;
  type?: NotificationType;
  limit?: number;
}

interface CandidateNotification {
  dedupeKey: string;
  type: NotificationType;
  level: NotificationLevel;
  title: string;
  message: string;
  spaceId?: string;
  articleId?: string;
  actionRoute?: string;
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDateStart(dateStr: string): number | null {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 0, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) return null;
  return d.getTime();
}

function shiftDayKey(dayStr: string, offsetDays: number): string {
  const start = parseIsoDateStart(dayStr);
  if (start === null) return dayStr;
  const d = new Date(start);
  d.setDate(d.getDate() + offsetDays);
  return dayKey(d.getTime());
}

export async function refreshNotifications(now = Date.now()): Promise<AppNotification[]> {
  const todayStr = dayKey(now);
  const todayStart = parseIsoDateStart(todayStr)!;
  const monthKey = formatMonthKey(now);

  const [tasksRaw, spacesRaw, budgetUsage, recentLogs] = await Promise.all([
    db.studyTasks.toArray(),
    db.spaces.toArray(),
    getMonthlyAiUsage(monthKey, now),
    db.aiUsageLogs.where('createdAt').aboveOrEqual(now - DAY_MS).toArray()
  ]);

  const candidates: CandidateNotification[] = [];

  // 1. Dated review queues are surfaced as action items on Today, never as unread alerts.
  // Legacy review_due rows stay readable, and stale derived ones are auto-dismissed below.

  // 2. Today's, overdue and soon-due studyTasks (skip tasks belonging to soft-deleted/missing spaces).
  const activeSpaces = new Map(spacesRaw.filter((s) => !s.deletedAt).map((s) => [s.id, s]));
  const taskLookaheadKey = shiftDayKey(todayStr, TASK_LOOKAHEAD_DAYS);
  for (const task of tasksRaw) {
    if (task.deletedAt) continue;
    if (!activeSpaces.has(task.spaceId)) continue;
    if (task.status !== 'todo' && task.status !== 'doing') continue;
    if (!task.dueDate || task.dueDate > taskLookaheadKey) continue;
    const spaceName = activeSpaces.get(task.spaceId)?.name;
    const prefix = spaceName ? `【${spaceName}】` : '';
    const actionRoute = `#/spaces/${encodeURIComponent(task.spaceId)}?tab=plan`;
    const isOverdue = task.dueDate < todayStr;
    const isToday = task.dueDate === todayStr;
    if (!isOverdue && !isToday) {
      const dueStart = parseIsoDateStart(task.dueDate);
      const daysLeft = dueStart === null ? 0 : Math.round((dueStart - todayStart) / DAY_MS);
      candidates.push({
        dedupeKey: `task_due:${task.id}`,
        type: 'task_due',
        level: 'info',
        title: `任务即将到期：${task.title}`,
        message: `${prefix}将于 ${task.dueDate} 到期（还有 ${daysLeft} 天），预计投入 ${task.estimatedMinutes} 分钟。`,
        spaceId: task.spaceId,
        articleId: task.articleId,
        actionRoute
      });
      continue;
    }
    const level: NotificationLevel = isOverdue || task.priority === 1 ? 'urgent' : 'warning';
    candidates.push({
      dedupeKey: `task_due:${task.id}`,
      type: 'task_due',
      level,
      title: isOverdue ? `学习任务已逾期：${task.title}` : `今日计划任务：${task.title}`,
      message: isOverdue
        ? `${prefix}原定 ${task.dueDate} 完成，请尽快安排补齐或调整排期。`
        : `${prefix}预计投入 ${task.estimatedMinutes} 分钟，今日到期。`,
      spaceId: task.spaceId,
      articleId: task.articleId,
      actionRoute
    });
  }

  // 3. Auto-archive courses whose latest final exam ended >= 3 days ago, then scan upcoming exams.
  const { forCourse } = await (await import('./course-exams')).schedule();
  const { archiveSpace, isCourseAutoArchiveSuppressed, markCourseAutoArchiveSuppressed } = await import('./spaces');
  for (const space of activeSpaces.values()) {
    if (space.status === 'archived') continue;
    const coursePlans = forCourse(space);
    const finalDates = coursePlans
      .filter((p) => p.kind === 'final' && parseIsoDateStart(p.date) !== null)
      .map((p) => p.date)
      .sort();
    const latestFinalDate = finalDates.at(-1);
    if (latestFinalDate) {
      const latestFinalStart = parseIsoDateStart(latestFinalDate)!;
      const daysPassed = Math.floor((todayStart - latestFinalStart) / DAY_MS);
      if (daysPassed >= FINAL_EXAM_AUTO_ARCHIVE_DAYS && !isCourseAutoArchiveSuppressed(space.id, latestFinalDate)) {
        const archived = await archiveSpace(space.id);
        if (archived) {
          space.status = 'archived';
          markCourseAutoArchiveSuppressed(space.id, latestFinalDate);
          candidates.push({
            dedupeKey: `course_auto_archived:${space.id}:${latestFinalDate}`,
            type: 'system',
            level: 'info',
            title: `【${space.name}】已自动归档`,
            message: `期末考试（${latestFinalDate}）已结束超过 ${FINAL_EXAM_AUTO_ARCHIVE_DAYS} 天，已自动移入「已归档」课程；如需继续学习可随时一键恢复。`,
            spaceId: space.id,
            actionRoute: `#/spaces/${encodeURIComponent(space.id)}`
          });
          continue;
        }
      }
    }
    const next = coursePlans.find(p => p.date >= todayStr);
    if (!next) continue;
    const legacy = next.id.startsWith('legacy-space:');
    const examStart = parseIsoDateStart(next.date);
    if (examStart === null) continue;
    const daysLeft = Math.round((examStart - todayStart) / DAY_MS);
    if (daysLeft < 0 || daysLeft > EXAM_LOOKAHEAD_DAYS) continue;
    const level: NotificationLevel = daysLeft <= 3 ? 'urgent' : daysLeft <= 7 ? 'warning' : 'info';
    candidates.push({
      dedupeKey: `exam_upcoming:${space.id}:${next.date}`,
      type: 'exam_upcoming',
      level,
      title: daysLeft === 0
        ? `【${space.name}】今日考试`
        : `【${space.name}】距考试还有 ${daysLeft} 天`,
      message: `${next.title} · ${next.date}。建议重点回看错题本并完成考前模拟。`,
      spaceId: space.id,
      actionRoute: legacy ? `#/spaces/${encodeURIComponent(space.id)}` : `#/exam/${encodeURIComponent(next.id)}`
    });
  }

  // 4. Monthly & daily token/cost budget warnings (>= warnThreshold / >= 100%).
  if (budgetUsage.config.enabled) {
    const warnThreshold = budgetUsage.config.warnThreshold;
    if (budgetUsage.monthlyRatio >= 1) {
      const pct = Math.round(budgetUsage.monthlyRatio * 100);
      candidates.push({
        dedupeKey: `budget_exceeded:${monthKey}`,
        type: 'budget_warning',
        level: 'urgent',
        title: '本月 AI Token 预算已用尽',
        message: `本月已用 ${budgetUsage.monthlyTokens.toLocaleString()} Tokens（达月上限 ${pct}%），AI 请求将受限，请前往设置调整预算。`,
        actionRoute: '#/settings?tab=ai'
      });
    } else if (budgetUsage.monthlyRatio >= warnThreshold) {
      const pct = Math.round(budgetUsage.monthlyRatio * 100);
      candidates.push({
        dedupeKey: `budget_warning:${monthKey}`,
        type: 'budget_warning',
        level: 'warning',
        title: `本月 AI Token 用量已达 ${pct}%`,
        message: `当月已消耗 ${budgetUsage.monthlyTokens.toLocaleString()} Tokens，接近你在设置中配置的月度预算上限。`,
        actionRoute: '#/settings?tab=ai'
      });
    }

    if (budgetUsage.dailyRatio >= 1) {
      const pct = Math.round(budgetUsage.dailyRatio * 100);
      candidates.push({
        dedupeKey: `budget_daily_exceeded:${todayStr}`,
        type: 'budget_warning',
        level: 'urgent',
        title: '今日 AI Token 预算已用尽',
        message: `今日已用 ${budgetUsage.dailyTokens.toLocaleString()} Tokens（达日上限 ${pct}%），AI 请求将受限，请调整预算或明日再试。`,
        actionRoute: '#/settings?tab=ai'
      });
    } else if (budgetUsage.dailyRatio >= warnThreshold) {
      const pct = Math.round(budgetUsage.dailyRatio * 100);
      candidates.push({
        dedupeKey: `budget_daily_warning:${todayStr}`,
        type: 'budget_warning',
        level: 'warning',
        title: `今日 AI Token 用量已达 ${pct}%`,
        message: `今日已消耗 ${budgetUsage.dailyTokens.toLocaleString()} Tokens，接近你在设置中配置的每日预算上限。`,
        actionRoute: '#/settings?tab=ai'
      });
    }
  }

  // 5. Consecutive AI failures in the last 24 hours.
  const logsByModel = new Map<string, typeof recentLogs>();
  for (const log of recentLogs) {
    const groupKey = `${log.providerId}::${log.model}`;
    const list = logsByModel.get(groupKey) ?? [];
    list.push(log);
    logsByModel.set(groupKey, list);
  }

  for (const [groupKey, logs] of logsByModel.entries()) {
    logs.sort((a, b) => a.createdAt - b.createdAt);
    let consecutiveFailures = 0;
    for (let i = logs.length - 1; i >= 0; i--) {
      if (!logs[i].success) consecutiveFailures++;
      else break;
    }
    if (consecutiveFailures >= AI_CONSECUTIVE_FAIL_THRESHOLD) {
      const latest = logs[logs.length - 1];
      candidates.push({
        dedupeKey: `ai_fail:${groupKey}:${todayStr}`,
        type: 'system',
        level: consecutiveFailures >= AI_CONSECUTIVE_FAIL_URGENT ? 'urgent' : 'warning',
        title: `AI 模型连续调用失败（${latest.model}）`,
        message: `近 24 小时内模型 ${latest.model} 已连续失败 ${consecutiveFailures} 次${latest.errorCode ? `（最近错误：${latest.errorCode}）` : ''}，请检查密钥、网络或切换备用服务商。`,
        actionRoute: '#/settings?tab=ai'
      });
    }
  }

  const activeDedupeKeys = new Set(candidates.map((c) => c.dedupeKey));
  let changed = false;
  await db.transaction('rw', db.notifications, async () => {
    // Auto-dismiss stale derived notifications whose triggering condition has resolved.
    const existingAll = await db.notifications.toArray();
    for (const item of existingAll) {
      if (!item.dismissed && isDerivedDedupeKey(item.dedupeKey) && !activeDedupeKeys.has(item.dedupeKey!)) {
        await db.notifications.update(item.id, {
          dismissed: true,
          read: true,
          readAt: item.readAt ?? now
        });
        changed = true;
      }
    }

    for (const candidate of candidates) {
      const existing = await db.notifications.where('dedupeKey').equals(candidate.dedupeKey).first();
      if (existing) {
        const needsUpdate =
          existing.title !== candidate.title ||
          existing.message !== candidate.message ||
          existing.level !== candidate.level ||
          existing.actionRoute !== candidate.actionRoute;
        if (needsUpdate) {
          await db.notifications.update(existing.id, {
            title: candidate.title,
            message: candidate.message,
            level: candidate.level,
            actionRoute: candidate.actionRoute
          });
          changed = true;
        }
      } else {
        const record: AppNotification = {
          id: crypto.randomUUID(),
          type: candidate.type,
          level: candidate.level,
          title: candidate.title,
          message: candidate.message,
          ...(candidate.spaceId ? { spaceId: candidate.spaceId } : {}),
          ...(candidate.articleId ? { articleId: candidate.articleId } : {}),
          ...(candidate.actionRoute ? { actionRoute: candidate.actionRoute } : {}),
          read: false,
          dismissed: false,
          dedupeKey: candidate.dedupeKey,
          createdAt: now
        };
        await db.notifications.add(record);
        changed = true;
      }
    }
  });

  if (changed) notificationsChanged.emit();
  return listNotifications();
}

export async function listNotifications(opts: ListNotificationsOptions = {}): Promise<AppNotification[]> {
  const all = await db.notifications.orderBy('createdAt').reverse().toArray();
  const filtered = all.filter((item) => {
    if (!opts.includeDismissed && item.dismissed) return false;
    if (opts.unreadOnly && item.read) return false;
    if (opts.type && item.type !== opts.type) return false;
    return true;
  });

  if (opts.limit !== undefined && opts.limit >= 0) {
    return filtered.slice(0, Math.floor(opts.limit));
  }
  return filtered;
}

export async function unreadNotificationCount(): Promise<number> {
  const all = await db.notifications.toArray();
  return all.filter((item) => !item.dismissed && !item.read).length;
}

export async function markNotificationRead(id: string): Promise<boolean> {
  const existing = await db.notifications.get(id);
  if (!existing) return false;
  if (!existing.read) {
    await db.notifications.update(id, { read: true, readAt: Date.now() });
    notificationsChanged.emit();
  }
  return true;
}

export async function markAllNotificationsRead(): Promise<number> {
  const all = await db.notifications.toArray();
  const targets = all.filter((item) => !item.dismissed && !item.read);
  if (targets.length === 0) return 0;
  const now = Date.now();
  await db.transaction('rw', db.notifications, async () => {
    for (const item of targets) {
      await db.notifications.update(item.id, { read: true, readAt: now });
    }
  });
  notificationsChanged.emit();
  return targets.length;
}

export async function dismissNotification(id: string): Promise<boolean> {
  const existing = await db.notifications.get(id);
  if (!existing) return false;
  await db.notifications.update(id, {
    dismissed: true,
    read: true,
    readAt: existing.readAt ?? Date.now()
  });
  notificationsChanged.emit();
  return true;
}

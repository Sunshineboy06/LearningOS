import { mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import type { AppNotification } from '../lib/types';
import NotificationsView, { resolveNotificationRoute } from './NotificationsView.svelte';

function makeNotif(partial: Partial<AppNotification>): AppNotification {
  return {
    id: partial.id ?? 'n-1',
    type: partial.type ?? 'review_due',
    level: partial.level ?? 'info',
    title: partial.title ?? '提醒标题',
    message: partial.message ?? '提醒内容',
    read: partial.read ?? false,
    createdAt: partial.createdAt ?? Date.now(),
    ...partial
  };
}

let view: Record<string, unknown> | undefined;

beforeEach(async () => {
  await Promise.all([
    db.notifications.clear(),
    db.words.clear(),
    db.flashcards.clear(),
    db.studyTasks.clear(),
    db.spaces.clear(),
    db.aiUsageLogs.clear()
  ]);
  document.body.innerHTML = '';
});

afterEach(() => {
  if (view) {
    unmount(view);
    view = undefined;
  }
});

describe('NotificationsView resolveNotificationRoute & legacy fallback', () => {
  it('resolves legacy review_due without actionRoute or bare #/review by dedupeKey and text cues', () => {
    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due_words:2026-12-20',
          title: '待复习'
        })
      )
    ).toBe('#/review?tab=words');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due_cards:2026-12-20',
          title: '待复习'
        })
      )
    ).toBe('#/review?tab=cards');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due:2026-12-19',
          title: '今日有 4 张知识闪卡待复习',
          message: '请及时巩固',
          actionRoute: '#/review'
        })
      )
    ).toBe('#/review?tab=cards');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due:2026-12-19',
          title: '今日有 3 个英语生词待复习',
          message: '包含 3 个生词'
        })
      )
    ).toBe('#/review?tab=words');
  });

  it('normalizes legacy actionRoute strings and guards against malformed JSON targets without dropping to Today', () => {
    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          spaceId: 'sp 1',
          actionRoute: '#/spaces/sp%201?tab=flashcards'
        })
      )
    ).toBe('#/review?tab=cards&space=sp%201');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'task_due',
          spaceId: 'sp/1',
          actionRoute: '{"bad":"json"}'
        })
      )
    ).toBe('#/spaces/sp%2F1?tab=plan');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'custom' as AppNotification['type'],
          spaceId: 'sp-2',
          actionRoute: '#/chat/sess-9'
        })
      )
    ).toBe('#/spaces/sp-2?tab=chat&session=sess-9');
  });

  it('mounts NotificationsView and opens legacy review_due alerts without landing on bare #/review', async () => {
    const now = Date.now();
    // Put a due flashcard and a due word so runRefresh stays friendly or keeps legacy row readable before refresh
    await db.notifications.bulkAdd([
      {
        id: 'legacy-card-notif',
        type: 'review_due',
        level: 'info',
        title: '有 2 张知识卡片到期',
        message: '来自课程复习',
        read: false,
        dismissed: false,
        dedupeKey: 'custom_card_alert:1',
        createdAt: now - 1000
      },
      {
        id: 'legacy-word-notif',
        type: 'review_due',
        level: 'info',
        title: '有 5 个生词等待巩固',
        message: '请尽快复习',
        actionRoute: '#/review',
        read: false,
        dismissed: false,
        dedupeKey: 'custom_word_alert:1',
        createdAt: now - 2000
      }
    ]);

    const onNavigate = vi.fn();
    view = mount(NotificationsView, { target: document.body, props: { onNavigate } });

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('有 2 张知识卡片到期');
    });

    const buttons = [...document.querySelectorAll<HTMLButtonElement>('button.notif-main')];
    expect(buttons).toHaveLength(2);
    buttons[0].click();
    buttons[1].click();

    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(2));
    expect(onNavigate).toHaveBeenNthCalledWith(1, '#/review?tab=cards');
    expect(onNavigate).toHaveBeenNthCalledWith(2, '#/review?tab=words');
  });
});

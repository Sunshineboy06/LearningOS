import { mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import type { TimelineEvent } from '../lib/types';
import TimelineView, { resolveEventRoute } from './TimelineView.svelte';

function makeEvent(partial: Partial<TimelineEvent> & { type: TimelineEvent['type'] }): TimelineEvent {
  return {
    id: 'ev-1',
    title: '事件标题',
    createdAt: Date.now(),
    ...partial
  };
}

let view: Record<string, unknown> | undefined;

beforeEach(async () => {
  await Promise.all([db.timelineEvents.clear(), db.spaces.clear()]);
  document.body.innerHTML = '';
});

afterEach(() => {
  if (view) {
    unmount(view);
    view = undefined;
  }
});

describe('TimelineView resolveEventRoute & N08/N12 compatibility', () => {
  it('routes flashcard_created and flashcard_reviewed by entityId even when legacy meta.route exists', () => {
    expect(
      resolveEventRoute(
        makeEvent({
          type: 'flashcard_created',
          entityId: 'card/free 1',
          meta: { route: '#/review' }
        })
      )
    ).toBe('#/review?tab=cards&card=card%2Ffree%201');

    expect(
      resolveEventRoute(
        makeEvent({
          type: 'flashcard_reviewed',
          entityId: 'card-course',
          spaceId: 'sp/1',
          meta: { route: '#/spaces/sp%2F1?tab=flashcards' }
        })
      )
    ).toBe('#/review?tab=cards&space=sp%2F1&card=card-course');

    // Legacy event without entityId falls back cleanly with space context
    expect(
      resolveEventRoute(
        makeEvent({
          type: 'flashcard_reviewed',
          spaceId: 'sp-lin'
        })
      )
    ).toBe('#/review?tab=cards&space=sp-lin');

    expect(
      resolveEventRoute(
        makeEvent({
          type: 'flashcard_created'
        })
      )
    ).toBe('#/review?tab=cards');
  });

  it('routes word_reviewed to #/review?tab=words, word_saved to #/words?q=, and knowledge_updated to &kp=', () => {
    expect(resolveEventRoute(makeEvent({ type: 'word_reviewed' }))).toBe('#/review?tab=words');
    expect(
      resolveEventRoute(
        makeEvent({
          type: 'word_reviewed',
          meta: { route: '/review' }
        })
      )
    ).toBe('#/review?tab=words');

    expect(resolveEventRoute(makeEvent({ type: 'word_saved', entityId: 'break down' }))).toBe(
      '#/words?q=break%20down'
    );
    expect(
      resolveEventRoute(
        makeEvent({
          type: 'knowledge_updated',
          spaceId: 'sp 1',
          entityId: 'kp/1'
        })
      )
    ).toBe('#/spaces/sp%201?tab=knowledge&kp=kp%2F1');
  });

  it('normalizes legacy meta.route formats and avoids dead #/chat/<id>', () => {
    expect(
      resolveEventRoute(
        makeEvent({
          type: 'exam_completed',
          spaceId: 'sp-1',
          meta: { route: '/spaces/sp-1?tab=exams&wrong=wq-9' }
        })
      )
    ).toBe('#/spaces/sp-1?tab=wrongs&wrong=wq-9');

    expect(
      resolveEventRoute(
        makeEvent({
          type: 'chat_asked',
          spaceId: 'sp-1',
          meta: { route: '#/chat/sess-1' }
        })
      )
    ).toBe('#/spaces/sp-1?tab=chat&session=sess-1');

    expect(
      resolveEventRoute(
        makeEvent({
          type: 'chat_asked',
          meta: { route: '#/chat/orphan', lessonId: 'lsn-1', sessionId: 'sess-2' }
        })
      )
    ).toBe('#/lessons/lsn-1?chat=sess-2');
  });

  it('mounts TimelineView and navigates accurately with clear card jump hints', async () => {
    const now = Date.now();
    await db.timelineEvents.bulkAdd([
      {
        id: 'ev-fc-unassigned',
        type: 'flashcard_created',
        title: '创建闪卡：未归属卡片',
        entityId: 'fc-unassigned',
        createdAt: now - 1000
      },
      {
        id: 'ev-fc-legacy',
        type: 'flashcard_reviewed',
        title: '复习旧闪卡（无ID）',
        createdAt: now - 2000
      },
      {
        id: 'ev-word-rev',
        type: 'word_reviewed',
        title: '单词复习',
        createdAt: now - 3000
      }
    ]);

    const onNavigate = vi.fn();
    view = mount(TimelineView, { target: document.body, props: { onNavigate } });

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('创建闪卡：未归属卡片');
    });

    // The host footprints page owns the heading and tab navigation; no nested H1 or duplicate shortcut.
    expect(document.querySelector('h1')).toBeNull();
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('学习数据'))).toBe(false);

    const buttons = [...document.querySelectorAll<HTMLButtonElement>('button.event-card')];
    expect(buttons).toHaveLength(3);
    expect(buttons[0].textContent).toContain('查看原卡');
    expect(buttons[1].textContent).toContain('查看闪卡');

    buttons[0].click();
    buttons[1].click();
    buttons[2].click();

    expect(onNavigate).toHaveBeenNthCalledWith(1, '#/review?tab=cards&card=fc-unassigned');
    expect(onNavigate).toHaveBeenNthCalledWith(2, '#/review?tab=cards');
    expect(onNavigate).toHaveBeenNthCalledWith(3, '#/review?tab=words');
  });
});

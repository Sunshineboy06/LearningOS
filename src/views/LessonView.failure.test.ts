import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const mocks = vi.hoisted(() => ({ getLesson: vi.fn() }));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, getLesson: mocks.getLesson };
});

import LessonView from './LessonView.svelte';

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';

function button(label: string): HTMLButtonElement {
  const node = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node;
}

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('LessonView load failure', () => {
  it('shows a retryable error card instead of staying on loading', async () => {
    mocks.getLesson.mockRejectedValueOnce(new Error('离线了'));
    app = mount(LessonView, {
      target: document.body,
      props: {
        lessonId: 'lesson-1',
        onBack: vi.fn(),
        onOpenArticle: vi.fn(),
        onGoSettings: vi.fn(),
        onNavigate: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('课堂加载失败'));
    expect(body()).toContain('离线了');
    expect(body()).not.toContain('正在打开课堂');
    expect(body()).not.toContain('找不到这节课');

    mocks.getLesson.mockResolvedValueOnce(null);
    button('重试').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('找不到这节课'));
  });
});

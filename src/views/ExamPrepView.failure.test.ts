import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const mocks = vi.hoisted(() => ({ listExamPlans: vi.fn() }));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, listExamPlans: mocks.listExamPlans };
});

import ExamPrepView from './ExamPrepView.svelte';

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';

function button(label: string): HTMLButtonElement {
  const node = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node;
}

function mountPrep(planId?: string) {
  app = mount(ExamPrepView, {
    target: document.body,
    props: {
      planId,
      create: false,
      onNavigate: vi.fn(),
      onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(),
      onGoSettings: vi.fn()
    }
  });
  flushSync();
}

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('ExamPrepView load failure', () => {
  it('shows a retryable error card when the exam plan fails to load', async () => {
    mocks.listExamPlans.mockRejectedValueOnce(new Error('离线了'));
    mountPrep('plan-1');
    await vi.waitFor(() => expect(body()).toContain('备考加载失败'));
    expect(body()).toContain('离线了');
    expect(body()).not.toContain('正在加载…');
    expect(body()).not.toContain('找不到这场考试');

    mocks.listExamPlans.mockResolvedValueOnce([]);
    button('重试').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('找不到这场考试'));
  });

  it('shows a retryable error card on the exam home when the list fails to load', async () => {
    mocks.listExamPlans.mockRejectedValueOnce(new Error('离线了'));
    mountPrep();
    await vi.waitFor(() => expect(body()).toContain('备考加载失败'));
    expect(body()).not.toContain('还没有要准备的考试');

    mocks.listExamPlans.mockResolvedValueOnce([]);
    button('重试').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('还没有要准备的考试'));
  });
});

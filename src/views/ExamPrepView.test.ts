import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import * as lib from '../lib';

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return {
    ...actual,
    previewSpaceExamMigration: vi.fn(),
    migrateSpaceExamDates: vi.fn()
  };
});

import ExamPrepView from './ExamPrepView.svelte';

const oldExam = { spaceId: 'a', spaceName: '代数', examDate: '2031-03-04', targetScore: 90 };
let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';
function button(label: string): HTMLButtonElement {
  const node = Array.from(document.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(lib.previewSpaceExamMigration).mockResolvedValue([oldExam]);
  vi.mocked(lib.migrateSpaceExamDates).mockResolvedValue({ created: [{} as never], skipped: [] });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

async function mountList() {
  app = mount(ExamPrepView, {
    target: document.body,
    props: {
      planId: undefined,
      create: false,
      onNavigate: vi.fn(),
      onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(),
      onGoSettings: vi.fn()
    }
  });
  flushSync();
  await vi.waitFor(() => expect(body()).toContain('确认迁移'));
}

describe('ExamPrepView course date migration prompt', () => {
  it('shows the prompt on the exam list and migrates only after confirmation', async () => {
    await mountList();
    expect(body()).toContain(oldExam.examDate);
    expect(lib.migrateSpaceExamDates).not.toHaveBeenCalled();

    button('确认迁移').click();
    await vi.waitFor(() => expect(lib.migrateSpaceExamDates).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(body()).toContain('已迁移 1 场考试'));
  });

  it('requires fresh confirmation if the candidate list changed', async () => {
    await mountList();
    vi.mocked(lib.previewSpaceExamMigration).mockResolvedValue([
      oldExam,
      { ...oldExam, spaceId: 'b', spaceName: '分析' }
    ]);
    button('确认迁移').click();
    await vi.waitFor(() => expect(body()).toContain('请重新核对'));
    expect(body()).toContain('分析');
    expect(lib.migrateSpaceExamDates).not.toHaveBeenCalled();
  });
});

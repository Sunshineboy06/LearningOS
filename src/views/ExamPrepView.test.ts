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
  localStorage.clear();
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

describe('ExamPrepView outline flow', () => {
  it('shows the outline, supports 刷新一版, and opens the auto-saved course material', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const space = await lib.createSpace({ name: '高数测试课', category: 'math' });
    await lib.createArticle({
      title: '测试讲义',
      kind: 'text',
      spaceId: space.id,
      blocks: [{ type: 'p', text: '极限的定义与性质' }]
    });
    const plan = await lib.createExamPlan({
      title: '高数测试期末',
      date: '2099-01-10',
      spaceIds: [space.id],
      scopeText: '第一章 极限'
    });
    const onOpenArticle = vi.fn();
    app = mount(ExamPrepView, {
      target: document.body,
      props: {
        planId: plan.id,
        create: false,
        onNavigate: vi.fn(),
        onOpenArticle,
        onOpenSpace: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    await vi.waitFor(() => expect(body()).toContain('梳理考点'));

    button('梳理考点').click();
    await vi.waitFor(() => expect(body()).toContain('一、范围与资料'));
    await vi.waitFor(() => expect(body()).toContain('刷新一版'));
    expect(body()).toContain('仅据资料与笔记');
    expect(body()).toContain('已自动保存到「高数测试课」资料');
    expect(body()).toContain('刷新一版换版式');
    expect(body()).toContain('版式可刷新');
    expect(body()).not.toContain('正在梳理考点');

    const firstMaterial = await lib.getExamOutlineMaterial(plan.id);
    expect(firstMaterial).toMatchObject({
      title: '高数测试期末 · 考点梳理',
      spaceId: space.id,
      kind: 'markdown',
      sourceType: 'notes'
    });
    const firstMarkdown = firstMaterial?.rawMarkdown ?? '';
    expect(firstMarkdown).toContain('测试讲义');
    expect(firstMarkdown).toContain('极限的定义与性质');
    expect(firstMarkdown).not.toContain('题型与分值分布');
    expect(firstMarkdown).not.toContain('常见题型');
    expect(firstMarkdown).not.toContain('常见分值');

    const refresh = button('刷新一版');
    expect(refresh.disabled).toBe(false);
    refresh.click();
    await vi.waitFor(() => {
      const current = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('刷新一版')
      );
      expect(current?.disabled).toBe(false);
    });
    const materials = (await lib.listArticles({ spaceId: space.id }))
      .filter((item) => item.title === '高数测试期末 · 考点梳理');
    expect(materials).toHaveLength(1);
    const refreshed = await lib.getExamOutlineMaterial(plan.id);
    expect(refreshed?.id).toBe(firstMaterial?.id);

    button('打开课程资料').click();
    await vi.waitFor(() => expect(onOpenArticle).toHaveBeenCalledWith(firstMaterial!.id));
  });
});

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

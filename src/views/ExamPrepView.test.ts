import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import * as lib from '../lib';
import { db } from '../lib/db';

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
  vi.unstubAllGlobals();
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

async function mountList(atlas = false) {
  app = mount(ExamPrepView, {
    target: document.body,
    props: {
      planId: undefined,
      atlas,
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

it('keeps the current exam action visible and discloses other stages per plan in Atlas', async () => {
  await lib.createExamPlan({ title: '代数期末', date: '2099-01-01', spaceIds: [] });
  await mountList(true);
  const card = document.querySelector('.plan-card')!;
  const more = card.querySelector<HTMLDetailsElement>('details.plan-more')!;
  expect(more).toBeTruthy();
  expect(more.open).toBe(false);
  expect(card.querySelector('.plan-card-actions > .btn-primary')).toBeTruthy();
  more.querySelector('summary')!.click();
  expect(more.open).toBe(true);
  expect(more.querySelectorAll('.plan-stage-shortcut').length).toBeGreaterThan(0);
});

describe('ExamPrepView outline flow', () => {
  it('edits an outline from natural chat, opens it and keeps the previous version', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const space = await lib.createSpace({ name: '分析', category: 'math' });
    await lib.createArticle({ title: '讲义', kind: 'text', spaceId: space.id,
      blocks: [{ type: 'p', text: '导数的定义是差商的极限。' }] });
    const plan = await lib.createExamPlan({ title: '分析期末', date: '2099-01-01', spaceIds: [space.id] });
    const old = await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    const material = await lib.getExamOutlineMaterial(plan.id);
    lib.setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test' });
    const calls: string[] = [];
    const responses = ['[[梳理考点:沿用标题，补上导数的定义与差商极限]]', '# 新版讲义\n\n导数是差商的极限。', '可以先比较两种写法。'];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      calls.push(String(init.body));
      return Response.json({ choices: [{ message: { content: responses.shift() }, finish_reason: 'stop' }] });
    }));
    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(body()).toContain('刷新一版'));
    button('问 Ice').click();
    async function send(content: string) {
      await vi.waitFor(() => expect(document.querySelector('[data-companion-input]')).toBeTruthy());
      const input = document.querySelector<HTMLTextAreaElement>('[data-companion-input]')!;
      input.value = content;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      button('发送').click();
    }
    await send('别换结构，只补导数定义');
    await vi.waitFor(() => expect(body()).toContain('查看这版考点梳理'), { timeout: 3000 });
    await vi.waitFor(() => expect(document.querySelector('.sheet')?.textContent).toContain('新版讲义'));
    expect(body()).not.toContain('[[梳理考点:');
    expect(calls[1]).toContain('别换结构，只补导数定义');
    expect(calls[1]).toContain('沿用标题，补上导数的定义与差商极限');
    expect(calls[1]).toContain('一、范围与资料');
    expect(calls[1]).not.toContain('必须与下面这一版明显不同');
    expect(await lib.getExamOutlineMaterial(plan.id)).toMatchObject({ id: material!.id, rawMarkdown: '# 新版讲义\n\n导数是差商的极限。' });
    const select = document.querySelector<HTMLSelectElement>('[aria-label="考点梳理版本"]')!;
    select.value = old.id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(document.querySelector('.sheet')?.textContent).toContain('一、范围与资料');
    button('查看这版考点梳理').click();
    await vi.waitFor(() => expect(document.querySelector('.sheet')?.textContent).toContain('新版讲义'));
    await send('只聊聊这个结构好不好，先别改');
    await vi.waitFor(() => expect(body()).toContain('可以先比较两种写法'));
    expect(calls).toHaveLength(3);
    expect(await lib.listExamSheets(plan.id)).toHaveLength(2);
  });

  it('shows the empty exam materials state and attaches a local file to this plan without promoting Z-Library', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const space = await lib.createSpace({ name: '分析课', category: 'math' });
    const plan = await lib.createExamPlan({ title: '分析期末', date: '2099-01-10', spaceIds: [space.id] });
    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(body()).toContain('还没有备考资料'));
    expect(body()).toContain('导入资料');
    expect(body()).toContain('浏览网页资料');
    expect(body()).not.toContain('去 Z-Library 找书');
    const picker = document.querySelector<HTMLInputElement>('[aria-label="备考资料"] input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: [new File(['The first chapter of analysis.'], 'analysis.txt')] });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(async () => {
      expect((await lib.getExamPlan(plan.id))?.referenceArticleIds).toHaveLength(1);
      expect(body()).toContain('补充备考资料');
    });
    expect(body()).not.toContain('去 Z-Library 找书');
  });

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
    expect(body()).toContain('实际保存位置：已同步到「高数测试课」资料');
    expect(body()).toContain('每次自由排版');
    expect(body()).not.toContain('之后沿用');
    expect(body()).toContain('这版已保存到「高数测试课」资料');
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

  it('follows a newer outline saved by Ice while the previous latest outline is open', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const space = await lib.createSpace({ name: '自动跟随课', category: 'math' });
    await lib.createArticle({
      title: '跟随讲义', kind: 'text', spaceId: space.id,
      blocks: [{ type: 'p', text: '矩阵与线性方程组。' }]
    });
    const plan = await lib.createExamPlan({ title: '跟随期末', date: '2099-01-03', spaceIds: [space.id] });
    const old = await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(button('查看考点梳理')).toBeTruthy());
    button('查看考点梳理').click();
    await vi.waitFor(() => expect(document.querySelector('.sheet-head')).toBeTruthy());
    const newer = await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    expect(newer.id).not.toBe(old.id);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLSelectElement>('[aria-label="考点梳理版本"]')?.value).toBe(newer.id)
    );
  });
});

describe('ExamPrepView outline storage honesty', () => {
  it('shows exam-only storage when the saved material target was deleted', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const space = await lib.createSpace({ name: '删除目标课程', category: 'math' });
    await lib.createArticle({
      title: '删除目标讲义', kind: 'text', spaceId: space.id,
      blocks: [{ type: 'p', text: '导数的差商极限定义' }]
    });
    const plan = await lib.createExamPlan({ title: '删除目标期末', date: '2099-01-10', spaceIds: [space.id] });
    await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    const material = await lib.getExamOutlineMaterial(plan.id);
    expect(material).toBeTruthy();
    await lib.deleteArticle(material!.id);
    expect(await lib.getExamOutlineMaterial(plan.id)).toBeUndefined();

    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(body()).toContain('查看考点梳理'));
    expect(body()).toContain('仅保存在本次备考，不会自动写入课程资料');
    expect(body()).not.toContain('已同步到');
    button('查看考点梳理').click();
    await vi.waitFor(() => expect(document.querySelector('.sheet')).not.toBeNull());
    expect(body()).toContain('这版仅保存在本次备考，没有写入任何课程资料');
  });

  it('keeps an old multi-course mapping on its real target while a newer version stays exam-only', async () => {
    localStorage.setItem('lo.companion.examOpen', '1');
    const spaceA = await lib.createSpace({ name: '旧目标课程', category: 'math' });
    const spaceB = await lib.createSpace({ name: '后加课程', category: 'math' });
    await lib.createArticle({
      title: '旧映射讲义', kind: 'text', spaceId: spaceA.id,
      blocks: [{ type: 'p', text: '极限与连续的定义' }]
    });
    const plan = await lib.createExamPlan({ title: '旧映射联考', date: '2099-01-10', spaceIds: [spaceA.id] });
    const first = await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    const material = await lib.getExamOutlineMaterial(plan.id);
    expect(material?.spaceId).toBe(spaceA.id);
    await lib.updateExamPlan(plan.id, { spaceIds: [spaceA.id, spaceB.id] });
    const second = {
      id: 'sheet-new-exam-only', planId: plan.id, kind: 'outline' as const, title: first.title,
      markdown: '# 新版仅备考\n\n新内容', sources: [], origin: 'local' as const, createdAt: first.createdAt + 1000
    };
    await db.examSheets.add(second);

    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(body()).toContain('查看考点梳理'));
    expect(body()).toContain('已同步到「旧目标课程」资料（只写入这一门）');
    expect(body()).toContain('考点梳理默认只保存在本次备考');
    button('查看考点梳理').click();
    await vi.waitFor(() => expect(document.querySelector('.sheet')?.textContent).toContain('新版仅备考'));
    expect(body()).toContain('这版只在本次备考');
    expect(body()).toContain('「旧目标课程」资料里是另一版');
    expect(body()).not.toContain('这版已保存到「旧目标课程」资料');

    // Switching to the version that really matches the mapped material reports the true target.
    const select = document.querySelector<HTMLSelectElement>('[aria-label="考点梳理版本"]')!;
    select.value = first.id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(document.querySelector('.sheet')?.textContent).not.toContain('新版仅备考');
    expect(body()).toContain('这版已保存到「旧目标课程」资料');
    expect(body()).not.toContain('这版只在本次备考');
  });

  it('does not call an older version synced when the course material holds a newer version', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const space = await lib.createSpace({ name: '版本说明课程', category: 'math' });
    const article = await lib.createArticle({
      title: '版本讲义', kind: 'text', spaceId: space.id,
      blocks: [{ type: 'p', text: '导数与微分' }]
    });
    const plan = await lib.createExamPlan({ title: '版本说明期末', date: '2099-01-10', spaceIds: [space.id] });
    const first = await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    await lib.updateArticleMeta(article.id, {
      blocks: [{ type: 'p', text: '新增了积分中值定理与泰勒展开' }],
      rawMarkdown: '新增了积分中值定理与泰勒展开'
    });
    const second = await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    const material = await lib.getExamOutlineMaterial(plan.id);
    expect(material?.rawMarkdown).toContain('泰勒');
    expect((material?.rawMarkdown ?? '').trim()).not.toBe(first.markdown.trim());

    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(body()).toContain('查看考点梳理'));
    button('查看考点梳理').click();
    await vi.waitFor(() => expect(document.querySelector('.sheet')).not.toBeNull());
    expect(body()).toContain('这版已保存到「版本说明课程」资料');
    const select = document.querySelector<HTMLSelectElement>('[aria-label="考点梳理版本"]')!;
    select.value = first.id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(body()).toContain('这版只在本次备考');
    expect(body()).toContain('「版本说明课程」资料里是另一版');
    expect(body()).not.toContain('这版已保存到「版本说明课程」资料');
    expect(second.id).toBeTruthy();
  });
});

describe('ExamPrepView study results and multi-course safety', () => {
  it('opens the exact persisted question set from chat without starting a diagnostic or mock', async () => {
    localStorage.setItem('lo.companion.examOpen', '1');
    const space = await lib.createSpace({ name: '高数题组课', category: 'math' });
    const q1 = await lib.createQuestion({
      spaceId: space.id, type: 'short_answer', prompt: '题组第一题：数列极限的唯一性', answer: '略', explanation: '解析一', difficulty: 3
    });
    const q2 = await lib.createQuestion({
      spaceId: space.id, type: 'short_answer', prompt: '题组第二题：单调有界收敛', answer: '略', explanation: '解析二', difficulty: 4
    });
    await lib.createQuestion({
      spaceId: space.id, type: 'short_answer', prompt: '不在本次题组里的题', answer: '略', difficulty: 2
    });
    const plan = await lib.createExamPlan({ title: '高数题组期末', date: '2099-01-10', spaceIds: [space.id] });
    const session = await lib.createChatSession({
      spaceId: space.id, examPlanId: plan.id, title: '题组对话', sourceMode: 'chat'
    });
    await db.chatMessages.add({
      id: 'u-set', sessionId: session.id, role: 'user',
      content: '另外出两道极限证明题加入题库，一题一题练。', createdAt: 100
    });
    await db.chatMessages.add({
      id: 'a-set', sessionId: session.id, role: 'assistant',
      content: '已经把 2 道题加入题库，可以一题一题练。',
      studyResults: [{ kind: 'practice', planId: plan.id, questionIds: [q2.id, q1.id], label: '2 道极限证明题' }],
      createdAt: 101
    });
    app = mount(ExamPrepView, {
      target: document.body,
      props: {
        planId: plan.id,
        create: false,
        onNavigate: vi.fn(),
        onOpenArticle: vi.fn(),
        onOpenSpace: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    await vi.waitFor(() => expect(body()).toContain('已存入题库'));
    expect(body()).toContain('2 道极限证明题');
    button('开始练习').click();
    await vi.waitFor(() => expect(body()).toContain('本次题组'));
    await vi.waitFor(() => expect(body()).toContain('题组第二题：单调有界收敛'));
    expect(body()).toContain('第 1 / 2 题');
    expect(body()).not.toContain('题组第一题：数列极限的唯一性');
    expect(body()).not.toContain('不在本次题组里的题');
    // Nothing silently started a full diagnostic or mock paper in the background.
    expect(await lib.listDiagnosticSessions(space.id)).toHaveLength(0);
    expect(await lib.listExams(space.id)).toHaveLength(0);
  });

  it('shows every involved course name for a multi-course exam and keeps the print action working', async () => {
    localStorage.setItem('lo.companion.examOpen', '1');
    const spaceA = await lib.createSpace({ name: '高等数学', category: 'math' });
    const spaceB = await lib.createSpace({ name: '数学分析', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '多课程联考', date: '2099-01-10', spaceIds: [spaceA.id, spaceB.id]
    });
    await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    // Multi-course default: the outline version stays in the exam, never in the first course.
    expect(await lib.getExamOutlineMaterial(plan.id)).toBeUndefined();
    const materialsA = await lib.listArticles({ spaceId: spaceA.id });
    const materialsB = await lib.listArticles({ spaceId: spaceB.id });
    expect(materialsA.some((m) => m.title.includes('考点梳理'))).toBe(false);
    expect(materialsB.some((m) => m.title.includes('考点梳理'))).toBe(false);
    app = mount(ExamPrepView, {
      target: document.body,
      props: {
        planId: plan.id,
        create: false,
        onNavigate: vi.fn(),
        onOpenArticle: vi.fn(),
        onOpenSpace: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    await vi.waitFor(() => expect(body()).toContain('查看考点梳理'));
    expect(body()).toContain('考试涉及：高等数学、数学分析');
    expect(body()).toContain('保存笔记或闪卡时会先确认归属');
    expect(body()).toContain('考点梳理默认只保存在本次备考');
    expect(body()).toContain('仅保存在本次备考，不会自动写入课程资料');
    expect(body()).not.toContain('已同步到');
    expect(body()).not.toContain('已自动保存到');

    button('查看考点梳理').click();
    await vi.waitFor(() => expect(document.querySelector('.sheet')).not.toBeNull());
    expect(body()).toContain('这版仅保存在本次备考，没有写入任何课程资料');
    expect(body()).not.toContain('已保存到「');
    const print = vi.fn();
    vi.stubGlobal('print', print);
    vi.spyOn(window, 'print').mockImplementation(print);
    const printSheet = document.querySelector('.print-sheet');
    expect(printSheet?.textContent).toContain('一、范围与资料');
    expect(printSheet?.classList.contains('print-only')).toBe(true);
    expect(document.querySelector('.sheet')?.classList.contains('no-print')).toBe(true);
    button('打印 / 存为 PDF').click();
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });
});

describe('ExamPrepView explicit multi-course outline target', () => {
  it('syncs only to the explicitly requested course and displays that real target', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const spaceA = await lib.createSpace({ name: '目标甲课程', category: 'math' });
    const spaceB = await lib.createSpace({ name: '目标乙课程', category: 'math' });
    await lib.createArticle({
      title: '目标讲义', kind: 'text', spaceId: spaceA.id,
      blocks: [{ type: 'p', text: '极限与连续的定理' }]
    });
    const plan = await lib.createExamPlan({
      title: '显式目标联考', date: '2099-01-10', spaceIds: [spaceA.id, spaceB.id]
    });
    await lib.generateExamSheet(plan.id, 'outline', { useAi: false, targetSpaceId: spaceB.id });
    const material = await lib.getExamOutlineMaterial(plan.id);
    expect(material?.spaceId).toBe(spaceB.id);
    expect((await lib.listArticles({ spaceId: spaceA.id })).some((m) => m.title.includes('考点梳理'))).toBe(false);
    expect((await lib.listArticles({ spaceId: spaceB.id })).some((m) => m.title === '显式目标联考 · 考点梳理')).toBe(true);

    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(body()).toContain('查看考点梳理'));
    expect(body()).toContain('已同步到「目标乙课程」资料（只写入这一门）');
    expect(body()).not.toContain('已同步到「目标甲课程」');
    button('查看考点梳理').click();
    await vi.waitFor(() => expect(document.querySelector('.sheet')).not.toBeNull());
    expect(body()).toContain('这版已保存到「目标乙课程」资料');
  });
});

describe('ExamPrepView outline save-failure retry', () => {
  it('reuses the same multi-course outline version after an assistant-message save failure', async () => {
    localStorage.setItem('lo.companion.examOpen', '1');
    const spaceA = await lib.createSpace({ name: '重试甲课程', category: 'math' });
    const spaceB = await lib.createSpace({ name: '重试乙课程', category: 'math' });
    await lib.createArticle({
      title: '重试讲义', kind: 'text', spaceId: spaceA.id,
      blocks: [{ type: 'p', text: '极限的唯一性与单调有界定理证明' }]
    });
    const plan = await lib.createExamPlan({
      title: '重试联考测试', date: '2099-01-10', spaceIds: [spaceA.id, spaceB.id]
    });
    lib.setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test' });
    const calls: string[] = [];
    const responses = [
      '[[学习工具:{"tool":"outline","args":{"brief":"生成这场考试的考点梳理"}}]]',
      '# 新梳理\n\n## 极限\n\n- 定义与证明',
      '[[学习工具:{"tool":"outline","args":{"brief":"生成这场考试的考点梳理"}}]]'
    ];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      calls.push(String(init.body));
      return Response.json({ choices: [{ message: { content: responses.shift() ?? '完成' }, finish_reason: 'stop' }] });
    }));
    const originalAdd = db.chatMessages.add.bind(db.chatMessages);
    let failAssistant = true;
    const spy = vi.spyOn(db.chatMessages, 'add').mockImplementation(((msg: { role?: string }, key?: string) => {
      if (failAssistant && msg.role === 'assistant') {
        failAssistant = false;
        return Promise.reject(new Error('synthetic assistant save failure'));
      }
      return originalAdd(msg as never, key);
    }) as unknown as typeof db.chatMessages.add);

    app = mount(ExamPrepView, { target: document.body, props: {
      planId: plan.id, create: false, onNavigate: vi.fn(), onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(), onGoSettings: vi.fn()
    } });
    await vi.waitFor(() => expect(document.querySelector('[data-companion-input]')).toBeTruthy());
    const input = document.querySelector<HTMLTextAreaElement>('[data-companion-input]')!;
    input.value = '生成这场考试的考点梳理。';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    button('发送').click();

    await vi.waitFor(() => expect(document.querySelector('.companion .user-message-actions.is-failed')).toBeTruthy(), { timeout: 4000 });
    expect(document.querySelector('.companion .alert-error')?.textContent).toContain('回复保存或发送失败');
    expect(document.querySelector('.companion')?.textContent).toContain('上面已完成的学习动作已经真实保存');
    expect(document.querySelector('.companion .study-card')?.textContent).toContain('考点梳理（仅本次备考）');
    expect(await lib.listExamSheets(plan.id)).toHaveLength(1);
    expect(await lib.getExamOutlineMaterial(plan.id)).toBeUndefined();

    button('重新发送').click();
    await vi.waitFor(() => expect(body()).toContain('仅保存在本次备考中（未写入课程资料）'), { timeout: 6000 });
    await vi.waitFor(() => expect(document.querySelector('.sheet')?.textContent).toContain('新梳理'));
    expect(await lib.listExamSheets(plan.id)).toHaveLength(1);
    expect(await lib.getExamOutlineMaterial(plan.id)).toBeUndefined();
    expect((await lib.listArticles({ spaceId: spaceA.id })).some((a) => a.title.includes('考点梳理'))).toBe(false);
    expect((await lib.listArticles({ spaceId: spaceB.id })).some((a) => a.title.includes('考点梳理'))).toBe(false);
    expect(calls).toHaveLength(3); // first tool call + one outline generation + retry tool call reusing the same result
    expect(document.querySelectorAll('.companion .study-card').length).toBe(1);
    expect(body()).toContain('这版仅保存在本次备考，没有写入任何课程资料');
    spy.mockRestore();
  }, 15000);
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

describe('ExamPrepView navigation entry points', () => {
  it('keeps 全部考试, offers 返回课程 for a course source and expands the companion for ?chat=', async () => {
    localStorage.setItem('lo.companion.examOpen', '0');
    const space = await lib.createSpace({ name: '导航调用测试课程', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '导航调用测试考试',
      date: '2099-01-10',
      spaceIds: [space.id]
    });
    const onNavigate = vi.fn();
    const onReturnCourse = vi.fn();
    app = mount(ExamPrepView, {
      target: document.body,
      props: {
        planId: plan.id,
        create: false,
        chatSessionId: 'missing-chat',
        returnCourse: { spaceId: space.id, tab: 'knowledge' },
        onReturnCourse,
        onNavigate,
        onOpenArticle: vi.fn(),
        onOpenSpace: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    await vi.waitFor(() => expect(body()).toContain('全部考试'));
    expect(body()).toContain('返回课程');
    expect(document.querySelector('.companion')).not.toBeNull();

    button('返回课程').click();
    expect(onReturnCourse).toHaveBeenCalledTimes(1);
    button('全部考试').click();
    expect(onNavigate).toHaveBeenCalledWith('/exam');
  });
});

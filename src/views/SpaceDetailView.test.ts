import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import {
  createChatSession,
  createKnowledgePoint,
  createQuestion,
  createSpace,
  createStudyTask,
  getSpace,
  listWrongQuestions,
  submitQuestionAttempt,
  type StudySpace
} from '../lib';
import { rememberCourseReturn, resetNavigationForTests } from '../components/navigation';
import SpaceDetailView from './SpaceDetailView.svelte';

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, getSpace: vi.fn(actual.getSpace) };
});

let app: ReturnType<typeof mount> | null = null;
const props = (spaceId: string, initialTab?: string, extra: Record<string, unknown> = {}) => ({
  spaceId,
  initialTab,
  onBack: vi.fn(),
  onOpenArticle: vi.fn(),
  onGoSettings: vi.fn(),
  onTabChange: vi.fn(),
  onOpenLesson: vi.fn(),
  ...extra
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  resetNavigationForTests();
});

async function mountCourse(initialTab?: string, extra: Record<string, unknown> = {}) {
  const space: StudySpace = await createSpace({ name: `B2测试课程${Math.random().toString(36).slice(2, 6)}`, category: 'math' });
  const p = props(space.id, initialTab, extra);
  app = mount(SpaceDetailView, { target: document.body, props: p });
  flushSync();
  await vi.waitFor(() => expect(document.querySelector('.course-status')).not.toBeNull());
  return { space, p };
}

describe('SpaceDetailView B2 layout', () => {
  it('focuses the Atlas knowledge editor and returns to the trigger on Escape', async () => {
    document.body.dataset.studyPage = 'space-detail';
    try {
      await mountCourse('knowledge', { atlas: true });
      const trigger = () => Array.from(document.querySelectorAll('button'))
        .find(b => b.textContent?.includes('新建知识点'))!;
      await vi.waitFor(() => expect(trigger()).toBeTruthy());
      const opener = trigger();
      opener.focus();
      opener.click();
      flushSync();
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('kp-name'));
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      flushSync();
      await vi.waitFor(() => expect(document.querySelector('#kp-name')).toBeNull());
      expect(document.activeElement).toBe(opener);
    } finally {
      delete document.body.dataset.studyPage;
    }
  });
  it('keeps module tabs above the collapsible course overview on Atlas material pages', async () => {
    await mountCourse('materials', { atlas: true });
    const summary = document.querySelector<HTMLDetailsElement>('details.course-overview')!;
    expect(summary).toBeTruthy();
    expect(summary.open).toBe(false);
    expect(document.querySelector('.tab-nav')!.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    summary.querySelector('summary')!.click();
    expect(summary.open).toBe(true);
    expect(summary.querySelector('.week-entry')).toBeTruthy();
  });
  it('shows four tabs, the course status bar and defaults to 课堂', async () => {
    const { p } = await mountCourse();
    const tabs = Array.from(document.querySelectorAll('.tab-nav .tab-btn')).map((b) =>
      b.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(tabs).toEqual(['课堂', '资料', '知识', '练习']);
    expect(document.querySelector('.course-status')).not.toBeNull();
    expect(document.querySelector('.lessons')).not.toBeNull();
    expect(document.querySelector('.knowledge-tab')).toBeNull();
    expect(document.querySelector('.exams-tab')).toBeNull();
    expect(document.body.textContent).not.toContain('总览');
    expect(document.body.textContent).not.toContain('长期记忆');

    const materialTab = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-nav .tab-btn')).find((b) =>
      b.textContent?.includes('资料')
    )!;
    materialTab.click();
    flushSync();
    expect(p.onTabChange).toHaveBeenCalledWith('materials');

    const knowledgeTab = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-nav .tab-btn')).find((b) =>
      b.textContent?.includes('知识')
    )!;
    knowledgeTab.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.knowledge-tab')).not.toBeNull());
    expect(document.querySelector('.exams-tab')).toBeNull();
    expect(document.body.textContent).toContain('章节知识');
    expect(document.body.textContent).not.toContain('题库与错题');

    const practiceTab = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-nav .tab-btn')).find((b) =>
      b.textContent?.includes('练习')
    )!;
    practiceTab.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.exams-tab')).not.toBeNull());
    expect(document.querySelector('.knowledge-tab')).toBeNull();
    expect(document.body.textContent).toContain('题库与错题');
    expect(p.onTabChange).toHaveBeenLastCalledWith('practice');
  });

  it('hides zero stats and empty filters when a course has no knowledge points', async () => {
    await mountCourse('knowledge');
    await vi.waitFor(() => expect(document.querySelector('.knowledge-tab')).not.toBeNull());
    expect(document.body.textContent).not.toContain('共 0 个知识点');
    expect(document.body.textContent).not.toContain('已掌握 0');
    expect(document.querySelector('.knowledge-tab .list-toolbar')).toBeNull();
    expect(document.querySelector('.knowledge-tab .filter-chips')).toBeNull();
    expect(document.body.textContent).toContain('还没有知识点');
    expect(
      Array.from(document.querySelectorAll<HTMLButtonElement>('.knowledge-tab button')).some((b) =>
        b.textContent?.includes('新建知识点')
      )
    ).toBe(true);
  });

  it('distinguishes a course load failure (with retry) from a missing course', async () => {
    vi.mocked(getSpace).mockRejectedValueOnce(new Error('离线了'));
    app = mount(SpaceDetailView, { target: document.body, props: props('sp-load-fail') });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('课程加载失败'));
    expect(document.body.textContent).toContain('离线了');
    expect(document.body.textContent).not.toContain('未找到该课程');
    const retry = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('重试')
    )!;
    retry.click();
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('未找到该课程'));

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    app = mount(SpaceDetailView, { target: document.body, props: props('sp-missing') });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('未找到该课程'));
    expect(document.body.textContent).not.toContain('课程加载失败');
  });

  it('switches to materials and opens the web browser panel when Ice requests it', async () => {
    const { p } = await mountCourse('lessons');
    window.dispatchEvent(new CustomEvent('ice-study-browser-command', { detail: { action: 'open' } }));
    flushSync();
    expect(p.onTabChange).toHaveBeenCalledWith('materials');
    await vi.waitFor(() => expect(document.querySelector('.study-browser')).not.toBeNull());
  });

  it('maps legacy tabs: overview -> 课堂, knowledge -> 知识, exams/wrongs/practice -> 练习', async () => {
    await mountCourse('overview');
    expect(document.querySelector('.lessons')).not.toBeNull();
    expect(
      Array.from(document.querySelectorAll('.tab-nav .tab-btn')).find(
        (b) => b.getAttribute('aria-selected') === 'true'
      )?.textContent
    ).toContain('课堂');
    unmount(app!);

    await mountCourse('knowledge');
    await vi.waitFor(() => expect(document.querySelector('.knowledge-tab')).not.toBeNull());
    expect(document.querySelector('.exams-tab')).toBeNull();
    expect(
      Array.from(document.querySelectorAll('.tab-nav .tab-btn')).find(
        (b) => b.getAttribute('aria-selected') === 'true'
      )?.textContent
    ).toContain('知识');
    unmount(app!);

    await mountCourse('exams');
    await vi.waitFor(() => expect(document.querySelector('.exams-tab')).not.toBeNull());
    expect(document.querySelector('.knowledge-tab')).toBeNull();
    expect(
      Array.from(document.querySelectorAll('.tab-nav .tab-btn')).find(
        (b) => b.getAttribute('aria-selected') === 'true'
      )?.textContent
    ).toContain('练习');
    unmount(app!);

    await mountCourse('practice');
    await vi.waitFor(() => expect(document.querySelector('.exams-tab')).not.toBeNull());
    expect(document.querySelector('.knowledge-tab')).toBeNull();
  });

  it('shows short-term tasks and teacher notes in the course overview strip', async () => {
    const space = await createSpace({
      name: `任务备注测试${Math.random().toString(36).slice(2, 6)}`,
      category: 'math',
      notes: '老师要求周三前交实验报告'
    });
    await createStudyTask({
      spaceId: space.id,
      title: '第三章习题 P52',
      dueDate: '2099-01-05'
    });
    app = mount(SpaceDetailView, { target: document.body, props: props(space.id) });
    flushSync();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-course-brief]')?.textContent).toContain('第三章习题 P52');
    });
    expect(document.querySelector('[data-course-notes]')?.textContent).toContain('老师要求周三前交实验报告');
    expect(document.querySelectorAll('.tab-nav .tab-btn')).toHaveLength(4);
  });

  it('opens the planner editor from ?tab=plan and from the 本周任务 status entry', async () => {
    const { space, p } = await mountCourse('plan');
    await vi.waitFor(() => expect(document.querySelector('.planner-shell')).not.toBeNull());
    expect(document.querySelector('.planner-tab')).not.toBeNull();
    expect(document.querySelector('.lessons')).toBeNull();
    expect(document.querySelectorAll('.tab-nav .tab-btn[aria-selected="true"]').length).toBe(0);

    await vi.waitFor(() => expect(document.querySelector('.planner-head')).not.toBeNull());
    const back = Array.from(document.querySelectorAll<HTMLButtonElement>('.planner-head button')).find((b) =>
      b.textContent?.includes('返回课程')
    )!;
    back.click();
    flushSync();
    expect(p.onTabChange).toHaveBeenCalledWith('lessons');
    expect(document.querySelector('.planner-shell')).toBeNull();
    expect(document.querySelector('.lessons')).not.toBeNull();

    // Status bar week entry opens the planner; its numbers follow real planner tasks.
    // Use today's local date so this fixture stays inside the current week on any day.
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    await createStudyTask({
      spaceId: space.id,
      title: '本周复盘',
      priority: 1,
      estimatedMinutes: 20,
      dueDate: today
    });
    const week = document.querySelector<HTMLButtonElement>('.week-entry')!;
    await vi.waitFor(() => expect(week.textContent).toContain('本周复盘'));
    week.click();
    flushSync();
    expect(document.querySelector('.planner-shell')).not.toBeNull();
  });

  it('returns to the original tab/subpage after closing the planner (including wrongs)', async () => {
    const { p } = await mountCourse('materials');
    document.querySelector<HTMLButtonElement>('.week-entry')!.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.planner-shell')).not.toBeNull());
    const back = [...document.querySelectorAll<HTMLButtonElement>('.planner-head button')].find((b) =>
      b.textContent?.includes('返回课程')
    )!;
    back.click();
    flushSync();
    expect(p.onTabChange).toHaveBeenLastCalledWith('materials');
    expect(document.querySelector('.planner-shell')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    const wrongMount = await mountCourse('wrongs');
    await vi.waitFor(() => expect(document.querySelector('.exams-tab')).not.toBeNull());
    await vi.waitFor(() =>
      expect(document.querySelector('.pane-btn.is-active')?.textContent).toContain('错题本')
    );
    document.querySelector<HTMLButtonElement>('.week-entry')!.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.planner-shell')).not.toBeNull());
    [...document.querySelectorAll<HTMLButtonElement>('.planner-head button')]
      .find((b) => b.textContent?.includes('返回课程'))!
      .click();
    flushSync();
    expect(wrongMount.p.onTabChange).toHaveBeenLastCalledWith('wrongs');
    expect(document.querySelector('.planner-shell')).toBeNull();
    expect(document.querySelector('.exams-tab')).not.toBeNull();
    expect(document.querySelector('.knowledge-tab')).toBeNull();
    expect(document.querySelector('.pane-btn.is-active')?.textContent).toContain('错题本');
  });

  it('restores the last non-plan tab when opening ?tab=plan directly after a reload', async () => {
    const space = await createSpace({ name: `规划返回测试${Math.random().toString(36).slice(2, 6)}`, category: 'math' });
    rememberCourseReturn(space.id, 'materials');
    const p = props(space.id, 'plan');
    app = mount(SpaceDetailView, { target: document.body, props: p });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.planner-shell')).not.toBeNull());
    [...document.querySelectorAll<HTMLButtonElement>('.planner-head button')]
      .find((b) => b.textContent?.includes('返回课程'))!
      .click();
    flushSync();
    expect(p.onTabChange).toHaveBeenLastCalledWith('materials');
  });

  it('switches legacy wrong targets to the wrong book and locates wrong, question and knowledge targets', async () => {
    const space = await createSpace({ name: `定位测试${Math.random().toString(36).slice(2, 6)}`, category: 'math' });
    const kp = await createKnowledgePoint({
      spaceId: space.id,
      name: '条件概率',
      description: '在已知条件下计算概率。',
      masteryScore: 30
    });
    const question = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kp.id,
      type: 'fill_blank',
      prompt: '请填写唯一答案：6×7=?',
      answer: '42',
      difficulty: 3,
      sourceType: 'manual'
    });
    await submitQuestionAttempt(question.id, '41');
    const wrongs = await listWrongQuestions(space.id);
    expect(wrongs.length).toBeGreaterThanOrEqual(1);
    const wrong = wrongs.find((item) => item.questionId === question.id) ?? wrongs[0];

    // Old ?tab=exams&wrong=<id> opens the wrong book directly and highlights that wrong question.
    const wrongMount = props(space.id, 'exams', { initialWrongId: wrong.id });
    app = mount(SpaceDetailView, { target: document.body, props: wrongMount });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.exams-tab')).not.toBeNull());
    await vi.waitFor(() =>
      expect(document.querySelector(`[data-wrong-id="${wrong.id}"]`)?.classList.contains('is-located')).toBe(true)
    );
    expect(document.querySelector('.pane-btn.is-active')?.textContent).toContain('错题本');

    if (app) unmount(app);
    document.body.innerHTML = '';
    const questionMount = props(space.id, 'exams', { initialQuestionId: question.id });
    app = mount(SpaceDetailView, { target: document.body, props: questionMount });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.exams-tab')).not.toBeNull());
    await vi.waitFor(() =>
      expect(
        document.querySelector(`[data-question-id="${question.id}"]`)?.classList.contains('is-located')
      ).toBe(true)
    );
    expect(document.querySelector('.pane-btn.is-active')?.textContent).toContain('课程题库');

    if (app) unmount(app);
    document.body.innerHTML = '';
    const kpMount = props(space.id, 'knowledge', { initialKpId: kp.id });
    app = mount(SpaceDetailView, { target: document.body, props: kpMount });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.knowledge-tab')).not.toBeNull());
    await vi.waitFor(() =>
      expect(document.querySelector(`[data-kp-id="${kp.id}"]`)?.classList.contains('is-highlight')).toBe(true)
    );
    expect(document.querySelector(`[data-kp-id="${kp.id}"] .kp-detail`)).not.toBeNull();
  });

  it('shows explicit notices when wrong/question/knowledge targets are missing', async () => {
    const space = await createSpace({ name: `缺失测试${Math.random().toString(36).slice(2, 6)}`, category: 'math' });
    const missingWrong = props(space.id, 'wrongs', { initialWrongId: 'missing-wrong' });
    app = mount(SpaceDetailView, { target: document.body, props: missingWrong });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('找不到这道错题'));

    if (app) unmount(app);
    document.body.innerHTML = '';
    const missingQuestion = props(space.id, 'exams', { initialQuestionId: 'missing-question' });
    app = mount(SpaceDetailView, { target: document.body, props: missingQuestion });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('找不到这道题目'));

    if (app) unmount(app);
    document.body.innerHTML = '';
    const missingKp = props(space.id, 'knowledge', { initialKpId: 'missing-kp' });
    app = mount(SpaceDetailView, { target: document.body, props: missingKp });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('找不到这个知识点'));
  });

  it('shows old course chat content or a clear notice instead of silently landing on lessons', async () => {
    const { space } = await mountCourse('exams');
    const oldChat = await createChatSession({
      spaceId: space.id,
      title: '课程旧对话标题',
      sourceMode: 'chat'
    });
    if (app) unmount(app);
    document.body.innerHTML = '';

    const existingMount = props(space.id, 'chat', { chatSessionId: oldChat.id });
    app = mount(SpaceDetailView, { target: document.body, props: existingMount });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('关于本课程的旧对话'));
    expect(document.body.textContent).toContain('课程旧对话标题');
    expect(document.body.textContent).toContain('这个对话还没有消息');
    expect(document.querySelector('.lessons')).toBeNull();

    if (app) unmount(app);
    document.body.innerHTML = '';
    const chatMount = props(space.id, 'chat', { chatSessionId: 'missing-session' });
    app = mount(SpaceDetailView, { target: document.body, props: chatMount });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('找不到这个对话'));
    expect(document.querySelector('.lessons')).toBeNull();
    expect(document.querySelector('.chat-fallback')).not.toBeNull();
    const back = [...document.querySelectorAll<HTMLButtonElement>('.chat-fallback button')].find((b) =>
      b.textContent?.includes('返回课堂')
    )!;
    back.click();
    flushSync();
    expect(chatMount.onTabChange).toHaveBeenCalledWith('lessons');
  });
});

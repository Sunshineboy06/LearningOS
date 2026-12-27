import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import {
  createArticle,
  createChatSession,
  createEnglishCoachSession,
  createExamPlan,
  createFlashcard,
  createLesson,
  createSpace,
  createStudyTask,
  saveLastLearningLocation,
  saveWord
} from '../lib';
import { readEnglishCoachHandoff } from '../components/english/coach/handoff';
import { db } from '../lib/db';
import TodayView from './TodayView.svelte';

const listStudyTasksSpy = vi.hoisted(() => vi.fn());
vi.mock('../lib/light', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/light')>();
  return {
    ...actual,
    listStudyTasks: (...args: Parameters<typeof actual.listStudyTasks>) => {
      listStudyTasksSpy(...args);
      return actual.listStudyTasks(...args);
    }
  };
});

let app: ReturnType<typeof mount> | null = null;
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 6000, interval: 20 });

function button(label: string, root: ParentNode = document): HTMLButtonElement {
  const node = Array.from(root.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
}

function dateAfter(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
}

function makeArticle(title = '待读文章') {
  return createArticle({ title, kind: 'text', blocks: [{ type: 'p', text: '正文内容' }] });
}

function makeDueWord() {
  return saveWord(
    { word: 'review', forms: ['review'], senses: [], tags: [], oxford: false, collins: 0 },
    { articleId: 'sample', articleTitle: 'Reading', sentence: 'Review this.' }
  );
}

function actionTexts(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.action')).map(
    (node) => node.textContent ?? ''
  );
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  sessionStorage.setItem('lo.airIntroPlayed', '1');
  await Promise.all([
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.metadata.clear(),
    db.spaces.clear(),
    db.studyTasks.clear(),
    db.examPlans.clear(),
    db.flashcards.clear(),
    db.words.clear(),
    db.inquiries.clear(),
    db.notifications.clear(),
    db.lessons.clear(),
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.exams.clear(),
    db.diagnosticSessions.clear(),
    db.englishCoachSessions.clear(),
    db.englishCoachTasks.clear(),
    db.englishCoachMaterials.clear(),
    db.englishCoachMessages.clear(),
    db.englishCoachDrafts.clear()
  ]);
  // These UI tests assert the disabled state and must never reach the network for default feeds.
  vi.stubGlobal('fetch', vi.fn(() => {
    throw new Error('测试不联网');
  }));
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({ enabled: false, dailyLimit: 3, sources: ['https://example.com/feed'] })
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('TodayView reading entry card', () => {
  it('keeps daily reading and a single first-day import action', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    app = mount(TodayView, {
      target: document.body,
      props: { onOpenArticle, onOpenSpace, onNavigate, onGoReview }
    });
    flushSync();

    await wait(() =>
      expect(document.body.textContent).toContain('从一篇文章或一份讲义开始')
    );

    const entry = document.querySelector<HTMLElement>('.today-reading');
    expect(entry).toBeTruthy();
    expect(entry?.textContent).toContain('今日推送 · 独立阅读');
    expect(entry?.textContent).toContain('每日推送未开启');
    expect(entry?.textContent).not.toContain('添加资料');
    expect(entry?.textContent).not.toContain('英语板块');

    button('去开启', entry as ParentNode).click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=daily');

    expect(
      Array.from(entry!.querySelectorAll('button')).some((b) => b.textContent?.includes('阅读空间'))
    ).toBe(false);
    expect(
      Array.from(entry!.querySelectorAll('button')).some((b) => b.textContent?.includes('打开今日推送'))
    ).toBe(false);

    expect(entry?.querySelector('.tr-add-import')).toBeNull();
    button('导入第一份资料').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=import');

    // Cold start offers three gentle entries: import material, create a course, practise English.
    const rows = actionTexts();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('导入第一份资料');
    expect(rows[1]).toContain('建一门课');
    expect(rows[2]).toContain('练一段英语');
    button('建一门课').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/spaces?new=1');
    button('练一段英语').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/english');
    expect(document.querySelectorAll('.today-page .btn-primary').length).toBe(1);
  });
});

describe('TodayView task loading cache', () => {
  it('reuses per-course tasks across quick remounts instead of re-running N+1 queries', async () => {
    const a = await createSpace({ name: '缓存课甲' });
    const b = await createSpace({ name: '缓存课乙' });
    await createStudyTask({ spaceId: a.id, title: '甲任务' });
    await createStudyTask({ spaceId: b.id, title: '乙任务' });
    listStudyTasksSpy.mockClear();
    const props = {
      onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(),
      onNavigate: vi.fn(),
      onGoReview: vi.fn()
    };
    app = mount(TodayView, { target: document.body, props });
    flushSync();
    await wait(() => expect(document.body.textContent).toContain('本周任务'));
    expect(listStudyTasksSpy).toHaveBeenCalledTimes(2);
    expect(new Set(listStudyTasksSpy.mock.calls.map((call) => call[0]))).toEqual(
      new Set([a.id, b.id])
    );

    unmount(app);
    app = null;
    document.body.innerHTML = '';
    app = mount(TodayView, { target: document.body, props });
    flushSync();
    await wait(() => expect(document.body.textContent).toContain('本周任务'));
    expect(listStudyTasksSpy).toHaveBeenCalledTimes(2);
  });
});

describe('TodayView 接着来 digest integration', () => {
  function mountToday(props: {
    atlas?: boolean;
    onOpenArticle: ReturnType<typeof vi.fn>;
    onOpenSpace: ReturnType<typeof vi.fn>;
    onNavigate: ReturnType<typeof vi.fn>;
    onGoReview: ReturnType<typeof vi.fn>;
    onReplayTour?: ReturnType<typeof vi.fn>;
  }) {
    app = mount(TodayView, { target: document.body, props });
    flushSync();
  }

  it('pins the last lesson and restores its chat session', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    const space = await createSpace({ name: '高等数学' });
    const lesson = await createLesson({ spaceId: space.id, title: '第一讲 极限' });
    const session = await createChatSession({
      spaceId: space.id,
      lessonId: lesson.id,
      sourceMode: 'chat'
    });
    await makeArticle();
    saveLastLearningLocation({
      route: `#/lessons/${encodeURIComponent(lesson.id)}`,
      label: `${space.name} · ${lesson.title}`,
      spaceId: space.id
    });

    mountToday({ onOpenArticle, onOpenSpace, onNavigate, onGoReview });

    await wait(() => {
      expect(document.body.textContent).toContain('继续上次课堂');
      expect(document.body.textContent).toContain('接着来');
    });
    const lead = document.querySelector<HTMLElement>('.action.lead');
    expect(lead?.textContent).toContain('上次停在');
    expect(lead?.textContent).toContain(`${space.name} · ${lesson.title}`);
    button('继续上次课堂', lead as ParentNode).click();
    expect(onNavigate).toHaveBeenLastCalledWith(
      `/lessons/${encodeURIComponent(lesson.id)}?chat=${encodeURIComponent(session.id)}`
    );
    expect(document.querySelectorAll('.today-page .btn-primary').length).toBe(1);
    expect(document.querySelector('.today-reading .btn-primary')).toBeNull();
  });

  it('orders candidates as exam sprint > lesson > review > reading', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    const space = await createSpace({ name: '高等数学' });
    const lesson = await createLesson({ spaceId: space.id, title: '第一讲 极限' });
    const session = await createChatSession({
      spaceId: space.id,
      lessonId: lesson.id,
      sourceMode: 'chat'
    });
    const plan = await createExamPlan({
      title: '期末',
      date: dateAfter(5),
      spaceIds: [space.id]
    });
    await makeDueWord();
    await makeArticle();
    saveLastLearningLocation({
      route: `#/lessons/${encodeURIComponent(lesson.id)}`,
      label: `${space.name} · ${lesson.title}`,
      spaceId: space.id
    });

    mountToday({ onOpenArticle, onOpenSpace, onNavigate, onGoReview });

    await wait(() => {
      expect(document.body.textContent).toContain('冲刺备考');
      expect(document.body.textContent).toContain('继续上次课堂');
      expect(document.body.textContent).toContain('待复习 1 个英语生词');
      expect(document.body.textContent).toContain('继续阅读');
    });
    const rows = actionTexts();
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain('期末还有 5 天');
    expect(rows[0]).toContain('冲刺备考');
    expect(rows[1]).toContain('继续上次课堂');
    expect(rows[2]).toContain('待复习 1 个英语生词');
    expect(rows[3]).toContain('继续阅读');

    button('冲刺备考').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/exam/' + encodeURIComponent(plan.id));
    button('继续上次课堂').click();
    expect(onNavigate).toHaveBeenLastCalledWith(
      `/lessons/${encodeURIComponent(lesson.id)}?chat=${encodeURIComponent(session.id)}`
    );
    expect(document.querySelectorAll('.today-page .btn-primary').length).toBe(1);
    expect(document.querySelector('.today-reading .btn-primary')).toBeNull();
  });

  it('reserves a reading slot even when more than five other candidates exist', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    const space = await createSpace({ name: '高等数学' });
    const lesson = await createLesson({ spaceId: space.id, title: '第一讲 极限' });
    await createChatSession({ spaceId: space.id, lessonId: lesson.id, sourceMode: 'chat' });
    await createExamPlan({ title: '期末', date: dateAfter(5), spaceIds: [space.id] });
    await createStudyTask({ spaceId: space.id, title: '整理笔记' });
    await makeDueWord();
    await createFlashcard({ front: '什么是极限？', back: '趋近过程中的稳定值' });
    const article = await makeArticle();
    saveLastLearningLocation({
      route: `#/lessons/${encodeURIComponent(lesson.id)}`,
      label: `${space.name} · ${lesson.title}`,
      spaceId: space.id
    });

    mountToday({ onOpenArticle, onOpenSpace, onNavigate, onGoReview });

    await wait(() => {
      expect(document.body.textContent).toContain('冲刺备考');
      expect(document.body.textContent).toContain('继续上次课堂');
      expect(document.body.textContent).toContain('本周任务');
      expect(document.body.textContent).toContain('继续阅读');
    });
    const rows = actionTexts();
    expect(rows).toHaveLength(5);
    button('展开其余').click();
    flushSync();
    expect(actionTexts().length).toBeGreaterThan(5);
    button('收起').click();
    flushSync();
    expect(actionTexts()).toEqual(rows);
    expect(rows[0]).toContain('冲刺备考');
    expect(rows[rows.length - 1]).toContain('继续阅读');
    button('继续阅读').click();
    expect(onOpenArticle).toHaveBeenCalledWith(article.id, undefined);
    expect(document.querySelectorAll('.today-page .btn-primary').length).toBe(1);
    expect(document.querySelector('.today-reading .btn-primary')).toBeNull();
  });

  it('resumes the latest English Coach session through the Coach handoff', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    const session = await createEnglishCoachSession({ title: '雅思口语 Part 1', mode: 'speaking' });

    mountToday({ onOpenArticle, onOpenSpace, onNavigate, onGoReview });

    await wait(() => expect(document.body.textContent).toContain('继续英语'));
    expect(document.body.textContent).toContain('接着来');
    expect(document.body.textContent).toContain('英语练习 · 雅思口语 Part 1');
    button('继续英语').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/english?from=today');
    expect(readEnglishCoachHandoff()).toMatchObject({
      sessionId: session.session.id,
      articleId: 'english-coach-session'
    });
  });

  it('resumes an unfinished diagnostic from Today', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    const space = await createSpace({ name: '概率论' });
    const plan = await createExamPlan({ title: '概率论期末', date: dateAfter(5), spaceIds: [space.id] });
    const now = Date.now();
    await db.diagnosticSessions.put({
      id: 'diag-in-progress',
      spaceId: space.id,
      status: 'in_progress',
      targetQuestionCount: 6,
      currentDifficulty: 3,
      askedQuestionIds: ['q1', 'q2'],
      answers: [
        { questionId: 'q1', difficulty: 3, userAnswer: 'A', correct: true, answeredAt: now - 1000 },
        { questionId: 'q2', difficulty: 3, userAnswer: 'B', correct: false, answeredAt: now }
      ],
      startedAt: now - 2000,
      updatedAt: now,
      examPlanId: plan.id
    });

    mountToday({ onOpenArticle, onOpenSpace, onNavigate, onGoReview });

    await wait(() => expect(document.body.textContent).toContain('继续诊断'));
    expect(document.body.textContent).toContain('上次诊断 · 概率论期末 · 已完成 2/6 题');
    button('继续诊断').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/exam/' + encodeURIComponent(plan.id));
  });

  it('resumes an unfinished mock exam from Today', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    const space = await createSpace({ name: '线性代数' });
    const plan = await createExamPlan({ title: '线代期末', date: dateAfter(5), spaceIds: [space.id] });
    const now = Date.now();
    await db.exams.put({
      id: 'mock-in-progress',
      spaceId: space.id,
      title: '线代模拟卷二',
      durationMinutes: 60,
      totalPoints: 100,
      status: 'in_progress',
      items: [{ questionId: 'q1', points: 10, userAnswer: 'A' }],
      startedAt: now - 1000,
      createdAt: now - 2000,
      updatedAt: now,
      examPlanId: plan.id
    });

    mountToday({ onOpenArticle, onOpenSpace, onNavigate, onGoReview });

    await wait(() => expect(document.body.textContent).toContain('继续模考'));
    expect(document.body.textContent).toContain('上次模考 · 线代模拟卷二 · 还没交卷');
    button('继续模考').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/exam/' + encodeURIComponent(plan.id));
  });

  it('restores the reading page and chat session from the last article location', async () => {
    const onOpenArticle = vi.fn();
    const onOpenSpace = vi.fn();
    const onNavigate = vi.fn();
    const onGoReview = vi.fn();
    const space = await createSpace({ name: '高等数学' });
    await createExamPlan({ title: '期末', date: dateAfter(5), spaceIds: [space.id] });
    const article = await makeArticle('阅读会话文章');
    const session = await createChatSession({
      articleId: article.id,
      spaceId: space.id,
      sourceMode: 'material_assisted'
    });
    saveLastLearningLocation({
      route: `#/read/${encodeURIComponent(article.id)}`,
      articleId: article.id,
      spaceId: space.id,
      page: 3,
      label: article.title
    });

    mountToday({ onOpenArticle, onOpenSpace, onNavigate, onGoReview });

    // The sprint action only appears once getTodayDigest() resolves.
    await wait(() => expect(document.body.textContent).toContain('冲刺备考'));
    button('继续阅读').click();
    expect(onNavigate).toHaveBeenLastCalledWith(
      `/read/${encodeURIComponent(article.id)}?page=3&tab=chat&session=${encodeURIComponent(session.id)}`
    );
    expect(onOpenArticle).not.toHaveBeenCalled();
  });

  it('hides legacy sky switcher and intro replay in atlas preview while keeping feature tour', () => {
    const onReplayTour = vi.fn();
    mountToday({
      atlas: true,
      onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(),
      onNavigate: vi.fn(),
      onGoReview: vi.fn(),
      onReplayTour
    });

    expect(document.querySelector('[data-tour="today-sky"]')).toBeNull();
    expect(document.querySelector('.air-stage')).toBeNull();
    expect(document.querySelector('[aria-label="重播 Learning OS 开场动画"]')).toBeNull();

    const tourBtn = document.querySelector<HTMLButtonElement>('[data-tour="today-tour-replay"]');
    expect(tourBtn).not.toBeNull();
    tourBtn!.click();
    expect(onReplayTour).toHaveBeenCalledTimes(1);
  });

  it('does not mount a second intro overlay inside TodayView during atlas preview', () => {
    sessionStorage.removeItem('lo.airIntroPlayed');
    mountToday({
      atlas: true,
      onOpenArticle: vi.fn(),
      onOpenSpace: vi.fn(),
      onNavigate: vi.fn(),
      onGoReview: vi.fn()
    });

    expect(document.querySelector('.air-stage')).toBeNull();
    expect(document.querySelector('.greeting')).not.toBeNull();
  });
});

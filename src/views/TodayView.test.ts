import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import {
  createArticle,
  createChatSession,
  createExamPlan,
  createFlashcard,
  createLesson,
  createSpace,
  createStudyTask,
  saveLastLearningLocation,
  saveWord
} from '../lib';
import { db } from '../lib/db';
import TodayView from './TodayView.svelte';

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
    db.chatMessages.clear()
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
  it('keeps the existing Today actions and adds 今日推送/独立阅读 + 添加资料/导入 entries', async () => {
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
    expect(entry?.textContent).toContain('添加资料');
    expect(entry?.textContent).not.toContain('英语板块');

    button('去开启', entry as ParentNode).click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=daily');

    expect(
      Array.from(entry!.querySelectorAll('button')).some((b) => b.textContent?.includes('阅读空间'))
    ).toBe(false);
    expect(
      Array.from(entry!.querySelectorAll('button')).some((b) => b.textContent?.includes('打开今日推送'))
    ).toBe(false);

    button('添加资料 / 导入', entry as ParentNode).click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=import');

    button('导入第一份资料').click();
    expect(onNavigate).toHaveBeenLastCalledWith('/reading?tab=import');
    expect(document.querySelectorAll('.today-page .btn-primary').length).toBe(1);
  });
});

describe('TodayView 接着来 digest integration', () => {
  function mountToday(props: {
    onOpenArticle: ReturnType<typeof vi.fn>;
    onOpenSpace: ReturnType<typeof vi.fn>;
    onNavigate: ReturnType<typeof vi.fn>;
    onGoReview: ReturnType<typeof vi.fn>;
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
    expect(rows[0]).toContain('冲刺备考');
    expect(rows[rows.length - 1]).toContain('继续阅读');
    button('继续阅读').click();
    expect(onOpenArticle).toHaveBeenCalledWith(article.id, undefined);
    expect(document.querySelectorAll('.today-page .btn-primary').length).toBe(1);
    expect(document.querySelector('.today-reading .btn-primary')).toBeNull();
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
});

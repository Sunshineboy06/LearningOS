import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import TodayView from '../views/TodayView.svelte';
import { finishOnboarding } from '../components/onboarding/onboarding';
import {
  createArticle, createFlashcard, createSpace, createExamPlan, ensureSampleArticle, saveLastLearningLocation,
  saveWord, updateArticleMeta
} from '../lib';
import './study-fixture';

let view: ReturnType<typeof mount>;
const props = {
  onOpenArticle: vi.fn(), onOpenSpace: vi.fn(), onNavigate: vi.fn(), onGoReview: vi.fn()
};

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.setItem('lo.airIntroPlayed', '1');
  await ensureSampleArticle();
});
afterEach(async () => {
  if (view) await unmount(view);
  sessionStorage.clear();
  localStorage.clear();
});

async function firstAction() {
  view = mount(TodayView, { target: document.body, props });
  const first = () => document.querySelector<HTMLButtonElement>('.action.lead button');
  await vi.waitFor(() => expect(first()).toBeTruthy());
  return first()!;
}

it('does not infer previous reading or invent a name after skip', async () => {
  finishOnboarding();
  expect((await firstAction()).textContent).toContain('导入第一份资料');
  expect(document.body.textContent).toContain('今天想学点什么');
  expect(document.body.textContent).not.toMatch(/，ice|继续阅读|刚才那道题/);
});

it('continues an empty course instead of suggesting the sample', async () => {
  const course = await createSpace({ name: '概率论' });
  finishOnboarding('course', '/spaces/' + course.id + '?tab=materials');
  const first = await firstAction();
  expect(first.textContent).toContain('添加第一份资料');
  first.click();
  expect(props.onOpenSpace).toHaveBeenCalledWith(course.id, 'materials');
});

it('returns to a new exam outside the usual two-week window', async () => {
  const course = await createSpace({ name: '概率论' });
  const plan = await createExamPlan({ title: '概率论 期末', date: '2099-01-01', spaceIds: [course.id] });
  finishOnboarding('exam', '/exam/' + plan.id);
  const first = await firstAction();
  expect(first.textContent).toContain('继续备考');
  first.click();
  expect(props.onNavigate).toHaveBeenCalledWith('/exam/' + plan.id);
});

it('offers the word book after the first save while keeping reading first', async () => {
  finishOnboarding('read');
  await saveWord({ word: 'review', forms: ['review'], senses: [], tags: [], oxford: false, collins: 0 },
    { articleId: 'sample', articleTitle: 'Reading', sentence: 'Review this.' });
  expect((await firstAction()).textContent).toContain('继续阅读');
  expect(document.body.textContent).toContain('查看词本');
});

it('shows English words and knowledge flashcards as separate due tasks', async () => {
  finishOnboarding('read');
  await saveWord({ word: 'review', forms: ['review'], senses: [], tags: [], oxford: false, collins: 0 },
    { articleId: 'sample', articleTitle: 'Reading', sentence: 'Review this.' });
  await createFlashcard({ front: '什么是条件概率？', back: 'P(B|A)=P(AB)/P(A)' });
  view = mount(TodayView, { target: document.body, props });
  await vi.waitFor(() => expect(document.body.textContent).toContain('待复习 1 个英语生词'));
  expect(document.body.textContent).toContain('待复习 1 张知识闪卡');

  const wordAction = [...document.querySelectorAll<HTMLButtonElement>('.action button')]
    .find((node) => node.textContent?.includes('去背单词'))!;
  wordAction.click();
  expect(props.onGoReview).toHaveBeenCalled();

  const cardAction = [...document.querySelectorAll<HTMLButtonElement>('.action button')]
    .find((node) => node.textContent?.includes('复习闪卡'))!;
  cardAction.click();
  expect(props.onNavigate).toHaveBeenCalledWith('/review?tab=cards');
});

it('respects a manual completion even if the reader was closed near the top', async () => {
  const course = await createSpace({ name: '数学分析' });
  const book = await createArticle({
    title: '读完的短文', kind: 'text', spaceId: course.id, blocks: [{ type: 'p', text: '第一讲' }]
  });
  await updateArticleMeta(book.id, { studyStatus: 'completed' });
  saveLastLearningLocation({ articleId: book.id, route: '/read/' + book.id, label: book.title });
  finishOnboarding('course', '/spaces/' + course.id + '?tab=materials');
  expect((await firstAction()).textContent).toContain('查看课程资料');
  expect(document.body.textContent).not.toContain(book.title);
});

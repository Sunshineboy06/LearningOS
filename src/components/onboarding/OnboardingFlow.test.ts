import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { createExamPlan, createSpace } from '../../lib';
import Onboarding from './Onboarding.svelte';
import { readOnboarding } from './onboarding';

vi.mock('../../lib', () => ({
  listArticles: async () => [{ kind: 'sample', id: 'my article' }],
  createSpace: vi.fn(async () => ({ id: 'course', name: '概率论' })),
  createExamPlan: vi.fn(async () => ({ id: 'final' }))
}));

let app: ReturnType<typeof mount> | undefined;
const onNavigate = vi.fn();
const onDone = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  app = mount(Onboarding, { target: document.body, props: { onNavigate, onDone } });
  flushSync();
});
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
});

function click(label: string) {
  const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(label));
  if (!button) throw new Error(label);
  button.click();
  flushSync();
}

it('skips once with no setup or redirect', () => {
  click('跳过');
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(readOnboarding()?.path).toBeUndefined();
});

it.each([
  ['读英文材料', 'read', '/read/my%20article'],
  ['跟一门课', 'course', '/spaces/course?tab=materials'],
  ['快考试了', 'exam', '/exam/final']
])('opens %s directly and records the matching destination', async (label, path, target) => {
  click(label);
  if (path !== 'read') {
    for (const input of document.querySelectorAll('input')) {
      input.value = input.type === 'date' ? '2030-04-30' : '概率论';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    click('创建');
  }
  await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(onNavigate).toHaveBeenCalledWith(target);
  expect(readOnboarding()).toMatchObject({ path, target });
  expect(document.body.textContent).not.toContain('API Key');
});

it('reuses the course if creating its exam has to be retried', async () => {
  vi.mocked(createExamPlan).mockRejectedValueOnce(new Error('写入失败'));
  click('快考试了');
  for (const input of document.querySelectorAll('input')) {
    input.value = input.type === 'date' ? '2030-04-30' : '概率论';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  click('创建');
  await vi.waitFor(() => expect(document.body.textContent).toContain('写入失败'));
  expect(readOnboarding()).toBeNull();
  click('创建');
  await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith('/exam/final'));
  expect(createSpace).toHaveBeenCalledTimes(1);
});

it('keeps the desktop titlebar interactive while the guide makes the rest of the shell inert', () => {
  if (app) unmount(app);
  document.body.innerHTML = '';
  const shell = document.createElement('div');
  const titlebar = document.createElement('div');
  titlebar.setAttribute('data-window-chrome', 'true');
  const main = document.createElement('main');
  shell.append(titlebar, main);
  document.body.append(shell);

  app = mount(Onboarding, { target: shell, props: { onNavigate, onDone } });
  flushSync();
  expect(main.hasAttribute('inert')).toBe(true);
  expect(titlebar.hasAttribute('inert')).toBe(false);

  unmount(app);
  app = undefined;
  expect(main.hasAttribute('inert')).toBe(false);
});

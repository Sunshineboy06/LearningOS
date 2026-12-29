import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { createExamPlan, createSpace } from '../../lib';
import Onboarding from './Onboarding.svelte';
import { readOnboarding } from './onboarding';
import { getUiSkin, UI_SKIN_KEY } from '../skin';
import { preferences as iceSkinPreferences } from '../ice/desk/petSkin';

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

function advanceToStep(targetHeading: string) {
  for (let i = 0; i < 3; i++) {
    if (document.body.textContent?.includes(targetHeading)) return;
    const nextBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('继续')
    );
    if (!nextBtn) return;
    nextBtn.click();
    flushSync();
  }
}

it('skips once with no setup or redirect and binds default study skin', () => {
  click('跳过');
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(readOnboarding()?.path).toBeUndefined();
  expect(getUiSkin()).toBe('atlas');
  expect(localStorage.getItem(UI_SKIN_KEY)).toBe('on');
});

it('introduces Ice on step 1 and saves the chosen Ice outfit with matching line', () => {
  expect(document.body.textContent).toContain('初次见面，我是 Ice');
  expect(document.body.textContent).toContain('云朵奶娃');
  expect(document.body.textContent).toContain('樱花冰');

  click('樱花冰');
  expect(iceSkinPreferences().choice).toBe('sakura');
  expect(document.body.textContent).toContain('就让「樱花冰」陪我，继续');
});

it('shows Ice re-intro in classic skin for returning users and returns straight to Today after style step', () => {
  if (app) unmount(app);
  document.body.innerHTML = '';
  localStorage.setItem(UI_SKIN_KEY, 'off');

  app = mount(Onboarding, {
    target: document.body,
    props: { onNavigate, onDone, mode: 'returning' }
  });
  flushSync();

  expect(document.querySelector('.onboarding')?.classList.contains('is-classic-skin')).toBe(true);
  expect(document.querySelector('.ice-stage-wrap')?.classList.contains('is-classic-skin')).toBe(true);
  expect(document.body.textContent).toContain('好久不见，重新认识一下 Ice');

  click('小熊冰');
  expect(iceSkinPreferences().choice).toBe('bear');

  click('继续');
  expect(document.body.textContent).toContain('再挑一间顺眼的学习空间');
  expect(document.body.textContent).toContain('回到今天的学习');

  click('回到今天的学习');
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(readOnboarding()?.done).toBe(true);
});

it('lets first-time users bind classic or atlas space style without exposing raw skin jargon', () => {
  advanceToStep('顺眼的学习空间');
  expect(document.body.textContent).toContain('画境书房');
  expect(document.body.textContent).toContain('晴空极简');
  expect(document.body.textContent).not.toContain('新皮肤');
  expect(document.body.textContent).not.toContain('旧皮肤');

  click('晴空极简');
  expect(getUiSkin()).toBe('classic');
  expect(localStorage.getItem(UI_SKIN_KEY)).toBe('off');

  click('继续');
  expect(document.body.textContent).toContain('你现在最需要什么');

  click('空间风格');
  click('画境书房');
  expect(getUiSkin()).toBe('atlas');
  expect(localStorage.getItem(UI_SKIN_KEY)).toBe('on');
});

it.each([
  ['读英文材料', 'read', '/read/my%20article'],
  ['跟一门课', 'course', '/spaces/course?tab=materials'],
  ['快考试了', 'exam', '/exam/final']
])('opens %s directly and records the matching destination', async (label, path, target) => {
  advanceToStep('你现在最需要什么');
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
  advanceToStep('你现在最需要什么');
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

it('shows a concise non-animated guide on Android without pet or outfit selection', () => {
  if (app) unmount(app);
  document.body.innerHTML = '';
  const originalUa = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent');
  Object.defineProperty(Navigator.prototype, 'userAgent', {
    configurable: true,
    get: () => 'Mozilla/5.0 (Linux; Android 16; PA2455) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'
  });
  try {
    app = mount(Onboarding, { target: document.body, props: { onNavigate, onDone } });
    flushSync();
    const text = document.body.textContent ?? '';
    expect(text).toContain('安卓版 · 快速开始');
    expect(text).toContain('欢迎使用 Learning OS');
    expect(text).toContain('今日推送');
    expect(text).toContain('开始使用');
    expect(text).not.toContain('初次见面，我是 Ice');
    expect(text).not.toContain('装扮');
    expect(document.querySelector('.ice-stage-wrap')).toBeNull();

    click('开始使用');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(readOnboarding()?.done).toBe(true);
  } finally {
    if (originalUa) Object.defineProperty(Navigator.prototype, 'userAgent', originalUa);
    else Reflect.deleteProperty(Navigator.prototype, 'userAgent');
  }
});

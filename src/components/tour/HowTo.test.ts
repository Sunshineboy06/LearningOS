import { afterEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { flushSync, mount, unmount } from 'svelte';
import HowTo from '../HowTo.svelte';
import { getTour, TOURS } from './tours';
import type { Feature, TourStep } from './tours';

let app: ReturnType<typeof mount> | null = null;

const button = (label: string) => {
  const node = Array.from(document.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node;
};

async function settle() {
  flushSync();
  await tick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
}

afterEach(async () => {
  if (app) await unmount(app);
  app = null;
  vi.useRealTimers();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('tour definitions', () => {
  it('covers every route tour and keeps all guide feature ids available', () => {
    for (const id of ['home', 'reading', 'reader', 'browser', 'spaces', 'spaceDetail', 'lesson', 'english', 'vocab', 'flashcards', 'words', 'exam', 'footprints', 'inquiry', 'search', 'settings', 'notifications', 'iceAppearance', 'convert', 'import', 'localModels', 'focus', 'translation', 'bilingual', 'chat']) {
      expect(TOURS[id as Feature]).toBeTruthy();
      expect(TOURS[id as Feature].steps.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps desktop tours aligned with current surfaces and new features', () => {
    const stepsOf = (id: Feature): readonly TourStep[] => TOURS[id].steps;
    expect(stepsOf('vocab').some((step) => step.title.includes('随机与选词'))).toBe(true);
    expect(stepsOf('vocab').some((step) => step.title.includes('本轮难词'))).toBe(true);
    expect(stepsOf('settingsReading').some((step) => step.selector === '[data-tour="settings-reading-prefs"]')).toBe(true);
    expect(stepsOf('settingsAppearance').some((step) => step.selector === '[data-tour="settings-skin"]')).toBe(true);
    expect(stepsOf('settingsAi')[0].body).toContain('用账号登录');
    expect(stepsOf('notifications').some((step) => step.selector === '[data-tour="notif-sections"]')).toBe(true);
    expect(stepsOf('reader').some((step) => step.selector === '[data-tour="reader-practice"]')).toBe(true);
    expect(stepsOf('readingDiscover').some((step) => step.body.includes('加入今日推送'))).toBe(true);
    expect(stepsOf('english')[0].selector).toBe('[data-tour="english-home"]');
    expect(stepsOf('lesson').some((step) => step.selector === '[data-tour="lesson-flow"]')).toBe(true);
    expect(stepsOf('iceAppearance').some((step) => step.title.includes('自动换装'))).toBe(true);
  });

  it('keeps nested screen tours defined and playable', () => {
    const nestedIds: Feature[] = [
      'readingShelf', 'readingDaily', 'readingDiscover', 'readingImport', 'readingBrowserDialog',
      'readerToc', 'readerBrowserPane', 'readerToolsPanel', 'readerSelection', 'readerWordCard', 'readerSentenceCard',
      'commandPalette',
      'lessonLive', 'lessonAssets', 'lessonBoard', 'lessonNotes', 'lessonWeb', 'lessonSplit', 'lessonCompanion',
      'spaceLessons', 'spaceMaterials', 'spaceKnowledge', 'spaceExams', 'spacePlanner',
      'vocabReview', 'vocabLearn', 'vocabImmersive', 'vocabBooks',
      'englishWorkspace', 'englishHistory', 'englishMaterial', 'englishPreferences',
      'examPlan', 'examOutlineStage', 'examPracticeStage', 'examFinalStage', 'examSheet', 'examForm',
      'footprintsNotes', 'noteEditor', 'footprintsInsights', 'footprintsMemory', 'footprintsTimeline', 'footprintsStats',
      'settingsAppearance', 'settingsReading', 'settingsBookmarklet', 'settingsAi', 'settingsBackup', 'settingsTrash', 'settingsAbout'
    ];
    for (const id of nestedIds) {
      expect(TOURS[id], id).toBeTruthy();
      expect(TOURS[id].steps.length, id).toBeGreaterThanOrEqual(2);
    }
    for (const [id, tour] of Object.entries(TOURS)) {
      expect(tour.steps.length, id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('HowTo animated tour', () => {
  it('spotlights a matching page element, advances steps and closes from skip', async () => {
    const target = document.createElement('div');
    target.dataset.tour = 'reader-toolbar';
    target.getBoundingClientRect = () =>
      ({ left: 40, top: 60, right: 440, bottom: 120, width: 400, height: 60, x: 40, y: 60, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(target);

    const close = vi.fn();
    app = mount(HowTo, { target: document.body, props: { id: 'reader', close } });
    await settle();

    expect(document.body.textContent).toContain('阅读顶栏：所有阅读工具在这里');
    expect(document.querySelector('.tour-spot')).not.toBeNull();
    expect(document.querySelector('.tour-pointer')).not.toBeNull();
    expect(document.querySelector('.tour-step-count')?.textContent).toContain('1 /');

    button('下一步').click();
    await settle();
    expect(document.body.textContent).toContain('目录与页码导航');
    expect(document.querySelector('.tour-step-count')?.textContent).toContain('2 /');

    button('上一步').click();
    await settle();
    expect(document.body.textContent).toContain('阅读顶栏：所有阅读工具在这里');

    button('跳过').click();
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('falls back to a centered animated card when a target is absent', async () => {
    const close = vi.fn();
    app = mount(HowTo, { target: document.body, props: { id: 'import', close } });
    await settle();
    expect(document.querySelector('.tour-spot')).toBeNull();
    expect(document.querySelector('.tour-dim')).not.toBeNull();
    expect(document.querySelector('.tour-illustration')).not.toBeNull();
    expect(document.querySelector('.tour-card')?.classList.contains('is-center')).toBe(true);
    button('下一步').click();
    await settle();
    button('完成导览').click();
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('binds home tour copy and dialog styling to atlas vs classic skin', async () => {
    expect(getTour('home', 'atlas').steps[0].title).toContain('私人数字书房');
    expect(getTour('home', 'classic').steps[0].title).toContain('欢迎回来');
    expect(getTour('home', 'classic').steps[1].title).toContain('天空氛围');

    const close = vi.fn();
    app = mount(HowTo, { target: document.body, props: { id: 'home', skin: 'classic', close } });
    await settle();
    let dialog = document.querySelector('.tour-dialog');
    expect(dialog?.classList.contains('is-classic')).toBe(true);
    expect(dialog?.getAttribute('data-tour-skin')).toBe('classic');
    expect(document.body.textContent).toContain('欢迎回来，先看这一版怎么用');

    await unmount(app);
    app = mount(HowTo, { target: document.body, props: { id: 'home', skin: 'atlas', close } });
    await settle();
    dialog = document.querySelector('.tour-dialog');
    expect(dialog?.classList.contains('is-classic')).toBe(false);
    expect(dialog?.getAttribute('data-tour-skin')).toBe('atlas');
    expect(document.body.textContent).toContain('欢迎来到你的私人数字书房');
  });

  it('syncs atlas tour accent space with the active app shell', async () => {
    const shell = document.createElement('div');
    shell.className = 'app-shell';
    shell.dataset.studyPage = 'ice-appearance';
    document.body.appendChild(shell);

    const close = vi.fn();
    app = mount(HowTo, { target: document.body, props: { id: 'iceAppearance', skin: 'atlas', close } });
    await settle();

    const dialog = document.querySelector('.tour-dialog');
    expect(dialog?.getAttribute('data-tour-space')).toBe('ice');
    expect(document.body.textContent).toContain('Ice 的桌宠开关与形象管理');
  });

  it('opens paused and only auto-advances after clicking 自动演示', async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    app = mount(HowTo, { target: document.body, props: { id: 'import', close, auto: true } });
    flushSync();
    await tick();
    expect(document.body.textContent).toContain('小书签导入');
    expect(button('自动演示').textContent).toContain('自动演示');
    expect(button('自动演示').getAttribute('aria-pressed')).toBe('false');
    vi.advanceTimersByTime(12200);
    flushSync();
    await tick();
    expect(document.body.textContent).toContain('小书签导入');
    expect(close).not.toHaveBeenCalled();

    button('自动演示').click();
    flushSync();
    await tick();
    expect(button('自动演示中').textContent).toContain('自动演示中');
    vi.advanceTimersByTime(12200);
    flushSync();
    await tick();
    expect(document.body.textContent).toContain('安装小书签或改用粘贴');
    vi.advanceTimersByTime(12200);
    flushSync();
    await tick();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

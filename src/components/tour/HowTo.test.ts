import { afterEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { flushSync, mount, unmount } from 'svelte';
import HowTo from '../HowTo.svelte';
import { TOURS } from './tours';
import type { Feature } from './tours';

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
    for (const id of ['home', 'reading', 'reader', 'browser', 'spaces', 'spaceDetail', 'lesson', 'english', 'vocab', 'flashcards', 'words', 'exam', 'footprints', 'inquiry', 'search', 'settings', 'notifications', 'convert', 'import', 'localModels', 'focus', 'translation', 'bilingual', 'chat']) {
      expect(TOURS[id as Feature]).toBeTruthy();
      expect(TOURS[id as Feature].steps.length).toBeGreaterThanOrEqual(2);
    }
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

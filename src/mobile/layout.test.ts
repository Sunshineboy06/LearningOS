import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import MobileNav from './components/MobileNav.svelte';
import IceFloatingOrb from './components/IceFloatingOrb.svelte';
import BottomSheet from './components/BottomSheet.svelte';
import MobileTodayView from './views/MobileTodayView.svelte';
import MobileCoursesView from './views/MobileCoursesView.svelte';
import MobileReadingView from './views/MobileReadingView.svelte';
import MobileEnglishView from './views/MobileEnglishView.svelte';
import MobileFootprintsView from './views/MobileFootprintsView.svelte';
import { androidBridge, shouldFireHaptic, type HapticPattern } from './bridge';
import { resolveMobileFormFactor, MOBILE_BREAKPOINTS, mobileSheetOpenEase } from './theme/motion';
import type { MobileFormFactor } from './bridge/types';

const api = vi.hoisted(() => ({
  classifyShelfArticle: (article: {
    spaceId?: string;
    sourceType?: string;
    readingNamespace?: string;
    roleOverride?: string;
  }) => {
    if (article.spaceId || ['textbook', 'slides', 'notes', 'exercise'].includes(article.sourceType ?? '')) {
      return 'course';
    }
    if (article.readingNamespace === 'english' || article.roleOverride === 'english-reading') {
      return 'english';
    }
    return 'other';
  },
  importFile: vi.fn(),
  dueCount: vi.fn(),
  getTodayDigest: vi.fn(),
  listExamPlans: vi.fn(),
  getBookshelfDaily: vi.fn(),
  getAndroidRealtimeSyncState: vi.fn(),
  getCompanionConfig: vi.fn(),
  listSpaces: vi.fn(),
  listLessons: vi.fn(),
  listArticles: vi.fn(),
  listLocalArticleIds: vi.fn(),
  listStudyTasks: vi.fn(),
  createStudyTask: vi.fn(),
  setTaskStatus: vi.fn(),
  onPlannerChanged: vi.fn(() => () => {}),
  getVocabBookToday: vi.fn(),
  getVocabGoalState: vi.fn(),
  listVocabBooks: vi.fn(),
  listMyVocabBooks: vi.fn(),
  chooseVocabGoals: vi.fn(),
  addVocabBook: vi.fn(),
  setActiveVocabBook: vi.fn(),
  setVocabDailyNew: vi.fn(),
  learnVocabBookWord: vi.fn(),
  lookupLearnerExtension: vi.fn(),
  getVocabBookWords: vi.fn(),
  listSavedWords: vi.fn(),
  listEnglishCoachSessions: vi.fn(),
  listInquiries: vi.fn(),
  listNotes: vi.fn()
}));

vi.mock('../lib', () => api);

const now = Date.now();

function examDateFromNow(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();

  api.dueCount.mockResolvedValue(12);
  api.getCompanionConfig.mockReturnValue({ endpoints: [{ url: 'http://192.168.1.20:5190' }] });
  api.getAndroidRealtimeSyncState.mockReturnValue({
    enabled: true,
    running: true,
    status: 'idle',
    pendingChanges: 2,
    lastSyncAt: now,
    lastEndpoint: { url: 'http://192.168.1.20:5190', kind: 'lan' },
    lastError: null
  });
  api.getTodayDigest.mockResolvedValue({
    resume: {
      location: {
        route: 'read/art-en-1',
        label: '每日英语 · 晨读',
        articleId: 'art-en-1',
        updatedAt: now
      }
    },
    revisit: [],
    suggestion: { mode: 'calm', text: '继续读一段英文，保持节奏' },
    upcomingExam: null
  });
  api.listExamPlans.mockResolvedValue([
    {
      id: 'exam-1',
      title: '高等数学期末',
      date: examDateFromNow(6),
      kind: 'final',
      spaceIds: ['sp-1'],
      scopeText: '',
      lessonIds: [],
      knowledgePointIds: [],
      referenceArticleIds: [],
      stage: 'outline',
      createdAt: now,
      updatedAt: now
    }
  ]);
  api.getBookshelfDaily.mockResolvedValue({
    date: '2026-12-29',
    enabled: true,
    errors: [],
    items: [
      {
        namespace: 'reading',
        articleId: 'art-en-1',
        title: 'Daily English Reading',
        url: 'https://example.com/daily',
        contentHash: 'hash-1',
        date: '2026-12-29',
        source: '每日英文',
        summary: 'A short daily article about campus life.',
        minutes: 3
      }
    ]
  });

  api.listSpaces.mockResolvedValue([
    {
      id: 'sp-1',
      name: '数学分析',
      category: 'math',
      description: '极限、连续与级数',
      notes: '周三前交实验报告；期末不考第 7 章',
      status: 'active',
      isFavorite: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'sp-2',
      name: '数据结构',
      category: 'programming',
      description: '线性表与树',
      notes: '老师要求带计算器',
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    }
  ]);
  api.listLessons.mockImplementation(async (spaceId?: string) =>
    spaceId === 'sp-1'
      ? [
          {
            id: 'lesson-2',
            spaceId: 'sp-1',
            title: '第 2 讲 函数极限',
            index: 2,
            date: '2026-12-28',
            status: 'organized',
            notesMarkdown: '先固定误差，再确定邻域。',
            draftMarkdown: '未确认的草稿',
            articleIds: ['art-course-1'],
            createdAt: now,
            updatedAt: now
          },
          {
            id: 'lesson-1',
            spaceId: 'sp-1',
            title: '第 1 讲 实数与数列',
            index: 1,
            date: '2026-12-21',
            status: 'pending',
            articleIds: [],
            createdAt: now,
            updatedAt: now
          }
        ]
      : []
  );
  api.listArticles.mockResolvedValue([
    {
      id: 'art-course-1',
      title: '第四章 极限课件',
      kind: 'pdf',
      blocks: [],
      wordCount: 1200,
      createdAt: now,
      updatedAt: now,
      progress: 0.4,
      spaceId: 'sp-1',
      role: 'course-material',
      sourceType: 'slides',
      hasBlob: true
    },
    {
      id: 'art-en-1',
      title: 'Daily English Reading',
      kind: 'article',
      blocks: [],
      wordCount: 600,
      createdAt: now,
      updatedAt: now,
      progress: 0.2,
      readingNamespace: 'english',
      role: 'english-reading'
    },
    {
      id: 'art-personal-1',
      title: '个人读书摘录',
      kind: 'pdf',
      blocks: [],
      wordCount: 800,
      createdAt: now,
      updatedAt: now,
      progress: 0,
      roleOverride: undefined
    }
  ]);
  api.listLocalArticleIds.mockResolvedValue(new Set(['art-course-1']));
  api.listStudyTasks.mockImplementation(async (spaceId?: string) =>
    spaceId === 'sp-1'
      ? [
          {
            id: 'task-hw-1',
            spaceId: 'sp-1',
            title: '第三章习题 P52',
            priority: 1,
            estimatedMinutes: 30,
            dueDate: '2099-01-05',
            status: 'todo',
            sourceType: 'manual',
            createdAt: now,
            updatedAt: now
          }
        ]
      : []
  );
  api.createStudyTask.mockImplementation(async (input: Record<string, unknown>) => ({
    id: 'task-new',
    priority: 2,
    estimatedMinutes: 30,
    status: 'todo',
    sourceType: 'manual',
    createdAt: now,
    updatedAt: now,
    ...input
  }));
  api.setTaskStatus.mockImplementation(async () => undefined);

  api.getVocabBookToday.mockResolvedValue({
    book: {
      id: 'book-cet4',
      goal: 'cet4',
      title: '四级核心词',
      subtitle: '真题考频排序',
      description: '',
      wordCount: 2000,
      frequencyLabel: '真题考频',
      difficultyLabel: '核心',
      sourceNote: '',
      recommendedOrder: 1,
      added: true,
      active: true,
      memorizedCount: 700,
      progress: 0.35
    },
    newWords: [
      {
        word: 'abandon',
        order: 1,
        meta: {},
        entry: {
          word: 'abandon',
          phonetic: 'əˈbændən',
          senses: [{ pos: 'v.', meaning: '放弃；抛弃' }],
          tags: [],
          collins: 5,
          oxford: true
        }
      }
    ],
    learnedToday: 5,
    dailyNew: 20,
    dueCount: 19,
    otherBooks: [{ id: 'book-cet6', title: '六级词书', progress: 0.5, remaining: 120 }]
  });
  api.getVocabGoalState.mockResolvedValue({ onboarded: true, goals: ['cet4'] });
  api.listVocabBooks.mockResolvedValue([
    {
      id: 'book-cet4',
      goal: 'cet4',
      title: '四级核心词',
      subtitle: '真题考频排序',
      description: '',
      wordCount: 2000,
      frequencyLabel: '真题考频',
      difficultyLabel: '核心',
      sourceNote: '',
      recommendedOrder: 1,
      added: true,
      active: true,
      memorizedCount: 700,
      progress: 0.35
    },
    {
      id: 'book-cet6',
      goal: 'cet6',
      title: '六级词书',
      subtitle: '真题考频排序',
      description: '',
      wordCount: 1000,
      frequencyLabel: '真题考频',
      difficultyLabel: '核心',
      sourceNote: '',
      recommendedOrder: 2,
      added: false,
      active: false,
      memorizedCount: 0,
      progress: 0
    }
  ]);
  api.listMyVocabBooks.mockResolvedValue([]);
  api.chooseVocabGoals.mockResolvedValue(undefined);
  api.addVocabBook.mockResolvedValue(undefined);
  api.setActiveVocabBook.mockResolvedValue(undefined);
  api.setVocabDailyNew.mockResolvedValue(undefined);
  api.learnVocabBookWord.mockResolvedValue({});
  api.lookupLearnerExtension.mockResolvedValue(null);
  api.getVocabBookWords.mockResolvedValue({ items: [], total: 0, offset: 0, limit: 40 });
  api.listSavedWords.mockResolvedValue([]);
  api.listEnglishCoachSessions.mockResolvedValue([
    {
      id: 'coach-1',
      title: '精听练习 · 校园生活',
      mode: 'listening',
      activeTaskId: null,
      createdAt: now,
      updatedAt: now
    }
  ]);

  api.listInquiries.mockResolvedValue([
    {
      id: 'q-verified',
      text: '矩阵乘法怎么算？',
      source: 'reader',
      status: 'verified',
      createdAt: now - 1000,
      updatedAt: now - 1000
    },
    {
      id: 'q-open',
      text: '为什么数列极限唯一？',
      excerpt: '收敛数列的极限唯一性',
      source: 'chat',
      status: 'open',
      createdAt: now - 5000,
      updatedAt: now - 5000
    }
  ]);
  api.listNotes.mockResolvedValue([
    {
      id: 'note-1',
      layer: 'knowledge',
      title: '极限与连续笔记',
      markdown: '# 极限\n\n数列极限唯一性的证明要点。',
      sources: [],
      links: [],
      path: 'courses/数学分析/极限.md',
      userEdited: true,
      createdAt: now - 4000,
      updatedAt: now
    }
  ]);
});

let mounted: Array<ReturnType<typeof mount>> = [];

function mountView<T extends Record<string, unknown>>(component: unknown, props: T) {
  const app = mount(component as never, { target: document.body, props: props as never });
  mounted.push(app);
  return app;
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
}

async function cleanupViews() {
  for (const app of mounted) {
    await unmount(app);
  }
  mounted = [];
  document.body.innerHTML = '';
}

afterEach(async () => {
  await cleanupViews();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
});

function render(component: unknown, formFactor: MobileFormFactor) {
  const onNavigate = vi.fn();
  const onOpenIce = vi.fn();
  const onImmersiveChange = vi.fn();
  const onWordsDueChange = vi.fn();
  mountView(component, { formFactor, onNavigate, onOpenIce, onImmersiveChange, onWordsDueChange });
  return { onNavigate, onOpenIce, onImmersiveChange, onWordsDueChange };
}

function q<T extends Element = Element>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

function qa<T extends Element = Element>(selector: string): T[] {
  return Array.from(document.querySelectorAll<T>(selector));
}

describe('T21 三档响应式重排与 Apple HIG 留白', () => {
  it('横屏五个学习入口共享滑块，伴侣只出现一次，收窄与导航互不干扰', () => {
    const onNavigate = vi.fn();
    const onToggleRail = vi.fn();
    mountView(MobileNav, {
      formFactor: 'tablet-landscape', route: 'footprints', onNavigate, onToggleRail,
      onIceTap: vi.fn(), onIceVoiceStart: vi.fn(), onIceVoiceEnd: vi.fn(),
      wordsDueCount: 12, companionOnline: true, hasUpdate: true
    });
    flushSync();
    expect(qa('.m-rail-tabs button')).toHaveLength(5);
    expect(qa('.m-rail [aria-current="page"]')).toHaveLength(1);
    expect(q('.m-rail-tabs [aria-current="page"]')?.textContent).toContain('足迹');
    expect(q('.m-rail-tabs')?.textContent).toContain('12');
    expect(qa('.m-rail-utils button')).toHaveLength(2);
    q<HTMLButtonElement>('[data-toggle-rail]')!.click();
    expect(onToggleRail).toHaveBeenCalledOnce();
    expect(onNavigate).not.toHaveBeenCalled();
    for (const button of qa<HTMLButtonElement>('.m-rail nav button')) button.click();
    expect(onNavigate.mock.calls.flat()).toEqual(['today', 'courses', 'reading', 'english', 'sync', 'settings']);
  });

  it('宽度与宽高比共同决定形态：近方形折叠屏保持双列，不进入三栏', () => {
    expect(MOBILE_BREAKPOINTS).toEqual({ mediumMin: 600, expandedMin: 840, landscapeMinAspect: 1.15 });
    expect(resolveMobileFormFactor(390, 844)).toBe('phone');
    expect(resolveMobileFormFactor(599, 1000)).toBe('phone');
    expect(resolveMobileFormFactor(600, 960)).toBe('tablet-portrait');
    expect(resolveMobileFormFactor(720, 1280)).toBe('tablet-portrait');
    expect(resolveMobileFormFactor(839, 1200)).toBe('tablet-portrait');
    expect(resolveMobileFormFactor(840, 700)).toBe('tablet-landscape');
    expect(resolveMobileFormFactor(1024, 768)).toBe('tablet-landscape');
    expect(resolveMobileFormFactor(1280, 800)).toBe('tablet-landscape');
    // 折叠屏展开接近方形：宽 ≥840 仍按竖屏双列，避免 rail + 副栏挤压主栏。
    expect(resolveMobileFormFactor(900, 850)).toBe('tablet-portrait');
    expect(resolveMobileFormFactor(880, 892)).toBe('tablet-portrait');
    expect(resolveMobileFormFactor(841, 735)).toBe('tablet-portrait');
    expect(resolveMobileFormFactor(840, 730)).toBe('tablet-landscape');
    expect(resolveMobileFormFactor(1024, 0)).toBe('tablet-portrait');
  });

  it('今天页：手机 16px 单栏、竖屏 24px 双列、横屏 360px 右侧栏 + 伴侣药丸跳转', async () => {
    const haptic = vi.spyOn(androidBridge, 'haptic');

    const phone = render(MobileTodayView, 'phone');
    await settle();
    let root = q<HTMLElement>('[data-view="today"]')!;
    expect(root.dataset.formFactor).toBe('phone');
    expect(root.dataset.margin).toBe('16');
    expect(root.dataset.columns).toBe('1');
    expect(root.dataset.hasSidePane).toBe('false');
    expect(q('[data-side-pane="today"]')).toBeNull();
    expect(q('[data-metrics="today"]')).toBeTruthy();
    expect(phone.onWordsDueChange).toHaveBeenCalledWith(12);
    expect(q('[data-action="resume"]')?.textContent).toContain('每日英语 · 晨读');
    expect(q('.m-push-grid')?.getAttribute('data-columns')).toBe('1');
    expect(q('.m-companion-pill')?.textContent).toContain('伴侣在线');

    const pill = q<HTMLButtonElement>('[data-action="companion-pill"]')!;
    pill.click(); flushSync();
    expect(phone.onNavigate).toHaveBeenCalledWith('sync');
    expect(haptic).toHaveBeenCalledWith('selection');

    const resume = q<HTMLButtonElement>('[data-action="resume"]')!;
    resume.click(); flushSync();
    expect(phone.onNavigate).toHaveBeenCalledWith('read/art-en-1');
    expect(haptic).toHaveBeenCalledWith('tap');

    await cleanupViews();

    render(MobileTodayView, 'tablet-portrait');
    await settle();
    root = q<HTMLElement>('[data-view="today"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.columns).toBe('2');
    expect(q('[data-side-pane="today"]')).toBeNull();
    expect(q('.m-push-grid')?.getAttribute('data-columns')).toBe('2');

    await cleanupViews();

    render(MobileTodayView, 'tablet-landscape');
    await settle();
    root = q<HTMLElement>('[data-view="today"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.columns).toBe('2');
    expect(root.dataset.hasSidePane).toBe('true');
    const side = q('[data-side-pane="today"]');
    expect(side).toBeTruthy();
    expect(side?.textContent).toContain('今日轻读');
    expect(q('[data-metrics="today"]')?.textContent).toContain('高等数学期末');
    expect(document.querySelectorAll('[data-metrics="today"]').length).toBe(1);
  });

  it('阅读页：手机 1 列 / 竖屏 2 列 / 横屏 3 列，缓存状态与云端提示', async () => {
    const haptic = vi.spyOn(androidBridge, 'haptic');

    const phone = render(MobileReadingView, 'phone');
    await settle();
    let root = q<HTMLElement>('[data-view="reading"]')!;
    expect(root.dataset.margin).toBe('16');
    expect(root.dataset.columns).toBe('1');
    expect(root.dataset.hasSidePane).toBe('false');
    expect(q('[data-side-pane="reading"]')).toBeNull();
    expect(q('.m-reading-head [data-action="sync-cache"]')).toBeTruthy();
    expect(q('.m-page-sub')).toBeNull();

    expect(root.textContent?.split('第四章 极限课件')).toHaveLength(2);
    const courseCard = q<HTMLButtonElement>('[data-article-id="art-course-1"]')!;
    expect(courseCard.dataset.cached).toBe('true');
    expect(courseCard.textContent).toContain('本机已缓存');
    expect(courseCard.querySelector('.m-shelf-cover')).toBeNull();
    courseCard.click(); flushSync();
    expect(phone.onNavigate).toHaveBeenCalledWith('read/art-course-1');
    expect(haptic).toHaveBeenCalledWith('tap');

    const englishTab = q<HTMLButtonElement>('[data-shelf-tab="english"]')!;
    englishTab.click(); flushSync();
    expect(haptic).toHaveBeenCalledWith('selection');
    expect(q('[data-article-id="art-en-1"]')).toBeTruthy();
    const englishCard = q<HTMLButtonElement>('[data-article-id="art-en-1"]')!;
    expect(englishCard.querySelector('.m-shelf-cover')).toBeNull();
    expect(englishCard.querySelector('.m-shelf-meta')?.textContent).toContain('文章');
    expect(englishCard.querySelector('.m-shelf-meta')?.textContent).toContain('仅云端');
    expect(englishCard.querySelector('.m-shelf-progress')?.textContent).toContain('已读 20%');
    expect(q('[data-article-id="art-course-1"]')).toBeNull();

    const personalTab = q<HTMLButtonElement>('[data-shelf-tab="personal"]')!;
    personalTab.click(); flushSync();
    const cloudCard = q<HTMLButtonElement>('[data-article-id="art-personal-1"]')!;
    expect(cloudCard.dataset.cached).toBe('false');
    expect(cloudCard.textContent).toContain('仅云端');
    expect(cloudCard.querySelector('.m-shelf-progress')).toBeNull();
    phone.onNavigate.mockClear();
    cloudCard.click(); flushSync();
    expect(phone.onNavigate).not.toHaveBeenCalled();
    expect(haptic).toHaveBeenCalledWith('toast');

    await cleanupViews();

    render(MobileReadingView, 'tablet-portrait');
    await settle();
    root = q<HTMLElement>('[data-view="reading"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.columns).toBe('2');

    await cleanupViews();

    render(MobileReadingView, 'tablet-landscape');
    await settle();
    root = q<HTMLElement>('[data-view="reading"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.columns).toBe('auto');
    expect(root.dataset.hasSidePane).toBe('true');
    const readingSide = q('[data-side-pane="reading"]');
    expect(readingSide).toBeTruthy();
    expect(readingSide?.querySelector('[data-hero-action="continue"]')?.textContent).toContain(
      '第四章 极限课件'
    );
    expect(q('.m-reading-main [data-hero-action="continue"]')).toBeNull();
    expect(q('.m-reading-head [data-action="sync-cache"]')).toBeNull();
    expect(readingSide?.querySelector('[data-action="sync-cache"]')?.textContent).toContain(
      '已缓存 1 篇 · 管理'
    );
    expect(readingSide?.textContent).toContain('本机缓存');
    expect(root.textContent?.split('第四章 极限课件')).toHaveLength(2);
    expect(q('[data-article-id="art-course-1"]')).toBeTruthy();
    q<HTMLButtonElement>('[data-shelf-tab="english"]')!.click();
    flushSync();
    expect(root.textContent).not.toContain('第四章 极限课件');
    expect(q('[data-article-id="art-en-1"]')).toBeTruthy();
    expect(q('.m-empty-shelf-grid')).toBeNull();
  });

  it('阅读空态只有安静单卡引导，无格式筹码与平板特性推销卡', async () => {
    api.listArticles.mockResolvedValueOnce([]);
    render(MobileReadingView, 'tablet-landscape');
    await settle();
    expect(q('[data-state="empty-shelf"]')).toBeTruthy();
    expect(q('.m-format-chips')).toBeNull();
    expect(q('.m-shelf-guide')).toBeNull();
    expect(q('[data-state="empty-shelf"]')?.textContent).toContain('导入本机文件');
    expect(q('[data-state="empty-shelf"]')?.textContent).toContain('去同步页拉取');
  });

  it('首页直接选择文件，取消不跳转，导入后打开第一份资料', async () => {
    const today = render(MobileTodayView, 'tablet-landscape');
    await settle();
    const picker = q<HTMLInputElement>('input[type=file]')!;
    const click = vi.spyOn(picker, 'click').mockImplementation(() => {});
    q<HTMLButtonElement>('[data-action="import-local"]')!.click();
    expect(click).toHaveBeenCalledOnce();
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    expect(today.onNavigate).not.toHaveBeenCalled();
    api.importFile.mockResolvedValueOnce({ id: 'new-1', title: '课堂资料' });
    Object.defineProperty(picker, 'files', { value: [new File(['x'], 'a.txt')] });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(api.importFile).toHaveBeenCalledTimes(1);
    expect(today.onNavigate).toHaveBeenCalledWith('read/new-1');
  });

  it('首页导入期间离开，文件完成后不把用户带回阅读页', async () => {
    const today = render(MobileTodayView, 'phone');
    await settle();
    let finish!: () => void;
    api.importFile.mockReturnValueOnce(new Promise(resolve => {
      finish = () => resolve({ id: 'late' });
    }));
    const picker = q<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', { value: [new File(['x'], 'a.txt')] });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(q<HTMLButtonElement>('[data-action="import-local"]')?.disabled).toBe(true);
    await cleanupViews();
    finish();
    await settle();
    expect(today.onNavigate).not.toHaveBeenCalled();
  });

  it('课程详情突出显示短期任务与老师备注，并可在手机上添加和勾选任务', async () => {
    const page = render(MobileCoursesView, 'phone');
    await settle();
    expect(q('[data-course-note-preview="sp-1"]')?.textContent).toContain('周三前交实验报告');
    expect(q('[data-course-id="sp-1"]')?.textContent).toContain('待办 1');

    q<HTMLButtonElement>('[data-course-id="sp-1"]')!.click();
    flushSync();
    await settle();
    expect(q('[data-course-tasks]')?.textContent).toContain('第三章习题 P52');
    expect(q('[data-course-notes]')?.textContent).toContain('周三前交实验报告；期末不考第 7 章');

    const input = q<HTMLInputElement>('[data-course-tasks] input[type="text"]')!;
    input.value = '周五交实验报告';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    q<HTMLButtonElement>('[data-action="add-course-task"]')!.click();
    await settle();
    expect(api.createStudyTask).toHaveBeenCalledWith({
      spaceId: 'sp-1',
      title: '周五交实验报告',
      dueDate: null
    });

    q<HTMLButtonElement>('[data-course-task-id="task-hw-1"] .m-task-check')!.click();
    await settle();
    expect(api.setTaskStatus).toHaveBeenCalledWith('task-hw-1', 'done');
    expect(page.onImmersiveChange).not.toHaveBeenCalled();
  });

  it('回看历史课次不启动录音，优先显示确认笔记，可直接打开课件', async () => {
    const page = render(MobileCoursesView, 'tablet-landscape');
    await settle();
    const row = q<HTMLButtonElement>('[data-lesson-id="lesson-2"]')!;
    row.click(); flushSync();
    expect(q('[data-workspace]')).toBeNull();
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(q('[data-lesson-review]')?.textContent).toContain('先固定误差');
    expect(q('[data-lesson-review]')?.textContent).not.toContain('未确认的草稿');
    q<HTMLButtonElement>('[data-lesson-review] [data-linked-article]')!.click();
    expect(page.onNavigate).toHaveBeenCalledWith('read/art-course-1');
    row.click(); flushSync();
    expect(q('[data-lesson-review]')).toBeNull();
  });

  it('从今天的第二门课进入目标详情，未点击上课时不启动录音', async () => {
    const today = render(MobileTodayView, 'tablet-landscape');
    await settle();
    qa<HTMLButtonElement>('.m-course-chip-row')[1].click();
    expect(today.onNavigate).toHaveBeenCalledWith('lesson/sp-2');
    await cleanupViews();
    mountView(MobileCoursesView, {
      formFactor: 'tablet-landscape', openSpaceId: 'sp-2', onNavigate: vi.fn(), onOpenIce: vi.fn()
    });
    await settle();
    expect(q('[data-detail-pane="courses"]')?.textContent).toContain('数据结构');
    expect(q('[data-workspace]')).toBeNull();
  });

  it('课程页：手机专注录音转文字 + 一键拍照且无重课件区，平板解锁展示资料', async () => {
    const haptic = vi.spyOn(androidBridge, 'haptic');

    const phone = render(MobileCoursesView, 'phone');
    await settle();
    let root = q<HTMLElement>('[data-view="courses"]')!;
    expect(root.dataset.margin).toBe('16');
    expect(root.dataset.columns).toBe('1');
    expect(q('[data-materials-pane]')).toBeNull();

    q<HTMLButtonElement>('[data-course-id="sp-1"]')!.click(); flushSync();
    await settle();
    expect(haptic).toHaveBeenCalledWith('selection');

    const start = q<HTMLButtonElement>('[data-action="start-class"]')!;
    expect(start.textContent).toContain('一键开始上课');
    const captureList = q('[data-capture-mode="phone-recording-camera"]');
    expect(captureList).toBeTruthy();
    expect(captureList?.textContent).toContain('实时录音转文字');
    expect(captureList?.textContent).toContain('一键拍板书');
    expect(q('[data-capture="materials"]')).toBeNull();
    expect(q('[data-materials-pane]')).toBeNull();
    expect(q('[data-phone-focus-note="true"]')).toBeTruthy();

    const handout = q<HTMLButtonElement>('[data-phone-handout="art-course-1"]')!;
    handout.click(); flushSync();
    expect(phone.onNavigate).toHaveBeenCalledWith('read/art-course-1');
    expect(q('[data-workspace]')).toBeNull();

    start.click(); flushSync();
    expect(phone.onNavigate).toHaveBeenCalledWith('lesson/sp-1');
    expect(phone.onImmersiveChange).toHaveBeenLastCalledWith(true);
    expect(haptic).toHaveBeenCalledWith('tap');

    q<HTMLButtonElement>('.m-back-btn')!.click(); flushSync();
    expect(phone.onImmersiveChange).toHaveBeenLastCalledWith(false);
    expect(haptic).toHaveBeenCalledWith('press');
    expect(q('[data-course-id="sp-2"]')).toBeTruthy();

    await cleanupViews();
    haptic.mockClear();

    const portrait = render(MobileCoursesView, 'tablet-portrait');
    await settle();
    root = q<HTMLElement>('[data-view="courses"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.columns).toBe('2');
    expect(q('[data-materials-pane]')).toBeNull();

    q<HTMLButtonElement>('[data-course-id="sp-1"]')!.click(); flushSync();
    await settle();
    const materialsPane = q('[data-materials-pane="true"]');
    expect(materialsPane).toBeTruthy();
    expect(materialsPane?.textContent).toContain('展示资料');
    expect(materialsPane?.textContent).toContain('第四章 极限课件');
    const capture = q('[data-capture-mode="tablet-materials-live-photo"]');
    expect(capture?.textContent).toContain('实时转写');
    expect(capture?.textContent).toContain('拍照');
    expect(q('[data-capture="materials"]')).toBeTruthy();

    q<HTMLButtonElement>('[data-material-id="art-course-1"]')!.click(); flushSync();
    expect(portrait.onNavigate).toHaveBeenCalledWith('read/art-course-1');
    expect(haptic).toHaveBeenCalledWith('tap');

    await cleanupViews();

    render(MobileCoursesView, 'tablet-landscape');
    await settle();
    root = q<HTMLElement>('[data-view="courses"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.hasSidePane).toBe('true');
    expect(q('[data-master-pane="courses"]')).toBeTruthy();
    expect(q('[data-detail-pane="courses"]')).toBeTruthy();
    expect(q('[data-materials-pane="true"]')?.textContent).toContain('第四章 极限课件');
    expect(q('.m-back-btn')).toBeNull();
  });

  it('英语页：三段胶囊 + 4 档大拇指预演 + 平板横屏 360px 词书副栏', async () => {
    const haptic = vi.spyOn(androidBridge, 'haptic');

    api.dueCount.mockResolvedValue(19);
    render(MobileEnglishView, 'phone');
    await settle();
    let root = q<HTMLElement>('[data-view="english"]')!;
    expect(root.dataset.formFactor).toBe('phone');
    expect(root.dataset.margin).toBe('16');
    expect(root.dataset.columns).toBe('1');
    expect(root.dataset.hasSidePane).toBe('false');
    expect(q('.m-page-sub')).toBeNull();

    expect(qa('[data-english-segment]').length).toBe(3);
    expect(q('[data-due-pill="true"]')?.textContent).toContain('19 词到期');
    expect(q('[data-preview-word="true"]')?.textContent).toContain('abandon');
    expect(q('[data-vocab-summary]')?.previousElementSibling?.querySelector('[data-preview-word]')).toBeTruthy();

    const ratings = qa<HTMLButtonElement>('[data-rating]');
    expect(ratings.map((button) => button.dataset.rating)).toEqual(['1', '2', '3', '4']);
    ratings[2].click(); flushSync();
    expect(ratings[2].getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-preview-hint="true"]')?.textContent).toContain('记得');
    expect(haptic).toHaveBeenCalledWith('tap');

    expect(q('[data-side-pane="english"]')).toBeNull();

    q<HTMLButtonElement>('[data-english-segment="listen"]')!.click(); flushSync();
    expect(haptic).toHaveBeenCalledWith('selection');
    expect(q('[data-english-panel="listen"]')?.textContent).toContain('逐段同屏双语精听');
    expect(q('.m-listen-hero')).toBeNull();
    expect(q('.m-listen-bar')?.textContent).toContain('第 1 / 4 段');
    expect(q('.m-eval-section .m-section-icon')).toBeNull();
    expect(q('[data-english-panel="listen"] .m-eval-section')).toBeTruthy();

    q<HTMLButtonElement>('[data-english-segment="coach"]')!.click(); flushSync();
    expect(q('[data-english-panel="coach"]')?.textContent).toContain('精听练习 · 校园生活');
    expect(q('.m-coach-hero')).toBeNull();
    expect(q('[data-action="coach-ice"]')).toBeNull();
    expect(q('.m-coach-bar [data-action="start-coach"]')?.textContent).toContain('打开 Coach');
    expect(q('.m-coach-sessions-head')?.textContent).toContain('最近对话');

    await cleanupViews();

    render(MobileEnglishView, 'tablet-landscape');
    await settle();
    root = q<HTMLElement>('[data-view="english"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.columns).toBe('2');
    const side = q('[data-side-pane="english"]');
    expect(side).toBeTruthy();
    expect(side?.textContent).toContain('四级核心词');
    expect(side?.textContent).toContain('今日到期');
    expect(q('[data-due-pill=true]')?.textContent).toContain('19 词到期');
    expect(side?.querySelector('.m-stat-value')?.textContent).toBe('19');
    expect(api.dueCount).not.toHaveBeenCalled();
    expect(q('[data-recall-list]')?.textContent).not.toContain('abandon');
    q<HTMLButtonElement>('[data-rating="1"]')!.click();
    flushSync();
    expect(q('[data-recall-list]')?.textContent).toContain('abandon');
    q<HTMLButtonElement>('[data-recall-word]')!.click();
    flushSync();
    expect(q('[data-recall-list]')?.textContent).toContain('放弃');

    q<HTMLButtonElement>('[data-english-segment="listen"]')!.click(); flushSync();
    expect(q('[data-english-panel="listen"] .m-eval-section')).toBeNull();
    expect(q('[data-side-pane="english"] [data-listen-console="true"]')).toBeTruthy();
    expect(q('[data-side-pane="english"] .m-eval-section')).toBeTruthy();
    expect(qa('[data-pair-index]').length).toBe(4);
    q<HTMLButtonElement>('[data-pair-index="1"]')!.click(); flushSync();
    expect(q('[data-pair-index="1"]')?.classList.contains('is-active')).toBe(true);
    expect(q('[data-listen-console="true"]')?.textContent).toContain('2 / 4');

    q<HTMLButtonElement>('[data-english-segment="coach"]')!.click(); flushSync();
    expect(q('[data-side-pane="english"] [data-vocab-summary="true"]')).toBeTruthy();
    expect(q('[data-side-pane="english"] [data-recall-list]')).toBeNull();
    expect(q('[data-english-panel="coach"] [data-action="start-coach"]')).toBeTruthy();
    expect(q('[data-side-pane="english"] [data-action="start-coach"]')).toBeNull();
  });

  it('词书读取失败时仍显示独立查询的到期数', async () => {
    api.getVocabBookToday.mockRejectedValueOnce(new Error('offline'));
    render(MobileEnglishView, 'phone');
    await settle();
    expect(q('[data-due-pill=true]')?.textContent).toContain('12 词到期');
    expect(qa('[data-vocab-summary="true"]').length).toBe(1);
  });

  it('背词支持卡片/列表切换、随机顺序并记住选择', async () => {
    api.getVocabBookToday.mockResolvedValue({
      book: {
        id: 'book-cet4',
        goal: 'cet4',
        title: '四级核心词',
        subtitle: '真题考频排序',
        description: '',
        wordCount: 2000,
        frequencyLabel: '真题考频',
        difficultyLabel: '核心',
        sourceNote: '',
        recommendedOrder: 1,
        added: true,
        active: true,
        memorizedCount: 700,
        progress: 0.35
      },
      newWords: [
        { word: 'abandon', order: 1, meta: { word: 'abandon', difficulty: 'core' }, entry: { word: 'abandon', senses: [{ pos: 'v.', meaning: '放弃' }], tags: [], collins: 5, oxford: true, forms: ['abandon'] } },
        { word: 'book', order: 2, meta: { word: 'book', difficulty: 'basic' }, entry: { word: 'book', phonetic: 'bʊk', senses: [{ pos: 'n.', meaning: '书' }], tags: [], collins: 5, oxford: true, forms: ['book'] } },
        { word: 'career', order: 3, meta: { word: 'career', difficulty: 'basic' }, entry: { word: 'career', senses: [{ pos: 'n.', meaning: '职业' }], tags: [], collins: 4, oxford: true, forms: ['career'] } }
      ],
      learnedToday: 0,
      dailyNew: 10,
      dueCount: 3,
      otherBooks: []
    });
    render(MobileEnglishView, 'phone');
    await settle();
    expect(q('[data-preview-word="true"]')?.textContent).toContain('abandon');
    expect(q('[data-vocab-toolbar="true"]')).toBeTruthy();

    q<HTMLButtonElement>('[data-study-mode="list"]')!.click(); flushSync();
    expect(q('[data-vocab-list="true"]')).toBeTruthy();
    expect(qa('[data-vocab-row]').map((row) => row.getAttribute('data-vocab-row'))).toEqual([
      'abandon', 'book', 'career'
    ]);
    expect(localStorage.getItem('lo.mobile.vocab.mode.v1')).toBe('list');
    q<HTMLButtonElement>('[data-study-mode="card"]')!.click(); flushSync();
    expect(q('[data-preview-word="true"]')?.textContent).toContain('abandon');

    vi.spyOn(Math, 'random').mockReturnValue(0);
    q<HTMLButtonElement>('[data-action="vocab-shuffle"]')!.click(); flushSync();
    expect(q<HTMLButtonElement>('[data-action="vocab-shuffle"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('lo.mobile.vocab.shuffle.v1')).toBe('1');
    expect(q('[data-preview-word="true"]')?.textContent).toContain('book');
  });

  it('快速选词面板选中单词后直接进入卡片背诵', async () => {
    const haptic = vi.spyOn(androidBridge, 'haptic');
    api.getVocabBookWords.mockResolvedValue({
      items: [
        {
          word: 'online',
          order: 1,
          meta: { word: 'online', rank: 2257, cefr: 'A2', difficulty: 'basic', examFrequency: 126 },
          entry: {
            word: 'online',
            phonetic: 'ˌɒnˈlaɪn',
            senses: [{ pos: 'adj.', meaning: '在线的' }],
            tags: ['cet4'],
            collins: 3,
            oxford: true,
            forms: ['online']
          }
        }
      ],
      total: 1,
      offset: 0,
      limit: 40
    });
    render(MobileEnglishView, 'phone');
    await settle();
    q<HTMLButtonElement>('[data-action="vocab-pick"]')!.click(); flushSync();
    await settle();
    expect(q('[data-vocab-picker="true"]')).toBeTruthy();
    expect(q('[data-picker-word="online"]')?.textContent).toContain('在线的');
    q<HTMLButtonElement>('[data-picker-word="online"]')!.click(); flushSync();
    q<HTMLButtonElement>('[data-picker-start="true"]')!.click(); flushSync();
    expect(q('[data-vocab-picker="true"]')).toBeNull();
    expect(q('[data-preview-word="true"]')?.textContent).toContain('online');
    expect(document.body.textContent).toContain('1 / 1');
    expect(haptic).toHaveBeenCalledWith('tap');
  });

  it('未选词书时展示目标选择，词书可添加、切换并保存每日新词', async () => {
    api.getVocabBookToday.mockResolvedValue({
      book: null,
      newWords: [],
      learnedToday: 0,
      dailyNew: 10,
      dueCount: 0,
      otherBooks: []
    });
    api.listVocabBooks.mockResolvedValue([
      {
        id: 'cet6-frequency',
        goal: 'cet6',
        title: '六级真题高频词',
        subtitle: '35 套真题',
        description: '',
        wordCount: 500,
        frequencyLabel: '真题考频',
        difficultyLabel: '核心',
        sourceNote: '',
        recommendedOrder: 3,
        added: false,
        active: false,
        memorizedCount: 0,
        progress: 0
      }
    ]);
    render(MobileEnglishView, 'phone');
    await settle();
    expect(q('[data-vocab-onboarding="true"]')).toBeTruthy();
    expect(q('[data-goal="cet6"]')?.textContent).toContain('1 本词书');
    q<HTMLButtonElement>('[data-goal="cet6"]')!.click();
    await settle();
    expect(api.chooseVocabGoals).toHaveBeenCalledWith(['cet6']);
    await cleanupViews();

    api.getVocabBookToday.mockResolvedValue({
      book: {
        id: 'book-cet4',
        goal: 'cet4',
        title: '四级核心词',
        subtitle: '真题考频排序',
        description: '',
        wordCount: 2000,
        frequencyLabel: '真题考频',
        difficultyLabel: '核心',
        sourceNote: '',
        recommendedOrder: 1,
        added: true,
        active: true,
        memorizedCount: 700,
        progress: 0.35
      },
      newWords: [
        { word: 'abandon', order: 1, meta: { word: 'abandon', difficulty: 'core' }, entry: { word: 'abandon', senses: [{ pos: 'v.', meaning: '放弃' }], tags: [], collins: 5, oxford: true, forms: ['abandon'] } }
      ],
      learnedToday: 5,
      dailyNew: 20,
      dueCount: 19,
      otherBooks: [{ id: 'book-cet6', title: '六级词书', progress: 0.5, remaining: 120 }]
    });
    api.listVocabBooks.mockResolvedValue([
      {
        id: 'book-cet4',
        goal: 'cet4',
        title: '四级核心词',
        subtitle: '真题考频排序',
        description: '',
        wordCount: 2000,
        frequencyLabel: '真题考频',
        difficultyLabel: '核心',
        sourceNote: '',
        recommendedOrder: 1,
        added: true,
        active: true,
        memorizedCount: 700,
        progress: 0.35
      },
      {
        id: 'book-cet6',
        goal: 'cet6',
        title: '六级词书',
        subtitle: '真题考频排序',
        description: '',
        wordCount: 1000,
        frequencyLabel: '真题考频',
        difficultyLabel: '核心',
        sourceNote: '',
        recommendedOrder: 2,
        added: false,
        active: false,
        memorizedCount: 0,
        progress: 0
      }
    ]);
    api.listMyVocabBooks.mockResolvedValue([]);
    render(MobileEnglishView, 'phone');
    await settle();
    q<HTMLButtonElement>('[data-book-add="book-cet6"]')!.click();
    await settle();
    expect(api.addVocabBook).toHaveBeenCalledWith('book-cet6');
    q<HTMLButtonElement>('[data-book-switch="book-cet6"]')!.click();
    await settle();
    expect(api.setActiveVocabBook).toHaveBeenCalledWith('book-cet6');

    const daily = document.querySelector<HTMLInputElement>('#mobile-vocab-daily')!;
    daily.value = '15';
    daily.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    daily.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.setVocabDailyNew).toHaveBeenCalledWith(15);
  });

  it('足迹页：待验证置顶、手机下钻只读详情、平板横屏左目录右预览', async () => {
    const haptic = vi.spyOn(androidBridge, 'haptic');

    render(MobileFootprintsView, 'phone');
    await settle();
    let root = q<HTMLElement>('[data-view="footprints"]')!;
    expect(root.dataset.margin).toBe('16');
    expect(root.dataset.columns).toBe('1');
    expect(q('[data-open-count="1"]')).toBeTruthy();
    expect(q('.m-page-sub')).toBeNull();

    const rows = qa<HTMLButtonElement>('[data-inquiry-id]');
    expect(rows.map((row) => row.dataset.inquiryId)).toEqual(['q-open', 'q-verified']);
    expect(q('.m-foot-row-icon')).toBeNull();
    expect(q('[data-inquiry-id="q-open"] .m-foot-row-top')?.textContent).toContain('收敛数列的极限唯一性');
    expect(q('[data-inquiry-id="q-open"] .m-foot-row-sub')?.textContent).toContain('为什么数列极限唯一？');
    expect(q('[data-inquiry-id="q-open"] .m-foot-status')?.textContent).toContain('没懂待验证');
    expect(q('[data-inquiry-id="q-open"] .m-foot-row-meta svg')).toBeNull();
    rows[0].click(); flushSync();
    expect(haptic).toHaveBeenCalledWith('selection');

    expect(q('[data-detail-kind="inquiry"]')?.textContent).toContain('收敛数列的极限唯一性');
    expect(q('[data-detail-kind="inquiry"]')?.textContent).toContain('为什么数列极限唯一？');
    expect(q('[data-detail-kind="inquiry"]')?.textContent).not.toContain('只读归档');
    expect(q('.m-readonly-note')).toBeNull();
    expect(q('[data-detail-kind="inquiry"] .m-foot-date svg')).toBeNull();

    q<HTMLButtonElement>('.m-back-btn')!.click(); flushSync();
    expect(haptic).toHaveBeenCalledWith('press');

    q<HTMLButtonElement>('[data-footprints-tab="notes"]')!.click(); flushSync();
    const noteRow = q<HTMLButtonElement>('[data-note-id="note-1"]')!;
    expect(noteRow.textContent).toContain('极限与连续笔记');
    noteRow.click(); flushSync();
    const noteDetail = q('[data-detail-kind="note"]');
    expect(noteDetail?.querySelector('[data-note-body="true"]')?.textContent).toContain('极限');
    expect(noteDetail?.textContent).not.toContain('只读预览');

    await cleanupViews();

    render(MobileFootprintsView, 'tablet-landscape');
    await settle();
    root = q<HTMLElement>('[data-view="footprints"]')!;
    expect(root.dataset.margin).toBe('24');
    expect(root.dataset.columns).toBe('2');
    expect(root.dataset.hasSidePane).toBe('true');
    expect(q('[data-master-pane="footprints"]')).toBeTruthy();
    expect(q('[data-detail-pane="footprints"]')).toBeTruthy();
    expect(q('[data-detail-kind="inquiry"]')?.textContent).toContain('收敛数列的极限唯一性');
    expect(q('.m-back-btn')).toBeNull();

    q<HTMLButtonElement>('[data-footprints-tab="notes"]')!.click(); flushSync();
    expect(q('[data-detail-kind="note"]')?.textContent).toContain('极限与连续笔记');
  });

  it('足迹页：横屏无选中项时右侧显示选择占位，竖屏保持单页下钻', async () => {
    api.listInquiries.mockResolvedValueOnce([]);
    render(MobileFootprintsView, 'tablet-landscape');
    await settle();
    const placeholder = q('[data-detail-placeholder="true"]');
    expect(placeholder).toBeTruthy();
    expect(placeholder?.textContent).toContain('选择一条问题查看详情');
    expect(q('.m-footprints-layout.m-list-detail')).toBeTruthy();
    expect(q('[data-detail-pane="footprints"]')).toBeNull();

    await cleanupViews();

    render(MobileFootprintsView, 'tablet-portrait');
    await settle();
    expect(q('[data-detail-placeholder="true"]')).toBeNull();
    expect(q('.m-footprints-layout.m-list-detail')).toBeNull();
    expect(q('[data-detail-pane="footprints"]')).toBeNull();
  });
});

describe('T20 触觉节流器与马达分级', () => {
  const base = {
    level: 'full' as const,
    hasLinearMotor: true,
    now: 1000,
    lastStreamPulseAt: 0
  };

  it('流式脉搏节流间隔必须 >= 90ms（实际 95ms）', () => {
    expect(shouldFireHaptic('streamPulse', { ...base, now: 1000, lastStreamPulseAt: 906 })).toBe(false);
    expect(shouldFireHaptic('streamPulse', { ...base, now: 1000, lastStreamPulseAt: 905 })).toBe(true);
    expect(shouldFireHaptic('streamPulse', { ...base, now: 1000, lastStreamPulseAt: 900 })).toBe(true);
  });

  it('转子马达（hasLinearMotor=false）静默 streamPulse', () => {
    expect(
      shouldFireHaptic('streamPulse', { ...base, hasLinearMotor: false, now: 2000, lastStreamPulseAt: 0 })
    ).toBe(false);
  });

  it('仅关键节点档位过滤 light 震动，关闭档位全静默，切后台静默', () => {
    const keyOnly: HapticPattern[] = ['selection', 'press', 'toast', 'streamPulse'];
    for (const pattern of keyOnly) {
      expect(
        shouldFireHaptic(pattern, { ...base, level: 'key-only', now: 5000, lastStreamPulseAt: 0 })
      ).toBe(false);
    }
    for (const pattern of ['tap', 'toggle', 'snap', 'streamDone'] as HapticPattern[]) {
      expect(
        shouldFireHaptic(pattern, { ...base, level: 'key-only', now: 5000, lastStreamPulseAt: 0 })
      ).toBe(true);
    }
    expect(shouldFireHaptic('tap', { ...base, level: 'off', now: 5000, lastStreamPulseAt: 0 })).toBe(false);
    expect(
      shouldFireHaptic('tap', { ...base, documentHidden: true, now: 5000, lastStreamPulseAt: 0 })
    ).toBe(false);
  });

  it('androidBridge.haptic 对高频 streamPulse 实机节流且转子马达不触发原生震动', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
    const realNow = Date.now;
    let fakeNow = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    try {
      await androidBridge.getShellInfo();
      androidBridge.haptic('streamPulse');
      expect(vibrate).toHaveBeenCalledTimes(1);
      fakeNow += 40;
      androidBridge.haptic('streamPulse');
      expect(vibrate).toHaveBeenCalledTimes(1);
      fakeNow += 60;
      androidBridge.haptic('streamPulse');
      expect(vibrate).toHaveBeenCalledTimes(2);

      const nativeHaptic = vi.fn();
      (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__ = {
        getShellInfoJson: () =>
          JSON.stringify({
            isNativeAndroid: true,
            shellVersion: '1.0.0',
            shellVersionCode: 1,
            bundleVersion: 'test',
            activeSlot: 'builtin',
            hasLinearMotor: false,
            sdkInt: 35,
            safeArea: { top: 0, bottom: 0, left: 0, right: 0 }
          }),
        haptic: nativeHaptic
      };
      await androidBridge.getShellInfo();
      fakeNow += 500;
      androidBridge.haptic('streamPulse');
      expect(nativeHaptic).not.toHaveBeenCalled();
      androidBridge.haptic('tap');
      expect(nativeHaptic).toHaveBeenCalledWith('tap');
    } finally {
      Date.now = realNow;
      delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
      await androidBridge.getShellInfo();
    }
  });
});

function triggerAndroidBack(): boolean {
  const handler = (window as unknown as { __LO_ANDROID_BACK__?: () => boolean }).__LO_ANDROID_BACK__;
  return typeof handler === 'function' ? handler() : false;
}

describe('T24 导航显隐与系统返回的直觉交互', () => {
  function navProps(overrides: Record<string, unknown> = {}) {
    return {
      formFactor: 'phone' as MobileFormFactor,
      route: 'today' as const,
      onNavigate: vi.fn(),
      onIceTap: vi.fn(),
      onIceVoiceStart: vi.fn(),
      onIceVoiceEnd: vi.fn(),
      ...overrides
    };
  }

  it('二级页顶栏与底栏滚动时不隐藏，主空间下滑隐藏、上滑立即恢复', async () => {
    const originalY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    let currentY = 0;
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => currentY });
    try {
      mountView(MobileNav, navProps({ route: 'sync' }));
      flushSync();
      currentY = 320;
      window.dispatchEvent(new Event('scroll'));
      flushSync();
      expect(q('.m-topbar')?.classList.contains('is-hidden')).toBe(false);
      expect(q('.m-bottom-dock')?.classList.contains('is-collapsed')).toBe(false);

      await cleanupViews();
      currentY = 0;
      mountView(MobileNav, navProps({ route: 'today' }));
      flushSync();
      currentY = 320;
      window.dispatchEvent(new Event('scroll'));
      flushSync();
      expect(q('.m-topbar')?.classList.contains('is-hidden')).toBe(true);
      expect(q('.m-bottom-dock')?.classList.contains('is-collapsed')).toBe(true);
      expect(q('.m-dock-handle')).toBeTruthy();
      currentY = 180;
      window.dispatchEvent(new Event('scroll'));
      flushSync();
      expect(q('.m-topbar')?.classList.contains('is-hidden')).toBe(false);
      expect(q('.m-bottom-dock')?.classList.contains('is-collapsed')).toBe(false);
    } finally {
      if (originalY) Object.defineProperty(window, 'scrollY', originalY);
    }
  });

  it('重复轻点当前 Tab 平滑回到顶部且不重复导航', () => {
    const props = navProps({ route: 'today' });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    mountView(MobileNav, props);
    flushSync();
    q<HTMLButtonElement>('.m-tab.is-active')!.click();
    flushSync();
    expect(props.onNavigate).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });

  it('没有语音识别能力时只有轻点 Ice 球才打开对话框，长按松手不会误开也不进入假录音态', () => {
    vi.useFakeTimers();
    const onTap = vi.fn();
    const onVoiceHoldStart = vi.fn();
    mountView(IceFloatingOrb, {
      voiceHoldEnabled: false,
      onTap,
      onVoiceHoldStart,
      onVoiceHoldEnd: vi.fn()
    });
    flushSync();
    const orb = q<HTMLButtonElement>('.ice-orb')!;
    orb.setPointerCapture = vi.fn();
    const fire = (type: string) => {
      const ev = new Event(type, { bubbles: true });
      Object.assign(ev, { pointerId: 7, clientX: 10, clientY: 10 });
      orb.dispatchEvent(ev);
    };

    // 短按轻点：正常打开对话框。
    fire('pointerdown');
    vi.advanceTimersByTime(120);
    fire('pointerup');
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onVoiceHoldStart).not.toHaveBeenCalled();

    // 长按超过 420ms：松手时不触发轻点，避免平板长按误开对话框。
    fire('pointerdown');
    vi.advanceTimersByTime(600);
    flushSync();
    expect(onVoiceHoldStart).not.toHaveBeenCalled();
    fire('pointerup');
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(orb.getAttribute('aria-label')).not.toContain('长按');
    vi.useRealTimers();
  });

  it('对话卡遮罩只响应真实 pointerdown，合成 click 不会立刻关掉刚打开的 Ice 卡片', async () => {
    const onClose = vi.fn();
    const children = createRawSnippet(() => ({ render: () => '<span>Ice</span>' }));
    mountView(BottomSheet, {
      open: true,
      formFactor: 'tablet-landscape',
      title: 'Ice',
      onClose,
      children
    });
    flushSync();
    const backdrop = q<HTMLElement>('.m-sheet-backdrop');
    expect(backdrop).not.toBeNull();

    // 轻点 Ice 球后在遮罩上补发的合成 click 必须被忽略。
    backdrop!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    expect(onClose).not.toHaveBeenCalled();
    expect(q('.m-sheet')).not.toBeNull();

    backdrop!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
    await new Promise((resolve) => setTimeout(resolve, 380));
  });

  it('fillBody 让 Ice 抽屉在卡片内自行滚动并撑满剩余高度', () => {
    const children = createRawSnippet(() => ({ render: () => '<span>Ice</span>' }));
    mountView(BottomSheet, {
      open: true,
      formFactor: 'phone',
      title: 'Ice',
      fillBody: true,
      children
    });
    flushSync();
    expect(q('.m-sheet-body')?.classList.contains('is-fill')).toBe(true);
  });

  it('平板横屏输入法升起时侧卡改为撑满键盘上方空间，收起后恢复底部让位', () => {
    const restore = (key: 'innerWidth' | 'innerHeight' | 'visualViewport', desc?: PropertyDescriptor) => {
      if (desc) Object.defineProperty(window, key, desc);
      else delete (window as unknown as Record<string, unknown>)[key];
    };
    const widthDesc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const heightDesc = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    const vvDesc = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const fakeVv = {
      height: 768,
      offsetTop: 0,
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: fakeVv });
    try {
      const children = createRawSnippet(() => ({ render: () => '<span>Ice</span>' }));
      mountView(BottomSheet, {
        open: true,
        formFactor: 'tablet-landscape',
        title: 'Ice',
        children
      });
      flushSync();
      const sheet = q<HTMLElement>('.m-sheet')!;
      expect(sheet.classList.contains('is-keyboard')).toBe(false);
      expect(sheet.style.bottom).toContain('92px');

      // 安卓壳 adjustResize：WebView 实际变矮，innerHeight 与 visualViewport 同步缩到 495。
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 495 });
      fakeVv.height = 495;
      window.dispatchEvent(new Event('resize'));
      flushSync();
      expect(sheet.classList.contains('is-keyboard')).toBe(true);
      expect(sheet.style.bottom).toContain('12px');

      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
      fakeVv.height = 768;
      window.dispatchEvent(new Event('resize'));
      flushSync();
      expect(sheet.classList.contains('is-keyboard')).toBe(false);
      expect(sheet.style.bottom).toContain('92px');

      // 覆盖式输入法：布局视口不变，visualViewport 缩到 460，侧卡底部抬到键盘上方 12px。
      fakeVv.height = 460;
      window.dispatchEvent(new Event('resize'));
      flushSync();
      expect(sheet.classList.contains('is-keyboard')).toBe(true);
      expect(sheet.style.bottom).toContain('320px');
    } finally {
      restore('innerWidth', widthDesc);
      restore('innerHeight', heightDesc);
      restore('visualViewport', vvDesc);
    }
  });

  it('阅读沉浸时左侧右滑不会唤出侧栏', () => {
    mountView(
      MobileNav,
      navProps({
        formFactor: 'tablet-landscape',
        route: 'reading',
        immersive: true
      })
    );
    flushSync();
    const fireTouch = (type: string, clientX: number, clientY: number) => {
      const ev = new Event(type, { bubbles: true });
      Object.defineProperty(ev, 'touches', {
        configurable: true,
        value: [{ clientX, clientY }]
      });
      window.dispatchEvent(ev);
    };
    fireTouch('touchstart', 10, 360);
    fireTouch('touchmove', 90, 360);
    flushSync();
    const rail = q<HTMLElement>('.m-rail');
    expect(rail?.classList.contains('is-immersive-hidden')).toBe(true);
    expect(rail?.classList.contains('is-peeking')).toBe(false);
    expect(rail?.getAttribute('aria-hidden')).toBe('true');
  });

  it('阅读沉浸时唤起 Ice，侧边栏仍保持隐藏', () => {
    mountView(
      MobileNav,
      navProps({
        formFactor: 'tablet-landscape',
        route: 'reading',
        immersive: true,
        iceOpen: true
      })
    );
    flushSync();
    const rail = q<HTMLElement>('.m-rail');
    expect(rail).not.toBeNull();
    expect(rail?.classList.contains('is-immersive-hidden')).toBe(true);
    expect(rail?.getAttribute('aria-hidden')).toBe('true');
    expect(q('[data-region="reader-ice-dock"]')).not.toBeNull();
  });

  it('对话卡开场缓动快速展开并带轻微过冲回弹，避免线性僵硬', () => {
    expect(mobileSheetOpenEase(0)).toBe(0);
    expect(mobileSheetOpenEase(1)).toBe(1);
    expect(mobileSheetOpenEase(0.35)).toBeGreaterThan(0.7);
    expect(mobileSheetOpenEase(0.66)).toBeGreaterThan(1);
    expect(mobileSheetOpenEase(0.66)).toBeLessThan(1.06);
  });

  it('系统返回键逐级退出：听课工作台 → 课程详情，课程详情 → 课程列表', async () => {
    const page = render(MobileCoursesView, 'phone');
    await settle();
    q<HTMLButtonElement>('[data-course-id="sp-1"]')!.click();
    flushSync();
    await settle();
    expect(q('[data-action="start-class"]')).toBeTruthy();
    expect(triggerAndroidBack()).toBe(true);
    flushSync();
    expect(q('[data-action="start-class"]')).toBeNull();
    expect(q('[data-course-id="sp-2"]')).toBeTruthy();

    q<HTMLButtonElement>('[data-course-id="sp-1"]')!.click();
    flushSync();
    await settle();
    q<HTMLButtonElement>('[data-action="start-class"]')!.click();
    flushSync();
    await settle();
    expect(q('[data-workspace]')).toBeTruthy();
    expect(triggerAndroidBack()).toBe(true);
    flushSync();
    expect(q('[data-workspace]')).toBeNull();
    expect(page.onImmersiveChange).toHaveBeenLastCalledWith(false);
  });

  it('系统返回键先退出英语精听/Coach 子页与足迹详情，而不是直接跳出模块', async () => {
    render(MobileEnglishView, 'phone');
    await settle();
    q<HTMLButtonElement>('[data-english-segment="coach"]')!.click();
    flushSync();
    expect(q('[data-english-panel="coach"]')).toBeTruthy();
    expect(triggerAndroidBack()).toBe(true);
    flushSync();
    expect(q('[data-english-panel="vocab"]')).toBeTruthy();
    await cleanupViews();

    render(MobileFootprintsView, 'phone');
    await settle();
    q<HTMLButtonElement>('[data-inquiry-id="q-open"]')!.click();
    flushSync();
    expect(q('[data-detail-kind="inquiry"]')).toBeTruthy();
    expect(triggerAndroidBack()).toBe(true);
    flushSync();
    expect(q('[data-detail-kind="inquiry"]')).toBeNull();
    expect(q('[data-inquiry-id="q-open"]')).toBeTruthy();
  });
});

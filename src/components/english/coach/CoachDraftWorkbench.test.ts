import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type {
  EnglishCoachDraftGradeResult,
  EnglishCoachLevel,
  EnglishCoachSessionDetail,
  ReadAloudController,
  WritingAttempt
} from '../../../lib';

const mocks = vi.hoisted(() => ({
  getEnglishCoachDraft: vi.fn(),
  gradeEnglishCoachDraft: vi.fn(),
  readAloud: vi.fn(),
  recognizeImageText: vi.fn(),
  saveEnglishCoachDraft: vi.fn(),
  stopSpeaking: vi.fn(),
  updateEnglishCoachTaskConfig: vi.fn(),
  nextPracticePrompt: vi.fn(),
  generatePracticePrompt: vi.fn(),
  articlePracticePrompt: vi.fn(),
  recentPracticeArticles: vi.fn(),
  getEnglishErrorProfile: vi.fn(),
  saveExpression: vi.fn()
}));

vi.mock('../../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib')>();
  return { ...actual, ...mocks };
});

vi.mock('../../aiReady', () => ({ aiReady: () => true }));

import CoachDraftWorkbench from './CoachDraftWorkbench.svelte';

function makeDetail(): EnglishCoachSessionDetail {
  return {
    session: {
      id: 'session-1',
      title: '翻译练习',
      mode: 'translation',
      activeTaskId: 'task-1',
      preferences: { preferredLevel: 'cet4' },
      createdAt: 1,
      updatedAt: 2
    },
    tasks: [
      {
        id: 'task-1',
        sessionId: 'session-1',
        mode: 'translation',
        status: 'active',
        materialId: 'material-1',
        level: 'cet4',
        createdAt: 1,
        updatedAt: 2
      }
    ],
    activeTask: {
      id: 'task-1',
      sessionId: 'session-1',
      mode: 'translation',
      status: 'active',
      materialId: 'material-1',
      level: 'cet4',
      createdAt: 1,
      updatedAt: 2
    },
    material: {
      id: 'material-1',
      sessionId: 'session-1',
      title: 'A Study Habit',
      sourceType: 'text',
      blocks: [{ type: 'p', text: 'Original sentence for translation.' }],
      createdAt: 1
    },
    materials: [],
    draft: {
      id: 'session-1:translation:m:material-1',
      sessionId: 'session-1',
      mode: 'translation',
      materialId: 'material-1',
      content: 'My first draft.',
      cursor: 4,
      selectionEnd: 4,
      scrollTop: 0,
      version: 1,
      level: 'cet4',
      updatedAt: 2
    },
    messages: []
  };
}

function makeAttempt(): WritingAttempt {
  return {
    id: 'attempt-1',
    kind: 'zh_to_en',
    level: 'cet4',
    band: 'cet4',
    taskStyle: 'zh_to_en',
    prompt: '翻译练习',
    source: 'Original sentence for translation.',
    text: 'My first draft.',
    score: 11,
    issues: [
      {
        kind: 'word_choice',
        excerpt: 'first',
        suggestion: 'initial',
        explanation: '这里用 initial 更自然。'
      }
    ],
    improved: 'My initial draft.',
    expressions: ['initial draft'],
    createdAt: 3
  };
}

let app: ReturnType<typeof mount> | null = null;
let detail: EnglishCoachSessionDetail;
let onDetailUpdate: ReturnType<typeof vi.fn>;

function mountView(customDetail?: EnglishCoachSessionDetail, mode: 'translation' | 'writing' = 'translation') {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  detail = customDetail ?? makeDetail();
  onDetailUpdate = vi.fn();
  app = mount(CoachDraftWorkbench, {
    target: document.body,
    props: {
      sessionId: 'session-1',
      mode,
      detail,
      onSwitchMode: vi.fn(),
      onGoSettings: vi.fn(),
      onDetailUpdate
    }
  });
  flushSync();
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function text(): string {
  return document.body.textContent ?? '';
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.saveEnglishCoachDraft.mockImplementation(async (sessionId: string, mode: string, draft: { content: string; cursor?: number; selectionEnd?: number; scrollTop?: number }) => ({
    id: `${sessionId}:${mode}:m:material-1`,
    sessionId,
    mode,
    materialId: 'material-1',
    content: draft.content,
    cursor: draft.cursor,
    selectionEnd: draft.selectionEnd,
    scrollTop: draft.scrollTop,
    version: 2,
    updatedAt: 10
  }));
  mocks.updateEnglishCoachTaskConfig.mockImplementation(async (_sessionId: string, patch: { level?: string }) => {
    const next = structuredClone(detail);
    if (next.activeTask && patch.level) next.activeTask.level = patch.level as EnglishCoachLevel;
    if (next.tasks[0] && patch.level) next.tasks[0].level = patch.level as EnglishCoachLevel;
    return next;
  });
  mocks.getEnglishCoachDraft.mockResolvedValue(null);
  mocks.recentPracticeArticles.mockResolvedValue([]);
  mocks.nextPracticePrompt.mockResolvedValue({
    id: 'bank-1',
    kind: 'zh_to_en',
    level: 'cet4',
    title: '第一题',
    body: '把下面这段中文译成英语。',
    source: 'builtin'
  });
  mocks.generatePracticePrompt.mockResolvedValue({
    id: 'ai-1',
    kind: 'zh_to_en',
    level: 'cet4',
    title: 'AI 题',
    body: 'AI 生成的翻译题。',
    source: 'ai'
  });
  mocks.articlePracticePrompt.mockResolvedValue({
    id: 'article-prompt-1',
    kind: 'zh_to_en',
    level: 'cet4',
    title: '',
    body: 'Read the passage and translate this sentence.',
    source: 'article',
    articleTitle: 'A Study Habit'
  });
  mocks.getEnglishErrorProfile.mockResolvedValue({
    attempts: 4,
    byKind: { grammar: 3, chinglish: 2, word_choice: 0, structure: 0, spelling: 0 },
    recurring: [{ kind: 'grammar', pattern: '主谓一致', count: 2, lastAt: 1 }]
  });
  mocks.saveExpression.mockResolvedValue({
    id: 'expr-1',
    text: 'initial draft',
    source: 'writing',
    sourceId: 'attempt-1',
    createdAt: 1,
    updatedAt: 1
  });
  mocks.recognizeImageText.mockResolvedValue({ text: 'Recognized translation.' });
  mocks.readAloud.mockImplementation(() =>
    ({ stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), playing: false }) as unknown as ReadAloudController
  );
  mocks.stopSpeaking.mockImplementation(() => {});
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('CoachDraftWorkbench', () => {
  it('saves drafts with material/task/level options and updates the task level', async () => {
    mountView();
    const textarea = document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')!;
    expect(textarea.value).toBe('My first draft.');
    await vi.waitFor(() => expect(textarea.selectionStart).toBe(4));
    textarea.value = 'A revised draft.';
    textarea.selectionStart = 10;
    textarea.selectionEnd = 10;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    await vi.waitFor(() =>
      expect(mocks.saveEnglishCoachDraft).toHaveBeenCalledWith(
        'session-1',
        'translation',
        expect.objectContaining({ content: 'A revised draft.', cursor: 10, selectionEnd: 10 }),
        expect.objectContaining({ materialId: 'material-1', taskId: 'task-1', level: 'cet4', expectedVersion: 1 })
      )
    );

    const select = document.querySelector<HTMLSelectElement>('select[aria-label="练习目标水平"]')!;
    select.value = 'cet6';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    await vi.waitFor(() =>
      expect(mocks.updateEnglishCoachTaskConfig).toHaveBeenCalledWith('session-1', {
        taskId: 'task-1',
        level: 'cet6'
      })
    );
    await vi.waitFor(() =>
      expect(onDetailUpdate).toHaveBeenCalledWith(expect.objectContaining({
        activeTask: expect.objectContaining({ level: 'cet6' })
      }))
    );
  });

  it('supports hint-only feedback, formal grading, diff view and applying a local suggestion', async () => {
    mountView();
    mocks.gradeEnglishCoachDraft.mockImplementationOnce(async (_sessionId: string, opts: { hintOnly?: boolean }) => ({
      hintOnly: true,
      summary: '第二段可以更简洁，把重复的修饰删掉。',
      detail,
      suggests: opts.hintOnly
    } as unknown as EnglishCoachDraftGradeResult));
    click(button('只给提示'));
    await vi.waitFor(() =>
      expect(mocks.gradeEnglishCoachDraft).toHaveBeenCalledWith(
        'session-1',
        expect.objectContaining({ level: 'cet4', hintOnly: true })
      )
    );
    await vi.waitFor(() => expect(text()).toContain('修改提示（未评分）'));
    expect(text()).toContain('第二段可以更简洁');

    const attempt = makeAttempt();
    mocks.gradeEnglishCoachDraft.mockImplementationOnce(async () => ({
      hintOnly: false,
      summary: '已完成 CET4 汉译英批改：得分 11 / 15。',
      attempt,
      suggestions: ['「first」 → 「initial」'],
      detail
    }));
    click(button('提交批改'));
    await vi.waitFor(() => expect(text()).toContain('批改结果'));
    expect(text()).toContain('11 / 15');
    expect(text()).toContain('这里用 initial 更自然。');
    expect(text()).toContain('修改前后对照');
    expect(text()).toContain('值得保留或积累的表达');
    expect(text()).toContain('initial draft');

    click(button('采用这条建议'));
    await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')?.value).toBe('My initial draft.'));
    await vi.waitFor(() =>
      expect(mocks.saveEnglishCoachDraft).toHaveBeenLastCalledWith(
        'session-1',
        'translation',
        expect.objectContaining({ content: 'My initial draft.' }),
        expect.objectContaining({ materialId: 'material-1', level: 'cet4' })
      )
    );
    expect(text()).toContain('已替换到草稿');
  });

  it('recognizes an uploaded photo, fills the draft and grades it directly', async () => {
    mountView();
    mocks.gradeEnglishCoachDraft.mockImplementationOnce(async () => ({
      hintOnly: false,
      summary: '已完成 CET4 汉译英批改：得分 12 / 15。',
      attempt: makeAttempt(),
      suggestions: ['「first」 → 「initial」'],
      detail
    }));
    const trigger = document.querySelector<HTMLButtonElement>(
      'button[title="上传手写译文照片，识别文字后直接判分"]'
    )!;
    const input = trigger.closest('.image-ocr')!.querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['fake-image'], 'translation.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));

    await vi.waitFor(() =>
      expect(mocks.recognizeImageText).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({ hint: '学生手写的英语译文' })
      )
    );
    await vi.waitFor(() =>
      expect(mocks.gradeEnglishCoachDraft).toHaveBeenCalledWith(
        'session-1',
        expect.objectContaining({ level: 'cet4', hintOnly: false })
      )
    );
    expect(document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')!.value).toBe(
      'Recognized translation.'
    );
    expect(mocks.saveEnglishCoachDraft).toHaveBeenCalledWith(
      'session-1',
      'translation',
      expect.objectContaining({ content: 'Recognized translation.' }),
      expect.objectContaining({ materialId: 'material-1', level: 'cet4' })
    );
    await vi.waitFor(() => expect(text()).toContain('批改结果'));
    expect(text()).toContain('11 / 15');
  });

  it('fills the draft from a photo only after confirming replacement', async () => {
    mountView();
    mocks.recognizeImageText.mockResolvedValueOnce({ text: 'New recognized draft.' });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    const trigger = document.querySelector<HTMLButtonElement>(
      'button[title="上传手写译文照片，识别文字后填入草稿"]'
    )!;
    const input = trigger.closest('.image-ocr')!.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', {
      value: [new File(['fake-image'], 'draft.png', { type: 'image/png' })],
      configurable: true
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));

    await vi.waitFor(() => expect(confirmSpy).toHaveBeenCalled());
    expect(document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')!.value).toBe('My first draft.');
    confirmSpy.mockRestore();
  });

  it('shows the current prompt, 换一题 and the error profile in the main area, and saves graded expressions', async () => {
    mountView();
    await vi.waitFor(() => expect(text()).toContain('把下面这段中文译成英语。'));
    expect(text()).toContain('当前翻译题');
    expect(text()).toContain('题库');
    // The full question bank / article entry is visible in the main area, not hidden in details.
    expect(document.querySelector('details.legacy-tools')).toBeNull();
    expect(document.querySelector('.full-tools button')).not.toBeNull();

    // Error profile summary.
    await vi.waitFor(() => expect(text()).toContain('错因画像'));
    expect(text()).toContain('来自 4 次批改');
    expect(text()).toContain('语法');
    expect(text()).toContain('主谓一致');

    // 换一题 pulls the next bank prompt without clearing the draft.
    mocks.nextPracticePrompt.mockResolvedValueOnce({
      id: 'bank-2',
      kind: 'zh_to_en',
      level: 'cet4',
      title: '第二题',
      body: '新题：把这段中文译成英语。',
      source: 'builtin'
    });
    click(button('换一题'));
    await vi.waitFor(() => expect(text()).toContain('新题：把这段中文译成英语。'));
    expect(document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')?.value).toBe('My first draft.');

    // Grade and save a recommended expression in one click.
    mocks.gradeEnglishCoachDraft.mockImplementationOnce(async () => ({
      hintOnly: false,
      summary: '已完成批改。',
      attempt: makeAttempt(),
      suggestions: [],
      detail
    }));
    click(button('提交批改'));
    await vi.waitFor(() => expect(text()).toContain('initial draft'));
    const expressionButton = [...document.querySelectorAll<HTMLButtonElement>('.expression-chips button')].find(
      (node) => node.textContent?.trim() === '存入表达库'
    )!;
    expect(expressionButton).toBeTruthy();
    click(expressionButton);
    await vi.waitFor(() =>
      expect(mocks.saveExpression).toHaveBeenCalledWith({
        text: 'initial draft',
        source: 'writing',
        sourceId: 'attempt-1'
      })
    );
    await vi.waitFor(() => expect(text()).toContain('已存入表达库'));

    // The improved rewrite can also be saved as an expression.
    const rewriteButton = [...document.querySelectorAll<HTMLButtonElement>('.improved-actions button')].find(
      (node) => node.textContent?.includes('把改写存入表达库')
    )!;
    expect(rewriteButton).toBeTruthy();
    click(rewriteButton);
    await vi.waitFor(() =>
      expect(mocks.saveExpression).toHaveBeenCalledWith({
        text: 'My initial draft.',
        source: 'writing',
        sourceId: 'attempt-1'
      })
    );
  });

  it('loads a prompt from a recent article when one is available', async () => {
    mocks.recentPracticeArticles.mockResolvedValue([
      { id: 'article-1', title: 'A Study Habit', kind: 'text', wordCount: 4, createdAt: 1, updatedAt: 2, progress: 0 }
    ]);
    mountView();
    await vi.waitFor(() =>
      expect(mocks.articlePracticePrompt).toHaveBeenCalledWith({
        kind: 'zh_to_en',
        level: 'cet4',
        articleId: 'article-1'
      })
    );
    await vi.waitFor(() => expect(text()).toContain('Read the passage and translate this sentence.'));
    expect(text()).toContain('来自读过的文章 · A Study Habit');
  });

  it('keeps the draft and reports a failed save instead of switching silently', async () => {
    mountView();
    mocks.saveEnglishCoachDraft.mockRejectedValueOnce(new Error('草稿版本已更新，请先刷新再保存'));
    const textarea = document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')!;
    textarea.value = 'Unsaved important draft';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('保存失败'), { timeout: 2000 });
    expect(text()).toContain('草稿版本已更新');
    expect(textarea.value).toBe('Unsaved important draft');
  });

  it('distinguishes active translation target from English reference material and passes the real source to grading (EN-01)', async () => {
    const pastedEn = makeDetail();
    pastedEn.material = {
      id: 'material-en',
      sessionId: 'session-1',
      title: '粘贴文本',
      sourceType: 'text',
      blocks: [{ type: 'p', text: 'Time matters. We need to learn more about how people read books.' }],
      createdAt: 1
    };
    mountView(pastedEn, 'translation');

    // Prompt is the active target; the pasted English text is clearly marked as reference material.
    await vi.waitFor(() => expect(text()).toContain('把下面这段中文译成英语。'));
    expect(text()).toContain('本次作答目标');
    expect(text()).toContain('参考素材');
    expect(text()).toContain('Time matters. We need to learn more about how people read books.');

    mocks.gradeEnglishCoachDraft.mockResolvedValue({
      hintOnly: false,
      summary: '已完成批改。',
      attempt: makeAttempt(),
      suggestions: [],
      detail: pastedEn
    });

    click(button('提交批改'));
    await vi.waitFor(() =>
      expect(mocks.gradeEnglishCoachDraft).toHaveBeenCalledWith(
        'session-1',
        expect.objectContaining({
          level: 'cet4',
          hintOnly: false,
          prompt: '第一题',
          source: '把下面这段中文译成英语。'
        })
      )
    );

    // Switch target to the pasted material: built-in prompt steps aside, material becomes active target.
    click(button('改按此素材翻译'));
    await vi.waitFor(() => expect(text()).not.toContain('把下面这段中文译成英语。'));
    expect(text()).toContain('当前按素材作答');
    expect(text()).toContain('本次作答目标');

    click(button('提交批改'));
    await vi.waitFor(() =>
      expect(mocks.gradeEnglishCoachDraft).toHaveBeenLastCalledWith(
        'session-1',
        expect.objectContaining({
          level: 'cet4',
          hintOnly: false,
          prompt: '粘贴文本',
          source: 'Time matters. We need to learn more about how people read books.'
        })
      )
    );

    // Switch back to question bank prompt.
    click(button('改用题库出题'));
    await vi.waitFor(() => expect(text()).toContain('把下面这段中文译成英语。'));
    expect(text()).toContain('参考素材');
  });

  it('defaults to the pasted Chinese material as the translation target instead of an unrelated bank prompt (EN-01)', async () => {
    const pastedZh = makeDetail();
    pastedZh.material = {
      id: 'material-zh',
      sessionId: 'session-1',
      title: '粘贴文本',
      sourceType: 'text',
      language: 'zh',
      blocks: [{ type: 'p', text: '每天清晨，巷口的早餐铺总比附近的商店开门早。' }],
      createdAt: 1
    };
    mountView(pastedZh, 'translation');

    await vi.waitFor(() => expect(text()).toContain('每天清晨，巷口的早餐铺总比附近的商店开门早。'));
    expect(text()).toContain('当前按素材作答');
    expect(text()).not.toContain('把下面这段中文译成英语。');

    mocks.gradeEnglishCoachDraft.mockResolvedValue({
      hintOnly: false,
      summary: '已完成批改。',
      attempt: makeAttempt(),
      suggestions: [],
      detail: pastedZh
    });
    click(button('提交批改'));
    await vi.waitFor(() =>
      expect(mocks.gradeEnglishCoachDraft).toHaveBeenCalledWith(
        'session-1',
        expect.objectContaining({
          level: 'cet4',
          hintOnly: false,
          prompt: '粘贴文本',
          source: '每天清晨，巷口的早餐铺总比附近的商店开门早。'
        })
      )
    );
  });
});

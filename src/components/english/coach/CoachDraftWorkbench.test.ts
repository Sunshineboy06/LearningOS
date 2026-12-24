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
  updateEnglishCoachTaskConfig: vi.fn()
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

function mountView() {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  detail = makeDetail();
  onDetailUpdate = vi.fn();
  app = mount(CoachDraftWorkbench, {
    target: document.body,
    props: {
      sessionId: 'session-1',
      mode: 'translation',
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
      expect(mocks.gradeEnglishCoachDraft).toHaveBeenCalledWith('session-1', { level: 'cet4', hintOnly: true })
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
      expect(mocks.gradeEnglishCoachDraft).toHaveBeenCalledWith('session-1', { level: 'cet4', hintOnly: false })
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
});

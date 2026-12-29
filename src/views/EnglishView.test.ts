import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import type {
  Article,
  ArticleSummary,
  Block,
  EnglishCoachDraft,
  EnglishCoachHomeState,
  EnglishCoachMaterial,
  EnglishCoachMessage,
  EnglishCoachMode,
  EnglishCoachQuizState,
  EnglishCoachSession,
  EnglishCoachSessionDetail,
  EnglishCoachTask,
  EnglishCoachTurnResult,
  NewEnglishCoachMaterialInput,
  ReadAloudController
} from '../lib';

const mocks = vi.hoisted(() => ({
  getEnglishCoachHome: vi.fn(),
  listEnglishCoachSessions: vi.fn(),
  getEnglishCoachSession: vi.fn(),
  getLastEnglishCoachSession: vi.fn(),
  createEnglishCoachSession: vi.fn(),
  deleteEnglishCoachSession: vi.fn(),
  createEnglishCoachMaterial: vi.fn(),
  createEnglishCoachMaterialFromArticle: vi.fn(),
  setEnglishCoachMaterial: vi.fn(),
  switchEnglishCoachMode: vi.fn(),
  saveEnglishCoachDraft: vi.fn(),
  getEnglishCoachDraft: vi.fn(),
  sendEnglishCoachMessage: vi.fn(),
  listArticles: vi.fn(),
  getArticle: vi.fn(),
  readAloud: vi.fn(),
  stopSpeaking: vi.fn(),
  gradeWriting: vi.fn(),
  aiConfigured: vi.fn(),
  listAiProviders: vi.fn(),
  isProviderUsable: vi.fn(),
  listLocalModels: vi.fn(),
  onLocalModelsChanged: vi.fn(),
  scorePronunciation: vi.fn(),
  releasePronunciation: vi.fn(),
  getEnglishCoachEvidenceProfile: vi.fn(),
  getEnglishCoachAsyncIdentity: vi.fn(),
  confirmEnglishCoachAction: vi.fn(),
  generateEnglishCoachQuiz: vi.fn(),
  requestEnglishCoachQuizHint: vi.fn(),
  submitEnglishCoachQuizAnswer: vi.fn(),
  retryEnglishCoachQuizGrade: vi.fn(),
  recordEnglishCoachPlaybackRange: vi.fn(),
  recordEnglishCoachPronunciation: vi.fn(),
  resumeEnglishCoachTask: vi.fn(),
  assignEnglishCoachLegacyDraft: vi.fn(),
  updateEnglishCoachSessionPreferences: vi.fn(),
  updateEnglishCoachTaskConfig: vi.fn(),
  gradeEnglishCoachDraft: vi.fn()
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return {
    ...actual,
    ...mocks,
    ttsSupported: () => true
  };
});

import EnglishView from './EnglishView.svelte';
import { db } from '../lib/db';

const FULL_ARTICLE: Article = {
  id: 'article-1',
  title: 'A Study Habit',
  kind: 'text',
  blocks: [
    { type: 'p', text: 'First paragraph.' },
    { type: 'p', text: 'Second paragraph.' }
  ],
  wordCount: 4,
  createdAt: 100,
  updatedAt: 200,
  progress: 0.3,
  readingNamespace: 'english',
  role: 'english-reading',
  readability: 'ok'
};

const ARTICLE_SUMMARY: ArticleSummary = {
  id: FULL_ARTICLE.id,
  title: FULL_ARTICLE.title,
  kind: FULL_ARTICLE.kind,
  wordCount: FULL_ARTICLE.wordCount,
  createdAt: FULL_ARTICLE.createdAt,
  updatedAt: FULL_ARTICLE.updatedAt,
  progress: FULL_ARTICLE.progress,
  readingNamespace: 'english',
  role: 'english-reading',
  readability: 'ok'
};

interface SessionState {
  session: EnglishCoachSession;
  tasks: EnglishCoachTask[];
  materials: EnglishCoachMaterial[];
  drafts: Map<EnglishCoachMode, EnglishCoachDraft>;
  messages: EnglishCoachMessage[];
  unassignedDrafts?: EnglishCoachDraft[];
}

const store = {
  sessions: new Map<string, SessionState>(),
  seq: 0
};

function nextId(prefix: string): string {
  store.seq += 1;
  return `${prefix}-${store.seq}`;
}

function stamp(): number {
  return 1_700_000_000_000 + store.seq;
}

function cloneTask(task: EnglishCoachTask): EnglishCoachTask {
  return { ...task };
}

function cloneMaterial(material: EnglishCoachMaterial): EnglishCoachMaterial {
  return { ...material, blocks: material.blocks.map((block) => ({ ...block })) };
}

function cloneDraft(draft: EnglishCoachDraft): EnglishCoachDraft {
  return { ...draft };
}

function cloneMessage(message: EnglishCoachMessage): EnglishCoachMessage {
  return { ...message };
}

function cloneSession(session: EnglishCoachSession): EnglishCoachSession {
  return { ...session };
}

function requireState(sessionId: string): SessionState {
  const state = store.sessions.get(sessionId);
  if (!state) throw new Error(`找不到会话 ${sessionId}`);
  return state;
}

function blocksFromInput(input: NewEnglishCoachMaterialInput): Block[] {
  if (input.blocks && input.blocks.length > 0) {
    return input.blocks.map((block) => ({ ...block }));
  }
  const text = typeof input.text === 'string' ? input.text : '';
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ type: 'p' as const, text: line }));
}

function materialFromInput(
  id: string,
  sessionId: string,
  input: NewEnglishCoachMaterialInput,
  now: number
): EnglishCoachMaterial {
  const blocks = blocksFromInput(input);
  return {
    id,
    sessionId,
    title: input.title?.trim() || blocks[0]?.text.slice(0, 24) || '材料',
    sourceType: input.sourceType ?? 'text',
    ...(input.sourceId ? { sourceId: input.sourceId } : {}),
    ...(input.sourceTitle ? { sourceTitle: input.sourceTitle } : {}),
    ...(input.sourceBlockIndex !== undefined ? { sourceBlockIndex: input.sourceBlockIndex } : {}),
    ...(input.selection ? { selection: input.selection } : {}),
    blocks,
    createdAt: now
  };
}

function detailFor(sessionId: string): EnglishCoachSessionDetail {
  const state = requireState(sessionId);
  const activeTask =
    state.tasks.find((task) => task.id === state.session.activeTaskId && task.status === 'active') ??
    state.tasks.find((task) => task.status === 'active') ??
    null;
  const material = activeTask?.materialId
    ? state.materials.find((item) => item.id === activeTask.materialId) ?? null
    : null;
  const draft = activeTask ? state.drafts.get(activeTask.mode) ?? null : null;
  return {
    session: cloneSession(state.session),
    tasks: state.tasks.map(cloneTask),
    activeTask: activeTask ? cloneTask(activeTask) : null,
    material: material ? cloneMaterial(material) : null,
    materials: state.materials.map(cloneMaterial),
    draft: draft ? cloneDraft(draft) : null,
    ...(state.unassignedDrafts ? { unassignedDrafts: state.unassignedDrafts.map(cloneDraft) } : {}),
    messages: state.messages.map(cloneMessage)
  };
}

function addSession(
  input: { title?: string; mode?: EnglishCoachMode; material?: NewEnglishCoachMaterialInput } = {}
): EnglishCoachSessionDetail {
  const mode: EnglishCoachMode = input.mode ?? 'translation';
  const now = stamp();
  const sessionId = nextId('session');
  const material = input.material
    ? materialFromInput(nextId('material'), sessionId, input.material, now)
    : null;
  const task: EnglishCoachTask = {
    id: nextId('task'),
    sessionId,
    mode,
    status: 'active',
    materialId: material?.id ?? null,
    createdAt: now,
    updatedAt: now
  };
  const session: EnglishCoachSession = {
    id: sessionId,
    title: input.title?.trim() || '新对话',
    mode,
    activeTaskId: task.id,
    createdAt: now,
    updatedAt: now
  };
  store.sessions.set(sessionId, {
    session,
    tasks: [task],
    materials: material ? [material] : [],
    drafts: new Map(),
    messages: []
  });
  return detailFor(sessionId);
}

function seedDraft(
  sessionId: string,
  mode: EnglishCoachMode,
  content: string,
  cursor = 0,
  scrollTop = 0
): void {
  const state = requireState(sessionId);
  const now = state.session.updatedAt + 1;
  state.drafts.set(mode, {
    id: `${sessionId}:${mode}`,
    sessionId,
    mode,
    content,
    cursor,
    scrollTop,
    updatedAt: now
  });
  state.session = { ...state.session, updatedAt: now + 1 };
}

function lastDetail(): EnglishCoachSessionDetail | null {
  const ordered = [...store.sessions.values()].sort(
    (a, b) => b.session.updatedAt - a.session.updatedAt
  );
  for (const state of ordered) {
    if (state.tasks.some((task) => task.status === 'active' || task.status === 'paused')) {
      return detailFor(state.session.id);
    }
  }
  return null;
}

function homeState(): EnglishCoachHomeState {
  const recent = [...store.sessions.values()]
    .map((state) => cloneSession(state.session))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return { recent, lastSession: lastDetail() };
}

async function defaultSend(sessionId: string, text: string): Promise<EnglishCoachTurnResult> {
  const state = requireState(sessionId);
  const now = state.session.updatedAt + 2;
  const userMessage: EnglishCoachMessage = {
    id: nextId('msg'),
    sessionId,
    role: 'user',
    content: text,
    createdAt: now
  };
  const reply = `收到：${text}`;
  const coachMessage: EnglishCoachMessage = {
    id: nextId('msg'),
    sessionId,
    role: 'coach',
    content: reply,
    createdAt: now + 1
  };
  state.messages.push(userMessage, coachMessage);
  state.session = {
    ...state.session,
    title: state.session.title === '新对话' ? text.slice(0, 24) : state.session.title,
    updatedAt: now + 1
  };
  return { detail: detailFor(sessionId), reply };
}

function switchModeInStore(sessionId: string, mode: EnglishCoachMode): EnglishCoachSessionDetail {
  const state = requireState(sessionId);
  const active =
    state.tasks.find((task) => task.id === state.session.activeTaskId && task.status === 'active') ??
    state.tasks.find((task) => task.status === 'active');
  if (active && active.mode === mode) return detailFor(sessionId);
  const now = state.session.updatedAt + 1;
  if (active) {
    active.status = 'paused';
    active.updatedAt = now;
  }
  let next = state.tasks.find((task) => task.mode === mode && task.status === 'paused');
  if (next) {
    next.status = 'active';
    next.updatedAt = now;
  } else {
    const materialId =
      active?.materialId ?? state.materials[state.materials.length - 1]?.id ?? null;
    next = {
      id: nextId('task'),
      sessionId,
      mode,
      status: 'active',
      materialId,
      createdAt: now,
      updatedAt: now
    };
    state.tasks.push(next);
  }
  state.session = { ...state.session, mode, activeTaskId: next.id, updatedAt: now };
  return detailFor(sessionId);
}

let readControllers: Array<{
  stop: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
}> = [];

function installStoreMocks() {
  mocks.getEnglishCoachHome.mockImplementation(async () => homeState());
  mocks.listEnglishCoachSessions.mockImplementation(async (limit?: number) => {
    const rows = [...store.sessions.values()]
      .map((state) => cloneSession(state.session))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return typeof limit === 'number' ? rows.slice(0, limit) : rows;
  });
  mocks.getEnglishCoachSession.mockImplementation(async (id: string) =>
    store.sessions.has(id) ? detailFor(id) : null
  );
  mocks.getLastEnglishCoachSession.mockImplementation(async () => lastDetail());
  mocks.createEnglishCoachSession.mockImplementation(
    async (input?: { title?: string; mode?: EnglishCoachMode; material?: NewEnglishCoachMaterialInput }) =>
      addSession(input ?? {})
  );
  mocks.deleteEnglishCoachSession.mockImplementation(async (id: string) => {
    store.sessions.delete(id);
  });
  mocks.createEnglishCoachMaterial.mockImplementation(
    async (sessionId: string, input: NewEnglishCoachMaterialInput) => {
      const state = requireState(sessionId);
      const now = state.session.updatedAt + 1;
      const material = materialFromInput(nextId('material'), sessionId, input, now);
      state.materials.push(material);
      state.session = { ...state.session, updatedAt: now };
      return cloneMaterial(material);
    }
  );
  mocks.createEnglishCoachMaterialFromArticle.mockImplementation(
    async (
      sessionId: string,
      articleId: string,
      opts?: { title?: string; blockIndex?: number; selection?: string }
    ) => {
      const state = requireState(sessionId);
      const now = state.session.updatedAt + 1;
      const material: EnglishCoachMaterial = {
        id: nextId('material'),
        sessionId,
        title: opts?.title?.trim() || FULL_ARTICLE.title,
        sourceType: 'reading',
        sourceId: articleId,
        sourceTitle: FULL_ARTICLE.title,
        blocks: FULL_ARTICLE.blocks.map((block) => ({ ...block })),
        createdAt: now
      };
      state.materials.push(material);
      state.session = { ...state.session, updatedAt: now };
      return cloneMaterial(material);
    }
  );
  mocks.setEnglishCoachMaterial.mockImplementation(
    async (sessionId: string, materialId: string) => {
      const state = requireState(sessionId);
      const material = state.materials.find((item) => item.id === materialId);
      if (!material) throw new Error('找不到该材料');
      const active =
        state.tasks.find((task) => task.id === state.session.activeTaskId && task.status === 'active') ??
        state.tasks.find((task) => task.status === 'active');
      const now = state.session.updatedAt + 1;
      if (active) {
        active.materialId = materialId;
        active.updatedAt = now;
      }
      state.session = { ...state.session, updatedAt: now };
      return detailFor(sessionId);
    }
  );
  mocks.switchEnglishCoachMode.mockImplementation(
    async (sessionId: string, mode: EnglishCoachMode) => switchModeInStore(sessionId, mode)
  );
  mocks.saveEnglishCoachDraft.mockImplementation(
    async (
      sessionId: string,
      mode: EnglishCoachMode,
      draft: { content: string; cursor?: number; scrollTop?: number }
    ) => {
      const state = requireState(sessionId);
      const now = state.session.updatedAt + 1;
      const saved: EnglishCoachDraft = {
        id: `${sessionId}:${mode}`,
        sessionId,
        mode,
        content: draft.content,
        ...(draft.cursor !== undefined ? { cursor: draft.cursor } : {}),
        ...(draft.scrollTop !== undefined ? { scrollTop: draft.scrollTop } : {}),
        updatedAt: now
      };
      state.drafts.set(mode, saved);
      state.session = { ...state.session, updatedAt: now };
      return cloneDraft(saved);
    }
  );
  mocks.getEnglishCoachDraft.mockImplementation(async (sessionId: string, mode: EnglishCoachMode) => {
    const draft = store.sessions.get(sessionId)?.drafts.get(mode);
    return draft ? cloneDraft(draft) : null;
  });
  mocks.sendEnglishCoachMessage.mockImplementation((sessionId: string, text: string) =>
    defaultSend(sessionId, text)
  );
  mocks.listArticles.mockImplementation(async () => [ARTICLE_SUMMARY]);
  mocks.getArticle.mockImplementation(async (id: string) => (id === FULL_ARTICLE.id ? FULL_ARTICLE : undefined));
  mocks.readAloud.mockImplementation((_blocks: unknown, _start: number, callbacks?: { onStart?: () => void }) => {
    callbacks?.onStart?.();
    const controller = { stop: vi.fn(), pause: vi.fn(), resume: vi.fn() };
    readControllers.push(controller);
    return {
      ...controller,
      get playing() {
        return false;
      }
    } as unknown as ReadAloudController;
  });
  mocks.stopSpeaking.mockImplementation(() => {});
  mocks.gradeWriting.mockImplementation(async () => {
    throw new Error('not configured in tests');
  });
  mocks.aiConfigured.mockReturnValue(false);
  mocks.listAiProviders.mockReturnValue([]);
  mocks.isProviderUsable.mockReturnValue(false);
  mocks.listLocalModels.mockResolvedValue([]);
  mocks.onLocalModelsChanged.mockImplementation(() => () => {});
  mocks.scorePronunciation.mockImplementation(async () => {
    throw new Error('not configured in tests');
  });
  mocks.releasePronunciation.mockImplementation(() => {});
  mocks.getEnglishCoachEvidenceProfile.mockResolvedValue({
    insufficientEvidence: true,
    preferredLevel: 'cet4',
    recentArticles: [],
    recentSavedWords: [],
    savedExpressionCount: 0,
    writingAttempts: 0,
    recurringErrors: [],
    evidence: [],
    recommendations: []
  });
  mocks.getEnglishCoachAsyncIdentity.mockImplementation(async (detail: EnglishCoachSessionDetail) => ({
    sessionId: detail.session.id,
    taskId: detail.activeTask?.id ?? null,
    materialId: detail.material?.id ?? null,
    materialVersion: detail.material ? (detail.material.version ?? 1) : null,
    taskStateVersion: detail.activeTask ? (detail.activeTask.stateVersion ?? 1) : null,
    quizId: detail.activeTask?.quiz?.id ?? null
  }));
  mocks.recordEnglishCoachPlaybackRange.mockImplementation(
    async (
      sessionId: string,
      input: {
        taskId?: string;
        materialId: string;
        startBlock: number;
        endBlock: number;
        sentenceIndex?: number;
        isSentenceReplay?: boolean;
        source?: 'played' | 'manual' | 'command';
      }
    ) => {
      const state = requireState(sessionId);
      const active = state.tasks.find((task) => task.status === 'active');
      if (active && active.materialId === input.materialId) {
        const existing = active.playbackScope;
        active.playbackScope =
          input.isSentenceReplay && existing?.materialId === input.materialId
            ? {
                ...existing,
                replayBlockIndex: input.startBlock,
                ...(input.sentenceIndex !== undefined ? { replaySentenceIndex: input.sentenceIndex } : {}),
                updatedAt: existing.updatedAt + 1
              }
            : {
                materialId: input.materialId,
                startBlock: input.startBlock,
                endBlock: input.endBlock,
                ...(input.sentenceIndex !== undefined
                  ? { replayBlockIndex: input.startBlock, replaySentenceIndex: input.sentenceIndex }
                  : {}),
                source: input.source ?? 'played',
                updatedAt: Date.now()
              };
        active.focusRange = {
          startBlock: active.playbackScope.startBlock,
          endBlock: active.playbackScope.endBlock
        };
        active.stateVersion = (active.stateVersion ?? 1) + 1;
      }
      return detailFor(sessionId);
    }
  );
  mocks.retryEnglishCoachQuizGrade.mockImplementation(
    async (sessionId: string, questionId: string) => {
      const quiz = await mocks.generateEnglishCoachQuiz(sessionId);
      return {
        questionId,
        correct: true,
        status: 'graded',
        countedInScore: true,
        feedback: '回答正确',
        quiz: {
          ...quiz,
          questions: quiz.questions.map((q: { id: string; attempts?: Array<{ answer: string }> }) =>
            q.id === questionId
              ? {
                  ...q,
                  status: 'correct',
                  gradeStatus: 'graded',
                  countedInScore: true,
                  revealed: true,
                  attempts: [
                    ...(q.attempts ?? []).slice(0, -1),
                    {
                      answer: q.attempts?.[q.attempts.length - 1]?.answer ?? 'answer',
                      correct: true,
                      feedback: '回答正确',
                      status: 'graded',
                      countedInScore: true,
                      retried: true,
                      createdAt: 3
                    }
                  ]
                }
              : q
          )
        }
      };
    }
  );
  mocks.confirmEnglishCoachAction.mockImplementation(
    async (sessionId: string, proposalId: string, approved: boolean) => {
      const state = requireState(sessionId);
      const action = state.session.pendingActions?.find((item) => item.id === proposalId) ?? null;
      state.session = {
        ...state.session,
        pendingActions: (state.session.pendingActions ?? []).filter((item) => item.id !== proposalId)
      };
      return {
        approved,
        applied: approved && action?.kind === 'save_expression',
        message: approved ? '已确认操作。' : '已取消操作，未做任何写入。',
        handledAction: action?.kind ?? null,
        detail: detailFor(sessionId)
      };
    }
  );
  mocks.generateEnglishCoachQuiz.mockResolvedValue({
    id: 'quiz-1',
    materialId: 'material-1',
    examStyle: 'cet6',
    delivery: 'one_by_one',
    currentIndex: 0,
    questions: [
      {
        id: 'q-1',
        index: 1,
        kind: 'choice',
        stem: 'Why did the speaker pause?',
        options: ['A. To think', 'B. To leave'],
        attempts: [],
        status: 'unanswered'
      }
    ],
    createdAt: 1,
    updatedAt: 1
  });
  mocks.requestEnglishCoachQuizHint.mockImplementation(async (sessionId: string, questionId: string) => ({
    questionId,
    hint: '留意转折句',
    quiz: await mocks.generateEnglishCoachQuiz(sessionId)
  }));
  mocks.submitEnglishCoachQuizAnswer.mockImplementation(
    async (sessionId: string, questionId: string, answer: string) => {
      const quiz = await mocks.generateEnglishCoachQuiz(sessionId);
      return {
        questionId,
        correct: answer === 'A',
        feedback: answer === 'A' ? '回答正确' : '再想一想',
        quiz: {
          ...quiz,
          questions: quiz.questions.map((q: { id: string }) =>
            q.id === questionId
              ? {
                  ...q,
                  status: answer === 'A' ? 'correct' : 'incorrect',
                  revealed: true,
                  attempts: [{ answer, correct: answer === 'A', feedback: '反馈', createdAt: 2 }]
                }
              : q
          )
        }
      };
    }
  );
  mocks.recordEnglishCoachPronunciation.mockImplementation(
    async (_sessionId: string, input: { blockIndex: number; targetText: string }) => ({
      summary: {
        blockIndex: input.blockIndex,
        targetText: input.targetText,
        totalScore: 82,
        omittedWords: [],
        weakWords: [{ word: 'good', score: 61, weakPhones: ['ʊ'] }],
        createdAt: 1
      },
      guidance: '本次跟读评分：总分 82。',
      practiceTarget: {
        kind: 'pronunciation',
        title: '针对性跟读强化',
        targetText: input.targetText,
        focusWords: ['good'],
        blockIndex: input.blockIndex
      }
    })
  );
  mocks.resumeEnglishCoachTask.mockImplementation(async (sessionId: string, taskId: string) => {
    const state = requireState(sessionId);
    const target = state.tasks.find((task) => task.id === taskId);
    if (!target) throw new Error('找不到该任务');
    for (const task of state.tasks) {
      if (task.status === 'active') task.status = 'paused';
    }
    target.status = 'active';
    state.session = {
      ...state.session,
      mode: target.mode,
      activeTaskId: target.id,
      updatedAt: state.session.updatedAt + 1
    };
    return detailFor(sessionId);
  });
  mocks.assignEnglishCoachLegacyDraft.mockImplementation(async (sessionId: string, draftId: string, materialId: string | null) => {
    const state = requireState(sessionId);
    const draft = state.unassignedDrafts?.find((item) => item.id === draftId);
    if (draft) {
      state.unassignedDrafts = state.unassignedDrafts?.filter((item) => item.id !== draftId);
      state.drafts.set(draft.mode, { ...draft, materialId, legacy: false });
      return draft;
    }
    return state.drafts.get('translation') ?? { id: draftId, sessionId, mode: 'translation', content: '', updatedAt: 1 };
  });
  mocks.updateEnglishCoachSessionPreferences.mockImplementation(
    async (sessionId: string, patch: Record<string, unknown>) => {
      const state = requireState(sessionId);
      state.session = {
        ...state.session,
        preferences: { ...(state.session.preferences ?? {}), ...patch }
      };
      return detailFor(sessionId);
    }
  );
  mocks.updateEnglishCoachTaskConfig.mockImplementation(
    async (sessionId: string, patch: { level?: string }) => {
      const state = requireState(sessionId);
      const active = state.tasks.find((task) => task.status === 'active');
      if (active && patch.level) active.level = patch.level as EnglishCoachTask['level'];
      return detailFor(sessionId);
    }
  );
  mocks.gradeEnglishCoachDraft.mockRejectedValue(new Error('not configured in tests'));
}

let app: ReturnType<typeof mount> | null = null;
let onGoSettingsSpy: ReturnType<typeof vi.fn>;

function mountView(extra: Partial<ComponentProps<typeof EnglishView>> = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  onGoSettingsSpy = vi.fn();
  app = mount(EnglishView, {
    target: document.body,
    props: {
      onOpenArticle: vi.fn(),
      onGoSettings: onGoSettingsSpy,
      ...extra
    }
  });
  flushSync();
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function text(): string {
  return document.body.textContent ?? '';
}

function button(root: ParentNode, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function setTextarea(el: HTMLTextAreaElement, value: string, cursor?: number) {
  el.value = value;
  if (cursor !== undefined) {
    el.selectionStart = cursor;
    el.selectionEnd = cursor;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetAllMocks();
  store.sessions.clear();
  store.seq = 0;
  readControllers = [];
  sessionStorage.clear();
  await Promise.all([db.listeningProgress.clear(), db.skillEvidence.clear()]);
  installStoreMocks();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('EnglishView Coach', () => {
  it('shows the Coach home with examples, five modes and the continue card; a mode click opens the workspace', async () => {
    addSession({
      title: '上次翻译练习',
      mode: 'translation',
      material: { title: 'A Study Habit', text: 'First paragraph.' }
    });
    mountView();

    await vi.waitFor(() => expect(text()).toContain('今天，想怎么练英语？'));
    expect(document.querySelectorAll('.mode-card')).toHaveLength(5);
    for (const label of ['精听一段', '写一篇作文', '练一段翻译', '用刚读的文章跟读', '复习表达']) {
      expect(text()).toContain(label);
    }
    for (const label of ['听力', '口语', '写作', '翻译', '表达']) {
      expect(text()).toContain(label);
    }
    expect(text()).toContain('继续上次练习');
    expect(text()).toContain('上次翻译练习');
    expect(text()).toContain('历史');
    expect(text()).toContain('新对话');
    // Light entry from the English space to the English reading folder in 阅读.
    const englishReadingLink = document.querySelector<HTMLAnchorElement>(
      '.coach-home a[href="#/reading?tab=shelf&folder=english"]'
    );
    expect(englishReadingLink?.textContent).toContain('英语阅读');
    expect(mocks.readAloud).not.toHaveBeenCalled();

    click(button(document, '练一段翻译'));
    await vi.waitFor(() => expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({ mode: 'translation' }));
    await vi.waitFor(() =>
      expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(
        expect.stringMatching(/^session-/),
        '练一段翻译',
        expect.objectContaining({ entry: 'home', materialId: null })
      )
    );
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(text()).toContain('练一段翻译');

    click(button(document, '新对话'));
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());
    const writingCard = [...document.querySelectorAll<HTMLButtonElement>('.mode-card')].find((node) =>
      node.textContent?.includes('写作')
    )!;
    click(writingCard);

    await vi.waitFor(() => expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({ mode: 'writing' }));
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(text()).toContain('写作草稿');
    expect(document.querySelector('.mode-pill.is-active')?.textContent).toContain('写作');
    expect(button(document, '← 主页')).toBeTruthy();
    expect(button(document, '新对话')).toBeTruthy();
    expect(button(document, '历史')).toBeTruthy();
    // Secondary actions fold into the 更多 menu instead of crowding the top bar.
    const nav = document.querySelector<HTMLElement>('.coach-nav-buttons')!;
    const more = nav.querySelector<HTMLDetailsElement>('details.coach-more')!;
    expect(more).toBeTruthy();
    const directLabels = Array.from(nav.querySelectorAll<HTMLButtonElement>(':scope > button')).map(
      (b) => b.textContent?.trim() ?? ''
    );
    expect(directLabels).toContain('仅看对话');
    expect(directLabels).toContain('← 主页');
    expect(directLabels).not.toContain('新对话');
    expect(directLabels).not.toContain('历史');
    expect(directLabels).not.toContain('偏好');
    expect(more.textContent).toContain('英语阅读');
    expect(more.textContent).toContain('新对话');
    expect(more.textContent).toContain('历史');
    expect(more.textContent).toContain('偏好');
    // Home tool cards no longer show a hard-wired "开始 →" footer.
    expect(
      [...document.querySelectorAll<HTMLElement>('.coach-home .mode-card .mode-cta')].every(
        (node) => getComputedStyle(node).display === 'none'
      )
    ).toBe(true);
    expect(mocks.readAloud).not.toHaveBeenCalled();
  });

  it('sends free home input without forcing a mode and warns when a read effect has no material', async () => {
    mocks.sendEnglishCoachMessage.mockImplementationOnce(async (sessionId: string, value: string) => {
      const base = await defaultSend(sessionId, value);
      return { ...base, effect: 'read' };
    });
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home .composer-input')).not.toBeNull());

    const input = document.querySelector<HTMLTextAreaElement>('.coach-home .composer-input')!;
    setTextarea(input, '写一篇作文');
    click(button(document.querySelector('.coach-home .composer')!, '发送'));

    await vi.waitFor(() => expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({}));
    await vi.waitFor(() => expect(mocks.sendEnglishCoachMessage).toHaveBeenCalled());
    expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(
      expect.stringMatching(/^session-/),
      '写一篇作文',
      expect.objectContaining({ entry: 'home', materialId: null })
    );
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    await vi.waitFor(() => expect(text()).toContain('请先选素材'));
    expect(text()).toContain('写一篇作文');
    expect(document.querySelector('.coach-notice')?.textContent).toContain('请先选素材');
    expect(mocks.readAloud).not.toHaveBeenCalled();
  });

  it('loads a draft, autosaves after 400ms, flushes before switching, reads material and restores the draft on return', async () => {
    const seeded = addSession({
      title: '翻译草稿练习',
      mode: 'translation',
      material: { title: 'A Study Habit', text: 'First paragraph.\nSecond paragraph.' }
    });
    seedDraft(seeded.session.id, 'translation', 'Initial draft', 7, 0);
    mountView({ tab: 'translate' });

    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(mocks.getLastEnglishCoachSession).toHaveBeenCalled();
    const textarea = await vi.waitFor(() => {
      const el = document.querySelector<HTMLTextAreaElement>('#coach-draft-translation');
      expect(el).not.toBeNull();
      expect(el!.value).toBe('Initial draft');
      return el!;
    });
    await vi.waitFor(() => expect(textarea.selectionStart).toBe(7));
    expect(text()).toContain('First paragraph.');
    expect(text()).toContain('Second paragraph.');

    // Debounced auto-save: not before 400ms, then saved with content/cursor.
    setTextarea(textarea, 'Debounced draft', 8);
    expect(mocks.saveEnglishCoachDraft).not.toHaveBeenCalled();
    await vi.waitFor(
      () => expect(mocks.saveEnglishCoachDraft).toHaveBeenCalledWith(
        seeded.session.id,
        'translation',
        expect.objectContaining({ content: 'Debounced draft', cursor: 8, selectionEnd: 8 }),
        expect.objectContaining({ materialId: seeded.material!.id, taskId: seeded.activeTask!.id })
      ),
      { timeout: 2500 }
    );
    await vi.waitFor(() => expect(text()).toContain('已保存'));

    // Temporary read must not switch tasks and can be stopped.
    click(button(document, '读一下这段'));
    expect(mocks.readAloud).toHaveBeenCalled();
    expect(mocks.readAloud.mock.calls[0][0]).toEqual(seeded.material!.blocks);
    expect(mocks.readAloud.mock.calls[0][1]).toBe(0);
    expect(mocks.readAloud.mock.calls[0][3]).toBe(1);
    await vi.waitFor(() => expect(text()).toContain('正在朗读当前素材…'));
    const controller = readControllers[readControllers.length - 1];
    click(button(document, '停止'));
    expect(controller.stop).toHaveBeenCalled();
    expect(mocks.stopSpeaking).toHaveBeenCalled();
    expect(text()).not.toContain('正在朗读当前素材…');

    // Flush pending text before switching mode.
    setTextarea(textarea, 'Flushed before switch', 11);
    const speakingPill = [...document.querySelectorAll<HTMLButtonElement>('.mode-pill')].find(
      (node) => node.textContent?.trim() === '口语'
    )!;
    click(speakingPill);
    await vi.waitFor(() =>
      expect(mocks.switchEnglishCoachMode).toHaveBeenCalledWith(seeded.session.id, 'speaking')
    );
    const flushedCallIndex = mocks.saveEnglishCoachDraft.mock.calls.findIndex(
      (call) => call[2]?.content === 'Flushed before switch'
    );
    expect(flushedCallIndex).toBeGreaterThanOrEqual(0);
    expect(mocks.saveEnglishCoachDraft.mock.invocationCallOrder[flushedCallIndex]).toBeLessThan(
      mocks.switchEnglishCoachMode.mock.invocationCallOrder[0]
    );

    await vi.waitFor(() => expect(document.querySelector('.shadow-workbench')).not.toBeNull());
    expect(text()).toContain('录音只在本页回放，不会上传或保存原始录音');
    await vi.waitFor(() =>
      expect(text()).toContain('安装英语发音评分功能包后可评测发音（约 76 MB）')
    );
    expect(text()).toContain('开始录音');
    expect(mocks.readAloud).toHaveBeenCalledTimes(1); // no auto-playback after switching

    // Switching back restores the draft and cursor; the material is still there.
    const translatePill = [...document.querySelectorAll<HTMLButtonElement>('.mode-pill')].find(
      (node) => node.textContent?.trim() === '翻译'
    )!;
    click(translatePill);
    await vi.waitFor(() =>
      expect(mocks.switchEnglishCoachMode).toHaveBeenCalledWith(seeded.session.id, 'translation')
    );
    const restored = await vi.waitFor(() => {
      const el = document.querySelector<HTMLTextAreaElement>('#coach-draft-translation');
      expect(el).not.toBeNull();
      expect(el!.value).toBe('Flushed before switch');
      return el!;
    });
    await vi.waitFor(() => expect(restored.selectionStart).toBe(11));
    expect(text()).toContain('First paragraph.');

    // Going home flushes the draft; continuing the last session restores it.
    setTextarea(restored, 'Home flush draft', 6);
    click(button(document, '← 主页'));
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());
    const homeFlushIndex = mocks.saveEnglishCoachDraft.mock.calls.findIndex(
      (call) => call[2]?.content === 'Home flush draft'
    );
    expect(homeFlushIndex).toBeGreaterThanOrEqual(0);
    await vi.waitFor(() => expect(text()).toContain('继续上次练习'));
    await vi.waitFor(() => expect(text()).toContain('翻译草稿练习'));
    click(button(document.querySelector('.continue-card')!, '继续上次练习'));
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')?.value).toBe(
        'Home flush draft'
      )
    );
  });

  it('flushes pending draft changes when leaving the page', async () => {
    const seeded = addSession({
      title: '离开保存',
      mode: 'translation',
      material: { title: 'Passage', text: 'Text to translate.' }
    });
    mountView({ tab: 'translate' });
    await vi.waitFor(() => expect(document.querySelector('#coach-draft-translation')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')!;
    setTextarea(textarea, 'Leave flush draft', 5);

    if (app) unmount(app);
    app = null;

    await vi.waitFor(() =>
      expect(mocks.saveEnglishCoachDraft).toHaveBeenCalledWith(
        seeded.session.id,
        'translation',
        expect.objectContaining({ content: 'Leave flush draft', cursor: 5, selectionEnd: 5 }),
        expect.objectContaining({ materialId: seeded.material!.id, taskId: seeded.activeTask!.id })
      )
    );
  });

  it('handles read and stop-reading coach effects and updates the right pane when a message switches mode', async () => {
    const seeded = addSession({
      title: '效果测试',
      mode: 'translation',
      material: { title: 'Passage', text: 'Read this paragraph aloud.' }
    });
    mountView({ tab: 'translate' });
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());

    const composer = () => document.querySelector<HTMLTextAreaElement>('.coach-composer-wrap textarea')!;
    const sendButton = () => button(document.querySelector('.coach-composer-wrap')!, '发送');

    mocks.sendEnglishCoachMessage.mockImplementationOnce(async (sessionId: string, value: string) => {
      const base = await defaultSend(sessionId, value);
      return { ...base, effect: 'read' };
    });
    setTextarea(composer(), '读一下这段');
    click(sendButton());
    await vi.waitFor(() =>
      expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(
        seeded.session.id,
        '读一下这段',
        expect.objectContaining({
          entry: 'workspace',
          taskId: seeded.activeTask!.id,
          materialId: seeded.material!.id
        })
      )
    );
    await vi.waitFor(() => expect(mocks.readAloud).toHaveBeenCalledTimes(1));
    expect(mocks.readAloud.mock.calls[0][0]).toEqual(seeded.material!.blocks);
    await vi.waitFor(() => expect(text()).toContain('收到：读一下这段'));

    mocks.sendEnglishCoachMessage.mockImplementationOnce(async (sessionId: string, value: string) => {
      const base = await defaultSend(sessionId, value);
      return { ...base, effect: 'stop-reading' };
    });
    setTextarea(composer(), '停');
    click(sendButton());
    await vi.waitFor(() =>
      expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(
        seeded.session.id,
        '停',
        expect.objectContaining({ entry: 'workspace' })
      )
    );
    await vi.waitFor(() => expect(mocks.stopSpeaking).toHaveBeenCalled());
    await vi.waitFor(() => expect(text()).toContain('已停止朗读。'));

    mocks.sendEnglishCoachMessage.mockImplementationOnce(async (sessionId: string, value: string) => {
      await mocks.switchEnglishCoachMode(sessionId, 'speaking');
      const base = await defaultSend(sessionId, value);
      return { ...base, effect: 'record' };
    });
    setTextarea(composer(), '跟读这段');
    click(sendButton());
    await vi.waitFor(() => expect(document.querySelector('.shadow-workbench')).not.toBeNull());
    await vi.waitFor(() => expect(text()).toContain('已到口语跟读'));
    expect(text()).toContain('开始录音');
    expect(composer().value).toBe('');

    await vi.waitFor(() =>
      expect(text()).toContain('安装英语发音评分功能包后可评测发音（约 76 MB）')
    );
    click(button(document.querySelector('.shadow-workbench')!, '去设置安装'));
    expect(onGoSettingsSpy).toHaveBeenCalledWith('local');
  });

  it('lists history, confirms deletion and resets to home with 新对话', async () => {
    const kept = addSession({
      title: '旧的翻译',
      mode: 'translation',
      material: { title: 'Old passage', text: 'Old text.' }
    });
    const removed = addSession({ title: '旧的听力', mode: 'listening' });
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());

    click(button(document, '历史'));
    await vi.waitFor(() => expect(mocks.listEnglishCoachSessions).toHaveBeenCalled());
    await vi.waitFor(() => expect(text()).toContain('旧的翻译'));
    expect(text()).toContain('旧的听力');

    const confirmMock = vi.fn((_message: string) => false);
    vi.stubGlobal('confirm', confirmMock);
    const listeningItem = [...document.querySelectorAll<HTMLElement>('.history-item')].find((item) =>
      item.textContent?.includes('旧的听力')
    )!;
    click(button(listeningItem, '删除'));
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(mocks.deleteEnglishCoachSession).not.toHaveBeenCalled();

    confirmMock.mockReturnValue(true);
    click(button(listeningItem, '删除'));
    await vi.waitFor(() =>
      expect(mocks.deleteEnglishCoachSession).toHaveBeenCalledWith(removed.session.id)
    );
    await vi.waitFor(() => expect(text()).not.toContain('旧的听力'));

    const translationItem = [...document.querySelectorAll<HTMLElement>('.history-item')].find((item) =>
      item.textContent?.includes('旧的翻译')
    )!;
    click(button(translationItem, '打开'));
    await vi.waitFor(() => expect(mocks.getEnglishCoachSession).toHaveBeenCalledWith(kept.session.id));
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(text()).toContain('翻译草稿');

    click(button(document, '新对话'));
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());
    const input = document.querySelector<HTMLTextAreaElement>('.coach-home .composer-input')!;
    setTextarea(input, '临时输入');
    click(button(document.querySelector('.home-top-actions')!, '新对话'));
    expect(document.querySelector<HTMLTextAreaElement>('.coach-home .composer-input')!.value).toBe('');
  });

  it('builds a translation session and material from the reader handoff and clears it', async () => {
    sessionStorage.setItem(
      'lo.english.handoff',
      JSON.stringify({
        articleId: 'article-1',
        articleTitle: 'A Study Habit',
        text: 'Second paragraph only.',
        blockIndex: 1,
        page: 2
      })
    );
    mountView();

    await vi.waitFor(() => expect(mocks.createEnglishCoachSession).toHaveBeenCalled());
    expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({
      mode: 'translation',
      material: expect.objectContaining({
        title: 'A Study Habit · 选段',
        text: 'Second paragraph only.',
        sourceType: 'reading',
        sourceId: 'article-1',
        sourceTitle: 'A Study Habit',
        sourceBlockIndex: 1,
        selection: 'Second paragraph only.'
      })
    });
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(sessionStorage.getItem('lo.english.handoff')).toBeNull();
    expect(text()).toContain('A Study Habit · 选段');
    expect(text()).toContain('Second paragraph only.');
    expect(mocks.readAloud).not.toHaveBeenCalled();
  });

  it('honours the requested coach mode in the reader handoff (e.g. 精听 / 跟读 / 写作)', async () => {
    sessionStorage.setItem(
      'lo.english.handoff',
      JSON.stringify({
        articleId: 'article-1',
        articleTitle: 'A Study Habit',
        text: 'First paragraph for listening.',
        blockIndex: 1,
        mode: 'listening'
      })
    );
    mountView();

    await vi.waitFor(() => expect(mocks.createEnglishCoachSession).toHaveBeenCalled());
    expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({
      mode: 'listening',
      material: expect.objectContaining({
        title: 'A Study Habit · 选段',
        text: 'First paragraph for listening.',
        sourceType: 'reading',
        sourceId: 'article-1',
        sourceBlockIndex: 1
      })
    });
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(text()).toContain('听力');
    expect(sessionStorage.getItem('lo.english.handoff')).toBeNull();
  });

  it('英语阅读优先采用明确的专题归属，过滤已移到课程的旧英语材料', async () => {
    mocks.listArticles.mockResolvedValueOnce([
      {...ARTICLE_SUMMARY, id:'mixed', title:'双语讲义', readingNamespace:'english', role:'course-material'},
      {...ARTICLE_SUMMARY, id:'moved', title:'已移到课程', spaceId:'math'}
    ]);
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());
    click(button(document, '@ 英语阅读'));
    await vi.waitFor(() => expect(text()).toContain('双语讲义'));
    expect(text()).not.toContain('已移到课程');
  });

  it('starts from an English-reading article or from pasted text material', async () => {
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());

    click(button(document, '@ 英语阅读'));
    await vi.waitFor(() => expect(mocks.listArticles).toHaveBeenCalled());
    await vi.waitFor(() => expect(text()).toContain('A Study Habit'));
    click(button(document.querySelector('.picker-list')!, 'A Study Habit'));
    await vi.waitFor(() => expect(mocks.getArticle).toHaveBeenCalledWith('article-1'));
    await vi.waitFor(() =>
      expect(mocks.createEnglishCoachMaterialFromArticle).toHaveBeenCalledWith(
        expect.stringMatching(/^session-/),
        'article-1',
        { title: 'A Study Habit' }
      )
    );
    await vi.waitFor(() => expect(mocks.setEnglishCoachMaterial).toHaveBeenCalled());
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(text()).toContain('First paragraph.');
    expect(mocks.readAloud).not.toHaveBeenCalled();

    click(button(document, '新对话'));
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());
    click(button(document, '粘贴一段文本'));
    await vi.waitFor(() => expect(document.querySelector('.paste-form')).not.toBeNull());
    const titleInput = document.querySelector<HTMLInputElement>('.paste-form input')!;
    const bodyArea = document.querySelector<HTMLTextAreaElement>('.paste-form textarea')!;
    titleInput.value = 'My passage';
    titleInput.dispatchEvent(new Event('input', { bubbles: true }));
    bodyArea.value = 'Pasted paragraph.';
    bodyArea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    click(button(document.querySelector('.paste-form')!, '开始练习'));
    await vi.waitFor(() =>
      expect(mocks.createEnglishCoachSession).toHaveBeenLastCalledWith({
        material: { title: 'My passage', text: 'Pasted paragraph.', sourceType: 'text' }
      })
    );
    await vi.waitFor(() => expect(text()).toContain('Pasted paragraph.'));
  });

  it('opens from a dictionary word handoff and automatically asks Coach about the word in context', async () => {
    sessionStorage.setItem(
      'lo.english.handoff',
      JSON.stringify({
        articleId: 'article-1',
        articleTitle: 'A Study Habit',
        text: 'We must address this issue.',
        word: 'address',
        sentence: 'We must address this issue.',
        prompt: '请结合当前句子解释「address」在这里的意思和用法。'
      })
    );
    mountView();

    await vi.waitFor(() =>
      expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({
        mode: 'translation',
        material: expect.objectContaining({
          title: 'address · A Study Habit 语境',
          text: 'We must address this issue.',
          sourceType: 'reading',
          sourceId: 'article-1',
          sourceTitle: 'A Study Habit'
        })
      })
    );
    await vi.waitFor(() =>
      expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(
        expect.stringMatching(/^session-/),
        '请结合当前句子解释「address」在这里的意思和用法。',
        expect.objectContaining({ entry: 'workspace' })
      )
    );
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    await vi.waitFor(() => expect(text()).toContain('收到：请结合当前句子解释「address」在这里的意思和用法。'));
  });

  it('asks for confirmation before saving an expression and respects rejection', async () => {
    const seeded = addSession({
      title: '表达确认',
      mode: 'translation',
      material: { title: 'Passage', text: 'Take a break when you are stuck.' }
    });
    const state = store.sessions.get(seeded.session.id)!;
    state.session = {
      ...state.session,
      pendingActions: [
        {
          id: 'act-save',
          kind: 'save_expression',
          title: '收藏表达「take a break」',
          description: 'take a break：休息一下',
          payload: { text: 'take a break', meaning: '休息一下' },
          createdAt: 1
        },
        {
          id: 'act-cancel',
          kind: 'save_expression',
          title: '收藏表达「get stuck」',
          description: 'get stuck：卡住',
          payload: { text: 'get stuck', meaning: '卡住' },
          createdAt: 2
        }
      ]
    };
    mountView({ tab: 'translate' });
    await vi.waitFor(() => expect(text()).toContain('收藏表达「take a break」'));
    expect(text()).toContain('收藏表达「get stuck」');

    click(button(document.querySelector('.pending-card')!, '暂不'));
    await vi.waitFor(() =>
      expect(mocks.confirmEnglishCoachAction).toHaveBeenCalledWith(seeded.session.id, 'act-save', false)
    );
    await vi.waitFor(() => expect(text()).not.toContain('收藏表达「take a break」'));
    expect(text()).toContain('已取消操作，未做任何写入。');

    click(button(document.querySelector('.pending-card')!, '确认'));
    await vi.waitFor(() =>
      expect(mocks.confirmEnglishCoachAction).toHaveBeenCalledWith(seeded.session.id, 'act-cancel', true)
    );
    await vi.waitFor(() => expect(text()).not.toContain('收藏表达「get stuck」'));
  });

  it('lets the user claim a legacy draft for the current material instead of silently overwriting it', async () => {
    const seeded = addSession({
      title: '旧稿认领',
      mode: 'translation',
      material: { title: 'A Study Habit', text: 'Source sentence.' }
    });
    const state = store.sessions.get(seeded.session.id)!;
    state.unassignedDrafts = [
      {
        id: 'legacy-draft-1',
        sessionId: seeded.session.id,
        mode: 'translation',
        content: 'Old translation draft',
        cursor: 4,
        updatedAt: 1,
        legacy: true
      }
    ];
    mountView({ tab: 'translate' });

    await vi.waitFor(() => expect(text()).toContain('发现一份旧版翻译草稿'));
    expect(text()).toContain('Old translation draft');
    click(button(document.querySelector('.legacy-drafts')!, '归到当前素材'));
    await vi.waitFor(() =>
      expect(mocks.assignEnglishCoachLegacyDraft).toHaveBeenCalledWith(
        seeded.session.id,
        'legacy-draft-1',
        seeded.material!.id
      )
    );
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLTextAreaElement>('#coach-draft-translation')?.value).toBe(
        'Old translation draft'
      )
    );
    expect(text()).not.toContain('发现一份旧版');
  });

  it('offers optional CET4/CET6 quiz choices after full listening playback and locates evidence on grading', async () => {
    const seeded = addSession({
      title: '听力出题',
      mode: 'listening',
      material: { title: 'Campus Lecture', text: 'First line.\nThe launch was postponed for a safety review.' }
    });
    const state = store.sessions.get(seeded.session.id)!;
    const capturedCallbacks: Array<{ onBlock?: (i: number) => void; onEnd?: () => void; onError?: (m: string) => void }> = [];
    mocks.readAloud.mockImplementation((_blocks: unknown, _start: number, callbacks: { onBlock?: (i: number) => void; onEnd?: () => void; onError?: (m: string) => void }) => {
      capturedCallbacks.push(callbacks);
      const controller = { stop: vi.fn(), pause: vi.fn(), resume: vi.fn() };
      readControllers.push(controller);
      return { ...controller, playing: false } as unknown as ReadAloudController;
    });
    const quiz: EnglishCoachQuizState = {
      id: 'quiz-listening-1',
      materialId: seeded.material!.id,
      examStyle: 'cet6',
      delivery: 'one_by_one',
      currentIndex: 0,
      questions: [
        {
          id: 'q-1',
          index: 1,
          kind: 'choice',
          stem: 'Why was the launch postponed?',
          options: ['A. Funding', 'B. Safety review'],
          attempts: [],
          status: 'unanswered'
        }
      ],
      createdAt: 1,
      updatedAt: 1
    };
    mocks.generateEnglishCoachQuiz.mockImplementationOnce(async () => {
      state.tasks[0].quiz = structuredClone(quiz);
      return structuredClone(quiz);
    });
    mocks.submitEnglishCoachQuizAnswer.mockImplementationOnce(async (_sid: string, questionId: string, answer: string) => {
      const graded: EnglishCoachQuizState = structuredClone(quiz);
      graded.questions[0] = {
        ...graded.questions[0],
        status: 'correct',
        revealed: true,
        explanation: '原文明确说明是 safety review。',
        evidence: { blockIndex: 1, quote: 'The launch was postponed for a safety review.' },
        attempts: [{ answer, correct: true, feedback: '回答正确（B）！', createdAt: 2 }]
      };
      return {
        questionId,
        correct: true,
        feedback: '回答正确（B）！',
        evidence: graded.questions[0].evidence,
        explanation: graded.questions[0].explanation,
        quiz: graded
      };
    });
    mountView({ tab: 'listening' });
    await vi.waitFor(() => expect(document.querySelector('.listen-workbench')).not.toBeNull());
    expect(text()).toContain('听这段材料');
    expect(text()).not.toContain('要做几道题检验一下吗');

    click(button(document, '播放整段'));
    expect(capturedCallbacks).toHaveLength(1);
    capturedCallbacks[0]?.onEnd?.();
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('听完了，要做几道题检验一下吗'));
    expect(mocks.generateEnglishCoachQuiz).not.toHaveBeenCalled();

    click(button(document, '六级风格'));
    await vi.waitFor(() =>
      expect(mocks.generateEnglishCoachQuiz).toHaveBeenCalledWith(seeded.session.id, {
        examStyle: 'cet6',
        count: 4,
        delivery: 'one_by_one',
        blockRange: { startBlock: 0, endBlock: 1 },
        expectedTaskId: seeded.activeTask!.id,
        expectedMaterialId: seeded.material!.id,
        expectedMaterialVersion: 1
      })
    );
    await vi.waitFor(() => expect(text()).toContain('Why was the launch postponed?'));
    click(button(document, 'Safety review'));
    click(button(document, '提交答案'));
    await vi.waitFor(() =>
      expect(mocks.submitEnglishCoachQuizAnswer).toHaveBeenCalledWith(
        seeded.session.id,
        'q-1',
        'B',
        expect.objectContaining({
          expectedTaskId: seeded.activeTask!.id,
          expectedMaterialId: seeded.material!.id,
          expectedMaterialVersion: 1,
          expectedQuizId: 'quiz-listening-1'
        })
      )
    );
    await vi.waitFor(() => expect(text()).toContain('回答正确'));
    expect(text()).toContain('原文明确说明是 safety review。');

    click(button(document, '定位原文'));
    await vi.waitFor(() => expect(document.querySelector('.listen-row.is-evidence')).not.toBeNull());
    expect(text()).toContain('The launch was postponed for a safety review.');
    expect(text()).toContain('隐藏文字（盲听）');
  });

  it('persists Coach preferences from the workspace preferences dialog', async () => {
    const seeded = addSession({
      title: '偏好设置',
      mode: 'translation',
      material: { title: 'Passage', text: 'Text.' }
    });
    mountView({ tab: 'translate' });
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());

    click(button(document, '偏好'));
    await vi.waitFor(() => expect(document.querySelector('.prefs-form')).not.toBeNull());
    const checks = [...document.querySelectorAll<HTMLInputElement>('.pref-check input')];
    expect(checks).toHaveLength(3);
    checks[0].click();
    checks[2].click();
    flushSync();
    click(button(document.querySelector('.prefs-form')!, '保存偏好'));
    await vi.waitFor(() =>
      expect(mocks.updateEnglishCoachSessionPreferences).toHaveBeenCalledWith(
        seeded.session.id,
        expect.objectContaining({
          preferredLevel: 'cet4',
          allowPersonalization: false,
          allowSaveEvidence: true,
          declineRecording: true
        })
      )
    );
    await vi.waitFor(() => expect(document.querySelector('.prefs-form')).toBeNull());
    expect(text()).toContain('已更新 Coach 偏好。');
  });

  it('shows real-data recommendations on the home page and starts the chosen mode', async () => {
    mocks.getEnglishCoachEvidenceProfile.mockResolvedValueOnce({
      insufficientEvidence: false,
      preferredLevel: 'cet6',
      recentArticles: [{ id: 'article-1', title: 'A Study Habit' }],
      recentSavedWords: ['abandon', 'address'],
      savedExpressionCount: 3,
      writingAttempts: 2,
      recurringErrors: [{ kind: 'word_choice', pattern: 'make progress', count: 2 }],
      evidence: [
        { source: 'words', summary: '最近收藏了 2 个生词', count: 2 },
        { source: 'writing', summary: '写作里常出现搭配问题', count: 2 }
      ],
      recommendations: [
        { title: '用最近文章做一段精听', reason: '你最近读过 A Study Habit，可以先用盲听取主旨。', mode: 'listening' }
      ]
    });
    mountView();
    await vi.waitFor(() => expect(text()).toContain('接下来可以练这些'));
    expect(text()).toContain('用最近文章做一段精听');
    expect(text()).toContain('你最近读过 A Study Habit');
    expect(text()).toContain('最近收藏了 2 个生词');

    click(button(document.querySelector('.profile-card')!, '用最近文章做一段精听'));
    await vi.waitFor(() => expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({ mode: 'listening' }));
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(document.querySelector('.mode-pill.is-active')?.textContent).toContain('听力');
  });

  it('can describe and request generated material from the material dialog', async () => {
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());
    click(button(document, '@ 英语阅读'));
    await vi.waitFor(() => expect(document.querySelector('.material-tabs')).not.toBeNull());
    click(button(document.querySelector('.material-tabs')!, '让 Coach 生成'));
    await vi.waitFor(() => expect(document.querySelector('.generate-form')).not.toBeNull());
    const topic = document.querySelector<HTMLInputElement>('.generate-form input')!;
    topic.value = '大学生如何安排期末复习';
    topic.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    click(button(document.querySelector('.generate-form')!, '生成并放入工作区'));
    await vi.waitFor(() =>
      expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(
        expect.stringMatching(/^session-/),
        expect.stringContaining('主题：大学生如何安排期末复习'),
        expect.objectContaining({ entry: 'home' })
      )
    );
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(document.querySelector('.material-tabs')).toBeNull();
  });

  it('opens an existing Coach task from a cross-module handoff and returns to the caller route', async () => {
    const seeded = addSession({
      title: '课堂精读',
      mode: 'translation',
      material: { title: '原素材', text: 'Original material.' }
    });
    sessionStorage.setItem(
      'lo.english.handoff',
      JSON.stringify({
        articleId: 'lesson:l-1:0',
        articleTitle: '课堂选段',
        text: 'Selected passage.',
        prompt: '请带我精读这段英文。',
        sessionId: seeded.session.id,
        taskId: seeded.activeTask!.id,
        materialId: seeded.material!.id,
        returnTo: { hash: '#/lessons/l-1?session=chat-1', label: '← 返回课堂' }
      })
    );
    mountView();

    await vi.waitFor(() => expect(mocks.getEnglishCoachSession).toHaveBeenCalledWith(seeded.session.id));
    expect(mocks.createEnglishCoachSession).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.querySelector('.coach-workspace')).not.toBeNull());
    expect(text()).toContain('原素材');
    expect(text()).toContain('← 返回课堂');
    await vi.waitFor(() =>
      expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(
        seeded.session.id,
        '请带我精读这段英文。',
        expect.objectContaining({ entry: 'workspace', taskId: seeded.activeTask!.id, materialId: seeded.material!.id })
      )
    );

    click(button(document, '← 返回课堂'));
    await vi.waitFor(() => expect(window.location.hash).toBe('#/lessons/l-1?session=chat-1'));
  });

  it('binds pending expression confirmation to session, proposal hash and original text', async () => {
    const seeded = addSession({
      title: '表达确认',
      mode: 'translation',
      material: { title: 'Passage', text: 'Take a break when you are stuck.' }
    });
    const state = store.sessions.get(seeded.session.id)!;
    state.session = {
      ...state.session,
      pendingActions: [
        {
          id: 'act-1',
          kind: 'save_expression',
          sessionId: seeded.session.id,
          contentHash: 'hash-1',
          status: 'pending',
          title: '收藏表达「take a break」',
          description: 'take a break',
          payload: { text: 'take a break' },
          createdAt: 1
        },
        {
          id: 'act-other',
          kind: 'save_expression',
          sessionId: 'other-session',
          contentHash: 'hash-x',
          status: 'pending',
          title: '收藏表达「other session」',
          description: 'other',
          payload: { text: 'other session' },
          createdAt: 2
        },
        {
          id: 'act-done',
          kind: 'save_expression',
          sessionId: seeded.session.id,
          contentHash: 'hash-done',
          status: 'approved',
          title: '收藏表达「already done」',
          description: 'done',
          payload: { text: 'already done' },
          createdAt: 3
        }
      ]
    };
    mocks.confirmEnglishCoachAction.mockImplementationOnce(async () => {
      const current = requireState(seeded.session.id);
      current.session = {
        ...current.session,
        pendingActions: (current.session.pendingActions ?? []).filter((item) => item.id !== 'act-1')
      };
      return {
        approved: true,
        applied: true,
        proposalId: 'act-1',
        reason: 'approved',
        message: '已将「take a break」保存到你的个人表达库。',
        detail: detailFor(seeded.session.id)
      };
    });
    mountView({ tab: 'translate' });

    await vi.waitFor(() => expect(text()).toContain('收藏表达「take a break」'));
    expect(text()).not.toContain('收藏表达「other session」');
    expect(text()).not.toContain('收藏表达「already done」');
    expect(document.querySelectorAll('.pending-card')).toHaveLength(1);

    click(button(document.querySelector('.pending-card')!, '确认'));
    await vi.waitFor(() =>
      expect(mocks.confirmEnglishCoachAction).toHaveBeenCalledWith(seeded.session.id, 'act-1', true, {
        expectedContentHash: 'hash-1',
        expectedText: 'take a break'
      })
    );
    await vi.waitFor(() => expect(text()).toContain('已将「take a break」保存到你的个人表达库。'));
    expect(text()).not.toContain('收藏表达「take a break」');
  });

  it('ignores a late quiz response from material A after switching to material B (A2)', async () => {
    const seeded = addSession({
      title: '迟到出题',
      mode: 'listening',
      material: { title: '材料 A', text: 'PRIVATE FIRST A.\nSecond A.' }
    });
    const state = requireState(seeded.session.id);
    const matB = materialFromInput(
      nextId('material'),
      seeded.session.id,
      { title: '材料 B', text: 'B only block.' },
      stamp()
    );
    state.materials.push(matB);
    const callbacks: Array<{ onEnd?: () => void }> = [];
    mocks.readAloud.mockImplementation((_blocks: unknown, _start: number, cb: { onEnd?: () => void }) => {
      callbacks.push(cb);
      return { stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), playing: false } as unknown as ReadAloudController;
    });
    let resolveQuiz: ((quiz: EnglishCoachQuizState) => void) | null = null;
    mocks.generateEnglishCoachQuiz.mockImplementationOnce(
      () => new Promise<EnglishCoachQuizState>((resolve) => { resolveQuiz = resolve; })
    );
    mountView({ tab: 'listening' });
    await vi.waitFor(() => expect(document.querySelector('.listen-workbench')).not.toBeNull());
    click(button(document, '播放整段'));
    flushSync();
    callbacks[0]?.onEnd?.();
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('听完了，要做几道题检验一下吗'));
    click(button(document, '六级风格'));
    await vi.waitFor(() => expect(mocks.generateEnglishCoachQuiz).toHaveBeenCalledTimes(1));

    click(button(document, '换素材'));
    await vi.waitFor(() => expect(document.querySelector('.session-materials')).not.toBeNull());
    click(button(document.querySelector('.session-materials')!, '切回这一版'));
    await vi.waitFor(() => expect(mocks.setEnglishCoachMaterial).toHaveBeenCalledWith(seeded.session.id, matB.id));
    await vi.waitFor(() => expect(text()).toContain('材料 B'));

    expect(resolveQuiz).not.toBeNull();
    resolveQuiz!({
      id: 'quiz-late-a',
      materialId: seeded.material!.id,
      examStyle: 'cet6',
      delivery: 'one_by_one',
      currentIndex: 0,
      questions: [
        {
          id: 'q-late',
          index: 1,
          kind: 'choice',
          stem: 'LATE QUIZ FROM A MUST NOT APPEAR',
          options: ['A. x', 'B. y'],
          attempts: [],
          status: 'unanswered'
        }
      ],
      createdAt: 1,
      updatedAt: 1
    });
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 25));
    flushSync();
    expect(text()).not.toContain('LATE QUIZ FROM A MUST NOT APPEAR');
    expect(text()).toContain('材料 B');
    expect(state.tasks[0].materialId).toBe(matB.id);
  });

  it('shows pending_grade and retries once through retryEnglishCoachQuizGrade without inflating the score (A3)', async () => {
    const seeded = addSession({
      title: '重试练习',
      mode: 'listening',
      material: { title: 'Passage', text: 'The launch was postponed for a safety review.' }
    });
    const state = requireState(seeded.session.id);
    const baseQuiz: EnglishCoachQuizState = {
      id: 'quiz-p',
      materialId: seeded.material!.id,
      examStyle: 'free',
      delivery: 'one_by_one',
      currentIndex: 0,
      questions: [
        {
          id: 'q-open',
          index: 1,
          kind: 'open',
          stem: 'Why was the launch postponed?',
          attempts: [],
          status: 'unanswered'
        }
      ],
      createdAt: 1,
      updatedAt: 1
    };
    state.tasks[0].quiz = baseQuiz;
    const pendingQuiz = structuredClone(baseQuiz);
    pendingQuiz.gradedCount = 0;
    pendingQuiz.correctCount = 0;
    pendingQuiz.pendingGradeCount = 1;
    pendingQuiz.questions[0] = {
      ...pendingQuiz.questions[0],
      status: 'pending_grade',
      gradeStatus: 'pending_grade',
      gradeError: 'invalid_grade_payload',
      countedInScore: false,
      attempts: [
        {
          answer: 'a',
          correct: false,
          feedback: '判题结果暂不可用，本题保留为待判。',
          status: 'pending_grade',
          countedInScore: false,
          createdAt: 2
        }
      ]
    };
    const gradedQuiz = structuredClone(baseQuiz);
    gradedQuiz.gradedCount = 1;
    gradedQuiz.correctCount = 1;
    gradedQuiz.pendingGradeCount = 0;
    gradedQuiz.questions[0] = {
      ...gradedQuiz.questions[0],
      status: 'correct',
      gradeStatus: 'graded',
      countedInScore: true,
      revealed: true,
      explanation: '原文提到 safety review。',
      evidence: { blockIndex: 0, quote: 'The launch was postponed for a safety review.' },
      attempts: [
        {
          answer: 'a',
          correct: true,
          feedback: '回答正确。',
          status: 'graded',
          countedInScore: true,
          retried: true,
          createdAt: 3
        }
      ]
    };
    mocks.submitEnglishCoachQuizAnswer.mockImplementationOnce(async () => ({
      questionId: 'q-open',
      correct: false,
      status: 'pending_grade',
      countedInScore: false,
      retryable: true,
      feedback: '判题结果暂不可用，本题保留为待判。',
      quiz: pendingQuiz
    }));
    mocks.retryEnglishCoachQuizGrade.mockImplementationOnce(async () => ({
      questionId: 'q-open',
      correct: true,
      status: 'graded',
      countedInScore: true,
      retryable: false,
      feedback: '回答正确。',
      evidence: { blockIndex: 0, quote: 'The launch was postponed for a safety review.' },
      explanation: '原文提到 safety review。',
      quiz: gradedQuiz
    }));
    mountView({ tab: 'listening' });
    await vi.waitFor(() => expect(document.querySelector('.quiz-open-field textarea')).not.toBeNull());
    setTextarea(document.querySelector<HTMLTextAreaElement>('.quiz-open-field textarea')!, 'a');
    click(button(document, '提交答案'));
    await vi.waitFor(() => expect(mocks.submitEnglishCoachQuizAnswer).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(text()).toContain('待判'));
    expect(text()).toContain('判题结果暂不可用，本题保留为待判。');
    expect(text()).toContain('已判 0 / 1 · 答对 0 · 待判 1');
    expect(text()).not.toContain('回答正确');

    click(button(document, '重新判题'));
    await vi.waitFor(() => expect(mocks.retryEnglishCoachQuizGrade).toHaveBeenCalledTimes(1));
    const retryCall = mocks.retryEnglishCoachQuizGrade.mock.calls[0];
    expect(retryCall[0]).toBe(seeded.session.id);
    expect(retryCall[1]).toBe('q-open');
    expect(retryCall[2]).toEqual(
      expect.objectContaining({ expectedTaskId: seeded.activeTask!.id, expectedMaterialId: seeded.material!.id, expectedQuizId: 'quiz-p' })
    );
    await vi.waitFor(() => expect(text()).toContain('回答正确'));
    expect(text()).toContain('已判 1 / 1 · 答对 1');
    expect(text()).not.toContain('待判');
  });

  it('shows partial quiz success with a retry action instead of silently shortening (A4)', async () => {
    const seeded = addSession({
      title: '部分成功',
      mode: 'listening',
      material: { title: 'Passage', text: 'First line.\nThe launch was postponed for a safety review.' }
    });
    const callbacks: Array<{ onEnd?: () => void }> = [];
    mocks.readAloud.mockImplementation((_blocks: unknown, _start: number, cb: { onEnd?: () => void }) => {
      callbacks.push(cb);
      return { stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), playing: false } as unknown as ReadAloudController;
    });
    const partialQuiz: EnglishCoachQuizState = {
      id: 'quiz-partial',
      materialId: seeded.material!.id,
      examStyle: 'cet6',
      delivery: 'one_by_one',
      currentIndex: 0,
      requestedCount: 4,
      actualCount: 1,
      missingCount: 3,
      partial: true,
      rejectedQuestionCount: 3,
      warning: '请求 4 题，仅 1 题通过题型与原文证据校验（缺少 3 题，部分成功），可重试补齐。',
      questions: [
        {
          id: 'q-1',
          index: 1,
          kind: 'choice',
          stem: 'Why was the launch postponed?',
          options: ['A. Funding', 'B. Safety review', 'C. Market shift', 'D. Staff shortage'],
          attempts: [],
          status: 'unanswered'
        }
      ],
      createdAt: 1,
      updatedAt: 1
    };
    mocks.generateEnglishCoachQuiz.mockResolvedValueOnce(partialQuiz);
    mountView({ tab: 'listening' });
    await vi.waitFor(() => expect(document.querySelector('.listen-workbench')).not.toBeNull());
    click(button(document, '播放整段'));
    flushSync();
    callbacks[0]?.onEnd?.();
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('听完了，要做几道题检验一下吗'));
    click(button(document, '六级风格'));
    await vi.waitFor(() => expect(mocks.generateEnglishCoachQuiz).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(text()).toContain('请求 4 题，仅 1 题通过题型与原文证据校验'));
    expect(text()).toContain('Why was the launch postponed?');
    expect(button(document, '重新出题')).toBeTruthy();
    click(button(document, '重新出题'));
    await vi.waitFor(() => expect(mocks.generateEnglishCoachQuiz).toHaveBeenCalledTimes(2));
  });

  it('records the actual listened range, keeps it across a single-sentence replay, passes it to quiz/context, and clears on material switch (A5)', async () => {
    const seeded = addSession({
      title: '听力范围',
      mode: 'listening',
      material: {
        title: 'Long talk',
        text: 'PRIVATE FIRST goes here.\nSecond paragraph sentence one. Second paragraph sentence two.\nThird paragraph sentence.'
      }
    });
    const state = requireState(seeded.session.id);
    const matB = materialFromInput(
      nextId('material'),
      seeded.session.id,
      { title: '新素材', text: 'New first block.\nNew second block.' },
      stamp()
    );
    state.materials.push(matB);
    const callbacks: Array<{ onEnd?: () => void }> = [];
    mocks.readAloud.mockImplementation((_blocks: unknown, _start: number, cb: { onEnd?: () => void }) => {
      callbacks.push(cb);
      return { stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), playing: false } as unknown as ReadAloudController;
    });
    mocks.sendEnglishCoachMessage.mockImplementationOnce(async (sessionId: string, text: string) => {
      const base = await defaultSend(sessionId, text);
      return { ...base, playbackCommand: { action: 'play', startBlock: 1, endBlock: 2 }, effect: 'read' };
    });
    const quizA: EnglishCoachQuizState = {
      id: 'quiz-scope',
      materialId: seeded.material!.id,
      examStyle: 'cet6',
      delivery: 'one_by_one',
      currentIndex: 0,
      blockRange: { startBlock: 1, endBlock: 2 },
      requestedCount: 4,
      actualCount: 4,
      missingCount: 0,
      partial: false,
      questions: [
        {
          id: 'q-scope',
          index: 1,
          kind: 'choice',
          stem: 'Scope question?',
          options: ['A. one', 'B. two', 'C. three', 'D. four'],
          attempts: [],
          status: 'unanswered'
        }
      ],
      createdAt: 1,
      updatedAt: 1
    };
    mocks.generateEnglishCoachQuiz.mockImplementation(async (_sid: string, opts: unknown) => {
      const call = opts as { blockRange?: { startBlock: number; endBlock: number } };
      const quiz = structuredClone(quizA);
      if (call?.blockRange) quiz.blockRange = call.blockRange;
      state.tasks[0].quiz = quiz;
      return quiz;
    });
    mountView({ tab: 'listening' });
    await vi.waitFor(() => expect(document.querySelector('.listen-workbench')).not.toBeNull());
    const composer = () => document.querySelector<HTMLTextAreaElement>('.coach-composer-wrap textarea')!;
    const sendBtn = () => button(document.querySelector('.coach-composer-wrap')!, '发送');
    setTextarea(composer(), '只听最后两段');
    click(sendBtn());
    await vi.waitFor(() =>
      expect(mocks.recordEnglishCoachPlaybackRange).toHaveBeenCalledWith(
        seeded.session.id,
        expect.objectContaining({
          materialId: seeded.material!.id,
          startBlock: 1,
          endBlock: 2,
          isSentenceReplay: false
        })
      )
    );
    expect((mocks.readAloud.mock.calls[0] as unknown[])[0]).toEqual([
      { type: 'p', text: 'Second paragraph sentence one.' },
      { type: 'p', text: 'Second paragraph sentence two.' },
      { type: 'p', text: 'Third paragraph sentence.' }
    ]);
    callbacks[0]?.onEnd?.();
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('本次听力范围：第 2–3 段'));

    click(button(document, '显示文字对照'));
    const sentenceBtn = document.querySelector<HTMLButtonElement>('.listen-row[data-block-index="2"] .sentence-btn');
    expect(sentenceBtn).not.toBeNull();
    sentenceBtn!.click();
    flushSync();
    await vi.waitFor(() =>
      expect(mocks.recordEnglishCoachPlaybackRange).toHaveBeenCalledWith(
        seeded.session.id,
        expect.objectContaining({
          materialId: seeded.material!.id,
          startBlock: 2,
          endBlock: 2,
          sentenceIndex: 0,
          isSentenceReplay: true
        })
      )
    );
    expect(text()).toContain('本次听力范围：第 2–3 段');

    click(button(document, '六级风格'));
    await vi.waitFor(() =>
      expect(mocks.generateEnglishCoachQuiz).toHaveBeenCalledWith(
        seeded.session.id,
        expect.objectContaining({
          examStyle: 'cet6',
          blockRange: { startBlock: 1, endBlock: 2 },
          expectedTaskId: seeded.activeTask!.id,
          expectedMaterialId: seeded.material!.id
        })
      )
    );
    await vi.waitFor(() => expect(text()).toContain('Scope question?'));

    setTextarea(composer(), '解释一下第一题');
    click(sendBtn());
    await vi.waitFor(() => expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledTimes(2));
    const lastSend = mocks.sendEnglishCoachMessage.mock.calls.at(-1)!;
    expect(lastSend[2]).toEqual(
      expect.objectContaining({
        playback: expect.objectContaining({ range: { startBlock: 1, endBlock: 2 } })
      })
    );

    click(button(document, '换素材'));
    await vi.waitFor(() => expect(document.querySelector('.session-materials')).not.toBeNull());
    const switchButtons = [...document.querySelectorAll<HTMLButtonElement>('.session-materials button')];
    const switchB = switchButtons.find((node) => node.textContent?.includes('切回这一版'));
    expect(switchB).toBeTruthy();
    switchB!.click();
    await vi.waitFor(() => expect(mocks.setEnglishCoachMaterial).toHaveBeenCalledWith(seeded.session.id, matB.id));
    await vi.waitFor(() => expect(text()).toContain('新素材'));
    expect(text()).not.toContain('Scope question?');

    callbacks.length = 0;
    click(button(document, '播放整段'));
    flushSync();
    expect((mocks.readAloud.mock.calls.at(-1) as unknown[])[0]).toEqual([
      { type: 'p', text: 'New first block.' },
      { type: 'p', text: 'New second block.' }
    ]);
    callbacks[0]?.onEnd?.();
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('本次听力范围：第 1–2 段'));
    click(button(document, '四级风格'));
    await vi.waitFor(() => expect(mocks.generateEnglishCoachQuiz).toHaveBeenCalledTimes(2));
    const secondQuizCall = mocks.generateEnglishCoachQuiz.mock.calls[1];
    expect(secondQuizCall[1]).toEqual(
      expect.objectContaining({
        examStyle: 'cet4',
        blockRange: { startBlock: 0, endBlock: 1 },
        expectedMaterialId: matB.id
      })
    );
  });

  it('E-01 & A-06: keeps light vocabulary/example Q&A in focused chat view with live streaming instead of opening translation workbench', async () => {
    let finishTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      finishTurn = resolve;
    });
    mocks.sendEnglishCoachMessage.mockImplementationOnce(
      async (sessionId: string, prompt: string, ctx?: { onDelta?: (d: string, f: string) => void; signal?: AbortSignal }) => {
        expect(ctx?.signal).toBeInstanceOf(AbortSignal);
        expect(typeof ctx?.onDelta).toBe('function');
        ctx?.onDelta?.('例句：', '例句：You must persevere despite difficulties.');
        await gate;
        return defaultSend(sessionId, prompt);
      }
    );

    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home .composer-input')).not.toBeNull());
    const input = document.querySelector<HTMLTextAreaElement>('.coach-home .composer-input')!;
    setTextarea(input, '用 persevere 造一个四级难度例句，并给中文翻译');
    click(button(document.querySelector('.coach-home .composer')!, '发送'));

    // Immediately transitions to focused chat view and streams live text without mounting the translation workbench.
    await vi.waitFor(() => expect(document.querySelector('.workspace-grid.is-chat-only')).not.toBeNull());
    expect(document.querySelector('.work-panel')).toBeNull();
    await vi.waitFor(() => expect(text()).toContain('You must persevere despite difficulties.'));

    finishTurn();
    await vi.waitFor(() => expect(text()).toContain('收到：用 persevere 造一个四级难度例句，并给中文翻译'));
    // Still focused chat-only after plain Q&A completes.
    expect(document.querySelector('.work-panel')).toBeNull();

    // Clicking a mode pill expands the workbench on demand.
    const translatePill = [...document.querySelectorAll<HTMLButtonElement>('.mode-pill')].find((node) =>
      node.textContent?.includes('翻译')
    )!;
    click(translatePill);
    await vi.waitFor(() => expect(document.querySelector('.work-panel')).not.toBeNull());
  });

  it('D-06(english): stops forcing scroll to bottom when the user scrolls up during streaming', async () => {
    let emitChunk!: (chunk: string, full: string) => void;
    let finishTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      finishTurn = resolve;
    });
    mocks.sendEnglishCoachMessage.mockImplementationOnce(
      async (sessionId: string, prompt: string, ctx?: { onDelta?: (d: string, f: string) => void }) => {
        emitChunk = (d, f) => ctx?.onDelta?.(d, f);
        emitChunk('第一句。', '第一句。');
        await gate;
        return defaultSend(sessionId, prompt);
      }
    );

    const seeded = addSession({ title: '滚动测试', mode: 'translation' });
    mountView();
    await vi.waitFor(() => expect(text()).toContain('继续上次练习'));
    click(button(document.querySelector('.continue-card')!, '继续上次练习'));
    await vi.waitFor(() => expect(document.querySelector('.coach-feed')).not.toBeNull());

    const feed = document.querySelector<HTMLElement>('.coach-feed')!;
    let scrollTopVal = 400;
    Object.defineProperty(feed, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(feed, 'clientHeight', { configurable: true, get: () => 400 });
    Object.defineProperty(feed, 'scrollTop', {
      configurable: true,
      get: () => scrollTopVal,
      set: (v: number) => {
        scrollTopVal = v;
      }
    });

    const composer = document.querySelector<HTMLTextAreaElement>('.coach-panel .composer-input')!;
    setTextarea(composer, '写一段长解析');
    click(button(document.querySelector('.coach-panel .composer')!, '发送'));
    await vi.waitFor(() => expect(text()).toContain('第一句。'));

    // User scrolls upward away from the bottom.
    scrollTopVal = 120;
    feed.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    feed.dispatchEvent(new Event('scroll', { bubbles: true }));
    flushSync();

    // New streaming chunk arrives; feed must NOT jump back to bottom.
    emitChunk('第二句。', '第一句。第二句。');
    flushSync();
    await new Promise((r) => setTimeout(r, 30));
    expect(scrollTopVal).toBe(120);
    expect(document.querySelector('.feed-jump-btn')).not.toBeNull();

    // Clicking 回到底部 re-engages stickToBottom and jumps to bottom.
    click(document.querySelector('.feed-jump-btn')!);
    expect(scrollTopVal).toBe(1000);

    finishTurn();
    await vi.waitFor(() => expect(text()).toContain(`收到：写一段长解析`));
    expect(seeded.session.id).toBeTruthy();
  });

  it('普通进入英语练在异步加载帧保留 .english-home，避免新版皮肤闪切抖动', async () => {
    let resolveHome!: (value: EnglishCoachHomeState) => void;
    mocks.getEnglishCoachHome.mockImplementationOnce(
      () => new Promise<EnglishCoachHomeState>((resolve) => {
        resolveHome = resolve;
      })
    );

    mountView();
    const loadingPage = document.querySelector('.english-coach-page');
    expect(loadingPage).not.toBeNull();
    expect(loadingPage?.classList.contains('english-home')).toBe(true);
    expect(document.querySelector('.coach-loading')).not.toBeNull();

    resolveHome(homeState());
    await vi.waitFor(() => expect(text()).toContain('今天，想怎么练英语？'));
    expect(document.querySelector('.english-home')).not.toBeNull();
  });
});

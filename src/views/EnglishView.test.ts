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
  releasePronunciation: vi.fn()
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
  role: 'english-reading',
  readability: 'ok'
};

interface SessionState {
  session: EnglishCoachSession;
  tasks: EnglishCoachTask[];
  materials: EnglishCoachMaterial[];
  drafts: Map<EnglishCoachMode, EnglishCoachDraft>;
  messages: EnglishCoachMessage[];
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
  mocks.readAloud.mockImplementation(() => {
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetAllMocks();
  store.sessions.clear();
  store.seq = 0;
  readControllers = [];
  sessionStorage.clear();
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
    expect(mocks.readAloud).not.toHaveBeenCalled();

    click(button(document, '练一段翻译'));
    const homeInput = document.querySelector<HTMLTextAreaElement>('.coach-home .composer-input')!;
    expect(homeInput.value).toBe('练一段翻译');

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
    expect(mocks.readAloud).not.toHaveBeenCalled();
  });

  it('sends the home input with an inferred mode and warns when a read effect has no material', async () => {
    mocks.sendEnglishCoachMessage.mockImplementationOnce(async (sessionId: string, value: string) => {
      const base = await defaultSend(sessionId, value);
      return { ...base, effect: 'read' };
    });
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home .composer-input')).not.toBeNull());

    const input = document.querySelector<HTMLTextAreaElement>('.coach-home .composer-input')!;
    setTextarea(input, '写一篇作文');
    click(button(document.querySelector('.coach-home .composer')!, '发送'));

    await vi.waitFor(() => expect(mocks.createEnglishCoachSession).toHaveBeenCalledWith({ mode: 'writing' }));
    await vi.waitFor(() => expect(mocks.sendEnglishCoachMessage).toHaveBeenCalled());
    expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(expect.stringMatching(/^session-/), '写一篇作文');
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
        expect.objectContaining({ content: 'Debounced draft', cursor: 8 })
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
        expect.objectContaining({ content: 'Leave flush draft', cursor: 5 })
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
      expect(mocks.sendEnglishCoachMessage).toHaveBeenCalledWith(seeded.session.id, '读一下这段')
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

  it('starts from an English-reading article or from pasted text material', async () => {
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.coach-home')).not.toBeNull());

    click(button(document, '@ 英语读'));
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
});

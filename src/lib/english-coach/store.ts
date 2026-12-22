import { getArticle } from '../articles';
import { db } from '../db';
import { englishCoachChanged as changed } from '../events';
import { internalPrefix } from '../storage/api';
import type {
  Block,
  EnglishCoachAsyncIdentity,
  EnglishCoachDraft,
  EnglishCoachDraftOptions,
  EnglishCoachDraftQuery,
  EnglishCoachHomeState,
  EnglishCoachMaterial,
  EnglishCoachMaterialSource,
  EnglishCoachMessage,
  EnglishCoachMode,
  EnglishCoachPendingAction,
  EnglishCoachPreferences,
  EnglishCoachSession,
  EnglishCoachSessionDetail,
  EnglishCoachTask,
  EnglishCoachTaskConfigPatch,
  NewEnglishCoachMaterialInput,
  RecordEnglishCoachPlaybackRangeInput,
  SwitchEnglishCoachModeOptions
} from '../types';
import {
  cleanBlocks,
  DEFAULT_SESSION_TITLE,
  MATERIAL_SOURCES,
  materialTitleFromBlocks,
  MODE_SET,
  nextStamp,
  normalizeLevel,
  requireMode,
  textBlocks
} from './shared';

/** Build an isolated draft primary key scoped by session, mode and material. */
export function draftStorageKey(
  sessionId: string,
  mode: EnglishCoachMode,
  materialId: string | null | undefined
): string {
  return materialId ? `${sessionId}:${mode}:m:${materialId}` : `${sessionId}:${mode}:none`;
}

/** Legacy v1 draft key before per-material isolation. Never silently overwritten. */
export function legacyDraftStorageKey(sessionId: string, mode: EnglishCoachMode): string {
  return `${sessionId}:${mode}`;
}

function isLegacyDraftRow(draft: EnglishCoachDraft): boolean {
  return draft.id === legacyDraftStorageKey(draft.sessionId, draft.mode) && draft.materialId === undefined;
}

/**
 * Determine whether a legacy draft (no `materialId` field) unambiguously belongs to a single
 * material in this session, or must remain unassigned for explicit user selection (C06).
 */
function canUnambiguouslyFallbackLegacyDraft(
  legacyDraft: EnglishCoachDraft,
  mode: EnglishCoachMode,
  targetMaterialId: string | null,
  tasks: EnglishCoachTask[],
  materials: EnglishCoachMaterial[],
  isolatedDrafts: EnglishCoachDraft[]
): boolean {
  if (legacyDraft.materialId !== undefined) {
    return legacyDraft.materialId === targetMaterialId;
  }
  const modeTasks = tasks.filter((task) => task.mode === mode);
  const materialIdsForMode = new Set(modeTasks.map((task) => task.materialId ?? null));
  const distinctMaterials = new Set(materials.map((m) => m.id));
  // If another material in the same mode already has an isolated draft, or multiple materials exist
  // for this mode, ownership is ambiguous and must be surfaced in `unassignedDrafts`.
  if (isolatedDrafts.some((d) => d.mode === mode)) return false;
  if (materialIdsForMode.size > 1) return false;
  if (distinctMaterials.size > 1 && materialIdsForMode.size === 0) return false;
  if (distinctMaterials.size > 1 && targetMaterialId !== null) {
    const onlyModeMaterial = [...materialIdsForMode][0];
    return onlyModeMaterial === targetMaterialId && modeTasks.length <= 1;
  }
  if (materialIdsForMode.size === 1) {
    return [...materialIdsForMode][0] === targetMaterialId;
  }
  return materials.length <= 1 && (materials[0]?.id ?? null) === targetMaterialId;
}

type MaterialFields = Omit<EnglishCoachMaterial, 'id' | 'sessionId' | 'createdAt'>;

function materialFields(input: NewEnglishCoachMaterialInput): MaterialFields {
  const fromBlocks = cleanBlocks(input.blocks);
  const blocks = fromBlocks.length ? fromBlocks : textBlocks(input.text);
  if (!blocks.length) throw new Error('材料内容不能为空');
  const sourceType: EnglishCoachMaterialSource =
    typeof input.sourceType === 'string' && MATERIAL_SOURCES.has(input.sourceType)
      ? input.sourceType
      : 'text';
  const sourceTitle = typeof input.sourceTitle === 'string' && input.sourceTitle.trim() ? input.sourceTitle.trim() : undefined;
  const title = (typeof input.title === 'string' && input.title.trim())
    || sourceTitle
    || materialTitleFromBlocks(blocks);
  const sourceId = typeof input.sourceId === 'string' && input.sourceId ? input.sourceId : undefined;
  const selection = typeof input.selection === 'string' && input.selection.trim() ? input.selection.trim() : undefined;
  const sourceBlockIndex = typeof input.sourceBlockIndex === 'number'
    && Number.isSafeInteger(input.sourceBlockIndex) && input.sourceBlockIndex >= 0
    ? input.sourceBlockIndex
    : undefined;
  const language = input.language === 'en' || input.language === 'zh' || input.language === 'bilingual'
    ? input.language
    : undefined;
  const genre = typeof input.genre === 'string' && input.genre.trim() ? input.genre.trim() : undefined;
  const level = normalizeLevel(input.level);
  const lengthHint = input.lengthHint === 'short' || input.lengthHint === 'medium' || input.lengthHint === 'long'
    ? input.lengthHint
    : undefined;
  const parentMaterialId = typeof input.parentMaterialId === 'string' && input.parentMaterialId
    ? input.parentMaterialId
    : undefined;
  const versionLabel = typeof input.versionLabel === 'string' && input.versionLabel.trim()
    ? input.versionLabel.trim()
    : undefined;
  const speakers = Array.isArray(input.speakers)
    ? input.speakers.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : undefined;
  const truncated = input.truncated === true ? true : undefined;
  const range = input.range
    && Number.isSafeInteger(input.range.startBlock)
    && Number.isSafeInteger(input.range.endBlock)
    && input.range.startBlock >= 0
    && input.range.endBlock >= input.range.startBlock
    ? { startBlock: input.range.startBlock, endBlock: input.range.endBlock }
    : undefined;

  return {
    title,
    sourceType,
    ...(sourceId ? { sourceId } : {}),
    ...(sourceTitle ? { sourceTitle } : {}),
    ...(sourceBlockIndex !== undefined ? { sourceBlockIndex } : {}),
    ...(selection ? { selection } : {}),
    ...(language ? { language } : {}),
    ...(genre ? { genre } : {}),
    ...(level ? { level } : {}),
    ...(lengthHint ? { lengthHint } : {}),
    ...(parentMaterialId ? { parentMaterialId } : {}),
    ...(versionLabel ? { versionLabel } : {}),
    ...(speakers && speakers.length ? { speakers } : {}),
    ...(truncated ? { truncated } : {}),
    ...(range ? { range } : {}),
    blocks
  };
}

function sortSessions(sessions: EnglishCoachSession[]): EnglishCoachSession[] {
  return sessions.sort((a, b) =>
    b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));
}

function sortTasks(taskRows: EnglishCoachTask[]): EnglishCoachTask[] {
  return taskRows
    .filter((task) => task.status !== 'done')
    .sort((a, b) =>
      (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1)
      || b.updatedAt - a.updatedAt
      || b.createdAt - a.createdAt
      || a.id.localeCompare(b.id));
}

function resolveDraftFromRows(
  allDrafts: EnglishCoachDraft[],
  sessionId: string,
  mode: EnglishCoachMode,
  materialId: string | null,
  tasks: EnglishCoachTask[],
  materials: EnglishCoachMaterial[]
): { draft: EnglishCoachDraft | null; unassignedDrafts: EnglishCoachDraft[] } {
  const isolatedKey = draftStorageKey(sessionId, mode, materialId);
  const isolated = allDrafts.find((d) => d.id === isolatedKey) ?? null;
  const legacyRows = allDrafts.filter((d) => isLegacyDraftRow(d));
  const isolatedDrafts = allDrafts.filter((d) => !isLegacyDraftRow(d));
  const unassignedDrafts: EnglishCoachDraft[] = [];

  let matched: EnglishCoachDraft | null = isolated;
  for (const legacyRow of legacyRows) {
    const canFallback = canUnambiguouslyFallbackLegacyDraft(
      legacyRow,
      legacyRow.mode,
      legacyRow.mode === mode ? materialId : null,
      tasks,
      materials,
      isolatedDrafts
    );
    if (legacyRow.mode === mode && !matched && canFallback) {
      matched = legacyRow;
    } else if (!canFallback) {
      unassignedDrafts.push({ ...legacyRow, legacy: true });
    }
  }

  return { draft: matched, unassignedDrafts };
}

// A scoped quiz must be attributable to an authorized slice, including every evidence quote.
function quizFitsTask(task: EnglishCoachTask): boolean {
  const { quiz, playbackScope: scope, materialId } = task;
  if (!quiz) return true;
  if (quiz.materialId !== materialId) return false;
  if (!scope || scope.materialId !== materialId) return true;
  const range = quiz.blockRange;
  return !!range && range.startBlock >= scope.startBlock && range.endBlock <= scope.endBlock
    && range.startBlock <= range.endBlock
    && quiz.questions.every(({ evidence }) => !evidence ||
      (evidence.blockIndex >= range.startBlock && evidence.blockIndex <= range.endBlock));
}

export async function loadDetail(session: EnglishCoachSession): Promise<EnglishCoachSessionDetail> {
  const [taskRows, materialRows, draftRows, messageRows] = await Promise.all([
    db.englishCoachTasks.where('sessionId').equals(session.id).toArray(),
    db.englishCoachMaterials.where('sessionId').equals(session.id).toArray(),
    db.englishCoachDrafts.where('sessionId').equals(session.id).toArray(),
    db.englishCoachMessages.where('sessionId').equals(session.id).toArray()
  ]);
  const tasks = sortTasks(taskRows);
  // Also guard legacy rows written before scope checks existed.
  for (const task of tasks) if (!quizFitsTask(task)) delete task.quiz;
  const activeTask = tasks.find((task) => task.id === session.activeTaskId && task.status === 'active')
    ?? tasks.find((task) => task.status === 'active')
    ?? null;
  const materials = materialRows.slice().sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const material = activeTask?.materialId
    ? materials.find((row) => row.id === activeTask.materialId) ?? null
    : null;
  const drafts = draftRows.slice().sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  const { draft, unassignedDrafts } = activeTask
    ? resolveDraftFromRows(drafts, session.id, activeTask.mode, activeTask.materialId ?? null, tasks, materials)
    : {
        draft: null,
        unassignedDrafts: drafts.filter((d) => isLegacyDraftRow(d)).map((d) => ({ ...d, legacy: true }))
      };
  const messages = messageRows.slice().sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return {
    session,
    tasks,
    activeTask,
    material,
    materials,
    draft,
    drafts,
    ...(unassignedDrafts.length ? { unassignedDrafts } : {}),
    messages
  };
}

export async function getEnglishCoachSession(id: string): Promise<EnglishCoachSessionDetail | null> {
  const session = await db.englishCoachSessions.get(id);
  return session ? loadDetail(session) : null;
}

export async function listEnglishCoachSessions(limit?: number): Promise<EnglishCoachSession[]> {
  const rows = sortSessions(await db.englishCoachSessions.toArray());
  if (limit === undefined) return rows;
  const count = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  return rows.slice(0, count);
}

export async function getLastEnglishCoachSession(): Promise<EnglishCoachSessionDetail | null> {
  const sessions = sortSessions(await db.englishCoachSessions.toArray());
  for (const session of sessions) {
    const tasks = await db.englishCoachTasks.where('sessionId').equals(session.id).toArray();
    if (tasks.some((task) => task.status === 'active' || task.status === 'paused')) return loadDetail(session);
  }
  return null;
}

export async function getEnglishCoachHome(): Promise<EnglishCoachHomeState> {
  const recent = (await listEnglishCoachSessions()).slice(0, 20);
  const lastSession = await getLastEnglishCoachSession();
  return { recent, lastSession };
}

export function getEnglishCoachAsyncIdentity(detail: EnglishCoachSessionDetail): EnglishCoachAsyncIdentity {
  return {
    sessionId: detail.session.id,
    taskId: detail.activeTask?.id ?? null,
    materialId: detail.material?.id ?? null,
    materialVersion: detail.material ? (detail.material.version ?? 1) : null,
    taskStateVersion: detail.activeTask ? (detail.activeTask.stateVersion ?? 1) : null,
    quizId: detail.activeTask?.quiz?.id ?? null
  };
}

export interface ExpectedCoachIdentity {
  sessionId: string;
  taskId: string;
  materialId: string | null;
  materialVersion?: number;
  quizId?: string;
}

/**
 * Re-reads session, active task, and material inside an open rw Dexie transaction
 * to guarantee late or concurrent async results never overwrite a switched/deleted state (A2).
 */
export async function verifyLiveCoachIdentityInTx(
  expected: ExpectedCoachIdentity
): Promise<
  | { ok: true; session: EnglishCoachSession; task: EnglishCoachTask; material: EnglishCoachMaterial | null }
  | { ok: false; reason: 'missing_session' | 'task_changed' | 'material_changed' | 'quiz_changed' }
> {
  const session = await db.englishCoachSessions.get(expected.sessionId);
  if (!session) return { ok: false, reason: 'missing_session' };
  const task = await db.englishCoachTasks.get(expected.taskId);
  if (!task || task.sessionId !== expected.sessionId || task.status !== 'active' || session.activeTaskId !== task.id) {
    return { ok: false, reason: 'task_changed' };
  }
  const liveMatId = task.materialId ?? null;
  if (liveMatId !== (expected.materialId ?? null)) {
    return { ok: false, reason: 'material_changed' };
  }
  let material: EnglishCoachMaterial | null = null;
  if (liveMatId !== null) {
    const row = await db.englishCoachMaterials.get(liveMatId);
    if (!row || row.sessionId !== expected.sessionId) {
      return { ok: false, reason: 'material_changed' };
    }
    if (expected.materialVersion !== undefined && (row.version ?? 1) !== expected.materialVersion) {
      return { ok: false, reason: 'material_changed' };
    }
    material = row;
  }
  if (expected.quizId !== undefined && (task.quiz?.id !== expected.quizId || !quizFitsTask(task))) {
    return { ok: false, reason: 'quiz_changed' };
  }
  return { ok: true, session, task, material };
}

function clearPlaybackScopeIfMaterialChanged(
  task: EnglishCoachTask,
  nextMaterialId: string | null | undefined
): EnglishCoachTask {
  const targetId = nextMaterialId ?? null;
  if (task.playbackScope && task.playbackScope.materialId !== targetId) {
    const { playbackScope: _dropScope, focusRange: _dropRange, ...rest } = task;
    return rest;
  }
  return task;
}

export async function recordEnglishCoachPlaybackRange(
  sessionId: string,
  input: RecordEnglishCoachPlaybackRangeInput
): Promise<EnglishCoachSessionDetail> {
  let mutated = false;
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachTasks, db.englishCoachMaterials], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const tasks = await db.englishCoachTasks.where('sessionId').equals(sessionId).toArray();
    const target = (input.taskId ? tasks.find((t) => t.id === input.taskId) : undefined)
      ?? (session.activeTaskId ? tasks.find((t) => t.id === session.activeTaskId) : undefined)
      ?? tasks.find((t) => t.status === 'active');
    if (!target || target.status === 'done') throw new Error('当前没有可记录播放范围的任务');
    const mat = await db.englishCoachMaterials.get(input.materialId);
    if (!mat || mat.sessionId !== sessionId) throw new Error('材料不属于当前会话，无法记录播放范围');
    if (target.materialId && target.materialId !== mat.id) {
      throw new Error('播放范围对应的材料与当前任务不一致');
    }
    const maxIdx = Math.max(0, (mat.blocks?.length ?? 1) - 1);
    if (!Number.isSafeInteger(input.startBlock) || !Number.isSafeInteger(input.endBlock)
      || input.startBlock < 0 || input.endBlock < input.startBlock || input.endBlock > maxIdx) {
      throw new Error('播放范围无效');
    }
    const startBlock = input.startBlock;
    const endBlock = input.endBlock;
    const sentenceIndex = typeof input.sentenceIndex === 'number' && Number.isFinite(input.sentenceIndex) && input.sentenceIndex >= 0
      ? Math.trunc(input.sentenceIndex)
      : undefined;
    const now = nextStamp(session.updatedAt, target.updatedAt);

    const existingSameMat = target.playbackScope?.materialId === mat.id ? target.playbackScope : undefined;
    // Commands are not proof of new playback. Never replace a user's range with a model selection.
    if (existingSameMat && input.source === 'command' && !input.isSentenceReplay) return;
    if (existingSameMat && input.isSentenceReplay &&
      (startBlock < existingSameMat.startBlock || endBlock > existingSameMat.endBlock)) return;
    const nextScope = input.isSentenceReplay && existingSameMat
      ? {
          ...existingSameMat,
          replayBlockIndex: startBlock,
          ...(sentenceIndex !== undefined ? { replaySentenceIndex: sentenceIndex } : {}),
          updatedAt: now
        }
      : {
          materialId: mat.id,
          startBlock,
          endBlock,
          ...(sentenceIndex !== undefined ? { replayBlockIndex: startBlock, replaySentenceIndex: sentenceIndex } : {}),
          source: input.source ?? 'played',
          updatedAt: now
        };

    const nextTask: EnglishCoachTask = {
      ...target,
      playbackScope: nextScope,
      focusRange: input.isSentenceReplay && existingSameMat
        ? target.focusRange
        : { startBlock: nextScope.startBlock, endBlock: nextScope.endBlock },
      stateVersion: (target.stateVersion ?? 1) + 1,
      updatedAt: now
    };
    if (!existingSameMat || !quizFitsTask(nextTask)) delete nextTask.quiz;
    await db.englishCoachTasks.put(nextTask);
    await db.englishCoachSessions.put({ ...session, updatedAt: now });
    mutated = true;
  });
  if (mutated) changed.emit();
  return (await getEnglishCoachSession(sessionId))!;
}

const HANDLED_PROPOSAL_PREFIX = `${internalPrefix}coach-proposal-handled:`;
const MAX_HANDLED_PROPOSALS = 100;

export async function isProposalHandledInTx(sessionId: string, proposalId: string): Promise<boolean> {
  const row = await db.metadata.get(`${HANDLED_PROPOSAL_PREFIX}${sessionId}`);
  if (!row?.value) return false;
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) && parsed.includes(proposalId);
  } catch {
    return false;
  }
}

export async function markProposalHandledInTx(sessionId: string, proposalId: string): Promise<void> {
  const key = `${HANDLED_PROPOSAL_PREFIX}${sessionId}`;
  const row = await db.metadata.get(key);
  let list: string[] = [];
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed)) list = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      list = [];
    }
  }
  if (!list.includes(proposalId)) list.push(proposalId);
  await db.metadata.put({ key, value: JSON.stringify(list.slice(-MAX_HANDLED_PROPOSALS)) });
}

export async function createEnglishCoachSession(input: {
  title?: string;
  mode?: EnglishCoachMode;
  material?: NewEnglishCoachMaterialInput;
} = {}): Promise<EnglishCoachSessionDetail> {
  const mode = input.mode === undefined ? 'translation' : requireMode(input.mode);
  const title = typeof input.title === 'string' && input.title.trim() ? input.title.trim() : DEFAULT_SESSION_TITLE;
  const materialData = input.material ? materialFields(input.material) : null;
  const sessionId = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  const materialId = materialData ? crypto.randomUUID() : null;

  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachMaterials, db.englishCoachTasks], async () => {
    const latest = await db.englishCoachSessions.orderBy('updatedAt').reverse().limit(1).first();
    const now = nextStamp(latest?.updatedAt ?? 0);
    if (materialData && materialId) {
      const material: EnglishCoachMaterial = { id: materialId, sessionId, ...materialData, version: 1, createdAt: now };
      await db.englishCoachMaterials.put(material);
    }
    const session: EnglishCoachSession = {
      id: sessionId,
      title,
      mode,
      activeTaskId: taskId,
      turnSeq: 0,
      createdAt: now,
      updatedAt: now
    };
    const task: EnglishCoachTask = {
      id: taskId,
      sessionId,
      mode,
      status: 'active',
      materialId,
      stateVersion: 1,
      ...(materialData?.level ? { level: materialData.level } : {}),
      createdAt: now,
      updatedAt: now
    };
    await db.englishCoachSessions.put(session);
    await db.englishCoachTasks.put(task);
  });
  changed.emit();
  return (await getEnglishCoachSession(sessionId))!;
}

export async function createEnglishCoachMaterial(
  sessionId: string,
  input: NewEnglishCoachMaterialInput
): Promise<EnglishCoachMaterial> {
  const fields = materialFields(input ?? {});
  const material: EnglishCoachMaterial = {
    id: crypto.randomUUID(),
    sessionId,
    ...fields,
    version: 1,
    createdAt: Date.now()
  };
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachMaterials], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const now = nextStamp(session.updatedAt);
    material.createdAt = now;
    await db.englishCoachMaterials.put(material);
    await db.englishCoachSessions.put({ ...session, updatedAt: now });
  });
  changed.emit();
  return material;
}

export async function createEnglishCoachMaterialFromArticle(
  sessionId: string,
  articleId: string,
  opts: { title?: string; blockIndex?: number; start?: number; end?: number; selection?: string } = {}
): Promise<EnglishCoachMaterial> {
  const article = await getArticle(articleId);
  if (!article) throw new Error('找不到这篇文章，可能已被删除');
  const articleBlocks = Array.isArray(article.blocks) ? article.blocks : [];
  const selectionText = typeof opts.selection === 'string' ? opts.selection.trim() : '';
  const validIndex = typeof opts.blockIndex === 'number'
    && Number.isSafeInteger(opts.blockIndex) && opts.blockIndex >= 0 && opts.blockIndex < articleBlocks.length
    ? opts.blockIndex
    : undefined;
  let blocks: Block[];
  let sourceBlockIndex = validIndex;
  let selection: string | undefined;
  let titleSuffix = '';

  if (selectionText) {
    blocks = [{ type: 'p', text: selectionText }];
    selection = selectionText;
    if (validIndex !== undefined) titleSuffix = ` · 第 ${validIndex + 1} 段`;
  } else if (validIndex !== undefined) {
    const block = articleBlocks[validIndex];
    let text = block.text;
    if (typeof opts.start === 'number' && Number.isFinite(opts.start)
      && typeof opts.end === 'number' && Number.isFinite(opts.end)) {
      const start = Math.max(0, Math.trunc(opts.start));
      const end = Math.min(block.text.length, Math.trunc(opts.end));
      if (end > start) {
        const slice = block.text.slice(start, end);
        if (slice.trim()) {
          text = slice;
          selection = slice.trim();
        }
      }
    }
    blocks = [{ type: block.type, text }];
    titleSuffix = ` · 第 ${validIndex + 1} 段`;
  } else {
    const nonPre = articleBlocks.filter((block) => block.type !== 'pre' && block.text.trim());
    const chosen = nonPre.length ? nonPre : articleBlocks.filter((block) => block.text.trim());
    if (!chosen.length) throw new Error('文章没有可用文本');
    blocks = chosen.map((block) => ({ type: block.type, text: block.text }));
    sourceBlockIndex = undefined;
  }

  const baseTitle = (article.title ?? '').trim() || '未命名材料';
  const title = typeof opts.title === 'string' && opts.title.trim() ? opts.title.trim() : `${baseTitle}${titleSuffix}`;
  return createEnglishCoachMaterial(sessionId, {
    title,
    blocks,
    sourceType: 'reading',
    sourceId: articleId,
    sourceTitle: article.title,
    ...(sourceBlockIndex !== undefined ? { sourceBlockIndex } : {}),
    ...(selection ? { selection } : {})
  });
}

export async function setEnglishCoachMaterial(
  sessionId: string,
  materialId: string
): Promise<EnglishCoachSessionDetail> {
  const id = String(materialId ?? '').trim();
  let mutated = false;
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachMaterials, db.englishCoachTasks, db.englishCoachDrafts], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const material = await db.englishCoachMaterials.get(id);
    if (!material || material.sessionId !== sessionId) throw new Error('找不到该材料，或材料不属于当前会话');
    const tasks = await db.englishCoachTasks.where('sessionId').equals(sessionId).toArray();
    const now = nextStamp(session.updatedAt, ...tasks.map((task) => task.updatedAt));
    let active = (session.activeTaskId ? tasks.find((task) => task.id === session.activeTaskId) : undefined)
      ?? tasks.find((task) => task.status === 'active');
    if (!active || active.status !== 'active') active = undefined;

    if (!active) {
      const paused = tasks
        .filter((task) => task.status === 'paused' && task.mode === session.mode && task.materialId === id)
        .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id))[0];
      if (paused) {
        active = { ...paused, status: 'active', updatedAt: now };
      } else {
        active = {
          id: crypto.randomUUID(),
          sessionId,
          mode: session.mode,
          status: 'active',
          materialId: id,
          ...(material.level ? { level: material.level } : {}),
          createdAt: now,
          updatedAt: now
        };
      }
    } else if (active.materialId && active.materialId !== id) {
      // Protect existing draft-bearing task when switching to a different material in the same mode (C06).
      const prevDraftKey = draftStorageKey(sessionId, active.mode, active.materialId);
      const prevDraft = await db.englishCoachDrafts.get(prevDraftKey);
      const hasDraftContent = Boolean(prevDraft && prevDraft.content.trim().length > 0);
      if (hasDraftContent || active.quiz || active.lastPronunciation) {
        await db.englishCoachTasks.put({ ...active, status: 'paused', updatedAt: now });
        const resumeMatch = tasks
          .filter((task) => task.status === 'paused' && task.mode === active!.mode && task.materialId === id)
          .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id))[0];
        if (resumeMatch) {
          active = { ...resumeMatch, status: 'active', updatedAt: now };
        } else {
          active = {
            id: crypto.randomUUID(),
            sessionId,
            mode: active.mode,
            status: 'active',
            materialId: id,
            ...(material.level ? { level: material.level } : active.level ? { level: active.level } : {}),
            createdAt: now,
            updatedAt: now
          };
        }
      } else {
        active = {
          ...clearPlaybackScopeIfMaterialChanged(active, id),
          materialId: id,
          stateVersion: (active.stateVersion ?? 1) + 1,
          ...(material.level ? { level: material.level } : {}),
          updatedAt: now
        };
      }
    } else {
      active = {
        ...clearPlaybackScopeIfMaterialChanged(active, id),
        materialId: id,
        stateVersion: (active.stateVersion ?? 1) + 1,
        ...(material.level ? { level: material.level } : {}),
        updatedAt: now
      };
    }

    await db.englishCoachTasks.put(active);
    await db.englishCoachSessions.put({ ...session, activeTaskId: active.id, updatedAt: now });
    mutated = true;
  });
  if (mutated) changed.emit();
  return (await getEnglishCoachSession(sessionId))!;
}

export async function switchEnglishCoachMode(
  sessionId: string,
  mode: EnglishCoachMode,
  opts: SwitchEnglishCoachModeOptions = {}
): Promise<EnglishCoachSessionDetail> {
  const targetMode = requireMode(mode);
  const materialIdOpt = typeof opts.materialId === 'string' && opts.materialId.trim() ? opts.materialId.trim() : undefined;
  const taskIdOpt = typeof opts.taskId === 'string' && opts.taskId.trim() ? opts.taskId.trim() : undefined;
  const strategy = opts.strategy ?? 'carry';
  let mutated = false;

  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachTasks, db.englishCoachMaterials], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    if (materialIdOpt) {
      const material = await db.englishCoachMaterials.get(materialIdOpt);
      if (!material || material.sessionId !== sessionId) throw new Error('找不到该材料，或材料不属于当前会话');
    }
    const allTasks = await db.englishCoachTasks.where('sessionId').equals(sessionId).toArray();
    if (taskIdOpt) {
      const specific = allTasks.find((task) => task.id === taskIdOpt && task.status !== 'done');
      if (!specific) throw new Error('找不到可恢复的练习任务');
    }
    const now = nextStamp(session.updatedAt, ...allTasks.map((task) => task.updatedAt));
    const active = (session.activeTaskId ? allTasks.find((task) => task.id === session.activeTaskId) : undefined)
      ?? allTasks.find((task) => task.status === 'active');
    const currentActive = active && active.status === 'active' ? active : undefined;

    if (taskIdOpt && currentActive?.id === taskIdOpt) return;
    if (!taskIdOpt && currentActive && currentActive.mode === targetMode && !materialIdOpt) return;

    let pausedCurrent: EnglishCoachTask | undefined;
    if (currentActive) {
      pausedCurrent = { ...currentActive, status: 'paused', updatedAt: now };
      await db.englishCoachTasks.put(pausedCurrent);
    }

    const updatedTasks = allTasks.map((task) => (task.id === pausedCurrent?.id ? pausedCurrent! : task));
    const paused = updatedTasks
      .filter((task) => task.status === 'paused' && task.mode === targetMode)
      .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));

    let nextActive: EnglishCoachTask;
    if (taskIdOpt) {
      const targetTask = updatedTasks.find((task) => task.id === taskIdOpt && task.status !== 'done')!;
      nextActive = { ...targetTask, status: 'active', updatedAt: now };
    } else if (materialIdOpt) {
      // Explicit "use material B for mode X": resume paused task with material B or create a new task
      // without overwriting any existing paused task bound to material A (C06).
      const match = paused.find((task) => task.materialId === materialIdOpt);
      if (match) {
        nextActive = { ...match, status: 'active', updatedAt: now };
      } else {
        const mat = await db.englishCoachMaterials.get(materialIdOpt);
        nextActive = {
          id: crypto.randomUUID(),
          sessionId,
          mode: targetMode,
          status: 'active',
          materialId: materialIdOpt,
          ...(mat?.level ? { level: mat.level } : {}),
          createdAt: now,
          updatedAt: now
        };
      }
    } else if (strategy === 'resume' && paused.length > 0) {
      // Explicit resume ("回到刚才"): strictly preserve the paused task's own materialId (C05)!
      nextActive = { ...paused[0], status: 'active', updatedAt: now };
    } else {
      // Carry current material (when present) into target mode without clobbering paused tasks for other materials.
      const carryMaterialId = currentActive?.materialId ?? null;
      if (carryMaterialId !== null) {
        const sameMaterialPaused = paused.find((task) => task.materialId === carryMaterialId);
        if (sameMaterialPaused) {
          nextActive = { ...sameMaterialPaused, status: 'active', updatedAt: now };
        } else {
          // Allow empty-material paused task only when there's a single task in targetMode with no material yet.
          const emptyPaused = paused.find((task) => task.materialId === null);
          if (emptyPaused && paused.length === 1) {
            nextActive = {
              ...clearPlaybackScopeIfMaterialChanged(emptyPaused, carryMaterialId),
              status: 'active',
              materialId: carryMaterialId,
              stateVersion: (emptyPaused.stateVersion ?? 1) + 1,
              updatedAt: now
            };
          } else {
            nextActive = {
              id: crypto.randomUUID(),
              sessionId,
              mode: targetMode,
              status: 'active',
              materialId: carryMaterialId,
              createdAt: now,
              updatedAt: now
            };
          }
        }
      } else if (paused.length > 0) {
        nextActive = { ...paused[0], status: 'active', updatedAt: now };
      } else {
        const latestMaterial = (await db.englishCoachMaterials.where('sessionId').equals(sessionId).toArray())
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))[0]?.id ?? null;
        nextActive = {
          id: crypto.randomUUID(),
          sessionId,
          mode: targetMode,
          status: 'active',
          materialId: latestMaterial,
          createdAt: now,
          updatedAt: now
        };
      }
    }

    if (nextActive.materialId) {
      const owner = updatedTasks
        .filter((task) => task.playbackScope?.materialId === nextActive.materialId)
        .sort((a, b) => b.playbackScope!.updatedAt - a.playbackScope!.updatedAt)[0];
      if (owner?.playbackScope) {
        if (!nextActive.playbackScope) delete nextActive.quiz;
        nextActive.playbackScope = owner.playbackScope;
        nextActive.focusRange = owner.focusRange ?? {
          startBlock: owner.playbackScope.startBlock, endBlock: owner.playbackScope.endBlock
        };
      } else if (currentActive?.materialId === nextActive.materialId && currentActive.focusRange) {
        nextActive.focusRange = currentActive.focusRange;
      }
      if (!quizFitsTask(nextActive)) delete nextActive.quiz;
    }
    await db.englishCoachTasks.put(nextActive);
    await db.englishCoachSessions.put({
      ...session,
      mode: nextActive.mode,
      activeTaskId: nextActive.id,
      updatedAt: now
    });
    mutated = true;
  });

  if (mutated) changed.emit();
  return (await getEnglishCoachSession(sessionId))!;
}

export async function resumeEnglishCoachTask(
  sessionId: string,
  taskId: string
): Promise<EnglishCoachSessionDetail> {
  const cleanTaskId = String(taskId ?? '').trim();
  if (!cleanTaskId) throw new Error('找不到可恢复的练习任务');
  const session = await db.englishCoachSessions.get(sessionId);
  if (!session) throw new Error('找不到该会话');
  const target = await db.englishCoachTasks.get(cleanTaskId);
  if (!target || target.sessionId !== sessionId || target.status === 'done') {
    throw new Error('找不到可恢复的练习任务');
  }
  return switchEnglishCoachMode(sessionId, target.mode, { taskId: target.id, strategy: 'resume' });
}

export async function saveEnglishCoachDraft(
  sessionId: string,
  mode: EnglishCoachMode,
  draft: { content: string; cursor?: number; scrollTop?: number; selectionEnd?: number },
  opts: EnglishCoachDraftOptions = {}
): Promise<EnglishCoachDraft> {
  const targetMode = requireMode(mode);
  if (!draft || typeof draft.content !== 'string') throw new Error('草稿内容无效');

  let saved!: EnglishCoachDraft;
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachTasks, db.englishCoachDrafts], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const tasks = await db.englishCoachTasks.where('sessionId').equals(sessionId).toArray();

    let resolvedTask: EnglishCoachTask | undefined;
    if (opts.taskId) {
      resolvedTask = tasks.find((task) => task.id === opts.taskId && task.mode === targetMode);
    }
    if (!resolvedTask) {
      const active = (session.activeTaskId ? tasks.find((task) => task.id === session.activeTaskId) : undefined)
        ?? tasks.find((task) => task.status === 'active');
      if (active && active.mode === targetMode) resolvedTask = active;
    }

    let resolvedMaterialId: string | null;
    if (opts.materialId !== undefined) {
      resolvedMaterialId = opts.materialId;
    } else if (resolvedTask) {
      resolvedMaterialId = resolvedTask.materialId ?? null;
    } else {
      const modeTask = sortTasks(tasks).find((task) => task.mode === targetMode);
      resolvedMaterialId = modeTask?.materialId ?? null;
    }

    const id = draftStorageKey(sessionId, targetMode, resolvedMaterialId);
    const existing = await db.englishCoachDrafts.get(id);
    if (
      opts.expectedVersion !== undefined
      && existing?.version !== undefined
      && existing.version !== opts.expectedVersion
    ) {
      throw new Error('草稿版本已更新，请先刷新再保存');
    }

    const allSessionDrafts = await db.englishCoachDrafts.where('sessionId').equals(sessionId).toArray();
    const now = nextStamp(session.updatedAt, ...allSessionDrafts.map((item) => item.updatedAt));
    const level = normalizeLevel(opts.level) ?? resolvedTask?.level ?? existing?.level;
    const selectionEnd = typeof draft.selectionEnd === 'number' && Number.isFinite(draft.selectionEnd)
      ? draft.selectionEnd
      : typeof opts.selectionEnd === 'number' && Number.isFinite(opts.selectionEnd)
        ? opts.selectionEnd
        : undefined;

    saved = {
      id,
      sessionId,
      mode: targetMode,
      materialId: resolvedMaterialId,
      ...(resolvedTask ? { taskId: resolvedTask.id } : existing?.taskId ? { taskId: existing.taskId } : {}),
      ...(level ? { level } : {}),
      version: (existing?.version ?? 0) + 1,
      content: draft.content,
      ...(typeof draft.cursor === 'number' && Number.isFinite(draft.cursor) ? { cursor: draft.cursor } : {}),
      ...(selectionEnd !== undefined ? { selectionEnd } : {}),
      ...(typeof draft.scrollTop === 'number' && Number.isFinite(draft.scrollTop) ? { scrollTop: draft.scrollTop } : {}),
      updatedAt: now
    };
    await db.englishCoachDrafts.put(saved);
    await db.englishCoachSessions.put({ ...session, updatedAt: now });
  });
  changed.emit();
  return saved;
}

export async function getEnglishCoachDraft(
  sessionId: string,
  mode: EnglishCoachMode,
  opts: EnglishCoachDraftQuery = {}
): Promise<EnglishCoachDraft | null> {
  if (!MODE_SET.has(mode)) return null;
  const session = await db.englishCoachSessions.get(sessionId);
  if (!session) return null;
  const [tasks, materials, allDrafts] = await Promise.all([
    db.englishCoachTasks.where('sessionId').equals(sessionId).toArray(),
    db.englishCoachMaterials.where('sessionId').equals(sessionId).toArray(),
    db.englishCoachDrafts.where('sessionId').equals(sessionId).toArray()
  ]);

  let targetMaterialId: string | null = null;
  if (opts.materialId !== undefined) {
    targetMaterialId = opts.materialId;
  } else if (opts.taskId) {
    const t = tasks.find((task) => task.id === opts.taskId);
    targetMaterialId = t?.materialId ?? null;
  } else {
    const sorted = sortTasks(tasks);
    const active = sorted.find((task) => task.id === session.activeTaskId && task.mode === mode)
      ?? sorted.find((task) => task.mode === mode);
    if (active) {
      targetMaterialId = active.materialId ?? null;
    } else {
      // Fallback to most recently saved isolated draft for this mode
      const latestForMode = allDrafts
        .filter((d) => d.mode === mode && !isLegacyDraftRow(d))
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (latestForMode) return latestForMode;
    }
  }

  return resolveDraftFromRows(allDrafts, sessionId, mode, targetMaterialId, tasks, materials).draft;
}

export async function listEnglishCoachDrafts(
  sessionId: string,
  opts: { mode?: EnglishCoachMode; includeUnassigned?: boolean } = {}
): Promise<EnglishCoachDraft[]> {
  const rows = await db.englishCoachDrafts.where('sessionId').equals(sessionId).toArray();
  return rows
    .filter((row) => (!opts.mode || row.mode === opts.mode))
    .filter((row) => (opts.includeUnassigned !== false ? true : !isLegacyDraftRow(row)))
    .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

export async function assignEnglishCoachLegacyDraft(
  sessionId: string,
  draftId: string,
  materialId: string | null
): Promise<EnglishCoachDraft> {
  let migrated!: EnglishCoachDraft;
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachMaterials, db.englishCoachDrafts], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const draft = await db.englishCoachDrafts.get(draftId);
    if (!draft || draft.sessionId !== sessionId) throw new Error('找不到要认领的草稿');
    if (materialId !== null) {
      const material = await db.englishCoachMaterials.get(materialId);
      if (!material || material.sessionId !== sessionId) throw new Error('找不到目标材料，或材料不属于当前会话');
    }
    const targetId = draftStorageKey(sessionId, draft.mode, materialId);
    const existing = await db.englishCoachDrafts.get(targetId);
    const now = nextStamp(session.updatedAt, draft.updatedAt, existing?.updatedAt ?? 0);
    migrated = {
      ...draft,
      id: targetId,
      materialId,
      legacy: false,
      version: (existing?.version ?? 0) + 1,
      updatedAt: now
    };
    await db.englishCoachDrafts.put(migrated);
    if (draftId !== targetId) {
      await db.englishCoachDrafts.delete(draftId);
    }
    await db.englishCoachSessions.put({ ...session, updatedAt: now });
  });
  changed.emit();
  return migrated;
}

export async function updateEnglishCoachTaskConfig(
  sessionId: string,
  patch: EnglishCoachTaskConfigPatch
): Promise<EnglishCoachSessionDetail> {
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachTasks], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const tasks = await db.englishCoachTasks.where('sessionId').equals(sessionId).toArray();
    const target = (patch.taskId ? tasks.find((task) => task.id === patch.taskId) : undefined)
      ?? (session.activeTaskId ? tasks.find((task) => task.id === session.activeTaskId) : undefined)
      ?? tasks.find((task) => task.status === 'active');
    if (!target || target.status === 'done') throw new Error('当前没有可配置的练习任务');
    const now = nextStamp(session.updatedAt, target.updatedAt);
    const nextTask: EnglishCoachTask = { ...target, updatedAt: now };
    if (patch.level !== undefined) {
      const level = normalizeLevel(patch.level);
      if (level) nextTask.level = level;
    }
    if (patch.focusRange === null) {
      delete nextTask.focusRange;
    } else if (patch.focusRange) {
      nextTask.focusRange = {
        startBlock: Math.max(0, Math.trunc(patch.focusRange.startBlock)),
        endBlock: Math.max(0, Math.trunc(patch.focusRange.endBlock))
      };
    }
    if (patch.practiceTarget === null) {
      delete nextTask.practiceTarget;
    } else if (patch.practiceTarget) {
      nextTask.practiceTarget = patch.practiceTarget;
    }
    await db.englishCoachTasks.put(nextTask);
    await db.englishCoachSessions.put({ ...session, updatedAt: now });
  });
  changed.emit();
  return (await getEnglishCoachSession(sessionId))!;
}

export async function updateEnglishCoachSessionPreferences(
  sessionId: string,
  patch: Partial<EnglishCoachPreferences>
): Promise<EnglishCoachSessionDetail> {
  await db.transaction('rw', [db.englishCoachSessions], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const now = nextStamp(session.updatedAt);
    const nextPrefs: EnglishCoachPreferences = { ...session.preferences };
    if (typeof patch.declineRecording === 'boolean') nextPrefs.declineRecording = patch.declineRecording;
    if (typeof patch.allowPersonalization === 'boolean') nextPrefs.allowPersonalization = patch.allowPersonalization;
    if (typeof patch.allowSaveEvidence === 'boolean') nextPrefs.allowSaveEvidence = patch.allowSaveEvidence;
    if (patch.preferredLevel !== undefined) {
      const lvl = normalizeLevel(patch.preferredLevel);
      if (lvl) nextPrefs.preferredLevel = lvl;
    }
    await db.englishCoachSessions.put({ ...session, preferences: nextPrefs, updatedAt: now });
  });
  changed.emit();
  return (await getEnglishCoachSession(sessionId))!;
}

export async function setPendingAction(sessionId: string, action: EnglishCoachPendingAction): Promise<void> {
  await db.transaction('rw', [db.englishCoachSessions], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) return;
    const now = nextStamp(session.updatedAt);
    const current = Array.isArray(session.pendingActions) ? session.pendingActions : [];
    const next = [...current.filter((a) => a.id !== action.id).slice(-4), action];
    await db.englishCoachSessions.put({ ...session, pendingActions: next, updatedAt: now });
  });
  changed.emit();
}

export async function removePendingAction(sessionId: string, proposalId: string): Promise<EnglishCoachPendingAction | null> {
  let found: EnglishCoachPendingAction | null = null;
  await db.transaction('rw', [db.englishCoachSessions], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) return;
    const current = Array.isArray(session.pendingActions) ? session.pendingActions : [];
    found = current.find((a) => a.id === proposalId) ?? null;
    if (!found) return;
    const now = nextStamp(session.updatedAt);
    const next = current.filter((a) => a.id !== proposalId);
    await db.englishCoachSessions.put({ ...session, pendingActions: next, updatedAt: now });
  });
  if (found) changed.emit();
  return found;
}

export async function completeEnglishCoachTask(sessionId: string): Promise<EnglishCoachSessionDetail> {
  let mutated = false;
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachTasks], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    const tasks = await db.englishCoachTasks.where('sessionId').equals(sessionId).toArray();
    const active = (session.activeTaskId ? tasks.find((task) => task.id === session.activeTaskId) : undefined)
      ?? tasks.find((task) => task.status === 'active');
    if (!active && session.activeTaskId === null) return;
    const now = nextStamp(session.updatedAt, ...tasks.map((task) => task.updatedAt));
    if (active && active.status === 'active') {
      await db.englishCoachTasks.put({ ...active, status: 'done', updatedAt: now });
    }
    await db.englishCoachSessions.put({ ...session, activeTaskId: null, updatedAt: now });
    mutated = true;
  });
  if (mutated) changed.emit();
  return (await getEnglishCoachSession(sessionId))!;
}

export async function deleteEnglishCoachSession(id: string): Promise<void> {
  let removed = false;
  await db.transaction('rw', [
    db.englishCoachSessions,
    db.englishCoachMaterials,
    db.englishCoachTasks,
    db.englishCoachDrafts,
    db.englishCoachMessages,
    db.metadata
  ], async () => {
    const session = await db.englishCoachSessions.get(id);
    if (!session) return;
    removed = true;
    await db.englishCoachSessions.delete(id);
    await db.englishCoachMaterials.where('sessionId').equals(id).delete();
    await db.englishCoachTasks.where('sessionId').equals(id).delete();
    await db.englishCoachDrafts.where('sessionId').equals(id).delete();
    await db.englishCoachMessages.where('sessionId').equals(id).delete();
    await db.metadata.delete(`${HANDLED_PROPOSAL_PREFIX}${id}`);
  });
  if (removed) changed.emit();
}

export async function appendCoachMessages(
  sessionId: string,
  userText: string,
  coachReply: string,
  opts: {
    expectedTurnSeq?: number;
    toolCalls?: EnglishCoachMessage['toolCalls'];
    card?: EnglishCoachMessage['card'];
  } = {}
): Promise<{ committed: boolean; detail: EnglishCoachSessionDetail }> {
  let committed = false;
  await db.transaction('rw', [db.englishCoachSessions, db.englishCoachMessages], async () => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');
    if (
      opts.expectedTurnSeq !== undefined
      && (session.turnSeq ?? 0) !== opts.expectedTurnSeq
    ) {
      return;
    }
    const messages = await db.englishCoachMessages.where('sessionId').equals(sessionId).toArray();
    const firstUser = !messages.some((message) => message.role === 'user');
    const stamp = nextStamp(session.updatedAt, ...messages.map((message) => message.createdAt));
    const userMessage: EnglishCoachMessage = {
      id: crypto.randomUUID(),
      sessionId,
      role: 'user',
      content: userText,
      createdAt: stamp
    };
    const coachMessage: EnglishCoachMessage = {
      id: crypto.randomUUID(),
      sessionId,
      role: 'coach',
      content: coachReply,
      ...(opts.toolCalls && opts.toolCalls.length ? { toolCalls: opts.toolCalls } : {}),
      ...(opts.card ? { card: opts.card } : {}),
      createdAt: stamp + 1
    };
    const updatedAt = Math.max(Date.now(), session.updatedAt + 1, coachMessage.createdAt);
    const title = session.title === DEFAULT_SESSION_TITLE && firstUser
      ? Array.from(userText).slice(0, 24).join('')
      : session.title;
    await db.englishCoachMessages.bulkPut([userMessage, coachMessage]);
    await db.englishCoachSessions.put({
      ...session,
      title,
      turnSeq: (session.turnSeq ?? 0) + 1,
      updatedAt
    });
    committed = true;
  });
  if (committed) changed.emit();
  const detail = (await getEnglishCoachSession(sessionId))!;
  return { committed, detail };
}

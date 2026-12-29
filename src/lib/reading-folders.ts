import type { ArticleSummary } from './types';
import { db } from './db';
import { createSpace, listSpaces } from './spaces';
import { emitArticlesChanged } from './articles';
import { createSignal } from './events';

export const ENGLISH_FOLDER_ID = 'english';
export const COURSE_FOLDER_PREFIX = 'course-';
/** Legacy single "课程资料" folder id; kept only to recognise old deep links. */
export const COURSE_FOLDER_ID = 'course';
export const COURSE_UNFILED_FOLDER_ID = 'course-unassigned';

const FOLDERS_KEY = 'lo.reading.shelf.folders.v1';
const ASSIGNMENTS_KEY = 'lo.reading.shelf.assignments.v1';
const FOLDER_NAME_MAX = 30;
const FOLDER_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const COURSE_SOURCE_TYPES = new Set(['textbook', 'slides', 'notes', 'exercise']);

const folderChanged = createSignal();
export const onReadingFoldersChanged = folderChanged.subscribe;

export interface CustomShelfFolder {
  id: string;
  name: string;
  purpose?: 'english' | 'other';
  createdAt: number;
}

export interface ShelfFolderState {
  folders: CustomShelfFolder[];
  assignments: Record<string, string>;
}

export type ShelfArticleCategory = 'course' | 'english' | 'other';

export function courseFolderId(spaceId: string): string {
  return `${COURSE_FOLDER_PREFIX}${spaceId}`;
}

export function courseSpaceIdFromFolder(folderId: string | null | undefined): string | null {
  if (!folderId || folderId === COURSE_UNFILED_FOLDER_ID || !folderId.startsWith(COURSE_FOLDER_PREFIX)) {
    return null;
  }
  const spaceId = folderId.slice(COURSE_FOLDER_PREFIX.length);
  return spaceId && FOLDER_ID_PATTERN.test(spaceId) ? spaceId : null;
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function sanitizeFolderName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, FOLDER_NAME_MAX);
}

export function readShelfFolderState(): ShelfFolderState {
  const fallback: ShelfFolderState = { folders: [], assignments: {} };
  const store = storage();
  if (!store) return fallback;
  try {
    const rawFolders: unknown = JSON.parse(store.getItem(FOLDERS_KEY) ?? '[]');
    const rawAssignments: unknown = JSON.parse(store.getItem(ASSIGNMENTS_KEY) ?? '{}');
    const seen = new Set<string>();
    const folders: CustomShelfFolder[] = [];
    if (Array.isArray(rawFolders)) {
      for (const item of rawFolders) {
        if (!item || typeof item !== 'object') continue;
        const source = item as Record<string, unknown>;
        const id = typeof source.id === 'string' ? source.id : '';
        const name = sanitizeFolderName(typeof source.name === 'string' ? source.name : '');
        const createdAt = typeof source.createdAt === 'number' ? source.createdAt : 0;
        if (!FOLDER_ID_PATTERN.test(id) || !name || seen.has(id)) continue;
        seen.add(id);
        folders.push({ id, name, createdAt, ...(source.purpose === 'english' ? { purpose: 'english' as const } : {}) });
      }
    }
    const assignments: Record<string, string> = {};
    if (rawAssignments && typeof rawAssignments === 'object' && !Array.isArray(rawAssignments)) {
      for (const [articleId, folderId] of Object.entries(rawAssignments)) {
        if (typeof folderId === 'string' && seen.has(folderId) && articleId) {
          assignments[articleId] = folderId;
        }
      }
    }
    return { folders, assignments };
  } catch {
    return fallback;
  }
}

export function writeShelfFolderState(state: ShelfFolderState): boolean {
  const store = storage();
  if (!store) return false;
  try {
    const folders = JSON.stringify(state.folders);
    const assignments = JSON.stringify(state.assignments);
    const before = store.getItem(FOLDERS_KEY);
    if (folders !== before) store.setItem(FOLDERS_KEY, folders);
    try {
      store.setItem(ASSIGNMENTS_KEY, assignments);
    } catch {
      if (before === null) store.removeItem(FOLDERS_KEY);
      else if (folders !== before) store.setItem(FOLDERS_KEY, before);
      return false;
    }
  } catch {
    return false;
  }
  folderChanged.emit();
  return true;
}

function nextFolderId(existing: CustomShelfFolder[]): string {
  const ids = new Set(existing.map((folder) => folder.id));
  for (let attempt = 0; attempt < 8; attempt++) {
    let raw = '';
    try {
      raw = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : '';
    } catch {
      raw = '';
    }
    const id = `f-${raw || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`}`;
    if (!ids.has(id)) return id;
  }
  let suffix = 1;
  while (ids.has(`f-folder-${suffix}`)) suffix += 1;
  return `f-folder-${suffix}`;
}

export function createCustomFolder(
  state: ShelfFolderState,
  rawName: string,
  now = Date.now(),
  purpose: 'english' | 'other' = 'other'
): { state: ShelfFolderState; folder?: CustomShelfFolder; error?: string } {
  const name = sanitizeFolderName(rawName);
  if (!name) return { state, error: '请输入文件夹名称' };
  if (state.folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
    return { state, error: '已有同名文件夹' };
  }
  const folder: CustomShelfFolder = { id: nextFolderId(state.folders), name, purpose, createdAt: now };
  return { state: { ...state, folders: [...state.folders, folder] }, folder };
}

export function renameCustomFolder(
  state: ShelfFolderState,
  id: string,
  rawName: string
): { state: ShelfFolderState; error?: string } {
  const name = sanitizeFolderName(rawName);
  if (!name) return { state, error: '请输入文件夹名称' };
  if (!state.folders.some((folder) => folder.id === id)) {
    return { state, error: '文件夹不存在' };
  }
  if (state.folders.some((folder) => folder.id !== id && folder.name.toLowerCase() === name.toLowerCase())) {
    return { state, error: '已有同名文件夹' };
  }
  return {
    state: {
      ...state,
      folders: state.folders.map((folder) => (folder.id === id ? { ...folder, name } : folder))
    }
  };
}

export function deleteCustomFolder(state: ShelfFolderState, id: string): ShelfFolderState {
  if (!state.folders.some((folder) => folder.id === id)) return state;
  const assignments: Record<string, string> = {};
  for (const [articleId, folderId] of Object.entries(state.assignments)) {
    if (folderId !== id) assignments[articleId] = folderId;
  }
  return {
    folders: state.folders.filter((folder) => folder.id !== id),
    assignments
  };
}

export function assignArticleToCustomFolder(
  state: ShelfFolderState,
  articleId: string,
  folderId: string | null
): ShelfFolderState {
  if (!articleId) return state;
  const assignments = { ...state.assignments };
  if (folderId) {
    if (!state.folders.some((folder) => folder.id === folderId)) return state;
    assignments[articleId] = folderId;
  } else {
    delete assignments[articleId];
  }
  return { ...state, assignments };
}

/** Built-in shelf classification. English topics also belong to the English collection. */
export function classifyShelfArticle(
  article: Pick<ArticleSummary, 'spaceId' | 'sourceType' | 'readingNamespace' | 'role' | 'roleOverride'>
): ShelfArticleCategory {
  if (
    article.spaceId ||
    (article.sourceType !== undefined && COURSE_SOURCE_TYPES.has(article.sourceType))
  ) {
    return 'course';
  }
  // Only explicit folder membership belongs to English; a content-derived `role` must never
  // sweep ordinary books/imports into the English folder.
  if (article.readingNamespace === 'english' || article.roleOverride === 'english-reading') {
    return 'english';
  }
  return 'other';
}

export function customFolderForArticle(
  article: Pick<ArticleSummary, 'id' | 'spaceId' | 'sourceType' | 'readingNamespace' | 'role' | 'roleOverride'>,
  state: ShelfFolderState
): CustomShelfFolder | null {
  const category = classifyShelfArticle(article);
  const folderId = state.assignments[article.id];
  if (!folderId) return null;
  return state.folders.find((folder) => folder.id === folderId && (folder.purpose ?? 'other') === category) ?? null;
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

async function resolveCourse(raw: string, mergeId?: string) {
  const name = sanitizeFolderName(raw);
  if (!name) throw new Error('请输入文件夹名称');
  const matches = (await listSpaces({ includeArchived: true })).filter(s => nameKey(s.name) === nameKey(name));
  if (matches.length > 1) throw new Error('存在多门同名课程，请先重命名以区分');
  if (mergeId && matches[0]?.id !== mergeId) throw new Error('课程已变更，请重新确认');
  if (matches.length && !mergeId) throw new Error('已有同名课程，请换个名称或直接使用已有课程');
  return matches[0] ?? createSpace({ name });
}

export function createShelfCourse(name: string) {
  return db.transaction('rw', db.spaces, db.timelineEvents, () => resolveCourse(name));
}

export async function moveShelfArticle(id: string, target: string) {
  const state = readShelfFolderState();
  const custom = state.folders.find(f => f.id === target);
  const spaceId = courseSpaceIdFromFolder(target) ?? undefined;
  const english = target === ENGLISH_FOLDER_ID || custom?.purpose === 'english';
  if (target && !custom && !english && !spaceId) throw new Error('文件夹不存在');
  let previous: string | undefined;
  let changed = false;
  try {
    await db.transaction('rw', db.spaces, db.articleSummaries, async () => {
      const article = await db.articleSummaries.get(id);
      if (!article || article.deletedAt !== undefined) throw new Error('资料不存在');
      if (spaceId) {
        const space = await db.spaces.get(spaceId);
        if (!space || space.deletedAt !== undefined) throw new Error('课程不存在');
      }
      await db.articleSummaries.update(id, {
        spaceId, readingNamespace: spaceId ? undefined : english ? 'english' : 'reading',
        sourceType: spaceId ? article.sourceType : 'article', updatedAt: Date.now()
      });
      const latest = readShelfFolderState();
      previous = latest.assignments[id];
      if (custom && !latest.folders.some(f => f.id === custom.id)) throw new Error('文件夹已删除');
      if (previous !== custom?.id) {
        const next = assignArticleToCustomFolder(latest, id, custom?.id ?? null);
        const store = storage();
        if (!store) throw new Error('无法保存文件夹归属');
        try { store.setItem(ASSIGNMENTS_KEY, JSON.stringify(next.assignments)); }
        catch { throw new Error('无法保存文件夹归属，请检查本地存储空间'); }
        changed = true;
      }
    });
  } catch (error) {
    if (changed) writeShelfFolderState(assignArticleToCustomFolder(readShelfFolderState(), id, previous ?? null));
    throw error;
  }
  if (changed) folderChanged.emit();
  emitArticlesChanged();
}

export async function convertShelfFolder(id: string, mergeId?: string) {
  const state = readShelfFolderState();
  const folder = state.folders.find(f => f.id === id);
  if (!folder) throw new Error('文件夹不存在');
  const course = await db.transaction('rw', db.spaces, db.timelineEvents, db.articleSummaries, async () => {
    const space = await resolveCourse(folder.name, mergeId);
    const ids = Object.keys(state.assignments).filter(key => state.assignments[key] === id);
    for (const a of await db.articleSummaries.bulkGet(ids)) {
      if (!a || a.deletedAt !== undefined || customFolderForArticle(a, state)?.id !== id) continue;
      await db.articleSummaries.update(a.id, { spaceId: space.id, readingNamespace: undefined, updatedAt: Date.now() });
    }
    return space;
  });
  const cleaned = writeShelfFolderState(deleteCustomFolder(readShelfFolderState(), id));
  emitArticlesChanged();
  if (!cleaned) throw new Error('资料已同步到课程，但旧文件夹未能清理，请在书架删除空目录');
  return course;
}

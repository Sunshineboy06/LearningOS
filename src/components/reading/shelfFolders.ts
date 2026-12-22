import type { ArticleSummary } from '../../lib';

export const ENGLISH_FOLDER_ID = 'english';
export const COURSE_FOLDER_PREFIX = 'course-';
/** Legacy single "课程资料" folder id; kept only to recognise old deep links. */
export const COURSE_FOLDER_ID = 'course';
export const COURSE_UNFILED_FOLDER_ID = 'course-unassigned';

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

const FOLDERS_KEY = 'lo.reading.shelf.folders.v1';
const ASSIGNMENTS_KEY = 'lo.reading.shelf.assignments.v1';
const FOLDER_NAME_MAX = 30;
const FOLDER_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const COURSE_SOURCE_TYPES = new Set(['textbook', 'slides', 'notes', 'exercise']);

export interface CustomShelfFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface ShelfFolderState {
  folders: CustomShelfFolder[];
  assignments: Record<string, string>;
}

export type ShelfArticleCategory = 'course' | 'english' | 'other';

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
        folders.push({ id, name, createdAt });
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

export function writeShelfFolderState(state: ShelfFolderState): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(FOLDERS_KEY, JSON.stringify(state.folders));
    store.setItem(ASSIGNMENTS_KEY, JSON.stringify(state.assignments));
  } catch {
    // Keep the current in-memory state when storage is unavailable or full.
  }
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
  now = Date.now()
): { state: ShelfFolderState; folder?: CustomShelfFolder; error?: string } {
  const name = sanitizeFolderName(rawName);
  if (!name) return { state, error: '请输入文件夹名称' };
  if (state.folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
    return { state, error: '已有同名文件夹' };
  }
  const folder: CustomShelfFolder = { id: nextFolderId(state.folders), name, createdAt: now };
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

/** Built-in shelf classification. Custom folders only apply to "other" materials. */
export function classifyShelfArticle(
  article: Pick<ArticleSummary, 'spaceId' | 'sourceType' | 'readingNamespace' | 'role' | 'roleOverride'>
): ShelfArticleCategory {
  if (
    article.spaceId ||
    (article.sourceType !== undefined && COURSE_SOURCE_TYPES.has(article.sourceType))
  ) {
    return 'course';
  }
  if (article.readingNamespace === 'english') return 'english';
  if (
    !article.readingNamespace &&
    (article.roleOverride === 'english-reading' || article.role === 'english-reading')
  ) {
    return 'english';
  }
  return 'other';
}

export function customFolderForArticle(
  article: Pick<ArticleSummary, 'id' | 'spaceId' | 'sourceType' | 'readingNamespace' | 'role' | 'roleOverride'>,
  state: ShelfFolderState
): CustomShelfFolder | null {
  if (classifyShelfArticle(article) !== 'other') return null;
  const folderId = state.assignments[article.id];
  if (!folderId) return null;
  return state.folders.find((folder) => folder.id === folderId) ?? null;
}
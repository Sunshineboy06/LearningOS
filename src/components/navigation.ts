// UI-layer navigation helpers: one place for route parsing/building, the origin recorded on
// every history entry, safe "back to source" checks, and small sessionStorage helpers used by
// target pages (search scroll, course planner return target).
//
// This file has no Svelte or core imports so it can be unit-tested directly.

export type SettingsFocus =
  | 'ai'
  | 'account'
  | 'backup'
  | 'trash'
  | 'reading'
  | 'bookmarklet'
  | 'local'
  | 'appearance'
  | 'about'
  | 'skin'
  | 'theme'
  | 'zoom'
  | 'voice'
  | 'companion'
  | 'local-models'
  | 'model-tiers'
  | 'providers'
  | 'budget'
  | 'update';
export type EnglishTab = 'writing' | 'translate' | 'speaking' | 'listening' | 'expressions';
export type FootprintsTab = 'questions' | 'insights' | 'notes' | 'memory' | 'timeline' | 'stats';
export type ReviewTab = 'learn' | 'words' | 'books' | 'cards';
export type NotificationsTab = 'alerts' | 'tasks';
export type SearchMode = 'all' | 'keyword' | 'semantic';

export const VALID_SETTINGS_FOCUS = new Set<SettingsFocus>([
  'ai',
  'account',
  'backup',
  'trash',
  'reading',
  'bookmarklet',
  'local',
  'appearance',
  'about',
  'skin',
  'theme',
  'zoom',
  'voice',
  'companion',
  'local-models',
  'model-tiers',
  'providers',
  'budget',
  'update'
]);

export interface SearchState {
  q?: string;
  mode?: SearchMode;
  spaceId?: string;
  types?: string[];
}

export type Route =
  | { name: 'today' }
  | { name: 'library' }
  | { name: 'read'; id: string; page?: number; tab?: 'chat'; sessionId?: string }
  | { name: 'spaces'; create?: boolean }
  | {
      name: 'space-detail';
      id: string;
      tab?: string;
      mode?: 'sprint';
      wrongId?: string;
      questionId?: string;
      kpId?: string;
      chatSessionId?: string;
    }
  | { name: 'lesson'; id: string; chatSessionId?: string; mode?: 'sprint' }
  | { name: 'english'; tab?: EnglishTab }
  | { name: 'exam'; id?: string; create?: boolean; chatSessionId?: string }
  | {
      name: 'footprints';
      tab?: FootprintsTab;
      noteId?: string;
      inquiryId?: string;
      memoryId?: string;
      spaceId?: string;
      /** Safe in-app path to return to, e.g. /exam/<id> when opening a note from exam prep. */
      returnTo?: string;
    }
  | { name: 'review'; tab?: ReviewTab; spaceId?: string; cardId?: string }
  | { name: 'words'; q?: string }
  | { name: 'sites' }
  | { name: 'notifications'; tab?: NotificationsTab }
  | { name: 'ice-appearance' }
  | { name: 'search'; q?: string; mode?: SearchMode; spaceId?: string; types?: string[] }
  | { name: 'convert' }
  | { name: 'settings'; focus?: SettingsFocus }
  | { name: 'import' }
  | { name: 'privacy' }
  | { name: 'glass-lab' }
  | { name: 'android-motion-lab' };

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseReturnTo(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const value = raw.trim();
  if (!value || value.length > 300) return undefined;
  if (!value.startsWith('/') || value.startsWith('//')) return undefined;
  if (/[\\\r\n#\u0000-\u001f]/.test(value)) return undefined;
  return value;
}

function parseSettingsFocus(raw: string | null): SettingsFocus | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toLowerCase() as SettingsFocus;
  return VALID_SETTINGS_FOCUS.has(normalized) ? normalized : undefined;
}

export function normalizeReviewTab(raw: string | null | undefined): ReviewTab | undefined {
  const value = raw?.trim().toLowerCase();
  if (!value) return undefined;
  if (value === 'learn' || value === 'words' || value === 'books' || value === 'cards') return value;
  // Legacy links still address flashcards with tab=flashcards.
  if (value === 'flashcards') return 'cards';
  return undefined;
}

export function normalizeSearchMode(raw: string | null | undefined): SearchMode {
  const value = raw?.trim().toLowerCase();
  if (value === 'keyword' || value === 'semantic') return value;
  return 'all';
}

function parseTypes(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  const items = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : undefined;
}

export function parseHash(hash: string): Route {
  const withoutHash = hash.replace(/^#/, '') || '/';
  const qIndex = withoutHash.indexOf('?');
  const rawPath = qIndex >= 0 ? withoutHash.slice(0, qIndex) : withoutHash;
  const rawQuery = qIndex >= 0 ? withoutHash.slice(qIndex + 1) : '';
  const params = new URLSearchParams(rawQuery);
  const clean = rawPath === '/' ? '/' : rawPath.replace(/\/+$/, '') || '/';

  if (clean === '/' || clean === '' || clean === '/home' || clean === '/today') {
    return { name: 'today' };
  }
  if (clean === '/reading' || clean === '/library') {
    return { name: 'library' };
  }
  if (clean.startsWith('/read/')) {
    const id = safeDecode(clean.slice('/read/'.length)).split('/')[0];
    if (id) {
      const rawPage = params.get('page');
      const parsedPage = rawPage ? Number(rawPage) : NaN;
      const page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : undefined;
      const tab = params.get('tab')?.trim().toLowerCase() === 'chat' ? 'chat' : undefined;
      const sessionId = params.get('session')?.trim() || undefined;
      return {
        name: 'read',
        id,
        ...(page ? { page } : {}),
        ...(tab ? { tab } : {}),
        ...(sessionId ? { sessionId } : {})
      };
    }
  }
  if (clean === '/spaces') return { name: 'spaces', ...(params.has('new') ? { create: true } : {}) };
  if (clean.startsWith('/spaces/')) {
    const id = safeDecode(clean.slice('/spaces/'.length)).split('/')[0];
    // Older search results address a lesson as /spaces/<course>?tab=lessons&lesson=<id>.
    const lessonParam = params.get('lesson')?.trim();
    if (id && lessonParam) return { name: 'lesson', id: lessonParam };
    if (id) {
      const rawTab = params.get('tab')?.trim().toLowerCase() || undefined;
      if (rawTab === 'memory') return { name: 'footprints', tab: 'memory', spaceId: id };
      // Legacy flashcard links pointed at a removed course tab; cards live on /review now.
      if (rawTab === 'flashcards') {
        const cardId = params.get('card')?.trim() || undefined;
        return {
          name: 'review',
          tab: 'cards',
          spaceId: id,
          ...(cardId ? { cardId } : {})
        };
      }
      const mode = params.get('mode')?.trim().toLowerCase() === 'sprint' ? 'sprint' : undefined;
      const wrongId = params.get('wrong')?.trim() || undefined;
      const questionId = params.get('question')?.trim() || undefined;
      const kpId = params.get('kp')?.trim() || undefined;
      const chatSessionId =
        rawTab === 'chat' ? params.get('session')?.trim() || undefined : undefined;
      return {
        name: 'space-detail',
        id,
        ...(rawTab ? { tab: rawTab } : {}),
        ...(mode ? { mode } : {}),
        ...(wrongId ? { wrongId } : {}),
        ...(questionId ? { questionId } : {}),
        ...(kpId ? { kpId } : {}),
        ...(chatSessionId ? { chatSessionId } : {})
      };
    }
  }
  if (clean.startsWith('/lessons/')) {
    const id = safeDecode(clean.slice('/lessons/'.length)).split('/')[0];
    if (id) {
      const chatSessionId = params.get('chat')?.trim() || undefined;
      const mode = params.get('mode')?.trim().toLowerCase() === 'sprint' ? 'sprint' : undefined;
      return {
        name: 'lesson',
        id,
        ...(chatSessionId ? { chatSessionId } : {}),
        ...(mode ? { mode } : {})
      };
    }
  }
  if (clean === '/english') {
    const tab = params.get('tab');
    return tab === 'writing' || tab === 'translate' || tab === 'speaking' || tab === 'listening' || tab === 'expressions'
      ? { name: 'english', tab }
      : { name: 'english' };
  }
  if (clean === '/exam') return params.has('new') ? { name: 'exam', create: true } : { name: 'exam' };
  if (clean.startsWith('/exam/')) {
    const id = safeDecode(clean.slice('/exam/'.length)).split('/')[0];
    if (id) {
      const chatSessionId = params.get('chat')?.trim() || undefined;
      return { name: 'exam', id, ...(chatSessionId ? { chatSessionId } : {}) };
    }
  }
  if (clean === '/footprints') {
    const tab = params.get('tab');
    const inquiryId = params.get('inquiry') || undefined;
    const memoryId = params.get('memory') || undefined;
    const noteId = params.get('note') || undefined;
    const returnTo = parseReturnTo(params.get('return'));
    const parsedTab: FootprintsTab | undefined =
      tab === 'insights' || tab === 'notes' || tab === 'questions' || tab === 'memory' || tab === 'timeline' || tab === 'stats'
        ? tab
        : undefined;
    return {
      name: 'footprints',
      ...(parsedTab ? { tab: parsedTab } : {}),
      ...(inquiryId ? { inquiryId } : {}),
      ...(memoryId ? { memoryId } : {}),
      ...(noteId ? { noteId } : {}),
      ...(params.get('space') ? { spaceId: params.get('space') || undefined } : {}),
      ...(returnTo ? { returnTo } : {})
    };
  }
  if (clean.startsWith('/footprints/notes/')) {
    const noteId = safeDecode(clean.slice('/footprints/notes/'.length)).split('/')[0];
    const returnTo = parseReturnTo(params.get('return'));
    if (noteId) {
      return {
        name: 'footprints',
        tab: 'notes',
        noteId,
        ...(returnTo ? { returnTo } : {})
      };
    }
  }
  if (clean === '/review') {
    const tab = normalizeReviewTab(params.get('tab'));
    const spaceId = params.get('space')?.trim() || undefined;
    const cardId = params.get('card')?.trim() || undefined;
    return {
      name: 'review',
      ...(tab ? { tab } : {}),
      ...(spaceId ? { spaceId } : {}),
      ...(cardId ? { cardId } : {})
    };
  }
  if (clean === '/words') {
    const q = params.get('q')?.trim() || undefined;
    return { name: 'words', ...(q ? { q } : {}) };
  }
  if (clean === '/sites') return { name: 'sites' };
  if (clean === '/timeline') return { name: 'footprints', tab: 'timeline' };
  // B6: the statistics page moved into 足迹 › 成长 › 学习数据; old links land there.
  if (clean === '/analytics') return { name: 'footprints', tab: 'stats' };
  if (clean === '/notifications') {
    const rawTab = params.get('tab')?.trim().toLowerCase();
    return rawTab === 'tasks' ? { name: 'notifications', tab: 'tasks' } : { name: 'notifications' };
  }
  if (clean === '/ice-appearance') return { name: 'ice-appearance' };
  if (clean === '/search') {
    const q = params.get('q')?.trim() || undefined;
    const mode = normalizeSearchMode(params.get('mode'));
    const spaceId = params.get('space')?.trim() || undefined;
    const types = parseTypes(params.get('types'));
    return {
      name: 'search',
      ...(q ? { q } : {}),
      ...(mode !== 'all' ? { mode } : {}),
      ...(spaceId ? { spaceId } : {}),
      ...(types ? { types } : {})
    };
  }
  if (clean === '/convert') return { name: 'convert' };
  if (clean === '/settings') {
    const focus = parseSettingsFocus(params.get('tab') ?? params.get('focus'));
    return focus ? { name: 'settings', focus } : { name: 'settings' };
  }
  if (clean === '/import') return { name: 'import' };
  if (clean === '/privacy') return { name: 'privacy' };
  if (clean === '/lab/glass' && import.meta.env.DEV) return { name: 'glass-lab' };
  if (clean === '/lab/android-motion' && import.meta.env.DEV) return { name: 'android-motion-lab' };

  return { name: 'today' };
}

export function buildSearchHash(state: SearchState): string {
  const params = new URLSearchParams();
  const q = state.q ?? '';
  if (q.trim()) params.set('q', q);
  const mode = normalizeSearchMode(state.mode);
  if (mode !== 'all') params.set('mode', mode);
  const spaceId = state.spaceId?.trim();
  if (spaceId) params.set('space', spaceId);
  const types = (state.types ?? []).map((item) => item.trim()).filter(Boolean);
  if (types.length > 0) params.set('types', Array.from(new Set(types)).join(','));
  const query = params.toString();
  return query ? `/search?${query}` : '/search';
}

export function routeToHash(r: Route): string {
  if (r.name === 'today') return '/';
  if (r.name === 'library') return '/reading';
  if (r.name === 'review') {
    const params = new URLSearchParams();
    if (r.tab) params.set('tab', r.tab);
    if (r.spaceId) params.set('space', r.spaceId);
    if (r.cardId) params.set('card', r.cardId);
    const query = params.toString();
    return query ? `/review?${query}` : '/review';
  }
  if (r.name === 'read') {
    const base = `/read/${encodeURIComponent(r.id)}`;
    const params = new URLSearchParams();
    if (r.page && r.page > 1) params.set('page', String(r.page));
    if (r.tab === 'chat') params.set('tab', 'chat');
    if (r.sessionId) params.set('session', r.sessionId);
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  }
  if (r.name === 'spaces') return '/spaces';
  if (r.name === 'space-detail') {
    const base = `/spaces/${encodeURIComponent(r.id)}`;
    const params = new URLSearchParams();
    if (r.tab) params.set('tab', r.tab);
    if (r.mode) params.set('mode', r.mode);
    if (r.wrongId) params.set('wrong', r.wrongId);
    if (r.questionId) params.set('question', r.questionId);
    if (r.kpId) params.set('kp', r.kpId);
    if (r.chatSessionId) params.set('session', r.chatSessionId);
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  }
  if (r.name === 'settings') {
    return r.focus ? `/settings?tab=${r.focus}` : '/settings';
  }
  if (r.name === 'glass-lab') return '/lab/glass';
  if (r.name === 'android-motion-lab') return '/lab/android-motion';
  if (r.name === 'lesson') {
    const base = `/lessons/${encodeURIComponent(r.id)}`;
    const params = new URLSearchParams();
    if (r.chatSessionId) params.set('chat', r.chatSessionId);
    if (r.mode) params.set('mode', r.mode);
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  }
  if (r.name === 'english') return r.tab ? `/english?tab=${r.tab}` : '/english';
  if (r.name === 'exam') {
    if (!r.id) return '/exam';
    const base = `/exam/${encodeURIComponent(r.id)}`;
    return r.chatSessionId ? `${base}?chat=${encodeURIComponent(r.chatSessionId)}` : base;
  }
  if (r.name === 'footprints') {
    const params = new URLSearchParams();
    if (r.tab && r.tab !== 'questions') params.set('tab', r.tab);
    if (r.inquiryId) params.set('inquiry', r.inquiryId);
    if (r.spaceId) params.set('space', r.spaceId);
    if (r.memoryId) params.set('memory', r.memoryId);
    if (r.noteId) params.set('note', r.noteId);
    if (r.returnTo) params.set('return', r.returnTo);
    const query = params.toString();
    return query ? `/footprints?${query}` : '/footprints';
  }
  if (r.name === 'search') {
    const types = r.types && r.types.length > 0 ? r.types : undefined;
    return buildSearchHash({ q: r.q, mode: r.mode, spaceId: r.spaceId, types });
  }
  if (r.name === 'words') {
    return r.q ? `/words?q=${encodeURIComponent(r.q)}` : '/words';
  }
  if (r.name === 'notifications') {
    return r.tab === 'tasks' ? '/notifications?tab=tasks' : '/notifications';
  }
  return `/${r.name}`;
}

export function routeToPathOnly(r: Route): string {
  if (r.name === 'today') return '/';
  if (r.name === 'library') return '/reading';
  if (r.name === 'read') return `/read/${encodeURIComponent(r.id)}`;
  if (r.name === 'space-detail') return `/spaces/${encodeURIComponent(r.id)}`;
  if (r.name === 'lesson') return `/lessons/${encodeURIComponent(r.id)}`;
  if (r.name === 'exam' && r.id) return `/exam/${encodeURIComponent(r.id)}`;
  if (r.name === 'review' && r.tab === 'cards') return '/review/cards';
  return `/${r.name}`;
}

export function normalizeHashTarget(hashPath: string): string {
  const trimmed = hashPath.trim();
  if (!trimmed || trimmed === '#') return '#/';
  if (trimmed.startsWith('#/')) return trimmed;
  if (trimmed.startsWith('#')) return `#/${trimmed.slice(1)}`;
  if (trimmed.startsWith('/')) return `#${trimmed}`;
  return `#/${trimmed}`;
}

// F1: the old statistics address now lives at 足迹 › 成长 › 学习数据. Rewrite the bar in place
// (no new history entry) so the address matches what is on screen.
export function canonicalHash(hash: string): string {
  const withoutHash = hash.replace(/^#/, '');
  const path = (withoutHash.split('?')[0] || '/').replace(/\/+$/, '') || '/';
  return path === '/analytics' ? '#/footprints?tab=stats' : hash;
}

// ---------------------------------------------------------------------------------------------
// History origin tracking
// ---------------------------------------------------------------------------------------------

export interface NavEntry {
  key: string;
  /** Full hash including the leading '#'. */
  hash: string;
  /** Full hash of the history entry we came from, when created by an in-app navigation. */
  from?: string;
  /** Key of the origin history entry; used to confirm the previous history item really is it. */
  fromKey?: string;
  at: number;
}

interface StoredNavEntry extends NavEntry {
  scrollY?: number;
}

const NAV_STATE_KEY = 'loNav';
const NAV_STORAGE_KEY = 'lo.nav.entries.v1';
const MAX_STORED_ENTRIES = 120;

let currentEntry: NavEntry | null = null;
let registry: Record<string, StoredNavEntry> = {};
let registryLoaded = false;

function newKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `nav-${crypto.randomUUID()}`;
    }
  } catch {
    // Fall through to the timestamp fallback.
  }
  return `nav-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function ensureRegistry(): void {
  if (registryLoaded) return;
  registryLoaded = true;
  try {
    if (typeof sessionStorage === 'undefined') return;
    const raw = sessionStorage.getItem(NAV_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const next: Record<string, StoredNavEntry> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Partial<StoredNavEntry>;
      if (typeof item.key !== 'string' || typeof item.hash !== 'string') continue;
      next[key] = {
        key: item.key,
        hash: item.hash,
        at: typeof item.at === 'number' ? item.at : 0,
        ...(typeof item.from === 'string' ? { from: item.from } : {}),
        ...(typeof item.fromKey === 'string' ? { fromKey: item.fromKey } : {}),
        ...(typeof item.scrollY === 'number' && Number.isFinite(item.scrollY) ? { scrollY: item.scrollY } : {})
      };
    }
    registry = next;
  } catch {
    // Restricted storage: keep the in-memory registry only.
  }
}

function writeRegistry(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const entries = Object.values(registry).sort((a, b) => b.at - a.at);
    const kept = entries.slice(0, MAX_STORED_ENTRIES);
    const next: Record<string, StoredNavEntry> = {};
    for (const item of kept) next[item.key] = item;
    registry = next;
    sessionStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: in-memory navigation still works for this page lifetime.
  }
}

function upsertRegistry(entry: NavEntry, extra?: { scrollY?: number }): void {
  ensureRegistry();
  const existing = registry[entry.key];
  registry[entry.key] = {
    ...entry,
    ...(extra?.scrollY !== undefined
      ? { scrollY: extra.scrollY }
      : existing?.scrollY !== undefined
        ? { scrollY: existing.scrollY }
        : {})
  };
  writeRegistry();
}

function readHistoryState(): Record<string, unknown> {
  try {
    if (typeof history === 'undefined') return {};
    const state = history.state;
    return state && typeof state === 'object' && !Array.isArray(state)
      ? { ...(state as Record<string, unknown>) }
      : {};
  } catch {
    return {};
  }
}

function entryFromSaved(saved: unknown, fallbackHash: string): NavEntry | null {
  if (!saved || typeof saved !== 'object') return null;
  const raw = saved as Partial<NavEntry>;
  if (typeof raw.key !== 'string' || !raw.key) return null;
  return {
    key: raw.key,
    hash: fallbackHash,
    at: typeof raw.at === 'number' ? raw.at : Date.now(),
    ...(typeof raw.from === 'string' && raw.from ? { from: raw.from } : {}),
    ...(typeof raw.fromKey === 'string' && raw.fromKey ? { fromKey: raw.fromKey } : {})
  };
}

function writeHistoryState(entry: NavEntry, url?: string): void {
  try {
    if (typeof history === 'undefined') return;
    const state = { ...readHistoryState(), [NAV_STATE_KEY]: { ...entry } };
    if (url) history.replaceState(state, '', url);
    else history.replaceState(state, '');
  } catch {
    // Restricted webviews can still navigate using the in-memory entry.
  }
}

/** Call once on startup. Restores the origin recorded on this history entry across reloads. */
export function initNavigation(hash?: string): NavEntry {
  const rawHash = hash ?? (typeof window !== 'undefined' ? window.location.hash : '');
  const normalized = normalizeHashTarget(rawHash);
  ensureRegistry();
  const state = readHistoryState();
  const restored = entryFromSaved(state[NAV_STATE_KEY], normalized);
  if (restored) {
    currentEntry = restored;
    upsertRegistry(restored);
    const savedHash = (state[NAV_STATE_KEY] as Partial<NavEntry>).hash;
    if (savedHash !== normalized) writeHistoryState(restored);
    return restored;
  }
  const entry: NavEntry = { key: newKey(), hash: normalized, at: Date.now() };
  currentEntry = entry;
  upsertRegistry(entry);
  writeHistoryState(entry);
  return entry;
}

/**
 * Call from the hashchange handler before applying the route. Adopts an existing entry on
 * back/forward (it already carries our state) or records a fresh entry with the current entry as
 * its origin (anchor click, location.hash assignment, etc.).
 */
export function syncNavigation(hash?: string): NavEntry {
  const rawHash = hash ?? (typeof window !== 'undefined' ? window.location.hash : '');
  const normalized = normalizeHashTarget(rawHash);
  ensureRegistry();
  const state = readHistoryState();
  const saved = state[NAV_STATE_KEY];
  const restored = entryFromSaved(saved, normalized);
  if (restored) {
    currentEntry = restored;
    upsertRegistry(restored);
    const savedHash = (saved as Partial<NavEntry>).hash;
    if (savedHash !== normalized) writeHistoryState(restored);
    return restored;
  }
  const previous = currentEntry;
  const entry: NavEntry = {
    key: newKey(),
    hash: normalized,
    at: Date.now(),
    ...(previous && previous.hash !== normalized
      ? { from: previous.hash, fromKey: previous.key }
      : {})
  };
  currentEntry = entry;
  upsertRegistry(entry);
  writeHistoryState(entry);
  return entry;
}

/**
 * Replace the current history entry's URL/state without adding a history item. Used by tab
 * switches, search filter sync and fallback parent replacements.
 */
export function replaceCurrentHash(hash: string, options: { clearSource?: boolean } = {}): NavEntry {
  const normalized = normalizeHashTarget(hash);
  ensureRegistry();
  const base =
    currentEntry ??
    (() => {
      const created: NavEntry = { key: newKey(), hash: normalized, at: Date.now() };
      currentEntry = created;
      return created;
    })();
  const next: NavEntry = {
    key: base.key,
    hash: normalized,
    at: base.at,
    ...(!options.clearSource && base.from ? { from: base.from } : {}),
    ...(!options.clearSource && base.fromKey ? { fromKey: base.fromKey } : {})
  };
  currentEntry = next;
  upsertRegistry(next);
  writeHistoryState(next, normalized);
  return next;
}

export function currentNavEntry(): NavEntry | null {
  return currentEntry ? { ...currentEntry } : null;
}

export function currentSourceHash(): string | null {
  return currentEntry?.from ?? null;
}

/**
 * True only when the current entry recorded an origin and the origin entry recorded under
 * `fromKey` still points at exactly that hash. Never relies on history.length.
 */
export function previousEntryMatchesCurrentSource(): boolean {
  const entry = currentEntry;
  if (!entry || !entry.from || !entry.fromKey) return false;
  if (entry.from === entry.hash) return false;
  ensureRegistry();
  const previous = registry[entry.fromKey];
  if (!previous) return false;
  return previous.hash === entry.from;
}

export function canReturnToSource(expected?: (sourceHash: string) => boolean): boolean {
  const entry = currentEntry;
  if (!entry || !entry.from) return false;
  if (expected && !expected(entry.from)) return false;
  return previousEntryMatchesCurrentSource();
}

export function saveCurrentScroll(y: number): void {
  const entry = currentEntry;
  if (!entry) return;
  const value = Number.isFinite(y) ? Math.max(0, Math.round(y)) : 0;
  ensureRegistry();
  const existing = registry[entry.key];
  if (existing?.scrollY === value) return;
  upsertRegistry(entry, { scrollY: value });
}

export function hasSavedCurrentScroll(): boolean {
  const entry = currentEntry;
  if (!entry) return false;
  ensureRegistry();
  const value = registry[entry.key]?.scrollY;
  return typeof value === 'number' && Number.isFinite(value);
}

export function readCurrentScroll(): number {
  const entry = currentEntry;
  if (!entry) return 0;
  ensureRegistry();
  const value = registry[entry.key]?.scrollY;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

// Lightweight in-memory state cache for high-frequency core spaces: a freshly pushed history
// entry starts without a scroll position, while returning to the same top-level route should
// feel like switching tabs instead of rebuilding at the top. Bounded LRU so long sessions do
// not retain unbounded view state.
const ROUTE_SCROLL_LIMIT = 24;
const routeScrollMemory = new Map<string, number>();

export function rememberRouteScroll(hash: string, y: number): void {
  const key = normalizeHashTarget(hash);
  const value = Number.isFinite(y) ? Math.max(0, Math.round(y)) : 0;
  if (routeScrollMemory.has(key)) routeScrollMemory.delete(key);
  routeScrollMemory.set(key, value);
  while (routeScrollMemory.size > ROUTE_SCROLL_LIMIT) {
    const oldest = routeScrollMemory.keys().next().value;
    if (oldest === undefined) break;
    routeScrollMemory.delete(oldest);
  }
}

export function readRouteScroll(hash: string): number {
  const value = routeScrollMemory.get(normalizeHashTarget(hash));
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

// Same-route English Coach handoff: a mounted view can consume the pending sessionStorage
// handoff when it acknowledges this event, instead of App remounting the whole page.
export const ENGLISH_COACH_HANDOFF_EVENT = 'lo:english-coach-handoff';

export interface EnglishCoachHandoffEventDetail {
  sessionId: string;
  acknowledge: () => void;
}

export function requestEnglishCoachHandoff(sessionId: string): boolean {
  if (typeof window === 'undefined' || !sessionId) return false;
  let acknowledged = false;
  try {
    window.dispatchEvent(
      new CustomEvent<EnglishCoachHandoffEventDetail>(ENGLISH_COACH_HANDOFF_EVENT, {
        detail: {
          sessionId,
          acknowledge: () => {
            acknowledged = true;
          }
        }
      })
    );
  } catch {
    return false;
  }
  return acknowledged;
}

/** Flashcard/review pages should not "go back" into a lecture to avoid bouncing loops. */
export function isFlashcardReturnSource(sourceHash: string): boolean {
  try {
    const source = parseHash(sourceHash);
    if (source.name === 'read' || source.name === 'lesson') return false;
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Small per-space session helpers
// ---------------------------------------------------------------------------------------------

const COURSE_RETURN_PREFIX = 'lo.nav.courseReturn.';

export interface CourseReturnTarget {
  tab: string;
  at: number;
}

export function rememberCourseReturn(spaceId: string, tab: string): void {
  if (!spaceId || !tab) return;
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(
      `${COURSE_RETURN_PREFIX}${spaceId}`,
      JSON.stringify({ tab, at: Date.now() } satisfies CourseReturnTarget)
    );
  } catch {
    // Storage unavailable: the mounted view still keeps the target in component state.
  }
}

export function readCourseReturn(spaceId: string): CourseReturnTarget | null {
  if (!spaceId) return null;
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${COURSE_RETURN_PREFIX}${spaceId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CourseReturnTarget>;
    if (!parsed || typeof parsed.tab !== 'string' || !parsed.tab) return null;
    return { tab: parsed.tab, at: typeof parsed.at === 'number' ? parsed.at : 0 };
  } catch {
    return null;
  }
}

// Test helpers: clear only the in-memory tracker (simulates a reload with storage intact), or
// clear both memory and sessionStorage entries.
export function resetNavigationMemoryForTests(): void {
  currentEntry = null;
  registry = {};
  registryLoaded = false;
  routeScrollMemory.clear();
}

export function resetNavigationForTests(): void {
  currentEntry = null;
  registry = {};
  registryLoaded = true;
  routeScrollMemory.clear();
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(NAV_STORAGE_KEY);
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(COURSE_RETURN_PREFIX)) sessionStorage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
}

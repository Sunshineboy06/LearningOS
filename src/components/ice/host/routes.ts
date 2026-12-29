// App-level route wrapper around src/components/navigation.ts.
//
// navigation.ts is not owned by Z2, so the independent reading space (`#/reading`) is parsed/built
// here and App.svelte calls these helpers instead of raw parseHash/routeToHash/canonicalHash.
// Legacy `#/library` and `#/english?tab=read` links are canonicalised in place to the reading
// space; English reading now lives in the shelf's 「英语资料」 folder (`folder=english`).
// `#/sites` stays the full discover page used by the reading space's discover pane.

import {
  canonicalHash,
  parseHash,
  routeToHash,
  routeToPathOnly,
  type EnglishTab,
  type Route as BaseRoute
} from '../../navigation';
import type { IcePageContext } from '../../../lib';

export type ReadingRouteTab = 'daily' | 'shelf' | 'discover' | 'import';
export const READING_ROUTE_TABS: readonly ReadingRouteTab[] = ['daily', 'shelf', 'discover', 'import'];

export type AppRoute =
  | Exclude<BaseRoute, { name: 'english' }>
  | { name: 'english'; tab?: EnglishTab }
  | { name: 'reading'; tab?: ReadingRouteTab; folder?: string };

const FOLDER_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export type AppSectionKey =
  | 'today'
  | 'spaces'
  | 'reading'
  | 'english'
  | 'exam'
  | 'footprints'
  | 'utility'
  | 'settings';

function splitHash(hash: string): { path: string; query: string; params: URLSearchParams } {
  const raw = hash.replace(/^#/, '') || '/';
  const qIndex = raw.indexOf('?');
  const rawPath = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const query = qIndex >= 0 ? raw.slice(qIndex) : '';
  const path = (rawPath.replace(/\/+$/, '') || '/') as string;
  return { path, query, params: new URLSearchParams(query ? query.slice(1) : '') };
}

function normalizeReadingTab(raw: string | null): ReadingRouteTab | undefined {
  const value = raw?.trim().toLowerCase();
  return value === 'daily' || value === 'shelf' || value === 'discover' || value === 'import'
    ? value
    : undefined;
}

function normalizeReadingFolder(raw: string | null | undefined): string | undefined {
  const value = raw?.trim() ?? '';
  return FOLDER_ID_PATTERN.test(value) ? value : undefined;
}

const ENGLISH_READING_HASH = '/reading?tab=shelf&folder=english';

/** Parse an app hash. Legacy /library and /sites land on the independent reading space. */
export function parseAppHash(hash: string): AppRoute {
  const { path, params } = splitHash(hash);
  if (path === '/reading' || path === '/library') {
    const rawTab = params.get('tab')?.trim().toLowerCase();
    const folder = normalizeReadingFolder(params.get('folder'));
    if (path === '/library' && rawTab === 'read') {
      return { name: 'reading', tab: 'shelf', folder: 'english' };
    }
    const tab = normalizeReadingTab(params.get('tab')) ?? (folder ? 'shelf' : undefined);
    return {
      name: 'reading',
      ...(tab ? { tab } : {}),
      ...(folder ? { folder } : {})
    };
  }
  if (path === '/english') {
    const tab = params.get('tab')?.trim().toLowerCase();
    if (tab === 'read') return { name: 'reading', tab: 'shelf', folder: 'english' };
    return parseHash(hash) as AppRoute;
  }
  return parseHash(hash) as AppRoute;
}

/** Build a hash path (without leading '#') for an app route. */
export function appRouteToHash(route: AppRoute): string {
  if (route.name === 'reading') {
    const tab = route.folder && !route.tab ? 'shelf' : route.tab;
    const params: string[] = [];
    if (tab) params.push(`tab=${tab}`);
    if (route.folder) params.push(`folder=${encodeURIComponent(route.folder)}`);
    return params.length > 0 ? `/reading?${params.join('&')}` : '/reading';
  }
  if (route.name === 'library') return '/reading';
  if (route.name === 'english') {
    return routeToHash({
      name: 'english',
      ...(route.tab ? { tab: route.tab as EnglishTab } : {})
    });
  }
  return routeToHash(route as BaseRoute);
}

/** Rewrite legacy hashes in place (no new history entry). */
export function canonicalAppHash(hash: string): string {
  const { path, query, params } = splitHash(hash);
  const tab = params.get('tab')?.trim().toLowerCase();
  if (path === '/english' && tab === 'read') return `#${ENGLISH_READING_HASH}`;
  if (path === '/library') {
    if (tab === 'read') return `#${ENGLISH_READING_HASH}`;
    return `#/reading${query}`;
  }
  if (path === '/reading' && tab === 'read') return `#${ENGLISH_READING_HASH}`;
  return canonicalHash(hash);
}

export function routeToAppPathOnly(route: AppRoute): string {
  if (route.name === 'reading' || route.name === 'library') return '/reading';
  if (route.name === 'english') return '/english';
  return routeToPathOnly(route as BaseRoute);
}

/** Same section grouping App.svelte used before the reading split, plus the reading section. */
export function appRouteSection(r: AppRoute, origin?: string): AppSectionKey | null {
  if (r.name === 'today') return 'today';
  if (r.name === 'reading' || r.name === 'library' || r.name === 'sites') return 'reading';
  if (r.name === 'review' && r.tab === 'cards') return 'spaces';
  if (r.name === 'read') return origin ? appRouteSection(parseAppHash(origin)) ?? 'reading' : 'reading';
  if (r.name === 'words' || r.name === 'review' || r.name === 'english') {
    return 'english';
  }
  if (r.name === 'spaces' || r.name === 'space-detail' || r.name === 'lesson') return 'spaces';
  if (r.name === 'exam') return 'exam';
  if (r.name === 'footprints') return 'footprints';
  if (r.name === 'notifications' || r.name === 'ice-appearance' || r.name === 'search' || r.name === 'convert') return 'utility';
  if (r.name === 'settings' || r.name === 'privacy') return 'settings';
  return null;
}

/** Top-level spaces and their main tabs keep the brand mark instead of a global back button. */
export function isMainAppRoute(r: AppRoute): boolean {
  switch (r.name) {
    case 'today':
    case 'spaces':
    case 'reading':
    case 'library':
    case 'english':
    case 'review':
    case 'words':
    case 'sites':
    case 'settings':
    case 'notifications':
    case 'ice-appearance':
    case 'search':
    case 'convert':
    case 'import':
      return true;
    case 'exam':
      return !r.id && !r.create;
    case 'footprints':
      return !r.noteId && !r.inquiryId && !r.memoryId;
    default:
      return false;
  }
}

/** True for the immersive English Coach workspace (`#/english`). */
export function isEnglishCoachRoute(r: AppRoute): boolean {
  return r.name === 'english';
}

/** True for the English reading shelf (the reading space's English folder) or legacy library routes. */
export function isEnglishReadingRoute(r: AppRoute): boolean {
  return (r.name === 'reading' && r.tab === 'shelf' && r.folder === 'english') || r.name === 'library';
}

/** Page identifier from src/lib/types.ts IcePageContext['page']. */
export function icePageForRoute(r: AppRoute): IcePageContext['page'] {
  switch (r.name) {
    case 'today':
      return 'today';
    case 'spaces':
      return 'courses';
    case 'space-detail':
      return 'space';
    case 'lesson':
      return 'lesson';
    case 'read':
      return 'reader';
    case 'reading':
    case 'sites':
      return 'reading';
    case 'library':
      return 'library';
    case 'english':
      return 'coach';
    case 'exam':
      return 'exam';
    case 'footprints':
      return 'footprints';
    case 'review':
      return 'review';
    case 'words':
      return 'words';
    case 'settings':
    case 'privacy':
      return 'settings';
    case 'search':
      return 'search';
    case 'import':
    case 'convert':
      return 'import';
    // notifications / glass-lab have no dedicated page name in the frozen union.
    default:
      return 'ice';
  }
}

export function titleForAppRoute(r: AppRoute): string {
  switch (r.name) {
    case 'today':
      return '今天';
    case 'reading':
      return '阅读';
    case 'library':
      return '英语 · 书架';
    case 'read':
      return '沉浸阅读';
    case 'spaces':
      return '课程';
    case 'space-detail':
      return '课程详情';
    case 'lesson':
      return '课堂';
    case 'english':
      return '英语训练';
    case 'exam':
      return '备考';
    case 'footprints':
      return '足迹';
    case 'review':
      return r.tab === 'cards' ? '知识闪卡' : '背单词';
    case 'words':
      return '英语词本';
    case 'sites':
      return '发现文章';
    case 'notifications':
      return '消息提醒';
    case 'ice-appearance':
      return 'Ice 形象';
    case 'search':
      return '全局检索';
    case 'convert':
      return '文档转换';
    case 'settings':
      return '系统设置';
    case 'import':
      return '导入文章';
    case 'privacy':
      return '隐私说明';
    case 'glass-lab':
      return '液态玻璃组件';
    case 'android-motion-lab':
      return '动效手感调试台';
  }
}

/** Label shown for "back to source" when the reader was opened from this route. */
export function readerSourceLabel(r: AppRoute): string | undefined {
  if (r.name === 'review') return '复习';
  if (r.name === 'footprints' && r.tab === 'timeline') return '时间线';
  const labels: Partial<Record<AppRoute['name'], string>> = {
    reading: '阅读',
    library: '阅读',
    spaces: '课程',
    'space-detail': '课程',
    lesson: '课堂',
    words: '词本',
    today: '今天',
    english: '英语训练',
    exam: '备考',
    footprints: '足迹',
    search: '检索',
    sites: '发现'
  };
  return labels[r.name];
}

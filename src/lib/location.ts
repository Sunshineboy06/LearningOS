import { getArticleReadability } from './articles';
import { db } from './db';
import type { LearningLocationRecord, PageViewRecord } from './types';

const SECTION_ROUTES_KEY = 'lo.sectionRoutes';
const LAST_LOCATION_KEY = 'lo.lastLearningLocation';

export interface SaveLearningLocationInput {
  route: string;
  label: string;
  spaceId?: string;
  articleId?: string;
  page?: number;
  scrollProgress?: number;
  updatedAt?: number;
}

export interface LocationValidationResult {
  valid: boolean;
  location: LearningLocationRecord | null;
  reason?: 'empty' | 'article_missing' | 'space_missing';
}

export interface RecordPageViewMeta {
  title?: string;
  spaceId?: string;
  articleId?: string;
  durationMs?: number;
  enteredAt?: number;
  leftAt?: number;
}

export interface PageViewRankItem {
  route: string;
  category: string;
  title: string;
  views: number;
  totalDurationMs: number;
  lastVisitedAt: number;
}

export interface PageViewStats {
  days: number;
  totalViews: number;
  uniqueRoutes: number;
  topRoutes: PageViewRankItem[];
  byCategory: Array<{
    category: string;
    label: string;
    views: number;
    totalDurationMs: number;
  }>;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function readSectionMap(): Record<string, string> {
  const raw = readStorage(SECTION_ROUTES_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim()) out[k] = v.trim();
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSectionRoute(section: string, hash: string): void {
  const cleanSection = section.trim();
  const cleanHash = hash.trim();
  if (!cleanSection || !cleanHash) return;
  const map = readSectionMap();
  map[cleanSection] = cleanHash;
  writeStorage(SECTION_ROUTES_KEY, JSON.stringify(map));
}

export function getSectionRoute(section: string): string | null {
  const cleanSection = section.trim();
  if (!cleanSection) return null;
  const map = readSectionMap();
  return map[cleanSection] ?? null;
}

export function saveLastLearningLocation(loc: SaveLearningLocationInput): LearningLocationRecord {
  const record: LearningLocationRecord = {
    route: loc.route.trim(),
    label: loc.label.trim() || '继续上次学习',
    ...(loc.spaceId ? { spaceId: loc.spaceId } : {}),
    ...(loc.articleId ? { articleId: loc.articleId } : {}),
    ...(loc.page !== undefined && Number.isFinite(loc.page) && loc.page >= 1 ? { page: Math.floor(loc.page) } : {}),
    ...(loc.scrollProgress !== undefined && Number.isFinite(loc.scrollProgress)
      ? { scrollProgress: Math.min(1, Math.max(0, loc.scrollProgress)) }
      : {}),
    updatedAt: loc.updatedAt !== undefined && Number.isFinite(loc.updatedAt) ? loc.updatedAt : Date.now()
  };
  writeStorage(LAST_LOCATION_KEY, JSON.stringify(record));
  return record;
}

export function getLastLearningLocation(): LearningLocationRecord | null {
  const raw = readStorage(LAST_LOCATION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LearningLocationRecord> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.route !== 'string' || !parsed.route.trim()) return null;
    if (typeof parsed.label !== 'string' || !parsed.label.trim()) return null;
    return {
      route: parsed.route.trim(),
      label: parsed.label.trim(),
      ...(typeof parsed.spaceId === 'string' && parsed.spaceId ? { spaceId: parsed.spaceId } : {}),
      ...(typeof parsed.articleId === 'string' && parsed.articleId ? { articleId: parsed.articleId } : {}),
      ...(typeof parsed.page === 'number' && Number.isFinite(parsed.page) ? { page: Math.floor(parsed.page) } : {}),
      ...(typeof parsed.scrollProgress === 'number' && Number.isFinite(parsed.scrollProgress)
        ? { scrollProgress: Math.min(1, Math.max(0, parsed.scrollProgress)) }
        : {}),
      updatedAt: typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0
    };
  } catch {
    return null;
  }
}

export function clearLastLearningLocation(): void {
  writeStorage(LAST_LOCATION_KEY, null);
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function inferIdsFromRoute(route: string): { articleId?: string; spaceId?: string } {
  const path = route.replace(/^#/, '').split('?')[0];
  const readMatch = path.match(/^\/read\/([^/]+)/);
  if (readMatch) return { articleId: safeDecodeURIComponent(readMatch[1]) };
  const spaceMatch = path.match(/^\/spaces\/([^/]+)/);
  if (spaceMatch) return { spaceId: safeDecodeURIComponent(spaceMatch[1]) };
  return {};
}

export async function validateLastLearningLocation(
  loc?: LearningLocationRecord | null
): Promise<LocationValidationResult> {
  const target = loc !== undefined ? loc : getLastLearningLocation();
  if (!target) return { valid: false, location: null, reason: 'empty' };

  const inferred = inferIdsFromRoute(target.route);
  const articleId = target.articleId ?? inferred.articleId;
  let spaceId = target.spaceId ?? inferred.spaceId;
  const lecture = target.route.match(/\/lessons\/([^/?#]+)/)?.[1]
    ?? new URLSearchParams(target.route.split('?')[1] ?? '').get('lesson');
  if (lecture) {
    const row = await db.lessons.get(safeDecodeURIComponent(lecture));
    if (!row || row.deletedAt !== undefined || (spaceId && spaceId !== row.spaceId)) {
      return { valid: false, location: null, reason: 'space_missing' };
    }
    spaceId = row.spaceId;
  }

  if (articleId) {
    const article = await db.articleSummaries.get(articleId);
    if (!article || article.deletedAt || (await getArticleReadability(articleId)) !== 'ok') {
      return { valid: false, location: null, reason: 'article_missing' };
    }
  }

  if (spaceId) {
    const space = await db.spaces.get(spaceId);
    if (!space || space.deletedAt) {
      return { valid: false, location: null, reason: 'space_missing' };
    }
  }

  return { valid: true, location: target };
}

const ROUTE_CATEGORIES: Array<{ prefix: string; category: string; label: string }> = [
  { prefix: '/read', category: 'reader', label: '沉浸阅读' },
  { prefix: '/spaces', category: 'spaces', label: '课程' },
  { prefix: '/review', category: 'review', label: '闪卡与复习' },
  { prefix: '/words', category: 'words', label: '生词本' },
  { prefix: '/library', category: 'library', label: '书架资料' },
  { prefix: '/analytics', category: 'analytics', label: '学情分析' },
  { prefix: '/timeline', category: 'timeline', label: '学习足迹' },
  { prefix: '/search', category: 'search', label: '全局检索' },
  { prefix: '/convert', category: 'convert', label: '文档转换' },
  { prefix: '/settings', category: 'settings', label: '设置与备份' },
  { prefix: '/home', category: 'home', label: '学习首页' }
];

function normalizeRoute(route: string): string {
  const cleaned = route.trim().replace(/^#/, '').split('?')[0].replace(/\/+$/, '');
  if (!cleaned) return '/home';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

function classifyRoute(normalizedRoute: string): { category: string; label: string } {
  if (normalizedRoute === '/' || normalizedRoute === '/home') {
    return { category: 'home', label: '学习首页' };
  }
  for (const item of ROUTE_CATEGORIES) {
    if (normalizedRoute === item.prefix || normalizedRoute.startsWith(`${item.prefix}/`)) {
      return { category: item.category, label: item.label };
    }
  }
  return { category: 'other', label: '其他页面' };
}

export async function recordPageView(route: string, meta: RecordPageViewMeta = {}): Promise<PageViewRecord> {
  const normalized = normalizeRoute(route);
  const enteredAt = meta.enteredAt !== undefined && Number.isFinite(meta.enteredAt) ? meta.enteredAt : Date.now();
  const durationMs = meta.durationMs !== undefined && Number.isFinite(meta.durationMs) && meta.durationMs >= 0
    ? Math.round(meta.durationMs)
    : (meta.leftAt !== undefined && meta.leftAt >= enteredAt ? Math.round(meta.leftAt - enteredAt) : undefined);

  const record: PageViewRecord = {
    id: crypto.randomUUID(),
    route: normalized,
    ...(meta.title?.trim() ? { title: meta.title.trim() } : {}),
    ...(meta.spaceId ? { spaceId: meta.spaceId } : {}),
    ...(meta.articleId ? { articleId: meta.articleId } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    enteredAt,
    ...(meta.leftAt !== undefined && Number.isFinite(meta.leftAt) ? { leftAt: meta.leftAt } : {})
  };

  await db.pageViews.add(record);
  return record;
}

export async function getPageViewStats(days = 14, now = Date.now()): Promise<PageViewStats> {
  const windowDays = Math.max(1, Math.min(365, Math.round(days)));
  const cutoff = now - windowDays * 24 * 60 * 60 * 1000;
  const rows = await db.pageViews.where('enteredAt').aboveOrEqual(cutoff).toArray();

  const routeMap = new Map<string, PageViewRankItem>();
  const categoryMap = new Map<string, { category: string; label: string; views: number; totalDurationMs: number }>();

  for (const row of rows) {
    const normalized = normalizeRoute(row.route);
    const { category, label } = classifyRoute(normalized);
    const duration = Math.max(0, row.durationMs ?? 0);

    const existingRoute = routeMap.get(normalized);
    if (existingRoute) {
      existingRoute.views += 1;
      existingRoute.totalDurationMs += duration;
      if (row.enteredAt > existingRoute.lastVisitedAt) {
        existingRoute.lastVisitedAt = row.enteredAt;
        if (row.title) existingRoute.title = row.title;
      }
    } else {
      routeMap.set(normalized, {
        route: normalized,
        category,
        title: row.title || label,
        views: 1,
        totalDurationMs: duration,
        lastVisitedAt: row.enteredAt
      });
    }

    const existingCat = categoryMap.get(category);
    if (existingCat) {
      existingCat.views += 1;
      existingCat.totalDurationMs += duration;
    } else {
      categoryMap.set(category, { category, label, views: 1, totalDurationMs: duration });
    }
  }

  const topRoutes = Array.from(routeMap.values()).sort(
    (a, b) => b.views - a.views || b.totalDurationMs - a.totalDurationMs || b.lastVisitedAt - a.lastVisitedAt
  );
  const byCategory = Array.from(categoryMap.values()).sort(
    (a, b) => b.views - a.views || b.totalDurationMs - a.totalDurationMs
  );

  return {
    days: windowDays,
    totalViews: rows.length,
    uniqueRoutes: routeMap.size,
    topRoutes,
    byCategory
  };
}

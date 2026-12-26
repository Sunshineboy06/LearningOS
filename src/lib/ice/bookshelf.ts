import type { BookshelfProgress, BookshelfSettings, BookshelfDaily, BookshelfItem, ReadingNamespace, ArticleSummary, NewArticle, EnglishPushDirection, EnglishPushPreset } from '../types';
import { createArticle, listArticles, getArticle } from '../articles';
import { formatLocalDate } from '../planner';
import { db } from '../db';
import { isDesktopShell } from '../desktop-env';
import { request, token } from '../storage/api';

const settingsKey = 'ice.bookshelf.settings.v1';
const statusKey = 'ice.bookshelf.status.v5';
const cleanupSnoozeKey = 'lo.reading.push.cleanupSnooze.v1';
const READ_RETENTION_DAYS = 7;
const today = () => formatLocalDate(new Date());

// Default daily reading: People's Daily e-paper (imported as its original PDF pages, not HTML
// current-affairs scraping) plus Sixth Tone's English feed. Fetched only when the daily push checks.
export const PEOPLE_DAILY_EPAPER_SOURCE = 'https://paper.people.com.cn/rmrb/pc/layout/index.html';
/** Only these People's Daily sections are fetched and merged for the daily push. */
export const PEOPLE_DAILY_EPAPER_SECTIONS = ['要闻', '人文', '文化', '国际', '综合'] as const;
const PEOPLE_DAILY_EPAPER_SUMMARY_MARK = '精选要闻/人文/文化/国际/综合';
export const SIXTH_TONE_RSS_SOURCE = 'https://api.sixthtone.com/cont/output/rssApi';
// Each direction ships at least two independent website sources (verified direct 200, no redirect).
// The 3-source pools rotate two different sites per day; dailyLimit stays the hard total cap.
export const ENGLISH_PUSH_PRESETS: Record<EnglishPushDirection, EnglishPushPreset> = {
  cet: {
    label: '四六级',
    summary: '短篇新闻、校园与社会文化，词汇难度贴近四级到六级。',
    sources: [
      'https://www.chinadaily.com.cn/',
      'https://api.sixthtone.com/cont/output/rssApi',
      'https://www.bjreview.com/'
    ]
  },
  kaoyan: {
    label: '考研英语',
    summary: '社科、教育与科技议论文，长难句和论证密度更高。',
    sources: [
      'https://theconversation.com/articles.atom',
      'https://aeon.co/feed.rss',
      'https://psyche.co/feed.rss'
    ]
  },
  toefl: {
    label: '托福',
    summary: '自然科学、历史与科技说明文，学术词汇密度更高。',
    sources: [
      'https://www.quantamagazine.org/feed/',
      'https://www.smithsonianmag.com/rss/latest_articles/',
      'https://news.mit.edu/rss/topic/research'
    ]
  },
  ielts: {
    label: '雅思',
    summary: '环境、社会与文化类学术说明文，贴近雅思阅读题材。',
    sources: [
      'https://theconversation.com/articles.atom',
      'https://aeon.co/feed.rss',
      'https://www.smithsonianmag.com/rss/latest_articles/'
    ]
  }
};
export const ENGLISH_PUSH_DIRECTIONS: EnglishPushDirection[] = ['cet', 'kaoyan', 'toefl', 'ielts'];
const ENGLISH_LIMIT_DEFAULT = 2;
const ENGLISH_LIMIT_MAX = 5;
const MIN_PRESET_ARTICLE_WORDS = 120;

function englishWordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[A-Za-z]/.test(word)).length;
}

function isNonReadingPath(url: string): boolean {
  try {
    return /\/(?:videos?|podcasts?|audio)\//i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function defaultSourcesFor(direction: EnglishPushDirection): string[] {
  return [PEOPLE_DAILY_EPAPER_SOURCE, ...ENGLISH_PUSH_PRESETS[direction].sources];
}
export const DEFAULT_BOOKSHELF_SOURCES = defaultSourcesFor('cet');

const PREVIOUS_CURRENT_DEFAULT_SOURCES = [
  PEOPLE_DAILY_EPAPER_SOURCE,
  SIXTH_TONE_RSS_SOURCE
];

const PREVIOUS_DEFAULT_BOOKSHELF_SOURCES = [
  'https://www.people.com.cn/',
  'https://en.people.cn/',
  'https://www.quantamagazine.org/feed/'
];

const PREVIOUS_QUANTA_DEFAULT_SOURCES = [
  PEOPLE_DAILY_EPAPER_SOURCE,
  'https://www.quantamagazine.org/feed/'
];

const LEGACY_DEFAULT_BOOKSHELF_SOURCES = [
  'https://www.ruanyifeng.com/blog/',
  'https://language.chinadaily.com.cn/',
  'https://theconversation.com/global',
  'https://sspai.com/',
  'https://www.21voa.com/'
];

const RETIRED_DEFAULT_HOSTS = [
  'people.com.cn', 'ruanyifeng.com', 'chinadaily.com.cn', 'theconversation.com', 'sspai.com', 'solidot.org', '21voa.com', 'quantamagazine.org'
];

const OLD_FEED_DEFAULTS = [
  'https://www.ruanyifeng.com/blog/atom.xml',
  'https://language.chinadaily.com.cn/',
  'https://theconversation.com/global/articles.atom',
  'https://sspai.com/feed',
  'https://www.solidot.org/index.rss'
];

function sameSourceSet(sources: string[], defaults: string[]) {
  return sources.length === defaults.length && defaults.every(source => sources.includes(source));
}

function activeSourceHosts(sources: string[]) {
  return sources.map(source => hostKey(source)).filter(Boolean);
}

function isRetiredDefaultPush(url: string, activeHosts: string[]) {
  const host = hostKey(url);
  if (!host || !RETIRED_DEFAULT_HOSTS.some(retired => sameSite(host, retired))) return false;
  return !activeHosts.some(active => sameSite(host, active));
}

function normalizeDirection(value: unknown): EnglishPushDirection | undefined {
  return typeof value === 'string' && (ENGLISH_PUSH_DIRECTIONS as string[]).includes(value)
    ? value as EnglishPushDirection
    : undefined;
}

function normalizeEnglishLimit(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= ENGLISH_LIMIT_MAX ? parsed : undefined;
}

async function defaultExamDirection(): Promise<EnglishPushDirection> {
  try {
    const row = await db.metadata.get('vocab.goalState');
    const parsed = row?.value ? JSON.parse(row.value) as { goals?: unknown } : null;
    if (Array.isArray(parsed?.goals)) {
      for (const goal of parsed.goals) {
        if (goal === 'cet4' || goal === 'cet6') return 'cet';
        if (goal === 'kaoyan' || goal === 'toefl' || goal === 'ielts') return goal;
      }
    }
  } catch { /* Fall back to the default direction. */ }
  return 'cet';
}

// Browser fetch does not expose resolved addresses. Reject literals, local suffixes
// and common wildcard DNS aliases both on configuration and on every refresh.
function publicHostname(host: string) {
  host = host.toLowerCase();
  if (host.length > 253 || !/\.[a-z]{2,}$/.test(host)) return false;
  const labels = host.split('.');
  if (labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return false;
  if (labels.some(label => ['localhost', 'localdomain', 'loopback'].includes(label))) return false;
  if (/\.(?:local|lan|internal|home|arpa|corp|intranet|private|localnet|onion|invalid)$/.test(host)) return false;
  if (/(?:^|\.)(?:nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me|localhost\.direct|vcap\.me|local\.gd|traefik\.me)$/.test(host)) return false;
  return !/(?:^|[.-])(?:\d{1,3}[.-]){3}\d{1,3}(?:[.-]|$)/.test(host);
}

function normalize(value: string) {
  const url = new URL(value);
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
    !publicHostname(host) ||
    url.search || value.length > 2048) throw new Error('请使用不含查询参数的公开 HTTPS 正文链接');
  url.hash = '';
  return url.href;
}

// Article/feed entry links discovered inside a source may carry query strings (common on news
// sites), but still stay public HTTPS/HTTP and credential-free. Used only for discovered entries.
function normalizeArticleUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (!publicHostname(url.hostname) || url.href.length > 2048) return null;
    const host = url.hostname.toLowerCase();
    const sixthToneId = /^\/news\/(\d+)(?:\/|$)/.exec(url.pathname)?.[1];
    if (sixthToneId && (host === 'sixthtone.com' || host === 'www.sixthtone.com')) {
      return `https://www.sixthtone.com/news/${sixthToneId}`;
    }
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function sameRequestedUrl(a: string, b: string) {
  try {
    const left = new URL(a);
    const right = new URL(b);
    left.hash = '';
    right.hash = '';
    return left.href === right.href;
  } catch {
    return false;
  }
}

export async function getBookshelfSettings(): Promise<BookshelfSettings> {
  const row = await db.metadata.get(settingsKey);
  const fallbackDirection = await defaultExamDirection();
  const fallbackSources = defaultSourcesFor(fallbackDirection);
  if (!row?.value) {
    return {
      enabled: true,
      sources: fallbackSources,
      dailyLimit: 3,
      englishExam: fallbackDirection,
      englishLimit: ENGLISH_LIMIT_DEFAULT
    };
  }
  try {
    const stored = JSON.parse(row.value) as Partial<BookshelfSettings>;
    const sources = Array.isArray(stored.sources) ? stored.sources.filter((s): s is string => typeof s === 'string') : [];
    const cleanedSources = sources.filter((source) => {
      const host = hostKey(source);
      return host !== 'en.people.cn' && !host.endsWith('.en.people.cn');
    });
    const outdatedDefaults = sameSourceSet(sources, LEGACY_DEFAULT_BOOKSHELF_SOURCES) ||
      sameSourceSet(sources, OLD_FEED_DEFAULTS) ||
      sameSourceSet(sources, PREVIOUS_DEFAULT_BOOKSHELF_SOURCES) ||
      sameSourceSet(sources, PREVIOUS_QUANTA_DEFAULT_SOURCES) ||
      sameSourceSet(sources, PREVIOUS_CURRENT_DEFAULT_SOURCES);
    const direction = normalizeDirection(stored.englishExam) ?? fallbackDirection;
    const englishLimit = normalizeEnglishLimit(stored.englishLimit) ?? ENGLISH_LIMIT_DEFAULT;
    const directionSources = defaultSourcesFor(direction);
    const next: BookshelfSettings = {
      enabled: typeof stored.enabled === 'boolean' ? stored.enabled : true,
      dailyLimit: Number.isInteger(stored.dailyLimit) ? Number(stored.dailyLimit) : 3,
      sources: outdatedDefaults ? directionSources : (cleanedSources.length ? cleanedSources : directionSources),
      englishExam: direction,
      englishLimit
    };
    const sourcesChanged = outdatedDefaults || cleanedSources.length !== sources.length;
    const directionChanged = normalizeDirection(stored.englishExam) !== direction;
    const limitChanged = normalizeEnglishLimit(stored.englishLimit) !== englishLimit;
    if (sourcesChanged || directionChanged || limitChanged) {
      await db.metadata.put({ key: settingsKey, value: JSON.stringify(next) });
      if (sourcesChanged) await db.metadata.delete(statusKey);
    }
    return next;
  } catch {
    return {
      enabled: true,
      sources: fallbackSources,
      dailyLimit: 3,
      englishExam: fallbackDirection,
      englishLimit: ENGLISH_LIMIT_DEFAULT
    };
  }
}
export async function setBookshelfSettings(settings: BookshelfSettings) {
  if (typeof settings.enabled !== 'boolean' || !Number.isInteger(settings.dailyLimit) || settings.dailyLimit < 1 ||
    settings.dailyLimit > 20 || !Array.isArray(settings.sources) || settings.sources.length > 50) throw new Error('请检查推送设置');
  const direction = settings.englishExam === undefined ? 'cet' : normalizeDirection(settings.englishExam);
  const englishLimit = settings.englishLimit === undefined ? ENGLISH_LIMIT_DEFAULT : normalizeEnglishLimit(settings.englishLimit);
  if (!direction || !englishLimit) throw new Error('请检查推送设置');
  const next: BookshelfSettings = {
    enabled: settings.enabled,
    dailyLimit: settings.dailyLimit,
    sources: [...new Set(settings.sources.map(normalize))],
    englishExam: direction,
    englishLimit
  };
  await db.metadata.put({ key: settingsKey, value: JSON.stringify(next) });
  return next;
}
export async function listReadingArticles(namespace: ReadingNamespace = 'reading'): Promise<ArticleSummary[]> {
  const all = await listArticles();
  return all.filter(a => !a.spaceId && (a.readingNamespace ?? (a.role === 'english-reading' ? 'english' : 'reading')) === namespace);
}
function preferences(kind: 'saved' | 'dismissed') {
  const key = 'lo.reading.push.' + kind + '.v1';
  let values: string[] = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(parsed)) values = parsed.filter(v => typeof v === 'string');
  } catch { /* Display offline articles even without storage. */ }
  return { key, items: new Set(values) };
}
async function toggle(articleId: string, kind: 'saved' | 'dismissed', enabled: boolean) {
  const article = await getArticle(articleId);
  if (!article?.dailyPush || article.spaceId) return false;
  const { key, items } = preferences(kind);
  const id = article.dailyPush.contentHash || articleId;
  if (enabled) items.add(id); else items.delete(id);
  localStorage.setItem(key, JSON.stringify([...items]));
  return true;
}
export const saveBookshelfItem = (articleId: string, saved = true) => toggle(articleId, 'saved', saved);
export const dismissBookshelfItem = (articleId: string, dismissed = true) => toggle(articleId, 'dismissed', dismissed);
type PushedItemFields = Omit<BookshelfItem, 'articleId'>;

function isEpaperPushItem(push: Partial<Pick<BookshelfItem, 'source' | 'url'>>): boolean {
  return push.source === '人民日报电子版' || (typeof push.url === 'string' && isPeopleEpaperUrl(push.url));
}

function isFullEpaperItem(push: PushedItemFields): boolean {
  return push.source === '人民日报电子版' && /^人民日报 .*（\d+版）$/.test(push.title);
}

function isSelectedEpaperItem(push: PushedItemFields): boolean {
  return isFullEpaperItem(push) && push.summary.includes(PEOPLE_DAILY_EPAPER_SUMMARY_MARK);
}

function isLegacyFullEpaperItem(push: PushedItemFields): boolean {
  return isFullEpaperItem(push) && !isSelectedEpaperItem(push);
}

function isSingleEpaperItem(push: PushedItemFields): boolean {
  return push.source === '人民日报电子版' && /^人民日报 .*第\d+版/.test(push.title);
}

function epaperIssueKey(push: PushedItemFields): string {
  return push.publishedAt?.slice(0, 10) || push.title;
}

function localDateNumber(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const value = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(value) ? Math.floor(value / 86400000) : null;
}

function readCleanupSnooze(): Record<string, string> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const parsed = JSON.parse(localStorage.getItem(cleanupSnoozeKey) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function writeCleanupSnooze(value: Record<string, string>) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(cleanupSnoozeKey, JSON.stringify(value));
  } catch {
    // Storage is only a convenience for the prompt; deletion rules still apply.
  }
}

async function permanentlyDeleteDailyArticle(articleId: string) {
  const [{ deleteArticle }, { purgeTrashItem }] = await Promise.all([
    import('../articles'),
    import('../trash')
  ]);
  await deleteArticle(articleId);
  await purgeTrashItem('article:' + articleId);
}

/** Delete expired unread/dismissed pushes; keep read ones for confirmation up to 7 days. */
async function cleanupExpiredDailyPushes(articles: ArticleSummary[]): Promise<BookshelfItem[]> {
  const todayDate = today();
  const todayNumber = localDateNumber(todayDate);
  if (todayNumber === null) return [];
  const saved = preferences('saved').items;
  const dismissed = preferences('dismissed').items;
  const snooze = readCleanupSnooze();
  const pending: BookshelfItem[] = [];
  const deleteIds: string[] = [];
  for (const article of articles) {
    const push = article.dailyPush;
    if (!push) continue;
    const pushNumber = localDateNumber(push.date);
    if (pushNumber === null) continue;
    const ageDays = todayNumber - pushNumber;
    if (ageDays < 1) continue;
    const key = push.contentHash || article.id;
    if (saved.has(key)) continue;
    if (dismissed.has(key)) {
      deleteIds.push(article.id);
      continue;
    }
    const read =
      (article.progress ?? 0) > 0.0001 ||
      (article.lastPage ?? 1) > 1 ||
      article.studyStatus === 'completed';
    if (!read || ageDays >= READ_RETENTION_DAYS) {
      deleteIds.push(article.id);
      continue;
    }
    if (snooze[article.id] === todayDate) continue;
    pending.push({ ...push, articleId: article.id, saved: false });
  }
  for (const id of deleteIds) {
    await permanentlyDeleteDailyArticle(id).catch(() => {});
    delete snooze[id];
  }
  if (!deleteIds.length) {
    // Prune snooze entries for articles that no longer exist.
    const liveIds = new Set(articles.map((article) => article.id));
    for (const id of Object.keys(snooze)) {
      if (!liveIds.has(id)) delete snooze[id];
    }
  }
  writeCleanupSnooze(snooze);
  pending.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  return pending;
}

export async function confirmDeleteExpiredDailyPushes(articleIds: string[]): Promise<void> {
  const snooze = readCleanupSnooze();
  for (const id of [...new Set(articleIds)]) {
    await permanentlyDeleteDailyArticle(id).catch(() => {});
    delete snooze[id];
  }
  writeCleanupSnooze(snooze);
}

export async function snoozeExpiredDailyPushes(articleIds: string[]): Promise<void> {
  const date = today();
  const snooze = readCleanupSnooze();
  for (const id of [...new Set(articleIds)]) snooze[id] = date;
  writeCleanupSnooze(snooze);
}

export async function getBookshelfDaily(): Promise<BookshelfDaily> {
  const date = today();
  const [settings, row, articles] = await Promise.all([getBookshelfSettings(), db.metadata.get(statusKey), listReadingArticles()]);
  const expiredRead = await cleanupExpiredDailyPushes(articles);
  const status: { lastPushDate?: string; errors: string[]; } = row?.value ? JSON.parse(row.value) : { errors: [] };
  const saved = preferences('saved').items;
  const dismissed = preferences('dismissed').items;
  const legacyHomepageUrls = new Set(LEGACY_DEFAULT_BOOKSHELF_SOURCES);
  const activeHosts = activeSourceHosts(settings.sources);
  const activeDirection = settings.englishExam ?? 'cet';
  const fullIssueKeys = new Set(
    articles
      .filter((a) => a.dailyPush?.date === date && isFullEpaperItem(a.dailyPush))
      .map((a) => epaperIssueKey(a.dailyPush!))
  );
  return {
    date, enabled: settings.enabled, lastPushDate: status.lastPushDate, errors: status.lastPushDate === date ? status.errors : [],
    expiredRead,
    items: articles.flatMap(a => {
      const push = a.dailyPush;
      if (!push || push.date !== date || dismissed.has(push.contentHash) ||
        legacyHomepageUrls.has(push.url) || isRetiredDefaultPush(push.url, activeHosts)) return [];
      // Pushes saved before exam directions existed count as legacy CET English pushes.
      const directionMatches = isEpaperPushItem(push) || (push.examDirection ?? 'cet') === activeDirection;
      if (!directionMatches) return [];
      if (isSingleEpaperItem(push) && fullIssueKeys.has(epaperIssueKey(push))) return [];
      // Older builds merged every edition; hide those so only the selected sections remain.
      if (isLegacyFullEpaperItem(push)) return [];
      return [{ ...push, articleId: a.id, saved: saved.has(push.contentHash) }];
    })
  };
}
async function hash(text: string) {
  const bytes = new TextEncoder().encode(text.normalize('NFKC').replace(/\s+/g, ' ').trim());
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), v => v.toString(16).padStart(2, '0')).join('');
}

// Only the exact configured page (or an article link discovered on it). No credentials,
// redirects, linked assets or scripts.
const PLAIN_BROWSER_FETCH_MESSAGE = '当前打开方式没有本地抓取服务，已跳过外站抓取；请在桌面版中刷新今日推送。';

// Plain web pages have no desktop/local-service fetch proxy and cannot reliably read other
// sites (CORS). Tests stub global fetch directly to stand in for that proxy.
function canFetchExternalPages(): boolean {
  return typeof window === 'undefined' || isDesktopShell() || Boolean(token()) || import.meta.env.MODE === 'test';
}

async function fetchPage(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  if (typeof window !== 'undefined' && (isDesktopShell() || token())) {
    // The desktop WebView keeps CSP local-only; route this user-configured fetch through the
    // authenticated local data service with strict single-page (no redirect) semantics.
    const response = await request('/web-import', {
      method: 'POST',
      body: JSON.stringify({ url, strict: true }),
      signal: combined
    });
    if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      throw new Error('页面不可读');
    }
    const page = (await response.json()) as { url?: unknown; html?: unknown };
    if (typeof page.url !== 'string' || typeof page.html !== 'string') throw new Error('页面不可读');
    if (!sameRequestedUrl(page.url, url)) throw new Error('页面不可读');
    if (new TextEncoder().encode(page.html).byteLength > 2 * 1024 * 1024) throw new Error('页面过大');
    return page.html;
  }
  if (!canFetchExternalPages()) throw new Error(PLAIN_BROWSER_FETCH_MESSAGE);
  const response = await fetch(url, {
    signal: combined,
    redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { Accept: 'text/html,application/xhtml+xml,application/xml,application/rss+xml,application/atom+xml,text/xml;q=0.9,*/*;q=0.5' }
  });
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (!response.ok || response.redirected || (response.url && !sameRequestedUrl(response.url, url)) || !response.body ||
    !(type.startsWith('text/html') || type.includes('xml') || type.includes('rss') || type.includes('atom') || type.startsWith('text/plain'))) {
    throw new Error('页面不可读');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, html = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) throw new Error('页面过大');
      html += decoder.decode(value, { stream: true });
    }
    return html + decoder.decode();
  } finally { await reader.cancel().catch(() => { }); }
}

export function isPeopleEpaperUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return /(?:^|\.)paper\.people\.com\.cn$/i.test(url.hostname) && /^\/rmrb(?:\/|$)/i.test(url.pathname);
  } catch {
    return false;
  }
}

function issueDateLabel(dateKey: string): string {
  const year = dateKey.slice(0, 4);
  const month = Number(dateKey.slice(4, 6));
  const day = Number(dateKey.slice(6, 8));
  return `${year}年${month}月${day}日`;
}

function issueDateIso(dateKey: string): string {
  return `${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}`;
}

export interface EpaperEdition {
  url: string;
  title: string;
  issueDate: string;
  page: number;
  label: string;
}

/** True when an edition's label names one of the selected sections (要闻/人文/文化/国际/综合). */
export function isSelectedPeopleEpaperSection(label: string): boolean {
  const section = cleanText(label).replace(/^第\s*\d+\s*版[\s:：·\-—]*/, '');
  return PEOPLE_DAILY_EPAPER_SECTIONS.some((name) => section.startsWith(name));
}

/** Latest date's page (edition) links from the People's Daily e-paper layout index. */
export function parsePeopleEpaperLayout(html: string, pageUrl: string): EpaperEdition[] {
  const byDate = new Map<string, Map<number, EpaperEdition>>();
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeEntities(match[1]);
    let resolved: URL;
    try { resolved = new URL(href, pageUrl); } catch { continue; }
    if (!isPeopleEpaperUrl(resolved.href)) continue;
    const path = /\/layout\/(\d{6})\/(\d{2})\/node_(\d+)\.html$/i.exec(resolved.pathname);
    if (!path) continue;
    const dateKey = `${path[1]}${path[2]}`;
    const page = Number(path[3]);
    if (!Number.isInteger(page) || page < 1) continue;
    const label = cleanText(match[2]) || `第${String(page).padStart(2, '0')}版`;
    const title = `人民日报 ${issueDateLabel(dateKey)} ${label}`;
    let pages = byDate.get(dateKey);
    if (!pages) { pages = new Map(); byDate.set(dateKey, pages); }
    if (!pages.has(page)) {
      pages.set(page, {
        url: normalizeArticleUrl(resolved.href) ?? resolved.href,
        title,
        issueDate: issueDateIso(dateKey),
        page,
        label
      });
    }
  }
  const latest = [...byDate.keys()].sort().at(-1);
  if (!latest) return [];
  const all = [...byDate.get(latest)!.values()].sort((a, b) => a.page - b.page);
  const selected = all.filter((edition) => isSelectedPeopleEpaperSection(edition.label));
  return selected.length ? selected : all;
}

/** Resolve the PDF download link on a People's Daily e-paper page. */
export function extractPeopleEpaperPdfUrl(html: string, pageUrl: string): string | null {
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+\.pdf(?:\?[^"']*)?)["'][^>]*>/gi)) {
    const href = decodeEntities(match[1]);
    try {
      const resolved = new URL(href, pageUrl);
      if (isPeopleEpaperUrl(resolved.href)) return resolved.href;
    } catch { /* Keep looking. */ }
  }
  return null;
}

function epaperTitleFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const date = /\/(\d{6})\/(\d{2})\/node_(\d+)\.html$/i.exec(pathname);
    if (date) return `人民日报 ${issueDateLabel(`${date[1]}${date[2]}`)} 第${String(Number(date[3])).padStart(2, '0')}版`;
    const pdf = /\/(\d{6})\/(\d{2})\//.exec(pathname);
    if (pdf) return `人民日报 ${issueDateLabel(`${pdf[1]}${pdf[2]}`)} 电子版`;
  } catch { /* Fall through. */ }
  return '人民日报电子版';
}

function looksLikePdfBytes(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 5) return false;
  const head = new Uint8Array(bytes, 0, 5);
  return head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 && head[4] === 0x2d;
}

async function fetchPdfBytes(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const timeout = AbortSignal.timeout(60000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let bytes: ArrayBuffer;
  if (typeof window !== 'undefined' && (isDesktopShell() || token())) {
    const response = await request('/web-import', {
      method: 'POST',
      body: JSON.stringify({ url, strict: true }),
      signal: combined
    });
    const type = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (type.includes('application/json')) throw new Error('不是 PDF 文件');
    const length = Number(response.headers.get('content-length') ?? 0);
    if (length > 64 * 1024 * 1024) throw new Error('PDF 文件过大');
    bytes = await response.arrayBuffer();
  } else {
    if (!canFetchExternalPages()) throw new Error(PLAIN_BROWSER_FETCH_MESSAGE);
    const response = await fetch(url, {
      signal: combined,
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/pdf,application/octet-stream;q=0.8,*/*;q=0.5' }
    });
    const type = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (!response.ok || response.redirected || (response.url && !sameRequestedUrl(response.url, url)) ||
      !(type.includes('pdf') || type.includes('octet-stream'))) {
      throw new Error('PDF 不可读');
    }
    const length = Number(response.headers.get('content-length') ?? 0);
    if (length > 64 * 1024 * 1024) throw new Error('PDF 文件过大');
    bytes = await response.arrayBuffer();
  }
  if (!looksLikePdfBytes(bytes)) throw new Error('不是有效的 PDF 文件');
  if (bytes.byteLength > 64 * 1024 * 1024) throw new Error('PDF 文件过大');
  return bytes;
}

function pdfFileName(url: string, fallback: string): string {
  try {
    const raw = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
    const decoded = decodeURIComponent(raw);
    return /\.pdf$/i.test(decoded) ? decoded : `${fallback}.pdf`;
  } catch {
    return `${fallback}.pdf`;
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

interface PushCandidate {
  url: string;
  title: string;
  summary: string;
  publishedAt?: string;
  /** Already-fetched HTML when the configured source itself is the article. */
  html?: string;
  /** An e-paper page/PDF that must be fetched and imported as a PDF article. */
  epaper?: boolean;
  /** All editions of one e-paper issue; merged into one multi-page PDF. */
  epaperIssue?: EpaperEdition[];
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function cleanText(text: string): string {
  const withoutTags = text.replace(/<[^>]+>/g, ' ');
  // Some feeds double-encode HTML inside CDATA (`&lt;p&gt;...`); strip again after decoding.
  return decodeEntities(withoutTags).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function cdataText(text: string): string {
  const trimmed = text.trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(trimmed);
  return cdata ? cdata[1] : trimmed;
}

function tagText(block: string, names: string[]): string {
  for (const name of names) {
    const match = new RegExp('<(' + name.replace(':', '\\:') + ')(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name.replace(':', '\\:') + '>', 'i').exec(block);
    if (match) return cdataText(match[2]);
  }
  return '';
}

function feedLink(block: string): string {
  let preferred = '';
  let fallback = '';
  for (const match of block.matchAll(/<link\b([^>]*?)(?:\/>|>([\s\S]*?)<\/link>)/gi)) {
    const attrs = match[1] ?? '';
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase() ?? '';
    if (href) {
      const value = decodeEntities(href.trim());
      if (rel === 'alternate' && !preferred) preferred = value;
      else if (rel !== 'self' && rel !== 'enclosure' && rel !== 'replies' && !fallback) fallback = value;
    } else if (match[2] && !fallback) {
      const value = decodeEntities(cdataText(match[2])).trim();
      if (value) fallback = value;
    }
  }
  if (!preferred && !fallback) {
    const guid = cleanText(tagText(block, ['guid', 'id']));
    if (/^https?:\/\//i.test(guid)) fallback = guid;
  }
  return preferred || fallback;
}

export function looksLikeFeedDocument(text: string): boolean {
  const head = text.slice(0, 4096).trimStart();
  return /^<\?xml\b/i.test(head) || /<(?:rss|feed|rdf:RDF)\b/i.test(head);
}

export function parseFeedCandidates(xml: string, feedUrl: string): PushCandidate[] {
  const out: PushCandidate[] = [];
  const seen = new Set<string>();
  for (const match of xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const block = match[2];
    const link = feedLink(block);
    if (!link) continue;
    let resolved: string | null = null;
    try { resolved = normalizeArticleUrl(new URL(link, feedUrl).href); } catch { /* ignore invalid link */ }
    if (!resolved || seen.has(resolved)) continue;
    seen.add(resolved);
    const rawTitle = cleanText(tagText(block, ['title', 'media:title']));
    const rawSummary = cleanText(tagText(block, ['description', 'summary', 'content:encoded', 'content']))
      .replace(/\s*(?:查看全文|阅读全文|Read more)\s*$/i, '');
    const published = cleanText(tagText(block, ['pubDate', 'published', 'updated', 'dc:date']));
    out.push({
      url: resolved,
      title: rawTitle.slice(0, 200),
      summary: rawSummary.slice(0, 260),
      ...(published ? { publishedAt: published } : {})
    });
    if (out.length >= 16) break;
  }
  return out;
}

function hostKey(value: string): string {
  try { return new URL(value).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

function sameSite(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

const SKIP_LINK_PATH = /\/(?:tag|tags|category|categories|author|authors|about|contact|privacy|terms|login|signin|signup|register|search|rss|feed|subscribe|download|app|apps|user|member|account|advertise|help|faq)(?:\/|$)/i;
const SKIP_LINK_EXT = /\.(?:css|js|mjs|json|map|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|eot|zip|rar|7z|mp3|mp4|webm|avi|mov|apk|exe|dmg|msi|xml|rss|atom|pdf)(?:$|\?)/i;
const ARTICLE_LINK_HINT = /(?:\/a\/\d{6}\/\d{2}\/|\/article|\/articles|\/post|\/posts|\/story|\/news|\/blog\/\d{4}|\/\d{4}\/\d{1,2}\/\d{1,2}|\d{4,})/i;

function linkDateKey(path: string): number {
  for (const pattern of [
    /\/(20\d{2})\/(\d{1,2})\/(\d{1,2})(?:\/|$)/,
    /\/(20\d{2})(\d{2})\/(\d{1,2})(?:\/|$)/,
    /\/(20\d{2})\/(\d{2})(\d{2})(?:\/|$)/,
    /\/(20\d{2})(\d{2})(\d{2})(?:\/|$)/
  ]) {
    const match = pattern.exec(path);
    if (!match) continue;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return year * 10000 + month * 100 + day;
  }
  return 0;
}

export function extractHtmlCandidates(html: string, pageUrl: string): PushCandidate[] {
  if (typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const baseHref = doc.querySelector('base[href]')?.getAttribute('href') || pageUrl;
  let base = baseHref;
  try { base = new URL(baseHref, pageUrl).href; } catch { /* keep page url */ }
  const titleOfPage = cleanText(doc.querySelector('title')?.textContent ?? '') || cleanText(doc.querySelector('h1')?.textContent ?? '');
  const description = (doc.querySelector('meta[name="description"]')?.getAttribute('content') ??
    doc.querySelector('meta[property="og:description"]')?.getAttribute('content') ?? '').trim();
  const ogType = doc.querySelector('meta[property="og:type"]')?.getAttribute('content')?.toLowerCase() ?? '';
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || pageUrl;
  // A configured article page (or fixture) should keep itself as the first candidate.
  const selfCandidate = ogType === 'article' || Boolean(doc.querySelector('article')) || /\/(?:a\/\d{6}\/\d{2}\/|p\/|post\/|article\/).+/i.test(new URL(canonical).pathname)
    ? { url: normalizeArticleUrl(pageUrl) ?? pageUrl, title: titleOfPage.slice(0, 200), summary: cleanText(description).slice(0, 260), html }
    : null;

  const scored: Array<{ candidate: PushCandidate; score: number; order: number; dateKey: number }> = [];
  const pageHost = hostKey(pageUrl);
  const seen = new Set<string>();
  let order = 0;
  for (const anchor of doc.querySelectorAll('a[href]')) {
    const rawHref = anchor.getAttribute('href')?.trim() ?? '';
    if (!rawHref || /^(?:#|javascript:|mailto:|tel:)/i.test(rawHref)) continue;
    let url: URL;
    try { url = new URL(rawHref, base); } catch { continue; }
    if (!['http:', 'https:'].includes(url.protocol)) continue;
    const resolved = normalizeArticleUrl(url.href);
    if (!resolved) continue;
    if (!sameSite(hostKey(resolved), pageHost)) continue;
    url = new URL(resolved);
    const path = url.pathname;
    if (path === '/' || path === '') continue;
    if (SKIP_LINK_PATH.test(path) || SKIP_LINK_EXT.test(path)) continue;
    if (/\/index\.(?:html?|shtml)$/i.test(path) || /^\/\d+(?:\/\d+)*\/?$/.test(path)) continue;
    if (sameRequestedUrl(resolved, pageUrl) || sameRequestedUrl(resolved, canonical)) continue;
    if (seen.has(resolved)) continue;
    const label = cleanText(anchor.textContent ?? '') || cleanText(anchor.getAttribute('title') ?? '') || cleanText(anchor.getAttribute('aria-label') ?? '');
    if (!label || label.length < 3) continue;
    if (/^(?:首页|主页|更多|登录|注册|关于|订阅|下载|搜索|标签|分类|上一篇|下一篇|返回|English|中文|APP|客户端|Home|More|Login|Sign in|Sign up)$/i.test(label)) continue;
    let score = 0;
    if (ARTICLE_LINK_HINT.test(path)) score += 4;
    if (/\.(?:html?|shtml)$/i.test(path)) score += 3;
    if (label.length >= 8) score += 2;
    else if (label.length >= 5) score += 1;
    if (/\d{4,}/.test(path + url.search)) score += 2;
    if (url.search) score -= 1;
    if (anchor.closest('nav, header, footer, aside')) score -= 2;
    if (score <= 0) continue;
    seen.add(resolved);
    scored.push({
      score,
      order: order++,
      dateKey: linkDateKey(path),
      candidate: { url: resolved, title: label.slice(0, 200), summary: '' }
    });
  }
  scored.sort((a, b) => b.dateKey - a.dateKey || b.score - a.score || a.order - b.order);
  const links = scored.slice(0, 12).map(item => item.candidate);
  return [...(selfCandidate ? [selfCandidate] : []), ...links];
}

async function loadSourceCandidates(source: string, signal?: AbortSignal): Promise<PushCandidate[]> {
  const target = normalize(source);
  if (isPeopleEpaperUrl(target)) {
    if (/\.pdf(?:\?|$)/i.test(target) || /\/node_\d+\.html$/i.test(new URL(target).pathname)) {
      return [{
        url: target,
        title: epaperTitleFromUrl(target),
        summary: '人民日报电子版 PDF',
        publishedAt: target.match(/\/(\d{4})(\d{2})\/(\d{2})\//)?.slice(1).join('-'),
        epaper: true
      }];
    }
    const html = await fetchPage(target, signal);
    const editions = parsePeopleEpaperLayout(html, target);
    if (!editions.length) throw new Error('empty');
    if (editions.length === 1) {
      const only = editions[0];
      return [{
        url: only.url,
        title: only.title,
        summary: `人民日报电子版 PDF · ${only.label}`,
        publishedAt: only.issueDate,
        epaper: true
      }];
    }
    const first = editions[0];
    return [{
      url: first.url,
      title: `人民日报 ${issueDateLabel(first.issueDate.replace(/-/g, ''))}（${editions.length}版）`,
      summary: `人民日报电子版 PDF · ${PEOPLE_DAILY_EPAPER_SUMMARY_MARK} · 共 ${editions.length} 版`,
      publishedAt: first.issueDate,
      epaper: true,
      epaperIssue: editions
    }];
  }
  const html = await fetchPage(target, signal);
  const candidates = looksLikeFeedDocument(html)
    ? parseFeedCandidates(html, target)
    : extractHtmlCandidates(html, target);
  if (!candidates.length) throw new Error('empty');
  return candidates;
}

let refreshing: Promise<BookshelfDaily> | undefined;
const listeners = new Set<(e: BookshelfProgress) => void>();
function report(event: BookshelfProgress) {
  for (const listener of listeners) {
    try { listener({ ...event }); } catch { /* An observer cannot abort ingestion. */ }
  }
}
let pendingForceRefresh = false;
export function refreshBookshelf(options: { force?: boolean; signal?: AbortSignal; onProgress?: (e: BookshelfProgress) => void; } = {}) {
  if (options.onProgress) listeners.add(options.onProgress);
  if (refreshing) {
    if (options.force) pendingForceRefresh = true;
    return refreshing.finally(() => {
      if (options.onProgress) listeners.delete(options.onProgress);
    });
  }
  // A forced request (for example after switching exam direction) waits for the in-flight
  // refresh and then runs again with the latest settings instead of being dropped.
  const run = (async () => {
    let result = await refresh(options);
    while (pendingForceRefresh) {
      pendingForceRefresh = false;
      result = await refresh({ force: true });
    }
    return result;
  })().finally(() => {
    pendingForceRefresh = false;
    refreshing = undefined;
    if (options.onProgress) listeners.delete(options.onProgress);
  });
  refreshing = run;
  return run;
}
export async function importBookshelfUrl(url: string, signal?: AbortSignal) {
  const target = normalize(url);
  const settings = await getBookshelfSettings();
  if (!settings.enabled || !settings.sources.includes(target)) return;
  if (refreshing) await refreshing;
  const existing = await getBookshelfDaily();
  const prior = existing.items.find(i => i.url === target);
  if (prior) return prior;
  if (refreshing) return;
  pendingForceRefresh = false;
  refreshing = refresh({ force: true, signal, target }).finally(() => { refreshing = undefined; });
  return (await refreshing).items.find(i => i.url === target);
}
async function refresh({ force, signal, target }: { force?: boolean; signal?: AbortSignal; target?: string; }) {
  report({ phase: 'check' });
  const current = await getBookshelfDaily();
  const config = await getBookshelfSettings();
  const activeDirection = config.englishExam ?? 'cet';
  let statusDirection = '';
  try {
    const raw = (await db.metadata.get(statusKey))?.value;
    statusDirection = raw ? String((JSON.parse(raw) as { direction?: unknown }).direction ?? '') : '';
  } catch { /* A corrupt status only costs one extra check. */ }
  if (!current.enabled || (!force && current.lastPushDate === current.date && statusDirection === activeDirection)) {
    report({ phase: 'done' });
    return current;
  }
  if (!canFetchExternalPages()) {
    const errors = [PLAIN_BROWSER_FETCH_MESSAGE];
    await db.metadata.put({ key: statusKey, value: JSON.stringify({ lastPushDate: current.date, errors, direction: activeDirection }) });
    const result = await getBookshelfDaily();
    report({ phase: 'done' });
    return result;
  }
  const activeHosts = activeSourceHosts(config.sources);
  const dismissed = preferences('dismissed').items;
  const errors: string[] = [];
  const urls = new Set<string>(), hashes = new Set<string>();
  let count = 0, epaperCount = 0, englishCount = 0;
  for (const row of await listArticles()) {
    const legacyFull = row.dailyPush ? isLegacyFullEpaperItem(row.dailyPush) : false;
    if (row.dailyPush?.date === current.date && !dismissed.has(row.dailyPush.contentHash) && !legacyFull &&
      !LEGACY_DEFAULT_BOOKSHELF_SOURCES.includes(row.dailyPush.url) &&
      !isRetiredDefaultPush(row.dailyPush.url, activeHosts) &&
      !isSingleEpaperItem(row.dailyPush)) {
      const push = row.dailyPush;
      if (isEpaperPushItem(push)) {
        count++;
        if (isFullEpaperItem(push)) epaperCount++;
      } else if ((push.examDirection ?? 'cet') === activeDirection) {
        count++;
        englishCount++;
      }
    }
    if (!legacyFull && row.source) {
      const sourceUrl = normalizeArticleUrl(row.source);
      if (sourceUrl) urls.add(sourceUrl);
    }
    if (legacyFull) continue;
    if (row.dailyPush) hashes.add(row.dailyPush.contentHash);
    else if (!row.spaceId && row.kind === 'web') {
      const full = await getArticle(row.id);
      if (full) hashes.add(await hash(full.blocks.map(b => b.text).join(' ')));
    }
  }

  // Rotate English sources by local date so each day picks two different websites from the
  // direction pool; custom-only source lists keep the user's order.
  const englishSources = config.sources.filter(source => !isPeopleEpaperUrl(source));
  let orderedEnglish = englishSources;
  if (!target && englishSources.length > 1 &&
    englishSources.some(source => ENGLISH_PUSH_PRESETS[activeDirection].sources.includes(source))) {
    const day = localDateNumber(current.date) ?? 0;
    const offset = ((day % englishSources.length) + englishSources.length) % englishSources.length;
    orderedEnglish = [...englishSources.slice(offset), ...englishSources.slice(0, offset)];
    if (hostKey(orderedEnglish[0]) === hostKey(orderedEnglish[1])) {
      const swapAt = orderedEnglish.findIndex((source, i) => i > 1 && hostKey(source) !== hostKey(orderedEnglish[0]));
      if (swapAt > 1) [orderedEnglish[1], orderedEnglish[swapAt]] = [orderedEnglish[swapAt], orderedEnglish[1]];
    }
  }
  const orderedSources = target
    ? config.sources.filter(source => source === target)
    : [...config.sources.filter(isPeopleEpaperUrl), ...orderedEnglish];

  interface SourceState {
    source: string;
    index: number;
    candidates: PushCandidate[] | null;
    cursor: number;
    failed: boolean;
    exhausted: boolean;
  }
  const states: SourceState[] = orderedSources
    .map(source => ({
      source,
      index: config.sources.indexOf(source) + 1,
      candidates: null,
      cursor: 0,
      failed: false,
      exhausted: false
    }));

  let anyPending = true;
  while (anyPending && count < config.dailyLimit) {
    anyPending = false;
    for (const state of states) {
      const live = await getBookshelfSettings();
      if (!live.enabled || !live.sources.includes(state.source)) break;
      if (count >= live.dailyLimit) break;
      if (state.failed || state.exhausted) continue;
      const isEpaperState = isPeopleEpaperUrl(state.source);
      const presetSource = !isEpaperState && ENGLISH_PUSH_PRESETS[activeDirection].sources.includes(state.source);
      const liveEnglishLimit = Math.min(live.englishLimit ?? ENGLISH_LIMIT_DEFAULT, live.dailyLimit);
      if (isEpaperState ? epaperCount >= 1 : englishCount >= liveEnglishLimit) continue;
      const progress = { index: state.index, total: config.sources.length, url: state.source };
      if (!state.candidates) {
        try {
          signal?.throwIfAborted();
          report({ phase: 'fetch', ...progress });
          state.candidates = await loadSourceCandidates(state.source, signal);
        } catch {
          signal?.throwIfAborted();
          report({ phase: 'failed', ...progress });
          state.failed = true;
          errors.push('来源 ' + state.index + ' 无法读取或提取正文，请检查来源和网络权限');
          continue;
        }
      }
      if (!state.candidates.length) { state.exhausted = true; continue; }
      if (state.cursor >= state.candidates.length) { state.exhausted = true; continue; }

      while (state.cursor < state.candidates.length && count < live.dailyLimit &&
        (isEpaperState ? epaperCount < 1 : englishCount < liveEnglishLimit)) {
        const candidate = state.candidates[state.cursor++];
        const latest = await getBookshelfSettings();
        if (!latest.enabled || !latest.sources.includes(state.source) || count >= latest.dailyLimit) break;
        const latestEnglishLimit = Math.min(latest.englishLimit ?? ENGLISH_LIMIT_DEFAULT, latest.dailyLimit);
        if (isEpaperState ? epaperCount >= 1 : englishCount >= latestEnglishLimit) break;
        signal?.throwIfAborted();
        if (urls.has(candidate.url)) continue;
        if (presetSource && isNonReadingPath(candidate.url)) continue;
        if (candidate.epaper || isPeopleEpaperUrl(candidate.url)) {
          try {
            report({ phase: 'extract', ...progress });
            const issueEditions =
              candidate.epaperIssue && candidate.epaperIssue.length > 1 ? candidate.epaperIssue : null;
            let pdfData: ArrayBuffer;
            let sourceUrl: string;
            let fileName: string;
            if (issueEditions) {
              const pdfUrls = await mapWithConcurrency(issueEditions, 4, async (edition) => {
                signal?.throwIfAborted();
                const nodeHtml = await fetchPage(edition.url, signal);
                const pdf = extractPeopleEpaperPdfUrl(nodeHtml, edition.url);
                if (!pdf) throw new Error(`第 ${edition.page} 版缺少 PDF 链接`);
                return pdf;
              });
              const buffers = await mapWithConcurrency(pdfUrls, 4, async (pdfUrl) => {
                signal?.throwIfAborted();
                return fetchPdfBytes(pdfUrl, signal);
              });
              const { mergePdfBytes } = await import('../import/pdf-merge');
              const merged = mergePdfBytes(buffers.map((buffer) => new Uint8Array(buffer)));
              pdfData = merged.buffer.slice(merged.byteOffset, merged.byteOffset + merged.byteLength) as ArrayBuffer;
              sourceUrl = candidate.url;
              fileName = `人民日报-${candidate.publishedAt || 'epaper'}-${issueEditions.length}版.pdf`;
            } else {
              let pdfUrl = candidate.url;
              if (!/\.pdf(?:\?|$)/i.test(pdfUrl)) {
                const nodeHtml = await fetchPage(candidate.url, signal);
                const resolved = extractPeopleEpaperPdfUrl(nodeHtml, candidate.url);
                if (!resolved) throw new Error('empty');
                pdfUrl = resolved;
              }
              pdfData = await fetchPdfBytes(pdfUrl, signal);
              sourceUrl = pdfUrl;
              fileName = pdfFileName(pdfUrl, candidate.publishedAt || 'people-daily-epaper');
            }
            signal?.throwIfAborted();
            const contentHash = await hash(sourceUrl);
            if (hashes.has(contentHash)) { urls.add(candidate.url); continue; }
            const { parseFile } = await import('../import');
            const file = new File([pdfData], fileName, { type: 'application/pdf' });
            const { article, assets } = await parseFile(file, { readingNamespace: 'reading' });
            const latestBeforeSave = await getBookshelfSettings();
            if (!latestBeforeSave.enabled || !latestBeforeSave.sources.includes(state.source) || count >= latestBeforeSave.dailyLimit ||
              epaperCount >= 1) break;
            signal?.throwIfAborted();
            report({ phase: 'save', ...progress });
            const title = candidate.title || article.title;
            const push: Omit<BookshelfItem, 'articleId'> = {
              namespace: 'reading', date: current.date, url: candidate.url, contentHash,
              title,
              source: '人民日报电子版',
              summary: candidate.summary || '人民日报电子版 PDF',
              minutes: 1,
              ...(candidate.publishedAt ? { publishedAt: candidate.publishedAt } : {})
            };
            await createArticle(
              {
                ...article,
                title,
                source: sourceUrl,
                siteName: '人民日报',
                readingNamespace: 'reading',
                dailyPush: push
              },
              assets
            );
            urls.add(candidate.url);
            hashes.add(contentHash);
            count++;
            epaperCount++;
            break;
          } catch (error) {
            signal?.throwIfAborted();
            urls.add(candidate.url);
            const detail = error instanceof Error && error.message ? `：${error.message}` : '';
            errors.push(`来源 ${state.index} 电子报 PDF 读取失败${detail}`);
            continue;
          }
        }
        try {
          report({ phase: 'extract', ...progress });
          let html = candidate.html;
          if (!html) {
            try { html = await fetchPage(candidate.url, signal); } catch { html = undefined; }
          }
          let article: NewArticle | null = null;
          let text = '';
          if (html) {
            try {
              const { extractHtml } = await import('../import/html');
              const extracted = await extractHtml(html, candidate.url, candidate.title || undefined);
              const extractedText = extracted.blocks.map(b => b.text).join(' ');
              if (extracted.blocks.length && extractedText.trim()) {
                article = extracted;
                text = extractedText;
              }
            } catch { /* Fall back to the feed/listing entry so the original page stays readable in the browser window. */ }
          }
          if (!article) {
            if (!candidate.title && !candidate.summary) continue;
            const fallbackText = candidate.summary || candidate.title;
            article = {
              title: candidate.title || new URL(candidate.url).hostname.replace(/^www\./, ''),
              kind: 'web',
              source: candidate.url,
              blocks: [{ type: 'p', text: fallbackText }]
            };
            text = fallbackText;
          }
          if (presetSource && englishWordCount(text) < MIN_PRESET_ARTICLE_WORDS) {
            urls.add(candidate.url);
            continue;
          }
          const contentHash = await hash(text || candidate.url);
          if (hashes.has(contentHash)) { urls.add(candidate.url); continue; }
          const latestBeforeSave = await getBookshelfSettings();
          const saveEnglishLimit = Math.min(latestBeforeSave.englishLimit ?? ENGLISH_LIMIT_DEFAULT, latestBeforeSave.dailyLimit);
          if (!latestBeforeSave.enabled || !latestBeforeSave.sources.includes(state.source) || count >= latestBeforeSave.dailyLimit ||
            englishCount >= saveEnglishLimit) break;
          signal?.throwIfAborted();
          report({ phase: 'save', ...progress });
          const stamp = candidate.publishedAt ||
            html?.match(/<meta[^>]+(?:article:published_time|datePublished)[^>]+content=["']([0-9:T.+Z-]+)["']/i)?.[1];
          const displayText = text || candidate.summary;
          const push: Omit<BookshelfItem, 'articleId'> = {
            namespace: 'reading', date: current.date, url: candidate.url, contentHash,
            title: article.title,
            source: article.siteName || new URL(candidate.url).hostname.replace(/^www\./, ''),
            author: article.byline,
            summary: displayText.slice(0, 180),
            minutes: Math.max(1, Math.ceil(displayText.length / 650)),
            examDirection: latestBeforeSave.englishExam ?? activeDirection,
            ...(stamp ? { publishedAt: stamp } : {})
          };
          await createArticle({ ...article, source: article.source || candidate.url, readingNamespace: 'reading', dailyPush: push });
          urls.add(candidate.url);
          hashes.add(contentHash);
          count++;
          englishCount++;
          break;
        } catch {
          signal?.throwIfAborted();
          urls.add(candidate.url);
        }
      }
      if (state.cursor >= state.candidates.length) state.exhausted = true;
      else anyPending = true;
    }
  }
  if (!target) await db.metadata.put({ key: statusKey, value: JSON.stringify({ lastPushDate: current.date, errors, direction: activeDirection }) });
  const result = await getBookshelfDaily();
  report({ phase: 'done' });
  return result;
}
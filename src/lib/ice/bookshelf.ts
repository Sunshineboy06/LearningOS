import type { BookshelfProgress, BookshelfSettings, BookshelfDaily, BookshelfItem, ReadingNamespace, ArticleSummary } from '../types';
import { createArticle, listArticles, getArticle } from '../articles';
import { formatLocalDate } from '../planner';
import { db } from '../db';

const settingsKey = 'ice.bookshelf.settings.v1';
const statusKey = 'ice.bookshelf.status.v1';
const today = () => formatLocalDate(new Date());
const defaults: BookshelfSettings = { enabled: false, sources: [], dailyLimit: 3 };

// Browser fetch does not expose resolved addresses. Reject literals, local suffixes
// and common wildcard DNS aliases both on configuration and on every refresh.
function publicHostname(host: string) {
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
export async function getBookshelfSettings(): Promise<BookshelfSettings> {
  const row = await db.metadata.get(settingsKey);
  return row?.value ? JSON.parse(row.value) : structuredClone(defaults);
}
export async function setBookshelfSettings(settings: BookshelfSettings) {
  if (typeof settings.enabled !== 'boolean' || !Number.isInteger(settings.dailyLimit) || settings.dailyLimit < 1 ||
    settings.dailyLimit > 20 || !Array.isArray(settings.sources) || settings.sources.length > 50) throw new Error('请检查推送设置');
  const next = { enabled: settings.enabled, dailyLimit: settings.dailyLimit, sources: [...new Set(settings.sources.map(normalize))] };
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
export async function getBookshelfDaily(): Promise<BookshelfDaily> {
  const date = today();
  const [settings, row, articles] = await Promise.all([getBookshelfSettings(), db.metadata.get(statusKey), listReadingArticles()]);
  const status: { lastPushDate?: string; errors: string[]; } = row?.value ? JSON.parse(row.value) : { errors: [] };
  const saved = preferences('saved').items;
  const dismissed = preferences('dismissed').items;
  return {
    date, enabled: settings.enabled, lastPushDate: status.lastPushDate, errors: status.lastPushDate === date ? status.errors : [],
    items: articles.flatMap(a => a.dailyPush?.date === date && !dismissed.has(a.dailyPush.contentHash) ? [{ ...a.dailyPush, articleId: a.id, saved: saved.has(a.dailyPush.contentHash) }] : [])
  };
}
async function hash(text: string) {
  const bytes = new TextEncoder().encode(text.normalize('NFKC').replace(/\s+/g, ' ').trim());
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), v => v.toString(16).padStart(2, '0')).join('');
}

// Only the exact configured page. No credentials, redirects, linked assets or scripts.
async function fetchPage(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'text/html' }
  });
  if (!response.ok || response.redirected || (response.url && response.url !== url) || !response.body ||
    !response.headers.get('content-type')?.toLowerCase().startsWith('text/html')) throw new Error('页面不可读');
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
let refreshing: Promise<BookshelfDaily> | undefined;
const listeners = new Set<(e: BookshelfProgress) => void>();
function report(event: BookshelfProgress) {
  for (const listener of listeners) {
    try { listener({ ...event }); } catch { /* An observer cannot abort ingestion. */ }
  }
}
export function refreshBookshelf(options: { force?: boolean; signal?: AbortSignal; onProgress?: (e: BookshelfProgress) => void; } = {}) {
  if (options.onProgress) listeners.add(options.onProgress);
  refreshing ??= refresh(options).finally(() => { refreshing = undefined; });
  return refreshing.finally(() => {
    if (options.onProgress) listeners.delete(options.onProgress);
  });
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
  refreshing = refresh({ force: true, signal, target }).finally(() => { refreshing = undefined; });
  return (await refreshing).items.find(i => i.url === target);
}
async function refresh({ force, signal, target }: { force?: boolean; signal?: AbortSignal; target?: string; }) {
  report({ phase: 'check' });
  const current = await getBookshelfDaily();
  if (!current.enabled || (!force && current.lastPushDate === current.date)) { report({ phase: 'done' }); return current; }
  const config = await getBookshelfSettings();
  const errors: string[] = [];
  const urls = new Set<string>(), hashes = new Set<string>();
  let count = 0;
  for (const row of await listArticles()) {
    if (row.dailyPush?.date === current.date) count++;
    if (row.source) { try { urls.add(normalize(row.source)); } catch { /* non-web material */ } }
    if (row.dailyPush) hashes.add(row.dailyPush.contentHash);
    else if (!row.spaceId && row.kind === 'web') {
      const full = await getArticle(row.id);
      if (full) hashes.add(await hash(full.blocks.map(b => b.text).join(' ')));
    }
  }

  for (const source of config.sources) {
    if (target && source !== target) continue;
    const progress = { index: config.sources.indexOf(source) + 1, total: config.sources.length, url: source };
    signal?.throwIfAborted();
    if (count >= config.dailyLimit) break;
    const live = await getBookshelfSettings();
    if (!live.enabled || !live.sources.includes(source)) break;
    try {
      const url = normalize(source);
      if (urls.has(url)) continue;
      report({ phase: 'fetch', ...progress });
      const html = await fetchPage(url, signal);
      signal?.throwIfAborted();
      report({ phase: 'extract', ...progress });
      const { extractHtml } = await import('../import/html');
      const article = await extractHtml(html, url);
      const text = article.blocks.map(b => b.text).join(' ');
      const contentHash = await hash(text);
      if (hashes.has(contentHash)) continue;
      const stamp = html.match(/<meta[^>]+(?:article:published_time|datePublished)[^>]+content=["']([0-9:T.+Z-]+)["']/i)?.[1];
      const push: Omit<BookshelfItem, 'articleId'> = {
        namespace: 'reading', date: current.date, url, contentHash, title: article.title,
        source: article.siteName || new URL(url).hostname, author: article.byline, summary: text.slice(0, 180),
        minutes: Math.max(1, Math.ceil(text.length / 650)), publishedAt: stamp
      };
      const latest = await getBookshelfSettings();
      if (!latest.enabled || !latest.sources.includes(source) || count >= latest.dailyLimit) break;
      signal?.throwIfAborted();
      report({ phase: 'save', ...progress });
      await createArticle({ ...article, readingNamespace: 'reading', dailyPush: push });
      urls.add(url);
      hashes.add(contentHash);
      count++;
    } catch {
      signal?.throwIfAborted();
      report({ phase: 'failed', ...progress });
      errors.push('来源 ' + (config.sources.indexOf(source) + 1) + ' 无法读取或提取正文，请检查来源和网络权限');
    }
  }
  if (!target) await db.metadata.put({ key: statusKey, value: JSON.stringify({ lastPushDate: current.date, errors }) });
  const result = await getBookshelfDaily();
  report({ phase: 'done' });
  return result;
}

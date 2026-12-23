// Public desktop-shell API (V3a) as thin lazy wrappers, so ./desktop (and @tauri-apps/api) stays
// out of the first-load bundle. Outside the desktop app nothing is imported and every call is a
// no-op / false.
import { isDesktopShell } from './desktop-env';

export { isDesktopShell };

export async function openBookBrowser(term = ''): Promise<void> {
  const query = term.trim();
  if (query.length > 80 || query === '.' || query === '..' || /[\\/\x00-\x1f]/.test(query)) {
    throw new Error('请使用不超过 80 字的书名或关键词。');
  }
  const url = 'https://zh.z-library.sk/' + (query ? 's/' + encodeURIComponent(query) : '');
  if (!isDesktopShell()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_book_browser', { url });
}

const PUBLIC_READING_HOST = /^(?=.{4,253}$)(?!.*(?:^|\.)(?:localhost|local|lan|internal|home|arpa|corp|intranet|private|localnet|onion|invalid)(?:\.|$))(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/i;

export async function openReadingBrowser(url: string, title = ''): Promise<void> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error('阅读链接无效。');
  }
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
    target.href.length > 2048 || target.hostname.startsWith('[') || target.hostname.includes(':') ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(target.hostname) || !PUBLIC_READING_HOST.test(target.hostname)) {
    throw new Error('仅支持打开公开的文章链接。');
  }
  const cleanTitle = title.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  if (!isDesktopShell()) {
    window.open(target.href, '_blank', 'noopener,noreferrer');
    return;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_reading_browser', { url: target.href, title: cleanTitle });
}

/** Open a sanitized external link in the system browser (or a new tab outside the desktop shell). */
export async function openExternalLink(url: string): Promise<void> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error('链接无效。');
  }
  if (!['http:', 'https:', 'mailto:'].includes(target.protocol) || target.href.length > 2048) {
    throw new Error('仅支持打开 http、https 或 mailto 链接。');
  }
  if (target.protocol !== 'mailto:' && (target.username || target.password)) {
    throw new Error('链接无效。');
  }
  if (!isDesktopShell()) {
    if (target.protocol === 'mailto:') window.location.href = target.href;
    else window.open(target.href, '_blank', 'noopener,noreferrer');
    return;
  }
  const { open } = await import('@tauri-apps/plugin-shell');
  await open(target.href);
}

const load = () => import('./desktop');

export async function minimizeWindow(): Promise<void> {
  if (isDesktopShell()) await (await load()).minimizeWindow();
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (isDesktopShell()) await (await load()).toggleMaximizeWindow();
}

export async function isWindowMaximized(): Promise<boolean> {
  return isDesktopShell() ? (await load()).isWindowMaximized() : false;
}

export async function closeWindow(): Promise<void> {
  if (isDesktopShell()) await (await load()).closeWindow();
}

export async function startWindowDragging(): Promise<void> {
  if (isDesktopShell()) await (await load()).startWindowDragging();
}

export async function onWindowMaximizedChanged(cb: (maximized: boolean) => void): Promise<() => void> {
  return isDesktopShell() ? (await load()).onWindowMaximizedChanged(cb) : () => {};
}

/** Shrink and center the desktop window when display scaling would overflow the work area. */
export async function fitDesktopWindowToScreen(): Promise<void> {
  if (isDesktopShell()) await (await load()).fitDesktopWindowToScreen();
}

/** Set the desktop interface zoom (0.8–1.5). No-op in the browser build. */
export async function setDesktopUiZoom(scale: number): Promise<void> {
  if (isDesktopShell()) await (await load()).setDesktopUiZoom(scale);
}

export function onDesktopOpenCompanion(cb: () => void): () => void {
  if (!isDesktopShell()) return () => {};
  let off: (() => void) | null = null;
  let cancelled = false;
  void load().then((m) => {
    if (!cancelled) off = m.onDesktopOpenCompanion(cb);
  });
  return () => {
    cancelled = true;
    off?.();
  };
}

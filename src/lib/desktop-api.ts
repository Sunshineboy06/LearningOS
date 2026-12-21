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

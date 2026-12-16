// Public desktop-shell API (V3a) as thin lazy wrappers, so ./desktop (and @tauri-apps/api) stays
// out of the first-load bundle. Outside the desktop app nothing is imported and every call is a
// no-op / false.
import { isDesktopShell } from './desktop-env';

export { isDesktopShell };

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

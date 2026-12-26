// Desktop auto-update (Round 3, Tauri updater + process plugins).
// The browser build and desktop builds without a real updater endpoint return null without
// importing any plugin or making any request, so dev/test builds stay completely offline.
import type { DesktopUpdate } from './types';
import { isDesktopShell } from './desktop-env';

/** localStorage key for the "check for updates on startup" switch ('on' | 'off', default 'on'). */
export const UPDATE_CHECK_SETTING_KEY = 'lo.updateCheck';

/** Pure gate used by the startup auto-check (and covered by tests). */
export function desktopUpdateAutoCheckAllowed(
  desktop: boolean,
  setting: string | null | undefined
): boolean {
  return desktop && setting !== 'off';
}

type TauriUpdate = import('@tauri-apps/plugin-updater').Update;

let cachedUpdate: TauriUpdate | null = null;

async function closeCachedUpdate(): Promise<void> {
  const previous = cachedUpdate;
  cachedUpdate = null;
  if (previous) await previous.close().catch(() => {});
}

async function isUpdaterConfigured(): Promise<boolean> {
  if (!isDesktopShell()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return (await invoke<boolean>('updater_configured')) === true;
  } catch {
    return false;
  }
}

/**
 * Check the configured update endpoint once. Resolves to null when this is not the desktop app,
 * when the build has no real update endpoint configured (dev / test), or when the app is already
 * up to date. Network failures reject so the caller can show 「暂时连不上更新服务器」.
 */
export async function checkDesktopUpdate(): Promise<DesktopUpdate | null> {
  if (!isDesktopShell()) return null;
  if (!(await isUpdaterConfigured())) return null;

  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check({ timeout: 15_000 });
  if (!update) {
    await closeCachedUpdate();
    return null;
  }
  if (cachedUpdate) await cachedUpdate.close().catch(() => {});
  cachedUpdate = update;

  const result: DesktopUpdate = {
    version: update.version,
    notes: update.body ?? ''
  };
  if (update.date) result.date = update.date;
  return result;
}

/**
 * Download the update, verify its signature, then install and restart.
 *
 * `onProgress` is called with (done, total) while downloading. A final call with
 * done === total is made only after the downloaded package passed signature verification; the
 * caller may return a Promise from that final call to wait for the user's confirmation
 * (「将关闭并安装，学习数据不受影响」) before installation starts. Throwing/rejecting from that
 * callback cancels the install.
 *
 * Once confirmed, local sidecars and helper processes are stopped first: on Windows the updater
 * plugin launches the NSIS installer and exits through `std::process::exit(0)`, bypassing
 * `RunEvent::Exit`. The installer then restarts the app by itself.
 */
export function installDesktopUpdate(
  update: DesktopUpdate,
  onProgress?: (done: number, total: number) => void
): Promise<void>;
export async function installDesktopUpdate(
  update: DesktopUpdate,
  onProgress?: (done: number, total: number) => void | Promise<void>
): Promise<void> {
  if (!isDesktopShell()) throw new Error('仅桌面版支持自动更新');
  if (!(await isUpdaterConfigured())) throw new Error('当前版本未配置更新地址');

  const plugin = await import('@tauri-apps/plugin-updater');
  let live = cachedUpdate;
  if (!live || live.version !== update.version) {
    await closeCachedUpdate();
    live = await plugin.check({ timeout: 15_000 });
    if (!live) throw new Error('没有可用的更新');
    cachedUpdate = live;
  }

  let total = 0;
  let done = 0;
  await live.download((event) => {
    if (event.event === 'Started') {
      total = event.data.contentLength ?? 0;
      void onProgress?.(0, total);
    } else if (event.event === 'Progress') {
      done += event.data.chunkLength;
      // Keep the progress bar below 100% until verification succeeds; the final callback below
      // reports (total, total) so the UI can tell "download finished" apart from the last chunk.
      const shownDone = total > 0 ? Math.min(done, Math.max(0, total - 1)) : done;
      void onProgress?.(shownDone, total);
    }
  });

  if (total <= 0) total = done;
  await Promise.resolve(onProgress?.(total, total));

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('prepare_for_update_install');
  } catch {
    throw new Error('update-prepare-failed');
  }

  try {
    await live.install();
  } catch {
    // Sidecars were already stopped for the installer; restart so local services come back.
    await relaunchApp();
    throw new Error('update-install-failed');
  }

  // Windows install() exits the process after launching the installer (which restarts the app).
  // On other platforms install() returns, so relaunch explicitly.
  await relaunchApp();
}

async function relaunchApp(): Promise<void> {
  try {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch {
    // The app may already be exiting; ignoring this keeps that path clean.
  }
}

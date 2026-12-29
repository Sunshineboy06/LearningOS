// 安卓 v2 应用更新自动检查：前台回到应用时按间隔检查热更新清单，
// 发现新版本或需要升级 APK 时给出系统通知（同一版本只提醒一次）。
import type { HotUpdateCheckResult } from '../bridge';

export const DEFAULT_UPDATE_MANIFEST_URL = 'https://learningos2026.xyz/android-bundle/manifest.json';
export const UPDATE_NOTICE_STORAGE_KEY = 'lo.mobile.update.notice.v1';
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const APP_UPDATE_NOTIFY_TAG = 'app_update';

export interface MobileUpdateNoticeState {
  checkedAt: number;
  notifiedKey: string;
}

export function readUpdateNoticeState(): MobileUpdateNoticeState {
  try {
    const raw = JSON.parse(
      localStorage.getItem(UPDATE_NOTICE_STORAGE_KEY) ?? 'null'
    ) as Partial<MobileUpdateNoticeState> | null;
    if (!raw || typeof raw !== 'object') return { checkedAt: 0, notifiedKey: '' };
    return {
      checkedAt: typeof raw.checkedAt === 'number' && Number.isFinite(raw.checkedAt) ? raw.checkedAt : 0,
      notifiedKey: typeof raw.notifiedKey === 'string' ? raw.notifiedKey : ''
    };
  } catch {
    return { checkedAt: 0, notifiedKey: '' };
  }
}

export function writeUpdateNoticeState(state: MobileUpdateNoticeState): void {
  try {
    localStorage.setItem(UPDATE_NOTICE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 存储不可用时本次会话仍可检查，只是无法跨启动节流与去重。
  }
}

export function canAutoCheckUpdate(now: number, state: MobileUpdateNoticeState): boolean {
  if (!state.checkedAt || state.checkedAt > now) return true;
  return now - state.checkedAt >= UPDATE_CHECK_INTERVAL_MS;
}

export function updateNoticeKey(
  res: Pick<
    HotUpdateCheckResult,
    'hasUpdate' | 'requiresShellUpgrade' | 'latestBundleVersion' | 'currentBundleVersion' | 'minShellVersionCode' | 'error'
  >
): string | null {
  if (res.error) return null;
  if (!res.hasUpdate && !res.requiresShellUpgrade) return null;
  const version = res.latestBundleVersion || res.currentBundleVersion || 'unknown';
  const mode = res.requiresShellUpgrade ? 'shell' : 'bundle';
  return `${version}|${mode}|${res.minShellVersionCode ?? 0}`;
}

export function updateNoticeContent(res: HotUpdateCheckResult): { title: string; body: string } {
  if (res.requiresShellUpgrade) {
    const minShell = res.minShellVersionCode ? String(res.minShellVersionCode) : '未知';
    return {
      title: '需要更新 Learning OS',
      body: `新版前端需要安装新版 APK（最低版本 ${minShell}）；点开前往设置查看。`
    };
  }
  const notes = (res.notes ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const version = res.latestBundleVersion || '新版本';
  const detail = notes || `新版本 ${version} 已发布`;
  return {
    title: '发现应用新版本',
    body: `${detail}；点开前往设置更新。`
  };
}

export interface AutoUpdateChannel {
  manifestUrl: string;
  headers: Record<string, string>;
}

export interface AutoUpdateDeps {
  isNativeAndroid: boolean;
  now?: number;
  companion?: AutoUpdateChannel | null;
  publicManifestUrl?: string;
  check(manifestUrl: string, headers: Record<string, string>): Promise<HotUpdateCheckResult>;
  notify(
    title: string,
    body: string,
    tag?: string
  ): Promise<{ ok: boolean; granted?: boolean }>;
}

export interface AutoUpdateOutcome {
  checked: boolean;
  hasUpdate: boolean;
  notified: boolean;
  result: HotUpdateCheckResult | null;
}

export async function runAutoUpdateCheck(deps: AutoUpdateDeps): Promise<AutoUpdateOutcome> {
  const none: AutoUpdateOutcome = { checked: false, hasUpdate: false, notified: false, result: null };
  if (!deps.isNativeAndroid) return none;
  const now = deps.now ?? Date.now();
  const state = readUpdateNoticeState();
  if (!canAutoCheckUpdate(now, state)) return none;

  const publicUrl = deps.publicManifestUrl || DEFAULT_UPDATE_MANIFEST_URL;
  let result: HotUpdateCheckResult | null = null;
  if (deps.companion) {
    try {
      const companionResult = await deps.check(deps.companion.manifestUrl, deps.companion.headers);
      if (companionResult && !companionResult.error) result = companionResult;
    } catch {
      result = null;
    }
  }
  if (!result) {
    try {
      const publicResult = await deps.check(publicUrl, {});
      if (publicResult && !publicResult.error) result = publicResult;
    } catch {
      result = null;
    }
  }
  if (!result) {
    writeUpdateNoticeState({ checkedAt: now, notifiedKey: state.notifiedKey });
    return { checked: true, hasUpdate: false, notified: false, result: null };
  }

  const key = updateNoticeKey(result);
  if (!key) {
    writeUpdateNoticeState({ checkedAt: now, notifiedKey: '' });
    return { checked: true, hasUpdate: false, notified: false, result };
  }

  if (state.notifiedKey === key) {
    writeUpdateNoticeState({ checkedAt: now, notifiedKey: key });
    return { checked: true, hasUpdate: true, notified: false, result };
  }

  const content = updateNoticeContent(result);
  let notified = false;
  try {
    const posted = await deps.notify(content.title, content.body, APP_UPDATE_NOTIFY_TAG);
    notified = Boolean(posted?.ok);
  } catch {
    notified = false;
  }
  writeUpdateNoticeState({ checkedAt: now, notifiedKey: notified ? key : state.notifiedKey });
  return { checked: true, hasUpdate: true, notified, result };
}

// Android platform detection and responsive form-factor helpers (UI-layer only).
// Keeps phone (< 600px), tablet portrait (600-839px), and tablet landscape (>= 840px)
// aligned with .agents/specs/android.md §3.2.

export type AndroidFormFactor = 'phone' | 'tablet-portrait' | 'tablet-landscape';

export const ANDROID_BREAKPOINTS = {
  tabletPortraitMin: 600,
  tabletLandscapeMin: 840
} as const;

export const ANDROID_DEV_PREVIEW_KEY = 'learningos.dev.android';

export function resolveAndroidFormFactor(width: number): AndroidFormFactor {
  if (!Number.isFinite(width) || width < ANDROID_BREAKPOINTS.tabletPortraitMin) {
    return 'phone';
  }
  if (width < ANDROID_BREAKPOINTS.tabletLandscapeMin) {
    return 'tablet-portrait';
  }
  return 'tablet-landscape';
}

export function isAndroidUserAgent(ua?: string): boolean {
  const value = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /Android/i.test(value);
}

export function isAndroidTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && isAndroidUserAgent();
}

/**
 * Returns true when running on Android (Tauri WebView or mobile browser) or when the developer
 * explicitly toggles Android preview mode via `?android=1` or localStorage in DEV builds.
 */
export function isAndroidShellActive(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAndroidUserAgent()) return true;
  if (import.meta.env.DEV) {
    try {
      const params = new URLSearchParams(window.location.search);
      const queryFlag = params.get('android');
      if (queryFlag === '1' || queryFlag === 'true') {
        localStorage.setItem(ANDROID_DEV_PREVIEW_KEY, 'on');
        return true;
      }
      if (queryFlag === '0' || queryFlag === 'false') {
        localStorage.removeItem(ANDROID_DEV_PREVIEW_KEY);
        return false;
      }
      return localStorage.getItem(ANDROID_DEV_PREVIEW_KEY) === 'on';
    } catch {
      return false;
    }
  }
  return false;
}

export function applyAndroidRootAttributes(active: boolean, formFactor: AndroidFormFactor): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!active) {
    delete root.dataset.platform;
    delete root.dataset.androidForm;
    return;
  }
  root.dataset.platform = 'android';
  root.dataset.androidForm = formFactor;
}

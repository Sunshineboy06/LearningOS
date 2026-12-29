export interface DesktopConfig {
  dataPort: number;
  gatewayPort: number;
  token: string;
  dataDir: string;
  shortcutRegistered: boolean;
}

let configPromise: Promise<DesktopConfig | null> | null = null;
let cachedConfig: DesktopConfig | null = null;

export function isAndroidTauriShell(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in window &&
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent)
  );
}

export function isDesktopShell(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in window &&
    !isAndroidTauriShell()
  );
}

export function isTauriOrigin(): boolean {
  return typeof location !== 'undefined' && location.hostname === 'tauri.localhost';
}

/** Vite-served Dev desktop shell (Tauri window pointing at http://127.0.0.1:5373). */
export function isDesktopDevOrigin(): boolean {
  return (
    isDesktopShell() &&
    typeof location !== 'undefined' &&
    location.protocol === 'http:' &&
    (location.hostname === '127.0.0.1' || location.hostname === 'localhost') &&
    location.port === '5373'
  );
}

function sameOriginUrl(url: string): boolean {
  try {
    return new URL(url).origin === location.origin;
  } catch {
    return false;
  }
}

/**
 * Local data-service origin used to forward AI requests. Production uses the Tauri origin;
 * Dev uses the same forwarder for cross-origin providers (so local/LAN model servers without
 * CORS headers work), while same-origin Dev paths like /__dev/deepseek stay direct.
 */
export function desktopAiForwardOrigin(
  baseUrl: string,
  config: DesktopConfig | null = cachedConfig
): string {
  if (!isDesktopShell()) return '';
  if (!isTauriOrigin()) {
    if (!isDesktopDevOrigin() || sameOriginUrl(baseUrl)) return '';
    if (!config) return '';
  }
  return `http://127.0.0.1:${config?.dataPort ?? 5181}`;
}

export function getCachedDesktopConfig(): DesktopConfig | null {
  return cachedConfig;
}

export function desktopServiceOrigin(config: DesktopConfig | null = cachedConfig): string {
  if (!isDesktopShell() || !isTauriOrigin()) return '';
  return `http://127.0.0.1:${config?.dataPort ?? 5181}`;
}

export async function getDesktopConfig(): Promise<DesktopConfig | null> {
  if (!isDesktopShell()) return null;
  if (cachedConfig) return cachedConfig;
  if (!configPromise) {
    configPromise = (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const cfg = await invoke<DesktopConfig>('get_desktop_config');
        cachedConfig = cfg;
        return cfg;
      } catch {
        return null;
      } finally {
        if (!cachedConfig) configPromise = null;
      }
    })();
  }
  return configPromise;
}

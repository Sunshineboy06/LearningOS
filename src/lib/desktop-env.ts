export interface DesktopConfig {
  dataPort: number;
  gatewayPort: number;
  token: string;
  dataDir: string;
  shortcutRegistered: boolean;
}

let configPromise: Promise<DesktopConfig | null> | null = null;
let cachedConfig: DesktopConfig | null = null;

export function isDesktopShell(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isTauriOrigin(): boolean {
  return typeof location !== 'undefined' && location.hostname === 'tauri.localhost';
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

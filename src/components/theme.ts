export type ThemeId = '' | 'mist' | 'mint' | 'violet';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  desc: string;
  swatch: string;
  accent: string;
}

const THEME_KEY = 'lo.theme';

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'mist', label: '晨雾', desc: '雾蓝底 · 靛青主色 · 珊瑚点缀', swatch: '#3b4fb3', accent: '#ff7a59' },
  { id: '', label: '书房', desc: '暖宣纸 · 松绿主色 · 黄铜点缀', swatch: '#1d3d2f', accent: '#b8914a' },
  { id: 'mint', label: '薄荷', desc: '清白底 · 青绿主色 · 杏黄点缀', swatch: '#138076', accent: '#f2a33a' },
  { id: 'violet', label: '晴紫', desc: '浅紫底 · 紫罗兰主色 · 暖橙点缀', swatch: '#5b4fe0', accent: '#ff9d3c' }
];

export function getTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === '' || raw === 'study') return '';
    if (raw === 'mist' || raw === 'mint' || raw === 'violet') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'mist';
}

/**
 * Keep the browser/installed-app title bar the same color as the page background, so the
 * window reads as one surface. Follows the palette and the system light/dark setting.
 */
export function syncThemeColor(): void {
  if (typeof document === 'undefined') return;
  const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  if (!paper) return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  meta.content = paper;
}

export function setTheme(theme: ThemeId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    syncThemeColor();
  }
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export function initTheme(): ThemeId {
  const theme = getTheme();
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    syncThemeColor();
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', syncThemeColor);
  }
  return theme;
}

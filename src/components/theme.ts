export type ThemeId = 'auto' | 'light' | 'dark';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  desc: string;
  swatch: string;
  accent: string;
}

const THEME_KEY = 'lo.theme';

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'auto', label: '跟随系统', desc: '浅灰纸面 · 自动切换明暗', swatch: '#f7f7f7', accent: '#00b2ff' },
  { id: 'light', label: '明亮', desc: '浅灰纸面 · 墨黑正文 · 青色强调', swatch: '#f7f7f7', accent: '#00b2ff' },
  { id: 'dark', label: '深色', desc: '近黑夜色 · 浅色正文 · 天青强调', swatch: '#0f1419', accent: '#7dd3fc' }
];

export function getTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'auto' || raw === 'light' || raw === 'dark') return raw;
    // Previous paper-theme preferences migrate to the iA default.
    if (raw === '' || raw === 'study' || raw === 'mist' || raw === 'mint' || raw === 'violet') return 'auto';
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

/**
 * Keep the browser/installed-app title bar the same color as the page background, so the
 * window reads as one surface. Follows the active theme and the system light/dark setting.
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

function applyTheme(theme: ThemeId) {
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = theme === 'auto' ? (dark ? 'dark' : 'light') : theme;
  syncThemeColor();
}

export function setTheme(theme: ThemeId): void {
  if (typeof document !== 'undefined') {
    applyTheme(theme);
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
    applyTheme(theme);
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme(getTheme()));
  }
  return theme;
}

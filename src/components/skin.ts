import { isAndroidShellActive } from '../android/platform';

// Reuse the public splash photo instead of bundling a second copy of the same 448 KB image.
const todayScene = () =>
  typeof document === 'undefined' ? 'images/atlas-today.webp' : new URL('images/atlas-today.webp', document.baseURI).href;

export type UiSkinId = 'atlas' | 'classic';

export interface UiSkinOption {
  id: UiSkinId;
  name: string;
  badge?: string;
  tagline: string;
  detail: string;
  preview: string;
}

/**
 * Single source of truth for the interface atmosphere (visual skin, launch splash and
 * interactive feature tour). Stored under the existing `learningos.dev.atlas` key so the
 * instant fallback toggle stays 100% compatible.
 */
export const UI_SKIN_KEY = 'learningos.dev.atlas';
export const UI_SKIN_EVENT = 'lo:ui-skin-changed';

export const UI_SKIN_OPTIONS: UiSkinOption[] = [
  {
    id: 'atlas',
    name: '画境书房',
    badge: '默认',
    tagline: '六境原画 · 穹顶开场 · 书房导览',
    detail: '六个学习空间各有建筑光影，深层阅读与编辑自动收敛为安静纸面。',
    preview: todayScene()
  },
  {
    id: 'classic',
    name: '晴空极简',
    tagline: '四时天色 · 晴空开场 · 经典导览',
    detail: '首页随清晨、白天、黄昏、夜晚流转天色，界面通透留白。',
    preview: '/images/air-sky-day.jpg'
  }
];

export function isAtlasSkinAvailable(): boolean {
  return !isAndroidShellActive();
}

/**
 * Default is `'atlas'` (画境书房) when available and no preference has been set yet,
 * so a first launch opens with the new launch animation and study atmosphere.
 */
export function getUiSkin(): UiSkinId {
  if (!isAtlasSkinAvailable()) return 'classic';
  try {
    return localStorage.getItem(UI_SKIN_KEY) === 'off' ? 'classic' : 'atlas';
  } catch {
    return 'atlas';
  }
}

export function setUiSkin(skin: UiSkinId): UiSkinId {
  const resolved: UiSkinId = isAtlasSkinAvailable() ? skin : 'classic';
  try {
    localStorage.setItem(UI_SKIN_KEY, resolved === 'atlas' ? 'on' : 'off');
  } catch {
    // Storage unavailable: keep the live session preference only.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<{ skin: UiSkinId }>(UI_SKIN_EVENT, { detail: { skin: resolved } }));
  }
  return resolved;
}

export function onUiSkinChanged(handler: (skin: UiSkinId) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => {
    const skin = (event as CustomEvent<{ skin?: UiSkinId }>).detail?.skin;
    if (skin === 'atlas' || skin === 'classic') handler(skin);
    else handler(getUiSkin());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === UI_SKIN_KEY) handler(getUiSkin());
  };
  window.addEventListener(UI_SKIN_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(UI_SKIN_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

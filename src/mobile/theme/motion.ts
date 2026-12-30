import { Spring } from 'svelte/motion';
import type { MobileFormFactor } from '../bridge/types';

export type MobileMotionTier = 'snappy' | 'smooth' | 'gentle' | 'bouncy';

export interface MobileSpringPreset {
  stiffness: number;
  damping: number;
  durationMs: number;
}

/**
 * 真实物理阻尼弹簧四档预设（告别急促傻快，舒展有重量感）：
 * - snappy: 按钮/开关/徽章清脆回弹
 * - smooth: Tab 液态滑块/悬浮卡/Dock 升降丝滑落位
 * - gentle: 页面动态模糊转场与内容轻盈入场
 * - bouncy: 底部正中 Ice 灵动球 Muse 果冻弹性
 */
export const MOBILE_MOTION_PRESETS: Record<MobileMotionTier, MobileSpringPreset> = {
  snappy: { stiffness: 0.19, damping: 0.76, durationMs: 240 },
  smooth: { stiffness: 0.12, damping: 0.8, durationMs: 420 },
  gentle: { stiffness: 0.1, damping: 0.84, durationMs: 380 },
  bouncy: { stiffness: 0.2, damping: 0.56, durationMs: 480 }
};

/** 克制无过冲流体缓出（用于页面滑动、收起归位，丝滑收敛不浮夸）。 */
export function mobileFluidEase(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.pow(1 - t, 3.6);
}

/** 轻盈 Q 弹的对话卡开场缓动：快速展开，末端轻微过冲后收住。 */
export function mobileSheetOpenEase(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c1 = 1.05;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

export const MOBILE_BREAKPOINTS = {
  mediumMin: 600,
  expandedMin: 840,
  /** 平板横屏三栏需要足够宽且明显横向，近方形折叠屏内屏退回双列。 */
  landscapeMinAspect: 1.15
} as const;

export function resolveMobileFormFactor(widthPx: number, heightPx: number): MobileFormFactor {
  if (widthPx < MOBILE_BREAKPOINTS.mediumMin) return 'phone';
  const landscapeWide =
    widthPx >= MOBILE_BREAKPOINTS.expandedMin &&
    heightPx > 0 &&
    widthPx / heightPx >= MOBILE_BREAKPOINTS.landscapeMinAspect;
  return landscapeWide ? 'tablet-landscape' : 'tablet-portrait';
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createMobileSpring<T>(tier: MobileMotionTier, initial: T): Spring<T> {
  const preset = MOBILE_MOTION_PRESETS[tier];
  if (prefersReducedMotion()) {
    return new Spring(initial, { stiffness: 1, damping: 1 });
  }
  return new Spring(initial, {
    stiffness: preset.stiffness,
    damping: preset.damping
  });
}

/**
 * 借鉴 Floating UI 的轻量屏幕边界碰撞避让算法（0 外部依赖）：
 * 确保选词气泡、快捷菜单永远不溢出视口左右边缘，也不撞顶部或底部安全区。
 */
export interface AnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ViewportInsets {
  width: number;
  height: number;
  safeTop?: number;
  safeBottom?: number;
  padding?: number;
}

export function computeSafeFloatingPosition(
  anchor: AnchorRect,
  floating: { width: number; height: number },
  viewport: ViewportInsets,
  preferPlacement: 'top' | 'bottom' = 'top',
  offset = 10
): { x: number; y: number; placement: 'top' | 'bottom' } {
  const pad = viewport.padding ?? 12;
  const safeTop = (viewport.safeTop ?? 0) + pad;
  const safeBottom = viewport.height - (viewport.safeBottom ?? 0) - pad;

  const centeredX = anchor.left + anchor.width / 2 - floating.width / 2;
  const minX = pad;
  const maxX = Math.max(minX, viewport.width - floating.width - pad);
  const x = Math.min(maxX, Math.max(minX, centeredX));

  const topCandidate = anchor.top - floating.height - offset;
  const bottomCandidate = anchor.top + anchor.height + offset;

  let placement = preferPlacement;
  if (preferPlacement === 'top' && topCandidate < safeTop && bottomCandidate + floating.height <= safeBottom) {
    placement = 'bottom';
  } else if (
    preferPlacement === 'bottom' &&
    bottomCandidate + floating.height > safeBottom &&
    topCandidate >= safeTop
  ) {
    placement = 'top';
  }

  const rawY = placement === 'top' ? topCandidate : bottomCandidate;
  const maxY = Math.max(safeTop, safeBottom - floating.height);
  const y = Math.min(maxY, Math.max(safeTop, rawY));

  return { x: Math.round(x), y: Math.round(y), placement };
}

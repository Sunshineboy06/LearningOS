export interface SheetAnchorPoint {
  x: number;
  y: number;
}

export interface SheetRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SheetOrigin {
  ox: number;
  oy: number;
}

/**
 * 把视口坐标里的 Ice 圆球中心换算成悬浮对话卡内部的 transform-origin，
 * 让聊天框从 Ice 所在的位置长出/收回；没有有效锚点时返回 null 由调用方走默认动画。
 */
export function resolveSheetOrigin(
  rect: SheetRectLike | null | undefined,
  anchor: SheetAnchorPoint | null | undefined,
  inset = 8
): SheetOrigin | null {
  if (!rect || !anchor) return null;
  const values = [rect.left, rect.top, rect.width, rect.height, anchor.x, anchor.y];
  if (!values.every(Number.isFinite)) return null;
  if (rect.width <= 0 || rect.height <= 0) return null;
  const minX = Math.min(inset, rect.width / 2);
  const minY = Math.min(inset, rect.height / 2);
  const maxX = Math.max(minX, rect.width - inset);
  const maxY = Math.max(minY, rect.height - inset);
  const ox = Math.min(maxX, Math.max(minX, anchor.x - rect.left));
  const oy = Math.min(maxY, Math.max(minY, anchor.y - rect.top));
  return { ox: Math.round(ox), oy: Math.round(oy) };
}

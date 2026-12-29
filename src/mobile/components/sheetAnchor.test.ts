import { describe, expect, it } from 'vitest';
import { resolveSheetOrigin } from './sheetAnchor';

const rect = { left: 14, top: 280, width: 362, height: 500 };

describe('resolveSheetOrigin', () => {
  it('Ice 锚点在卡片内部时换算为卡片内的相对坐标', () => {
    expect(resolveSheetOrigin(rect, { x: 120, y: 400 })).toEqual({ ox: 106, oy: 120 });
  });

  it('侧边半隐藏圆球落在卡片外时夹紧到卡片边缘', () => {
    // 390 宽屏右侧圆球中心 x=386，落在卡片右边缘之外。
    expect(resolveSheetOrigin(rect, { x: 386, y: 360 })).toEqual({ ox: 354, oy: 80 });
    // 左侧圆球在屏幕外：x=-10 → 夹紧到 8px 内边距。
    expect(resolveSheetOrigin(rect, { x: -10, y: 200 })).toEqual({ ox: 8, oy: 8 });
  });

  it('缺少有效锚点或卡片尺寸时回退为 null', () => {
    expect(resolveSheetOrigin(rect, null)).toBeNull();
    expect(resolveSheetOrigin(null, { x: 1, y: 2 })).toBeNull();
    expect(resolveSheetOrigin({ ...rect, width: 0 }, { x: 1, y: 2 })).toBeNull();
    expect(resolveSheetOrigin(rect, { x: Number.NaN, y: 2 })).toBeNull();
  });
});

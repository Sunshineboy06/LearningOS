import { it, expect, vi, afterEach } from 'vitest';
import { setTheme, getTheme, initTheme } from './theme';
import { liquid } from './glass/liquid';

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); delete document.documentElement.dataset.theme; });
it('自动模式跟随系统，手动模式保持选择', () => {
  const media = Object.assign(new EventTarget(), {matches:true});
  vi.stubGlobal('matchMedia', () => media);
  initTheme();
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(getTheme()).toBe('auto');
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  expect(document.documentElement.dataset.theme).toBe('light');
  setTheme('dark');
  media.dispatchEvent(new Event('change'));
  expect(document.documentElement.dataset.theme).toBe('dark');
});
it('支持模糊时不叠加降级层', () => {
  vi.stubGlobal('CSS', { supports: () => true });
  const node = document.createElement('div');
  const action = liquid(node);
  expect(node.className).toBe('lg');
  action.destroy();
  expect(node.className).toBe('');
});

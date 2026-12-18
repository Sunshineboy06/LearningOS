import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeWindow,
  desktopServiceOrigin,
  getDesktopConfig,
  isDesktopShell,
  isWindowMaximized,
  minimizeWindow,
  nextDesktopUiZoom,
  normalizeUiZoom,
  startWindowDragging,
  toggleMaximizeWindow,
  UI_ZOOM_MAX,
  UI_ZOOM_MIN,
  zoomDeltaFromWheel
} from './desktop';

describe('desktop shell bridge (V3a)', () => {
  afterEach(() => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it('reports non-desktop shell in browser/test environment and guards window controls', async () => {
    expect(isDesktopShell()).toBe(false);
    expect(desktopServiceOrigin()).toBe('');
    expect(await getDesktopConfig()).toBeNull();
    expect(await isWindowMaximized()).toBe(false);
    await expect(minimizeWindow()).resolves.toBeUndefined();
    await expect(toggleMaximizeWindow()).resolves.toBeUndefined();
    await expect(closeWindow()).resolves.toBeUndefined();
    await expect(startWindowDragging()).resolves.toBeUndefined();
  });

  it('detects Tauri runtime when __TAURI_INTERNALS__ is present', () => {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    expect(isDesktopShell()).toBe(true);
  });

  it('computes continuous Ctrl+wheel zoom within the 80%-150% range', () => {
    expect(normalizeUiZoom(0.3)).toBe(UI_ZOOM_MIN);
    expect(normalizeUiZoom(3)).toBe(UI_ZOOM_MAX);
    expect(zoomDeltaFromWheel(0)).toBe(0);
    expect(nextDesktopUiZoom(1, 0)).toBe(1);

    const out = nextDesktopUiZoom(1, 100);
    expect(out).toBeGreaterThan(0.95);
    expect(out).toBeLessThan(1);
    const inn = nextDesktopUiZoom(1, -100);
    expect(inn).toBeGreaterThan(1);
    expect(inn).toBeLessThan(1.05);
    // Different wheel amounts produce continuous (non-preset) values.
    expect(nextDesktopUiZoom(1, 55)).not.toBe(out);
    expect(nextDesktopUiZoom(1, 55)).not.toBe(1);
    expect(nextDesktopUiZoom(UI_ZOOM_MIN, 5000)).toBe(UI_ZOOM_MIN);
    expect(nextDesktopUiZoom(UI_ZOOM_MAX, -5000)).toBe(UI_ZOOM_MAX);
  });
});

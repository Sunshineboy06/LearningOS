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
import { desktopAiForwardOrigin, isDesktopDevOrigin } from './desktop-env';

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

  it('uses the local AI forwarder for cross-origin providers in the Dev desktop shell', () => {
    const win = window as Window & {
      happyDOM?: { setURL(url: string): void };
      __TAURI_INTERNALS__?: unknown;
    };
    const previous = location.href;
    const config = { dataPort: 5201, gatewayPort: 5200, token: 't', dataDir: '', shortcutRegistered: false };
    try {
      win.__TAURI_INTERNALS__ = {};
      win.happyDOM?.setURL('http://127.0.0.1:5373/#/settings');
      expect(isDesktopDevOrigin()).toBe(true);
      expect(desktopAiForwardOrigin('http://172.31.243.207/v1', config)).toBe('http://127.0.0.1:5201');
      expect(desktopAiForwardOrigin('http://127.0.0.1:5373/__dev/deepseek/v1', config)).toBe('');
      expect(desktopAiForwardOrigin('http://172.31.243.207/v1', null)).toBe('');

      win.happyDOM?.setURL('http://tauri.localhost/');
      expect(isDesktopDevOrigin()).toBe(false);
      expect(desktopAiForwardOrigin('http://172.31.243.207/v1', config)).toBe('http://127.0.0.1:5201');

      win.happyDOM?.setURL('http://127.0.0.1:5373/');
      delete win.__TAURI_INTERNALS__;
      expect(desktopAiForwardOrigin('http://172.31.243.207/v1', config)).toBe('');
    } finally {
      win.happyDOM?.setURL(previous);
      delete win.__TAURI_INTERNALS__;
    }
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

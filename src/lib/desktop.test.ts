import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeWindow,
  desktopServiceOrigin,
  getDesktopConfig,
  isDesktopShell,
  isWindowMaximized,
  minimizeWindow,
  startWindowDragging,
  toggleMaximizeWindow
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
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkDesktopUpdate,
  desktopUpdateAutoCheckAllowed,
  installDesktopUpdate
} from './desktop-update';

describe('desktop auto-update', () => {
  afterEach(() => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it('returns null in the browser build without making any request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(checkDesktopUpdate()).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(installDesktopUpdate({ version: '0.2.0', notes: '' })).rejects.toThrow('仅桌面版支持自动更新');
  });

  it('skips automatic checks when the startup switch is off', () => {
    expect(desktopUpdateAutoCheckAllowed(true, 'off')).toBe(false);
    expect(desktopUpdateAutoCheckAllowed(false, 'on')).toBe(false);
    expect(desktopUpdateAutoCheckAllowed(true, 'on')).toBe(true);
    expect(desktopUpdateAutoCheckAllowed(true, null)).toBe(true);
    expect(desktopUpdateAutoCheckAllowed(true, undefined)).toBe(true);
  });

  it('does not contact the update endpoint when the build has no real updater address', async () => {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(checkDesktopUpdate()).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

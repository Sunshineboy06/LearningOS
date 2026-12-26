import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkDesktopUpdate,
  desktopUpdateAutoCheckAllowed,
  installDesktopUpdate
} from './desktop-update';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  check: vi.fn(),
  relaunch: vi.fn()
}));

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }));

function fakeUpdate(version: string, calls: string[]) {
  return {
    version,
    download: vi.fn(async (onEvent?: (event: unknown) => void) => {
      calls.push('download');
      onEvent?.({ event: 'Started', data: { contentLength: 8 } });
      onEvent?.({ event: 'Progress', data: { chunkLength: 8 } });
    }),
    install: vi.fn(async () => {
      calls.push('install');
    }),
    close: vi.fn(async () => {})
  };
}

function enableDesktop(options: { prepareError?: Error } = {}) {
  (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
  const calls: string[] = [];
  mocks.invoke.mockImplementation(async (command: string) => {
    calls.push(command);
    if (command === 'updater_configured') return true;
    if (command === 'prepare_for_update_install') {
      if (options.prepareError) throw options.prepareError;
      return undefined;
    }
    throw new Error(`unexpected command: ${command}`);
  });
  return calls;
}

describe('desktop auto-update', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoke.mockResolvedValue(false);
    mocks.relaunch.mockResolvedValue(undefined);
  });

  afterEach(() => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it('returns null in the browser build without making any request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(checkDesktopUpdate()).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(installDesktopUpdate({ version: '0.2.0', notes: '' })).rejects.toThrow('仅桌面版支持自动更新');
    expect(mocks.check).not.toHaveBeenCalled();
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
    expect(mocks.check).not.toHaveBeenCalled();
  });

  it('waits for confirmation, then stops local services before installing and relaunching', async () => {
    const calls = enableDesktop();
    const update = fakeUpdate('319.2.1', calls);
    mocks.check.mockResolvedValue(update);
    mocks.relaunch.mockImplementation(async () => {
      calls.push('relaunch');
    });
    const progress: Array<[number, number]> = [];
    let confirm!: () => void;
    const confirmed = new Promise<void>((resolve) => {
      confirm = resolve;
    });
    const installing = installDesktopUpdate({ version: '319.2.1', notes: '' }, (done, total) => {
      progress.push([done, total]);
      if (total > 0 && done >= total) return confirmed;
    });

    await vi.waitFor(() => expect(progress.at(-1)).toEqual([8, 8]));
    expect(update.install).not.toHaveBeenCalled();
    expect(calls).toEqual(['updater_configured', 'download']);

    confirm();
    await installing;
    expect(calls).toEqual([
      'updater_configured',
      'download',
      'prepare_for_update_install',
      'install',
      'relaunch'
    ]);
  });

  it('does not prepare or install when the user defers at the confirmation', async () => {
    const calls = enableDesktop();
    mocks.check.mockResolvedValue(fakeUpdate('319.2.2', calls));
    await expect(
      installDesktopUpdate({ version: '319.2.2', notes: '' }, (done, total) => {
        if (total > 0 && done >= total) return Promise.reject(new Error('update-cancelled'));
      })
    ).rejects.toThrow('update-cancelled');
    expect(calls).toEqual(['updater_configured', 'download']);
    expect(mocks.relaunch).not.toHaveBeenCalled();
  });

  it('aborts the install when local services cannot be stopped', async () => {
    const calls = enableDesktop({ prepareError: new Error('ipc failed') });
    const update = fakeUpdate('319.2.3', calls);
    mocks.check.mockResolvedValue(update);
    await expect(installDesktopUpdate({ version: '319.2.3', notes: '' }, () => {})).rejects.toThrow(
      'update-prepare-failed'
    );
    expect(update.install).not.toHaveBeenCalled();
    expect(mocks.relaunch).not.toHaveBeenCalled();
  });

  it('restarts the app to restore local services when the installer cannot start', async () => {
    const calls = enableDesktop();
    const update = fakeUpdate('319.2.4', calls);
    update.install.mockRejectedValueOnce(new Error('installer failed'));
    mocks.check.mockResolvedValue(update);
    mocks.relaunch.mockImplementation(async () => {
      calls.push('relaunch');
    });
    await expect(installDesktopUpdate({ version: '319.2.4', notes: '' }, () => {})).rejects.toThrow(
      'update-install-failed'
    );
    expect(calls).toEqual(['updater_configured', 'download', 'prepare_for_update_install', 'relaunch']);
  });
});

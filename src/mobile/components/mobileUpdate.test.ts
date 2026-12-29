import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HotUpdateCheckResult } from '../bridge';
import {
  APP_UPDATE_NOTIFY_TAG,
  DEFAULT_UPDATE_MANIFEST_URL,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_NOTICE_STORAGE_KEY,
  canAutoCheckUpdate,
  readUpdateNoticeState,
  runAutoUpdateCheck,
  updateNoticeContent,
  updateNoticeKey,
  writeUpdateNoticeState
} from './mobileUpdate';

const T0 = 1_800_000_000_000;

function result(overrides: Partial<HotUpdateCheckResult> = {}): HotUpdateCheckResult {
  return {
    hasUpdate: true,
    requiresShellUpgrade: false,
    currentBundleVersion: '319.1.5-m.20261229.1',
    latestBundleVersion: '319.1.5-m.20261230.1',
    minShellVersionCode: 1,
    diffFileCount: 4,
    diffBytes: 8192,
    notes: '修复阅读器滚动',
    ...overrides
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('mobileUpdate state', () => {
  it('reads and writes notice state and ignores malformed records', () => {
    expect(readUpdateNoticeState()).toEqual({ checkedAt: 0, notifiedKey: '' });
    localStorage.setItem(UPDATE_NOTICE_STORAGE_KEY, 'not json');
    expect(readUpdateNoticeState()).toEqual({ checkedAt: 0, notifiedKey: '' });
    localStorage.setItem(UPDATE_NOTICE_STORAGE_KEY, JSON.stringify({ checkedAt: 'bad', notifiedKey: 5 }));
    expect(readUpdateNoticeState()).toEqual({ checkedAt: 0, notifiedKey: '' });

    writeUpdateNoticeState({ checkedAt: T0, notifiedKey: 'v2|bundle|1' });
    expect(readUpdateNoticeState()).toEqual({ checkedAt: T0, notifiedKey: 'v2|bundle|1' });
  });

  it('throttles automatic checks by the interval and tolerates clock rollback', () => {
    expect(canAutoCheckUpdate(T0, { checkedAt: 0, notifiedKey: '' })).toBe(true);
    expect(canAutoCheckUpdate(T0, { checkedAt: T0 - 1000, notifiedKey: '' })).toBe(false);
    expect(canAutoCheckUpdate(T0 + UPDATE_CHECK_INTERVAL_MS, { checkedAt: T0, notifiedKey: '' })).toBe(true);
    expect(canAutoCheckUpdate(T0, { checkedAt: T0 + 60_000, notifiedKey: '' })).toBe(true);
  });
});

describe('update notice content', () => {
  it('returns null keys for up-to-date or failed checks and distinguishes bundle vs shell updates', () => {
    expect(updateNoticeKey(result({ hasUpdate: false, requiresShellUpgrade: false }))).toBeNull();
    expect(updateNoticeKey(result({ error: '网络不可用' }))).toBeNull();
    const bundle = updateNoticeKey(result());
    const shell = updateNoticeKey(result({ requiresShellUpgrade: true, minShellVersionCode: 3 }));
    expect(bundle).toBe('319.1.5-m.20261230.1|bundle|1');
    expect(shell).toBe('319.1.5-m.20261230.1|shell|3');
    expect(bundle).not.toBe(shell);
  });

  it('builds readable notification copy for bundle and shell updates', () => {
    const bundle = updateNoticeContent(result());
    expect(bundle.title).toBe('发现应用新版本');
    expect(bundle.body).toContain('修复阅读器滚动');
    expect(bundle.body).toContain('点开前往设置更新');

    const noNotes = updateNoticeContent(result({ notes: '' }));
    expect(noNotes.body).toContain('319.1.5-m.20261230.1');

    const shell = updateNoticeContent(result({ requiresShellUpgrade: true, minShellVersionCode: 3 }));
    expect(shell.title).toBe('需要更新 Learning OS');
    expect(shell.body).toContain('最低版本 3');
    expect(shell.body).toContain('点开前往设置查看');
  });
});

describe('runAutoUpdateCheck', () => {
  it('does nothing outside the native Android shell', async () => {
    const check = vi.fn();
    const notify = vi.fn();
    const outcome = await runAutoUpdateCheck({
      isNativeAndroid: false,
      now: T0,
      check,
      notify
    });
    expect(outcome).toMatchObject({ checked: false, hasUpdate: false, notified: false });
    expect(check).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('prefers the companion manifest, notifies once per version and throttles repeat checks', async () => {
    const check = vi.fn(async () => result());
    const notify = vi.fn(async (_title: string, _body: string, _tag?: string) => ({ ok: true, granted: true }));
    const companion = {
      manifestUrl: 'http://192.168.1.8:5202/api/v1/companion/android-bundle/manifest.json',
      headers: { Authorization: 'Bearer lo_dev_test', 'X-LO-Device-Id': 'dev-1' }
    };

    const first = await runAutoUpdateCheck({
      isNativeAndroid: true,
      now: T0,
      companion,
      check,
      notify
    });
    expect(first).toMatchObject({ checked: true, hasUpdate: true, notified: true });
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith(companion.manifestUrl, companion.headers);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]?.[0]).toBe('发现应用新版本');
    expect(notify.mock.calls[0]?.[2]).toBe(APP_UPDATE_NOTIFY_TAG);
    expect(readUpdateNoticeState()).toMatchObject({
      checkedAt: T0,
      notifiedKey: '319.1.5-m.20261230.1|bundle|1'
    });

    const throttled = await runAutoUpdateCheck({
      isNativeAndroid: true,
      now: T0 + 1000,
      companion,
      check,
      notify
    });
    expect(throttled.checked).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);

    const sameVersion = await runAutoUpdateCheck({
      isNativeAndroid: true,
      now: T0 + UPDATE_CHECK_INTERVAL_MS,
      companion,
      check,
      notify
    });
    expect(sameVersion).toMatchObject({ checked: true, hasUpdate: true, notified: false });
    expect(check).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(1);

    check.mockResolvedValueOnce(result({ latestBundleVersion: '319.1.5-m.20261231.1' }));
    const newer = await runAutoUpdateCheck({
      isNativeAndroid: true,
      now: T0 + 2 * UPDATE_CHECK_INTERVAL_MS,
      companion,
      check,
      notify
    });
    expect(newer).toMatchObject({ checked: true, hasUpdate: true, notified: true });
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('falls back to the public manifest when the companion check fails', async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce(result({ error: '连接超时' }))
      .mockResolvedValueOnce(result());
    const notify = vi.fn(async () => ({ ok: true, granted: true }));

    const outcome = await runAutoUpdateCheck({
      isNativeAndroid: true,
      now: T0,
      companion: { manifestUrl: 'http://192.168.1.8:5202/api/v1/companion/android-bundle/manifest.json', headers: { Range: 'x' } },
      check,
      notify
    });
    expect(outcome).toMatchObject({ checked: true, hasUpdate: true, notified: true });
    expect(check).toHaveBeenNthCalledWith(
      1,
      'http://192.168.1.8:5202/api/v1/companion/android-bundle/manifest.json',
      { Range: 'x' }
    );
    expect(check).toHaveBeenNthCalledWith(2, DEFAULT_UPDATE_MANIFEST_URL, {});
  });

  it('clears the update state when up to date and retries notification after permission is denied', async () => {
    const check = vi.fn(async () => result());
    const notify = vi.fn(async () => ({ ok: false, granted: false }));

    const denied = await runAutoUpdateCheck({ isNativeAndroid: true, now: T0, check, notify });
    expect(denied).toMatchObject({ checked: true, hasUpdate: true, notified: false });
    expect(readUpdateNoticeState()).toEqual({ checkedAt: T0, notifiedKey: '' });

    notify.mockResolvedValueOnce({ ok: true, granted: true });
    const retried = await runAutoUpdateCheck({
      isNativeAndroid: true,
      now: T0 + UPDATE_CHECK_INTERVAL_MS,
      check,
      notify
    });
    expect(retried).toMatchObject({ checked: true, hasUpdate: true, notified: true });
    expect(notify).toHaveBeenCalledTimes(2);

    check.mockResolvedValueOnce(result({ hasUpdate: false, requiresShellUpgrade: false }));
    const current = await runAutoUpdateCheck({
      isNativeAndroid: true,
      now: T0 + 2 * UPDATE_CHECK_INTERVAL_MS,
      check,
      notify
    });
    expect(current).toMatchObject({ checked: true, hasUpdate: false, notified: false });
    expect(readUpdateNoticeState().notifiedKey).toBe('');
  });

  it('records check time without notifying when the manifest cannot be fetched', async () => {
    const check = vi.fn(async () => result({ error: 'HTTP 500' }));
    const notify = vi.fn(async () => ({ ok: true, granted: true }));
    const outcome = await runAutoUpdateCheck({ isNativeAndroid: true, now: T0, check, notify });
    expect(outcome).toMatchObject({ checked: true, hasUpdate: false, notified: false });
    expect(notify).not.toHaveBeenCalled();
    expect(readUpdateNoticeState().checkedAt).toBe(T0);
  });
});

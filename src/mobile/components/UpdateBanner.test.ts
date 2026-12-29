import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  getCompanionConfig: vi.fn()
}));

vi.mock('../../lib', () => api);

import { androidBridge } from '../bridge';
import { mobileToast } from '../theme/toast.svelte';
import UpdateBanner from './UpdateBanner.svelte';
import MobileSettingsView from '../views/MobileSettingsView.svelte';

const SHELL_INFO = {
  isNativeAndroid: true,
  shellVersion: '1.0.0-beta.1',
  shellVersionCode: 1,
  bundleVersion: '319.1.5-m.20261229.1',
  activeSlot: 'slot-a' as const,
  hasLinearMotor: false,
  sdkInt: 35,
  safeArea: { top: 24, bottom: 0, left: 0, right: 0 }
};

const PAIRED_CONFIG = {
  serverId: 'pc-1',
  serverName: '宿舍电脑',
  deviceId: 'dev-1',
  deviceName: 'Android 手机',
  platform: 'android-phone' as const,
  deviceToken: 'lo_dev_test',
  endpoints: [
    { kind: 'lan' as const, url: 'http://192.168.1.8:5202' },
    { kind: 'p2p' as const, url: 'http://10.144.144.1:5202' }
  ],
  activeEndpoint: { kind: 'lan' as const, url: 'http://192.168.1.8:5202' },
  wifiOnlyLargeFiles: true,
  autoRealtimeSync: true,
  clockOffsetMs: 0,
  lastSyncAt: Date.now(),
  gatewayOnline: true,
  p2p: {
    enabled: true,
    networkName: 'lo-net',
    networkSecret: 'secret',
    pcVirtualIp: '10.144.144.1',
    pcCompanionPort: 5202,
    localForwardPort: 52099,
    peers: ['udp://225284.xyz:11010']
  }
};

const COMPANION_MANIFEST =
  'http://192.168.1.8:5202/api/v1/companion/android-bundle/manifest.json';
const COMPANION_FILES =
  'http://192.168.1.8:5202/api/v1/companion/android-bundle/files/';
const PUBLIC_MANIFEST = 'https://learningos2026.xyz/android-bundle/manifest.json';

interface BridgeCalls {
  haptic: string[];
  checkArgs: Array<{ manifestUrl: string; headersJson: string }>;
  applyArgs: Array<{ manifestUrl: string; filesBaseUrl: string; headersJson: string }>;
  restarted: number;
  rolledBack: number;
}

interface BridgeController {
  calls: BridgeCalls;
  setShellInfo: (value: Record<string, unknown>) => void;
  setCheckResponse: (value: Record<string, unknown>) => void;
  setCheckReject: (message: string | null) => void;
  setApplyResponse: (value: Record<string, unknown>) => void;
  setApplyReject: (message: string | null) => void;
  setPacks: (value: Array<Record<string, unknown>>) => void;
}

let app: ReturnType<typeof mount> | null = null;
let bridge: BridgeController;

const text = () => document.body.textContent ?? '';

function buttonByText(label: string): HTMLButtonElement {
  const btn = Array.from(document.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === label
  );
  if (!btn) {
    throw new Error(`找不到按钮「${label}」，当前文本：${text().slice(0, 400)}`);
  }
  return btn as HTMLButtonElement;
}

function installBridge(): BridgeController {
  const calls: BridgeCalls = {
    haptic: [],
    checkArgs: [],
    applyArgs: [],
    restarted: 0,
    rolledBack: 0
  };
  let shellInfo: Record<string, unknown> = { ...SHELL_INFO };
  let checkResponse: Record<string, unknown> = {
    hasUpdate: false,
    requiresShellUpgrade: false,
    currentBundleVersion: SHELL_INFO.bundleVersion,
    diffFileCount: 0,
    diffBytes: 0
  };
  let checkReject: string | null = null;
  let applyResponse: Record<string, unknown> = {
    ok: true,
    targetSlot: 'slot-b',
    bundleVersion: '319.1.5-m.20261229.2',
    downloadedFiles: 0,
    downloadedBytes: 0,
    reusedFiles: 0
  };
  let applyReject: string | null = null;
  let packs: Array<Record<string, unknown>> = [
    { id: 'tts-joe', installed: true, bytes: 62914560 },
    { id: 'pronunciation-en', installed: false, bytes: 0 },
    { id: 'sensevoice-small-int8', installed: false, bytes: 0 }
  ];

  const raw = {
    getShellInfoJson: () => JSON.stringify(shellInfo),
    haptic: (pattern: string) => {
      calls.haptic.push(pattern);
    },
    checkBundleUpdateAsync: (requestId: string, manifestUrl: string, headersJson: string) => {
      calls.checkArgs.push({ manifestUrl, headersJson });
      if (checkReject) {
        window.__LO_ANDROID_RESOLVE__?.(
          requestId,
          false,
          JSON.stringify({ error: checkReject })
        );
        return;
      }
      window.__LO_ANDROID_RESOLVE__?.(requestId, true, JSON.stringify(checkResponse));
    },
    applyBundleUpdateAsync: (
      requestId: string,
      manifestUrl: string,
      filesBaseUrl: string,
      headersJson: string
    ) => {
      calls.applyArgs.push({ manifestUrl, filesBaseUrl, headersJson });
      if (applyReject) {
        window.__LO_ANDROID_RESOLVE__?.(
          requestId,
          false,
          JSON.stringify({ error: applyReject })
        );
        return;
      }
      window.__LO_ANDROID_RESOLVE__?.(requestId, true, JSON.stringify(applyResponse));
    },
    restartToPendingBundle: () => {
      calls.restarted += 1;
    },
    rollbackToBuiltinBundle: () => {
      calls.rolledBack += 1;
      shellInfo = { ...shellInfo, activeSlot: 'builtin', bundleVersion: 'builtin' };
    },
    listExternalPacksJson: () => JSON.stringify(packs)
  };

  window.__LO_ANDROID__ = raw as unknown as NonNullable<Window['__LO_ANDROID__']>;
  return {
    calls,
    setShellInfo: (value) => {
      shellInfo = value;
    },
    setCheckResponse: (value) => {
      checkResponse = value;
    },
    setCheckReject: (message) => {
      checkReject = message;
    },
    setApplyResponse: (value) => {
      applyResponse = value;
    },
    setApplyReject: (message) => {
      applyReject = message;
    },
    setPacks: (value) => {
      packs = value;
    }
  };
}

function clearToasts() {
  for (const item of [...mobileToast.items]) {
    mobileToast.dismiss(item.id);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-theme');
  clearToasts();
  api.getCompanionConfig.mockReturnValue(null);
  bridge = installBridge();
});

afterEach(async () => {
  if (app) {
    await unmount(app);
    app = null;
  }
  clearToasts();
  delete window.__LO_ANDROID__;
  document.documentElement.removeAttribute('data-theme');
});

describe('androidBridge hot update state', () => {
  it('falls back to browser preview state when native bridge is absent', async () => {
    delete window.__LO_ANDROID__;

    const info = await androidBridge.getShellInfo();
    expect(info.isNativeAndroid).toBe(false);
    expect(info.bundleVersion).toBe('dev-local');
    expect(info.activeSlot).toBe('builtin');

    const check = await androidBridge.checkBundleUpdate(PUBLIC_MANIFEST);
    expect(check.hasUpdate).toBe(false);
    expect(check.error).toContain('浏览器预览态');

    const applied = await androidBridge.applyBundleUpdate(
      PUBLIC_MANIFEST,
      'https://learningos2026.xyz/android-bundle/files/'
    );
    expect(applied.ok).toBe(false);
    expect(applied.error).toContain('安卓原生壳');

    await expect(androidBridge.rollbackToBuiltinBundle()).resolves.toBeUndefined();
    await expect(androidBridge.restartToPendingBundle()).resolves.toBeUndefined();
  });

  it('forwards check, apply, restart and rollback calls to the native bridge', async () => {
    bridge.setCheckResponse({
      hasUpdate: true,
      requiresShellUpgrade: false,
      currentBundleVersion: SHELL_INFO.bundleVersion,
      latestBundleVersion: '319.1.5-m.20261229.2',
      diffFileCount: 2,
      diffBytes: 184320
    });
    bridge.setApplyResponse({
      ok: true,
      targetSlot: 'slot-b',
      bundleVersion: '319.1.5-m.20261229.2',
      downloadedFiles: 2,
      downloadedBytes: 184320,
      reusedFiles: 14
    });

    const headers = { Authorization: 'Bearer lo_dev_test', 'X-LO-Device-Id': 'dev-1' };
    const check = await androidBridge.checkBundleUpdate(COMPANION_MANIFEST, headers);
    expect(check.hasUpdate).toBe(true);
    expect(bridge.calls.checkArgs).toEqual([
      { manifestUrl: COMPANION_MANIFEST, headersJson: JSON.stringify(headers) }
    ]);

    const applied = await androidBridge.applyBundleUpdate(
      COMPANION_MANIFEST,
      COMPANION_FILES,
      headers
    );
    expect(applied.ok).toBe(true);
    expect(applied.targetSlot).toBe('slot-b');
    expect(bridge.calls.applyArgs).toEqual([
      {
        manifestUrl: COMPANION_MANIFEST,
        filesBaseUrl: COMPANION_FILES,
        headersJson: JSON.stringify(headers)
      }
    ]);

    await androidBridge.restartToPendingBundle();
    expect(bridge.calls.restarted).toBe(1);

    await androidBridge.rollbackToBuiltinBundle();
    expect(bridge.calls.rolledBack).toBe(1);
    expect((await androidBridge.getShellInfo()).activeSlot).toBe('builtin');
  });

  it('rejects native failures with the readable error payload', async () => {
    bridge.setCheckReject('更新签名无效');
    bridge.setApplyReject('磁盘空间不足');

    await expect(androidBridge.checkBundleUpdate(COMPANION_MANIFEST)).rejects.toThrow(
      '更新签名无效'
    );
    await expect(
      androidBridge.applyBundleUpdate(COMPANION_MANIFEST, COMPANION_FILES)
    ).rejects.toThrow('磁盘空间不足');
  });
});

describe('UpdateBanner', () => {
  it('auto-checks over the paired companion channel, shows KB diff and applies + restarts', async () => {
    api.getCompanionConfig.mockReturnValue(PAIRED_CONFIG);
    bridge.setCheckResponse({
      hasUpdate: true,
      requiresShellUpgrade: false,
      currentBundleVersion: SHELL_INFO.bundleVersion,
      latestBundleVersion: '319.1.5-m.20261229.2',
      diffFileCount: 3,
      diffBytes: 2621440,
      notes: '修复热更通道与离线词典',
      source: 'companion'
    });
    bridge.setApplyResponse({
      ok: true,
      targetSlot: 'slot-b',
      bundleVersion: '319.1.5-m.20261229.2',
      downloadedFiles: 3,
      downloadedBytes: 2621440,
      reusedFiles: 20
    });
    const onHasUpdateChange = vi.fn();

    app = mount(UpdateBanner, {
      target: document.body,
      props: { autoCheck: true, onHasUpdateChange }
    });

    await vi.waitFor(() => expect(text()).toContain('差异文件 3 个'));
    expect(text()).toContain('2560 KB');
    expect(text()).toContain('319.1.5-m.20261229.2');
    expect(text()).toContain('修复热更通道与离线词典');
    expect(onHasUpdateChange).toHaveBeenCalledWith(true);

    expect(bridge.calls.checkArgs).toHaveLength(1);
    expect(bridge.calls.checkArgs[0].manifestUrl).toBe(COMPANION_MANIFEST);
    const checkHeaders = JSON.parse(bridge.calls.checkArgs[0].headersJson) as Record<string, string>;
    expect(checkHeaders.Authorization).toBe('Bearer lo_dev_test');
    expect(checkHeaders['X-LO-Device-Id']).toBe('dev-1');

    buttonByText('立即增量热更新').click();
    await vi.waitFor(() => expect(text()).toContain('待重启生效'));
    expect(text()).toContain('重启生效');
    expect(text()).toContain('slot-b');
    expect(text()).toContain('2560 KB');
    expect(text()).toContain('复用本地未变文件 20 个');
    expect(bridge.calls.applyArgs).toHaveLength(1);
    expect(bridge.calls.applyArgs[0].manifestUrl).toBe(COMPANION_MANIFEST);
    expect(bridge.calls.applyArgs[0].filesBaseUrl).toBe(COMPANION_FILES);
    expect(bridge.calls.haptic).toContain('toolDone');

    buttonByText('立即重启生效').click();
    expect(bridge.calls.restarted).toBe(1);
  });

  it('honors a custom public manifest, warns on shell upgrade and blocks apply', async () => {
    bridge.setCheckResponse({
      hasUpdate: true,
      requiresShellUpgrade: true,
      minShellVersionCode: 12,
      currentBundleVersion: SHELL_INFO.bundleVersion,
      latestBundleVersion: '319.1.5-m.20261229.2',
      diffFileCount: 1,
      diffBytes: 4096
    });

    app = mount(UpdateBanner, {
      target: document.body,
      props: { publicManifestUrl: 'https://mirror.example.com/android-bundle/manifest.json' }
    });
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());

    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain('最低 versionCode 12'));
    expect(text()).toContain('差异文件 1 个');
    expect(text()).toContain('4 KB');
    expect(bridge.calls.checkArgs[0].manifestUrl).toBe(
      'https://mirror.example.com/android-bundle/manifest.json'
    );
    expect(bridge.calls.checkArgs[0].headersJson).toBe('{}');
    expect(buttonByText('立即增量热更新').disabled).toBe(true);

    buttonByText('电脑伴侣内网').click();
    expect(mobileToast.items.at(-1)?.message).toBe('尚未配对电脑伴侣');
    expect(buttonByText('公网通道').getAttribute('aria-pressed')).toBe('true');
  });

  it('switches channels manually and reports an up-to-date bundle', async () => {
    api.getCompanionConfig.mockReturnValue(PAIRED_CONFIG);
    app = mount(UpdateBanner, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('slot-a'));
    expect(buttonByText('电脑伴侣内网').getAttribute('aria-pressed')).toBe('true');

    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain(`当前 ${SHELL_INFO.bundleVersion} 已是最新`));
    expect(text()).toContain('已是最新');
    expect(bridge.calls.checkArgs[0].manifestUrl).toBe(COMPANION_MANIFEST);
    expect(bridge.calls.haptic).toContain('tap');

    buttonByText('公网通道').click();
    await vi.waitFor(() =>
      expect(buttonByText('公网通道').getAttribute('aria-pressed')).toBe('true')
    );
    expect(bridge.calls.haptic).toContain('selection');
    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(bridge.calls.checkArgs).toHaveLength(2));
    expect(bridge.calls.checkArgs[1].manifestUrl).toBe(PUBLIC_MANIFEST);
    expect(bridge.calls.checkArgs[1].headersJson).toBe('{}');
  });

  it('skips auto-check in browser preview and reports the preview limitation on manual check', async () => {
    delete window.__LO_ANDROID__;
    app = mount(UpdateBanner, {
      target: document.body,
      props: { autoCheck: true }
    });

    await vi.waitFor(() => expect(text()).toContain('浏览器预览态'));
    expect(document.querySelector('[data-update-phase]')?.getAttribute('data-update-phase')).toBe(
      'idle'
    );
    expect(buttonByText('检查更新')).toBeTruthy();

    buttonByText('检查更新').click();
    await vi.waitFor(() =>
      expect(document.querySelector('.m-update-error')?.textContent ?? '').toContain(
        '热更新仅在安卓原生壳内生效'
      )
    );
    expect(text()).toContain('更新异常');
  });

  it('surfaces check rejection, retries and recovers', async () => {
    bridge.setCheckReject('签名校验失败');
    app = mount(UpdateBanner, { target: document.body });
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());

    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain('签名校验失败'));
    expect(text()).toContain('更新异常');
    expect(buttonByText('重试检查')).toBeTruthy();

    bridge.setCheckReject(null);
    bridge.setCheckResponse({
      hasUpdate: true,
      requiresShellUpgrade: false,
      currentBundleVersion: SHELL_INFO.bundleVersion,
      latestBundleVersion: '319.1.5-m.20261229.2',
      diffFileCount: 1,
      diffBytes: 40960
    });
    buttonByText('重试检查').click();
    await vi.waitFor(() => expect(text()).toContain('差异文件 1 个'));
    expect(text()).toContain('40 KB');
  });

  it('retries a failed apply and can roll back to builtin from ready state', async () => {
    bridge.setCheckResponse({
      hasUpdate: true,
      requiresShellUpgrade: false,
      currentBundleVersion: SHELL_INFO.bundleVersion,
      latestBundleVersion: '319.1.5-m.20261229.2',
      diffFileCount: 2,
      diffBytes: 184320
    });
    bridge.setApplyReject('磁盘空间不足');

    app = mount(UpdateBanner, { target: document.body });
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());
    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain('差异文件 2 个'));

    buttonByText('立即增量热更新').click();
    await vi.waitFor(() => expect(text()).toContain('磁盘空间不足'));
    expect(buttonByText('重试增量热更新')).toBeTruthy();
    expect(buttonByText('回退到内置版本')).toBeTruthy();

    bridge.setApplyReject(null);
    bridge.setApplyResponse({
      ok: true,
      targetSlot: 'slot-b',
      bundleVersion: '319.1.5-m.20261229.2',
      downloadedFiles: 2,
      downloadedBytes: 184320,
      reusedFiles: 10
    });
    buttonByText('重试增量热更新').click();
    await vi.waitFor(() => expect(text()).toContain('待重启生效'));
    expect(text()).toContain('重启生效');
    expect(text()).toContain('slot-b');

    buttonByText('回退到内置版本').click();
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());
    expect(bridge.calls.rolledBack).toBe(1);
    expect(text()).not.toContain('待重启生效');
    expect(text()).toContain('槽位 builtin');
  });
});

describe('MobileSettingsView hot update and pack cards', () => {
  it('shows active slot, shell/bundle versions, auto-checks and rolls back to builtin', async () => {
    api.getCompanionConfig.mockReturnValue(PAIRED_CONFIG);
    app = mount(MobileSettingsView, { target: document.body });

    await vi.waitFor(() => expect(text()).toContain('热更槽位 A（slot-a）'));
    expect(text()).toContain(SHELL_INFO.shellVersion);
    expect(text()).toContain(`versionCode ${SHELL_INFO.shellVersionCode}`);
    expect(text()).toContain(SHELL_INFO.bundleVersion);
    expect(document.querySelector('[data-active-slot]')?.getAttribute('data-active-slot')).toBe(
      'slot-a'
    );

    await vi.waitFor(() => expect(bridge.calls.checkArgs).toHaveLength(1));
    expect(bridge.calls.checkArgs[0].manifestUrl).toBe(COMPANION_MANIFEST);

    const rollbackBtn = buttonByText('一键回退内置安全版');
    expect(rollbackBtn.disabled).toBe(false);
    rollbackBtn.click();

    await vi.waitFor(() => expect(bridge.calls.rolledBack).toBe(1));
    await vi.waitFor(() => expect(text()).toContain('内置安装包（builtin）'));
    expect(bridge.calls.haptic).toContain('snap');
    expect(text()).toContain('当前已运行在内置安全版');
    expect(buttonByText('一键回退内置安全版').disabled).toBe(true);
  });

  it('renders slot-b and builtin slots with accurate rollback state', async () => {
    bridge.setShellInfo({
      ...SHELL_INFO,
      activeSlot: 'slot-b',
      bundleVersion: '319.1.5-m.20261229.9'
    });
    app = mount(MobileSettingsView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('热更槽位 B（slot-b）'));
    expect(text()).toContain('319.1.5-m.20261229.9');
    expect(document.querySelector('[data-active-slot]')?.getAttribute('data-active-slot')).toBe(
      'slot-b'
    );
    expect(buttonByText('一键回退内置安全版').disabled).toBe(false);

    await unmount(app);
    app = null;
    document.body.innerHTML = '';
    bridge.setShellInfo({ ...SHELL_INFO, activeSlot: 'builtin', bundleVersion: 'builtin' });
    app = mount(MobileSettingsView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('当前已运行在内置安全版'));
    expect(text()).toContain('内置安装包（builtin）');
    expect(document.querySelector('[data-active-slot]')?.getAttribute('data-active-slot')).toBe(
      'builtin'
    );
    expect(buttonByText('一键回退内置安全版').disabled).toBe(true);
  });

  it('shows external pack install state and refreshes it on demand', async () => {
    app = mount(MobileSettingsView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('已安装 · 60.0 MB'));

    const rowsBefore = Array.from(document.querySelectorAll('.m-pack-row'));
    expect(rowsBefore).toHaveLength(3);
    expect(
      document.querySelector('[data-pack-id="tts-joe"]')?.getAttribute('data-installed')
    ).toBe('true');
    expect(
      document.querySelector('[data-pack-id="pronunciation-en"]')?.getAttribute('data-installed')
    ).toBe('false');

    bridge.setPacks([
      { id: 'tts-joe', installed: true, bytes: 62914560 },
      { id: 'pronunciation-en', installed: true, bytes: 76546048, version: '1.0.0' },
      { id: 'sensevoice-small-int8', installed: false, bytes: 0 }
    ]);
    buttonByText('刷新状态').click();
    await vi.waitFor(() => expect(text()).toContain('v1.0.0'));
    expect(
      document.querySelector('[data-pack-id="pronunciation-en"]')?.getAttribute('data-installed')
    ).toBe('true');

    buttonByText('获取方式').click();
    expect(bridge.calls.haptic).toContain('tap');
    expect(mobileToast.items.at(-1)?.message).toContain('获取方式');
  });
});

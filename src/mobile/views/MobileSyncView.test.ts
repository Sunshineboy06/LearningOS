import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  addCompanionEndpoint: vi.fn(),
  clearCompanionConfig: vi.fn(),
  evictAllLocalArticleCaches: vi.fn(),
  evictLocalArticleCache: vi.fn(),
  fetchCompanionCatalog: vi.fn(),
  getAndroidP2pTunnelStatus: vi.fn(),
  getAndroidRealtimeSyncState: vi.fn(),
  getAndroidStorageSummary: vi.fn(),
  getCompanionConfig: vi.fn(),
  listLocalArticleIds: vi.fn(),
  onAndroidRealtimeSyncState: vi.fn(),
  onCompanionChanged: vi.fn(),
  pairWithCompanion: vi.fn(),
  pairWithCompanionApproval: vi.fn(),
  refreshCompanionConnection: vi.fn(),
  removeCompanionEndpoint: vi.fn(),
  repairAndroidLocalCache: vi.fn(),
  sendFileToCompanion: vi.fn(),
  switchCompanionEndpoint: vi.fn(),
  syncLightweightWithCompanion: vi.fn(),
  syncSelectedFromCompanion: vi.fn(),
  updateCompanionPrefs: vi.fn()
}));

vi.mock('../../lib', () => api);

const capsApi = vi.hoisted(() => ({
  fetchCompanionCapabilities: vi.fn()
}));

vi.mock('../bridge/companionCapabilities', () => capsApi);

import MobileSyncView from './MobileSyncView.svelte';
import MobileSettingsView from './MobileSettingsView.svelte';
import UpdateBanner from '../components/UpdateBanner.svelte';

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

const pairedConfig = {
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

const catalog = {
  serverId: 'pc-1',
  serverName: '宿舍电脑',
  pcMigrated: true,
  generatedAt: Date.now(),
  courses: [{ id: 'c1', name: '数学分析', articleCount: 1 }],
  items: [
    {
      id: 'a1',
      title: '高等数学讲义.pdf',
      kind: 'pdf',
      spaceId: 'c1',
      spaceName: '数学分析',
      hasBinary: true,
      sizeBytes: 1572864,
      updatedAt: Date.now()
    },
    {
      id: 'a2',
      title: '英语阅读材料',
      kind: 'article',
      hasBinary: false,
      sizeBytes: 204800,
      updatedAt: Date.now()
    }
  ],
  counts: { articles: 2, words: 128, notes: 9 }
};

const syncSummary = {
  pushedTables: 2,
  pushedRows: 3,
  pulledRows: 5,
  endpoint: { kind: 'lan' as const, url: 'http://192.168.1.8:5202' },
  syncedAt: Date.now(),
  transferredBytes: 1572864,
  transferDurationMs: 420,
  avgSpeedBytesPerSec: 3744960
};

const pingResult = {
  ok: true,
  endpoint: { kind: 'lan' as const, url: 'http://192.168.1.8:5202' },
  latencyMs: 18,
  serverId: 'pc-1',
  serverName: '宿舍电脑',
  serverNow: Date.now(),
  clockOffsetMs: 0,
  gatewayOnline: true
};

const storageSummary = {
  cachedArticleCount: 2,
  cachedBlobCount: 2,
  cachedObjectCount: 1,
  cachedMediaBytes: 12 * 1024 * 1024,
  lightweightWordCount: 128,
  lightweightNoteCount: 9,
  lightweightInquiryCount: 4,
  lightweightCourseCount: 3,
  orphanRecordCount: 0,
  pendingRealtimePushCount: 1
};

const realtimeState = {
  enabled: true,
  running: false,
  status: 'idle' as const,
  pendingChanges: 2,
  lastSyncAt: Date.now(),
  lastError: null
};

interface BridgeCalls {
  haptic: string[];
  statusBars: Array<[string, string]>;
  checkArgs: Array<[string, string]>;
  applyArgs: Array<[string, string, string]>;
  restarted: number;
  rolledBack: number;
}

interface BridgeController {
  calls: BridgeCalls;
  setCheckResponse: (value: Record<string, unknown>) => void;
  setApplyResponse: (value: Record<string, unknown>) => void;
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
    statusBars: [],
    checkArgs: [],
    applyArgs: [],
    restarted: 0,
    rolledBack: 0
  };
  let checkResponse: Record<string, unknown> = {
    hasUpdate: false,
    requiresShellUpgrade: false,
    currentBundleVersion: SHELL_INFO.bundleVersion,
    diffFileCount: 0,
    diffBytes: 0
  };
  let applyResponse: Record<string, unknown> = {
    ok: true,
    targetSlot: 'slot-a',
    bundleVersion: '319.1.5-m.20261229.2',
    downloadedFiles: 0,
    downloadedBytes: 0,
    reusedFiles: 0
  };
  let packs: Array<Record<string, unknown>> = [
    { id: 'tts-joe', installed: true, bytes: 62914560 },
    { id: 'pronunciation-en', installed: false, bytes: 0 },
    { id: 'sensevoice-small-int8', installed: false, bytes: 0 }
  ];
  const raw = {
    getShellInfoJson: () => JSON.stringify(SHELL_INFO),
    haptic: (pattern: string) => {
      calls.haptic.push(pattern);
    },
    setStatusBar: (style: string, colorHex: string) => {
      calls.statusBars.push([style, colorHex]);
    },
    checkBundleUpdateAsync: (requestId: string, manifestUrl: string, headersJson: string) => {
      calls.checkArgs.push([manifestUrl, headersJson]);
      window.__LO_ANDROID_RESOLVE__?.(requestId, true, JSON.stringify(checkResponse));
    },
    applyBundleUpdateAsync: (
      requestId: string,
      manifestUrl: string,
      filesBaseUrl: string,
      headersJson: string
    ) => {
      calls.applyArgs.push([manifestUrl, filesBaseUrl, headersJson]);
      window.__LO_ANDROID_RESOLVE__?.(requestId, true, JSON.stringify(applyResponse));
    },
    restartToPendingBundle: () => {
      calls.restarted += 1;
    },
    rollbackToBuiltinBundle: () => {
      calls.rolledBack += 1;
    },
    listExternalPacksJson: () => JSON.stringify(packs)
  };
  window.__LO_ANDROID__ = raw as unknown as NonNullable<Window['__LO_ANDROID__']>;
  return {
    calls,
    setCheckResponse: (value) => {
      checkResponse = value;
    },
    setApplyResponse: (value) => {
      applyResponse = value;
    },
    setPacks: (value) => {
      packs = value;
    }
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.theme;

  api.getCompanionConfig.mockReturnValue(null);
  api.getAndroidRealtimeSyncState.mockReturnValue({ ...realtimeState });
  api.onAndroidRealtimeSyncState.mockReturnValue(() => {});
  api.onCompanionChanged.mockReturnValue(() => {});
  api.getAndroidStorageSummary.mockResolvedValue({ ...storageSummary });
  api.listLocalArticleIds.mockResolvedValue(new Set(['a1']));
  api.getAndroidP2pTunnelStatus.mockResolvedValue(null);
  api.refreshCompanionConnection.mockResolvedValue(null);
  api.fetchCompanionCatalog.mockResolvedValue(catalog);
  api.pairWithCompanion.mockResolvedValue(pairedConfig);
  api.pairWithCompanionApproval.mockResolvedValue(pairedConfig);
  api.syncLightweightWithCompanion.mockResolvedValue(syncSummary);
  api.syncSelectedFromCompanion.mockResolvedValue(syncSummary);
  api.sendFileToCompanion.mockResolvedValue({
    articleId: 'img-1',
    title: '板书.jpg',
    synced: syncSummary
  });
  api.clearCompanionConfig.mockImplementation(() => {});
  api.updateCompanionPrefs.mockImplementation((patch: Record<string, unknown>) => ({
    ...pairedConfig,
    ...patch
  }));
  api.evictLocalArticleCache.mockResolvedValue(undefined);
  api.evictAllLocalArticleCaches.mockResolvedValue({
    evictedArticles: 2,
    reclaimedBytes: 12 * 1024 * 1024
  });
  api.repairAndroidLocalCache.mockResolvedValue({
    removedOrphanSummaries: 1,
    removedOrphanBlobs: 0,
    removedOrphanPages: 0,
    removedOrphanObjects: 0,
    reclaimedBytes: 4096
  });
  api.switchCompanionEndpoint.mockResolvedValue(pingResult);
  api.addCompanionEndpoint.mockReturnValue(pairedConfig);
  api.removeCompanionEndpoint.mockReturnValue(pairedConfig);
  capsApi.fetchCompanionCapabilities.mockResolvedValue({
    ok: true,
    aiChat: true,
    aiLabel: '电脑端已配 AI / 本地网关',
    gatewayOnline: true,
    asr: true,
    pronunciation: true,
    otaBundle: true
  });

  bridge = installBridge();
});

let scannerCleanup: (() => void) | null = null;

function installScanner(rawValues: Array<string | null>) {
  const origMedia = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const origBarcode = Object.getOwnPropertyDescriptor(window, 'BarcodeDetector');
  const origReady = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState');
  const origPlay = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'play');
  const origPause = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'pause');
  const origSrcObject = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');
  const sources = new WeakMap<object, unknown>();
  let index = 0;
  const stopTrack = vi.fn();
  const getUserMedia = vi.fn().mockResolvedValue({
    getTracks: () => [{ stop: stopTrack }]
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia }
  });
  Object.defineProperty(window, 'BarcodeDetector', {
    configurable: true,
    writable: true,
    value: class {
      detect = vi.fn().mockImplementation(async () => {
        const value = rawValues[Math.min(index, rawValues.length - 1)];
        index += 1;
        return value == null ? [] : [{ rawValue: value }];
      });
    }
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
    configurable: true,
    get: () => 4
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    writable: true,
    value: vi.fn().mockResolvedValue(undefined)
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    writable: true,
    value: vi.fn()
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    configurable: true,
    get() {
      return sources.get(this) ?? null;
    },
    set(value: unknown) {
      sources.set(this, value);
    }
  });
  scannerCleanup = () => {
    if (origBarcode) Object.defineProperty(window, 'BarcodeDetector', origBarcode);
    else delete (window as unknown as Record<string, unknown>).BarcodeDetector;
    if (origMedia) Object.defineProperty(navigator, 'mediaDevices', origMedia);
    else delete (navigator as unknown as Record<string, unknown>).mediaDevices;
    for (const [proto, key, desc] of [
      [HTMLMediaElement.prototype, 'readyState', origReady],
      [HTMLMediaElement.prototype, 'play', origPlay],
      [HTMLMediaElement.prototype, 'pause', origPause],
      [HTMLMediaElement.prototype, 'srcObject', origSrcObject]
    ] as const) {
      if (desc) Object.defineProperty(proto, key, desc);
      else delete (proto as unknown as Record<string, unknown>)[key];
    }
  };
  return { getUserMedia, stopTrack };
}

afterEach(async () => {
  if (app) {
    await unmount(app);
    app = null;
  }
  scannerCleanup?.();
  scannerCleanup = null;
  delete window.__LO_ANDROID__;
  delete document.documentElement.dataset.theme;
});

describe('MobileSyncView', () => {
  it('renders pairing panel and local storage management when unpaired', async () => {
    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('配对并连接电脑'));
    await vi.waitFor(() => expect(text()).toContain('本机已缓存资料'));

    expect(text()).toContain('配对电脑伴侣');
    expect(text()).toContain('配对串');
    expect(text()).toContain('填入 USB 直连地址');
    expect(text()).not.toContain('轻量同步概览');
    expect(text()).not.toContain('从电脑按需拉取课件');
    expect(text()).toContain('本机存储与缓存管理');
    expect(text()).toContain('12.0 MB');
    expect(text()).not.toContain('立即同步');
    expect(document.querySelector('.m-sync-sub')).toBeNull();
    expect(text()).not.toContain('轻量学习资产');
    expect(text()).not.toContain('待实时推送');
    expect(document.querySelector('[data-capabilities-panel="true"]')).toBeNull();
    const root = document.querySelector<HTMLElement>('[data-sync-layout]')!;
    expect(root.dataset.formFactor).toBe('phone');
    expect(root.dataset.syncLayout).toBe('unpaired-focus');
    expect(document.querySelector('.m-sync-layout')?.classList.contains('is-unpaired')).toBe(true);
    expect(document.querySelector('.m-storage-card')).toBeTruthy();
  });

  it('uses a two-pane workspace on tablet and keeps unpaired tablet focused', async () => {
    api.getCompanionConfig.mockReturnValue(pairedConfig);
    api.refreshCompanionConnection.mockResolvedValue(pingResult);

    app = mount(MobileSyncView, {
      target: document.body,
      props: { formFactor: 'tablet-landscape' }
    });
    await vi.waitFor(() => expect(text()).toContain('高等数学讲义.pdf'));
    const pairedRoot = document.querySelector<HTMLElement>('[data-sync-layout]')!;
    expect(pairedRoot.dataset.formFactor).toBe('tablet-landscape');
    expect(pairedRoot.dataset.syncLayout).toBe('paired-two-pane');
    expect(document.querySelector('.m-sync-layout')?.classList.contains('is-paired')).toBe(true);
    expect(document.querySelector('.m-overview-card')).toBeTruthy();
    expect(document.querySelector('.m-storage-card')).toBeTruthy();
    expect(document.querySelector('.m-catalog-card')).toBeTruthy();

    await unmount(app);
    app = null;
    document.body.innerHTML = '';
    api.getCompanionConfig.mockReturnValue(null);
    app = mount(MobileSyncView, {
      target: document.body,
      props: { formFactor: 'tablet-portrait' }
    });
    await vi.waitFor(() => expect(text()).toContain('配对并连接电脑'));
    const unpairedRoot = document.querySelector<HTMLElement>('[data-sync-layout]')!;
    expect(unpairedRoot.dataset.syncLayout).toBe('unpaired-two-pane');
    expect(document.querySelector('.m-sync-layout')?.classList.contains('is-unpaired')).toBe(true);
    expect(text()).not.toContain('轻量同步概览');
    expect(text()).not.toContain('从电脑按需拉取课件');
    expect(document.querySelector('.m-storage-card')).toBeTruthy();
  });

  it('pairs via USB one-click approval flow, shows waiting state and can cancel', async () => {
    let capturedSignal: AbortSignal | undefined;
    let capturedOnProgress: ((phase: 'waiting' | 'approved', info: { url: string; expiresAt: number }) => void) | undefined;
    api.pairWithCompanionApproval.mockImplementation(
      (opts: {
        url: string;
        via?: string;
        signal?: AbortSignal;
        onProgress?: (phase: 'waiting' | 'approved', info: { url: string; expiresAt: number }) => void;
      }) =>
        new Promise((_resolve, reject) => {
          capturedSignal = opts.signal;
          capturedOnProgress = opts.onProgress;
          opts.onProgress?.('waiting', { url: opts.url, expiresAt: Date.now() + 60_000 });
          opts.signal?.addEventListener('abort', () => reject(new Error('已取消配对请求')));
        })
    );

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('USB 一键配对'));
    expect(text()).toContain('搜索附近的电脑');

    buttonByText('USB 一键配对').click();
    await vi.waitFor(() => expect(text()).toContain('等待电脑端确认'));
    expect(text()).toContain('取消配对请求');
    expect(api.pairWithCompanionApproval).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'http://127.0.0.1:5202', via: 'usb' })
    );

    buttonByText('取消配对请求').click();
    await vi.waitFor(() => expect(capturedSignal?.aborted).toBe(true));
    expect(capturedOnProgress).toBeTypeOf('function');
    await vi.waitFor(() => expect(text()).toContain('已取消配对请求'));
  });

  it('completes USB one-click pairing after desktop approval', async () => {
    let paired = false;
    api.getCompanionConfig.mockImplementation(() => (paired ? pairedConfig : null));
    api.pairWithCompanionApproval.mockImplementation(
      async (opts: {
        url: string;
        onProgress?: (phase: 'waiting' | 'approved', info: { url: string; expiresAt: number }) => void;
      }) => {
        opts.onProgress?.('waiting', { url: opts.url, expiresAt: Date.now() + 60_000 });
        opts.onProgress?.('approved', { url: opts.url, expiresAt: Date.now() + 60_000 });
        paired = true;
        return pairedConfig;
      }
    );

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('USB 一键配对'));
    buttonByText('USB 一键配对').click();
    await vi.waitFor(() => expect(text()).toContain('局域网 Wi-Fi'));
    expect(text()).toContain('宿舍电脑');
    expect(text()).not.toContain('尚未配对');
  });

  it('discovers LAN companions and requests pairing when one is selected', async () => {
    let paired = false;
    api.getCompanionConfig.mockImplementation(() => (paired ? pairedConfig : null));
    const raw = window.__LO_ANDROID__ as unknown as Record<string, unknown>;
    raw.discoverCompanionsAsync = (id: string, timeoutMs: number) => {
      expect(timeoutMs).toBe(2500);
      window.__LO_ANDROID_RESOLVE__?.(
        id,
        true,
        JSON.stringify({
          items: [
            {
              serverId: 'lo_pc2',
              serverName: '书房电脑',
              url: 'http://192.168.1.20:5202',
              address: '192.168.1.20',
              port: 5202
            }
          ]
        })
      );
    };
    api.pairWithCompanionApproval.mockImplementation(
      async (opts: {
        url: string;
        onProgress?: (phase: 'waiting' | 'approved', info: { url: string; expiresAt: number }) => void;
      }) => {
        opts.onProgress?.('waiting', { url: opts.url, expiresAt: Date.now() + 60_000 });
        opts.onProgress?.('approved', { url: opts.url, expiresAt: Date.now() + 60_000 });
        paired = true;
        return pairedConfig;
      }
    );

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('搜索附近的电脑'));
    buttonByText('搜索附近的电脑').click();
    await vi.waitFor(() => expect(text()).toContain('书房电脑'));

    const discoveredBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('书房电脑')
    ) as HTMLButtonElement | undefined;
    expect(discoveredBtn).toBeTruthy();
    discoveredBtn!.click();
    await vi.waitFor(() =>
      expect(api.pairWithCompanionApproval).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'http://192.168.1.20:5202', via: 'lan' })
      )
    );
    await vi.waitFor(() => expect(text()).toContain('局域网 Wi-Fi'));
    expect(text()).not.toContain('尚未配对');
  });

  it('pairs by scanning the desktop pairing QR with the in-app camera scanner', async () => {
    let paired = false;
    api.getCompanionConfig.mockImplementation(() => (paired ? pairedConfig : null));
    const payload = JSON.stringify({
      v: 1,
      serverId: 'pc-1',
      serverName: '宿舍电脑',
      endpoints: [
        { kind: 'lan', url: 'http://192.168.1.8:5202' },
        { kind: 'lan', url: 'http://127.0.0.1:5202' },
        { kind: 'vpn', url: 'http://100.76.129.64:5202' }
      ],
      pin: '123456',
      nonce: '0123456789abcdef0123456789abcdef',
      expiresAt: Date.now() + 60_000
    });
    api.pairWithCompanion.mockImplementation(async () => {
      paired = true;
      return pairedConfig;
    });
    const scanner = installScanner([null, payload]);

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(buttonByText('扫码配对')).toBeTruthy());
    buttonByText('扫码配对').click();
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"][aria-label="扫描电脑端配对二维码"]')).toBeTruthy()
    );
    expect(scanner.getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: false,
        video: expect.objectContaining({ facingMode: { ideal: 'environment' } })
      })
    );
    await vi.waitFor(() => expect(api.pairWithCompanion).toHaveBeenCalledTimes(1), { timeout: 3000 });
    const arg = api.pairWithCompanion.mock.calls[0][0] as { rawOrUrl: string; pin?: string };
    expect(arg.pin).toBe('123456');
    const normalized = JSON.parse(arg.rawOrUrl) as { endpoints: Array<{ url: string }>; nonce: string };
    expect(normalized.endpoints.map((ep) => ep.url)).toEqual([
      'http://192.168.1.8:5202',
      'http://127.0.0.1:5202',
      'http://100.76.129.64:5202'
    ]);
    expect(normalized.nonce).toBe('0123456789abcdef0123456789abcdef');
    await vi.waitFor(() => expect(text()).toContain('局域网 Wi-Fi'));
    expect(document.querySelector('[role="dialog"][aria-label="扫描电脑端配对二维码"]')).toBeNull();
    expect(scanner.stopTrack).toHaveBeenCalled();
    expect(text()).not.toContain('尚未配对');
  });

  it('rejects a non-pairing QR code and keeps the manual form available', async () => {
    installScanner(['https://example.com/not-a-pair-code']);
    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(buttonByText('扫码配对')).toBeTruthy());
    buttonByText('扫码配对').click();
    await vi.waitFor(() => expect(text()).toContain('这不是 Learning OS 电脑端配对二维码'), {
      timeout: 3000
    });
    expect(api.pairWithCompanion).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"][aria-label="扫描电脑端配对二维码"]')).toBeNull();
    expect(buttonByText('配对并连接电脑')).toBeTruthy();
  });

  it('renders paired companion status, catalog and downloads selected courseware', async () => {
    api.getCompanionConfig.mockReturnValue(pairedConfig);
    api.refreshCompanionConnection.mockResolvedValue(pingResult);

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('宿舍电脑'));
    await vi.waitFor(() => expect(text()).toContain('高等数学讲义.pdf'));

    expect(text()).toContain('局域网 Wi-Fi');
    expect(text()).toContain('LAN 局域网');
    expect(text()).toContain('USB 直连');
    expect(text()).toContain('P2P 跨网段');
    expect(text()).toContain('128');
    expect(text()).toContain('本机已缓存 1 份');
    expect(text()).toContain('本机已有');

    const row = Array.from(document.querySelectorAll('.m-catalog-row')).find((el) =>
      el.textContent?.includes('高等数学讲义.pdf')
    );
    expect(row).toBeTruthy();
    const checkbox = row!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    await vi.waitFor(() => expect(text()).toContain('下载已选（1 份 · 1.5 MB）'));

    api.syncSelectedFromCompanion.mockImplementation(
      async (options: {
        onProgress?: (progress: {
          stage: string;
          done: number;
          total: number;
          label?: string;
          loadedBytes?: number;
          totalBytes?: number;
        }) => void;
      }) => {
        options.onProgress?.({
          stage: 'download',
          done: 1,
          total: 1,
          label: '正在下载《高等数学讲义.pdf》',
          loadedBytes: 786432,
          totalBytes: 1572864
        });
        return syncSummary;
      }
    );

    buttonByText('下载已选（1 份 · 1.5 MB）').click();
    await vi.waitFor(() => expect(text()).toContain('已下载 1 份资料'));
    expect(api.syncSelectedFromCompanion).toHaveBeenCalledWith(
      expect.objectContaining({
        articleIds: ['a1'],
        syncLearningData: true,
        downloadBinaries: true
      })
    );
    expect(bridge.calls.haptic).toContain('tap');

    api.syncLightweightWithCompanion.mockResolvedValue(syncSummary);
    buttonByText('立即同步').click();
    await vi.waitFor(() => expect(text()).toContain('同步完成'));
    expect(text()).toContain('推送 3 条');
    expect(text()).toContain('拉取 5 条');

    expect(text()).not.toContain('实时状态：');
    expect(text()).not.toContain('轻量学习资产');
    expect(text()).not.toContain('待实时推送');
    expect(text()).not.toContain('当前地址：');
    expect(document.querySelector('.m-stat-grid.is-pair')).toBeTruthy();
    expect(document.querySelector('.m-stat-grid.is-pair')?.textContent).toContain('本机已缓存资料');
    expect(document.querySelector('.m-stat-grid.is-pair')?.textContent).not.toContain('128');
    expect(document.querySelector<HTMLElement>('[data-sync-layout]')?.dataset.syncLayout).toBe(
      'paired-focus'
    );

    buttonByText('通道 (2)').click();
    await vi.waitFor(() => expect(text()).toContain('当前地址：http://192.168.1.8:5202'));
  });

  it('shows four companion capability statuses and force-refreshes them on click', async () => {
    api.getCompanionConfig.mockReturnValue(pairedConfig);
    api.refreshCompanionConnection.mockResolvedValue(pingResult);
    capsApi.fetchCompanionCapabilities.mockResolvedValue({
      ok: true,
      aiChat: true,
      aiLabel: '电脑端已配 AI / 本地网关',
      gatewayOnline: true,
      asr: true,
      pronunciation: false,
      otaBundle: true
    });

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(document.querySelectorAll('[data-capability]')).toHaveLength(4));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-capability="aiChat"]')?.getAttribute('data-enabled')).toBe(
        'true'
      )
    );

    const items = [...document.querySelectorAll<HTMLElement>('[data-capability]')];
    expect(items.map((el) => el.dataset.capability)).toEqual([
      'aiChat',
      'asr',
      'pronunciation',
      'otaBundle'
    ]);
    expect(text()).toContain('电脑能力状态');
    expect(text()).toContain('AI 大脑');
    expect(text()).toContain('SenseVoice 转写');
    expect(text()).toContain('口语代评');
    expect(text()).toContain('书架热更');
    expect(text()).toContain('电脑端已配 AI / 本地网关');
    expect(text()).toContain('需在电脑端开启口语评分');
    expect(text()).toContain('已亮起 3 / 4 项');
    const pronunciationItem = document.querySelector<HTMLElement>('[data-capability="pronunciation"]')!;
    expect(pronunciationItem.getAttribute('data-enabled')).toBe('false');
    expect(pronunciationItem.classList.contains('is-on')).toBe(false);
    expect(document.querySelector('[data-capability="aiChat"]')?.classList.contains('is-on')).toBe(true);
    expect(document.querySelector('.m-cap-icon')).toBeNull();
    expect(document.querySelector('.m-cap-dot')).toBeNull();
    expect(document.querySelector('.m-caps-grid')?.children).toHaveLength(4);
    expect(capsApi.fetchCompanionCapabilities).toHaveBeenCalledWith(
      expect.objectContaining({ config: pairedConfig, force: false })
    );

    const callsBefore = capsApi.fetchCompanionCapabilities.mock.calls.length;
    capsApi.fetchCompanionCapabilities.mockResolvedValue({
      ok: true,
      aiChat: true,
      aiLabel: '电脑端已配 AI / 本地网关',
      gatewayOnline: true,
      asr: true,
      pronunciation: true,
      otaBundle: true
    });
    document.querySelector<HTMLButtonElement>('[data-capabilities-refresh="true"]')!.click();
    await vi.waitFor(() =>
      expect(pronunciationItem.getAttribute('data-enabled')).toBe('true')
    );
    expect(capsApi.fetchCompanionCapabilities.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(capsApi.fetchCompanionCapabilities).toHaveBeenLastCalledWith(
      expect.objectContaining({ config: pairedConfig, force: true })
    );
    await vi.waitFor(() => expect(text()).toContain('已刷新电脑能力状态：4 / 4 项已就绪'));
    expect(pronunciationItem.classList.contains('is-on')).toBe(true);
    expect(bridge.calls.haptic).toContain('tap');
  });

  it('keeps four capability badges visible when the companion probe returns null', async () => {
    api.getCompanionConfig.mockReturnValue(pairedConfig);
    api.refreshCompanionConnection.mockResolvedValue(null);
    capsApi.fetchCompanionCapabilities.mockResolvedValue(null);

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('无法读取电脑能力状态'));

    expect(document.querySelectorAll('[data-capability]')).toHaveLength(4);
    expect(document.querySelector('[data-capability="aiChat"]')?.getAttribute('data-enabled')).toBe(
      'false'
    );
    expect(text()).toContain('待检测');
  });

  it('U2: shows latest sync summary details and a progress bar while syncing', async () => {
    api.getCompanionConfig.mockReturnValue(pairedConfig);
    api.refreshCompanionConnection.mockResolvedValue(pingResult);
    api.getAndroidRealtimeSyncState.mockReturnValue({
      ...realtimeState,
      lastSummary: {
        ...syncSummary,
        pushedRows: 4,
        pulledRows: 6,
        conflicts: 2,
        epochReset: true,
        durationMs: 640
      }
    });
    let releaseSync: (() => void) | undefined;
    api.syncLightweightWithCompanion.mockImplementation(
      async (opts: {
        onProgress?: (progress: { stage: string; done: number; total: number; label?: string }) => void;
      }) => {
        opts.onProgress?.({
          stage: 'learning',
          done: 1,
          total: 2,
          label: '同步轻量学习数据（拉取电脑增量）…'
        });
        await new Promise<void>((resolve) => {
          releaseSync = resolve;
        });
        return { ...syncSummary, pushedRows: 4, pulledRows: 6, conflicts: 2 };
      }
    );

    app = mount(MobileSyncView, { target: document.body });
    await vi.waitFor(() => expect(document.querySelector('[data-sync-summary="true"]')).toBeTruthy());
    expect(text()).toContain('最近一次同步：推送 4 条 · 拉取 6 条');
    expect(text()).toContain('合并冲突 2 条');
    expect(text()).toContain('已重置旧库游标');

    buttonByText('立即同步').click();
    await vi.waitFor(() => expect(document.querySelector('[data-sync-progress="true"]')).toBeTruthy());
    expect(text()).toContain('拉取电脑增量');
    expect(document.querySelector('[data-sync-progress="true"] [role="progressbar"]')).toBeTruthy();

    releaseSync?.();
    await vi.waitFor(() => expect(text()).toContain('同步完成'));
    expect(text()).toContain('推送 4 条');
    expect(text()).toContain('合并冲突 2 条');
  });
});

describe('MobileSettingsView', () => {
  it('switches haptic level, theme and shows motor capability + external packs', async () => {
    app = mount(MobileSettingsView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('转子马达'));

    expect(text()).toContain('完整触感');
    expect(text()).toContain('仅关键节点');
    expect(text()).toContain('当前设备为转子马达');
    expect(text()).toContain('扩展男声 Joe');
    expect(text()).toContain('en_US-joe-medium');
    expect(text()).toContain('pronunciation-en');
    expect(text()).toContain('sensevoice-small-int8');
    expect(text()).toContain('已安装 · 60.0 MB');
    expect(text()).toContain('热更槽位 A');
    expect(text()).toContain(SHELL_INFO.shellVersion);
    expect(document.querySelector('.m-settings')?.getAttribute('data-form-factor')).toBe('phone');
    const shellDetails = document.querySelector<HTMLDetailsElement>('.m-shell-details');
    expect(shellDetails).toBeTruthy();
    expect(shellDetails?.open).toBe(false);
    expect(shellDetails?.querySelector('.m-shell-summary')?.textContent).toContain('本机壳与槽位');
    expect(document.querySelector('.m-settings-sub')).toBeNull();
    expect(document.querySelector('.m-pack-desc')).toBeNull();
    expect(document.querySelector('.m-settings-card.is-quiet')).toBeTruthy();
    expect(document.querySelector('.m-quiet-action')?.textContent).toContain('一键回退内置安全版');
    expect(text()).not.toContain('“跟随系统”会随系统深浅色自动切换');

    buttonByText('仅关键节点').click();
    expect(localStorage.getItem('lo.mobile.haptic.level.v1')).toBe('key-only');
    expect(bridge.calls.haptic).toContain('toggle');

    buttonByText('关闭').click();
    expect(localStorage.getItem('lo.mobile.haptic.level.v1')).toBe('off');

    buttonByText('深色').click();
    expect(localStorage.getItem('lo.mobile.theme.v1')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    buttonByText('浅色').click();
    expect(localStorage.getItem('lo.mobile.theme.v1')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(bridge.calls.statusBars.some(([style]) => style === 'dark')).toBe(true);
  });

  it('collapses advanced settings by default and keeps daily controls outside it', async () => {
    app = mount(MobileSettingsView, { target: document.body });
    await vi.waitFor(() => expect(text()).toContain('转子马达'));

    const advanced = document.querySelector<HTMLDetailsElement>('[data-settings-advanced]');
    expect(advanced).toBeTruthy();
    expect(advanced?.open).toBe(false);
    expect(advanced?.querySelector('.m-advanced-summary')?.textContent).toContain('高级设置');
    expect(advanced?.querySelector('[data-settings-ai]')).toBeTruthy();
    expect(advanced?.querySelector('.m-settings-packs')).toBeTruthy();
    expect(advanced?.querySelector('.m-settings-shell')).toBeTruthy();
    for (const selector of ['.m-settings-theme', '[data-settings-reading]', '.m-settings-haptic']) {
      expect(document.querySelector(selector)?.closest('[data-settings-advanced]')).toBeNull();
    }
  });

  it('shows shell info expanded and arranges cards in two panes on tablet', async () => {
    app = mount(MobileSettingsView, {
      target: document.body,
      props: { formFactor: 'tablet-landscape' }
    });
    await vi.waitFor(() => expect(text()).toContain('转子马达'));

    expect(document.querySelector('.m-settings')?.getAttribute('data-form-factor')).toBe(
      'tablet-landscape'
    );
    expect(document.querySelector('.m-shell-details')).toBeNull();
    expect(document.querySelector('.m-settings-shell .m-card-head')?.textContent).toContain(
      '本机壳与槽位'
    );
    expect(text()).toContain('热更槽位 A');
    expect(text()).toContain(SHELL_INFO.shellVersion);
    expect(document.querySelector('.m-settings-theme')).toBeTruthy();
    expect(document.querySelector('.m-settings-haptic')).toBeTruthy();
    expect(document.querySelector('.m-settings-packs')).toBeTruthy();
    expect(document.querySelector('.m-update-slot')).toBeTruthy();
    expect(document.querySelector('.m-settings-shell')).toBeTruthy();
  });
});

describe('UpdateBanner', () => {
  it('checks incremental update over companion channel and applies + restarts', async () => {
    api.getCompanionConfig.mockReturnValue(pairedConfig);
    bridge.setCheckResponse({
      hasUpdate: true,
      requiresShellUpgrade: false,
      currentBundleVersion: '319.1.5-m.20261229.1',
      latestBundleVersion: '319.1.5-m.20261229.2',
      diffFileCount: 2,
      diffBytes: 184320,
      notes: '修复同步页与设置页',
      source: 'companion'
    });
    bridge.setApplyResponse({
      ok: true,
      targetSlot: 'slot-b',
      bundleVersion: '319.1.5-m.20261229.2',
      downloadedFiles: 2,
      downloadedBytes: 184320,
      reusedFiles: 14
    });

    app = mount(UpdateBanner, {
      target: document.body,
      props: { companionBaseUrl: 'http://192.168.1.8:5202' }
    });
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());

    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain('差异文件 2 个'));
    expect(text()).toContain('180 KB');
    expect(text()).toContain('修复同步页与设置页');

    expect(bridge.calls.checkArgs).toHaveLength(1);
    expect(bridge.calls.checkArgs[0][0]).toBe(
      'http://192.168.1.8:5202/api/v1/companion/android-bundle/manifest.json'
    );
    const checkHeaders = JSON.parse(bridge.calls.checkArgs[0][1]) as Record<string, string>;
    expect(checkHeaders.Authorization).toBe('Bearer lo_dev_test');
    expect(checkHeaders['X-LO-Device-Id']).toBe('dev-1');

    buttonByText('立即增量热更新').click();
    await vi.waitFor(() => expect(text()).toContain('待重启生效'));
    expect(text()).toContain('slot-b');
    expect(bridge.calls.applyArgs).toHaveLength(1);
    expect(bridge.calls.applyArgs[0][1]).toBe(
      'http://192.168.1.8:5202/api/v1/companion/android-bundle/files/'
    );

    buttonByText('立即重启生效').click();
    expect(bridge.calls.restarted).toBe(1);
  });

  it('switches to public channel and reports up-to-date result', async () => {
    app = mount(UpdateBanner, {
      target: document.body,
      props: { companionBaseUrl: 'http://192.168.1.8:5202' }
    });
    await vi.waitFor(() => expect(buttonByText('公网通道')).toBeTruthy());

    buttonByText('公网通道').click();
    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain(`当前 ${SHELL_INFO.bundleVersion} 已是最新`));

    expect(bridge.calls.checkArgs[0][0]).toBe(
      'https://learningos2026.xyz/android-bundle/manifest.json'
    );
    expect(bridge.calls.checkArgs[0][1]).toBe('{}');
    expect(text()).toContain('已是最新');
    expect(buttonByText('重新检查')).toBeTruthy();
  });

  it('degrades gracefully on check error and supports rollback fallback', async () => {
    bridge.setCheckResponse({
      hasUpdate: false,
      requiresShellUpgrade: false,
      currentBundleVersion: SHELL_INFO.bundleVersion,
      diffFileCount: 0,
      diffBytes: 0,
      error: '签名校验失败'
    });

    app = mount(UpdateBanner, { target: document.body });
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());

    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain('签名校验失败'));
    expect(text()).toContain('更新异常');
    expect(buttonByText('重试检查')).toBeTruthy();

    buttonByText('回退到内置版本').click();
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());
    expect(bridge.calls.rolledBack).toBe(1);
    expect(text()).not.toContain('签名校验失败');
  });

  it('falls back with rollback button when apply fails', async () => {
    bridge.setCheckResponse({
      hasUpdate: true,
      requiresShellUpgrade: false,
      currentBundleVersion: SHELL_INFO.bundleVersion,
      latestBundleVersion: '319.1.5-m.20261229.2',
      diffFileCount: 1,
      diffBytes: 40960
    });
    bridge.setApplyResponse({ ok: false, error: '磁盘空间不足' });

    app = mount(UpdateBanner, { target: document.body });
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());

    buttonByText('检查更新').click();
    await vi.waitFor(() => expect(text()).toContain('差异文件 1 个'));
    expect(text()).toContain('40 KB');

    buttonByText('立即增量热更新').click();
    await vi.waitFor(() => expect(text()).toContain('磁盘空间不足'));
    expect(buttonByText('回退到内置版本')).toBeTruthy();

    buttonByText('回退到内置版本').click();
    await vi.waitFor(() => expect(buttonByText('检查更新')).toBeTruthy());
    expect(bridge.calls.rolledBack).toBe(1);
  });
});

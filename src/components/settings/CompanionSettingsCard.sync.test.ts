import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import CompanionSettingsCard from './CompanionSettingsCard.svelte';

const api = vi.hoisted(() => ({
  ANDROID_SYNC_POLICY: [],
  addCompanionEndpoint: vi.fn(),
  approveCompanionPairRequest: vi.fn(),
  clearCompanionConfig: vi.fn(),
  evictAllLocalArticleCaches: vi.fn(),
  evictLocalArticleCache: vi.fn(),
  fetchCompanionCatalog: vi.fn(),
  getAndroidP2pTunnelStatus: vi.fn(async () => null),
  getAndroidRealtimeSyncState: vi.fn(() => ({ status: 'idle', lastSyncAt: null, lastError: '' })),
  getAndroidStorageSummary: vi.fn(),
  getCompanionConfig: vi.fn(() => null),
  getCompanionServerStatus: vi.fn(),
  getDataBackendStatus: vi.fn(async () => null),
  listCompanionPairRequests: vi.fn(async () => []),
  listLocalArticleIds: vi.fn(),
  migrateToLocalService: vi.fn(),
  onAndroidRealtimeSyncState: vi.fn(() => () => {}),
  onCompanionChanged: vi.fn(() => () => {}),
  pairWithCompanion: vi.fn(),
  refreshCompanionConnection: vi.fn(),
  rejectCompanionPairRequest: vi.fn(),
  removeCompanionEndpoint: vi.fn(),
  repairAndroidLocalCache: vi.fn(),
  revokeCompanionDevice: vi.fn(),
  sendFileToCompanion: vi.fn(),
  startCompanionPairing: vi.fn(),
  stopAndroidP2pTunnel: vi.fn(),
  switchCompanionEndpoint: vi.fn(),
  syncLightweightWithCompanion: vi.fn(),
  syncSelectedFromCompanion: vi.fn(),
  toggleCompanionP2p: vi.fn(),
  toggleCompanionServer: vi.fn(),
  updateCompanionPrefs: vi.fn()
}));
vi.mock('../../lib', () => api);

let app: ReturnType<typeof mount> | null = null;
const body = () => document.body.textContent ?? '';

beforeEach(() => {
  vi.clearAllMocks();
  api.listCompanionPairRequests.mockResolvedValue([]);
});

afterEach(async () => {
  if (app) await unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('CompanionSettingsCard three-end sync overview', () => {
  it('U1: shows local PC and paired device telemetry with online state and last sync stats', async () => {
    const now = Date.now();
    api.getCompanionServerStatus.mockResolvedValue({
      enabled: true,
      port: 5202,
      serverId: 'lo_pc_1',
      serverName: '宿舍电脑',
      endpoints: [{ kind: 'lan', url: 'http://192.168.1.5:5202' }],
      p2p: null,
      devices: [
        {
          deviceId: 'phone-1',
          deviceName: 'Pixel 9',
          platform: 'android-phone',
          scopes: ['sync'],
          createdAt: now - 86400000,
          lastSeenAt: now - 1000,
          revokedAt: null,
          lastSyncAt: now - 5000,
          lastPullAt: now - 5000,
          lastPushAt: now - 5000,
          lastPushedRows: 7,
          lastPulledRows: 11,
          lastConflicts: 2,
          lastSyncMs: 640
        },
        {
          deviceId: 'pad-1',
          deviceName: 'vivo Pad3',
          platform: 'android-tablet',
          scopes: ['sync'],
          createdAt: now - 172800000,
          lastSeenAt: now - 3600000,
          revokedAt: null,
          lastSyncAt: null,
          lastPushedRows: null,
          lastPulledRows: null,
          lastConflicts: null,
          lastSyncMs: null
        }
      ]
    });

    app = mount(CompanionSettingsCard, { target: document.body });
    await vi.waitFor(() => expect(document.querySelector('[data-sync-overview="true"]')).toBeTruthy());
    const text = body();
    expect(text).toContain('三端同步总览');
    expect(text).toContain('宿舍电脑');
    expect(text).toContain('本机电脑');
    expect(text).toContain('已绑定 2 台设备');
    expect(text).toContain('Pixel 9');
    expect(text).toContain('推送 7 条');
    expect(text).toContain('拉取 11 条');
    expect(text).toContain('冲突合并 2 条');
    expect(text).toContain('耗时 0.6s');
    expect(text).toContain('上次同步');
    expect(text).toContain('vivo Pad3');
    expect(text).toContain('尚未完成同步');
    expect(text).toContain('离线');
    expect(document.querySelectorAll('[data-device-card]').length).toBe(2);
  });

  it('U1b: summarizes an empty companion with binding guidance when no device is paired', async () => {
    api.getCompanionServerStatus.mockResolvedValue({
      enabled: false,
      port: null,
      serverId: 'lo_pc_1',
      serverName: '学习电脑',
      endpoints: [],
      p2p: null,
      devices: []
    });
    app = mount(CompanionSettingsCard, { target: document.body });
    await vi.waitFor(() => expect(document.querySelector('[data-sync-overview="true"]')).toBeTruthy());
    expect(body()).toContain('同步中心未开启');
    expect(body()).toContain('尚未绑定手机或平板');
  });
});

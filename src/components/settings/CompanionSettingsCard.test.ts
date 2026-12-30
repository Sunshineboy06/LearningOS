import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import CompanionSettingsCard from './CompanionSettingsCard.svelte';
import { encodeQrMatrix, qrMatrixPath } from '../../lib/qr';

const pending = (overrides: Record<string, unknown> = {}) => ({
  id: 'a'.repeat(24),
  deviceId: 'pixel-9-device',
  deviceName: 'Pixel 9',
  platform: 'android-phone',
  via: 'lan',
  remoteIp: '192.168.1.23',
  createdAt: Date.now(),
  expiresAt: Date.now() + 120_000,
  ...overrides
});

const serverStatus = (enabled = true) => ({
  enabled,
  port: 5202,
  endpoints: enabled ? [{ kind: 'lan', url: 'http://192.168.1.5:5202' }] : [],
  devices: [],
  p2p: null
});

const api = vi.hoisted(() => ({
  ANDROID_SYNC_POLICY: {},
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
  listCompanionPairRequests: vi.fn(),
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
Object.assign(api, { encodeQrMatrix, qrMatrixPath });

let app: ReturnType<typeof mount> | null = null;
const body = () => document.body.textContent ?? '';
const button = (label: string) => {
  const node = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getCompanionServerStatus.mockResolvedValue(serverStatus(true));
  api.listCompanionPairRequests.mockResolvedValue([pending()]);
  api.approveCompanionPairRequest.mockImplementation(async () => pending());
  api.rejectCompanionPairRequest.mockImplementation(async () => pending());
});

afterEach(async () => {
  if (app) await unmount(app);
  app = null;
});

async function renderWithPending() {
  app = mount(CompanionSettingsCard, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('[aria-label="待确认的配对请求"]')).toBeTruthy());
}

describe('CompanionSettingsCard pending pair requests', () => {
  it('lists nearby pair requests and approves one', async () => {
    await renderWithPending();
    expect(body()).toContain('Pixel 9');
    expect(body()).toContain('手机 · 局域网 · 192.168.1.23 · 请求配对');
    api.listCompanionPairRequests.mockResolvedValue([]);
    button('允许').click();
    await vi.waitFor(() => expect(api.approveCompanionPairRequest).toHaveBeenCalledWith('a'.repeat(24)));
    await vi.waitFor(() => expect(body()).toContain('已允许「Pixel 9」配对，设备将自动连接'));
    expect(document.querySelector('[aria-label="待确认的配对请求"]')).toBeNull();
    expect(api.rejectCompanionPairRequest).not.toHaveBeenCalled();
  });

  it('rejects a pair request and reports the decision', async () => {
    await renderWithPending();
    api.listCompanionPairRequests.mockResolvedValue([]);
    button('拒绝').click();
    await vi.waitFor(() => expect(api.rejectCompanionPairRequest).toHaveBeenCalledWith('a'.repeat(24)));
    await vi.waitFor(() => expect(body()).toContain('已拒绝「Pixel 9」的配对请求'));
    expect(api.approveCompanionPairRequest).not.toHaveBeenCalled();
  });

  it('shows a scannable pairing QR code alongside the PIN when generating a pairing code', async () => {
    const payload = {
      v: 1,
      serverId: 'lo_pc_qr',
      serverName: '宿舍电脑',
      endpoints: [
        { kind: 'lan', url: 'http://192.168.1.5:5202' },
        { kind: 'lan', url: 'http://127.0.0.1:5202' }
      ],
      pin: '654321',
      nonce: '0123456789abcdef0123456789abcdef',
      expiresAt: Date.now() + 120_000
    };
    api.startCompanionPairing.mockResolvedValue(payload);
    app = mount(CompanionSettingsCard, { target: document.body });
    await vi.waitFor(() => expect(button('生成配对码')).toBeTruthy());
    button('生成配对码').click();
    await vi.waitFor(() => expect(document.querySelector('[data-pair-qr="true"] svg')).toBeTruthy());
    const svg = document.querySelector('[data-pair-qr="true"] svg')!;
    expect(svg.getAttribute('aria-label')).toBe('手机扫码配对二维码');
    const pathD = svg.querySelector('path')?.getAttribute('d') ?? '';
    expect(pathD).toBe(qrMatrixPath(encodeQrMatrix(JSON.stringify(payload))));
    expect(pathD.length).toBeGreaterThan(200);
    expect(body()).toContain('654321');
    expect(body()).toContain('扫码配对');
    expect(body()).toContain('复制配对串');
  });

  it('hides pending requests when companion is disabled', async () => {
    api.getCompanionServerStatus.mockResolvedValue(serverStatus(false));
    app = mount(CompanionSettingsCard, { target: document.body });
    await vi.waitFor(() => expect(body()).toContain('已关闭（仅本机回环）'));
    flushSync();
    expect(api.listCompanionPairRequests).not.toHaveBeenCalled();
  });
});

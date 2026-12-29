import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCompanionCapabilitiesRequest,
  clearCompanionCapabilitiesCache,
  COMPANION_CAPABILITIES_PATH,
  COMPANION_CAPABILITIES_TTL_MS,
  fetchCompanionCapabilities,
  getCachedCompanionCapabilities,
  selectCompanionBaseUrl,
  type CompanionCapabilities
} from './companionCapabilities';

const CONFIG = {
  serverId: 'srv-1',
  serverName: '书房电脑',
  deviceId: 'dev-1',
  deviceName: 'Android 手机',
  platform: 'android-phone',
  deviceToken: 'lo_dev_abc',
  endpoints: [{ kind: 'lan', url: 'http://192.168.1.20:5202/' }],
  wifiOnlyLargeFiles: true,
  clockOffsetMs: 0
} as never;

const CAPS: CompanionCapabilities = {
  ok: true,
  aiChat: true,
  aiLabel: '电脑端已配 AI / 本地网关',
  gatewayOnline: true,
  asr: true,
  pronunciation: true,
  otaBundle: true,
  desktopTasks: true
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

beforeEach(() => {
  clearCompanionCapabilitiesCache();
});

describe('fetchCompanionCapabilities', () => {
  it('未配对或缺少令牌/地址时直接返回 null，不发起网络请求', async () => {
    const fetchImpl = vi.fn();
    expect(
      await fetchCompanionCapabilities({ config: null, fetchImpl: fetchImpl as unknown as typeof fetch })
    ).toBeNull();
    expect(
      await fetchCompanionCapabilities({
        config: { ...(CONFIG as any), deviceToken: '' },
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    ).toBeNull();
    expect(
      await fetchCompanionCapabilities({
        config: { ...(CONFIG as any), endpoints: [] },
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    ).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('使用已配对设备令牌握手并解析 5 项能力', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(CAPS));
    const caps = await fetchCompanionCapabilities({
      config: CONFIG,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: 1000
    });
    expect(caps).toEqual(CAPS);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://192.168.1.20:5202${COMPANION_CAPABILITIES_PATH}`);
    expect(init.method).toBe('GET');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer lo_dev_abc');
    expect(headers['X-LO-Device-Id']).toBe('dev-1');
    expect(headers.Accept).toBe('application/json');
  });

  it('缺省字段归一化为 false，ok=false 原样保留', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: false, aiChat: true }));
    const caps = await fetchCompanionCapabilities({
      config: CONFIG,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: 1000
    });
    expect(caps).toEqual({
      ok: false,
      aiChat: true,
      aiLabel: '',
      gatewayOnline: false,
      asr: false,
      pronunciation: false,
      otaBundle: false,
      desktopTasks: false
    });
  });

  it('15s 内存缓存命中不重复请求，过期后重新握手，force 可强制刷新', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      return jsonResponse({ ...CAPS, aiChat: calls > 1 ? false : true });
    });
    const doFetch = fetchImpl as unknown as typeof fetch;

    const first = await fetchCompanionCapabilities({ config: CONFIG, fetchImpl: doFetch, now: 1000 });
    expect(first?.aiChat).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const cached = await fetchCompanionCapabilities({
      config: CONFIG,
      fetchImpl: doFetch,
      now: 1000 + COMPANION_CAPABILITIES_TTL_MS - 1
    });
    expect(cached?.aiChat).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const expired = await fetchCompanionCapabilities({
      config: CONFIG,
      fetchImpl: doFetch,
      now: 1000 + COMPANION_CAPABILITIES_TTL_MS
    });
    expect(expired?.aiChat).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const forced = await fetchCompanionCapabilities({
      config: CONFIG,
      fetchImpl: doFetch,
      now: 1000 + COMPANION_CAPABILITIES_TTL_MS + 1,
      force: true
    });
    expect(forced).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('getCachedCompanionCapabilities 仅在有效期内返回，且校验端点/设备', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(CAPS));
    await fetchCompanionCapabilities({
      config: CONFIG,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: 2000
    });
    expect(getCachedCompanionCapabilities(CONFIG, 2100)?.aiChat).toBe(true);
    expect(getCachedCompanionCapabilities(CONFIG, 2000 + COMPANION_CAPABILITIES_TTL_MS)).toBeNull();
    expect(
      getCachedCompanionCapabilities({ ...(CONFIG as any), deviceId: 'dev-2' }, 2100)
    ).toBeNull();
  });

  it('端点变化时不会误用旧缓存', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(CAPS));
    const doFetch = fetchImpl as unknown as typeof fetch;
    await fetchCompanionCapabilities({ config: CONFIG, fetchImpl: doFetch, now: 1000 });
    await fetchCompanionCapabilities({
      config: {
        ...(CONFIG as any),
        activeEndpoint: { kind: 'lan', url: 'http://127.0.0.1:5202' }
      },
      fetchImpl: doFetch,
      now: 1100
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url] = fetchImpl.mock.calls[1] as unknown as [string];
    expect(url).toBe(`http://127.0.0.1:5202${COMPANION_CAPABILITIES_PATH}`);
  });

  it('非 2xx、网络异常或非法 JSON 返回 null 且不写入缓存', async () => {
    const failing = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'unauthorized' }, 401))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('not-json', { status: 200 }));
    const doFetch = failing as unknown as typeof fetch;

    expect(await fetchCompanionCapabilities({ config: CONFIG, fetchImpl: doFetch, now: 1000 })).toBeNull();
    expect(getCachedCompanionCapabilities(CONFIG, 1000)).toBeNull();
    expect(await fetchCompanionCapabilities({ config: CONFIG, fetchImpl: doFetch, now: 1100 })).toBeNull();
    expect(getCachedCompanionCapabilities(CONFIG, 1100)).toBeNull();
    expect(await fetchCompanionCapabilities({ config: CONFIG, fetchImpl: doFetch, now: 1200 })).toBeNull();
    expect(getCachedCompanionCapabilities(CONFIG, 1200)).toBeNull();
  });

  it('buildCompanionCapabilitiesRequest / selectCompanionBaseUrl 规范 URL 与鉴权头', () => {
    expect(selectCompanionBaseUrl(CONFIG)).toBe('http://192.168.1.20:5202');
    expect(selectCompanionBaseUrl(null)).toBeNull();
    const req = buildCompanionCapabilitiesRequest(CONFIG)!;
    expect(req.url).toBe(`http://192.168.1.20:5202${COMPANION_CAPABILITIES_PATH}`);
    expect((req.init.headers as Record<string, string>).Authorization).toBe('Bearer lo_dev_abc');
  });
});

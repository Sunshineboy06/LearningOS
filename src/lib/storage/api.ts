import {
  desktopServiceOrigin,
  getCachedDesktopConfig,
  getDesktopConfig,
  isDesktopShell
} from '../desktop-env';

export const preference = 'lo.dataBackend';
export const internalPrefix = 'lo:v2:';
const COMPANION_KEY = 'lo.companion.v1';

interface StoredCompanionRoute {
  deviceId: string;
  deviceToken: string;
  activeEndpoint?: { url: string };
  endpoints?: Array<{ url: string }>;
}

function readCompanionRoute(): StoredCompanionRoute | null {
  try {
    const raw = localStorage.getItem(COMPANION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCompanionRoute;
    const url = parsed?.activeEndpoint?.url || parsed?.endpoints?.[0]?.url;
    if (!parsed?.deviceToken || !parsed?.deviceId || !url) return null;
    return { ...parsed, activeEndpoint: { url } };
  } catch {
    return null;
  }
}

export function selected() {
  try { return localStorage.getItem(preference); } catch { return null; }
}
export function token() {
  const meta = typeof document !== 'undefined'
    ? document.querySelector<HTMLMetaElement>('meta[name="lo-service-token"]')?.content : undefined;
  return meta || getCachedDesktopConfig()?.token || undefined;
}

export async function request(path: string, init: RequestInit = {}) {
  const desktop = isDesktopShell() ? await getDesktopConfig() : null;
  const masterKey = token();
  const companion = !desktop && !masterKey ? readCompanionRoute() : null;
  const key = masterKey || companion?.deviceToken;
  if (!key && path !== '/health') throw new Error('页面缺少本地服务令牌，请从本地服务打开学习空间。');
  const origin = companion?.activeEndpoint?.url ?? desktopServiceOrigin(desktop);
  const isObjectTransfer = path.startsWith('/objects/');
  const timeoutMs = isObjectTransfer ? 600_000 : 30_000;
  let res: Response;
  try {
    res = await fetch(origin + '/api/v1' + path, {
      ...init,
      credentials: 'omit',
      redirect: 'error',
      mode: origin ? 'cors' : 'same-origin',
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
        ...(companion ? { 'X-LO-Device-Id': companion.deviceId } : {})
      },
      signal: init.signal ?? AbortSignal.timeout(timeoutMs)
    });
  } catch (err) {
    if (
      (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) ||
      (err instanceof Error && /timed?\s*out|aborted/i.test(err.message))
    ) {
      throw new Error('传输或连接超时，请检查跨网段 P2P / 局域网连通状态后重试');
    }
    throw err;
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? '本地服务请求失败');
  }
  return res;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json();
}

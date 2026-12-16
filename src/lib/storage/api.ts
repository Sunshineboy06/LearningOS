export const preference = 'lo.dataBackend';
export const internalPrefix = 'lo:v2:';
export function selected() {
  try { return localStorage.getItem(preference); } catch { return null; }
}
export function token() {
  return typeof document !== 'undefined'
    ? document.querySelector<HTMLMetaElement>('meta[name="lo-service-token"]')?.content : undefined;
}

export async function request(path: string, init: RequestInit = {}) {
  const key = token();
  if (!key && path !== '/health') throw new Error('页面缺少本地服务令牌，请从本地服务打开学习空间。');
  const res = await fetch('/api/v1' + path, {
    ...init, credentials: 'omit', redirect: 'error', mode: 'same-origin',
    headers: key ? { Authorization: 'Bearer ' + key } : {},
    signal: init.signal ?? AbortSignal.timeout(30000)
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? '本地服务请求失败');
  }
  return res;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json();
}

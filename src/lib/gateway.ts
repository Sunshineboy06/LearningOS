import {
  desktopServiceOrigin,
  getDesktopConfig,
  isDesktopShell,
  isTauriOrigin
} from './desktop-env';
import { providersChanged } from './events';
import type {
  AiProviderConfig, AiSettings, GatewayAccount, GatewayAutoCheckinResult, GatewayCredits, GatewayModel, GatewayProvider,
  GatewayCheckinResult, GatewayReward, GatewayRequestLog
} from './types';

export const gatewayNames = {
  workbuddy: 'WorkBuddy', 'workbuddy-intl': 'WorkBuddy 国际版', trae: 'Trae', codearts: 'CodeArts'
} as const;
const defaultOrder: GatewayProvider[] = ['workbuddy', 'workbuddy-intl', 'trae', 'codearts'];
const orderKey = 'lo.gateway.order';
const sessions = new Map<GatewayProvider, GatewayAccount>();
const catalogs = new Map<GatewayProvider, GatewayModel[]>();
const modelKey = (provider: GatewayProvider) => 'lo.gateway.model.' + provider;
const unavailable = '需要启动 Learning OS 客户端';
let generation = 0;

function normalizeOrder(ids: unknown): GatewayProvider[] {
  const result: GatewayProvider[] = [];
  if (Array.isArray(ids)) {
    for (const id of ids) {
      if (defaultOrder.includes(id as GatewayProvider) && !result.includes(id as GatewayProvider)) result.push(id as GatewayProvider);
    }
  }
  for (const id of defaultOrder) if (!result.includes(id)) result.push(id);
  return result;
}
export function getGatewayOrder(): GatewayProvider[] {
  try {
    return normalizeOrder(JSON.parse(localStorage.getItem(orderKey) || 'null'));
  } catch {
    return [...defaultOrder];
  }
}
export function setGatewayOrder(next: GatewayProvider[]): GatewayProvider[] {
  const order = normalizeOrder(next);
  try {
    localStorage.setItem(orderKey, JSON.stringify(order));
  } catch {
    throw new Error('无法保存服务商顺序，请检查浏览器存储权限');
  }
  providersChanged.emit();
  return order;
}

export function gatewayLoggedIn(provider: GatewayProvider) {
  return sessions.get(provider)?.loggedIn === true;
}
export function isProviderUsable<T extends AiSettings & { enabled?: boolean }>(p?: T | null): p is T {
  return !!p && p.enabled !== false && (p.gateway ? gatewayLoggedIn(p.gateway) : !!p.apiKey?.trim());
}
export function getGatewayModel(provider: GatewayProvider) {
  const models = catalogs.get(provider) ?? [];
  let selected = '';
  try { selected = localStorage.getItem(modelKey(provider)) ?? ''; } catch { /* private browsing */ }
  const chosen = models.find(m => m.id === selected)?.id;
  if (chosen) return chosen;
  const preferred = ['deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash'];
  for (const id of preferred) {
    const hit = models.find(m => m.id === id)?.id;
    if (hit) return hit;
  }
  return models.find(m => /^deepseek-v4\.1-flash(?:-\d+)?$/i.test(m.id))?.id ?? models[0]?.id;
}
export function chooseGatewayModel(provider: GatewayProvider, model: string) {
  if (!catalogs.get(provider)?.some(m => m.id === model)) throw new Error('请从当前账号目录选择模型');
  localStorage.setItem(modelKey(provider), model);
  providersChanged.emit();
}
export function gatewayProviders(): AiProviderConfig[] {
  return getGatewayOrder().flatMap(gateway => {
    const model = getGatewayModel(gateway);
    if (!gatewayLoggedIn(gateway) || !model) return [];
    return [{ id: 'gateway:' + gateway, label: gatewayNames[gateway], gateway, model,
      baseUrl: 'http://127.0.0.1:5180/gw/' + gateway + '/v1', apiKey: '',
      models: catalogs.get(gateway)?.map(m => m.id), enabled: true, createdAt: 0, updatedAt: 0 }];
  });
}
export function forgetGateway(provider: GatewayProvider) {
  generation++;
  sessions.delete(provider);
  catalogs.delete(provider);
  providersChanged.emit();
}

async function call<T>(route: string, body?: object): Promise<T> {
  let response: Response;
  try {
    const desktop = isDesktopShell() && isTauriOrigin() ? await getDesktopConfig() : null;
    const origin = desktopServiceOrigin(desktop);
    response = await fetch(origin + '/gw/' + route, {
      method: body ? 'POST' : 'GET', credentials: 'omit', mode: origin ? 'cors' : 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { 'X-LO-Gateway': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(route === 'health' ? 1800 : 30000)
    });
  } catch { throw new Error(unavailable); }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.error) {
    const provider = defaultOrder.find(key => route.startsWith(key + '/'));
    if (provider && (response.status === 401 || result?.error?.code === 'restricted')) forgetGateway(provider);
    throw new Error(result?.error?.message || unavailable);
  }
  return result;
}
async function health() {
  const data = await call<{ ok: boolean; providers: string[] }>('health');
  if (!data.ok || !Array.isArray(data.providers)) throw new Error(unavailable);
  return getGatewayOrder().filter(id => data.providers.includes(id));
}
export async function gatewayAvailable() {
  try { return (await health()).length > 0; } catch { return false; }
}
let accountListing: Promise<GatewayAccount[]> | null = null;
export function listGatewayAccounts(): Promise<GatewayAccount[]> {
  if (!accountListing) {
    const current = loadGatewayAccounts().finally(() => {
      if (accountListing === current) accountListing = null;
    });
    accountListing = current;
  }
  return accountListing;
}
async function loadGatewayAccounts(): Promise<GatewayAccount[]> {
  const request = ++generation;
  try {
    const supported = await health();
    const accounts = await Promise.all(supported.map(async provider => {
      const value = await call<GatewayAccount>(provider + '/account');
      return { provider, loggedIn: value.loggedIn === true, nickname: value.nickname,
        enterprise: value.enterprise, expiresAt: value.expiresAt };
    }));
    if (request === generation) {
      sessions.clear();
      for (const a of accounts) sessions.set(a.provider,a);
      for (const id of getGatewayOrder()) if (!gatewayLoggedIn(id)) catalogs.delete(id);
      providersChanged.emit();
    }
    return accounts;
  } catch (e) {
    if (request === generation && sessions.size) {
      sessions.clear();
      catalogs.clear();
      providersChanged.emit();
    }
    throw e;
  }
}
export async function startGatewayLogin(provider: GatewayProvider) {
  const data = await call<{ authUrl?: string; pending?: boolean }>(provider + '/login/start', {});
  if (!data.authUrl && !data.pending) throw new Error('平台没有返回登录地址');
  if (data.authUrl) {
    const url = new URL(data.authUrl);
    const local = url.protocol === 'http:' && url.hostname === '127.0.0.1';
    const domains: Record<GatewayProvider, string[]> = {
      workbuddy: ['copilot.tencent.com', 'codebuddy.cn', 'workbuddy.cn', 'workbuddy.ai', 'codebuddy.ai', 'qq.com', 'weixin.qq.com'],
      'workbuddy-intl': ['workbuddy.ai', 'codebuddy.ai', 'workbuddy.cn', 'codebuddy.cn', 'copilot.tencent.com', 'qq.com', 'weixin.qq.com'],
      trae: ['trae.cn', 'trae.com.cn'],
      codearts: ['huaweicloud.com']
    };
    const allowed = (domains[provider] ?? []).some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain));
    if (url.username || url.password || (!local && (url.protocol !== 'https:' || url.port || !allowed)))
      throw new Error('授权地址无效');
  }
  return { authUrl: data.authUrl, pending: data.pending };
}
export async function pollGatewayLogin(provider: GatewayProvider) {
  const data = await call<Partial<GatewayAccount> & { pending?: boolean }>(provider + '/login/poll');
  if (data.pending) return { pending: true as const };
  if (!data.loggedIn) throw new Error('尚未完成授权，请重新登录');
  generation++;
  sessions.set(provider,{ provider, loggedIn:true, nickname:data.nickname, enterprise:data.enterprise,
    expiresAt:data.expiresAt });
  providersChanged.emit();
  return { loggedIn: true as const };
}
export async function logoutGateway(provider: GatewayProvider) {
  await call(provider + '/logout', {});
  forgetGateway(provider);
}
export async function listGatewayModels(provider: GatewayProvider) {
  const session = sessions.get(provider);
  const result = await call<{ data: GatewayModel[]; fallback?: boolean }>(provider + '/v1/models');
  const models = result.data.filter(m => typeof m.id === 'string' && m.id.trim()).map(m => ({
    id:m.id, name:m.name || m.id, fallback:result.fallback === true
  }));
  if (session?.loggedIn && sessions.get(provider) === session) {
    catalogs.set(provider, models);
    providersChanged.emit();
  }
  return models;
}
export const getGatewayCredits = (id: GatewayProvider) => call<GatewayCredits>(id + '/credits');
export const claimGatewayCheckin = (id: GatewayProvider) => call<GatewayCheckinResult>(id + '/checkin', {});
const DAILY_CHECKIN_KEY = 'lo.gateway.dailyCheckin';
const CHECKIN_PROVIDERS: GatewayProvider[] = ['workbuddy', 'trae', 'codearts'];

function localDayKey(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * First app open of each day: automatically claim the daily points/credits for every logged-in
 * provider that supports daily check-in (WorkBuddy, Trae, CodeArts). Each provider is attempted
 * once per local day and remembered in localStorage. Enterprise accounts are skipped because
 * their platforms do not offer the personal daily check-in.
 */
export async function autoClaimGatewayCheckins(now = new Date()): Promise<GatewayAutoCheckinResult[]> {
  let accounts: GatewayAccount[];
  try {
    accounts = await listGatewayAccounts();
  } catch {
    return [];
  }
  const eligible = new Set(
    accounts
      .filter((a) => a.loggedIn && !a.enterprise && CHECKIN_PROVIDERS.includes(a.provider))
      .map((a) => a.provider)
  );
  if (eligible.size === 0) return [];
  const today = localDayKey(now);
  let state: Record<string, string> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(DAILY_CHECKIN_KEY) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      state = parsed as Record<string, string>;
    }
  } catch {
    state = {};
  }
  const results: GatewayAutoCheckinResult[] = [];
  for (const provider of CHECKIN_PROVIDERS) {
    if (!eligible.has(provider) || state[provider] === today) continue;
    try {
      const result = await claimGatewayCheckin(provider);
      results.push({ provider, ...result });
      state[provider] = today;
    } catch (error) {
      results.push({
        provider,
        ok: false,
        already: false,
        points: 0,
        message: '',
        error: error instanceof Error ? error.message : '签到失败'
      });
    }
  }
  try {
    localStorage.setItem(DAILY_CHECKIN_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable: claiming still succeeded; only the once-per-day marker is lost.
  }
  if (results.some((r) => r.ok) && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lo:gateway-checkin', { detail: results }));
  }
  return results;
}
export const listGatewayRewards = async (id: GatewayProvider) =>
  (await call<{ tasks: GatewayReward[] }>(id + '/rewards')).tasks;
export const takeGatewayReward = (id: GatewayProvider, code: string, action: 'accept' | 'claim') =>
  call<{ ok: boolean }>(id + '/rewards/' + action, { code });
export const listGatewayLogs = async () => (await call<{ logs: GatewayRequestLog[] }>('logs')).logs;

export async function restoreGateways() {
  if (!isDesktopShell() && !['localhost','127.0.0.1','[::1]'].includes(location.hostname)) return;
  const accounts = await listGatewayAccounts().catch(() => []);
  await Promise.allSettled(accounts.filter(a => a.loggedIn).map(a => listGatewayModels(a.provider)));
}

// Coordinator-written STUB for the S2 account & sync contract. Codex replaces the insides
// (core-S2) without changing any exported signature.
//
// Until then there is no server: accountAvailable() is false and everything throws
// AccountError('unavailable'). For UI work, set localStorage `lo.dev.fakeAccount` = '1' to get an
// in-memory fake server with realistic delays and errors:
//   - username "taken" is already registered; password "wrong" fails login;
//   - username "temp" logs in with mustChangePassword;
//   - username "slow" takes 3 s; any password "ratelimit" gives a 429.
import { AccountError, type AccountUser, type SyncStatus } from './types';

type Listener<T> = (value: T) => void;

const accountListeners = new Set<Listener<AccountUser | null>>();
const syncListeners = new Set<Listener<SyncStatus>>();

let user: AccountUser | null = null;
let status: SyncStatus = { phase: 'signed-out', pending: 0 };

function fake(): boolean {
  try {
    return localStorage.getItem('lo.dev.fakeAccount') === '1';
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function requireFake(): void {
  if (!fake()) throw new AccountError('unavailable', '当前没有连接账号服务，数据只保存在本机');
}

function setUser(next: AccountUser | null) {
  user = next;
  for (const cb of accountListeners) cb(user);
}

function setStatus(next: SyncStatus) {
  status = next;
  for (const cb of syncListeners) cb(status);
}

function checkCredentials(username: string, password: string) {
  if (!/^[a-z0-9_]{3,20}$/i.test(username)) {
    throw new AccountError('invalid', '用户名需为 3–20 位字母、数字或下划线', 400);
  }
  if (password.length < 8 || password.length > 64) {
    throw new AccountError('invalid', '密码需为 8–64 位', 400);
  }
  if (password === 'ratelimit') throw new AccountError('rate-limited', '尝试次数过多，请 15 分钟后再试', 429);
}

export async function accountAvailable(): Promise<boolean> {
  return fake();
}

export async function getCurrentUser(): Promise<AccountUser | null> {
  return fake() ? user : null;
}

export async function register(username: string, password: string, agreePrivacy: boolean): Promise<AccountUser> {
  requireFake();
  await sleep(username === 'slow' ? 3000 : 500);
  if (!agreePrivacy) throw new AccountError('invalid', '请先阅读并同意隐私说明', 400);
  checkCredentials(username, password);
  if (username.toLowerCase() === 'taken') throw new AccountError('taken', '这个用户名已被注册', 409);
  setUser({ username: username.toLowerCase(), createdAt: Date.now() });
  void syncNow();
  return user!;
}

export async function login(username: string, password: string): Promise<AccountUser> {
  requireFake();
  await sleep(username === 'slow' ? 3000 : 500);
  checkCredentials(username, password);
  if (password === 'wrongpass' || password === 'wrong') throw new AccountError('credentials', '用户名或密码错误', 401);
  setUser({
    username: username.toLowerCase(),
    createdAt: Date.now() - 86_400_000 * 12,
    mustChangePassword: username.toLowerCase() === 'temp' || undefined
  });
  if (!user!.mustChangePassword) void syncNow();
  return user!;
}

export async function logout(_opts: { keepLocalData: boolean }): Promise<void> {
  requireFake();
  await sleep(300);
  setUser(null);
  setStatus({ phase: 'signed-out', pending: 0 });
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  requireFake();
  await sleep(500);
  if (!user) throw new AccountError('unauthorized', '登录已过期，请重新登录', 401);
  if (oldPassword === 'wrongpass' || oldPassword === 'wrong') throw new AccountError('invalid', '原密码不正确', 400);
  checkCredentials(user.username, newPassword);
  setUser({ ...user, mustChangePassword: undefined });
  void syncNow();
}

export async function deleteAccount(password: string): Promise<void> {
  requireFake();
  await sleep(600);
  if (password === 'wrongpass' || password === 'wrong') throw new AccountError('invalid', '密码不正确', 400);
  setUser(null);
  setStatus({ phase: 'signed-out', pending: 0 });
}

export async function syncNow(): Promise<SyncStatus> {
  if (!fake() || !user) {
    setStatus({ phase: 'signed-out', pending: 0 });
    return status;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus({ ...status, phase: 'offline' });
    return status;
  }
  setStatus({ ...status, phase: 'syncing' });
  await sleep(900);
  setStatus({ phase: 'idle', pending: 0, lastSyncedAt: Date.now() });
  return status;
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function onSyncStatus(cb: Listener<SyncStatus>): () => void {
  syncListeners.add(cb);
  return () => syncListeners.delete(cb);
}

export function onAccountChanged(cb: Listener<AccountUser | null>): () => void {
  accountListeners.add(cb);
  return () => accountListeners.delete(cb);
}

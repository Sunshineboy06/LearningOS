import { accountAvailable, isFakeAccount, readSessionHint } from './account-availability';
import { AccountError, type AccountUser, type SyncStatus } from './types';

export { accountAvailable };

type Listener<T> = (value: T) => void;
type AccountBackend = Pick<typeof import('./account-session'),
  'getCurrentUser' | 'register' | 'login' | 'logout' | 'changePassword' | 'deleteAccount' |
  'syncNow' | 'getSyncStatus' | 'onSyncStatus' | 'onAccountChanged'>;

const accountListeners = new Set<Listener<AccountUser | null>>();
const syncListeners = new Set<Listener<SyncStatus>>();
const signedOut: SyncStatus = { phase: 'signed-out', pending: 0 };
let liveSession: typeof import('./account-session') | undefined;
let fakeSession: typeof import('./account-fake') | undefined;

function connect<T extends AccountBackend>(backend: T): T {
  backend.onAccountChanged((value) => {
    for (const cb of accountListeners) cb(value);
  });
  backend.onSyncStatus((value) => {
    for (const cb of syncListeners) cb(value);
  });
  return backend;
}

function unavailable(): never {
  throw new AccountError('unavailable', '账号功能暂时无法加载，请联网后重试');
}

async function loadSession() {
  if (liveSession) return liveSession;
  const backend = await import('./account-session').catch(unavailable);
  return liveSession ??= connect(backend);
}

async function loadFake() {
  if (fakeSession) return fakeSession;
  const backend = await import('./account-fake').catch(unavailable);
  return fakeSession ??= connect(backend);
}

function loadBackend(): Promise<AccountBackend> {
  return isFakeAccount() ? loadFake() : loadSession();
}

export async function getCurrentUser(): Promise<AccountUser | null> {
  if (isFakeAccount()) return (await loadFake()).getCurrentUser();
  if (!liveSession && !readSessionHint() && (globalThis.navigator?.onLine === false || !await accountAvailable())) return null;
  return (await loadSession()).getCurrentUser();
}

export async function accountProxySession(): Promise<AbortSignal | undefined> {
  if (isFakeAccount() || !await accountAvailable()) return;
  return (await loadSession()).accountProxySession();
}

export function handleAccountFailure(error: AccountError): void {
  liveSession?.handleAccountFailure(error);
}

export async function register(username: string, password: string, agreePrivacy: boolean): Promise<AccountUser> {
  return (await loadBackend()).register(username, password, agreePrivacy);
}

export async function login(username: string, password: string): Promise<AccountUser> {
  return (await loadBackend()).login(username, password);
}

export async function logout(opts: { keepLocalData: boolean }): Promise<void> {
  await (await loadBackend()).logout(opts);
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  await (await loadBackend()).changePassword(oldPassword, newPassword);
}

export async function deleteAccount(password: string): Promise<void> {
  await (await loadBackend()).deleteAccount(password);
}

export async function syncNow(): Promise<SyncStatus> {
  try {
    const backend = isFakeAccount() ? await loadFake() : liveSession;
    return backend ? await backend.syncNow() : signedOut;
  } catch (error) {
    return { phase: 'error', pending: 0, error: error instanceof AccountError ? error.message : '同步暂未完成，请稍后再试' };
  }
}

export function getSyncStatus(): SyncStatus {
  return (isFakeAccount() ? fakeSession : liveSession)?.getSyncStatus() ?? signedOut;
}

export function onSyncStatus(cb: Listener<SyncStatus>): () => void {
  syncListeners.add(cb);
  return () => { syncListeners.delete(cb); };
}

export function onAccountChanged(cb: Listener<AccountUser | null>): () => void {
  accountListeners.add(cb);
  return () => { accountListeners.delete(cb); };
}

if (typeof window !== 'undefined' && !import.meta.env.TEST) void getCurrentUser().catch(() => {});

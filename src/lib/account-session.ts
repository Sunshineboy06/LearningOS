import { accountAvailable, readSessionHint, SESSION_HINT } from './account-availability';
import { requestAccount } from './account-api';
import { db, DEVICE_KEY } from './db';
import { reviewCompleted } from './events';
import { emitStatsChanged, onStatsChanged } from './stats';
import { accountKey } from './sync-types';
import { AccountError, type AccountUser, type SyncStatus } from './types';
import { emitWordsChanged, onWordsChanged } from './words';

type Listener<T> = (value: T) => void;
type UserReply = { user: AccountUser };
const FIVE_MINUTES = 5 * 60 * 1000;
const LOCK = 'learningos-account-sync';
const PASSWORD_NOTICE = '请先修改临时密码';
const signedOut: SyncStatus = { phase: 'signed-out', pending: 0 };

const accountListeners = new Set<Listener<AccountUser | null>>();
const syncListeners = new Set<Listener<SyncStatus>>();
let user: AccountUser | null = null;
let status: SyncStatus = signedOut;
let restoration: Promise<AccountUser | null> | undefined;
let sessionKnown = false;
let sessionVerified = false;
let session = new AbortController();
let syncJob: Promise<SyncStatus> | undefined;
let syncAgain = false;
let authQueue = Promise.resolve();
let authOperations = 0;

const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

function setUser(next: AccountUser | null): void {
  const unchanged = user?.username === next?.username && user?.createdAt === next?.createdAt &&
    user?.mustChangePassword === next?.mustChangePassword;
  user = next;
  try {
    if (next) localStorage.setItem(SESSION_HINT, JSON.stringify(next));
    else localStorage.removeItem(SESSION_HINT);
  } catch {
    // The active session still works when localStorage is unavailable.
  }
  if (!unchanged) for (const cb of accountListeners) cb(next);
}

function setStatus(value: SyncStatus): SyncStatus {
  status = value;
  for (const cb of syncListeners) cb(value);
  return value;
}

async function withLock<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(LOCK, { signal }, task)
    : task();
}

function endSession(): void {
  const wasSignedOut = !user;
  sessionKnown = true;
  sessionVerified = false;
  session.abort();
  session = new AbortController();
  setUser(null);
  if (wasSignedOut) for (const cb of accountListeners) cb(null);
  setStatus(signedOut);
}

/** Observe errors from authenticated routes, including the production AI forwarder. */
export function handleAccountFailure(error: AccountError): void {
  if (error.code === 'unauthorized') endSession();
  if (error.code === 'password-change-required' && user) {
    setUser({ ...user, mustChangePassword: true });
    setStatus({ ...status, phase: 'error', error: error.message });
  }
}

async function restore(): Promise<AccountUser | null> {
  const signal = session.signal;
  let current = readCachedUser();
  let passwordMessage: string | undefined;
  if (isOnline() && await accountAvailable()) {
    try {
      current = (await requestAccount<UserReply>('auth/me', { signal })).user;
      if (current.mustChangePassword) passwordMessage = PASSWORD_NOTICE;
      sessionVerified = true;
    } catch (error) {
      if (signal.aborted) return user;
      if (error instanceof AccountError && error.code === 'unauthorized') {
        endSession();
        return null;
      }
      if (current && error instanceof AccountError && error.code === 'password-change-required') {
        current = { ...current, mustChangePassword: true };
        passwordMessage = error.message;
      }
    }
  }
  if (signal.aborted) return user;
  sessionKnown = true;
  setUser(current);
  if (passwordMessage) setStatus({ ...status, phase: 'error', error: passwordMessage });
  if (current && !authOperations) void syncNow();
  return current;
}

function readCachedUser(): AccountUser | null {
  try {
    const hint = JSON.parse(readSessionHint() ?? 'null') as AccountUser | null;
    return typeof hint?.username === 'string' && Number.isFinite(hint.createdAt) ? hint : null;
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<AccountUser | null> {
  if (sessionKnown || authOperations) return user;
  restoration ??= restore().finally(() => { restoration = undefined; });
  return restoration;
}

/** For the production AI proxy, use a confirmed real session and its same-origin cookie. */
export async function accountProxySession(): Promise<AbortSignal | undefined> {
  const current = await getCurrentUser();
  if (current && sessionVerified && !authOperations && !current.mustChangePassword && isOnline()) return session.signal;
}

async function acceptUser(current: AccountUser): Promise<AccountUser> {
  sessionKnown = true;
  sessionVerified = true;
  setUser(current);
  let snapshot: Awaited<ReturnType<typeof import('./sync').syncSnapshot>> = { pending: 0 };
  try {
    const { syncSnapshot } = await import('./sync');
    snapshot = await syncSnapshot(accountKey(current));
  } catch {
    // Sync will report local storage failures separately from successful authentication.
  }
  if (current.mustChangePassword) setStatus({ ...snapshot, phase: 'error', error: PASSWORD_NOTICE });
  else setStatus({ ...snapshot, phase: isOnline() ? 'idle' : 'offline' });
  return current;
}

async function authAction<T>(action: (signal: AbortSignal) => Promise<T>, syncAfter = false): Promise<T> {
  authOperations++;
  session.abort();
  session = new AbortController();
  const pending = authQueue.then(async () => {
    await restoration;
    await syncJob;
    return withLock(async () => {
      if (!await accountAvailable()) {
        throw new AccountError('unavailable', '当前没有连接账号服务，数据只保存在本机');
      }
      try {
        return await action(AbortSignal.timeout(30_000));
      } catch (error) {
        if (error instanceof AccountError) {
          handleAccountFailure(error);
          throw error;
        }
        throw new AccountError('server', '账号操作未完成，请稍后再试');
      }
    });
  });
  authQueue = pending.then(() => {}, () => {});
  let succeeded = false;
  try {
    const result = await pending;
    succeeded = true;
    return result;
  } finally {
    authOperations--;
    if (!authOperations && user && ((succeeded && syncAfter) || status.phase === 'syncing')) void syncNow();
  }
}

export async function register(username: string, password: string, agreePrivacy: boolean): Promise<AccountUser> {
  return authAction(async (signal) => {
    const { user } = await requestAccount<UserReply>('auth/register', {
      post: true, body: { username, password, agreePrivacy }, signal
    });
    return acceptUser(user);
  }, true);
}

export async function login(username: string, password: string): Promise<AccountUser> {
  return authAction(async (signal) => {
    const { user } = await requestAccount<UserReply>('auth/login', { post: true, body: { username, password }, signal });
    return acceptUser(user);
  }, true);
}

export async function clearLocalLearning(): Promise<void> {
  const tables = [db.words, db.wordTombstones, db.readingRecords, db.readingDays, db.deviceReadingDays,
    db.syncCheckpoints, db.syncAcknowledgements];
  await db.transaction('rw', [...tables, db.metadata], async () => {
    for (const table of tables) await table.clear();
    // The reset starts a new local reading stream if the user reads before signing in again.
    await db.metadata.delete(DEVICE_KEY);
  });
  emitWordsChanged();
  emitStatsChanged();
}

/** Optional local cleanup clears saved words, reviews and reading records. Articles are kept. */
export async function logout(opts: { keepLocalData: boolean }): Promise<void> {
  await authAction(async (signal) => {
    await requestAccount('auth/logout', { post: true, signal });
    endSession();
    if (!opts.keepLocalData) await clearLocalLearning();
  });
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  await authAction(async (signal) => {
    try {
      await requestAccount('auth/password', { post: true, body: { oldPassword, newPassword }, signal });
    } catch (error) {
      if (error instanceof AccountError && error.code === 'credentials') {
        throw new AccountError('invalid', error.message, error.status);
      }
      throw error;
    }
    if (user) await acceptUser({ ...user, mustChangePassword: false });
  }, true);
}

export async function deleteAccount(password: string): Promise<void> {
  await authAction(async (signal) => {
    try {
      await requestAccount('auth/delete', { post: true, body: { password }, signal });
    } catch (error) {
      if (error instanceof AccountError && error.code === 'credentials') {
        throw new AccountError('invalid', error.message, error.status);
      }
      throw error;
    }
    endSession();
  });
}

async function runSync(current: AccountUser, signal: AbortSignal): Promise<SyncStatus> {
  const owner = accountKey(current);
  let engine: typeof import('./sync') | undefined;
  try {
    engine = await import('./sync');
    const { syncSnapshot, synchronize } = engine;
    const snapshot = await syncSnapshot(owner);
    if (signal.aborted) return status;
    if (!isOnline()) return setStatus({ ...snapshot, phase: 'offline' });
    if (current.mustChangePassword) {
      return setStatus({ ...snapshot, phase: 'error', error: status.error ?? PASSWORD_NOTICE });
    }
    setStatus({ ...snapshot, phase: 'syncing' });
    await withLock(async () => {
      // Cookies are shared by tabs. Recheck the identity before sending this account's batch.
      const remote = (await requestAccount<UserReply>('auth/me', { signal })).user;
      if (accountKey(remote) !== owner) throw new AccountError('unauthorized', '登录账号已变化，请重新登录');
      if (!signal.aborted) sessionVerified = true;
      if (remote.mustChangePassword) throw new AccountError('password-change-required', PASSWORD_NOTICE);
      await synchronize(owner, signal, (pending) => {
        if (!signal.aborted) setStatus({ ...status, pending });
      });
    }, signal);
    const result = await syncSnapshot(owner);
    return signal.aborted ? status : setStatus({ ...result, phase: 'idle' });
  } catch (error) {
    if (signal.aborted) return status;
    const snapshot = await engine?.syncSnapshot(owner).catch(() => status) ?? status;
    if (signal.aborted) return status;
    if (error instanceof AccountError) {
      handleAccountFailure(error);
      if (error.code === 'unauthorized') return status;
    }
    if (!isOnline()) return setStatus({ ...snapshot, phase: 'offline', error: undefined });
    const message = error instanceof AccountError ? error.message : '同步暂未完成，请稍后再试';
    return setStatus({ ...snapshot, phase: 'error', error: message });
  }
}

export async function syncNow(): Promise<SyncStatus> {
  if (authOperations) return status;
  if (!user) return status;
  syncJob ??= runSync(user, session.signal).finally(() => {
    syncJob = undefined;
    if (syncAgain) {
      syncAgain = false;
      if (!authOperations && user) void syncNow();
    }
  });
  return syncJob;
}

function requestAutomaticSync(): void {
  if (!user || authOperations) return;
  if (syncJob) syncAgain = true;
  else void syncNow();
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function onSyncStatus(cb: Listener<SyncStatus>): () => void {
  syncListeners.add(cb);
  return () => { syncListeners.delete(cb); };
}

export function onAccountChanged(cb: Listener<AccountUser | null>): () => void {
  accountListeners.add(cb);
  return () => { accountListeners.delete(cb); };
}

let pendingRefresh: ReturnType<typeof setTimeout> | undefined;
function refreshPending(): void {
  if (!user || syncJob || pendingRefresh !== undefined) return;
  const current = user;
  const signal = session.signal;
  pendingRefresh = setTimeout(() => {
    pendingRefresh = undefined;
    void import('./sync').then(({ syncSnapshot }) => syncSnapshot(accountKey(current))).then((snapshot) => {
      if (!signal.aborted && !syncJob && user === current) setStatus({ ...status, ...snapshot });
    }).catch(() => {});
  }, 0);
}

if (typeof window !== 'undefined') {
  onWordsChanged(refreshPending);
  onStatsChanged(refreshPending);
  reviewCompleted.subscribe(requestAutomaticSync);
  window.addEventListener('offline', requestAutomaticSync);
  window.addEventListener('online', requestAutomaticSync);
  if (!import.meta.env.TEST) {
    setInterval(requestAutomaticSync, FIVE_MINUTES);
  }
}

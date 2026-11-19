import * as fakeAccount from './account-fake';
import { requestAccount } from './account-api';
import { db, DEVICE_KEY } from './db';
import { reviewCompleted } from './events';
import { emitStatsChanged, onStatsChanged } from './stats';
import { accountKey, synchronize, syncSnapshot } from './sync';
import { AccountError, type AccountUser, type SyncStatus } from './types';
import { emitWordsChanged, onWordsChanged } from './words';

type Listener<T> = (value: T) => void;
type UserReply = { user: AccountUser };
type ConfirmedUser = UserReply & { passwordMessage?: string };
const SESSION_HINT = 'lo.accountUser';
const FIVE_MINUTES = 5 * 60 * 1000;
const LOCK = 'learningos-account-sync';
const PASSWORD_NOTICE = '请先修改临时密码';
const signedOut: SyncStatus = { phase: 'signed-out', pending: 0 };

const accountListeners = new Set<Listener<AccountUser | null>>();
const syncListeners = new Set<Listener<SyncStatus>>();
let user: AccountUser | null = null;
let status: SyncStatus = signedOut;
let availability: Promise<boolean> | undefined;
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

function readSessionHint(): AccountUser | null {
  try {
    const hint = JSON.parse(localStorage.getItem(SESSION_HINT) ?? 'null') as AccountUser | null;
    return typeof hint?.username === 'string' && Number.isFinite(hint.createdAt) ? hint : null;
  } catch {
    return null;
  }
}

async function withLock<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(LOCK, { signal }, task)
    : task();
}

export async function accountAvailable(): Promise<boolean> {
  if (fakeAccount.fake()) return true;
  availability ??= requestAccount<{ version: string; time: number }>('health', { timeout: 3000 })
    .then((data) => typeof data?.version === 'string' && Number.isFinite(data.time), () => false);
  return availability;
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

// S1's auth response omits the temporary-password flag. A cursor past all possible data
// checks permission without pulling or merging records, and goes away when auth returns the flag.
async function confirmPasswordRequirement(current: AccountUser, signal: AbortSignal): Promise<ConfirmedUser> {
  if (current.mustChangePassword !== undefined) return { user: current };
  try {
    await requestAccount('sync?since=9007199254740991&limit=1', { signal, timeout: 3000 });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof AccountError) {
      if (error.code === 'password-change-required') {
        return { user: { ...current, mustChangePassword: true }, passwordMessage: error.message };
      }
      if (error.code === 'unauthorized') throw error;
    }
  }
  return { user: current };
}

async function restore(): Promise<AccountUser | null> {
  const signal = session.signal;
  let current = readSessionHint();
  let passwordMessage: string | undefined;
  if (isOnline() && await accountAvailable()) {
    try {
      const confirmed = await confirmPasswordRequirement((await requestAccount<UserReply>('auth/me', { signal })).user, signal);
      current = confirmed.user;
      passwordMessage = confirmed.passwordMessage;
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

export async function getCurrentUser(): Promise<AccountUser | null> {
  if (fakeAccount.fake()) return fakeAccount.getCurrentUser();
  if (sessionKnown || authOperations) return user;
  restoration ??= restore().finally(() => { restoration = undefined; });
  return restoration;
}

/** For the production AI proxy, use a confirmed real session and its same-origin cookie. */
export async function accountProxySession(): Promise<AbortSignal | undefined> {
  if (fakeAccount.fake() || !await accountAvailable()) return;
  const current = await getCurrentUser();
  if (current && sessionVerified && !authOperations && !current.mustChangePassword && isOnline()) return session.signal;
}

async function acceptUser(current: AccountUser, passwordMessage = PASSWORD_NOTICE): Promise<AccountUser> {
  sessionKnown = true;
  sessionVerified = true;
  setUser(current);
  let snapshot: Awaited<ReturnType<typeof syncSnapshot>> = { pending: 0 };
  try {
    snapshot = await syncSnapshot(accountKey(current));
  } catch {
    // Sync will report local storage failures separately from successful authentication.
  }
  if (current.mustChangePassword) setStatus({ ...snapshot, phase: 'error', error: passwordMessage });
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
  if (fakeAccount.fake()) return fakeAccount.register(username, password, agreePrivacy);
  return authAction(async (signal) => {
    const { user } = await requestAccount<UserReply>('auth/register', {
      post: true, body: { username, password, agreePrivacy }, signal
    });
    return acceptUser(user);
  }, true);
}

export async function login(username: string, password: string): Promise<AccountUser> {
  if (fakeAccount.fake()) return fakeAccount.login(username, password);
  return authAction(async (signal) => {
    const { user } = await requestAccount<UserReply>('auth/login', { post: true, body: { username, password }, signal });
    const confirmed = await confirmPasswordRequirement(user, signal);
    return acceptUser(confirmed.user, confirmed.passwordMessage);
  }, true);
}

async function clearLocalLearning(): Promise<void> {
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
  if (fakeAccount.fake()) {
    await fakeAccount.logout(opts);
    if (!opts.keepLocalData) await clearLocalLearning();
    return;
  }
  await authAction(async (signal) => {
    await requestAccount('auth/logout', { post: true, signal });
    endSession();
    if (!opts.keepLocalData) await clearLocalLearning();
  });
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  if (fakeAccount.fake()) return fakeAccount.changePassword(oldPassword, newPassword);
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
  if (fakeAccount.fake()) return fakeAccount.deleteAccount(password);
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
  try {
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
    const snapshot = await syncSnapshot(owner).catch(() => status);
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
  if (fakeAccount.fake()) return fakeAccount.syncNow();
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
  return fakeAccount.fake() ? fakeAccount.getSyncStatus() : status;
}

export function onSyncStatus(cb: Listener<SyncStatus>): () => void {
  syncListeners.add(cb);
  const unsubscribeFake = fakeAccount.onSyncStatus(cb);
  return () => { syncListeners.delete(cb); unsubscribeFake(); };
}

export function onAccountChanged(cb: Listener<AccountUser | null>): () => void {
  accountListeners.add(cb);
  const unsubscribeFake = fakeAccount.onAccountChanged(cb);
  return () => { accountListeners.delete(cb); unsubscribeFake(); };
}

let pendingRefresh: ReturnType<typeof setTimeout> | undefined;
function refreshPending(): void {
  if (!user || syncJob || pendingRefresh !== undefined) return;
  const current = user;
  const signal = session.signal;
  pendingRefresh = setTimeout(() => {
    pendingRefresh = undefined;
    void syncSnapshot(accountKey(current)).then((snapshot) => {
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
    void getCurrentUser();
    setInterval(requestAutomaticSync, FIVE_MINUTES);
  }
}

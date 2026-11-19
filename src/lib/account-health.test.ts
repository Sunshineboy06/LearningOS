import { afterEach, expect, it, vi } from 'vitest';
import { accountAvailable, getCurrentUser, getSyncStatus, login, logout, onAccountChanged, onSyncStatus } from './account';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

it('loads the opt-in account fixture on demand and preserves subscriptions registered before it loads', async () => {
  localStorage.setItem('lo.dev.fakeAccount', '1');
  const accountChanged = vi.fn();
  const statusChanged = vi.fn();
  const unsubscribeAccount = onAccountChanged(accountChanged);
  const unsubscribeSync = onSyncStatus(statusChanged);
  try {
    expect(getSyncStatus().phase).toBe('signed-out');
    expect(await getCurrentUser()).toBeNull();
    vi.useFakeTimers();
    const signingIn = login('test_reader', 'fixture-password');
    await vi.advanceTimersByTimeAsync(500);
    const user = await signingIn;
    expect(accountChanged).toHaveBeenCalledExactlyOnceWith(user);
    expect(statusChanged).toHaveBeenCalledWith(expect.objectContaining({ phase: 'syncing' }));
    await vi.advanceTimersByTimeAsync(900);
    expect(getSyncStatus().phase).toBe('idle');
    const signingOut = logout({ keepLocalData: true });
    await vi.advanceTimersByTimeAsync(300);
    await signingOut;
    expect(accountChanged).toHaveBeenLastCalledWith(null);
    expect(statusChanged).toHaveBeenLastCalledWith({ phase: 'signed-out', pending: 0 });
  } finally {
    unsubscribeAccount();
    unsubscribeSync();
  }
});

it('uses a three-second deadline and caches an unavailable health result while retaining the opt-in fake mode', async () => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const deadline = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(10));
  const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
  }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await accountAvailable()).toBe(false);
  expect(deadline).toHaveBeenCalledWith(3000);
  expect(await accountAvailable()).toBe(false);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith('./api/health', expect.objectContaining({ credentials: 'same-origin' }));
  localStorage.setItem('lo.dev.fakeAccount', '0');
  expect(await accountAvailable()).toBe(false);
  localStorage.setItem('lo.dev.fakeAccount', '1');
  expect(await accountAvailable()).toBe(true);
  expect(fetchMock).toHaveBeenCalledOnce();
});

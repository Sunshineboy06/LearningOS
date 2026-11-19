import { afterEach, expect, it, vi } from 'vitest';
import { accountAvailable } from './account';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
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

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  desktopServiceOrigin: vi.fn<() => string>(() => ''),
  getDesktopConfig: vi.fn(async () => ({
    dataPort: 5201,
    gatewayPort: 5200,
    token: 'dev-token',
    dataDir: '',
    shortcutRegistered: false
  })),
  isDesktopDevOrigin: vi.fn(() => true),
  isDesktopShell: vi.fn(() => true)
}));
vi.mock('./desktop-env', () => mocks);

import { synthesizeKokoro } from './kokoro';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.desktopServiceOrigin.mockReturnValue('');
  mocks.isDesktopDevOrigin.mockReturnValue(true);
  mocks.isDesktopShell.mockReturnValue(true);
  const meta = document.createElement('meta');
  meta.name = 'lo-service-token';
  meta.content = 'dev-token';
  document.head.appendChild(meta);
});

afterEach(() => {
  document.querySelector('meta[name="lo-service-token"]')?.remove();
  vi.unstubAllGlobals();
});

it('uses the same-origin Vite proxy in the desktop Dev shell', async () => {
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async () => new Response(new Uint8Array(44), { status: 200 })
  );
  vi.stubGlobal('fetch', fetchMock);

  await synthesizeKokoro('Hello there.', 1.25, 'bf_emma');

  expect(fetchMock).toHaveBeenCalledOnce();
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/v1/tts/kokoro');
  expect(init?.method).toBe('POST');
  expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer dev-token');
  expect(JSON.parse(String(init?.body))).toEqual({ text: 'Hello there.', voice: 'bf_emma', rate: 1.25 });
});

it('uses the local service origin in the packaged desktop shell', async () => {
  mocks.desktopServiceOrigin.mockReturnValue('http://127.0.0.1:5181');
  mocks.isDesktopDevOrigin.mockReturnValue(false);
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async () => new Response(new Uint8Array(44), { status: 200 })
  );
  vi.stubGlobal('fetch', fetchMock);

  await synthesizeKokoro('Hello there.', 1, 'af_heart');

  expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:5181/api/v1/tts/kokoro');
});

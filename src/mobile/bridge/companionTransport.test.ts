import { describe, expect, it, vi } from 'vitest';
import {
  CompanionDiagnosticError,
  createCompanionFetch,
  describeCompanionFailure,
  diagnoseCompanionPairFailure,
  inspectCompanionPairingInput,
  isPrivateCompanionHost,
  normalizeCompanionRequestUrl
} from './companionTransport';

describe('companionTransport (__LO_LAN__ fetch bridge)', () => {
  it('identifies private LAN, loopback, localhost and CGNAT/Tailscale hosts only', () => {
    expect(isPrivateCompanionHost('192.168.1.8')).toBe(true);
    expect(isPrivateCompanionHost('10.144.144.1')).toBe(true);
    expect(isPrivateCompanionHost('172.16.0.12')).toBe(true);
    expect(isPrivateCompanionHost('127.0.0.1')).toBe(true);
    expect(isPrivateCompanionHost('localhost')).toBe(true);
    expect(isPrivateCompanionHost('100.64.10.2')).toBe(true);
    expect(isPrivateCompanionHost('8.8.8.8')).toBe(false);
    expect(isPrivateCompanionHost('example.com')).toBe(false);
  });

  it('normalizes only private HTTP /api/v1/ URLs and rewrites localhost to 127.0.0.1', () => {
    expect(normalizeCompanionRequestUrl('http://192.168.1.8:5202/api/v1/companion/pair/complete')).toBe(
      'http://192.168.1.8:5202/api/v1/companion/pair/complete'
    );
    expect(normalizeCompanionRequestUrl('http://localhost:5202/api/v1/companion/ping')).toBe(
      'http://127.0.0.1:5202/api/v1/companion/ping'
    );
    expect(normalizeCompanionRequestUrl('https://api.example.com/v1/chat')).toBeNull();
    expect(normalizeCompanionRequestUrl('http://192.168.1.8:5202/other')).toBeNull();
  });

  it('routes companion POST JSON through __LO_LAN__ prepare/chunk and /__companion/<id>', async () => {
    const chunks: string[] = [];
    const lan = {
      prepare: vi.fn(() => 'req-handle-1'),
      chunk: vi.fn((_id: string, b64: string) => {
        chunks.push(b64);
        return true;
      }),
      cancel: vi.fn()
    };
    const nativeFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    const res = await bridged('http://192.168.31.12:5202/api/v1/companion/pair/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LO-Device-Id': 'dev-1' },
      body: JSON.stringify({ pin: '123456' })
    });

    expect(res.ok).toBe(true);
    expect(lan.prepare).toHaveBeenCalledWith(
      'http://192.168.31.12:5202/api/v1/companion/pair/complete',
      'POST',
      JSON.stringify({ 'content-type': 'application/json', 'x-lo-device-id': 'dev-1' })
    );
    expect(chunks.length).toBe(1);
    expect(atob(chunks[0])).toBe('{"pin":"123456"}');
    expect(nativeFetch).toHaveBeenCalledWith(
      '/__companion/req-handle-1',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );
    expect(lan.cancel).not.toHaveBeenCalled();
  });

  it('passes non-companion URLs straight through to nativeFetch', async () => {
    const lan = { prepare: vi.fn(), chunk: vi.fn(), cancel: vi.fn() };
    const nativeFetch = vi.fn(async () => new Response('ok', { status: 200 }));
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    await bridged('https://appassets.androidplatform.net/dict-pack/meta.json');
    expect(lan.prepare).not.toHaveBeenCalled();
    expect(nativeFetch).toHaveBeenCalledTimes(1);
  });

  it('cancels native handle when underlying fetch rejects', async () => {
    const lan = {
      prepare: vi.fn(() => 'req-fail-1'),
      chunk: vi.fn(() => true),
      cancel: vi.fn()
    };
    const nativeFetch = vi.fn(async () => {
      throw new Error('network error');
    });
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    await expect(
      bridged('http://192.168.1.9:5202/api/v1/companion/ping', { method: 'GET' })
    ).rejects.toThrow('network error');
    expect(lan.cancel).toHaveBeenCalledWith('req-fail-1');
  });

  it('throws clear Chinese diagnostics when lan.prepare returns empty for USB loopback', async () => {
    const lan = {
      prepare: vi.fn(() => ''),
      chunk: vi.fn(() => true),
      cancel: vi.fn()
    };
    const nativeFetch = vi.fn();
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    const error = await bridged('http://127.0.0.1:5202/api/v1/companion/pair/complete', {
      method: 'POST',
      body: '{}'
    }).catch((err) => err);

    expect(error).toBeInstanceOf(CompanionDiagnosticError);
    expect(error.code).toBe('COMPANION_PREPARE_REJECTED');
    expect(error.message).toContain('adb reverse tcp:5202 tcp:5202');
    expect(error.message).toContain('局域网伴侣');
    expect(error.hints.join(' ')).toContain('adb reverse tcp:5202 tcp:5202');
    expect(nativeFetch).not.toHaveBeenCalled();
  });

  it('throws LAN-specific diagnostics when lan.prepare rejects a private address', async () => {
    const lan = {
      prepare: vi.fn(() => ''),
      chunk: vi.fn(() => true),
      cancel: vi.fn()
    };
    const bridged = createCompanionFetch(
      vi.fn() as unknown as typeof fetch,
      lan
    );

    const error = await bridged('http://192.168.1.8:5202/api/v1/companion/ping').catch((err) => err);

    expect(error).toBeInstanceOf(CompanionDiagnosticError);
    expect(error.code).toBe('COMPANION_PREPARE_REJECTED');
    expect(error.message).toContain('局域网');
    expect(error.message).toContain('电脑伴侣');
    expect(error.message).toContain('跨网段隔离');
    expect(error.message).toContain('adb reverse tcp:5202 tcp:5202');
  });

  it('classifies HTTP 502 as unreachable with USB and LAN troubleshooting guidance', async () => {
    const lanUsb = {
      prepare: vi.fn(() => 'req-502-usb'),
      chunk: vi.fn(() => true),
      cancel: vi.fn()
    };
    const nativeFetchUsb = vi.fn(async () => new Response('', { status: 502 }));
    const bridgedUsb = createCompanionFetch(nativeFetchUsb as unknown as typeof fetch, lanUsb);

    const usbError = await bridgedUsb(
      'http://127.0.0.1:5202/api/v1/companion/pair/complete',
      { method: 'POST', body: '{"pin":"123456"}' }
    ).catch((err) => err);

    expect(usbError).toBeInstanceOf(CompanionDiagnosticError);
    expect(usbError.code).toBe('COMPANION_UNREACHABLE');
    expect(usbError.status).toBe(502);
    expect(usbError.url).toBe('http://127.0.0.1:5202/api/v1/companion/pair/complete');
    expect(usbError.message).toContain('HTTP 502');
    expect(usbError.message).toContain('adb reverse tcp:5202 tcp:5202');
    expect(usbError.message).toContain('6 位配对码');
    expect(usbError.message).toContain('过期');
    expect(lanUsb.cancel).toHaveBeenCalledWith('req-502-usb');

    const lanLan = {
      prepare: vi.fn(() => 'req-502-lan'),
      chunk: vi.fn(() => true),
      cancel: vi.fn()
    };
    const nativeFetchLan = vi.fn(async () => new Response('', { status: 502 }));
    const bridgedLan = createCompanionFetch(nativeFetchLan as unknown as typeof fetch, lanLan);

    const lanError = await bridgedLan('http://192.168.1.8:5202/api/v1/companion/ping').catch((err) => err);

    expect(lanError).toBeInstanceOf(CompanionDiagnosticError);
    expect(lanError.code).toBe('COMPANION_UNREACHABLE');
    expect(lanError.message).toContain('局域网伴侣');
    expect(lanError.message).toContain('跨网段隔离');
    expect(lanError.message).toContain('adb reverse tcp:5202 tcp:5202');
  });

  it('distinguishes native timeout from unreachable on 502 JSON error bodies', async () => {
    const lan = { prepare: vi.fn(() => 'req-timeout'), chunk: vi.fn(() => true), cancel: vi.fn() };
    const nativeFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'TIMEOUT', message: '电脑伴侣连接超时，请检查网络后重试' } }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        )
    );
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    const error = await bridged('http://192.168.1.8:5202/api/v1/companion/pair/request').catch((err) => err);
    expect(error).toBeInstanceOf(CompanionDiagnosticError);
    expect(error.code).toBe('COMPANION_TIMEOUT');
    expect(error.message).toContain('超时');
    expect(error.message).not.toContain('HTTP 502');
  });

  it('keeps native failure detail for non-timeout 502 JSON bodies', async () => {
    const lan = { prepare: vi.fn(() => 'req-unreachable'), chunk: vi.fn(() => true), cancel: vi.fn() };
    const nativeFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'UNREACHABLE', message: '无法连接电脑伴侣，请确认同一局域网或 USB 转发已建立' } }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        )
    );
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    const error = await bridged('http://192.168.1.8:5202/api/v1/companion/pair/request/abc').catch((err) => err);
    expect(error).toBeInstanceOf(CompanionDiagnosticError);
    expect(error.code).toBe('COMPANION_UNREACHABLE');
    expect(error.message).toContain('无法连接电脑伴侣');
  });

  it('keeps non-502 HTTP error responses intact so callers can read JSON error bodies', async () => {
    const lan = {
      prepare: vi.fn(() => 'req-401'),
      chunk: vi.fn(() => true),
      cancel: vi.fn()
    };
    const nativeFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: 'PAIR_EXPIRED', message: '配对码已过期，请在电脑端重新生成' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        })
    );
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    const res = await bridged('http://192.168.1.8:5202/api/v1/companion/pair/complete', {
      method: 'POST',
      body: '{}'
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('PAIR_EXPIRED');
  });

  it('turns AbortError during bridged fetch into a Chinese timeout diagnostic', async () => {
    const lan = {
      prepare: vi.fn(() => 'req-abort-1'),
      chunk: vi.fn(() => true),
      cancel: vi.fn()
    };
    const nativeFetch = vi.fn(async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    });
    const bridged = createCompanionFetch(nativeFetch as unknown as typeof fetch, lan);

    const error = await bridged('http://192.168.1.8:5202/api/v1/companion/ping').catch((err) => err);

    expect(error).toBeInstanceOf(CompanionDiagnosticError);
    expect(error.code).toBe('COMPANION_TIMEOUT');
    expect(error.message).toContain('超时');
    expect(error.message).toContain('跨网段隔离');
    expect(error.message).toContain('adb reverse tcp:5202 tcp:5202');
    expect(lan.cancel).toHaveBeenCalledWith('req-abort-1');
  });

  it('turns an already-aborted AbortSignal into a Chinese timeout diagnostic before prepare', async () => {
    const lan = { prepare: vi.fn(), chunk: vi.fn(), cancel: vi.fn() };
    const bridged = createCompanionFetch(vi.fn() as unknown as typeof fetch, lan);
    const controller = new AbortController();
    controller.abort();

    const error = await bridged('http://127.0.0.1:5202/api/v1/companion/ping', {
      signal: controller.signal
    }).catch((err) => err);

    expect(error).toBeInstanceOf(CompanionDiagnosticError);
    expect(error.code).toBe('COMPANION_TIMEOUT');
    expect(error.message).toContain('超时');
    expect(error.message).toContain('adb reverse tcp:5202 tcp:5202');
    expect(lan.prepare).not.toHaveBeenCalled();
  });

  it('exposes structured troubleshooting steps per failure kind', () => {
    const usb = describeCompanionFailure('http-502', 'http://127.0.0.1:5202/api/v1/companion/pair/complete');
    expect(usb.code).toBe('COMPANION_UNREACHABLE');
    expect(usb.hints.some((h) => h.includes('adb reverse tcp:5202 tcp:5202'))).toBe(true);
    expect(usb.hints.some((h) => h.includes('6 位配对码'))).toBe(true);

    const lan = describeCompanionFailure('abort', 'http://192.168.1.8:5202/api/v1/companion/ping');
    expect(lan.code).toBe('COMPANION_TIMEOUT');
    expect(lan.hints.some((h) => h.includes('局域网伴侣'))).toBe(true);
    expect(lan.hints.some((h) => h.includes('跨网段'))).toBe(true);
    expect(lan.hints.some((h) => h.includes('adb reverse tcp:5202 tcp:5202'))).toBe(true);
  });
});

describe('companion pairing input inspection', () => {
  const future = Date.now() + 60_000;

  it('recognizes pasted JSON pairing payloads, extracts pin and validates endpoints', () => {
    const payload = {
      v: 1,
      serverId: 'pc-1',
      serverName: '宿舍电脑',
      endpoints: [
        { kind: 'lan', url: 'http://192.168.1.8:5202' },
        { kind: 'vpn', url: 'http://10.144.144.1:5202' }
      ],
      pin: '654321',
      nonce: 'abc123',
      expiresAt: future
    };
    const info = inspectCompanionPairingInput(JSON.stringify(payload));
    expect(info.kind).toBe('pair-json');
    expect(info.recognized).toBe(true);
    expect(info.pin).toBe('654321');
    expect(info.pinValid).toBe(true);
    expect(info.expired).toBe(false);
    expect(info.error).toBe('');
    expect(info.attemptedUrls).toEqual([
      'http://192.168.1.8:5202',
      'http://10.144.144.1:5202'
    ]);
    expect(info.endpoints.every((ep) => ep.port === 5202 && !ep.portWarning)).toBe(true);
    expect(JSON.parse(info.normalizedInput)).toMatchObject({ pin: '654321', nonce: 'abc123' });
  });

  it('recognizes lo-pair:// pairing links', () => {
    const payload = {
      v: 1,
      endpoints: [{ kind: 'lan', url: '192.168.1.20:5202' }],
      pin: '112233',
      expiresAt: future
    };
    const info = inspectCompanionPairingInput(`lo-pair://${encodeURIComponent(JSON.stringify(payload))}`);
    expect(info.kind).toBe('pair-uri');
    expect(info.recognized).toBe(true);
    expect(info.pin).toBe('112233');
    expect(info.error).toBe('');
    expect(info.attemptedUrls).toEqual(['http://192.168.1.20:5202']);
  });

  it('flags expired 6-digit pair codes and non-5202 ports', () => {
    const expired = inspectCompanionPairingInput(
      JSON.stringify({
        v: 1,
        endpoints: [{ kind: 'lan', url: 'http://192.168.1.8:5202' }],
        pin: '123456',
        expiresAt: Date.now() - 1000
      })
    );
    expect(expired.expired).toBe(true);
    expect(expired.error).toContain('过期');
    expect(expired.error).toContain('6 位配对码');

    const oddPort = inspectCompanionPairingInput(
      JSON.stringify({
        v: 1,
        endpoints: [{ kind: 'lan', url: 'http://192.168.1.8:5182' }],
        pin: '123456',
        expiresAt: future
      })
    );
    expect(oddPort.error).toBe('');
    expect(oddPort.portWarning).toContain('5202');

    const badPort = inspectCompanionPairingInput(
      JSON.stringify({
        v: 1,
        endpoints: [{ kind: 'lan', url: 'http://192.168.1.8:70000' }],
        pin: '123456',
        expiresAt: future
      })
    );
    expect(badPort.error).toContain('端口');
  });

  it('auto-completes default port 5202 and validates 6-digit pin for plain addresses', () => {
    const autoPort = inspectCompanionPairingInput('192.168.1.8', {
      pin: '123456',
      requirePin: true
    });
    expect(autoPort.kind).toBe('address');
    expect(autoPort.normalizedInput).toBe('http://192.168.1.8:5202');
    expect(autoPort.attemptedUrls).toEqual(['http://192.168.1.8:5202']);
    expect(autoPort.error).toBe('');
    expect(autoPort.hints.join(' ')).toContain('5202');

    const usb = inspectCompanionPairingInput('127.0.0.1:5202', { pin: '123456', requirePin: true });
    expect(usb.error).toBe('');
    expect(usb.endpoints[0].port).toBe(5202);

    const missingPin = inspectCompanionPairingInput('192.168.1.8:5202', {
      pin: '',
      requirePin: true
    });
    expect(missingPin.error).toContain('6 位配对码');

    const invalidPort = inspectCompanionPairingInput('192.168.1.8:99999', { pin: '123456' });
    expect(invalidPort.kind).toBe('invalid');
    expect(invalidPort.error).toContain('端口');

    const badFormat = inspectCompanionPairingInput('{not-json');
    expect(badFormat.kind).toBe('invalid');
    expect(badFormat.error).toContain('配对串');
  });
});

describe('companion pair failure diagnostics', () => {
  it('explains expired pin errors with attempted URLs and raw error', () => {
    const input = JSON.stringify({
      v: 1,
      endpoints: [{ kind: 'lan', url: 'http://192.168.1.8:5202' }],
      pin: '123456',
      expiresAt: Date.now() + 60_000
    });
    const diag = diagnoseCompanionPairFailure(new Error('配对码已过期，请在电脑端重新生成'), {
      input
    });
    expect(diag.code).toBe('PAIR_EXPIRED');
    expect(diag.expired).toBe(true);
    expect(diag.rawError).toContain('配对码已过期');
    expect(diag.attemptedUrls).toEqual(['http://192.168.1.8:5202']);
    expect(diag.hints.some((h) => h.includes('重新生成'))).toBe(true);
  });

  it('explains incorrect pin and rate limit errors', () => {
    const wrongPin = diagnoseCompanionPairFailure(new Error('配对码不正确'), {
      input: '192.168.1.8:5202',
      pin: '000000'
    });
    expect(wrongPin.code).toBe('PAIR_INVALID');
    expect(wrongPin.attemptedUrls).toEqual(['http://192.168.1.8:5202']);
    expect(wrongPin.hints.some((h) => h.includes('6 位配对码'))).toBe(true);

    const rateLimit = diagnoseCompanionPairFailure(new Error('尝试次数过多，请稍后再试'), {
      input: '192.168.1.8:5202',
      pin: '000000'
    });
    expect(rateLimit.code).toBe('PAIR_RATE_LIMITED');
    expect(rateLimit.hints.some((h) => h.includes('60 秒'))).toBe(true);
  });

  it('reuses structured hints from CompanionDiagnosticError and adds timeout guidance', () => {
    const transportError = new CompanionDiagnosticError({
      code: 'COMPANION_TIMEOUT',
      url: 'http://192.168.1.8:5202/api/v1/companion/pair/complete',
      message: '连接电脑伴侣超时（http://192.168.1.8:5202/api/v1/companion/pair/complete）',
      hints: ['确认电脑端「局域网伴侣」开关已开启', '跨网段隔离时可执行 adb reverse tcp:5202 tcp:5202']
    });
    const diag = diagnoseCompanionPairFailure(transportError, {
      input: '192.168.1.8:5202',
      pin: '123456'
    });
    expect(diag.code).toBe('COMPANION_TIMEOUT');
    expect(diag.attemptedUrls).toContain('http://192.168.1.8:5202');
    expect(diag.attemptedUrls).toContain(
      'http://192.168.1.8:5202/api/v1/companion/pair/complete'
    );
    expect(diag.rawError).toContain('超时');
    expect(diag.hints).toContain('确认电脑端「局域网伴侣」开关已开启');

    const pair502 = diagnoseCompanionPairFailure(
      new CompanionDiagnosticError({
        code: 'COMPANION_UNREACHABLE',
        url: 'http://192.168.1.8:5202/api/v1/companion/pair/complete',
        message: '连接电脑伴侣失败（HTTP 502）：若地址可通仍失败，6 位配对码可能已过期，请在电脑端重新生成',
        hints: ['确认电脑端「局域网伴侣」开关已开启']
      })
    );
    expect(pair502.code).toBe('COMPANION_UNREACHABLE');
    expect(pair502.expired).toBe(false);
    expect(pair502.attemptedUrls).toEqual([
      'http://192.168.1.8:5202/api/v1/companion/pair/complete'
    ]);

    const genericTimeout = diagnoseCompanionPairFailure(new Error('连接超时'), {
      input: '127.0.0.1:5202',
      pin: '123456'
    });
    expect(genericTimeout.code).toBe('COMPANION_TIMEOUT');
    expect(genericTimeout.hints.some((h) => h.includes('adb reverse tcp:5202 tcp:5202'))).toBe(true);
    expect(genericTimeout.hints.some((h) => h.includes('局域网伴侣'))).toBe(true);
    expect(genericTimeout.hints.some((h) => h.includes('6 位配对码'))).toBe(true);
  });

  it('falls back to general pairing checklist for unknown errors', () => {
    const diag = diagnoseCompanionPairFailure(new Error('未知网络异常'), {
      input: '192.168.1.8:5202',
      pin: '123456'
    });
    expect(diag.code).toBe('PAIR_FAILED');
    expect(diag.hints.some((h) => h.includes('5202'))).toBe(true);
    expect(diag.hints.some((h) => h.includes('跨网段'))).toBe(true);
    expect(diag.attemptedUrls).toEqual(['http://192.168.1.8:5202']);
  });
});

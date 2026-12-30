import { describe, expect, it } from 'vitest';
import {
  cameraScanSupport,
  describeCameraError,
  parseScannedPairingQr,
  QR_SCAN_UNSUPPORTED_MESSAGE
} from './qrScan';

const NOW = 1767139200000;

function pairPayload(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    v: 1,
    serverId: 'lo_0123456789abcdef',
    serverName: '宿舍电脑',
    endpoints: [
      { kind: 'lan', url: 'http://192.168.1.8:5202' },
      { kind: 'lan', url: 'http://127.0.0.1:5202' },
      { kind: 'vpn', url: 'http://100.76.129.64:5202' }
    ],
    pin: '123456',
    nonce: '0123456789abcdef0123456789abcdef',
    expiresAt: NOW + 60_000,
    ...overrides
  });
}

describe('mobile QR pairing scan', () => {
  it('accepts a computer pairing QR payload and returns the normalized pair input', () => {
    const result = parseScannedPairingQr(pairPayload(), NOW);
    expect(result.kind).toBe('pair');
    expect(result.error).toBe('');
    expect(result.pin).toBe('123456');
    expect(JSON.parse(result.normalizedInput)).toMatchObject({
      v: 1,
      pin: '123456',
      nonce: '0123456789abcdef0123456789abcdef'
    });
    expect(result.inspection?.endpoints.map((ep) => ep.url)).toEqual([
      'http://192.168.1.8:5202',
      'http://127.0.0.1:5202',
      'http://100.76.129.64:5202'
    ]);
  });

  it('accepts a lo-pair URI QR code', () => {
    const result = parseScannedPairingQr('lo-pair://' + encodeURIComponent(pairPayload()), NOW);
    expect(result.kind).toBe('pair');
    expect(result.pin).toBe('123456');
  });

  it('adds a USB loopback fallback before VPN endpoints when the desktop QR payload lacks one', () => {
    const legacy = JSON.stringify({
      v: 1,
      serverId: 'lo_legacy',
      serverName: '宿舍电脑',
      endpoints: [
        { kind: 'lan', url: 'http://192.168.1.8:5202' },
        { kind: 'vpn', url: 'http://100.76.129.64:5202' }
      ],
      pin: '123456',
      nonce: '0123456789abcdef0123456789abcdef',
      expiresAt: NOW + 60_000
    });
    const result = parseScannedPairingQr(legacy, NOW);
    expect(result.kind).toBe('pair');
    const parsed = JSON.parse(result.normalizedInput) as { endpoints: Array<{ url: string }> };
    expect(parsed.endpoints.map((ep) => ep.url)).toEqual([
      'http://192.168.1.8:5202',
      'http://127.0.0.1:5202',
      'http://100.76.129.64:5202'
    ]);
  });

  it('reports expired pairing QRs without filling the form', () => {
    const result = parseScannedPairingQr(pairPayload({ expiresAt: NOW - 1000 }), NOW);
    expect(result.kind).toBe('invalid');
    expect(result.error).toContain('已过期');
  });

  it('rejects unrelated QR codes and public web addresses', () => {
    expect(parseScannedPairingQr('https://example.com/hello', NOW).kind).toBe('invalid');
    expect(parseScannedPairingQr('WIFI:S:home;T:WPA;P:secret;;', NOW).kind).toBe('invalid');
    expect(parseScannedPairingQr('', NOW).kind).toBe('invalid');
  });

  it('accepts a private or loopback address QR as address kind (PIN still needed)', () => {
    const lan = parseScannedPairingQr('192.168.1.8:5202', NOW);
    expect(lan.kind).toBe('address');
    expect(lan.normalizedInput).toBe('http://192.168.1.8:5202');
    expect(lan.pin).toBe('');
    const usb = parseScannedPairingQr('http://127.0.0.1:5202', NOW);
    expect(usb.kind).toBe('address');
    expect(usb.normalizedInput).toBe('http://127.0.0.1:5202');
  });

  it('detects missing WebView scan support and maps camera errors to Chinese hints', () => {
    expect(cameraScanSupport().supported).toBe(false);
    expect(cameraScanSupport().reason).toBe(QR_SCAN_UNSUPPORTED_MESSAGE);
    expect(describeCameraError({ name: 'NotAllowedError' })).toContain('相机权限');
    expect(describeCameraError({ name: 'NotFoundError' })).toContain('未检测到可用摄像头');
    expect(describeCameraError({ name: 'NotReadableError' })).toContain('占用');
    expect(describeCameraError(new Error('boom'))).toContain('无法打开相机');
  });
});

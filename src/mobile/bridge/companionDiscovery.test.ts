import { describe, expect, it, vi } from 'vitest';
import { androidBridge } from './index';
import { sanitizeCompanionDiscoveryItems } from './companionTransport';

describe('companion discovery bridge (P7)', () => {
  it('accepts only private http origins with explicit ports and dedupes', () => {
    const items = sanitizeCompanionDiscoveryItems([
      { serverId: 'lo_1', serverName: '宿舍电脑', url: 'http://192.168.1.8:5202', address: '192.168.1.8', port: 5202 },
      { serverId: 'lo_1', serverName: 'dup', url: 'http://192.168.1.8:5202' },
      { serverId: 'lo_2', serverName: 'bad-https', url: 'https://192.168.1.8:5202' },
      { serverId: 'lo_3', serverName: 'public', url: 'http://8.8.8.8:5202' },
      { serverId: 'lo_4', serverName: 'path', url: 'http://192.168.1.8:5202/admin' },
      { serverId: 'lo_5', serverName: 'no-port', url: 'http://192.168.1.8' },
      { serverId: 'lo_6', serverName: 'S'.repeat(120), url: 'http://192.168.137.1:5202' },
      { serverId: 'bad id', serverName: 'bad', url: 'http://10.0.0.2:5202' },
      'not-an-object'
    ]);
    expect(items.map((item) => item.url)).toEqual([
      'http://192.168.1.8:5202',
      'http://192.168.137.1:5202'
    ]);
    expect(items[0].serverName).toBe('宿舍电脑');
    expect(items[1].serverName.length).toBeLessThanOrEqual(80);
  });

  it('returns [] without the native Android shell', async () => {
    delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
    await expect(androidBridge.discoverCompanions()).resolves.toEqual([]);
  });

  it('bridges discoverCompanionsAsync and sanitizes native results', async () => {
    const raw = {
      discoverCompanionsAsync: vi.fn((id: string, timeoutMs: number) => {
        expect(timeoutMs).toBe(2500);
        window.__LO_ANDROID_RESOLVE__?.(id, true, JSON.stringify({
          items: [
            { serverId: 'lo_1', serverName: '宿舍电脑', url: 'http://192.168.1.8:5202', address: '192.168.1.8', port: 5202 },
            { serverId: 'lo_2', serverName: 'evil', url: 'http://8.8.8.8:5202' }
          ]
        }));
      })
    };
    (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__ = raw;
    try {
      const items = await androidBridge.discoverCompanions(2500);
      expect(items).toEqual([
        { serverId: 'lo_1', serverName: '宿舍电脑', url: 'http://192.168.1.8:5202', address: '192.168.1.8', port: 5202 }
      ]);
    } finally {
      delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
    }
  });
});

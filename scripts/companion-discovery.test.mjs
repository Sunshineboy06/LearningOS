import { describe, it, expect } from 'vitest';
import {
  DISCOVERY_PORT,
  broadcastTargets,
  buildDiscoveryBeacon,
  createLanDiscovery
} from '../server/discovery.mjs';

describe('LAN companion discovery beacons', () => {
  it('P4a: builds directed broadcast targets for private IPv4 interfaces only', () => {
    const targets = broadcastTargets({
      loopback: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
      wifi: [{ address: '192.168.31.23', netmask: '255.255.255.0', family: 'IPv4', internal: false }],
      hotspot: [{ address: '192.168.137.1', netmask: '255.255.255.0', family: 'IPv4', internal: false }],
      cgnat: [{ address: '100.64.3.4', netmask: '255.192.0.0', family: 'IPv4', internal: false }],
      public: [{ address: '8.8.8.8', netmask: '255.255.255.0', family: 'IPv4', internal: false }],
      ipv6: [{ address: 'fe80::1', netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6', internal: false }]
    });
    expect(targets).toContain('192.168.31.255');
    expect(targets).toContain('192.168.137.255');
    expect(targets).toContain('100.127.255.255');
    expect(targets).toContain('255.255.255.255');
    expect(targets).not.toContain('8.8.8.255');
    expect(targets).not.toContain('127.255.255.255');
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('P4b: beacon payload carries only public discovery metadata', () => {
    expect(buildDiscoveryBeacon({ serverId: 'lo_abc', serverName: 'T'.repeat(200), port: 5202 }))
      .toEqual({
        v: 1,
        type: 'learningos-companion',
        serverId: 'lo_abc',
        serverName: 'T'.repeat(80),
        port: 5202
      });
    expect(Object.keys(buildDiscoveryBeacon({ serverId: 'lo_abc', serverName: 'PC', port: 5202 })).sort())
      .toEqual(['port', 'serverId', 'serverName', 'type', 'v']);
  });

  it('P4c: start broadcasts periodically on the discovery port and stop closes the socket', async () => {
    const sent = [];
    let bound = false;
    let broadcast = false;
    let closed = false;
    const fake = {
      on() {},
      bind(_port, callback) {
        bound = true;
        callback?.();
      },
      setBroadcast(value) {
        broadcast = value;
      },
      send(buffer, offset, length, port, address) {
        sent.push({ text: buffer.toString('utf8'), port, address });
      },
      close() {
        closed = true;
      }
    };
    const discovery = createLanDiscovery({
      createSocket: () => fake,
      interfaces: () => ({
        wifi: [{ address: '192.168.31.23', netmask: '255.255.255.0', family: 'IPv4', internal: false }]
      }),
      intervalMs: 40
    });
    expect(discovery.running).toBe(false);
    expect(discovery.start(buildDiscoveryBeacon({ serverId: 'lo_abc', serverName: 'PC', port: 5202 }))).toBe(true);
    expect(discovery.running).toBe(true);
    expect(bound).toBe(true);
    expect(broadcast).toBe(true);
    expect(sent.length).toBeGreaterThanOrEqual(1);
    expect(sent[0].port).toBe(DISCOVERY_PORT);
    expect(sent.some((item) => item.address === '192.168.31.255')).toBe(true);
    expect(sent.some((item) => item.address === '255.255.255.255')).toBe(true);
    expect(JSON.parse(sent[0].text)).toEqual({
      v: 1, type: 'learningos-companion', serverId: 'lo_abc', serverName: 'PC', port: 5202
    });
    await new Promise((resolve) => setTimeout(resolve, 110));
    expect(sent.length).toBeGreaterThanOrEqual(2);
    discovery.stop();
    expect(closed).toBe(true);
    expect(discovery.running).toBe(false);
    const countAtStop = sent.length;
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(sent.length).toBe(countAtStop);
  });

  it('P4d: disabled discovery never creates a socket', () => {
    let created = 0;
    const discovery = createLanDiscovery({
      enabled: false,
      createSocket: () => {
        created += 1;
        throw new Error('should not create socket');
      }
    });
    expect(discovery.start(buildDiscoveryBeacon({ serverId: 'lo_abc', serverName: 'PC', port: 5202 }))).toBe(false);
    expect(created).toBe(0);
    expect(discovery.running).toBe(false);
  });
});

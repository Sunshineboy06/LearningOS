// LAN broadcast beacons let Android devices discover a PC with the companion enabled without
// typing an IP. Beacons carry only public discovery metadata; pairing still requires desktop
// approval through the master-token loopback API.
import dgram from 'node:dgram';
import os from 'node:os';

export const DISCOVERY_PORT = 53421;
export const DISCOVERY_INTERVAL_MS = 1500;

const PRIVATE_IPV4_RE = /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})$/;

function ipv4ToInt(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function intToIpv4(value) {
  return [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.');
}

export function broadcastTargets(interfaces = os.networkInterfaces()) {
  const targets = ['255.255.255.255'];
  const seen = new Set(targets);
  for (const entries of Object.values(interfaces ?? {})) {
    for (const info of entries ?? []) {
      if (!info || info.family !== 'IPv4' || info.internal) continue;
      if (!PRIVATE_IPV4_RE.test(String(info.address ?? ''))) continue;
      const ip = ipv4ToInt(info.address);
      const mask = ipv4ToInt(info.netmask);
      if (ip === null || mask === null || mask === 0) continue;
      const broadcast = intToIpv4(((ip & mask) | ~mask) >>> 0);
      if (seen.has(broadcast)) continue;
      seen.add(broadcast);
      targets.push(broadcast);
    }
  }
  return targets;
}

export function buildDiscoveryBeacon({ serverId, serverName, port }) {
  return {
    v: 1,
    type: 'learningos-companion',
    serverId: String(serverId ?? '').slice(0, 64),
    serverName: String(serverName ?? '').trim().slice(0, 80) || 'Learning OS PC',
    port: Number(port)
  };
}

export function createLanDiscovery({
  udpPort = DISCOVERY_PORT,
  intervalMs = DISCOVERY_INTERVAL_MS,
  createSocket = dgram.createSocket,
  interfaces = () => os.networkInterfaces(),
  enabled = true
} = {}) {
  let socket = null;
  let timer = null;
  let payload = null;

  function send() {
    if (!socket || !payload) return;
    const text = Buffer.from(JSON.stringify(payload), 'utf8');
    for (const target of broadcastTargets(interfaces())) {
      try {
        socket.send(text, 0, text.length, udpPort, target);
      } catch {
        // Interfaces may disappear mid-broadcast; keep the companion alive.
      }
    }
  }

  return {
    get running() {
      return Boolean(socket);
    },
    start(nextPayload) {
      payload = nextPayload;
      if (!enabled) return false;
      if (socket) return true;
      try {
        const candidate = createSocket({ type: 'udp4', reuseAddr: true });
        candidate.on?.('error', () => {});
        socket = candidate;
        candidate.bind(0, () => {
          if (socket !== candidate) return;
          try {
            candidate.setBroadcast(true);
          } catch {
            // Some networks reject broadcast; phone discovery then falls back to manual entry.
          }
          send();
        });
        timer = setInterval(send, intervalMs);
        timer.unref?.();
        return true;
      } catch {
        socket = null;
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        return false;
      }
    },
    setPayload(nextPayload) {
      payload = nextPayload;
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      const current = socket;
      socket = null;
      if (current) {
        try {
          current.close();
        } catch {
          // already closed
        }
      }
    }
  };
}

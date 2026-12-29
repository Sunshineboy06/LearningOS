import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireValid } from './files.mjs';

export const P2P_PC_VIRTUAL_IP = '10.144.144.1';
export const P2P_FORWARD_PORT_OFFSET = 10; // e.g. companion 5202 -> local forward 5212; 5182 -> 5192
export const DEFAULT_P2P_PEERS = [
  'udp://225284.xyz:11010',
  'tcp://225284.xyz:11010'
];

const PEER_URI_RE = /^(?:tcp|udp|wg|ws|wss|quic|faketcp):\/\/[a-zA-Z0-9._:[\]-]{1,180}(?:\/[a-zA-Z0-9._/-]{0,80})?$/;

export function p2pLocalForwardPort(companionPort) {
  const port = Number(companionPort);
  if (!Number.isInteger(port) || port <= 0) return 5192;
  return port + P2P_FORWARD_PORT_OFFSET <= 65535 ? port + P2P_FORWARD_PORT_OFFSET : port;
}

export function sanitizeP2pPeers(input) {
  if (!Array.isArray(input)) return [...DEFAULT_P2P_PEERS];
  const out = [];
  const seen = new Set();
  for (const raw of input) {
    const uri = String(raw ?? '').trim();
    if (!uri || !PEER_URI_RE.test(uri) || seen.has(uri)) continue;
    seen.add(uri);
    out.push(uri);
    if (out.length >= 8) break;
  }
  return out;
}

export function findEasytierBinary({ dataRoot, moduleDir } = {}) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const binName = `easytier-core${ext}`;
  const candidates = [];

  if (process.env.LO_EASYTIER_BIN) {
    candidates.push(process.env.LO_EASYTIER_BIN);
  }
  const dir = moduleDir ?? path.dirname(fileURLToPath(import.meta.url));
  candidates.push(
    path.resolve(dir, '..', 'binaries', binName),
    path.resolve(dir, '..', '..', 'binaries', binName),
    path.resolve(dir, '..', 'src-tauri', 'binaries', binName),
    path.resolve(dir, '..', binName),
    path.resolve(path.dirname(process.execPath), binName),
    path.resolve(path.dirname(process.execPath), 'binaries', binName)
  );
  if (dataRoot) {
    candidates.push(path.join(dataRoot, 'bin', binName));
  }

  for (const file of candidates) {
    try {
      if (file && fs.statSync(file).isFile()) return file;
    } catch {
      // keep searching
    }
  }
  return null;
}

export function buildPcEasytierArgs({ networkName, networkSecret, pcVirtualIp = P2P_PC_VIRTUAL_IP, peers, rpcPort }) {
  const args = [
    '--no-tun',
    '--bind-device', 'false',
    '--ipv4', `${pcVirtualIp}/24`,
    '--network-name', networkName,
    '--network-secret', networkSecret,
    '--console-log-level', 'info'
  ];
  for (const peer of sanitizeP2pPeers(peers)) {
    args.push('-p', peer);
  }
  if (Number.isInteger(rpcPort) && rpcPort > 0 && rpcPort <= 65535) {
    args.push('--rpc-portal', `127.0.0.1:${rpcPort}`);
  }
  return args;
}

export class P2pManager {
  constructor(store, { dataRoot, moduleDir, spawnProcess = spawn, autoSpawn = true } = {}) {
    this.store = store;
    this.dataRoot = dataRoot;
    this.moduleDir = moduleDir;
    this.spawnProcess = spawnProcess;
    this.autoSpawn = autoSpawn;
    this.child = null;
    this.running = false;
    this.connected = false;
    this.peerCount = 0;
    this.lastError = '';
    this.startedAt = null;
    this.activeCompanionPort = null;
    this.restartCount = 0;
    this.restartTimer = null;
    this.stopping = false;
  }

  binaryPath() {
    return findEasytierBinary({ dataRoot: this.dataRoot, moduleDir: this.moduleDir });
  }

  ensureNetwork() {
    let networkName = this.store.meta('companion.p2p.networkName');
    let networkSecret = this.store.meta('companion.p2p.networkSecret');
    if (!networkName || !/^[a-zA-Z0-9_-]{6,64}$/.test(networkName)) {
      networkName = 'lo-p2p-' + randomBytes(6).toString('hex');
      this.store.setMeta('companion.p2p.networkName', networkName);
    }
    if (!networkSecret || networkSecret.length < 16) {
      networkSecret = randomBytes(16).toString('hex');
      this.store.setMeta('companion.p2p.networkSecret', networkSecret);
    }
    return { networkName, networkSecret, pcVirtualIp: P2P_PC_VIRTUAL_IP };
  }

  peers() {
    const raw = this.store.meta('companion.p2p.peers');
    if (!raw) return [...DEFAULT_P2P_PEERS];
    try {
      const parsed = JSON.parse(raw);
      const clean = sanitizeP2pPeers(parsed);
      return clean.length > 0 ? clean : [...DEFAULT_P2P_PEERS];
    } catch {
      return [...DEFAULT_P2P_PEERS];
    }
  }

  setPeers(peers) {
    const clean = sanitizeP2pPeers(peers);
    requireValid(clean.length > 0, '请至少配置一个有效的 P2P 打洞节点（例如 udp://host:11010）', 400, 'P2P_PEERS');
    this.store.setMeta('companion.p2p.peers', JSON.stringify(clean));
    return clean;
  }

  isEnabled() {
    const raw = this.store.meta('companion.p2p.enabled');
    if (raw === null || raw === undefined) {
      // Auto-enabled once companion is turned on and binary is present
      return Boolean(this.binaryPath());
    }
    return raw === '1';
  }

  setEnabled(enabled) {
    this.store.setMeta('companion.p2p.enabled', enabled ? '1' : '0');
    return Boolean(enabled);
  }

  clientConfig(companionPort) {
    const enabled = this.isEnabled() && Boolean(this.binaryPath());
    const { networkName, networkSecret, pcVirtualIp } = this.ensureNetwork();
    const pcPort = Number.isInteger(companionPort) && companionPort > 0 ? companionPort : 5182;
    return {
      enabled,
      networkName,
      networkSecret,
      pcVirtualIp,
      pcCompanionPort: pcPort,
      localForwardPort: p2pLocalForwardPort(pcPort),
      peers: this.peers()
    };
  }

  status(companionPort) {
    const bin = this.binaryPath();
    const { networkName, pcVirtualIp } = this.ensureNetwork();
    const pcPort = Number.isInteger(companionPort) && companionPort > 0 ? companionPort : 5182;
    return {
      available: Boolean(bin),
      enabled: this.isEnabled(),
      running: this.running,
      connected: this.connected,
      peerCount: this.peerCount,
      networkName,
      pcVirtualIp,
      localForwardPort: p2pLocalForwardPort(pcPort),
      peers: this.peers(),
      startedAt: this.startedAt,
      lastError: this.lastError || undefined
    };
  }

  async start(companionPort) {
    this.activeCompanionPort = companionPort;
    if (!this.isEnabled() || !this.autoSpawn) return this.status(companionPort);
    const bin = this.binaryPath();
    if (!bin) {
      this.lastError = '未找到内置 EasyTier 组件（easytier-core），局域网与 USB 同步不受影响';
      return this.status(companionPort);
    }
    if (this.child && this.running) return this.status(companionPort);

    this.stopping = false;
    this.lastError = '';
    this.connected = false;
    this.peerCount = 0;

    const { networkName, networkSecret, pcVirtualIp } = this.ensureNetwork();
    const rpcPort = 15800 + (Number(companionPort || 5182) % 1000);
    const args = buildPcEasytierArgs({
      networkName,
      networkSecret,
      pcVirtualIp,
      peers: this.peers(),
      rpcPort
    });

    try {
      const child = this.spawnProcess(bin, args, {
        cwd: path.dirname(bin),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      this.child = child;
      this.running = true;
      this.startedAt = Date.now();
      this.restartCount = 0;

      const onOutput = (chunk) => {
        const text = String(chunk ?? '');
        for (const line of text.split(/\r?\n/)) {
          if (!line) continue;
          if (/new peer connection added|manual reconnect succeeded|new peer added/i.test(line)) {
            this.connected = true;
            this.peerCount = Math.max(1, this.peerCount);
            this.lastError = '';
          } else if (/ERROR\s+/i.test(line) && !this.connected) {
            this.lastError = line.slice(0, 180);
          }
        }
      };
      child.stdout?.on('data', onOutput);
      child.stderr?.on('data', onOutput);

      child.once('error', (err) => {
        this.running = false;
        this.connected = false;
        this.child = null;
        this.lastError = err?.message || 'P2P 内核启动失败';
      });
      child.once('exit', (code) => {
        this.running = false;
        this.connected = false;
        this.child = null;
        if (!this.stopping && this.isEnabled() && this.restartCount < 5) {
          this.restartCount += 1;
          const delay = Math.min(15_000, this.restartCount * 2000);
          this.lastError = `P2P 进程意外退出 (${code ?? 'unknown'})，${Math.round(delay / 1000)} 秒后自动重连`;
          clearTimeout(this.restartTimer);
          this.restartTimer = setTimeout(() => {
            if (!this.stopping && this.isEnabled()) {
              void this.start(this.activeCompanionPort);
            }
          }, delay);
        }
      });
    } catch (err) {
      this.running = false;
      this.connected = false;
      this.child = null;
      this.lastError = err?.message || '无法启动 P2P 组件';
    }
    return this.status(companionPort);
  }

  async restart(companionPort) {
    await this.stop();
    return this.start(companionPort ?? this.activeCompanionPort);
  }

  async stop() {
    this.stopping = true;
    clearTimeout(this.restartTimer);
    this.restartTimer = null;
    const child = this.child;
    this.child = null;
    this.running = false;
    this.connected = false;
    this.peerCount = 0;
    if (!child) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      child.once('exit', finish);
      try { child.kill(); } catch { finish(); }
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
        finish();
      }, 1500);
    });
  }
}

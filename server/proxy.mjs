import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

function proxyPortOf(entry) {
  const cleaned = entry.replace(/^[a-z]+=/i, '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return /^(?:127\.0\.0\.1|localhost):(\d{1,5})$/i.exec(cleaned)?.[1];
}

async function readSystemProxy() {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return undefined;
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  const read = async name => (await promisify(execFile)(
    path.join(process.env.SystemRoot, 'System32', 'reg.exe'),
    ['query', key, '/v', name], { windowsHide: true, timeout: 2000 }
  )).stdout;
  try {
    if (!/ProxyEnable\s+REG_DWORD\s+0x1\s*$/im.test(await read('ProxyEnable'))) return undefined;
    const value = (await read('ProxyServer')).match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i)?.[1].trim();
    if (!value) return undefined;
    const entries = value.split(';').map(entry => entry.trim()).filter(Boolean);
    // Prefer the https= entry when the registry lists protocol-specific proxies.
    const httpsEntry = entries.find(entry => /^https=/i.test(entry));
    const port = (httpsEntry && proxyPortOf(httpsEntry)) || (entries.length === 1 && proxyPortOf(entries[0])) ||
      entries.map(proxyPortOf).find(Boolean);
    if (!port || Number(port) < 1 || Number(port) > 65535) return undefined;
    const url = 'http://127.0.0.1:' + Number(port);
    return { HTTP_PROXY: url, HTTPS_PROXY: url };
  } catch {
    return undefined;
  }
}

let cached;

/**
 * Windows keeps the user's system proxy in the registry. The Node sidecar does not inherit
 * Chromium's proxy settings, so outbound AI requests honor an already-enabled loopback HTTP
 * proxy. Never accept a request-supplied proxy and never disable TLS verification.
 */
export async function systemProxyEnv() {
  if (cached && cached.at + 5000 > Date.now()) return cached.value;
  const value = await readSystemProxy();
  cached = { at: Date.now(), value };
  return value;
}

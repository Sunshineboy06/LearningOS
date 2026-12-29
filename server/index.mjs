import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { modelRoutes, vectors } from './models.mjs';
import { createKokoro } from './kokoro.mjs';
import { createSenseVoice } from './sensevoice.mjs';
import { systemProxyEnv } from './proxy.mjs';
import { Store } from './store.mjs';
import {
  ANDROID_RW_TABLES,
  ANDROID_SYNC_TABLES,
  CompanionManager,
  createCompanionAudio,
  createCompanionChat,
  createCompanionTasks,
  companionReadiness,
  discoverEndpoints,
  isAllowedCompanionOrigin,
  isAllowedDeviceGatewayRoute,
  isCompanionAllowedRoute,
  isPrivateOrVpnHost,
  isSyncableMetadataKey
} from './companion.mjs';
import { createAndroidBundle } from './android-bundle.mjs';
import { buildDiscoveryBeacon, createLanDiscovery } from './discovery.mjs';
import { P2pManager } from './p2p.mjs';
import { listFiles, scanNotes } from './knowledge.mjs';
import { setup, inside, requireValid, putObject, collectObjects, backup, hash } from './files.mjs';
import { installDependency } from './deps.mjs';
import {
  renderPdf, fileToolsInfo,
  listWorkspace, statWorkspace, hashWorkspace, readWorkspace, searchWorkspace,
  writeWorkspace, copyWorkspace, moveWorkspace, deleteWorkspace, extractWorkspace
} from './file-tools.mjs';
const workspaceOps = {
  list: listWorkspace, stat: statWorkspace, hash: hashWorkspace, read: readWorkspace, search: searchWorkspace,
  write: writeWorkspace, copy: copyWorkspace, move: moveWorkspace, delete: deleteWorkspace, extract: extractWorkspace
};

const maxBody = 64 * 1024 * 1024;
function integer(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value ?? fallback);
  requireValid(Number.isSafeInteger(n) && n >= 0 && n <= max,'数字参数无效');
  return n;
}
async function body(req, limit = maxBody) {
  const tooLarge = limit === maxBody ? '请求体不能超过 64 MB' : '对话请求超过 1 MiB，请缩短上下文';
  const chunks = [];
  let size = 0;
  requireValid(Number(req.headers['content-length'] ?? 0) <= limit,tooLarge,413,'TOO_LARGE');
  for await (const part of req) {
    size += part.length;
    requireValid(size <= limit,tooLarge,413,'TOO_LARGE');
    chunks.push(part);
  }
  const bytes = Buffer.concat(chunks);
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { requireValid(false,'无法解析 JSON'); }
}
const mime = { '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.json':'application/json', '.woff2':'font/woff2','.woff':'font/woff', '.ico':'image/x-icon',
  '.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json',
  '.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg',
  '.webp':'image/webp','.jpg':'image/jpeg','.wasm':'application/wasm','.txt':'text/plain; charset=utf-8' };
const missing = () => requireValid(false,'未找到请求的资源',404,'NOT_FOUND');
function staticApp(app,token) {
  if (!app) return missing;
  const index = fs.readFileSync(inside(app,'index.html'),'utf8');
  const html = index.replace(/<head\b[^>]*>/i, '$&<meta name="lo-service-token" content="' + token + '">');
  const sri = 'sha256-' + createHash('sha256').update(html).digest('base64');
  function patch(file) {
    return fs.readFileSync(file,'utf8')
      .replace(/("\.\/index\.html"\s*:\s*")[^"]+"/, '$1' + sri + '"')
      .replace(/("version"\s*:\s*")([^"]+)"/, (_,prefix,version) => prefix + hash(version + sri).slice(0,24) + '"');
  }
  return (name,res) => {
    name = name === '/' ? 'index.html' : name.slice(1);
    if (name.split('/').some(p => p.startsWith('.'))) missing();
    const file = inside(app,name);
    if (!fs.statSync(file,{throwIfNoEntry:false})?.isFile()) missing();
    res.setHeader('Content-Type',mime[path.extname(file)] ?? 'application/octet-stream');
    if (name === 'index.html') return res.end(html);
    if (name === 'sw.js' || name === 'precache.json') return res.end(patch(file));
    fs.createReadStream(file).on('error',() => res.destroy()).pipe(res);
  };
}

const TAURI_ORIGINS = new Set(['http://tauri.localhost', 'https://tauri.localhost']);
// Dev desktop shell (Vite on 127.0.0.1:5373) is only trusted when the Dev app passes it explicitly.
function trustedAppOrigins() {
  const origins = new Set(TAURI_ORIGINS);
  const dev = process.env.LO_DEV_ORIGIN;
  if (typeof dev === 'string' && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(dev)) origins.add(dev);
  return origins;
}
const AI_RESPONSE_HEADERS = ['content-type', 'content-encoding', 'retry-after'];

// User-requested webpage / file-link import (desktop / local service): fetch one public URL so the
// desktop WebView never needs a broad CSP. Only the URL the user explicitly typed is fetched.
const WEB_IMPORT_MAX = 8 * 1024 * 1024;
const WEB_IMPORT_FILE_MAX = 100 * 1024 * 1024;
const WEB_IMPORT_TIMEOUT_MS = 60000;
const PRIVATE_HOST = /^(?:localhost|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1?\]|\[?fc|\[?fd|\[?fe80)/i;
function publicWebUrl(raw) {
  let url;
  try { url = new URL(String(raw ?? '').trim()); }
  catch { requireValid(false,'请输入有效的网页链接',400,'URL'); }
  requireValid((url.protocol === 'http:' || url.protocol === 'https:') &&
    !url.username && !url.password, '只支持 http 或 https 开头的网页链接',400,'URL');
  requireValid(!PRIVATE_HOST.test(url.hostname), '不支持导入本机或内网地址',400,'URL');
  return url;
}
function mimeBase(contentType) {
  return String(contentType ?? '').toLowerCase().split(';')[0].trim();
}
function urlExtension(url) {
  try {
    const name = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '').toLowerCase();
    return /\.([a-z0-9]{1,8})$/.exec(name)?.[1] ?? '';
  } catch { return ''; }
}
function classifyWebResource(contentType, url) {
  const type = mimeBase(contentType);
  const ext = urlExtension(url);
  if (type.includes('text/html') || type.includes('application/xhtml+xml') ||
    type.includes('application/rss+xml') || type.includes('application/atom+xml') ||
    type.includes('text/xml') || type.includes('application/xml')) return { kind: 'html' };
  if (type.includes('application/pdf')) return { kind: 'file', ext: 'pdf' };
  if (type.includes('wordprocessingml.document')) return { kind: 'file', ext: 'docx' };
  if (type.includes('presentationml.presentation')) return { kind: 'file', ext: 'pptx' };
  if (type.includes('spreadsheetml.sheet')) return { kind: 'file', ext: 'xlsx' };
  if (type === 'text/csv') return { kind: 'file', ext: 'csv' };
  if (type === 'text/markdown' || type === 'text/x-markdown') return { kind: 'file', ext: 'md' };
  if (type === 'text/plain') {
    if (['md', 'txt', 'csv'].includes(ext)) return { kind: 'file', ext };
    return { kind: 'html' };
  }
  if (!type || type === 'application/octet-stream') {
    if (['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'md', 'txt'].includes(ext)) return { kind: 'file', ext };
    if (['html', 'htm', 'xhtml'].includes(ext)) return { kind: 'html' };
  }
  return null;
}
const WEB_IMPORT_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  md: 'text/markdown',
  txt: 'text/plain'
};
function sniffWebResource(buffer) {
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return { kind: 'file', ext: 'pdf' };
  const head = buffer.subarray(0, 4096).toString('latin1').trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<body') || head.includes('<head')) {
    return { kind: 'html' };
  }
  if ((head.startsWith('<?xml') || head.startsWith('<rss') || head.startsWith('<feed') || head.startsWith('<rdf:rdf')) &&
    (head.includes('<rss') || head.includes('<feed') || head.includes('<rdf:rdf'))) {
    return { kind: 'html' };
  }
  return null;
}
function decodeWebText(bytes, contentType) {
  const headerCharset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || '')?.[1] ?? '';
  const head = bytes.subarray(0, 4096).toString('latin1');
  const metaCharset = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head)?.[1] ?? '';
  const candidates = [];
  const latin = /^(?:iso-8859-1|latin1|windows-1252|us-ascii)$/i;
  if (headerCharset && latin.test(headerCharset) && metaCharset) {
    // Many Chinese pages omit a real HTTP charset (or send ISO-8859-1) while declaring GBK in meta.
    candidates.push(metaCharset, headerCharset);
  } else {
    if (headerCharset) candidates.push(headerCharset);
    if (metaCharset) candidates.push(metaCharset);
  }
  candidates.push('utf-8', 'gbk');
  let best = '';
  const tried = new Set();
  for (const raw of candidates) {
    const charset = String(raw || '').trim().toLowerCase();
    if (!charset || tried.has(charset)) continue;
    tried.add(charset);
    try {
      const text = new TextDecoder(charset).decode(bytes);
      if (!text.includes('\uFFFD')) return text;
      if (!best) best = text;
    } catch {
      // Unknown charset: try the next one.
    }
  }
  return best || bytes.toString('utf8');
}
function decodeLegacyFileNameBytes(bytes) {
  const utf8 = (() => {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return ''; }
  })();
  if (utf8 && !utf8.includes('\uFFFD') && /[\u4e00-\u9fff]/.test(utf8)) return utf8;
  const gbk = (() => {
    try { return new TextDecoder('gbk', { fatal: true }).decode(bytes); } catch { return ''; }
  })();
  if (gbk && !gbk.includes('\uFFFD') && /[\u4e00-\u9fff]/.test(gbk)) return gbk;
  if (utf8 && !utf8.includes('\uFFFD') && /[\u00c0-\u024f]/.test(utf8)) return utf8;
  if (utf8 && !utf8.includes('\uFFFD') && !/[\u0080-\u00ff]/.test(utf8)) return utf8;
  return '';
}
function decodePercentFileName(raw) {
  if (!/%[0-9a-f]{2}/i.test(raw)) return '';
  const bytes = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '%' && /^[0-9a-f]{2}$/i.test(raw.slice(i + 1, i + 3))) {
      bytes.push(parseInt(raw.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = raw.charCodeAt(i);
      if (code > 0xff) return '';
      bytes.push(code);
    }
  }
  return decodeLegacyFileNameBytes(Buffer.from(bytes));
}
function decodeHeaderFileName(raw) {
  const trimmed = String(raw ?? '').trim().replace(/^"|"$/g, '');
  if (!trimmed) return '';
  const percent = decodePercentFileName(trimmed);
  if (percent) return percent;
  let name = trimmed;
  try { name = decodeURIComponent(trimmed); } catch { /* keep raw */ }
  if (/%[0-9a-f]{2}/i.test(name)) {
    const fallback = decodePercentFileName(name);
    if (fallback) return fallback;
  }
  // Node exposes raw header bytes as Latin-1; Chinese sites often send GBK or UTF-8 bytes.
  if (/[^\x00-\x7f]/.test(name) && !/[^\x00-\xff]/.test(name)) {
    const decoded = decodeLegacyFileNameBytes(Buffer.from(name, 'latin1'));
    if (decoded) return decoded;
  }
  return name;
}
function safeWebFileName(raw) {
  return String(raw ?? '').replace(/[\uFFFD\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 160);
}
function webFileName(finalUrl, info, disposition) {
  let name = '';
  const star = /filename\*\s*=\s*(?:UTF-8''|[^']*'[^']*')([^;]+)/i.exec(disposition || '');
  if (star) name = decodeHeaderFileName(star[1]);
  if (!name) {
    const simple = /filename\s*=\s*"([^"]+)"/i.exec(disposition || '') || /filename\s*=\s*([^;]+)/i.exec(disposition || '');
    if (simple) name = decodeHeaderFileName(simple[1]);
  }
  if (!name) {
    try {
      const last = new URL(finalUrl).pathname.split('/').filter(Boolean).pop() || '';
      name = decodeHeaderFileName(last);
    } catch {
      name = '';
    }
  }
  name = safeWebFileName(name) || 'web-import';
  if (info.ext && !name.toLowerCase().endsWith('.' + info.ext)) {
    name = name.replace(/\.[a-z0-9]{1,8}$/i, '') + '.' + info.ext;
  }
  return name;
}
const WEB_FETCH_FALLBACK_CODES = new Set([
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'ECONNRESET', 'ETIMEDOUT',
  'ENETUNREACH', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'AbortError', 'TimeoutError'
]);

function proxyWebFetch(url, init, proxyEnv, signal) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const isHttps = target.protocol === 'https:';
    const agent = isHttps
      ? new https.Agent({ keepAlive: false, proxyEnv })
      : new http.Agent({ keepAlive: false, proxyEnv });
    const request = (isHttps ? https : http).get(target, { agent, signal, headers: init.headers }, res => {
      const headers = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (Array.isArray(value)) value.forEach(item => headers.append(key, item));
        else if (typeof value === 'string') headers.set(key, value);
      }
      const status = res.statusCode && res.statusCode >= 200 ? res.statusCode : 502;
      const noBody = [101, 204, 205, 304].includes(status);
      if (noBody) res.resume();
      resolve(new Response(noBody ? null : Readable.toWeb(res), { status, headers }));
    });
    request.on('error', reject);
  });
}

async function fetchWebPage(url, init, signal) {
  const proxyEnv = await systemProxyEnv();
  if (!proxyEnv) return fetch(url, { ...init, signal });
  const direct = new AbortController();
  const timer = setTimeout(() => direct.abort(), 1200);
  try {
    return await fetch(url, { ...init, signal: AbortSignal.any([signal, direct.signal]) });
  } catch (error) {
    if (signal.aborted) throw error;
    const code = error?.cause?.code ?? error?.name;
    if (!WEB_FETCH_FALLBACK_CODES.has(code)) throw error;
    return await proxyWebFetch(url, init, proxyEnv, signal);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWebResource(raw, { strict = false } = {}) {
  let current = publicWebUrl(raw);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEB_IMPORT_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= 5; hop++) {
      requireValid(!PRIVATE_HOST.test(current.hostname), '不支持导入本机或内网地址',400,'URL');
      const response = await fetchWebPage(current, {
        redirect: 'manual',
        credentials: 'omit',
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36',
          accept: 'text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml,text/xml,application/pdf,text/plain,text/markdown,text/csv,' +
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document,' +
            'application/vnd.openxmlformats-officedocument.presentationml.presentation,' +
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,*/*;q=0.5'
        }
      }, controller.signal);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        void response.body?.cancel().catch(() => {});
        if (strict) requireValid(false, '来源页面不能跳转', 422, 'REDIRECT');
        requireValid(location && hop < 5, '网页跳转次数过多',400,'URL');
        current = publicWebUrl(new URL(location, current).href);
        continue;
      }
      requireValid(response.ok, `网页加载失败（HTTP ${response.status}）`,422,'FETCH');
      const contentType = response.headers.get('content-type') ?? '';
      const type = mimeBase(contentType);
      const info = classifyWebResource(contentType, current);
      const knownUnsupported = info === null && type && type !== 'application/octet-stream';
      requireValid(!knownUnsupported, '暂不支持这种链接类型（支持网页、PDF、DOCX、PPTX、XLSX、CSV、TXT、MD）',400,'URL');
      if (strict && type && type !== 'application/octet-stream' &&
        !(type.includes('text/html') || type.includes('application/xhtml+xml') ||
          type.includes('application/rss+xml') || type.includes('application/atom+xml') ||
          type.includes('text/xml') || type.includes('application/xml') || type.startsWith('text/plain') ||
          type.includes('application/pdf'))) {
        void response.body?.cancel().catch(() => {});
        requireValid(false, '页面不可读', 422, 'FETCH');
      }
      const limit = info?.kind === 'file' ? WEB_IMPORT_FILE_MAX : strict ? 2 * 1024 * 1024 : WEB_IMPORT_MAX;
      const reader = response.body?.getReader();
      requireValid(reader, '链接没有可读取的内容',422,'FETCH');
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel().catch(() => {});
          requireValid(false, limit === WEB_IMPORT_MAX
            ? '网页超过 8 MB，请复制正文后粘贴导入'
            : '文件超过 100 MB，请先下载后用「导入文件」导入', 413, 'TOO_LARGE');
        }
        chunks.push(Buffer.from(value));
      }
      const rawBytes = Buffer.concat(chunks);
      const resolved = info ?? sniffWebResource(rawBytes);
      requireValid(resolved, '暂不支持这种链接类型（支持网页、PDF、DOCX、PPTX、XLSX、CSV、TXT、MD）',400,'URL');
      if (resolved.kind === 'html') {
        return { kind: 'html', url: current.href, html: decodeWebText(rawBytes, contentType) };
      }
      return {
        kind: 'file',
        url: current.href,
        fileName: webFileName(current.href, resolved, response.headers.get('content-disposition') ?? ''),
        contentType: (type && type !== 'application/octet-stream' ? type : WEB_IMPORT_MIME[resolved.ext] ?? 'application/octet-stream'),
        data: rawBytes
      };
    }
    requireValid(false, '网页跳转次数过多', 400, 'URL');
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') requireValid(false, '链接读取超时，请稍后重试', 504, 'TIMEOUT');
    if (error?.apiCode) throw error;
    requireValid(false, '无法访问这个链接，请检查网址或网络后重试', 422, 'FETCH');
  } finally {
    clearTimeout(timer);
  }
}

// Only relay to an explicitly selected local launcher. No cookies, data token or user API keys.
function forwardGateway(req, res, route, port, fail) {
  const host = '127.0.0.1:' + port;
  const headers = { origin:'http://' + host, 'sec-fetch-site':'same-origin' };
  for (const key of ['content-length','content-type','accept','x-lo-gateway']) {
    if (req.headers[key] !== undefined) headers[key] = req.headers[key];
  }
  const upstream = http.request({ host:'127.0.0.1', port, path:route, method:req.method, headers }, incoming => {
    const type = incoming.headers['content-type'] ?? '';
    if (!/^(application\/json|text\/event-stream)(;|$)/i.test(type)) {
      incoming.resume();
      fail();
      return;
    }
    res.writeHead(incoming.statusCode, { 'Content-Type':type });
    incoming.on('error', () => res.destroy()).pipe(res);
  });
  upstream.setTimeout(60000, () => upstream.destroy(new Error('timeout')));
  upstream.on('error',fail);
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}

// Desktop-only authenticated forwarder for user-configured AI endpoints so WebView CSP stays locked down.
async function forwardAi(req, res, serverPort, chat) {
  const rawTarget = String(req.headers['x-ai-target'] ?? '').trim();
  let target;
  try { target = new URL(rawTarget); } catch { requireValid(false,'AI 接口地址无效'); }
  requireValid((target.protocol === 'http:' || target.protocol === 'https:') &&
    !target.username && !target.password && !target.hash &&
    target.pathname.endsWith('/chat/completions'), 'AI 接口地址无效');
  const loopback = ['127.0.0.1','localhost','[::1]'].includes(target.hostname);
  if (loopback) {
    const targetPort = Number(target.port || (target.protocol === 'https:' ? 443 : 80));
    requireValid(targetPort !== serverPort, 'AI 接口不能指向本地数据服务本身');
  }
  const headers = {};
  for (const key of ['content-length','content-type','accept']) {
    if (req.headers[key] !== undefined) headers[key] = req.headers[key];
  }
  const aiAuth = req.headers['x-ai-authorization'];
  if (typeof aiAuth === 'string' && aiAuth.trim()) headers.authorization = aiAuth;
  const send = target.protocol === 'https:' ? https.request : http.request;
  // The sidecar does not inherit the system proxy. Use the user's already-enabled loopback
  // HTTP proxy for remote endpoints when present (e.g. a desktop proxy app), never for
  // localhost model servers and never a proxy supplied in the request.
  const proxyEnv = loopback ? undefined : await systemProxyEnv();
  const agent = proxyEnv
    ? (target.protocol === 'https:'
      ? new https.Agent({ keepAlive: false, proxyEnv })
      : new http.Agent({ keepAlive: false, proxyEnv }))
    : undefined;
  const fail = (status, code, message) => {
    agent?.destroy();
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) { res.destroy(); return; }
    res.statusCode = status;
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.end(JSON.stringify({ error:{ code, message } }));
  };
  const remember = chat.observeDesktopRequest(req, target, aiAuth);
  const upstream = send({
    protocol:target.protocol,
    hostname:target.hostname.replace(/^\[|\]$/g,''),
    port:target.port || (target.protocol === 'https:' ? 443 : 80),
    path:target.pathname + target.search,
    method:'POST',
    headers,
    ...(agent ? { agent } : {})
  }, incoming => {
    remember?.(incoming.statusCode);
    const outHeaders = {};
    for (const key of AI_RESPONSE_HEADERS) {
      if (incoming.headers[key] !== undefined) outHeaders[key] = incoming.headers[key];
    }
    res.writeHead(incoming.statusCode ?? 502, outHeaders);
    incoming.on('error', () => fail(502,'AI_FORWARD','无法读取 AI 服务的响应')).pipe(res);
  });
  upstream.setTimeout(60000, () => {
    fail(504,'AI_TIMEOUT','AI 服务响应超时，请稍后再试');
    upstream.destroy();
  });
  const cancel = () => { if (!upstream.destroyed) upstream.destroy(); };
  req.once('aborted', cancel);
  res.once('close', () => { cancel(); agent?.destroy(); });
  upstream.on('error', () => fail(502,'AI_OFFLINE','无法连接 AI 服务，请检查接口地址与网络'));
  req.pipe(upstream);
}

export async function startService({ data, port = 5181, companionPort, app, gatewayPort = process.env.LO_GATEWAY_PORT, autoP2p, discovery }) {
  const root = path.resolve(data);
  fs.mkdirSync(root,{recursive:true});
  if (app) {
    app = fs.realpathSync(app);
    const separate = relative => path.isAbsolute(relative) || relative.startsWith('..' + path.sep);
    const real = fs.realpathSync(root);
    requireValid(separate(path.relative(app,real)) && separate(path.relative(real,app)),
      '数据目录和静态站点不能相互包含');
  }
  const token = setup(root);
  const serve = staticApp(app,token);
  const store = new Store(root);
  const companion = new CompanionManager(store);
  const p2pAutoSpawn = autoP2p !== undefined
    ? Boolean(autoP2p)
    : (port !== 0 && !process.env.VITEST && process.env.LO_DISABLE_P2P_SPAWN !== '1');
  const p2p = new P2pManager(store, { dataRoot: root, autoSpawn: p2pAutoSpawn });
  const discoveryEnabled = discovery !== undefined ? Boolean(discovery) : p2pAutoSpawn;
  const lanDiscovery = createLanDiscovery({ enabled: discoveryEnabled });
  const models = modelRoutes(root);
  const kokoro = createKokoro(root, inside);
  const sensevoice = createSenseVoice(root, inside);
  const audio = createCompanionAudio(root, sensevoice);
  const androidBundle = createAndroidBundle({ dataRoot: root, appRoot: app });
  let lanServer = null;
  let lanPort = null;
  const chat = createCompanionChat({ store, companion, gatewayPort: Number(gatewayPort),
    servicePorts: () => [server.address()?.port, lanPort] });
  const tasks = createCompanionTasks(store);

  async function openLanListener() {
    if (lanServer) {
      if (p2p.isEnabled() && !p2p.running) await p2p.start(lanPort);
      return lanPort;
    }
    const requestedPort = companionPort !== undefined
      ? integer(companionPort, 0, 65535)
      : (server.address().port === 0 ? 0 : Math.min(65535, server.address().port + 1));
    const candidate = http.createServer((req, res) => handleRequest(req, res, { isLanSocket: true }));
    await new Promise((resolve, reject) => {
      candidate.once('error', reject);
      candidate.listen(requestedPort, '0.0.0.0', resolve);
    });
    lanServer = candidate;
    lanPort = candidate.address().port;
    if (p2p.isEnabled()) {
      await p2p.start(lanPort);
    }
    lanDiscovery.start(buildDiscoveryBeacon({
      serverId: companion.ensureServerId(),
      serverName: companion.serverName(),
      port: lanPort
    }));
    return lanPort;
  }

  async function closeLanListener() {
    lanDiscovery.stop();
    await p2p.stop();
    if (!lanServer) return;
    const closing = lanServer;
    lanServer = null;
    lanPort = null;
    await new Promise(resolve => closing.close(resolve));
  }

  async function handleRequest(req, res, { isLanSocket = false } = {}) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', isLanSocket ? 'cross-origin' : 'same-origin');
    res.setHeader('X-Frame-Options','DENY');
    const json = value => {
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.end(JSON.stringify(value));
    };
    try {
      const host = req.headers.host;
      const listenerPort = isLanSocket ? lanPort : server.address().port;
      if (isLanSocket) {
        requireValid(isPrivateOrVpnHost(host, listenerPort), '主机地址无效', 403, 'HOST');
      } else {
        requireValid(host === '127.0.0.1:' + listenerPort || host === 'localhost:' + listenerPort,'主机地址无效',403,'HOST');
      }
      const origin = req.headers.origin;
      const sameOrigin = 'http://' + host;
      const tauriOrigin = typeof origin === 'string' && trustedAppOrigins().has(origin) ? origin : null;
      const lanOriginAllowed = isLanSocket && isAllowedCompanionOrigin(origin);
      const allowedOrigin = isLanSocket ? lanOriginAllowed : (origin === sameOrigin || !!tauriOrigin);
      if (tauriOrigin || (isLanSocket && origin && lanOriginAllowed)) {
        res.setHeader('Access-Control-Allow-Origin', tauriOrigin ?? origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers',
          'Authorization, Content-Type, Accept, Range, X-LO-Gateway, X-LO-Device-Id, X-AI-Target, X-AI-Authorization');
        res.setHeader('Access-Control-Expose-Headers',
          'Content-Length, Content-Range, Accept-Ranges, X-LO-Web-URL, X-LO-File-Name, X-LO-Source-Type');
        res.setHeader('Access-Control-Max-Age', '600');
      }
      if (req.method === 'OPTIONS') {
        requireValid(allowedOrigin,'请求来源无效',403,'ORIGIN');
        res.statusCode = 204;
        return res.end();
      }
      const get = req.method === 'GET';
      requireValid(req.url.startsWith('/') && !req.url.startsWith('//'));
      const url = new URL('http://' + host + req.url);
      const params = url.searchParams;
      const route = url.pathname;

      const deviceAuth = companion.authenticateDevice(req.headers.authorization, req.headers['x-lo-device-id']);
      if (deviceAuth && !deviceAuth.valid) {
        requireValid(false, deviceAuth.message, 401, deviceAuth.code);
      }
      const isDevice = Boolean(deviceAuth?.valid);
      const isMaster = !isLanSocket && !isDevice && req.headers.authorization === 'Bearer ' + token;

      if (route.startsWith('/gw/') && gatewayPort) {
        const target = integer(gatewayPort,0,65535);
        requireValid(target && target !== listenerPort,'网关端口配置无效');
        if (isLanSocket || isDevice) {
          requireValid(isDevice, '设备令牌无效', 401, 'TOKEN');
          requireValid(isAllowedDeviceGatewayRoute(req.method, route), '该设备无权访问此网关接口', 403, 'FORBIDDEN');
        } else {
          requireValid(((get && !origin) || allowedOrigin) &&
            (get || req.method === 'POST') && !req.headers['transfer-encoding'],'请求来源无效',403,'ORIGIN');
        }
        return forwardGateway(req,res,route,target,() => {
          if (res.headersSent || res.destroyed) return;
          res.statusCode = 503;
          json({error:{code:'NO_GATEWAY',message:'需要启动 Learning OS 客户端'}});
        });
      }
      if (!route.startsWith('/api/v1/')) {
        if (isLanSocket || isDevice || !get || route.startsWith('/api/')) missing();
        return serve(decodeURIComponent(route),res);
      }
      const endpoint = route.slice(7);

      // One-time pairing completion endpoint (allowed on LAN/private socket without prior device token)
      if (req.method === 'POST' && endpoint === '/companion/pair/complete') {
        requireValid(companion.isEnabled(), '电脑端尚未开启局域网伴侣', 403, 'COMPANION_DISABLED');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const payload = await body(req);
        const result = companion.completePairing(payload, req.socket.remoteAddress ?? '');
        return json({
          ...result,
          p2p: p2p.clientConfig(lanPort ?? listenerPort)
        });
      }

      // Phone-initiated pairing request: the desktop user approves it from Settings.
      if (req.method === 'POST' && endpoint === '/companion/pair/request') {
        requireValid(companion.isEnabled(), '电脑端尚未开启局域网伴侣', 403, 'COMPANION_DISABLED');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const payload = await body(req, 64 * 1024);
        return json(companion.requestPairing(payload, req.socket.remoteAddress ?? ''));
      }
      const pairPollMatch = endpoint.match(/^\/companion\/pair\/request\/([a-f0-9]{24})$/);
      if (get && pairPollMatch) {
        requireValid(companion.isEnabled(), '电脑端尚未开启局域网伴侣', 403, 'COMPANION_DISABLED');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const result = companion.pollPairingRequest(pairPollMatch[1], params.get('token') ?? '');
        if (result.status === 'approved') {
          return json({ ...result, p2p: p2p.clientConfig(lanPort ?? listenerPort) });
        }
        return json(result);
      }

      if (get && endpoint === '/health' && !isLanSocket) return json({ ok:true, version:'1.0.0', schema:1,
        dataDir:isMaster ? root : null, ...(isMaster ? { migratedAt:Number(store.meta('migratedAt')) || undefined } : {}) });

      // Android hot-update bundle & external packs (paired device token whitelist)
      if (
        endpoint.startsWith('/companion/android-bundle/') ||
        endpoint.startsWith('/companion/packs/')
      ) {
        requireValid(isDevice || isMaster, '本地服务令牌无效', 401, 'TOKEN');
        if (isDevice) {
          requireValid(isCompanionAllowedRoute(req.method, route), '该设备无权访问此接口', 403, 'FORBIDDEN');
        }
        return androidBundle.handle(req, res, endpoint);
      }

      if ((get && endpoint === '/companion/capabilities') || (req.method === 'POST' &&
          ['/companion/ai/chat', '/companion/asr/transcribe', '/companion/pronunciation/score'].includes(endpoint))) {
        requireValid(isDevice, '需要已配对的设备令牌', 401, 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        requireValid(companion.isEnabled(), '电脑端尚未开启局域网伴侣', 403, 'COMPANION_DISABLED');
        if (get) return json({ ok: true, ...await chat.capabilities(),
          ...companionReadiness(root, androidBundle.resolveBundleRoot()) });
        if (endpoint === '/companion/ai/chat') {
          requireValid(mimeBase(req.headers['content-type']) === 'application/json', '请使用 JSON 发送对话', 415, 'INPUT');
          const input = await body(req, 1024 * 1024);
          const current = companion.authenticateDevice(req.headers.authorization, deviceAuth.device.deviceId);
          requireValid(current?.valid && companion.isEnabled(), '设备连接已失效，请重新配对', 401, 'TOKEN_REVOKED');
          return await chat.complete(input, res, json, current.device.deviceId);
        }
        return await audio.handle(req, res, params, json, endpoint === '/companion/pronunciation/score');
      }

      // Mobile-delegated desktop tasks: paired devices submit and read only their own tasks.
      if (req.method === 'POST' && endpoint === '/companion/tasks') {
        requireValid(isDevice, '需要已配对的设备令牌', 401, 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        requireValid(companion.isEnabled(), '电脑端尚未开启局域网伴侣', 403, 'COMPANION_DISABLED');
        const current = companion.authenticateDevice(req.headers.authorization, deviceAuth?.device?.deviceId);
        requireValid(current?.valid && companion.isEnabled(), '设备连接已失效，请重新配对', 401, 'TOKEN_REVOKED');
        const input = await body(req, 1024 * 1024);
        return json(tasks.create(current.device.deviceId, input));
      }
      const deviceTaskMatch = endpoint.match(/^\/companion\/tasks\/([^/]+)(\/cancel)?$/);
      if (deviceTaskMatch && (get || req.method === 'POST')) {
        requireValid(isDevice, '需要已配对的设备令牌', 401, 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        requireValid(companion.isEnabled(), '电脑端尚未开启局域网伴侣', 403, 'COMPANION_DISABLED');
        const current = companion.authenticateDevice(req.headers.authorization, deviceAuth?.device?.deviceId);
        requireValid(current?.valid && companion.isEnabled(), '设备连接已失效，请重新配对', 401, 'TOKEN_REVOKED');
        const taskId = decodeURIComponent(deviceTaskMatch[1]);
        if (get && !deviceTaskMatch[2]) {
          const task = tasks.get(taskId, current.device.deviceId);
          requireValid(task, '找不到该委托任务', 404, 'NOT_FOUND');
          return json(task);
        }
        if (req.method === 'POST' && deviceTaskMatch[2] === '/cancel') {
          return json(tasks.cancel(taskId, current.device.deviceId));
        }
      }

      // Paired devices report the outcome of their latest lightweight sync round.
      if (req.method === 'POST' && endpoint === '/companion/sync/report') {
        requireValid(isDevice, '需要已配对的设备令牌', 401, 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        requireValid(companion.isEnabled(), '电脑端尚未开启局域网伴侣', 403, 'COMPANION_DISABLED');
        const current = companion.authenticateDevice(req.headers.authorization, deviceAuth?.device?.deviceId);
        requireValid(current?.valid && companion.isEnabled(), '设备连接已失效，请重新配对', 401, 'TOKEN_REVOKED');
        const input = await body(req, 64 * 1024);
        const num = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
        store.touchPairedDevice(current.device.deviceId, {
          kind: 'report',
          report: {
            pushedRows: num(input?.pushedRows),
            pulledRows: num(input?.pulledRows),
            conflicts: num(input?.conflicts),
            durationMs: num(input?.durationMs)
          }
        });
        return json({ ok: true });
      }

      // Desktop-side task queue management (master token on loopback only).
      if (get && endpoint === '/companion/tasks') {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        const status = params.get('status') ?? undefined;
        return json({ tasks: tasks.list({ status, limit: integer(params.get('limit'), 50, 100) }) });
      }
      const masterTaskMatch = endpoint.match(/^\/companion\/tasks\/([^/]+)\/(claim|update)$/);
      if (masterTaskMatch && req.method === 'POST') {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const taskId = decodeURIComponent(masterTaskMatch[1]);
        if (masterTaskMatch[2] === 'claim') return json(tasks.claim(taskId));
        return json(tasks.update(taskId, await body(req, 1024 * 1024)));
      }

      // Companion ping & selective-sync catalog for paired Android devices
      if (get && endpoint === '/companion/ping') {
        requireValid(isDevice || isMaster, '本地服务令牌无效', 401, 'TOKEN');
        const gatewayOnline = await chat.probeGatewayOnline();
        return json({
          ok: true,
          serverId: companion.ensureServerId(),
          serverName: companion.serverName(),
          serverNow: Date.now(),
          dataEpoch: store.dataEpoch(),
          gatewayOnline,
          p2p: p2p.clientConfig(lanPort ?? listenerPort),
          ...(lanPort ? { endpoints: discoverEndpoints(lanPort) } : {})
        });
      }
      if (get && endpoint === '/companion/catalog') {
        requireValid(isDevice || isMaster, '本地服务令牌无效', 401, 'TOKEN');
        return json(companion.buildAndroidCatalog());
      }
      if (req.method === 'POST' && endpoint === '/companion/pull-selected') {
        requireValid(isDevice || isMaster, '本地服务令牌无效', 401, 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const payload = await body(req);
        return json(companion.pullSelectedArticles(payload?.articleIds ?? []));
      }

      // Desktop-only companion management endpoints (master token on loopback ONLY)
      if (endpoint === '/companion/status' && get) {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        const activePort = lanPort ?? (companionPort !== undefined ? integer(companionPort, 0, 65535) : Math.min(65535, server.address().port + 1));
        return json({
          enabled: companion.isEnabled(),
          port: lanPort,
          serverId: companion.ensureServerId(),
          serverName: companion.serverName(),
          endpoints: companion.isEnabled() && lanPort ? discoverEndpoints(lanPort) : discoverEndpoints(activePort),
          devices: companion.listDevices(),
          p2p: p2p.status(activePort)
        });
      }
      if (endpoint === '/companion/toggle' && req.method === 'POST') {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const payload = await body(req);
        const enable = Boolean(payload?.enabled);
        companion.setEnabled(enable);
        if (!enable) chat.clear();
        if (enable) await openLanListener();
        else await closeLanListener();
        const activePort = lanPort ?? (companionPort !== undefined ? integer(companionPort, 0, 65535) : Math.min(65535, server.address().port + 1));
        return json({
          enabled: companion.isEnabled(),
          port: lanPort,
          serverId: companion.ensureServerId(),
          serverName: companion.serverName(),
          endpoints: lanPort ? discoverEndpoints(lanPort) : [],
          devices: companion.listDevices(),
          p2p: p2p.status(activePort)
        });
      }
      if (endpoint === '/companion/p2p/toggle' && req.method === 'POST') {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const payload = await body(req);
        if (Array.isArray(payload?.peers)) {
          p2p.setPeers(payload.peers);
        }
        if (typeof payload?.enabled === 'boolean') {
          p2p.setEnabled(payload.enabled);
        }
        const activePort = lanPort ?? (companionPort !== undefined ? integer(companionPort, 0, 65535) : Math.min(65535, server.address().port + 1));
        if (companion.isEnabled() && lanPort) {
          if (p2p.isEnabled()) await p2p.restart(lanPort);
          else await p2p.stop();
        } else if (!p2p.isEnabled()) {
          await p2p.stop();
        }
        return json({
          enabled: companion.isEnabled(),
          port: lanPort,
          serverId: companion.ensureServerId(),
          serverName: companion.serverName(),
          endpoints: lanPort ? discoverEndpoints(lanPort) : discoverEndpoints(activePort),
          devices: companion.listDevices(),
          p2p: p2p.status(activePort)
        });
      }
      if (endpoint === '/companion/pair/start' && req.method === 'POST') {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        if (!companion.isEnabled()) {
          companion.setEnabled(true);
        }
        const activePort = await openLanListener();
        return json(companion.startPairing(activePort));
      }
      if (endpoint === '/companion/devices' && get) {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        return json({ devices: companion.listDevices() });
      }
      if (endpoint === '/companion/pair/requests' && get) {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        return json({ requests: companion.listPairingRequests() });
      }
      const pairRequestAction = endpoint.match(/^\/companion\/pair\/requests\/([a-f0-9]{24})\/(approve|reject)$/);
      if (pairRequestAction && req.method === 'POST') {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        return json(pairRequestAction[2] === 'approve'
          ? companion.approvePairingRequest(pairRequestAction[1])
          : companion.rejectPairingRequest(pairRequestAction[1]));
      }
      const revokeMatch = endpoint.match(/^\/companion\/devices\/([^/]+)$/);
      if (revokeMatch && req.method === 'DELETE') {
        requireValid(isMaster, '需要电脑端主令牌', isDevice ? 403 : 401, isDevice ? 'FORBIDDEN' : 'TOKEN');
        requireValid(allowedOrigin, '请求来源无效', 403, 'ORIGIN');
        const id = decodeURIComponent(revokeMatch[1]);
        const revoked = companion.revokeDevice(id);
        if (revoked) chat.disconnect(id);
        return json({ revoked });
      }

      requireValid(isMaster || isDevice, '本地服务令牌无效', 401, 'TOKEN');

      const sha = endpoint.match(/^\/objects\/([a-f0-9]{64})$/)?.[1];
      const table = endpoint.match(/^\/tables\/([a-zA-Z]\w{0,63})(?:\/([^/]+))?$/);
      const isChanges = get && endpoint === '/changes';

      // Strict route isolation for paired Android devices
      if (isDevice) {
        const deviceAllowed =
          isChanges ||
          (get && endpoint === '/sync/state') ||
          Boolean(sha && (get || req.method === 'PUT')) ||
          Boolean(table && ANDROID_SYNC_TABLES.has(table[1]) && (get || ANDROID_RW_TABLES.has(table[1])));
        requireValid(deviceAllowed, '该设备无权访问此接口', 403, 'FORBIDDEN');
      }

      if (!get) {
        requireValid(allowedOrigin,'请求来源无效',403,'ORIGIN');
        if (sha && req.method === 'PUT') return json(await putObject(store,sha,params.get('kind') ?? 'documents',
          params.get('mime') ?? 'application/octet-stream',req));
        if (req.method === 'POST' && endpoint === '/ai-forward') return await forwardAi(req,res,listenerPort,chat);
        if (req.method === 'POST' && endpoint === '/ice-deps/install') {
          requireValid(Number(req.headers['content-length'] ?? 0) <= 4096,'请求体过大',413,'TOO_LARGE');
          const payload = await body(req);
          try {
            return json(await installDependency({ root, manager: payload?.manager, package: payload?.package }));
          } catch (error) {
            requireValid(false, error.message?.startsWith('依赖') || error.message?.includes('未找到') ? error.message : '依赖安装失败', error.status ?? 500, error.apiCode ?? 'DEPENDENCY');
          }
        }
        if (req.method === 'POST' && endpoint === '/file-tools/pdf') {
          requireValid(Number(req.headers['content-length'] ?? 0) <= 16 * 1024 * 1024, '打印内容过大', 413, 'TOO_LARGE');
          const payload = await body(req);
          const result = await renderPdf({ root, html: payload?.html, title: payload?.title });
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Length', result.bytes.length);
          res.setHeader('X-LO-PDF-Engine', result.engine);
          return res.end(result.bytes);
        }
        if (req.method === 'POST' && endpoint.startsWith('/file-tools/')) {
          const op = endpoint.slice('/file-tools/'.length);
          const handler = workspaceOps[op];
          if (handler) {
            requireValid(Number(req.headers['content-length'] ?? 0) <= 36 * 1024 * 1024, '文件请求体过大', 413, 'TOO_LARGE');
            const payload = await body(req);
            return json(await handler({ ...(payload && typeof payload === 'object' ? payload : {}), root }));
          }
        }
        if (req.method === 'POST' && endpoint === '/web-import') {
          const payload = await body(req);
          const result = await fetchWebResource(payload?.url, { strict: payload?.strict === true });
          if (result.kind === 'file') {
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('X-LO-Web-URL', encodeURIComponent(result.url));
            res.setHeader('X-LO-File-Name', encodeURIComponent(result.fileName));
            res.setHeader('X-LO-Source-Type', result.contentType);
            res.setHeader('Content-Length', result.data.length);
            return res.end(result.data);
          }
          return json({ url: result.url, html: result.html });
        }
        requireValid(Number(req.headers['content-length'] ?? 0) <= maxBody,'请求体不能超过 64 MB',413,'TOO_LARGE');
      }
      if (req.method === 'POST' && endpoint === '/tts/kokoro') return await kokoro.handle(req,res,body,json);
      if (req.method === 'POST' && endpoint === '/asr/sensevoice/warm') return await sensevoice.handleWarm(req,res,json);
      if (req.method === 'POST' && endpoint === '/asr/sensevoice/transcribe') return await sensevoice.handleTranscribe(req,res,params,json);
      if (req.method === 'DELETE' && endpoint === '/models/asr-sensevoice') sensevoice.close();
      if (req.method === 'DELETE' && endpoint === '/models/tts-natural') kokoro.close();
      if (endpoint === '/models' || endpoint.startsWith('/models/')) return await models(req,res,endpoint,body,json);
      if (req.method === 'POST' && endpoint === '/vectors') return json(vectors(root,await body(req)));
      if (get && endpoint === '/counts') return json(store.counts());
      if (get && endpoint === '/sync/state') {
        const scopeAndroid = isDevice || params.get('scope') === 'android';
        const revisions = store.revisions();
        const tables = {};
        for (const [k, v] of Object.entries(revisions)) {
          if (!scopeAndroid || ANDROID_SYNC_TABLES.has(k)) tables[k] = v;
        }
        const counts = store.counts();
        const visibleCounts = scopeAndroid
          ? Object.fromEntries(Object.entries(counts).filter(([k]) => ANDROID_SYNC_TABLES.has(k)))
          : counts;
        if (isDevice) store.touchPairedDevice(deviceAuth.device.deviceId, { kind: 'pull' });
        return json({
          serverId: companion.ensureServerId(),
          epoch: store.dataEpoch(),
          revision: store.revision(),
          generatedAt: Date.now(),
          tables,
          counts: visibleCounts
        });
      }
      if (isChanges) {
        const revisions = store.revisions();
        if (isDevice) store.touchPairedDevice(deviceAuth.device.deviceId, { kind: 'pull' });
        if (isDevice || params.get('scope') === 'android') {
          const filtered = {};
          for (const [k, v] of Object.entries(revisions)) {
            if (ANDROID_SYNC_TABLES.has(k)) filtered[k] = v;
          }
          return json(filtered);
        }
        return json(revisions);
      }
      const limit = () => Math.max(1,integer(params.get('limit'),200,2000));
      if (table) {
        const [,tbl,id] = table;
        const scope = isDevice || params.get('scope') === 'android' ? 'android' : undefined;
        if (!id && get) {
          const page = store.page(tbl,integer(params.get('since'),0),limit(),{ scope });
          if (isDevice) store.touchPairedDevice(deviceAuth.device.deviceId, { kind: 'pull', rows: page.rows.length });
          return json(page);
        }
        if (!id && req.method === 'PUT') {
          const payload = await body(req);
          const rows = payload?.rows;
          if (isDevice && tbl === 'metadata') {
            requireValid(Array.isArray(rows), '需要记录数组');
            for (const item of rows) {
              const rec = item?.record !== undefined ? item.record : item;
              requireValid(isSyncableMetadataKey(rec?.key), '该设备无权修改此本机元数据键', 403, 'FORBIDDEN');
            }
          }
          const result = store.upsert(tbl, rows);
          if (isDevice) store.touchPairedDevice(deviceAuth.device.deviceId, { kind: 'push', rows: result.written });
          return json(result);
        }
        if (id && req.method === 'DELETE') {
          const decodedId = decodeURIComponent(id);
          if (isDevice && tbl === 'metadata') {
            requireValid(isSyncableMetadataKey(decodedId), '该设备无权删除此本机元数据键', 403, 'FORBIDDEN');
          }
          const status = store.transaction(() => store.writeStatus(tbl, decodedId, null, integer(params.get('changedAt'), Date.now())));
          const deleted = status === 'written';
          if (isDevice && deleted) store.touchPairedDevice(deviceAuth.device.deviceId, { kind: 'push', rows: 1 });
          return json({ deleted, stale: status === 'stale', unchanged: status === 'unchanged' });
        }
      }
      if (sha && get) {
        const obj = store.db.prepare('SELECT * FROM blobs WHERE sha256=?').get(sha);
        if (!obj) missing();
        const file = inside(root,obj.path);
        if (!fs.existsSync(file)) missing();
        const totalSize = fs.statSync(file).size;
        res.setHeader('Content-Type',obj.mime);
        res.setHeader('Content-Disposition','attachment');
        res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
        res.setHeader('Cache-Control','private, max-age=31536000, immutable');
        res.setHeader('Accept-Ranges','bytes');
        res.setHeader('Vary','Authorization');
        const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
        const rangeMatch = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
        if (rangeMatch) {
          const start = Number(rangeMatch[1]);
          const end = rangeMatch[2] ? Math.min(totalSize - 1, Number(rangeMatch[2])) : totalSize - 1;
          if (!Number.isSafeInteger(start) || start >= totalSize || end < start) {
            res.statusCode = 416;
            res.setHeader('Content-Range', `bytes */${totalSize}`);
            return res.end();
          }
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
          res.setHeader('Content-Length', String(end - start + 1));
          return fs.createReadStream(file, { start, end }).on('error',() => res.destroy()).pipe(res);
        }
        res.setHeader('Content-Length', String(totalSize));
        return fs.createReadStream(file).on('error',() => res.destroy()).pipe(res);
      }
      if (get && endpoint === '/search') return json(store.search(params.get('q') ?? '',params.get('tbl'),limit()));
      if (get && endpoint === '/knowledge/files') return json(listFiles(root));
      if (get && endpoint === '/file-tools') return json(fileToolsInfo);
      if (req.method === 'POST' && endpoint === '/backup') return json(backup(store,new Date(),true));
      if (req.method === 'POST' && endpoint === '/migration') {
        store.setMeta('migratedAt',Date.now());
        return json({ migratedAt:Number(store.meta('migratedAt')) });
      }
      missing();
    } catch (error) {
      res.statusCode = error.status ?? (error instanceof URIError ? 400 : 500);
      json({ error:{ code:error.apiCode ?? 'SERVICE', message:error.apiCode ? error.message : '本地数据服务处理请求失败' } });
    }
  }

  const server = http.createServer((req, res) => handleRequest(req, res, { isLanSocket: false }));
  try {
    await new Promise((resolve,reject) => {
      server.once('error',reject);
      server.listen(integer(port,5181,65535),'127.0.0.1',resolve);
    });
    if (companion.isEnabled()) {
      await openLanListener().catch(err => console.error('局域网伴侣端口启动失败', err.message));
    }
    backup(store);
    collectObjects(store);
    scanNotes(store,true);
  } catch (error) { server.close(); await closeLanListener(); store.db.close(); throw error; }
  const timer = setInterval(() => {
    try { scanNotes(store); collectObjects(store); }
    catch (error) { console.error('本地数据维护失败',error.message); }
  },30000);
  return {
    port: server.address().port,
    get companionPort() { return lanPort; },
    store,
    companion,
    async close() {
      clearInterval(timer);
      chat.clear();
      kokoro.close();
      sensevoice.close();
      await closeLanListener();
      await new Promise(resolve => server.close(resolve));
      store.db.close();
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {values} = parseArgs({options:{data:{type:'string'},port:{type:'string'},app:{type:'string'}}});
  const configPath = process.env.APPDATA && path.join(process.env.APPDATA,'LearningOS','config.json');
  const config = configPath && fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath,'utf8').replace(/^\uFEFF/,'')) : {};
  const service = await startService({ data:values.data ?? config.dataDir ??
    path.join(process.env.USERPROFILE ?? os.homedir(),'Documents','LearningOS-Data'),
    port:values.port ?? config.port ?? 5181, app:values.app });
  console.log('本地数据服务已启动 http://127.0.0.1:' + service.port);
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => service.close());
}

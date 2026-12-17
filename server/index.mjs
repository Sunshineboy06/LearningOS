import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { modelRoutes, vectors } from './models.mjs';
import { Store } from './store.mjs';
import { listFiles, scanNotes } from './knowledge.mjs';
import { setup, inside, requireValid, putObject, collectObjects, backup, hash } from './files.mjs';

const maxBody = 64 * 1024 * 1024;
function integer(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value ?? fallback);
  requireValid(Number.isSafeInteger(n) && n >= 0 && n <= max,'数字参数无效');
  return n;
}
async function body(req, binary = false) {
  const chunks = [];
  let size = 0;
  requireValid(Number(req.headers['content-length'] ?? 0) <= maxBody,'请求体不能超过 64 MB',413,'TOO_LARGE');
  for await (const part of req) {
    size += part.length;
    requireValid(size <= maxBody,'请求体不能超过 64 MB',413,'TOO_LARGE');
    chunks.push(part);
  }
  const bytes = Buffer.concat(chunks);
  if (binary) return bytes;
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { requireValid(false,'无法解析 JSON'); }
}
const mime = { '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.json':'application/json', '.woff2':'font/woff2','.woff':'font/woff', '.ico':'image/x-icon',
  '.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json',
  '.webp':'image/webp','.jpg':'image/jpeg','.wasm':'application/wasm','.txt':'text/plain' };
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
const AI_RESPONSE_HEADERS = ['content-type', 'content-encoding', 'retry-after'];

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
function forwardAi(req, res, serverPort) {
  const rawTarget = String(req.headers['x-ai-target'] ?? '').trim();
  let target;
  try { target = new URL(rawTarget); } catch { requireValid(false,'AI 接口地址无效'); }
  requireValid((target.protocol === 'http:' || target.protocol === 'https:') &&
    !target.username && !target.password && !target.hash &&
    target.pathname.endsWith('/chat/completions'), 'AI 接口地址无效');
  if (['127.0.0.1','localhost','[::1]'].includes(target.hostname)) {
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
  const fail = (status, code, message) => {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) { res.destroy(); return; }
    res.statusCode = status;
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.end(JSON.stringify({ error:{ code, message } }));
  };
  const upstream = send({
    protocol:target.protocol,
    hostname:target.hostname.replace(/^\[|\]$/g,''),
    port:target.port || (target.protocol === 'https:' ? 443 : 80),
    path:target.pathname + target.search,
    method:'POST',
    headers
  }, incoming => {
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
  res.once('close', cancel);
  upstream.on('error', () => fail(502,'AI_OFFLINE','无法连接 AI 服务，请检查接口地址与网络'));
  req.pipe(upstream);
}

export async function startService({ data, port = 5181, app, gatewayPort = process.env.LO_GATEWAY_PORT }) {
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
  const models = modelRoutes(root);
  const server = http.createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    const json = value => {
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.end(JSON.stringify(value));
    };
    try {
      const host = req.headers.host;
      const port = server.address().port;
      requireValid(host === '127.0.0.1:' + port || host === 'localhost:' + port,'主机地址无效',403,'HOST');
      const origin = req.headers.origin;
      const sameOrigin = 'http://' + host;
      const tauriOrigin = typeof origin === 'string' && TAURI_ORIGINS.has(origin) ? origin : null;
      const allowedOrigin = origin === sameOrigin || !!tauriOrigin;
      if (tauriOrigin) {
        res.setHeader('Access-Control-Allow-Origin', tauriOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers',
          'Authorization, Content-Type, Accept, X-LO-Gateway, X-AI-Target, X-AI-Authorization');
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
      if (route.startsWith('/gw/') && gatewayPort) {
        const target = integer(gatewayPort,0,65535);
        requireValid(target && target !== port,'网关端口配置无效');
        requireValid(((get && !origin) || allowedOrigin) &&
          (get || req.method === 'POST') && !req.headers['transfer-encoding'],'请求来源无效',403,'ORIGIN');
        return forwardGateway(req,res,route,target,() => {
          if (res.headersSent || res.destroyed) return;
          res.statusCode = 503;
          json({error:{code:'NO_GATEWAY',message:'需要启动 Learning OS 客户端'}});
        });
      }
      if (!route.startsWith('/api/v1/')) {
        if (!get || route.startsWith('/api/')) missing();
        return serve(decodeURIComponent(route),res);
      }
      const auth = req.headers.authorization === 'Bearer ' + token;
      const endpoint = route.slice(7);
      if (get && endpoint === '/health') return json({ ok:true, version:'1.0.0', schema:1,
        dataDir:auth ? root : null, ...(auth ? { migratedAt:Number(store.meta('migratedAt')) || undefined } : {}) });
      requireValid(auth,'本地服务令牌无效',401,'TOKEN');
      if (!get) {
        requireValid(allowedOrigin,'请求来源无效',403,'ORIGIN');
        if (req.method === 'POST' && endpoint === '/ai-forward') return forwardAi(req,res,port);
        requireValid(Number(req.headers['content-length'] ?? 0) <= maxBody,'请求体不能超过 64 MB',413,'TOO_LARGE');
      }
      if (endpoint === '/models' || endpoint.startsWith('/models/')) return await models(req,res,endpoint,body,json);
      if (req.method === 'POST' && endpoint === '/vectors') return json(vectors(root,await body(req)));
      if (get && endpoint === '/counts') return json(store.counts());
      if (get && endpoint === '/changes') return json(store.revisions());
      const table = endpoint.match(/^\/tables\/([a-zA-Z]\w{0,63})(?:\/([^/]+))?$/);
      const limit = () => Math.max(1,integer(params.get('limit'),200,2000));
      if (table) {
        const [,tbl,id] = table;
        if (!id && get) return json(store.page(tbl,integer(params.get('since'),0),limit()));
        if (!id && req.method === 'PUT') return json(store.upsert(tbl,(await body(req))?.rows));
        if (id && req.method === 'DELETE') {
          const deleted = store.transaction(() => store.write(tbl,decodeURIComponent(id),null,integer(params.get('changedAt'),Date.now())));
          return json({ deleted });
        }
      }
      const sha = endpoint.match(/^\/objects\/([a-f0-9]{64})$/)?.[1];
      if (sha && req.method === 'PUT') return json(putObject(store,sha,params.get('kind') ?? 'documents',
        params.get('mime') ?? 'application/octet-stream',await body(req,true)));
      if (sha && get) {
        const obj = store.db.prepare('SELECT * FROM blobs WHERE sha256=?').get(sha);
        if (!obj) missing();
        const file = inside(root,obj.path);
        if (!fs.existsSync(file)) missing();
        res.setHeader('Content-Type',obj.mime);
        res.setHeader('Content-Disposition','attachment');
        res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
        res.setHeader('Cache-Control','private, max-age=31536000, immutable');
        res.setHeader('Vary','Authorization');
        return fs.createReadStream(file).on('error',() => res.destroy()).pipe(res);
      }
      if (get && endpoint === '/search') return json(store.search(params.get('q') ?? '',params.get('tbl'),limit()));
      if (get && endpoint === '/knowledge/files') return json(listFiles(root));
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
  });
  try {
    await new Promise((resolve,reject) => {
      server.once('error',reject);
      server.listen(integer(port,5181,65535),'127.0.0.1',resolve);
    });
    backup(store);
    collectObjects(store);
    scanNotes(store,true);
  } catch (error) { server.close(); store.db.close(); throw error; }
  const timer = setInterval(() => {
    try { scanNotes(store); collectObjects(store); }
    catch (error) { console.error('本地数据维护失败',error.message); }
  },30000);
  return { port:server.address().port, store, async close() {
    clearInterval(timer);
    await new Promise(resolve => server.close(resolve));
    store.db.close();
  } };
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

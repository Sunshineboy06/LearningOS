// D2 production-preview verification for the versioned offline dictionary.
// Runs against a temp copy of the production build, fresh Chromium profile and CDP; never touches user data.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '../../../..');
const EVIDENCE = path.resolve(__dirname, '..');
const TEMP = path.join(os.tmpdir(), 'lo-accept-234-r3-d2-c', 'd2');
const PREVIEW_ROOT = path.join(TEMP, 'preview-root');
const PROFILE = path.join(TEMP, 'profile-d2');
const PORT = 5551;
const CDP_PORT = 5582;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const CHROME = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const checks = [];
const errors = [];
function check(name, pass, detail = '') {
  const row = { name, pass: Boolean(pass), detail: String(detail) };
  checks.push(row);
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${name} :: ${row.detail}`);
  return row;
}
function sha256(buf) { return createHash('sha256').update(buf).digest('hex'); }
function copyDir(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}
function replaceDict(sourceDir, { corrupt = false } = {}) {
  const target = path.join(PREVIEW_ROOT, 'dict');
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(sourceDir, target, { recursive: true });
  if (corrupt) fs.writeFileSync(path.join(target, 'ext', 'z.json'), '{"corrupt":true}\n');
}
function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (val) => { socket.destroy(); resolve(val); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(800, () => done(false));
  });
}
async function waitPort(port, wantOpen, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await portOpen(port) === wantOpen) return true;
    await sleep(120);
  }
  return false;
}
function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    killer.once('exit', () => resolve());
    killer.once('error', () => resolve());
  });
}

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString());
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result);
      } else {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    const arr = this.listeners.get(method) ?? [];
    arr.push(fn);
    this.listeners.set(method, arr);
  }
  waitEvent(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`event timeout ${method}`)), timeout);
      const fn = (params) => {
        clearTimeout(timer);
        const arr = this.listeners.get(method) ?? [];
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
        resolve(params);
      };
      this.on(method, fn);
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch {} }
}

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

async function pageEval(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'eval error');
  return res.result?.value;
}
async function waitEval(cdp, fnExpr, { timeout = 20000, interval = 200, label = '' } = {}) {
  const started = Date.now();
  let lastErr = '';
  while (Date.now() - started < timeout) {
    try {
      const value = await pageEval(cdp, fnExpr);
      if (value) return value;
    } catch (error) { lastErr = String(error.message || error); }
    await sleep(interval);
  }
  throw new Error(`wait timeout ${label}: ${lastErr}`);
}
async function waitApp(cdp) {
  await waitEval(cdp, `(() => { const t = document.body.innerText || ''; return t.length > 0 && !t.includes('正在加载页面') && Boolean(document.querySelector('main')); })()`, { timeout: 20000, label: 'app ready' });
  await waitEval(cdp, `Boolean(document.querySelector('input[aria-label="搜索词库"]'))`, { timeout: 20000, label: 'dictionary browser' });
}
async function setSearch(cdp, text) {
  const ok = await pageEval(cdp, `(() => {
    const el = document.querySelector('input[aria-label="搜索词库"]');
    if (!el) return false;
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error('search input missing');
  await sleep(500);
}
async function resetTag(cdp) {
  await pageEval(cdp, `(() => {
    const el = document.querySelector('select[aria-label="考试标签"]');
    if (!el) return false;
    el.value = '';
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
}
async function waitRow(cdp, word, timeout = 15000) {
  await waitEval(cdp, `(() => [...document.querySelectorAll('.row-toggle')].some((el) => (el.innerText || '').toLowerCase().includes(${JSON.stringify(word.toLowerCase())})))()`, { timeout, label: `row ${word}` });
}
async function clickRow(cdp, word) {
  const res = await pageEval(cdp, `(() => {
    const el = [...document.querySelectorAll('.row-toggle')].find((x) => (x.innerText || '').toLowerCase().includes(${JSON.stringify(word.toLowerCase())}));
    if (!el) return { ok: false };
    el.click();
    return { ok: true };
  })()`);
  if (!res?.ok) throw new Error(`row not found: ${word}`);
  await sleep(300);
}
async function detailText(cdp) {
  return pageEval(cdp, `(() => { const el = document.querySelector('.row.open .detail'); return el ? el.innerText : ''; })()`);
}
async function cacheInfo(cdp) {
  return pageEval(cdp, `(async () => {
    const base = document.baseURI;
    const key = (p) => new URL(p, base).href;
    const names = await caches.keys();
    const pointerRes = await caches.match(key('dict/.active'), { cacheName: 'lo-dict', ignoreSearch: true, ignoreVary: true });
    const pointer = pointerRes ? await pointerRes.text() : null;
    if (!pointer) return { pointer: null, names };
    const cache = await caches.open(pointer);
    const reqs = await cache.keys();
    const paths = reqs.map((req) => new URL(req.url).pathname);
    const text = async (p) => { const res = await cache.match(key(p), { ignoreSearch: true, ignoreVary: true }); return res ? await res.text() : null; };
    const digest = async (s) => { if (s === null) return null; const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join(''); };
    const metaText = await text('dict/meta.json');
    const extText = await text('dict/ext/meta.json');
    const rankedText = await text('dict/ranked.txt');
    const version = await text('dict/.version');
    const aText = await text('dict/a.json');
    const extAText = await text('dict/ext/a.json');
    let meta = null; let extMeta = null;
    try { meta = JSON.parse(metaText); } catch {}
    try { extMeta = JSON.parse(extText); } catch {}
    const letters = [...'abcdefghijklmnopqrstuvwxyz'];
    return {
      pointer, names, version,
      baseMetaHash: await digest(metaText),
      extMetaHash: await digest(extText),
      rankedHash: await digest(rankedText),
      rankedBytes: rankedText ? rankedText.length : 0,
      rankedHeader: rankedText ? rankedText.split(/\\r?\\n/)[0] : null,
      baseShardAHash: await digest(aText),
      extShardAHash: await digest(extAText),
      baseShardCount: letters.filter((ch) => paths.includes('/dict/' + ch + '.json')).length,
      extShardCount: letters.filter((ch) => paths.includes('/dict/ext/' + ch + '.json')).length,
      hasRanked: paths.includes('/dict/ranked.txt'),
      hasBaseMeta: paths.includes('/dict/meta.json'),
      hasExtMeta: paths.includes('/dict/ext/meta.json'),
      extVersion: extMeta?.version ?? null,
      extEntryCount: extMeta?.entryCount ?? null,
      baseBuildDate: meta?.buildDate ?? null,
      baseEntryCount: meta?.entryCount ?? null,
      baseExpectedAHash: meta?.shardHashes?.['a.json'] ?? null,
      extExpectedAHash: extMeta?.shardHashes?.a ?? extMeta?.shardHashes?.['a.json'] ?? null,
      dictionaryCaches: names.filter((name) => name.startsWith('lo-dict-') && name !== 'lo-dict-ext-v1'),
      shellCaches: names.filter((name) => name.startsWith('lo-shell-'))
    };
  })()`);
}
async function waitCache(cdp, predicate, label, timeout = 25000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeout) {
    last = await cacheInfo(cdp);
    if (predicate(last)) return last;
    await sleep(250);
  }
  throw new Error(`cache wait timeout ${label}: ${JSON.stringify(last)}`);
}
async function requestRefresh(cdp) {
  return pageEval(cdp, `(async () => {
    const worker = navigator.serviceWorker.controller;
    if (!worker) return { error: 'no controller' };
    const channel = new MessageChannel();
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, timeout: true }), 20000);
      channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
      worker.postMessage({ type: 'refresh-dictionary' }, [channel.port2]);
    });
  })()`);
}

let preview = null;
let previewLogFd = null;
async function startPreview(tag) {
  if (preview) await stopPreview();
  previewLogFd = fs.openSync(path.join(TEMP, `preview-${tag}.log`), 'a');
  preview = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', 'preview', '--outDir', PREVIEW_ROOT,
    '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'
  ], {
    cwd: REPO,
    env: { ...process.env, LO_DATA_PORT: '5588', LO_GATEWAY_PORT: '5589' },
    stdio: ['ignore', previewLogFd, previewLogFd],
    windowsHide: true
  });
  const open = await waitPort(PORT, true, 20000);
  if (!open) {
    await stopPreview();
    throw new Error('preview server did not listen');
  }
}
async function stopPreview() {
  if (!preview) return;
  const pid = preview.pid;
  await killTree(pid);
  preview = null;
  if (previewLogFd !== null) { try { fs.closeSync(previewLogFd); } catch {} previewLogFd = null; }
  const closed = await waitPort(PORT, false, 10000);
  if (!closed) throw new Error('preview server port did not close');
}

async function main() {
  fs.mkdirSync(TEMP, { recursive: true });
  fs.mkdirSync(EVIDENCE, { recursive: true });
  if (!fs.existsSync(CHROME)) throw new Error(`Chromium missing: ${CHROME}`);
  const BUILD_DIR = process.env.LO_BUILD_DIR || path.join(os.tmpdir(), 'lo-dict-c-build');
  if (!fs.existsSync(BUILD_DIR)) throw new Error(`build dir missing: ${BUILD_DIR}; run npm run build -- --outDir <temp dir> first`);
  copyDir(BUILD_DIR, PREVIEW_ROOT);
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  const oldDir = path.join(os.tmpdir(), 'lo-dict-c', 'before-dict');
  if (!fs.existsSync(path.join(oldDir, 'meta.json'))) throw new Error('before-dict snapshot missing');
  const currentDictDir = path.join(REPO, 'public', 'dict');
  const oldExtMeta = JSON.parse(fs.readFileSync(path.join(oldDir, 'ext', 'meta.json'), 'utf8'));
  const newExtMeta = JSON.parse(fs.readFileSync(path.join(currentDictDir, 'ext', 'meta.json'), 'utf8'));
  const newBaseMeta = JSON.parse(fs.readFileSync(path.join(currentDictDir, 'meta.json'), 'utf8'));
  const expectNew = {
    baseMetaHash: sha256(fs.readFileSync(path.join(currentDictDir, 'meta.json'))),
    extMetaHash: sha256(fs.readFileSync(path.join(currentDictDir, 'ext', 'meta.json'))),
    rankedHash: sha256(fs.readFileSync(path.join(currentDictDir, 'ranked.txt')))
  };
  console.log('oldExt', oldExtMeta.version, 'newExt', newExtMeta.version, 'newBase', newBaseMeta.buildDate);

  let browserCdp = null;
  let pageCdp = null;
  let chromePid = null;
  let browserContextId = null;
  const requests = [];
  const consoleErrors = [];
  const pageExceptions = [];
  try {
    replaceDict(oldDir);
    await startPreview('old');

    const chromeLog = fs.openSync(path.join(TEMP, 'chrome.log'), 'a');
    const chrome = spawn(CHROME, [
      '--headless=new', `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
      '--disable-gpu', '--remote-allow-origins=*', 'about:blank'
    ], { stdio: ['ignore', chromeLog, chromeLog], windowsHide: true });
    chromePid = chrome.pid;
    const ready = await waitPort(CDP_PORT, true, 20000);
    if (!ready) throw new Error('Chromium CDP did not listen');
    const version = await json(`http://127.0.0.1:${CDP_PORT}/json/version`);
    browserCdp = new Cdp(version.webSocketDebuggerUrl);
    await browserCdp.connect();
    const ctx = await browserCdp.send('Target.createBrowserContext', { disposeOnDetach: false });
    browserContextId = ctx.browserContextId;
    const { targetId } = await browserCdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const list = await json(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const target = list.find((t) => t.id === targetId);
    if (!target) throw new Error('page target not found');
    pageCdp = new Cdp(target.webSocketDebuggerUrl);
    await pageCdp.connect();
    await pageCdp.send('Page.enable');
    await pageCdp.send('Runtime.enable');
    await pageCdp.send('Log.enable');
    await pageCdp.send('Network.enable');
    await pageCdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    pageCdp.on('Runtime.exceptionThrown', (p) => pageExceptions.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
    pageCdp.on('Log.entryAdded', (p) => { if (p.entry?.level === 'error') consoleErrors.push(p.entry.text); });
    pageCdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push((p.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ')); });
    await pageCdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    pageCdp.on('Network.requestWillBeSent', (p) => { requests.push({ url: p.request.url, type: p.type, phase: currentPhase }); });

    let currentPhase = 'online-old';
    const loaded = pageCdp.waitEvent('Page.loadEventFired', 20000);
    await pageCdp.send('Page.navigate', { url: `${BASE_URL}#/words` });
    await loaded;
    await waitApp(pageCdp);
    await waitEval(pageCdp, `(async () => { const reg = await navigator.serviceWorker.getRegistration(); return Boolean(navigator.serviceWorker.controller && reg?.active?.state === 'activated'); })()`, { timeout: 30000, label: 'sw controller' });
    check('Service Worker 安装并接管页面', true);
    const oldCache = await waitCache(pageCdp, (c) => c.pointer && c.baseShardCount === 26 && c.extShardCount === 26 && c.hasRanked && c.extVersion === oldExtMeta.version && c.version,
      'old dictionary cache');
    check('联网加载后缓存基础 26 分片、扩展 26 分片、ranked.txt 与元数据', oldCache.baseShardCount === 26 && oldCache.extShardCount === 26 && oldCache.hasRanked && oldCache.hasBaseMeta && oldCache.hasExtMeta, JSON.stringify({ base: oldCache.baseShardCount, ext: oldCache.extShardCount, ranked: oldCache.hasRanked }));
    check('基础与扩展分片 A 哈希与各自 meta 一致', oldCache.baseShardAHash === oldCache.baseExpectedAHash && oldCache.extShardAHash === oldCache.extExpectedAHash, JSON.stringify({ base: oldCache.baseShardAHash === oldCache.baseExpectedAHash, ext: oldCache.extShardAHash === oldCache.extExpectedAHash }));
    check('旧版词典元数据已进入版本化缓存', oldCache.extVersion === oldExtMeta.version && oldCache.baseBuildDate === '2026-12-20', JSON.stringify({ extVersion: oldCache.extVersion, baseBuildDate: oldCache.baseBuildDate }));

    await resetTag(pageCdp);
    await setSearch(pageCdp, 'address');
    await waitRow(pageCdp, 'address');
    await clickRow(pageCdp, 'address');
    await waitEval(pageCdp, `(() => { const t = document.querySelector('.row.open .detail')?.innerText || ''; return t.includes('地址') && t.includes('处理，应对') && t.includes('address a problem'); })()`, { timeout: 15000, label: 'online address detail' });
    const onlineText = await detailText(pageCdp);
    check('联网模式搜索并展开 address（基础释义+扩展搭配）', onlineText.includes('地址') && onlineText.includes('处理，应对') && onlineText.includes('address a problem'), onlineText.slice(0, 300));
    await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(EVIDENCE, 'D2-01-online-address.png'), Buffer.from(data, 'base64')));

    // Stop the server completely and cold-reload from the service worker shell.
    currentPhase = 'offline-cold';
    await stopPreview();
    const reloadOffline = pageCdp.waitEvent('Page.loadEventFired', 20000);
    await pageCdp.send('Page.reload', { ignoreCache: true });
    await reloadOffline;
    await waitApp(pageCdp);
    await resetTag(pageCdp);
    await setSearch(pageCdp, 'address');
    await waitRow(pageCdp, 'address');
    await clickRow(pageCdp, 'address');
    await waitEval(pageCdp, `(() => { const t = document.querySelector('.row.open .detail')?.innerText || ''; return t.includes('地址') && t.includes('处理，应对') && t.includes('address a problem'); })()`, { timeout: 15000, label: 'offline address detail' });
    const offlineText = await detailText(pageCdp);
    check('断网冷启动后仍能搜索并展开 address（ranked.txt + 基础/扩展分片）', offlineText.includes('地址') && offlineText.includes('address a problem') && !offlineText.includes('词库加载失败'), offlineText.slice(0, 300));
    check('离线页面无未捕获的词典加载错误提示', !(await pageEval(pageCdp, `document.body.innerText.includes('词库加载失败')`)));
    await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(EVIDENCE, 'D2-02-offline-address.png'), Buffer.from(data, 'base64')));

    // Reopen preview with a broken new generation: base shards + part of ext stage, then z.json hash mismatch.
    currentPhase = 'update-broken';
    replaceDict(currentDictDir, { corrupt: true });
    await startPreview('broken');
    const beforeBroken = await cacheInfo(pageCdp);
    const brokenResult = await requestRefresh(pageCdp);
    await sleep(400);
    const afterBroken = await cacheInfo(pageCdp);
    check('更新中断（扩展分片哈希不符）返回失败', brokenResult?.ok === false, JSON.stringify(brokenResult));
    check('更新中断后旧代际 .active 指针不变', afterBroken.pointer === beforeBroken.pointer && afterBroken.extVersion === oldExtMeta.version, JSON.stringify({ before: beforeBroken.pointer, after: afterBroken.pointer, extVersion: afterBroken.extVersion }));
    check('更新中断后未残留 staged 代际缓存', JSON.stringify(afterBroken.dictionaryCaches) === JSON.stringify(beforeBroken.dictionaryCaches), JSON.stringify({ before: beforeBroken.dictionaryCaches, after: afterBroken.dictionaryCaches }));
    await stopPreview();
    const reloadBroken = pageCdp.waitEvent('Page.loadEventFired', 20000);
    await pageCdp.send('Page.reload', { ignoreCache: true });
    await reloadBroken;
    await waitApp(pageCdp);
    await resetTag(pageCdp);
    await setSearch(pageCdp, 'address');
    await waitRow(pageCdp, 'address');
    await clickRow(pageCdp, 'address');
    await waitEval(pageCdp, `(() => (document.querySelector('.row.open .detail')?.innerText || '').includes('address a problem'))()`, { timeout: 15000, label: 'offline after failed update' });
    check('更新失败后断网冷启动仍读取旧词典 address', true);
    await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(EVIDENCE, 'D2-03-interrupted-old-retained.png'), Buffer.from(data, 'base64')));

    // Now serve the valid new dictionary and retry the update.
    currentPhase = 'update-success';
    replaceDict(currentDictDir);
    await startPreview('new');
    const successResult = await requestRefresh(pageCdp);
    const newCache = await waitCache(pageCdp, (c) => c.pointer && c.pointer !== oldCache.pointer && c.baseShardCount === 26 && c.extShardCount === 26 && c.hasRanked && c.extVersion === newExtMeta.version && c.baseMetaHash === expectNew.baseMetaHash && c.extMetaHash === expectNew.extMetaHash && c.rankedHash === expectNew.rankedHash,
      'new dictionary cache');
    check('更新完成返回成功并切换 .active 指针', successResult?.ok === true && newCache.pointer !== oldCache.pointer, JSON.stringify(successResult));
    check('成功后缓存基础/扩展 meta、ranked 与交付文件哈希一致', newCache.baseMetaHash === expectNew.baseMetaHash && newCache.extMetaHash === expectNew.extMetaHash && newCache.rankedHash === expectNew.rankedHash && newCache.baseShardAHash === newCache.baseExpectedAHash && newCache.extShardAHash === newCache.extExpectedAHash, JSON.stringify({ baseMeta: newCache.baseMetaHash === expectNew.baseMetaHash, extMeta: newCache.extMetaHash === expectNew.extMetaHash, ranked: newCache.rankedHash === expectNew.rankedHash }));
    check('更新成功后旧版代际缓存被清理', !newCache.dictionaryCaches.includes(oldCache.pointer) && newCache.dictionaryCaches.includes(newCache.pointer), JSON.stringify({ old: oldCache.pointer, now: newCache.dictionaryCaches }));
    await stopPreview();
    const reloadNew = pageCdp.waitEvent('Page.loadEventFired', 20000);
    await pageCdp.send('Page.reload', { ignoreCache: true });
    await reloadNew;
    await waitApp(pageCdp);
    await resetTag(pageCdp);
    await setSearch(pageCdp, 'judgment');
    await waitRow(pageCdp, 'judgment');
    await clickRow(pageCdp, 'judgment');
    await waitEval(pageCdp, `(() => { const t = document.querySelector('.row.open .detail')?.innerText || ''; return t.includes('判断，判断力') && t.includes('判决，裁决'); })()`, { timeout: 15000, label: 'new judgment meaning' });
    const newText = await detailText(pageCdp);
    check('升级成功后断网冷启动可见新释义（judgment 判断力）', newText.includes('判断，判断力') && newText.includes('判决，裁决'), newText.slice(0, 240));
    await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(EVIDENCE, 'D2-04-upgraded-offline-judgment.png'), Buffer.from(data, 'base64')));
    await setSearch(pageCdp, 'address');
    await waitRow(pageCdp, 'address');
    await clickRow(pageCdp, 'address');
    await waitEval(pageCdp, `(() => { const t = document.querySelector('.row.open .detail')?.innerText || ''; return t.includes('地址') && t.includes('address a problem'); })()`, { timeout: 15000, label: 'upgraded offline address' });
    check('升级后断网仍能搜索并展开 address（ranked.txt + 新基础/扩展分片）', true);
    const external = requests.filter((r) => r.url && !r.url.startsWith(BASE_URL) && !r.url.startsWith('data:') && !r.url.startsWith('blob:'));
    check('词典离线流程无外域请求', external.length === 0, external.map((r) => r.url).slice(0, 5).join(' | ') || 'same-origin only');
  } catch (error) {
    errors.push(error.stack || String(error));
    if (consoleErrors.length || pageExceptions.length) errors.push(`console=${consoleErrors.slice(0, 5).join(' | ')} exceptions=${pageExceptions.slice(0, 5).join(' | ')}`);
    check('D2 验证脚本异常', false, (error.stack || String(error)) + (consoleErrors.length ? ` | console=${consoleErrors.slice(0, 3).join(' | ')}` : '') + (pageExceptions.length ? ` | exceptions=${pageExceptions.slice(0, 3).join(' | ')}` : ''));
  } finally {
    try { await stopPreview(); } catch {}
    if (pageCdp) pageCdp.close();
    if (browserCdp) {
      try { if (browserContextId) await browserCdp.send('Target.disposeBrowserContext', { browserContextId }); } catch {}
      browserCdp.close();
    }
    if (chromePid) await killTree(chromePid);
    const failed = checks.filter((c) => !c.pass);
    const report = {
      generatedAt: new Date().toISOString(),
      baseUrl: BASE_URL,
      oldExtVersion: oldExtMeta.version,
      newExtVersion: newExtMeta.version,
      newBaseBuildDate: newBaseMeta.buildDate,
      checks,
      failures: failed,
      errors,
      requestsCount: requests.length,
      externalRequests: requests.filter((r) => r.url && !r.url.startsWith(BASE_URL) && !r.url.startsWith('data:') && !r.url.startsWith('blob:')),
      screenshots: checks.map((c) => c.name)
    };
    fs.writeFileSync(path.join(EVIDENCE, 'd2-offline-report.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(`\n=== D2 SUMMARY ${checks.filter((c) => c.pass).length}/${checks.length} ===`);
    process.exit(failed.length || errors.length ? 1 : 0);
  }
}

await main();

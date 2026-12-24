// Independent D2 verification against our freshly built %TEMP%\lo-accept-234\dist-prod.
// Never reuses dist-c or C's %TEMP%\lo-dict-c directory. Uses ports 5703 (preview) and 5704 (CDP).
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const REPO = process.cwd();
const EVIDENCE = path.join(REPO, 'docs/reports/personal-agent-234-acceptance-r5');
const SHOTS = path.join(EVIDENCE, 'screenshots');
const TEMP = path.join(os.tmpdir(), 'lo-accept-234-r5', 'd2-independent');
const DIST_PROD = path.join(os.tmpdir(), 'lo-accept-234-r5-build', 'dist-prod');
const PREVIEW_ROOT = path.join(TEMP, 'preview-root');
const OLD_DICT = path.join(TEMP, 'old-dict');
const PROFILE = path.join(TEMP, 'profile-d2');
const PORT = 5703;
const CDP_PORT = 5704;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const CHROME = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

const checks = [];
const errors = [];
function check(name, pass, detail = '') {
  const row = { name, pass: Boolean(pass), detail: String(detail) };
  checks.push(row);
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${name} :: ${row.detail}`);
}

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

function buildOldDictFixture(currentDictDir, destDir) {
  copyDir(currentDictDir, destDir);
  // Modify j.json judgment entry to an unmistakable old meaning & update meta shardHashes + ext version.
  const jPath = path.join(destDir, 'j.json');
  const jObj = JSON.parse(fs.readFileSync(jPath, 'utf8'));
  const bucket = jObj.e && typeof jObj.e === 'object' ? jObj.e : jObj;
  bucket.judgment = ['ˈdʒʌdʒmənt', [['n.', 'OLD_FIXTURE_裁判，宣告，判决书']], bucket.judgment?.[2] ?? [], bucket.judgment?.[3] ?? 0, bucket.judgment?.[4] ?? [], bucket.judgment?.[5] ?? []];
  fs.writeFileSync(jPath, JSON.stringify(jObj));

  const baseMetaPath = path.join(destDir, 'meta.json');
  const baseMeta = JSON.parse(fs.readFileSync(baseMetaPath, 'utf8'));
  baseMeta.buildDate = '2026-12-01';
  baseMeta.shardHashes['j.json'] = sha256(fs.readFileSync(jPath));
  fs.writeFileSync(baseMetaPath, JSON.stringify(baseMeta));

  const extMetaPath = path.join(destDir, 'ext', 'meta.json');
  const extMeta = JSON.parse(fs.readFileSync(extMetaPath, 'utf8'));
  extMeta.version = 'ext-old-accept-fixture';
  extMeta.buildDate = '2026-12-01';
  fs.writeFileSync(extMetaPath, JSON.stringify(extMeta));
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (v) => { socket.destroy(); resolve(v); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(800, () => done(false));
  });
}

async function waitPort(port, wantOpen, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if ((await portOpen(port)) === wantOpen) return true;
    await sleep(120);
  }
  return false;
}

function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    k.once('exit', () => resolve());
    k.once('error', () => resolve());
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

const getJson = async (u) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

async function pageEval(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'eval error');
  return res.result?.value;
}

async function waitEval(cdp, expr, timeout = 20000, label = '') {
  const started = Date.now();
  let last = '';
  while (Date.now() - started < timeout) {
    try {
      const v = await pageEval(cdp, expr);
      if (v) return v;
    } catch (e) { last = String(e.message || e); }
    await sleep(200);
  }
  throw new Error(`wait timeout ${label}: ${last}`);
}

async function waitApp(cdp) {
  await waitEval(cdp, `Boolean(document.querySelector('main') && document.querySelector('input[aria-label="搜索词库"]'))`, 25000, 'words view ready');
}

async function searchAndOpen(cdp, word) {
  await pageEval(cdp, `(() => {
    const sel = document.querySelector('select[aria-label="考试标签"]');
    if (sel) { sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    const el = document.querySelector('input[aria-label="搜索词库"]');
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(word)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(500);
  await waitEval(cdp, `(() => [...document.querySelectorAll('.row-toggle')].some(x => (x.innerText || '').toLowerCase().includes(${JSON.stringify(word.toLowerCase())})))()`, 15000, `row ${word}`);
  await pageEval(cdp, `(() => {
    const el = [...document.querySelectorAll('.row-toggle')].find(x => (x.innerText || '').toLowerCase().includes(${JSON.stringify(word.toLowerCase())}));
    el.click();
  })()`);
  await sleep(400);
  return pageEval(cdp, `document.querySelector('.row.open .detail')?.innerText || ''`);
}

async function cacheInfo(cdp) {
  return pageEval(cdp, `(async () => {
    const base = document.baseURI;
    const key = (p) => new URL(p, base).href;
    const names = await caches.keys();
    const ptrRes = await caches.match(key('dict/.active'), { cacheName: 'lo-dict', ignoreSearch: true, ignoreVary: true });
    const pointer = ptrRes ? await ptrRes.text() : null;
    if (!pointer) return { pointer: null, names };
    const cache = await caches.open(pointer);
    const reqs = await cache.keys();
    const paths = reqs.map(r => new URL(r.url).pathname);
    const txt = async (p) => { const r = await cache.match(key(p), { ignoreSearch: true, ignoreVary: true }); return r ? r.text() : null; };
    const dig = async (s) => { if (s === null) return null; const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); };
    const metaText = await txt('dict/meta.json');
    const extText = await txt('dict/ext/meta.json');
    const rankedText = await txt('dict/ranked.txt');
    const extMeta = extText ? JSON.parse(extText) : null;
    const letters = [...'abcdefghijklmnopqrstuvwxyz'];
    return {
      pointer,
      names,
      baseShardCount: letters.filter(c => paths.includes('/dict/' + c + '.json')).length,
      extShardCount: letters.filter(c => paths.includes('/dict/ext/' + c + '.json')).length,
      hasRanked: paths.includes('/dict/ranked.txt'),
      hasBaseMeta: paths.includes('/dict/meta.json'),
      hasExtMeta: paths.includes('/dict/ext/meta.json'),
      extVersion: extMeta?.version ?? null,
      baseMetaHash: await dig(metaText),
      extMetaHash: await dig(extText),
      rankedHash: await dig(rankedText),
      dictionaryCaches: names.filter(n => n.startsWith('lo-dict-') && n !== 'lo-dict-ext-v1')
    };
  })()`);
}

async function requestRefresh(cdp) {
  return pageEval(cdp, `(async () => {
    const w = navigator.serviceWorker.controller;
    if (!w) return { ok: false, error: 'no controller' };
    const ch = new MessageChannel();
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve({ ok: false, timeout: true }), 25000);
      ch.port1.onmessage = (ev) => { clearTimeout(t); resolve(ev.data); };
      w.postMessage({ type: 'refresh-dictionary' }, [ch.port2]);
    });
  })()`);
}

let preview = null;
async function startPreview() {
  if (preview) await stopPreview();
  preview = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', 'preview', '--outDir', PREVIEW_ROOT,
    '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'
  ], {
    cwd: REPO,
    env: { ...process.env, LO_DATA_PORT: '5708', LO_GATEWAY_PORT: '5709' },
    stdio: 'ignore',
    windowsHide: true
  });
  if (!(await waitPort(PORT, true, 20000))) throw new Error('preview failed to listen');
}
async function stopPreview() {
  if (!preview) return;
  await killTree(preview.pid);
  preview = null;
  if (!(await waitPort(PORT, false, 10000))) throw new Error('preview failed to stop');
}

async function main() {
  fs.mkdirSync(TEMP, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  if (!fs.existsSync(DIST_PROD)) throw new Error(`dist-prod missing: ${DIST_PROD}`);
  const currentDict = path.join(REPO, 'public', 'dict');
  copyDir(DIST_PROD, PREVIEW_ROOT);
  buildOldDictFixture(currentDict, OLD_DICT);
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  const expectNew = {
    extVersion: JSON.parse(fs.readFileSync(path.join(currentDict, 'ext', 'meta.json'), 'utf8')).version,
    baseMetaHash: sha256(fs.readFileSync(path.join(currentDict, 'meta.json'))),
    extMetaHash: sha256(fs.readFileSync(path.join(currentDict, 'ext', 'meta.json'))),
    rankedHash: sha256(fs.readFileSync(path.join(currentDict, 'ranked.txt')))
  };

  let browserCdp, pageCdp, chromePid, browserContextId;
  const requests = [];
  let phase = 'online-old';

  try {
    replaceDict(OLD_DICT);
    await startPreview();
    const chrome = spawn(CHROME, [
      '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`,
      '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--remote-allow-origins=*', 'about:blank'
    ], { stdio: 'ignore', windowsHide: true });
    chromePid = chrome.pid;
    if (!(await waitPort(CDP_PORT, true, 20000))) throw new Error('chrome CDP did not listen');

    const version = await getJson(`http://127.0.0.1:${CDP_PORT}/json/version`);
    browserCdp = new Cdp(version.webSocketDebuggerUrl);
    await browserCdp.connect();
    browserContextId = (await browserCdp.send('Target.createBrowserContext', { disposeOnDetach: false })).browserContextId;
    const { targetId } = await browserCdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const target = (await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)).find((t) => t.id === targetId);
    pageCdp = new Cdp(target.webSocketDebuggerUrl);
    await pageCdp.connect();
    await pageCdp.send('Page.enable');
    await pageCdp.send('Runtime.enable');
    await pageCdp.send('Network.enable');
    await pageCdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await pageCdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    pageCdp.on('Network.requestWillBeSent', (p) => requests.push({ url: p.request.url, phase }));

    const loaded = pageCdp.waitEvent('Page.loadEventFired', 25000);
    await pageCdp.send('Page.navigate', { url: `${BASE_URL}#/words` });
    await loaded;
    await waitApp(pageCdp);
    await waitEval(pageCdp, `(async () => { const r = await navigator.serviceWorker.getRegistration(); return Boolean(navigator.serviceWorker.controller && r?.active?.state === 'activated'); })()`, 30000, 'sw active');
    check('SW 安装并接管独立 dist-prod 页面', true);

    let oldCache = null;
    for (let i = 0; i < 60; i++) {
      oldCache = await cacheInfo(pageCdp);
      if (oldCache?.pointer && oldCache.baseShardCount === 26 && oldCache.extShardCount === 26 && oldCache.hasRanked && oldCache.extVersion === 'ext-old-accept-fixture') break;
      await sleep(300);
    }
    check('首次联网完整缓存 26 基础 + 26 扩展 + ranked.txt + 双 meta',
      oldCache?.baseShardCount === 26 && oldCache?.extShardCount === 26 && oldCache?.hasRanked && oldCache?.hasBaseMeta && oldCache?.hasExtMeta,
      JSON.stringify({ base: oldCache?.baseShardCount, ext: oldCache?.extShardCount, ranked: oldCache?.hasRanked, extVersion: oldCache?.extVersion })
    );

    const onlineAddr = await searchAndOpen(pageCdp, 'address');
    const onlineJudg = await searchAndOpen(pageCdp, 'judgment');
    check('联网加载 address 与旧版 judgment', onlineAddr.includes('地址') && onlineAddr.includes('address a problem') && onlineJudg.includes('OLD_FIXTURE_裁判'), `addrLen=${onlineAddr.length}, judgSnippet=${onlineJudg.slice(0, 60)}`);

    // Offline cold reload
    phase = 'offline-cold';
    await stopPreview();
    const r1 = pageCdp.waitEvent('Page.loadEventFired', 25000);
    await pageCdp.send('Page.reload', { ignoreCache: true });
    await r1;
    await waitApp(pageCdp);
    const offAddr = await searchAndOpen(pageCdp, 'address');
    const offJudg = await searchAndOpen(pageCdp, 'judgment');
    check('真断网冷启动可查 address（无 ranked.txt 失败）', offAddr.includes('地址') && offAddr.includes('address a problem') && !offAddr.includes('词库加载失败'), offAddr.slice(0, 100));
    check('真断网冷启动保留旧版 judgment', offJudg.includes('OLD_FIXTURE_裁判'), offJudg.slice(0, 80));
    await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(SHOTS, 'D2-offline-address.png'), Buffer.from(data, 'base64')));

    // Corrupt upgrade interruption
    phase = 'upgrade-corrupt';
    replaceDict(currentDict, { corrupt: true });
    await startPreview();
    const corruptRes = await requestRefresh(pageCdp);
    await sleep(400);
    const afterCorrupt = await cacheInfo(pageCdp);
    check('损坏新版升级返回失败且保留旧代际/无 staged 残留',
      corruptRes?.ok === false && afterCorrupt.pointer === oldCache.pointer && afterCorrupt.extVersion === 'ext-old-accept-fixture' &&
      JSON.stringify(afterCorrupt.dictionaryCaches) === JSON.stringify(oldCache.dictionaryCaches),
      JSON.stringify({ corruptRes, samePointer: afterCorrupt.pointer === oldCache.pointer, caches: afterCorrupt.dictionaryCaches })
    );
    await stopPreview();
    const r2 = pageCdp.waitEvent('Page.loadEventFired', 25000);
    await pageCdp.send('Page.reload', { ignoreCache: true });
    await r2;
    await waitApp(pageCdp);
    const afterCorruptJudg = await searchAndOpen(pageCdp, 'judgment');
    check('升级中断后断网仍读旧版 judgment', afterCorruptJudg.includes('OLD_FIXTURE_裁判'), afterCorruptJudg.slice(0, 80));

    // Successful upgrade
    phase = 'upgrade-success';
    replaceDict(currentDict);
    await startPreview();
    const okRes = await requestRefresh(pageCdp);
    let newCache = null;
    for (let i = 0; i < 60; i++) {
      newCache = await cacheInfo(pageCdp);
      if (newCache?.pointer && newCache.pointer !== oldCache.pointer && newCache.extVersion === expectNew.extVersion) break;
      await sleep(300);
    }
    check('有效新版升级成功并切换 .active 指针且清理旧代际',
      okRes?.ok === true && newCache?.pointer !== oldCache.pointer && !newCache?.dictionaryCaches.includes(oldCache.pointer),
      JSON.stringify({ okRes, oldPtr: oldCache.pointer, newPtr: newCache?.pointer, caches: newCache?.dictionaryCaches })
    );
    check('新代际双 meta 与 ranked.txt 哈希与交付一致',
      newCache?.baseMetaHash === expectNew.baseMetaHash && newCache?.extMetaHash === expectNew.extMetaHash && newCache?.rankedHash === expectNew.rankedHash,
      JSON.stringify({ base: newCache?.baseMetaHash === expectNew.baseMetaHash, ext: newCache?.extMetaHash === expectNew.extMetaHash, ranked: newCache?.rankedHash === expectNew.rankedHash })
    );

    await stopPreview();
    const r3 = pageCdp.waitEvent('Page.loadEventFired', 25000);
    await pageCdp.send('Page.reload', { ignoreCache: true });
    await r3;
    await waitApp(pageCdp);
    const newJudg = await searchAndOpen(pageCdp, 'judgment');
    const newAddr = await searchAndOpen(pageCdp, 'address');
    check('升级后断网冷启动可见新版 judgment 且 address 正常',
      newJudg.includes('判断，判断力') && newJudg.includes('判决，裁决') && !newJudg.includes('OLD_FIXTURE_') && newAddr.includes('address a problem'),
      newJudg.slice(0, 100)
    );
    await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(SHOTS, 'D2-upgraded-offline-judgment.png'), Buffer.from(data, 'base64')));

    const external = requests.filter((r) => r.url && !r.url.startsWith(BASE_URL) && !r.url.startsWith('data:') && !r.url.startsWith('blob:'));
    check('全程零外域请求', external.length === 0, external.length ? external.map((x) => x.url).slice(0, 5).join(' | ') : 'same-origin only');
  } catch (err) {
    errors.push(err.stack || String(err));
    check('D2 独立验证异常', false, err.message || String(err));
  } finally {
    try { await stopPreview(); } catch {}
    if (pageCdp) pageCdp.close();
    if (browserCdp) {
      try { if (browserContextId) await browserCdp.send('Target.disposeBrowserContext', { browserContextId }); } catch {}
      browserCdp.close();
    }
    if (chromePid) await killTree(chromePid);
    const out = {
      generatedAt: new Date().toISOString(),
      distSource: DIST_PROD,
      checks,
      passed: checks.filter((c) => c.pass).length,
      failed: checks.filter((c) => !c.pass).length,
      errors,
      requestCount: requests.length
    };
    fs.writeFileSync(path.join(EVIDENCE, 'd2-independent.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log(`\n=== D2 INDEPENDENT ${out.passed}/${checks.length} ===`);
    process.exit(out.failed || errors.length ? 1 : 0);
  }
}

await main();

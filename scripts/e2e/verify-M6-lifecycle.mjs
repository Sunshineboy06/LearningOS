import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build, createServer, preview } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { launch, until } from './full-browser.mjs';
import { completeDictionary, controlled, dictionaryState } from './m6-cases.mjs';

const root = resolve('scripts/.cache/verify-M6');
await mkdir(root, { recursive: true });
const output = await mkdtemp(join(root, 'lifecycle-'));
const origin = 'http://127.0.0.1:5184';
const location = origin + '/#/';
const configLoader = 'runner';
const report = {};
let server, dev, browser;
let failShard = false;
let failedDownloads = 0;

async function record(id, run) {
  try { report[id] = await run(); }
  catch (error) { report[id] = { pass: false, error: error.message }; }
  console.log(id, JSON.stringify(report[id]));
  await writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
}

async function serve(outDir) {
  server = await preview({
    configLoader, build: { outDir },
    preview: { host: '127.0.0.1', port: 5184, strictPort: true },
    plugins: [{
      name: 'verify-m6-fixtures',
      configurePreviewServer({ middlewares }) {
        middlewares.use((req, res, next) => {
          if (['/api/probe', '/app/api/probe'].includes(req.url)) return res.writeHead(401).end('fixture API marker');
          if (failShard && req.url === '/dict/m.json') {
            failedDownloads++;
            return res.writeHead(503).end();
          }
          next();
        });
      }
    }]
  });
}

async function stop() {
  if (!server) return;
  server.httpServer.closeAllConnections();
  await server.close();
  server = null;
}

async function state(p) {
  return p.eval(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const pointer = await caches.match(new URL('dict/.active', document.baseURI), { cacheName: 'lo-dict' });
    const generation = await pointer?.text();
    const dict = await caches.open(generation ?? 'lo-dict');
    const meta = await dict.match(new URL('dict/meta.json', document.baseURI));
    return {
      waiting: !!reg?.waiting, installing: !!reg?.installing,
      shells: (await caches.keys()).filter((name) => name.startsWith('lo-shell-')),
      meta: (await meta?.json())?.verifyM6Build ?? null, generation,
      shard: (await (await dict.match(new URL('dict/a.json', document.baseURI)))?.json())?.verifyM6Build ?? null,
      marker: document.querySelector('meta[name="fixture-build"]')?.content ?? 'A',
      notice: !!document.querySelector('.update-toast')
    };
  });
}

const update = (p) => p.eval(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });

async function reloaded(p) {
  await p.eval(() => { window.m6OldDocument = true; });
  await p.send('Page.reload');
  await until(() => p.eval(() => !window.m6OldDocument && !!document.querySelector('.shelf')), '重新加载书架', 10_000);
}

try {
  const profile = await mkdtemp(join(output, 'browser-'));
  const executable = process.argv.includes('--browser=edge')
    ? process.env.VERIFY_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
    : process.env.VERIFY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  browser = await launch(executable, profile);
  report.version = browser.version.product;
  if (!process.argv.includes('--dev-only')) {
  const a = join(output, 'build-A');
  await build({ configLoader, build: { outDir: a } });
  const b = join(output, 'build-B');
  await build({
    configLoader, build: { outDir: b },
    plugins: [{
      name: 'verify-m6-build-b',
      transformIndexHtml() { return [{ tag: 'meta', attrs: { name: 'fixture-build', content: 'B' } }]; },
      generateBundle() { this.emitFile({ type: 'asset', fileName: 'fixture-build-B.txt', source: 'M6 fixture B' }); }
    }]
  });
  const aList = JSON.parse(await readFile(join(a, 'precache.json'), 'utf8'));
  const bList = JSON.parse(await readFile(join(b, 'precache.json'), 'utf8'));
  const workersEqual = (await readFile(join(a, 'sw.js'))).equals(await readFile(join(b, 'sw.js')));
  await serve(a);
  const errors = [];
  const p = await browser.page(await browser.context(), { appOrigin: origin }, errors);
  await p.navigate(location);
  await p.wait('.shelf');
  await controlled(p);
  await completeDictionary(p);

  await record('P04', async () => {
    await stop();
    const refused = await fetch(origin, { signal: AbortSignal.timeout(1500) }).then(() => false, (error) => error.cause?.code === 'ECONNREFUSED');
    const start = performance.now();
    try { await reloaded(p); }
    catch (error) {
      await p.shot(join(output, 'P04-preview-stopped.png')).catch(() => {});
      const diagnostics = await p.eval(async () => {
        const scripts = [...document.querySelectorAll('script[src]')].map((script) => script.src);
        const script = scripts[0];
        const status = script ? await fetch(script).then((response) => response.status, (error) => error.message) : null;
        return {
          url: location.href, title: document.title, script, status, controller: navigator.serviceWorker?.controller?.scriptURL,
          fromWorker: performance.getEntriesByType('navigation')[0]?.workerStart,
          resources: performance.getEntriesByType('resource').slice(-6).map((item) => [item.name, item.responseStatus, item.workerStart])
        };
      }).catch(() => null);
      return { pass: false, refused, error: error.message, documents: p.documents, diagnostics, errors };
    }
    const controlled = await p.eval(() => !!navigator.serviceWorker.controller);
    return { pass: refused && controlled, refused, controlled, elapsedMs: Math.round(performance.now() - start), offline: await p.eval(() => !navigator.onLine) };
  });

  await serve(a);
  if (!report.P04.pass) await reloaded(p);
  await record('P04-api', async () => {
    const responses = [];
    for (const path of ['/api/probe', '/app/api/probe']) {
      await p.navigate(origin + path);
      await until(() => p.eval(() => document.body?.textContent.includes('fixture API marker')), path);
      responses.push(p.documents.at(-1).status);
    }
    await p.navigate(location);
    await p.wait('.shelf');
    return { pass: responses.every((status) => status === 401), responses };
  });

  await record('P06', async () => {
    const metaFile = join(a, 'dict/meta.json');
    const shardFile = join(a, 'dict/a.json');
    const before = await state(p);
    const newMeta = { ...JSON.parse(await readFile(metaFile, 'utf8')), verifyM6Build: 'B' };
    const shard = { ...JSON.parse(await readFile(shardFile, 'utf8')), verifyM6Build: 'B' };
    const shardBody = JSON.stringify(shard);
    newMeta.shardHashes['a.json'] = createHash('sha256').update(shardBody).digest('hex');
    failShard = true;
    await writeFile(shardFile, shardBody);
    await writeFile(metaFile, JSON.stringify(newMeta));
    const trigger = () => p.eval(() => window.dispatchEvent(new Event('online')));
    try {
      await until(async () => { await trigger(); return failedDownloads > 0; }, '下载中途收到 503', 12_000);
    } finally {
      failShard = false;
    }
    const during = await state(p);
    const after = await until(async () => {
      await trigger();
      const value = await state(p);
      return value.meta === 'B' && value;
    }, '重试后切到完整新词典', 15_000);
    const files = await completeDictionary(p);
    const oldRemoved = await p.eval((name) => caches.has(name).then((exists) => !exists), before.generation);
    await copyFile(metaFile, join(b, 'dict/meta.json'));
    await copyFile(shardFile, join(b, 'dict/a.json'));
    return {
      pass: during.generation === before.generation && during.meta === null && during.shard === null &&
        after.generation !== before.generation && after.shard === 'B' && files.length === 27 && oldRemoved &&
        !after.waiting && !after.notice,
      before, during, after, files, oldRemoved, failedDownloads
    };
  });

  const before = await state(p);
  await stop();
  await serve(b);
  await record('P05', async () => {
    await update(p);
    await p.waitText('.update-toast', 'Learning OS 有新版本', 12_000);
    const waiting = await state(p);
    await p.shot(join(output, 'P05-update-banner.png'));
    await p.click('.update-later');
    const hidden = !await p.query('.update-toast');
    await reloaded(p);
    await p.waitText('.update-toast', 'Learning OS 有新版本', 10_000);
    await p.click('.update-btn');
    const after = await until(async () => {
      const current = await state(p).catch(() => null);
      return current?.marker === 'B' && current.shells.length === 1 && current.shells[0] === 'lo-shell-' + bList.version && current;
    }, '新壳接管及旧缓存移除', 12_000).catch(async () => ({ ...await state(p), timedOut: true }));
    return { pass: !workersEqual && !before.notice && waiting.notice && waiting.waiting && hidden && !after.timedOut,
      workersEqual, a: aList.version, b: bList.version, before, waiting, hidden, after };
  });
  p.close();
  await stop();

  await record('P04-vary-control', async () => {
    const path = join(b, 'sw.js');
    await writeFile(path, (await readFile(path, 'utf8')).replace('ignoreVary: true', 'ignoreVary: false'));
    await serve(b);
    const tab = await browser.page(await browser.context(), { appOrigin: origin }, []);
    try {
      await tab.navigate(location);
      await tab.wait('.shelf');
      await controlled(tab);
      const vary = await tab.eval(async () => {
        const script = document.querySelector('script[src]').src;
        const cache = await caches.open((await caches.keys()).find((name) => name.startsWith('lo-shell-')));
        return (await cache.match(script))?.headers.get('Vary');
      });
      await stop();
      await tab.eval(() => { window.m6OldDocument = true; });
      await tab.send('Page.reload');
      await until(() => tab.eval(() => !window.m6OldDocument && document.title === 'Learning OS'), '对照组加载应用壳');
      const rendered = await tab.wait('.shelf', 2500).then(() => true, () => false);
      return { pass: vary === 'Origin' && !rendered, vary, rendered };
    } finally {
      tab.close();
      await stop();
    }
  });
  }

  await record('P08', async () => {
    // Keep development transforms but omit unrelated dependencies from the standalone browser fixture.
    const entry = {
      name: 'verify-m6-dev-entry',
      configureServer({ middlewares }) {
        middlewares.use('/__verify_m6_dev', (_request, response) => {
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.end('<!doctype html><meta charset="utf-8"><script type="module">import { initOffline, offline } from "/src/components/offline.svelte.ts"; initOffline(); window.m6Dev = { supported: offline.supported };</script>');
        });
      }
    };
    process.env.NODE_ENV = 'development';
    dev = await createServer({
      configFile: false, plugins: [svelte({ prebundleSvelteLibraries: false }), entry],
      cacheDir: join(output, 'vite'), optimizeDeps: { noDiscovery: true, include: [], exclude: ['svelte'] },
      server: { host: '127.0.0.1', port: 5185, strictPort: true, open: false, watch: null }
    });
    await dev.listen();
    const tab = await browser.page(await browser.context(), {}, []);
    try {
      await tab.navigate('http://127.0.0.1:5185/__verify_m6_dev');
      const status = await until(() => tab.eval(() => window.m6Dev), 'Vite 开发模式的离线初始化', 8_000);
      const registrations = await tab.eval(async () => (await navigator.serviceWorker.getRegistrations()).length);
      return { pass: registrations === 0 && !status.supported, registrations, status };
    } finally { tab.close(); }
  });

  await record('S01', async () => {
    const original = await readFile('启动 Learning OS.cmd');
    const text = original.toString('latin1');
    const test = text.replace(/(?:call )?npm(?:\.cmd)? run start/i, 'echo M6_LAUNCH_PARSE_OK');
    if (test === text) throw new Error('找不到 npm run start 行');
    const fixture = join(output, 'launch-parse.cmd');
    await writeFile(fixture, Buffer.from(test, 'latin1'));
    const raw = execFileSync('cmd.exe', ['/d', '/c', fixture], { input: '\r\n', windowsHide: true, timeout: 6000 });
    const decoded = new TextDecoder('gbk').decode(raw);
    return { pass: decoded.includes('M6_LAUNCH_PARSE_OK') && !decoded.includes('不是内部或外部命令'),
      crlf: !/(?<!\r)\n/.test(text), output: decoded.trim() };
  });
} finally {
  await dev?.close();
  await browser?.shutdown();
  await stop();
  console.log('证据目录 ' + output);
}
if (Object.values(report).some((item) => item?.pass === false)) process.exitCode = 1;

import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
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

async function record(id, run) {
  try { report[id] = await run(); }
  catch (error) { report[id] = { pass: false, error: error.message }; }
  console.log(id, JSON.stringify(report[id]));
  await writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
}

async function serve(outDir) {
  server = await preview({ configLoader, build: { outDir }, preview: { host: '127.0.0.1', port: 5184, strictPort: true } });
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
    const dict = await caches.open('lo-dict');
    const meta = await dict.match(new URL('dict/meta.json', document.baseURI));
    return {
      waiting: !!reg?.waiting, installing: !!reg?.installing,
      shells: (await caches.keys()).filter((name) => name.startsWith('lo-shell-')),
      meta: await meta?.json(), staleMarker: !!await dict.match(new URL('dict/fixture-old.json', document.baseURI)),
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
  const profile = await mkdtemp(join(output, 'chrome-'));
  browser = await launch(process.env.VERIFY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', profile);
  report.version = browser.version.product;
  if (!process.argv.includes('--dev-only')) {
  const a = join(root, 'build');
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
  const metaFile = join(b, 'dict/meta.json');
  const newMeta = { ...JSON.parse(await readFile(metaFile, 'utf8')), verifyM6Build: 'B' };
  await writeFile(metaFile, JSON.stringify(newMeta));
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

  if (!report.P04.pass) {
    await serve(a);
    await reloaded(p);
    await controlled(p);
    await stop();
  }
  await p.eval(async () => {
    await (await caches.open('lo-dict')).put(new URL('dict/fixture-old.json', document.baseURI), new Response('{}'));
  });
  const before = await state(p);
  await serve(b);
  let ordinary;
  await record('P05', async () => {
    await update(p);
    await sleep(1800);
    ordinary = await state(p);
    await p.shot(join(output, 'P05-build-B-without-banner.png'));
    return { pass: ordinary.notice && ordinary.waiting, workersEqual, a: aList.version, b: bList.version, before, ordinary };
  });
  await record('P06', async () => {
    const observed = ordinary ?? await state(p);
    return { pass: observed.meta?.verifyM6Build === 'B' && !observed.staleMarker,
      newPublishedMarker: newMeta.verifyM6Build, storedMarker: observed.meta?.verifyM6Build ?? null, oldEntryRetained: observed.staleMarker, files: (await dictionaryState(p)).length };
  });

  await record('P05-P06-worker-changed', async () => {
    // A distinct worker script is a control, independent of ordinary product builds.
    await stop();
    await appendFile(join(b, 'sw.js'), '\n// M6 synthetic worker B\n');
    await serve(b);
    const script = await (await fetch(origin + '/sw.js', { cache: 'no-store' })).text();
    if (!script.includes('M6 synthetic worker B')) throw new Error('预览没有返回新 worker');
    await update(p);
    try { await p.waitText('.update-toast', 'Learning OS 有新版本', 12_000); }
    catch (error) { return { pass: false, error: error.message, observed: await state(p) }; }
    await p.shot(join(output, 'P05-update-banner.png'));
    await p.click('.update-later');
    const hidden = !await p.query('.update-toast');
    await reloaded(p);
    await p.waitText('.update-toast', 'Learning OS 有新版本', 10_000);
    await p.click('.update-btn');
    const after = await until(async () => {
      const current = await state(p).catch(() => null);
      return current?.marker === 'B' && current.shells.length === 1 && current.shells[0] === 'lo-shell-' + bList.version && current;
    }, '新壳接管及旧缓存移除', 12_000);
    const files = await completeDictionary(p);
    return { pass: hidden && !after.staleMarker && after.meta?.verifyM6Build === 'B' && files.length === 27,
      hidden, after, files };
  });
  p.close();
  await stop();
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

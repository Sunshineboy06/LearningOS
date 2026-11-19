import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build, createServer, preview } from 'vite';
import { launch, until } from './full-browser.mjs';

const root = resolve('scripts/.cache/core-S2');
await mkdir(root, { recursive: true });
const output = await mkdtemp(join(root, 'run-'));
const outDir = join(output, 'build');
const database = join(output, 'local.sqlite').replaceAll('\\', '/');
const python = process.env.VERIFY_PYTHON ?? 'python';
const browsers = [
  process.env.VERIFY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  process.env.VERIFY_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
];

const service = spawn(python, ['-B', '-u', '-c', `
from server.app import create_app
from server.models import Base
from werkzeug.serving import make_server
app = create_app()
Base.metadata.create_all(app.extensions["database"].engine)
server = make_server("127.0.0.1", 0, app, threaded=True)
print("LO_API_PORT=" + str(server.server_port), flush=True)
server.serve_forever()
`], {
  windowsHide: true,
  env: { ...process.env, DATABASE_URL: 'sqlite:///' + database, SECRET_RATE_LIMIT: 'local-fixture-s2-no-production-credentials',
    COOKIE_SECURE: '0', REGISTRATION_OPEN: '1', TRUST_PROXY: '0', PYTHONIOENCODING: 'utf-8' }
});
let logs = '';
let port;
service.stdout.on('data', (bytes) => {
  port ??= String(bytes).match(/LO_API_PORT=(\d+)/)?.[1];
});
service.stderr.on('data', (bytes) => { logs = (logs + bytes).slice(-5000); });
service.on('error', (error) => { logs += error.message; });
const ownedBrowsers = [];
const results = { checks: {}, errors: [] };
const previousApi = process.env.LO_API;
let app;
let dev;

async function device(executable, name, origin, file) {
  const browser = await launch(executable, await mkdtemp(join(output, name + '-')));
  ownedBrowsers.push(browser);
  const page = await browser.page(undefined, { appOrigin: origin }, results.errors);
  await page.navigate(origin + '/#/');
  await page.wait('.shelf', 10_000);
  await page.eval(async (asset) => { window.s2 = (await import(asset)).learning; }, '/assets/' + file);
  return { name, browser, page };
}

const credentials = { username: 'two_devices_s2', password: 's2-local-fixture-password' };
const idle = (page) => page.eval(() => window.s2.syncNow());
const words = (page) => page.eval(async () => Object.fromEntries((await window.s2.listSavedWords())
  .map((word) => [word.word, { due: word.srs.due, reps: word.srs.reps, senses: word.entry.senses.length }])));

try {
  await until(() => port, '启动本机 SQLite API', 10_000);
  results.apiOrigin = process.env.LO_API = 'http://127.0.0.1:' + port;
  await build({
    configLoader: 'runner', build: { outDir },
    plugins: [{
      name: 's2-browser-test-entry',
      buildStart() {
        this.emitFile({ type: 'chunk', id: resolve('scripts/e2e/s2-browser-entry.mjs'), name: 's2-probe', preserveSignature: 'strict' });
      }
    }]
  });
  const file = (await readdir(join(outDir, 'assets'))).find((name) => /^s2-probe-.*\.js$/.test(name));
  assert.ok(file, '浏览器测试入口缺失');
  app = await preview({ configLoader: 'runner', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
  results.origin = origin;
  const health = async (url) => (await (await fetch(url)).json()).ok;
  assert.equal(await health(origin + '/api/health'), true);
  assert.equal(await health(origin + '/app/api/health'), true);
  results.checks.preview = true;

  const [a, b] = await Promise.all([
    device(browsers[0], 'device-a', origin, file), device(browsers[1], 'device-b', origin, file)
  ]);
  results.browsers = [a.browser.version.product, b.browser.version.product];
  results.checks.isolated = await b.page.eval(async () => await window.s2.getCurrentUser() === null);
  assert.equal(results.checks.isolated, true);
  results.checks.register = await a.page.eval(async ({ username, password }) =>
    (await window.s2.register(username, password, true)).username, credentials);
  assert.equal(results.checks.register, credentials.username);
  const initial = await idle(a.page);
  assert.equal(initial.phase, 'idle');
  await a.page.eval(async () => {
    for (const word of ['memory', 'dictionary']) {
      const { entry } = await window.s2.lookup(word);
      if (!entry) throw new Error('本机词典没有返回 ' + word);
      await window.s2.saveWord(entry, { articleId: 'test-article-a', articleTitle: 'A only', sentence: 'Remember the ' + word + '.' });
    }
    window.s2.setDailyGoal(700);
    for (const { word } of await window.s2.dueWords()) await window.s2.reviewWord(word, 3);
  });
  const reviewed = await words(a.page);
  assert.deepEqual(Object.keys(reviewed).sort(), ['dictionary', 'memory']);
  assert.ok(Object.values(reviewed).every((word) => word.reps === 1 && word.senses > 0 && word.due > Date.now()));
  results.checks.reviewAutoSync = await until(() => a.page.eval((previous) => {
    const status = window.s2.getSyncStatus();
    return status.phase === 'idle' && status.pending === 0 && status.lastSyncedAt > previous && status.lastSyncedAt;
  }, initial.lastSyncedAt), 'A 复习后自动推送', 10_000);

  const bUser = await b.page.eval(async ({ username, password }) => await window.s2.login(username, password), credentials);
  assert.equal(bUser.username, credentials.username);
  assert.equal((await idle(b.page)).phase, 'idle');
  const pulled = await words(b.page);
  assert.deepEqual(pulled, reviewed);
  assert.equal(await b.page.eval(() => window.s2.getDailyGoal()), 700);
  results.checks.reviewOnSecondDevice = pulled;
  await b.page.eval(() => window.s2.unsaveWord('dictionary'));
  assert.equal((await idle(b.page)).pending, 0);
  await a.page.eval(() => { window.s2OldDocument = true; });
  await a.page.send('Page.reload');
  await until(() => a.page.eval(() => !window.s2OldDocument && !!document.querySelector('.shelf')), 'A 重启进入书架', 10_000);
  await a.page.eval(async (asset) => { window.s2 = (await import(asset)).learning; }, '/assets/' + file);
  await until(() => a.page.eval(async (previous) => {
    const status = window.s2.getSyncStatus();
    return status.phase === 'idle' && status.lastSyncedAt > previous && !await window.s2.getSavedWord('dictionary');
  }, results.checks.reviewAutoSync), 'A 重启后自动拉取墓碑', 10_000);
  assert.deepEqual(Object.keys(await words(a.page)), ['memory']);
  results.checks.tombstone = true;
  results.checks.startupSync = true;

  await b.page.eval((password) => window.s2.deleteAccount(password), credentials.password);
  assert.equal((await idle(a.page)).phase, 'signed-out');
  assert.equal(await b.page.eval(() => window.s2.getCurrentUser()), null);
  assert.deepEqual(Object.keys(await words(a.page)), ['memory']);
  assert.deepEqual(Object.keys(await words(b.page)), ['memory']);
  results.checks.deleteAccount = true;

  process.env.NODE_ENV = 'development';
  dev = await createServer({
    configLoader: 'runner', cacheDir: join(output, 'vite-cache'),
    optimizeDeps: { noDiscovery: true, include: [], exclude: ['svelte'] },
    server: { host: '127.0.0.1', port: 0, watch: null, open: false }
  });
  await dev.listen();
  assert.equal(await health('http://127.0.0.1:' + dev.httpServer.address().port + '/api/health'), true);
  results.checks.dev = true;
  assert.deepEqual(results.errors, []);
} catch (error) {
  results.failure = error.message.slice(0, 1500);
  results.serverLog = logs;
  process.exitCode = 1;
} finally {
  await Promise.allSettled(ownedBrowsers.map((browser) => browser.shutdown()));
  await dev?.close();
  if (app) {
    app.httpServer.closeAllConnections();
    await app.close();
  }
  service.kill();
  if (previousApi === undefined) delete process.env.LO_API;
  else process.env.LO_API = previousApi;
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify(results, null, 2));
  console.log('证据目录：' + output);
}

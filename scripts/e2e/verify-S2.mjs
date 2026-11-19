import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build, preview } from 'vite';
import { launch } from './full-browser.mjs';
import { axeSource } from './full-fixtures.mjs';
import { runData } from './s2-data-cases.mjs';
import { startFixture } from './s2-service.mjs';
import { runUi } from './s2-ui-cases.mjs';

const args = process.argv.slice(2);
const only = args.find((arg) => arg.startsWith('--only='))?.slice(7);
const options = { quick: args.includes('--quick'), swapDevices: args.includes('--swap-devices') };
if (only && !['ui', 'data'].includes(only)) throw new Error('请选择 --only=ui 或 --only=data');

const cache = resolve('scripts/.cache/verify-S2');
await mkdir(cache, { recursive: true });
const directory = await mkdtemp(join(cache, 'run-'));
const outDir = join(directory, 'build');
const evidence = join(directory, 'results.json');
const result = { startedAt: new Date().toISOString(), options, ui: {}, data: {}, errors: [] };
const browsers = [];
let fixture;
let app;
let localApp;
const previousApi = process.env.LO_API;
const entries = [
  ['chrome', process.env.VERIFY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'],
  ['edge', process.env.VERIFY_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
];
const emptyCases = (prefix, count) => Object.fromEntries(Array.from({ length: count }, (_, index) =>
  [prefix + String(index + 1).padStart(2, '0'), { status: '未测' }]));
const flush = () => writeFile(evidence, JSON.stringify(result, null, 2) + '\n');
const originOf = (server, host = '127.0.0.1') => 'http://' + host + ':' + server.httpServer.address().port;
const listen = () => preview({
  configLoader: 'runner', build: { outDir }, preview: { host: '127.0.0.1', port: 0, allowedHosts: ['learningos-s2.localhost'] }
});
const newPage = async (browser, appOrigin, errors = []) => browser.page(await browser.context(), { appOrigin }, errors);

async function closePreview(server) {
  if (!server) return;
  server.httpServer.closeAllConnections();
  await server.close();
}

try {
  fixture = await startFixture(directory);
  await build({
    configLoader: 'runner', build: { outDir },
    plugins: [{
      name: 'verify-s2-entry',
      buildStart() {
        this.emitFile({ type: 'chunk', id: resolve('scripts/e2e/s2-verify-entry.mjs'), name: 's2-verify', preserveSignature: 'strict' });
      }
    }]
  });
  const file = (await readdir(join(outDir, 'assets'))).find((name) => /^s2-verify-.*\.js$/.test(name));
  if (!file) throw new Error('生产测试入口缺失');
  const attach = (page) => page.eval(async (asset) => { window.s2 = await import(asset); }, '/assets/' + file);

  if (only !== 'data') {
    delete process.env.LO_API;
    localApp = await listen();
  }
  process.env.LO_API = fixture.origin;
  app = await listen();
  const origin = originOf(app);
  const hostedOrigin = originOf(app, 'learningos-s2.localhost');
  result.origins = { api: fixture.origin, app: origin, hosted: hostedOrigin, local: localApp && originOf(localApp) };
  for (const [tag, executable] of entries) {
    const browser = await launch(executable, await mkdtemp(join(directory, tag + '-profile-')));
    browsers.push(browser);
    console.log(tag, browser.version.product);
    result.ui[tag] = { version: browser.version.product, cases: emptyCases('U', 10), visuals: [], exceptions: [] };
  }
  await flush();

  if (only !== 'data') {
    const axe = options.quick ? '' : await axeSource(resolve('scripts/.cache/verify-full'));
    for (let i = 0; i < entries.length; i++) {
      const [tag] = entries[i];
      const info = result.ui[tag];
      const page = await newPage(browsers[i], origin, info.exceptions);
      const other = await newPage(browsers[1 - i], origin, info.exceptions);
      const localOrigin = originOf(localApp);
      const local = await newPage(browsers[i], localOrigin, info.exceptions);
      try {
        await runUi({ tag, page, other, local, fixture, origin, localOrigin, directory, axe, attach, options, result: info });
      } catch (error) {
        info.failure = error.stack;
        console.error(tag, error.message);
        await Promise.allSettled([page.shot(join(directory, tag + '-ui-failure.png')),
          other.shot(join(directory, tag + '-other-failure.png'))]);
      } finally {
        page.close();
        other.close();
        local.close();
        await fixture.clearRateWindows();
        await flush();
      }
    }
  }

  if (only !== 'ui') {
    const exceptions = [];
    const cases = emptyCases('V', 6);
    const [first, second] = options.swapDevices ? [browsers[1], browsers[0]] : browsers;
    result.data = { cases, exceptions, devices: { a: first.version.product, b: second.version.product } };
    const [a, b, old, bulk, ...hosted] = await Promise.all([
      newPage(first, origin, exceptions), newPage(second, origin, exceptions),
      newPage(first, origin, exceptions), newPage(second, origin, exceptions),
      ...browsers.map((browser) => newPage(browser, hostedOrigin, exceptions))
    ]);
    try {
      await runData({ a, b, old, bulk, hosted, origin, hostedOrigin, attach, fixture, cases });
    } catch (error) {
      result.data.failure = error.stack;
      console.error(error.message);
      await Promise.allSettled([a.shot(join(directory, 'device-a-data-failure.png')),
        b.shot(join(directory, 'device-b-data-failure.png'))]);
    }
  }
} catch (error) {
  result.errors.push(error.stack);
  console.error(error.message);
} finally {
  await Promise.allSettled(browsers.map((browser) => browser.shutdown()));
  await Promise.allSettled([closePreview(app), closePreview(localApp), fixture?.close()]);
  if (previousApi === undefined) delete process.env.LO_API;
  else process.env.LO_API = previousApi;
  result.finishedAt = new Date().toISOString();
  await flush();
}

console.log('证据目录：' + directory);
const failed = (group) => group.failure || group.exceptions?.length ||
  Object.entries(group.cases).some(([id, item]) => item.status !== '通过' && !(options.quick && id === 'U10' && item.status === '未测'));
if (result.errors.length || only !== 'data' && Object.values(result.ui).some(failed) ||
  only !== 'ui' && failed(result.data)) process.exitCode = 1;

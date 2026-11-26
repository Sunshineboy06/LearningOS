import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, preview } from 'vite';
import { launch } from './full-browser.mjs';
import { fixtures, mockAi } from './full-fixtures.mjs';
import { cases } from './full-cases.mjs';

const options = process.argv.slice(2);
const polish = options.includes('--polish');
if (polish) delete process.env.LO_API;
const { polishCases, preparePolish } = polish ? await import('./polish-P1-cases.mjs') : {};
const getOption = (name) => options.find((x) => x.startsWith('--' + name + '='))?.split('=')[1];
if (options.includes('--help')) {
  console.log('node scripts/e2e/full.mjs [--browser=chrome|edge|all] [--only=A,B01] [--skip-build] [--polish]');
  process.exit(0);
}
const selection = getOption('browser') ?? 'all';
if (!['all', 'chrome', 'edge'].includes(selection)) throw new Error('浏览器参数应为 chrome、edge 或 all');
const limit = getOption('only')?.toUpperCase().split(',');
const excluded = new Set(polish ? ['R05', ...['B13', 'B14'].filter((id) => !limit?.includes(id))] : []);
const selectedCases = [...cases, ...(polishCases ?? [])].filter(({ id }) =>
  !excluded.has(id) && (!limit || limit.some((value) => value === id || value === id[0])));
if (!selectedCases.length) throw new Error('未找到指定用例');
const executables = [
  ['chrome', process.env.VERIFY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'],
  ['edge', process.env.VERIFY_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
].filter(([name]) => selection === 'all' || selection === name);
const cache = resolve('scripts/.cache', polish ? 'polish-P1' : 'verify-full');
const commonCache = resolve('scripts/.cache/verify-full');
await mkdir(cache, { recursive: true });
const artifacts = await mkdtemp(join(cache, 'run-'));
const outDir = join(cache, 'build');
const reportPath = join(artifacts, 'results.json');
const result = { startedAt: new Date().toISOString(), selection, executableResults: {}, errors: [] };
let previewServer;
let ai;
let polishFixture;

async function cleanProfile(profile) {
  if (!polish) return;
  const path = await realpath(profile);
  if (dirname(path) !== await realpath(artifacts)) throw new Error('浏览器配置超出本轮目录');
  await rm(path, { recursive: true, maxRetries: 8, retryDelay: 200 });
}

async function flush() {
  await writeFile(reportPath, JSON.stringify(result, null, 2) + '\n');
}

function summarize(browser) {
  return Object.fromEntries(['通过', '失败', '未测'].map((state) => [state, browser.cases.filter((item) => item.status === state).length]));
}

async function testBrowser(name, executable, testFixtures, bundle) {
  const browserResult = result.executableResults[name] = { cases: [], exceptions: [] };
  if (!await access(executable).then(() => true, () => false)) {
    browserResult.unavailable = '本机未找到浏览器';
    return;
  }
  const profile = await mkdtemp(join(artifacts, name + '-profile-'));
  let browser;
  try {
    browser = await launch(executable, profile);
    browserResult.version = browser.version;
    console.log(name + ' ' + browser.version.product);
    for (const spec of selectedCases) {
      ai.mode = 'success';
      ai.cors = true;
      ai.requests.length = 0;
      const item = { id: spec.id, operation: spec.operation, expected: spec.expected, checks: [],
        owner: spec.options.owner ?? '待定位', severity: spec.options.severity ?? '中' };
      const exceptions = [];
      let instance = browser;
      let page;
      let context;
      let durableProfile;
      const started = performance.now();
      const evidence = (suffix) => join(artifacts, name + '-' + spec.id + '-' + suffix + '.png');
      try {
        if (spec.options.persistent) {
          durableProfile = await mkdtemp(join(artifacts, name + '-durable-'));
          instance = await launch(executable, durableProfile);
        }
        if (!spec.options.persistent && !spec.options.noTab) context = await instance.context();
        if (!spec.options.noTab) page = await instance.page(context, { offlineTranslator: true, ...spec.options }, exceptions);
        await spec.run({
          page, browser: instance, context, exceptions, cache: commonCache, bundle, ai, evidence,
          fixtures: testFixtures, polishFixture,
          browserExceptions: browserResult.exceptions,
          check(label, pass, actual) { item.checks.push({ label, pass: Boolean(pass), actual }); },
          skip(reason, actual) { item.skipped = { reason, actual }; },
          async reopen() {
            if (!spec.options.persistent) throw new Error('当前用例没有持久化用户目录');
            page.close();
            await instance.shutdown();
            instance = await launch(executable, instance.profile);
            page = await instance.page(undefined, { offlineTranslator: true, ...spec.options }, exceptions);
            return page;
          }
        });
      } catch (error) {
        item.error = error.message;
        if (page) item.dom = await page.eval(() => ({
          url: location.href, title: document.title, visibleText: document.querySelector('main')?.innerText.slice(0, 550)
        })).catch(() => null);
      } finally {
        const failed = item.error || item.checks.some((check) => !check.pass) || !item.checks.length;
        item.status = item.skipped ? '未测' : failed ? '失败' : '通过';
        if (page && item.status !== '通过') {
          const file = evidence('result');
          await page.shot(file).then(() => { item.screenshot = file; }).catch(() => {});
        }
        if (exceptions.length) browserResult.exceptions.push(...exceptions.map((error) => ({ id: spec.id, error })));
        if (ai.requests.length) item.aiRequests = structuredClone(ai.requests);
        item.ms = Math.round(performance.now() - started);
        browserResult.cases.push(item);
        page?.close();
        if (spec.options.persistent && instance !== browser) await instance.shutdown();
        if (durableProfile) await cleanProfile(durableProfile);
        if (context) await browser.control.send('Target.disposeBrowserContext', { browserContextId: context }).catch(() => {});
        console.log(name, spec.id, item.status, item.error ?? item.skipped?.reason ?? '');
        await flush();
      }
    }
    browserResult.totals = summarize(browserResult);
    console.log(name, JSON.stringify(browserResult.totals));
  } finally {
    await browser?.shutdown();
    await cleanProfile(profile);
  }
}

try {
  if (!options.includes('--skip-build')) await build({ configLoader: 'runner', build: { outDir } });
  const index = await readFile(join(outDir, 'index.html'), 'utf8');
  const entries = [...index.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.js)"/g)].map((match) => match[1]);
  const bytes = (await Promise.all(entries.map(async (file) => gzipSync(await readFile(join(outDir, file)), { level: 6 }).length)))
    .reduce((total, size) => total + size, 0);
  const bundle = result.bundle = { entries, bytes };
  const testFixtures = await fixtures(cache);
  if (preparePolish) polishFixture = await preparePolish(testFixtures, outDir);
  previewServer = await preview({
    configLoader: 'runner', build: { outDir }, preview: { host: '127.0.0.1', port: 5181, strictPort: true }
  });
  ai = await mockAi();
  for (const [name, executable] of executables) {
    try { await testBrowser(name, executable, testFixtures, bundle); }
    catch (error) {
      result.errors.push({ browser: name, error: error.message });
      console.error(name, error.message);
    }
  }
} catch (error) {
  result.errors.push({ error: error.message });
  console.error(error);
} finally {
  try {
    await ai?.close();
    await polishFixture?.close();
    if (previewServer) {
      previewServer.httpServer.closeAllConnections();
      await previewServer.close();
    }
  } finally {
    result.finishedAt = new Date().toISOString();
    await flush();
  }
}

console.log('证据目录：' + artifacts);
const browserRuns = Object.values(result.executableResults);
if (result.errors.length || !browserRuns.some((browser) => browser.cases.length) || browserRuns.some((browser) =>
  browser.unavailable && selection !== 'all' ||
  browser.cases.some((item) => item.status !== '通过'))) process.exitCode = 1;

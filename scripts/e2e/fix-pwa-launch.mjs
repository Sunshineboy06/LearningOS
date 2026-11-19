import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { launch, until } from './full-browser.mjs';

const url = 'http://localhost:5180/';
const cache = resolve('scripts/.cache/fix-pwa-launch');
await mkdir(cache, { recursive: true });
const output = await mkdtemp(join(cache, 'run-'));
const baselineDir = process.argv.find((arg) => arg.startsWith('--baseline-dir='))?.slice('--baseline-dir='.length);
const baselining = Boolean(baselineDir);
const install = process.argv.includes('--installed');
const name = process.argv.includes('--browser=chrome') ? 'chrome' : 'edge';
const executable = name === 'chrome'
  ? process.env.VERIFY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : process.env.VERIFY_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = await mkdtemp(join(output, name + '-profile-'));
const result = { browser: name, baselining, install, checks: [] };
const fixtureName = 'Learning OS PWA QA ' + basename(output);
const manifestId = new URL('./?pwa-qa=' + basename(output), url).href;
const manifestHash = createHash('sha256').update(manifestId).digest();
const appId = createHash('sha256').update(manifestHash).digest('hex').slice(0, 32)
  .replace(/[0-9a-f]/g, (digit) => 'abcdefghijklmnop'[parseInt(digit, 16)]);
let browser, server, page, installed;

function check(label, pass, details) {
  result.checks.push({ label, pass: Boolean(pass), details });
  console.log(label, JSON.stringify({ pass: Boolean(pass), details }));
}

async function serve(outDir) {
  server = await preview({
    configLoader: 'runner', build: { outDir },
    preview: { host: 'localhost', port: 5180, strictPort: true }
  });
}

async function stop() {
  if (!server) return;
  server.httpServer.closeAllConnections();
  await server.close();
  server = undefined;
}

async function closeBrowser() {
  page?.close();
  page = undefined;
  await browser?.shutdown();
  browser = undefined;
}

async function openApp() {
  browser = await launch(executable, profile, {
    headless: false, appUrl: url, appId: installed ? appId : undefined, pwaAutomation: install
  });
  result.version = browser.version.product;
  const target = await until(async () => {
    const { targetInfos } = await browser.control.send('Target.getTargets');
    return targetInfos.find((info) => info.type === 'page');
  }, '应用窗口');
  page = await browser.attach(target.targetId, { appOrigin: url }, []);
  await page.send('Emulation.clearDeviceMetricsOverride');
}

const state = () => page.eval(async () => {
  const reg = await navigator.serviceWorker?.getRegistration();
  return {
    url: location.href,
    title: document.title,
    standalone: matchMedia('(display-mode: standalone)').matches,
    shelf: !!document.querySelector('.shelf'),
    body: document.body?.innerText.slice(0, 150),
    marker: document.querySelector('meta[name=fixture-build]')?.content ?? 'A',
    paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
    theme: document.querySelector('meta[name=theme-color]')?.content,
    activated: navigator.serviceWorker?.controller?.state,
    workerStart: performance.getEntriesByType('navigation')[0]?.workerStart,
    installing: !!reg?.installing,
    waiting: !!reg?.waiting,
    shells: (await globalThis.caches?.keys() ?? []).filter((key) => key.startsWith('lo-shell-'))
  };
});

async function windowColor(label) {
  const capture = fileURLToPath(new URL('./pwa-window-color.ps1', import.meta.url));
  const screenshot = join(output, label + '-window.png');
  const script = await readFile(capture, 'utf8');
  const command = `& { ${script}\n} -BrowserPid ${browser.pid} -Screenshot '${screenshot.replaceAll("'", "''")}'`;
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  return until(() => {
    try {
      const stdout = execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded
      ], { windowsHide: true, timeout: 5000, encoding: 'utf8', stdio: 'pipe' });
      return stdout.trim() || false;
    } catch (error) {
      if (error.status === 1 && !error.stderr) return false;
      throw error;
    }
  }, '读取应用窗口标题栏像素');
}

async function offlineOpen(label, marker) {
  await stop();
  await closeBrowser();
  const refused = await fetch(url, { signal: AbortSignal.timeout(1500) }).then(() => false,
    (error) => error.cause?.code === 'ECONNREFUSED');
  await openApp();
  const actual = await until(async () => {
    const value = await state();
    return value.shelf && value;
  }, '停服后挂载书架', 4000).catch(state);
  const frame = await windowColor(label);
  check(label, refused && actual.shelf && actual.marker === marker && actual.standalone &&
    actual.activated === 'activated' && actual.workerStart > 0 &&
    actual.paper === actual.theme && (!installed || actual.theme === frame),
  { refused, ...actual, frame });
  await page.shot(join(output, label + '.png')).catch(() => {});
}

try {
  const a = join(output, 'build-A');
  const b = join(output, 'build-B');
  async function writeFixtureManifest(dir) {
    const path = join(dir, 'manifest.webmanifest');
    const manifest = JSON.parse(await readFile(path, 'utf8'));
    // A unique ID and name avoid colliding with any browser or Windows app.
    await writeFile(path, JSON.stringify({ ...manifest, id: manifestId, name: fixtureName, short_name: fixtureName }));
  }
  let publicDir;
  if (install) {
    publicDir = join(output, 'fixture-public');
    await cp('public', publicDir, { recursive: true });
    await writeFixtureManifest(publicDir);
  }
  const compile = (outDir, marker) => build({
    publicDir, configLoader: 'runner', logLevel: 'error', build: { outDir },
    plugins: marker ? [{
      name: 'fix-pwa-launch-fixture',
      transformIndexHtml() { return [{ tag: 'meta', attrs: { name: 'fixture-build', content: marker } }]; },
      transform(source, id) {
        if (id.replaceAll('\\', '/').endsWith('/src/main.ts')) {
          return source + '\nconsole.info(' + JSON.stringify('pwa launch fixture ' + marker) + ');';
        }
      }
    }] : []
  });
  if (baselineDir) {
    for (const [source, destination] of [['build-A', a], ['build-B', b]]) {
      await cp(join(baselineDir, source), destination, { recursive: true });
      const list = JSON.parse(await readFile(join(destination, 'precache.json'), 'utf8'));
      if (list.integrity) throw new Error('对照组需要修复前无完整性校验的构建产物');
      if (install) await writeFixtureManifest(destination);
    }
  } else {
    await compile(a);
    await compile(b, 'B');
  }
  const html = await readFile(join(b, 'index.html'), 'utf8');
  const asset = html.match(/<script\b[^>]*src="\.\/([^"]+\.js)"/)?.[1];
  if (!asset) throw new Error('找不到构建 B 的入口脚本');
  const listA = JSON.parse(await readFile(join(a, 'precache.json'), 'utf8'));
  const listB = JSON.parse(await readFile(join(b, 'precache.json'), 'utf8'));
  result.versions = [listA.version, listB.version];

  await serve(a);
  await openApp();
  await page.wait('.shelf', 8000);
  await until(() => page.eval(() => navigator.serviceWorker.controller?.state === 'activated'), '构建 A 接管');
  if (install) {
    await browser.pwa('PWA.install', { manifestId, installUrlOrBundleUrl: url });
    installed = true;
    await browser.pwa('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
    await browser.pwa('PWA.getOsAppState', { manifestId });
    result.installedApp = { manifestId, appId };
  }
  await offlineOpen('complete-A', 'A');

  const assetPath = join(b, asset);
  const hiddenPath = join(output, 'withheld-entry.js');
  await rename(assetPath, hiddenPath);
  await serve(b);
  const fallback = await fetch(new URL(asset, url));
  check('missing-entry-served-as-html', fallback.ok && (await fallback.text()) === html,
    { asset, status: fallback.status, type: fallback.headers.get('Content-Type') });
  await page.eval(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
  const updateState = await until(async () => {
    const actual = await state();
    return !actual.installing && actual;
  }, '等待不完整的构建完成安装尝试', 8000);
  check('reject-incomplete-B', !updateState.waiting && updateState.shells.join() === 'lo-shell-' + listA.version,
    updateState);
  await offlineOpen('offline-after-incomplete-B', 'A');

  await rename(hiddenPath, assetPath);
  await closeBrowser();
  await serve(b);
  await openApp();
  if (!baselining) {
    await page.wait('.shelf', 8000);
    await page.eval(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
    await page.wait('.update-toast', 8000);
    const waiting = await state();
    check('keep-A-while-B-waits', waiting.waiting && waiting.shelf && waiting.marker === 'A', waiting);
    await page.click('.update-btn');
    await until(async () => {
      const actual = await state();
      return actual.marker === 'B' && actual.shelf;
    }, '完整构建 B 挂载', 8000);
  }
  await offlineOpen('complete-B', 'B');
  if (baselining) {
    const recovery = join(output, 'build-recovery');
    await closeBrowser();
    await compile(recovery, 'C');
    await serve(recovery);
    await openApp();
    await page.wait('.shelf', 8000);
    await page.eval(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
    await page.wait('.update-toast', 8000);
    await page.click('.update-btn');
    await until(async () => {
      const actual = await state();
      return actual.shelf && !actual.waiting && actual.shells.length === 1;
    }, '故障缓存完成更新', 8000);
    await offlineOpen('recovered-with-verified-C', 'C');
  } else {
    await page.eval(() => { location.hash = '#/settings'; });
    await page.wait('.theme-btn');
    for (const [theme, scheme] of [['书房', 'light'], ['薄荷', 'light'], ['晴紫', 'dark'], ['晨雾', 'dark']]) {
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await page.click('.theme-btn', theme);
      const actual = await state();
      const frame = await windowColor(theme + '-' + scheme);
      check('theme ' + theme + ' ' + scheme, actual.paper === actual.theme && (!installed || actual.theme === frame),
        { paper: actual.paper, meta: actual.theme, frame });
    }
  }
} catch (error) {
  result.error = error.message;
  console.error(error);
} finally {
  try {
    if (installed) {
      if (!browser) await openApp();
      await browser.pwa('PWA.uninstall', { manifestId });
      installed = false;
      result.uninstalled = await browser.pwa('PWA.getOsAppState', { manifestId }).then(
        () => false, (error) => error.message.includes('Unknown web-app manifest id')
      );
    }
  } finally {
    await stop();
    await closeBrowser();
    await writeFile(join(output, 'results.json'), JSON.stringify(result, null, 2) + '\n');
    if (!installed) {
      const profilePath = await realpath(profile);
      if (dirname(profilePath) !== await realpath(output)) throw new Error('测试配置目录超出当前证据目录');
      await rm(profilePath, { recursive: true, maxRetries: 5, retryDelay: 200 });
    }
    console.log('证据目录', output);
  }
}
if (result.error || (install && !result.uninstalled) || result.checks.some((item) => !item.pass)) process.exitCode = 1;

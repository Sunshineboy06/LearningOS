// F7 visual verification: narrow (819x614 @1.25 = 1024px@125%) compact-top logo must not cover
// the first word-card header "app"; desktop 1280x800 and 1440x900 layouts stay intact.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const REPO = process.cwd();
const SERVE_ROOT = process.env.LO_SERVE_ROOT ? path.resolve(process.env.LO_SERVE_ROOT) : REPO;
const EV = path.join(REPO, 'docs/reports/personal-agent-234-DeepSeek-rework-r4');
const TMP = path.join(os.tmpdir(), 'lo-r4-rework-deepseek-logo');
const CHROME = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
const PORTS = { vite: 5580, cdp: 5582, data: 5583, gateway: 5584 };
const BASE = `http://127.0.0.1:${PORTS.vite}/`;
process.env.LO_CDP_PORT = String(PORTS.cdp);
const { newPage, sleep } = await import('../walk/cdp.mjs');

fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(path.join(EV, 'logs'), { recursive: true });
function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (v) => { socket.destroy(); resolve(v); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(800, () => done(false));
  });
}
async function waitPort(port, wantOpen, timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if ((await portOpen(port)) === wantOpen) return true;
    await sleep(150);
  }
  return false;
}
function killTree(proc) {
  return new Promise((resolve) => {
    if (!proc || !proc.pid) return resolve();
    const k = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    k.once('exit', () => resolve());
    k.once('error', () => resolve());
  });
}

const PRE_SCRIPT = `(() => {
  try {
    localStorage.setItem('lo.onboarding', JSON.stringify({ version: 2, done: true, path: 'english', at: Date.now() }));
    localStorage.setItem('lo.whatsNewSeen', '319.0.3');
    localStorage.setItem('lo.voice', 'test-en');
  } catch (e) {}
})();`;

const RECT_FN = `const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1) }; };
const intersects = (a, b) => Boolean(a && b && !(a.right <= b.x || a.x >= b.right || a.bottom <= b.y || a.y >= b.bottom));`;

function rect(el) { return el ? el.getBoundingClientRect() : null; }

const report = { generatedAt: new Date().toISOString(), checks: [], failures: [], pageErrors: [] };
function check(name, pass, detail = '') {
  report.checks.push({ name, pass: Boolean(pass), detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${name} :: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  if (!pass) report.failures.push(name);
}

let vite = null;
let chrome = null;
let page = null;
try {
  if (!fs.existsSync(CHROME)) throw new Error(`chromium missing: ${CHROME}`);
  for (const p of Object.values(PORTS)) if (await portOpen(p)) throw new Error(`port ${p} busy`);
  const logFile = path.join(EV, 'logs', 'logo-vite.log');
  const logFd = fs.openSync(logFile, 'w');
  vite = spawn(process.execPath, [path.join(SERVE_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(PORTS.vite), '--mode', 'development', '--strictPort', '--config', path.join(SERVE_ROOT, 'docs/reports/personal-agent-234-DeepSeek-rework-r4/isolated.config.ts')], {
    cwd: SERVE_ROOT,
    env: { ...process.env, LO_DATA_PORT: String(PORTS.data), LO_GATEWAY_PORT: String(PORTS.gateway) },
    stdio: ['ignore', logFd, logFd],
    windowsHide: true
  });
  if (!(await waitPort(PORTS.vite, true, 30000))) throw new Error('vite did not listen');
  const profileDir = path.join(TMP, 'profile');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });
  const chromeLog = path.join(EV, 'logs', 'logo-chrome.log');
  const chromeFd = fs.openSync(chromeLog, 'w');
  chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', `--remote-debugging-port=${PORTS.cdp}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profileDir}`, '--window-size=1280,800', 'about:blank'], {
    cwd: REPO,
    stdio: ['ignore', chromeFd, chromeFd],
    windowsHide: true
  });
  if (!(await waitPort(PORTS.cdp, true, 20000))) throw new Error('chrome CDP did not listen');

  page = await newPage({ width: 1280, height: 800 });
  await page.addPreScript(PRE_SCRIPT);
  await page.goto(`${BASE}#/words`);
  await page.waitFor(() => document.readyState === 'complete' && Boolean(document.body?.innerText), { timeout: 30000, label: 'app ready' });
  await sleep(1200);
  const overlay = await page.eval(`(() => { const el = document.querySelector('vite-error-overlay'); return el ? (el.shadowRoot?.textContent || el.textContent || 'vite-error-overlay').slice(0, 300) : ''; })()`);
  check('Vite 页面无错误覆盖层', !overlay, overlay);
  if (await page.eval(`Boolean(document.querySelector('[aria-label="关闭更新说明"]'))`)) {
    await page.eval(`document.querySelector('[aria-label="关闭更新说明"]').click(); true`);
    await sleep(500);
  }
  // Seed the same synthetic wordbook as the acceptance screenshot (app / will / judgment / address).
  const seeded = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    for (const word of ['address', 'judgment', 'wil', 'APP', 'record']) {
      const r = await lib.lookup(word);
      if (r.entry) await lib.saveWord(r.entry, { articleId: 'probe-narrow', articleTitle: 'Probe', sentence: 'Synthetic sentence for ' + word });
    }
    const all = await lib.listSavedWords();
    return all.map((w) => w.word);
  })()`);
  check('合成词本种子写入（含 APP）', Array.isArray(seeded) && seeded.some((w) => String(w).toLowerCase() === 'app'), seeded);

  // --- Narrow 819x614 @ DPR 1.25 (1024px @125%) ---
  await page.cdp.send('Emulation.setDeviceMetricsOverride', { width: 819, height: 614, deviceScaleFactor: 1.25, mobile: false });
  await page.eval(`location.hash = '#/'; true`);
  await sleep(500);
  await page.eval(`location.hash = '#/words'; true`);
  await sleep(1400);
  const narrowTop = await page.eval(`(() => {
    ${RECT_FN}
    const top = document.querySelector('.compact-top');
    const logo = document.querySelector('.logo-ball');
    const cards = [...document.querySelectorAll('.word-card, .card')];
    const appCard = cards.find((el) => (el.innerText || '').toLowerCase().startsWith('app')) || cards[cards.length - 1];
    return { vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio, scrollY, compact: Boolean(top), topPos: top ? getComputedStyle(top).position : null, top: rect(top), logo: rect(logo), card: rect(appCard), intersect: intersects(rect(logo), rect(appCard)) };
  })()`);
  check('819×614@1.25：compact 顶栏存在且已取消吸顶（position: relative）', narrowTop.compact && narrowTop.topPos === 'relative', narrowTop);
  await page.screenshot(path.join(EV, 'new-UI-Q07-125pct-top.png'));

  const scrolled = await page.eval(`(() => {
    ${RECT_FN}
    const card = [...document.querySelectorAll('.word-card, .card')].find((el) => (el.innerText || '').toLowerCase().startsWith('app'));
    if (!card) return null;
    const before = card.getBoundingClientRect();
    window.scrollTo(0, window.scrollY + before.top - 8);
    return { scrollY, cardTop: card.getBoundingClientRect().top };
  })()`);
  await sleep(500);
  const narrowScrolled = await page.eval(`(() => {
    ${RECT_FN}
    const card = [...document.querySelectorAll('.word-card, .card')].find((el) => (el.innerText || '').toLowerCase().startsWith('app'));
    const head = card ? [...card.querySelectorAll('*')].find((el) => el.children.length === 0 && /^app$/i.test((el.textContent || '').trim())) : null;
    const logo = document.querySelector('.logo-ball');
    const top = document.querySelector('.compact-top');
    const logoEl = logo && logo.getBoundingClientRect().width > 0 && logo.getBoundingClientRect().bottom > 0 ? logo : null;
    const internalApp = card ? [...card.querySelectorAll('*')].find((el) => el.children.length === 0 && /^app$/i.test((el.textContent || '').trim())) : null;
    return {
      scrollY, vw: innerWidth, vh: innerHeight,
      top: rect(top), logo: rect(logo), logoVisible: Boolean(logoEl),
      card: rect(card), head: rect(internalApp),
      intersect: intersects(rect(logo), rect(internalApp)),
      headInViewport: Boolean(internalApp) && internalApp.getBoundingClientRect().top >= 0 && internalApp.getBoundingClientRect().bottom <= innerHeight
    };
  })()`);
  check('819×614@1.25 滚动后：悬浮 Logo 与首张词卡词头“app”不相交且词头完整可见',
    Boolean(narrowScrolled) && narrowScrolled.head && !narrowScrolled.logoVisible && !narrowScrolled.intersect && narrowScrolled.headInViewport,
    narrowScrolled);
  await page.screenshot(path.join(EV, 'new-UI-Q07-125pct-long-word.png'));

  // --- Desktop 1280x800 ---
  await page.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await page.eval(`location.hash = '#/'; true`);
  await sleep(500);
  await page.eval(`location.hash = '#/words'; true`);
  await sleep(1400);
  const desktop1280 = await page.eval(`(() => {
    ${RECT_FN}
    const topbar = document.querySelector('.topbar');
    const side = document.querySelector('.side-nav');
    const brand = document.querySelector('.brand');
    const cards = [...document.querySelectorAll('.word-card, .card')];
    const first = cards[0];
    return {
      vw: innerWidth, vh: innerHeight,
      compactTop: Boolean(document.querySelector('.compact-top')),
      topbar: rect(topbar), side: rect(side), brand: rect(brand), firstCard: rect(first),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      brandOverCard: intersects(rect(brand), rect(first))
    };
  })()`);
  check('1280×800 桌面布局正常：顶栏/侧栏存在、无 compact 顶栏、无横向溢出',
    desktop1280.vw === 1280 && desktop1280.vh === 800 && !desktop1280.compactTop && desktop1280.topbar && desktop1280.side &&
      !desktop1280.overflow && !desktop1280.brandOverCard,
    desktop1280);
  await page.screenshot(path.join(EV, 'new-UI-Q07-1280x800.png'));

  // --- Desktop 1440x900 ---
  await page.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  const desktop1440 = await page.eval(`(() => {
    ${RECT_FN}
    const topbar = document.querySelector('.topbar');
    const side = document.querySelector('.side-nav');
    const brand = document.querySelector('.brand');
    const cards = [...document.querySelectorAll('.word-card, .card')];
    return {
      vw: innerWidth, vh: innerHeight,
      compactTop: Boolean(document.querySelector('.compact-top')),
      topbar: rect(topbar), side: rect(side), brand: rect(brand), firstCard: rect(cards[0]),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      brandOverCard: intersects(rect(brand), rect(cards[0]))
    };
  })()`);
  check('1440×900 桌面布局正常：顶栏/侧栏存在、无 compact 顶栏、无横向溢出',
    desktop1440.vw === 1440 && desktop1440.vh === 900 && !desktop1440.compactTop && desktop1440.topbar && desktop1440.side &&
      !desktop1440.overflow && !desktop1440.brandOverCard,
    desktop1440);
  await page.screenshot(path.join(EV, 'new-UI-Q07-1440x900.png'));

  report.pageErrors = page.exceptions.slice();
  check('走查期间无未捕获页面异常', report.pageErrors.length === 0, report.pageErrors.join(' | ').slice(0, 300));
} catch (error) {
  report.error = String(error?.stack || error);
  check('脚本执行无异常', false, String(error?.message || error));
} finally {
  try { if (page) await page.close(); } catch {}
  await Promise.all([killTree(chrome), killTree(vite)]);
  await Promise.all(Object.values(PORTS).map((p) => waitPort(p, false, 8000)));
  fs.writeFileSync(path.join(EV, 'logo-overlap-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nDONE pass=${report.checks.filter((c) => c.pass).length}/${report.checks.length}`);
  process.exit(report.failures.length > 0 ? 1 : 0);
}
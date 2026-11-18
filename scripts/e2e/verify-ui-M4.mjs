import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { preview } from 'vite';

const cache = resolve('scripts/.cache/verify-ui-M4');
const build = resolve('scripts/.cache/verify-M3b-build');
const chrome = process.env.VERIFY_M4_CHROMIUM ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = 'http://127.0.0.1:5181';
const sentence = 'Psychologists call this kind of effortful retrieval a desirable difficulty, because the extra work helps memory rather than harming it.';
const results = { routes: {}, interactions: {}, exceptions: [], harnessFailures: [] };

async function until(read, description, timeout = 8000) {
  const end = performance.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await delay(25);
  } while (performance.now() < end);
  throw new Error('Timed out: ' + description);
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((fulfill, reject) => {
    socket.addEventListener('open', fulfill, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const events = new Map();
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (!reply.id) return events.get(reply.method)?.(reply.params);
    const callback = pending.get(reply.id);
    pending.delete(reply.id);
    if (reply.error) callback?.reject(new Error(reply.error.message));
    else callback?.fulfill(reply.result);
  });
  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('CDP connection closed'));
    pending.clear();
  });
  return {
    on(method, callback) { events.set(method, callback); },
    close() { socket.close(); },
    send(method, params = {}) {
      const requestId = ++id;
      return new Promise((fulfill, reject) => {
        pending.set(requestId, { fulfill, reject });
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    }
  };
}

function instrument() {
  const state = self.uiM4 = { action: null, transitions: 0 };
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = (...args) => {
    state.transitions++;
    return start(...args);
  };
  Object.defineProperty(self, 'Translator', {
    configurable: true,
    value: { availability: () => new Promise(() => {}) }
  });
  addEventListener('click', (event) => {
    if (state.action) state.action.click = {
      tag: event.target.tagName, block: event.target.closest('[data-block-index]')?.dataset.blockIndex,
      x: event.clientX, y: event.clientY
    };
  }, true);
  function observe() {
    const action = state.action;
    if (action) {
      const heading = document.querySelector('main h1, main .article-title');
      const elapsed = performance.now() - action.start;
      if (action.route) {
        const visible = heading && heading.getBoundingClientRect().width > 0;
        const label = visible ? heading.textContent.trim() : '';
        action.frames.push({ elapsed, label });
        if (label.includes(action.route)) action.visible ??= elapsed;
      }
      for (const [key, selector] of Object.entries(action.selectors)) {
        const el = document.querySelector(selector);
        if (el?.getBoundingClientRect().width > 0) action[key] ??= elapsed;
      }
    }
    requestAnimationFrame(observe);
  }
  requestAnimationFrame(observe);
}

async function suite(browser, port) {
  const selectors = {
    word: '#word-card-headword',
    wordLoading: '[aria-label="正在加载释义卡片"], .word-card .card-status',
    toolbar: '[aria-label="选区操作"]',
    card: '[aria-label="译文卡片"]',
    cardLoading: '[aria-label="正在加载译文卡片"], [aria-label="正在翻译"]',
    guide: '.translation-card .no-ai-title'
  };
  for (const mode of [
    { name: 'desktop', width: 1280, height: 900 },
    { name: 'desktop-reduce', width: 1280, height: 900, reduce: true, routesOnly: true },
    { name: 'mobile', width: 375, height: 812 },
    { name: 'mobile-reduce', width: 375, height: 812, reduce: true, routesOnly: true },
    { name: 'slow-3g', width: 1280, height: 900, slow: true }
  ]) {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const target = await until(async () => {
      const pages = await fetch('http://127.0.0.1:' + port + '/json/list').then((res) => res.json());
      return pages.find((candidate) => candidate.id === targetId);
    }, 'new Chrome tab');
    const page = await connect(target.webSocketDebuggerUrl);
    const { send } = page;
    const evaluate = async (fn, ...args) => {
      const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    const wait = (selector, ms) => until(() => evaluate((key) => !!document.querySelector(key), selector), selector, ms);
    const capture = async (name) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(join(cache, mode.name + '-' + name + '.png'), Buffer.from(data, 'base64'));
    };
    const begin = (target, watch) => evaluate((route, selectors) => {
      self.uiM4.action = { start: performance.now(), route, selectors, frames: [] };
    }, target, watch);
    const action = () => evaluate(() => self.uiM4.action);
    const mouse = (type, point, extra) => send('Input.dispatchMouseEvent', { type, ...point, ...extra });
    async function click(point) {
      await mouse('mouseMoved', point);
      await mouse('mousePressed', point, { button: 'left', buttons: 1, clickCount: 1 });
      await mouse('mouseReleased', point, { button: 'left', clickCount: 1 });
    }
    async function clickElement(selector, navigation = false) {
      const point = await until(() => evaluate((selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const { x, y, width, height } = el.getBoundingClientRect();
        const point = { x: x + width / 2, y: y + height / 2 };
        return el.contains(document.elementFromPoint(point.x, point.y)) ? point : null;
      }, selector), selector + ' hit target');
      if (navigation) await evaluate((selector) => document.querySelector(selector).click(), selector);
      else await click(point);
    }
    async function textPoints(text) {
      return evaluate((text) => {
        for (const block of document.querySelectorAll('article [data-block-index]')) {
          const node = document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode();
          const start = node?.data.indexOf(text) ?? -1;
          if (start < 0) continue;
          block.scrollIntoView({ block: 'center', behavior: 'instant' });
          const rect = (index, edge) => {
            const range = document.createRange();
            range.setStart(node, index);
            range.setEnd(node, index + 1);
            const box = range.getBoundingClientRect();
            return {
              x: edge === 'left' ? box.left + 0.45 : edge === 'right' ? box.right - 0.45 : (box.left + box.right) / 2,
              y: box.y + box.height / 2
            };
          };
          return [rect(start, 'left'), rect(start + text.length - 1, 'right'), rect(start + Math.floor(text.length / 2))];
        }
        return null;
      }, text);
    }
    try {
      for (const domain of ['Page', 'Runtime', 'Network']) await send(domain + '.enable');
      await send('Page.bringToFront');
      page.on('Runtime.exceptionThrown', ({ exceptionDetails }) => results.exceptions.push({ mode: mode.name, error: exceptionDetails.exception?.description ?? exceptionDetails.text }));
      await send('Network.setCacheDisabled', { cacheDisabled: true });
      await send('Emulation.setDeviceMetricsOverride', { width: mode.width, height: mode.height, deviceScaleFactor: 1, mobile: mode.width === 375 });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: mode.reduce ? 'reduce' : 'no-preference' }] });
      await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + instrument.toString() + ')()' });
      await send('Page.navigate', { url: origin + '/' });
      await wait('.shelf button h3');
      if (!mode.slow) {
        const routeResults = results.routes[mode.name] = [];
        for (const [hash, label] of [['words', '词本'], ['review', '复习'], ['settings', '设置'], ['', '今天读点什么']]) {
          await begin(label, {});
          const nav = mode.width === 375 ? '.bottom-tabs' : '.pill-nav';
          await clickElement(nav + ' a[href="#/' + hash + '"]', true);
          await until(async () => (await action()).visible !== undefined, label);
          await delay(280);
          const timing = await action();
          routeResults.push({
            label, ms: timing.visible, frames: timing.frames.length,
            blankFrames: timing.frames.filter((frame) => !frame.label).length,
            trace: timing.frames
          });
          await capture('route-' + (hash || 'library'));
        }
        results.routes[mode.name].transitions = await evaluate(() => self.uiM4.transitions);
        results[mode.name + '-transitions'] = results.routes[mode.name].transitions;
      }
      if (mode.routesOnly) continue;
      if (mode.slow) {
        await send('Network.emulateNetworkConditions', {
          offline: false, latency: 400, downloadThroughput: 50000, uploadThroughput: 50000, connectionType: 'cellular3g'
        });
      }
      await clickElement('.shelf button:has(h3)');
      await wait('[data-block-index="2"]', 30000);
      await delay(180);
      await evaluate(async () => { await document.fonts.ready; });
      const interactions = results.interactions[mode.name] = {};
      const memory = await until(async () => {
        const point = (await textPoints('memory'))?.[2];
        return point && await evaluate(({ x, y }) => {
          const caret = document.caretRangeFromPoint(x, y);
          const hit = document.elementFromPoint(x, y)?.closest('article [data-block-index]');
          return hit && caret?.startContainer.nodeType === Node.TEXT_NODE
            && caret.startContainer.data.slice(caret.startOffset - 4, caret.startOffset + 5).includes('memory');
        }, point) && point;
      }, 'word can receive a click');
      await begin(null, { word: selectors.word, loading: selectors.wordLoading });
      await click(memory);
      if (mode.slow) {
        await wait(selectors.wordLoading, 2500).then(() => capture('word-loading')).catch(() => {});
      }
      await until(() => evaluate(() => document.querySelector('.word-card')?.innerText.includes('记忆')), 'Chinese definition', mode.slow ? 40000 : 8000);
      interactions.word = { ...(await action()), headword: await evaluate(() => document.querySelector('#word-card-headword').textContent.trim()) };
      await delay(220);
      await capture('word');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      const [start, end] = await textPoints(sentence);
      await mouse('mouseMoved', start);
      await mouse('mousePressed', start, { button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 12; i++) {
        await mouse('mouseMoved', { x: start.x + (end.x - start.x) * i / 12, y: start.y + (end.y - start.y) * i / 12 }, { button: 'left', buttons: 1 });
      }
      await begin(null, { toolbar: selectors.toolbar });
      await mouse('mouseReleased', end, { button: 'left', clickCount: 1 });
      interactions.selection = await evaluate(() => getSelection().toString().trim());
      assert.equal(interactions.selection, sentence);
      await wait(selectors.toolbar, 16000);
      await delay(240);
      interactions.toolbar = (await action()).toolbar;
      await capture('toolbar');
      await begin(null, { card: selectors.card, loading: selectors.cardLoading, guide: selectors.guide });
      await clickElement(selectors.toolbar + ' button.is-primary');
      if (mode.slow) await wait(selectors.cardLoading, 5000).then(() => capture('translation-loading')).catch(() => {});
      await wait(selectors.guide, 12000);
      await delay(180);
      interactions.translation = {
        ...(await action()),
        guideText: await evaluate(() => document.querySelector('.no-ai-title').textContent),
        button: await evaluate(() => document.querySelector('.translation-card .btn-main').textContent.trim())
      };
      await capture('translation');
    } catch (error) {
      results.harnessFailures.push({ mode: mode.name, message: error.message, action: await action().catch(() => null) });
      await capture('failure').catch(() => {});
    } finally {
      page.close();
      await browser.send('Target.closeTarget', { targetId }).catch(() => {});
    }
  }
}

await mkdir(cache, { recursive: true });
const entryHtml = await readFile(join(build, 'index.html'), 'utf8');
const entries = [...entryHtml.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.js)"/g)].map((match) => match[1]);
const chunks = await Promise.all((await readdir(join(build, 'assets'))).filter((name) => /\.(?:m?js|css)$/.test(name)).map(async (name) => {
  const data = await readFile(join(build, 'assets', name));
  return { name, bytes: data.length, gzip: gzipSync(data).length, entry: entries.includes('assets/' + name) };
}));
results.bundle = { entries, entryGzip: chunks.filter((chunk) => chunk.entry).reduce((total, chunk) => total + chunk.gzip, 0), chunks };
const profile = await mkdtemp(join(cache, 'chrome-'));
const server = await preview({ configLoader: 'runner', build: { outDir: build }, preview: { host: '127.0.0.1', port: 5181, strictPort: true } });
const child = spawn(chrome, [
  '--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--disable-crash-reporter', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + profile
], { windowsHide: true, stdio: 'ignore' });
let browser;
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(/\r?\n/)[0], 'Chrome port');
  const info = await fetch('http://127.0.0.1:' + port + '/json/version').then((res) => res.json());
  browser = await connect(info.webSocketDebuggerUrl);
  results.browser = await browser.send('Browser.getVersion');
  await suite(browser, port);
} finally {
  if (browser) {
    await Promise.race([browser.send('Browser.close').catch(() => {}), delay(1000)]);
    browser.close();
  } else child.kill();
  server.httpServer.closeAllConnections();
  await server.close();
  console.log(JSON.stringify({ exceptions: results.exceptions, failures: results.harnessFailures }));
  await writeFile(join(cache, 'results.json'), JSON.stringify(results, null, 2));
}

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';

const origin = 'http://127.0.0.1:5181';
const cache = resolve('scripts/.cache');
const artifacts = join(cache, 'verify-M3b-evidence');
const chrome = process.env.VERIFY_M3B_CHROMIUM ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const title = 'Why the Words You Look Up Are the Words You Keep';
const sentence = 'Psychologists call this kind of effortful retrieval a desirable difficulty, because the extra work helps memory rather than harming it.';
const anotherSentence = 'Compare that with a word list.';
const card = '[aria-label="译文卡片"]';
const skeleton = '[aria-label="正在翻译"]';
const toolbar = '[aria-label="选区操作"]';
const closeButton = '.translation-card .close-btn';
const provider = 'https://api.deepseek.com/v1/chat/completions';
const results = { cases: {}, exceptions: [], consoleErrors: [], providerRequests: [] };
let phase = 'startup';

async function until(read, description, timeout = 5000) {
  const deadline = performance.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await delay(25);
  } while (performance.now() < deadline);
  throw new Error('Timed out waiting for ' + description);
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((fulfill, reject) => {
    socket.addEventListener('open', fulfill, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.id) {
      const callback = pending.get(reply.id);
      pending.delete(reply.id);
      if (reply.error) callback?.reject(new Error(reply.error.message));
      else callback?.fulfill(reply.result);
    } else {
      listeners.get(reply.method)?.(reply.params);
    }
  });
  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('CDP connection closed'));
    pending.clear();
  });
  return {
    on(method, callback) { listeners.set(method, callback); },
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

function instrumentPage(mode) {
  const calls = { availability: 0, create: 0 };
  self.verifyM3b = { calls, timings: {} };
  if (mode !== 'native') {
    const hang = () => new Promise(() => {});
    Object.defineProperty(self, 'Translator', {
      configurable: true,
      value: {
        availability() {
          calls.availability++;
          return mode === 'create' ? new Promise((done) => setTimeout(() => done('available'), 1150)) : hang();
        },
        create({ signal }) {
          calls.create++;
          signal.addEventListener('abort', () => { calls.createAborted = true; }, { once: true });
          return hang();
        }
      }
    });
  }
  addEventListener('click', (event) => {
    if (event.target.closest('[aria-label="选区操作"] button')?.textContent.trim() === '翻译') {
      self.verifyM3b.timings = { click: performance.now() };
    }
  }, true);
  new MutationObserver(() => {
    const event = self.verifyM3b.timings;
    if (event.click === undefined) return;
    if (document.querySelector('[aria-label="正在翻译"]')) event.loading ??= performance.now() - event.click;
    if (document.querySelector('.translation-card :is(.no-ai-box, .error-box, .translation-result)')) {
      event.result ??= performance.now() - event.click;
    }
  }).observe(document, { childList: true, subtree: true });
}

async function verify(page) {
  const send = page.send;
  const evaluate = async (fn, ...args) => {
    const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
    return reply.result.value;
  };
  const wait = (selector, timeout) => until(
    () => evaluate((selector) => Boolean(document.querySelector(selector)), selector),
    selector, timeout
  );
  const mouse = (type, point, options = {}) => send('Input.dispatchMouseEvent', { type, ...point, ...options });
  async function click(point) {
    await mouse('mouseMoved', point);
    await mouse('mousePressed', point, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', point, { button: 'left', clickCount: 1 });
  }
  async function clickElement(selector, label) {
    const point = await until(() => evaluate((selector, label) => {
      const element = [...document.querySelectorAll(selector)].find((el) => !label || el.textContent.trim() === label);
      if (!element) return null;
      element.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      const { x, y, width, height } = element.getBoundingClientRect();
      const point = { x: x + width / 2, y: y + height / 2 };
      return element.contains(document.elementFromPoint(point.x, point.y)) ? point : null;
    }, selector, label), label ?? selector);
    await click(point);
  }
  async function select(text, singleClick = false) {
    await wait('[data-block-index="2"]');
    const points = await evaluate(async (text) => {
      await document.fonts.ready;
      for (const block of document.querySelectorAll('article [data-block-index]')) {
        const node = document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode();
        const start = node?.data.indexOf(text) ?? -1;
        if (start < 0) continue;
        block.scrollIntoView({ block: 'center', behavior: 'instant' });
        const rect = (index) => {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          return range.getBoundingClientRect();
        };
        const first = rect(start);
        const last = rect(start + text.length - 1);
        const middle = rect(start + Math.floor(text.length / 2));
        const y = (r) => r.y + r.height / 2;
        return {
          start: { x: first.left + 0.45, y: y(first) },
          end: { x: last.right - 0.45, y: y(last) },
          middle: { x: middle.left + middle.width / 2, y: y(middle) }
        };
      }
      return null;
    }, text);
    assert.ok(points, 'Sample text not found: ' + text);
    if (singleClick) return click(points.middle);
    await mouse('mouseMoved', points.start);
    await mouse('mousePressed', points.start, { button: 'left', buttons: 1, clickCount: 1 });
    for (let step = 1; step <= 12; step++) {
      const x = points.start.x + (points.end.x - points.start.x) * step / 12;
      const y = points.start.y + (points.end.y - points.start.y) * step / 12;
      await mouse('mouseMoved', { x, y }, { button: 'left', buttons: 1 });
    }
    await mouse('mouseReleased', points.end, { button: 'left', clickCount: 1 });
    assert.equal(await evaluate(() => getSelection().toString().trim()), text, 'Mouse selection');
  }
  const screenshot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(artifacts, name + '.png'), Buffer.from(data, 'base64'));
  };
  let scriptId;
  let readerUrl;
  async function open(mode, width = 1280, height = 900) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 720 });
    if (scriptId) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
    const script = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: '(' + instrumentPage.toString() + ')(' + JSON.stringify(mode) + ')'
    });
    scriptId = script.identifier;
    await send('Page.navigate', { url: 'about:blank' });
    await until(() => evaluate(() => location.href === 'about:blank'), 'blank document');
    await send('Page.navigate', { url: origin + '/' });
    await wait('.shelf button h3');
    assert.equal(await evaluate(() => document.querySelector('.shelf button h3').textContent), title);
    await clickElement('.shelf button:has(h3)');
    await wait('[data-block-index="2"]');
    readerUrl = await evaluate(() => location.href);
  }
  const translate = async (text = sentence) => {
    await select(text);
    await clickElement(toolbar + ' button', '翻译');
  };
  const readCard = () => evaluate((card, skeleton) => {
    const element = document.querySelector(card);
    return {
      source: element?.querySelector('.source-text')?.textContent,
      title: element?.querySelector('.no-ai-title')?.textContent,
      action: element?.querySelector('.btn-main')?.textContent.trim(),
      error: element?.querySelector('[role="alert"]')?.textContent,
      translation: element?.querySelector('.translated-text')?.textContent,
      loading: Boolean(element?.querySelector(skeleton)),
      ...self.verifyM3b
    };
  }, card, skeleton);
  const terminal = () => until(async () => {
    const state = await readCard();
    return state.timings.result !== undefined && state;
  }, 'translation result', 24000);
  async function run(id, action) {
    phase = id;
    try {
      const actual = await action();
      results.cases[id] = { passed: true, actual };
    } catch (error) {
      results.cases[id] = { passed: false, error: error.message, dom: await readCard().catch(() => null) };
      await screenshot(id + '-failure').catch(() => {});
    }
    console.log(JSON.stringify({ id, ...results.cases[id] }));
  }
  function expectGuide(state, limit) {
    assert.equal(state.title, '翻译需要 AI');
    assert.equal(state.action, '前往设置 AI');
    assert.equal(state.loading, false);
    assert.ok(state.timings.result <= limit, 'Translation took ' + state.timings.result + ' ms');
  }
  async function settingsEvidence() {
    return evaluate(() => {
      const section = document.querySelector('#ai-section');
      const input = document.querySelector('#ai-api-key');
      return {
        hash: location.hash,
        focus: document.activeElement?.id,
        heading: section?.querySelector('h2')?.textContent,
        sectionTop: section?.getBoundingClientRect().top,
        inputTop: input?.getBoundingClientRect().top,
        inputBottom: input?.getBoundingClientRect().bottom,
        viewportHeight: innerHeight
      };
    });
  }
  async function invalidKey(evidenceFile) {
    await send('Page.navigate', { url: origin + '/#/settings' });
    try {
      await clickElement('#ai-section button', 'DeepSeek');
      await clickElement('#ai-api-key');
      await send('Input.insertText', { text: 'invalid-test-key' });
      await clickElement('#ai-section button', '保存');
      assert.ok(await evaluate(() => Boolean(localStorage.getItem('lo.ai'))));
      await send('Page.navigate', { url: readerUrl });
      await translate(anotherSentence);
      const state = await terminal();
      await screenshot(evidenceFile);
      return state;
    } finally {
      await send('Page.navigate', { url: origin + '/#/settings' });
      await clickElement('#ai-section button', '清除');
      const cleared = await evaluate(() => !localStorage.getItem('lo.ai') && document.querySelector('#ai-api-key')?.value === '');
      assert.ok(cleared, 'Test key cleanup');
      results.keyCleared = cleared;
    }
  }
  const isKeyError = (state) => state.error?.startsWith('API 密钥无效或没有权限，请到设置里检查') && state.action === '重试';

  await run('native', async () => {
    await open('native');
    results.nativeTranslator = await evaluate(async () => {
      const present = 'Translator' in self;
      if (!present) return { present };
      const start = performance.now();
      let timer;
      try {
        const value = await Promise.race([
          Translator.availability({ sourceLanguage: 'en', targetLanguage: 'zh' }),
          new Promise((done) => { timer = setTimeout(() => done('pending after 22 s'), 22000); })
        ]);
        return { present, value, ms: performance.now() - start };
      } catch (error) {
        return { present, error: String(error), ms: performance.now() - start };
      } finally {
        clearTimeout(timer);
      }
    });
    console.log(JSON.stringify({ nativeTranslator: results.nativeTranslator }));
    await translate();
    const state = await terminal();
    if (!state.translation) expectGuide(state, 21600);
    await screenshot('native');
    return state;
  });
  await run('01-first', async () => {
    await open('availability');
    assert.equal(await evaluate(() => localStorage.getItem('lo.ai')), null);
    await translate();
    await wait(skeleton);
    await screenshot('01-loading');
    const state = await terminal();
    await screenshot('01-guide');
    expectGuide(state, 21500);
    assert.equal(state.source, sentence);
    assert.ok(state.timings.loading !== undefined);
    assert.deepEqual(state.calls, { availability: 1, create: 0 });
    return state;
  });
  await run('02-repeat', async () => {
    await clickElement(closeButton);
    await translate(anotherSentence);
    const state = await terminal();
    expectGuide(state, 1000);
    assert.deepEqual(state.calls, { availability: 1, create: 0 });
    return state;
  });
  await run('03-refresh', async () => {
    await send('Page.reload');
    await until(() => evaluate(() => self.verifyM3b?.calls.availability === 0), 'new document after reload');
    await translate();
    const state = await terminal();
    expectGuide(state, 21500);
    assert.ok(state.timings.loading !== undefined);
    assert.deepEqual(state.calls, { availability: 1, create: 0 });
    return state;
  });
  await run('04-settings', async () => {
    await clickElement(card + ' .btn-main', '前往设置 AI');
    await until(async () => {
      const state = await settingsEvidence();
      return state.focus === 'ai-api-key' && state.sectionTop < 130 && state.inputTop >= 0;
    }, 'AI section scrolled into view and focused');
    await delay(450);
    const state = await settingsEvidence();
    await screenshot('04-settings');
    assert.equal(state.hash, '#/settings');
    assert.equal(state.focus, 'ai-api-key');
    assert.equal(state.heading, '语境释义 AI');
    assert.ok(state.inputBottom <= state.viewportHeight);
    return state;
  });
  await run('05-deepseek', async () => {
    const state = await invalidKey('05-deepseek');
    results.realDeepSeek = state;
    assert.ok(isKeyError(state), state.error ?? 'No error text');
    return state;
  });
  if (!results.cases['05-deepseek'].passed) {
    await run('05-controlled-401', async () => {
      const detail = 'Invalid API key (verification fixture)';
      const handled = [];
      const errors = [];
      page.on('Fetch.requestPaused', ({ requestId, request }) => {
        handled.push(request.method);
        const headers = {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'authorization, content-type',
          'content-type': 'application/json'
        };
        void send('Fetch.fulfillRequest', {
          requestId,
          responseCode: request.method === 'OPTIONS' ? 204 : 401,
          responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
          body: request.method === 'OPTIONS' ? '' : Buffer.from(JSON.stringify({ error: { message: detail } })).toString('base64')
        }).catch((error) => errors.push(error.message));
      });
      await send('Fetch.enable', { patterns: [{ urlPattern: provider }] });
      try {
        const state = await invalidKey('05-controlled-401');
        assert.ok(isKeyError(state), state.error ?? 'No error text');
        assert.ok(state.error.includes(detail));
        assert.ok(handled.includes('POST'));
        assert.deepEqual(errors, []);
        return { ...state, handled };
      } finally {
        await send('Fetch.disable');
      }
    });
  }
  await run('06-cancel', async () => {
    await open('availability');
    await translate();
    await wait(skeleton);
    const start = performance.now();
    await clickElement(closeButton);
    await until(() => evaluate((card) => !document.querySelector(card), card), 'closed card');
    const closedMs = performance.now() - start;
    await delay(1650);
    const stillClosed = await evaluate((card) => !document.querySelector(card), card);
    assert.ok(closedMs < 1000 && stillClosed);
    await translate(anotherSentence);
    const retry = await terminal();
    expectGuide(retry, 21500);
    assert.equal(retry.calls.availability, 2);
    return { closedMs, stillClosed, retry, exceptions: results.exceptions.filter((e) => e.phase === phase) };
  });
  await run('07-single-word', async () => {
    await clickElement(closeButton);
    await select('Psychologists');
    await delay(350);
    const selected = await evaluate((toolbar) => ({
      text: getSelection().toString(), toolbar: Boolean(document.querySelector(toolbar))
    }), toolbar);
    assert.deepEqual(selected, { text: 'Psychologists', toolbar: false });
    await select('memory', true);
    await wait('#word-card-headword');
    const wordCard = await until(() => evaluate(() => {
      const element = document.querySelector('.word-card');
      const text = element?.innerText.trim();
      return text?.includes('记忆') && text;
    }), 'word definition');
    await screenshot('07-single-word');
    assert.match(wordCard, /记忆/);
    return { selected, wordCard };
  });
  await run('08-mobile', async () => {
    await open('availability', 375, 812);
    await translate();
    const state = await terminal();
    await screenshot('08-mobile');
    expectGuide(state, 21500);
    assert.ok(state.timings.loading !== undefined);
    const layout = await evaluate(() => {
      const drawer = document.querySelector('.translation-card');
      const box = (element) => element.getBoundingClientRect().toJSON();
      const action = drawer.querySelector('.btn-main');
      const description = drawer.querySelector('.no-ai-desc');
      const body = drawer.querySelector('.card-body');
      const actionBox = box(action);
      return {
        viewport: { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth },
        mobile: drawer.classList.contains('is-mobile'), drawer: box(drawer),
        body: { clientWidth: body.clientWidth, scrollWidth: body.scrollWidth, bottom: box(body).bottom },
        action: actionBox, description: box(description), descriptionText: description.textContent.trim(),
        buttonHit: action.contains(document.elementFromPoint(actionBox.x + actionBox.width / 2, actionBox.y + actionBox.height / 2))
      };
    });
    assert.equal(layout.viewport.width, 375);
    assert.ok(layout.mobile && Math.abs(layout.drawer.bottom - layout.viewport.height) <= 1);
    assert.ok(layout.drawer.left >= 0 && layout.drawer.right <= 375 && layout.viewport.scrollWidth === 375);
    assert.ok(layout.body.scrollWidth <= layout.body.clientWidth && layout.buttonHit);
    assert.ok(layout.description.top >= layout.drawer.top && layout.action.bottom <= layout.body.bottom + 0.5);
    return { state, layout };
  });
  await run('extra-create', async () => {
    await open('create');
    await translate();
    await wait(skeleton);
    const state = await terminal();
    expectGuide(state, 21600);
    assert.ok(state.timings.result >= 20000);
    assert.deepEqual(state.calls, { availability: 1, create: 1, createAborted: true });
    return state;
  });
  phase = '09-console';
  results.cases[phase] = {
    passed: results.exceptions.length === 0 && results.consoleErrors.every((event) => event.source === 'network'),
    actual: { exceptions: results.exceptions.length, consoleErrors: results.consoleErrors.length }
  };
}

await mkdir(artifacts, { recursive: true });
const profile = await mkdtemp(join(cache, 'verify-M3b-chromium-'));
const server = await preview({
  configLoader: 'runner',
  build: { outDir: 'scripts/.cache/verify-M3b-build' },
  preview: { host: '127.0.0.1', port: 5181, strictPort: true }
});
const browser = spawn(chrome, [
  '--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--disable-crash-reporter', '--no-sandbox',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let browserLog = '';
browser.stderr?.on('data', (chunk) => { browserLog += chunk; });
browser.on('error', (error) => { browserLog += error.message; });
let page;
let browserControl;
try {
  const port = await until(async () => {
    if (browser.exitCode !== null) throw new Error('Chromium exited: ' + browserLog);
    return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(/\r?\n/)[0];
  }, 'Chromium DevTools port', 10000);
  const cdp = 'http://127.0.0.1:' + port;
  const metadata = await fetch(cdp + '/json/version').then((response) => response.json());
  browserControl = await connect(metadata.webSocketDebuggerUrl);
  results.browser = await browserControl.send('Browser.getVersion');
  console.log(JSON.stringify({ browser: results.browser.product }));
  const list = await fetch(cdp + '/json/list').then((response) => response.json());
  page = await connect(list.find((target) => target.type === 'page').webSocketDebuggerUrl);
  page.on('Runtime.exceptionThrown', ({ exceptionDetails: error }) => {
    results.exceptions.push({ phase, text: error.exception?.description ?? error.text });
  });
  page.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') results.consoleErrors.push({ phase, source: 'console', text: args.map((arg) => arg.value ?? arg.description).join(' ') });
  });
  page.on('Log.entryAdded', ({ entry }) => {
    if (entry.level === 'error') {
      results.consoleErrors.push({ phase, source: entry.source, text: entry.text, url: entry.url });
    }
  });
  const requests = new Map();
  page.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (request.url === provider) {
      const event = { phase, method: request.method, url: request.url };
      requests.set(requestId, event);
      results.providerRequests.push(event);
    }
  });
  page.on('Network.responseReceived', ({ requestId, response }) => {
    const event = requests.get(requestId);
    if (event) event.status = response.status;
  });
  page.on('Network.loadingFailed', ({ requestId, errorText, corsErrorStatus }) => {
    const event = requests.get(requestId);
    if (event) Object.assign(event, { errorText, corsErrorStatus });
  });
  for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await page.send(domain + '.enable');
  await verify(page);
  if (Object.values(results.cases).some((entry) => !entry.passed)) process.exitCode = 1;
} catch (error) {
  results.harnessError = error.stack;
  results.browserLog = browserLog;
  console.error(error);
  console.error(browserLog);
  process.exitCode = 1;
} finally {
  await writeFile(join(artifacts, 'results.json'), JSON.stringify(results, null, 2) + '\n');
  page?.close();
  if (browserControl) {
    await Promise.race([browserControl.send('Browser.close').catch(() => {}), delay(1000)]);
    browserControl.close();
  } else {
    browser.kill();
  }
  browser.stderr?.destroy();
  server.httpServer.closeAllConnections();
  await server.close();
}

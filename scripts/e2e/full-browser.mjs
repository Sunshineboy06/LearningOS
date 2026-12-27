import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const origin = 'http://127.0.0.1:5181';

export async function until(read, label, timeout = 3500) {
  const end = performance.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await sleep(35);
  } while (performance.now() < end);
  throw new Error('等待超时：' + label);
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const requests = new Map();
  const listeners = new Map();
  let next = 0;
  ws.addEventListener('message', ({ data }) => {
    const result = JSON.parse(data);
    if (result.id) {
      const request = requests.get(result.id);
      if (!request) return;
      requests.delete(result.id);
      clearTimeout(request.timer);
      if (result.error) request.reject(new Error(result.error.message));
      else request.resolve(result.result);
    } else {
      listeners.get(result.method)?.(result.params);
    }
  });
  ws.addEventListener('close', () => {
    for (const { reject, timer } of requests.values()) {
      clearTimeout(timer);
      reject(new Error('CDP 连接已关闭'));
    }
    requests.clear();
  });
  return {
    close: () => ws.close(),
    on: (event, listener) => listeners.set(event, listener),
    send(method, params = {}) {
      const id = ++next;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          requests.delete(id);
          reject(new Error('CDP 请求超时：' + method));
        }, 25000);
        requests.set(id, { resolve, reject, timer });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }
  };
}

function pageSetup({ date, speech, offlineTranslator }, appOrigin) {
  if (location.origin !== appOrigin) return;
  if (offlineTranslator) {
    Object.defineProperty(self, 'Translator', { configurable: true, value: { availability: async () => 'unavailable' } });
  }
  const boot = self.fullQa = { speech: [], firstFrame: null };
  requestAnimationFrame(() => {
    boot.firstFrame = { theme: document.documentElement.dataset.theme, background: getComputedStyle(document.documentElement).backgroundColor };
  });
  if (date) {
    const RealDate = Date;
    const started = performance.now();
    const now = () => new RealDate(date).getTime() + Math.floor(performance.now() - started);
    self.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [now()])); }
      static now() { return now(); }
    };
  }
  if (speech) {
    const voice = { voiceURI: 'fixture-en', name: 'Fixture English Natural', lang: 'en-US', default: true, localService: true };
    const synth = new EventTarget();
    Object.assign(synth, {
      paused: false,
      getVoices: () => [voice, { voiceURI: 'fixture-zh', name: 'Fixture Mandarin', lang: 'zh-CN' }],
      speak(utterance) { boot.speech.push({ name: 'speak', text: utterance.text, rate: utterance.rate, voice: utterance.voice?.voiceURI }); },
      pause() { this.paused = true; boot.speech.push({ name: 'pause' }); },
      resume() { this.paused = false; boot.speech.push({ name: 'resume' }); },
      cancel() { this.paused = false; boot.speech.push({ name: 'cancel' }); }
    });
    self.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(self, 'speechSynthesis', { configurable: true, value: synth });
  }
}

function pwaOverPipe(browser) {
  const [, , , input, output] = browser.stdio;
  let nextId = 0;
  let pending = '';
  const requests = new Map();
  input.on('error', () => {});
  output.setEncoding('utf8').on('data', (chunk) => {
    const messages = (pending + chunk).split('\0');
    pending = messages.pop();
    for (const message of messages) {
      const { id, result, error } = JSON.parse(message);
      requests.get(id)?.(error && new Error(error.message), result);
    }
  });
  return (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const finish = (error, result) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('CDP 管道请求超时：' + method)), 20000);
    requests.set(id, finish);
    input.write(JSON.stringify({ id, method, params }) + '\0', (error) => {
      if (error) finish(error);
    });
  });
}

export async function launch(executable, profile, { headless = true, appUrl, appId, pwaAutomation = false, disableGpu = true, extraArgs = [] } = {}) {
  await rm(join(profile, 'DevToolsActivePort'), { force: true });
  const proc = spawn(executable, [
    ...(headless ? ['--headless=new'] : []),
    ...(pwaAutomation ? ['--remote-debugging-pipe'] : []),
    ...(disableGpu ? ['--disable-gpu'] : []),
    ...extraArgs,
    '--disable-crash-reporter', '--no-sandbox', '--disable-background-networking',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    appId ? '--app-id=' + appId : appUrl ? '--app=' + appUrl : 'about:blank'
  ], { windowsHide: true, stdio: pwaAutomation
    ? ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']
    : ['ignore', 'ignore', 'pipe'] });
  const pwa = pwaAutomation ? pwaOverPipe(proc) : undefined;
  let log = '';
  proc.stderr.on('data', (bytes) => { log = (log + bytes.toString()).slice(-3000); });
  proc.on('error', (error) => { log += error.message; });
  let control;
  try {
    const port = await until(async () => {
      if (proc.exitCode !== null) throw new Error(log);
      const file = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
      return file.split(/\r?\n/)[0];
    }, '浏览器 DevTools 端口', 10000);
    const endpoint = 'http://127.0.0.1:' + port;
    const meta = await fetch(endpoint + '/json/version').then((response) => response.json());
    control = await connect(meta.webSocketDebuggerUrl);
    const version = await control.send('Browser.getVersion');
    async function attach(targetId, options, errors, browserContextId) {
      const target = await until(async () => {
        const tabs = await fetch(endpoint + '/json/list').then((response) => response.json());
        return tabs.find((tab) => tab.id === targetId);
      }, '浏览器标签页');
      return createPage(await connect(target.webSocketDebuggerUrl), targetId, options, errors, control, browserContextId);
    }
    return {
      version, control, attach, profile, pid: proc.pid, pwa,
      async context() { return (await control.send('Target.createBrowserContext')).browserContextId; },
      async page(context, options, errors) {
        const { targetId } = await control.send('Target.createTarget', { url: 'about:blank', browserContextId: context });
        return attach(targetId, options, errors, context);
      },
      async shutdown() {
        await Promise.race([control.send('Browser.close').catch(() => {}), sleep(1400)]);
        control.close();
        if (proc.exitCode === null) {
          await Promise.race([new Promise((resolve) => proc.once('exit', resolve)), sleep(2500)]);
        }
        if (proc.exitCode === null) proc.kill();
        proc.stderr.destroy();
      }
    };
  } catch (error) {
    control?.close();
    proc.kill();
    proc.stderr.destroy();
    throw new Error(error.message + '\n' + log);
  }
}

async function createPage(client, id, options, errors, control, browserContextId) {
  const { send } = client;
  const documents = [];
  const dialog = [];
  let initId;
  let setup = options;
  client.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    const detail = exceptionDetails.exception?.description ?? exceptionDetails.text;
    if (!exceptionDetails.url || exceptionDetails.url.startsWith(options.appOrigin ?? origin)) errors.push(detail);
  });
  client.on('Network.responseReceived', ({ type, response }) => {
    if (type === 'Document') documents.push({ url: response.url, status: response.status });
  });
  client.on('Page.javascriptDialogOpening', ({ message }) => {
    dialog.push(message);
    void send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  });
  for (const domain of ['Page', 'Runtime', 'Network', 'DOM']) await send(domain + '.enable');
  await send('Page.bringToFront');
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' });
  await viewport(1280, 900);
  await setSetup(options);
  async function setSetup(next) {
    setup = next;
    if (initId) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: initId });
    initId = (await send('Page.addScriptToEvaluateOnNewDocument', {
      source: '(' + pageSetup.toString() + ')(' + JSON.stringify(next) + ',' + JSON.stringify(origin) + ')'
    })).identifier;
  }
  function viewport(width, height = 900) {
    return send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  }
  async function js(expression, userGesture = false) {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    return res.result.value;
  }
  const evalFn = (fn, ...args) => js('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const query = (selector) => evalFn((selector) => !!document.querySelector(selector), selector);
  const text = (selector) => evalFn((selector) => document.querySelector(selector)?.innerText.trim() ?? '', selector);
  const wait = (selector, timeout) => until(() => query(selector), selector, timeout);
  const waitText = (selector, part, timeout) => until(async () => {
    const value = await text(selector);
    return value.includes(part) && value;
  }, selector + ' 显示 ' + part, timeout);
  async function navigate(url) {
    const result = await send('Page.navigate', { url });
    if (result.errorText) throw new Error(result.errorText);
    return result;
  }
  const app = (hash = '') => navigate(origin + '/#/' + hash);
  async function clock(date, hash = '') {
    await setSetup({ ...setup, date });
    await navigate('about:blank');
    await until(() => evalFn(() => location.href === 'about:blank'), '时钟切换前清空页面');
    await app(hash);
  }
  const pointer = (type, p, opts = {}) => send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...opts });
  async function clickAt(p) {
    await pointer('mouseMoved', p);
    await pointer('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
    await pointer('mouseReleased', p, { button: 'left', clickCount: 1 });
  }
  async function point(selector, label) {
    const queryPoint = () => evalFn((selector, label) => {
      const el = [...document.querySelectorAll(selector)].find((node) =>
        (!label || node.innerText.trim().includes(label)) && node.getBoundingClientRect().width);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const box = el.getBoundingClientRect();
      const p = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      return el.contains(document.elementFromPoint(p.x, p.y)) ? p : null;
    }, selector, label);
    return until(queryPoint, '可点击 ' + selector + (label ? ' ' + label : ''));
  }
  const click = async (selector, label) => clickAt(await point(selector, label));
  async function fill(selector, value) {
    await click(selector);
    await key('a', 2);
    if (value) await send('Input.insertText', { text: value });
    else await key('Backspace');
  }
  async function key(key, modifiers = 0) {
    const named = { Tab: 9, Enter: 13, Escape: 27, ' ': 32, Backspace: 8, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
    const codes = { ' ': 'Space' };
    const code = codes[key] ?? (key.length === 1 ? (/^[0-9]$/.test(key) ? 'Digit' : 'Key') + key.toUpperCase() : key);
    const params = { key, code, windowsVirtualKeyCode: named[key] ?? key.toUpperCase().charCodeAt(0), modifiers };
    const input = !modifiers ? (key === 'Enter' ? '\r' : key.length === 1 ? key : undefined) : undefined;
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown', ...params, text: input, unmodifiedText: input
    });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  }
  async function file(path) {
    await wait('#import-file');
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#import-file' });
    await send('DOM.setFileInputFiles', { files: [path], nodeId });
  }
  function coords(startText, endText, occurrence = 0) {
    return evalFn((startText, endText, occurrence) => {
      const blocks = [...document.querySelectorAll('article [data-block-index]')];
      const find = (text, occurrence) => {
        let hit = 0;
        for (const el of blocks) {
          const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
          let start = -1;
          while ((start = node?.data.toLowerCase().indexOf(text.toLowerCase(), start + 1) ?? -1) !== -1) {
            if (hit++ === occurrence) return { el, node, start, len: text.length };
          }
        }
      };
      const a = find(startText, occurrence);
      const b = endText ? find(endText, 0) : a;
      if (!a || !b) return null;
      a.el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rect = (found, char) => {
        const range = document.createRange();
        range.setStart(found.node, found.start + char);
        range.setEnd(found.node, found.start + char + 1);
        return range.getBoundingClientRect();
      };
      const start = rect(a, 0), end = rect(b, b.len - 1), middle = rect(a, Math.floor(a.len / 2));
      const pos = (r, x) => ({ x, y: r.top + r.height / 2 });
      const center = pos(middle, (middle.left + middle.right) / 2);
      if (!a.el.contains(document.elementFromPoint(center.x, center.y))) return null;
      return { start: pos(start, start.left + 0.45), end: pos(end, end.right - 0.45), center };
    }, startText, endText, occurrence);
  }
  async function word(value, occurrence = 0) {
    await evalFn(async () => { await document.fonts.ready; });
    const { center } = await until(() => coords(value, null, occurrence), '词语命中 ' + value);
    await clickAt(center);
    await wait('#word-card-headword');
    return until(() => evalFn(() => {
      const card = document.querySelector('.word-card[role="dialog"]');
      const headword = card?.querySelector('#word-card-headword')?.textContent.trim();
      if (!headword || card.innerText.includes('正在查词')) return null;
      return { headword, text: card.innerText.trim(), bounds: card.getBoundingClientRect().toJSON() };
    }), '词卡结果 ' + value);
  }
  async function drag(start, end) {
    await pointer('mouseMoved', start);
    await pointer('mousePressed', start, { button: 'left', buttons: 1, clickCount: 1 });
    for (let step = 1; step <= 12; step++) {
      await pointer('mouseMoved', { x: start.x + (end.x - start.x) * step / 12, y: start.y + (end.y - start.y) * step / 12 }, { button: 'left', buttons: 1 });
    }
    await pointer('mouseReleased', end, { button: 'left', clickCount: 1 });
  }
  async function select(first, last) {
    await evalFn(async () => { await document.fonts.ready; });
    const { start, end } = await until(() => coords(first, last), '英文选区');
    await drag(start, end);
    await wait('[aria-label="选区操作"]');
    return evalFn(() => getSelection().toString().trim());
  }
  async function permissions() {
    await control.send('Browser.grantPermissions', {
      origin, browserContextId, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite']
    });
  }
  async function shot(file) {
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(file, Buffer.from(data, 'base64'));
  }
  async function records(store) {
    return evalFn((store) => new Promise((resolve, reject) => {
      const open = indexedDB.open('learningos');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains(store)) { db.close(); resolve([]); return; }
        const read = db.transaction(store).objectStore(store).getAll();
        read.onsuccess = () => { db.close(); resolve(read.result); };
        read.onerror = () => { db.close(); reject(read.error); };
      };
    }), store);
  }
  return { id, send, close: client.close, eval: evalFn, js, query, text, wait, waitText, navigate, app,
    records, click, clickAt, point, pointer, fill, key, file, word, drag, select, viewport, clock,
    shot, permissions, documents, dialog };
}

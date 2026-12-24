import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function json(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.json();
}

export class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.listeners = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result);
      } else {
        this.events.push(msg);
        const arr = this.listeners.get(msg.method);
        if (arr) for (const fn of arr) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    const arr = this.listeners.get(method) || [];
    arr.push(fn);
    this.listeners.set(method, arr);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const CDP_PORT = Number(process.env.LO_CDP_PORT || 5512);
let browserWs = null;
export async function browser() {
  if (!browserWs) {
    const v = await json(`http://127.0.0.1:${CDP_PORT}/json/version`);
    const c = new Cdp(v.webSocketDebuggerUrl);
    await c.connect();
    browserWs = c;
  }
  return browserWs;
}

export async function newPage({ width = 1280, height = 900 } = {}) {
  const b = await browser();
  const ctx = await b.send('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await b.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId: ctx.browserContextId,
    width,
    height
  });
  const list = await json(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const target = list.find((t) => t.id === targetId);
  if (!target) throw new Error('target not found');
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  return new Page(cdp, b, ctx.browserContextId, targetId);
}

export class Page {
  constructor(cdp, browserCdp, browserContextId, targetId) {
    this.cdp = cdp;
    this.browserCdp = browserCdp;
    this.browserContextId = browserContextId;
    this.targetId = targetId;
    this.console = [];
    this.exceptions = [];
    cdp.on('Runtime.consoleAPICalled', (p) => {
      this.console.push({ type: p.type, args: p.args?.map((a) => a.value ?? a.description ?? '').join(' ') });
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      this.exceptions.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception');
    });
  }
  waitEvent(method, timeout = 60000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const arr = this.cdp.listeners.get(method) || [];
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
        reject(new Error(`event timeout ${method}`));
      }, timeout);
      const fn = () => {
        clearTimeout(timer);
        const arr = this.cdp.listeners.get(method) || [];
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
        resolve();
      };
      const arr = this.cdp.listeners.get(method) || [];
      arr.push(fn);
      this.cdp.listeners.set(method, arr);
    });
  }
  async addPreScript(source) {
    await this.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source });
  }
  async goto(url) {
    const loaded = this.waitEvent('Page.loadEventFired');
    await this.cdp.send('Page.navigate', { url });
    await loaded;
    await this.waitFor(() => document.readyState === 'complete');
  }
  async reload() {
    const loaded = this.waitEvent('Page.loadEventFired');
    await this.cdp.send('Page.reload', { ignoreCache: false });
    await loaded;
    await this.waitFor(() => document.readyState === 'complete');
  }
  async eval(expression) {
    const res = await this.cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'eval error');
    }
    return res.result?.value;
  }
  async waitFor(fnOrExpr, { timeout = 20000, interval = 80, label = '' } = {}) {
    const started = Date.now();
    let lastErr = '';
    while (Date.now() - started < timeout) {
      try {
        const value = await this.eval(typeof fnOrExpr === 'string' ? `(${fnOrExpr})()` : `(${fnOrExpr.toString()})()`);
        if (value) return value;
      } catch (e) {
        lastErr = String(e.message || e);
      }
      await sleep(interval);
    }
    throw new Error(`waitFor timeout ${label}: ${lastErr}`);
  }
  async screenshot(path) {
    mkdirSync(dirname(path), { recursive: true });
    const { data } = await this.cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(path, Buffer.from(data, 'base64'));
    return path;
  }
  async close() {
    try { await this.browserCdp.send('Target.disposeBrowserContext', { browserContextId: this.browserContextId }); } catch {}
    this.cdp.close();
  }
}


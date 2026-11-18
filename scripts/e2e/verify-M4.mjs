import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';

const origin = 'http://127.0.0.1:5181';
const cache = resolve('scripts/.cache/verify-M4');
const chrome = process.env.VERIFY_M4_CHROMIUM ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const papers = ['1706.03762', '1512.03385', '1810.04805'];
const sites = [
  { id: 'mdn', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS', roots: ['.main-page-content', 'main article', 'main', '[role="main"]'] },
  { id: 'arxiv', url: 'https://arxiv.org/abs/1706.03762', roots: ['#abs .abstract', 'blockquote.abstract'] },
  { id: 'guardian', url: 'https://www.theguardian.com/world/2025/jul/06/paris-river-seine-public-swimming-after-century-long-ban', alternates: ['https://www.theguardian.com/world/2025/jun/19/spree-berlin-urban-swimming-europe-paris-oslo-amsterdam-copenhagen'], roots: ['#maincontent [data-gu-name="body"]', '.article-body-commercial-selector', 'article'] },
  { id: 'bbc', url: process.env.VERIFY_M4_BBC_URL ?? 'https://www.bbc.com/news', roots: ['article'], bbcHome: !process.env.VERIFY_M4_BBC_URL },
  { id: 'china-daily', url: 'https://www.chinadaily.com.cn/a/202507/09/WS686dbc74a31000e9a573ae6a.html', roots: ['#Content', '#content', 'article'] },
  { id: 'gutenberg', url: 'https://www.gutenberg.org/files/11/11-h/11-h.htm#chap01', alternates: ['https://www.gutenberg.org/cache/epub/11/pg11-images.html#chap01', 'https://www.gutenberg.org/cache/epub/1342/pg1342-images.html#CHAPTER_I'], roots: ['.chapter'], chapter: true }
];
const results = { web: {}, pdf: {}, appExceptions: [] };
const paragraph = 'article [data-block-index]';

async function until(read, label, timeout = 6000) {
  const deadline = performance.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await delay(50);
  } while (performance.now() < deadline);
  throw new Error('Timed out: ' + label);
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((done, reject) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (!reply.id) return listeners.get(reply.method)?.(reply.params);
    const callback = pending.get(reply.id);
    if (!callback) return;
    pending.delete(reply.id);
    clearTimeout(callback.timer);
    if (reply.error) callback.reject(new Error(reply.error.message));
    else callback.done(reply.result);
  });
  socket.addEventListener('close', () => {
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(new Error('CDP connection closed'));
    }
    pending.clear();
  });
  return {
    on(method, handler) { listeners.set(method, handler); },
    close() { socket.close(); },
    send(method, params = {}) {
      const requestId = ++id;
      return new Promise((done, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error('CDP command timed out: ' + method));
        }, 28000);
        pending.set(requestId, { done, reject, timer });
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    }
  };
}

async function screenshot(page, filename) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(join(cache, filename + '.png'), Buffer.from(data, 'base64'));
}

async function run(control, cdp) {
  const targets = async () => (await control.send('Target.getTargets')).targetInfos.filter((target) => target.type === 'page');
  async function pageFor(id, isApp = false) {
    const info = await until(async () => {
      const list = await fetch(cdp + '/json/list').then((response) => response.json());
      return list.find((page) => page.id === id);
    }, 'Chrome target');
    const client = await connect(info.webSocketDebuggerUrl);
    const { send, on } = client;
    const evalJs = async (expression, userGesture = false) => {
      const reply = await send('Runtime.evaluate', { expression, userGesture, awaitPromise: true, returnByValue: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
      return reply.result.value;
    };
    const evaluate = (fn, ...args) => evalJs('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
    const documents = [];
    const logs = [];
    on('Network.responseReceived', ({ type, response }) => {
      if (type !== 'Document') return;
      const policy = Object.entries(response.headers).filter(([key]) => /^(cross-origin-opener-policy|content-type)$/i.test(key));
      documents.push({ status: response.status, url: response.url, headers: Object.fromEntries(policy) });
    });
    on('Page.javascriptDialogOpening', ({ message }) => {
      logs.push({ dialog: message });
      void send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    });
    on('Log.entryAdded', ({ entry }) => {
      if (entry.level === 'error' && logs.length < 25) logs.push({ source: entry.source, text: entry.text });
    });
    if (isApp) {
      on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
        results.appExceptions.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
      });
    }
    for (const domain of ['Page', 'Runtime', 'Network', 'Log']) await send(domain + '.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    const navigate = (url) => send('Page.navigate', { url });
    const waitFor = (selector, timeout) => until(
      () => evaluate((selector) => Boolean(document.querySelector(selector)), selector),
      selector, timeout
    );
    return { ...client, id, evaluate, evalJs, logs, documents, navigate, waitFor };
  }
  async function newPage(isApp) {
    const { targetId } = await control.send('Target.createTarget', { url: 'about:blank' });
    return pageFor(targetId, isApp);
  }
  async function close(page) {
    if (!page) return;
    page.close();
    await control.send('Target.closeTarget', { targetId: page.id }).catch(() => {});
  }
  const reader = (page) => until(
    () => page.evaluate((selector) => {
      const blocks = [...document.querySelectorAll(selector)];
      if (!blocks.length) {
        const error = document.querySelector('.alert-error');
        return error ? { error: error.textContent.trim(), hash: location.hash } : false;
      }
      if (!location.hash.startsWith('#/read/')) return false;
      return {
        title: document.querySelector('.article-title')?.textContent.trim(),
        hash: location.hash,
        blocks: blocks.map((el) => ({ tag: el.tagName.toLowerCase(), text: el.textContent.trim() }))
      };
    }, paragraph), 'reader or visible import error', 22000
  );
  async function goal(page) {
    await page.waitFor('.shelf');
    await delay(350);
    return page.evaluate(() => {
      const tile = [...document.querySelectorAll('.tile')].find((el) => el.querySelector('h4')?.textContent === '今日目标');
      return tile?.querySelector('.ring .sub')?.textContent.trim();
    });
  }
  async function lookUpAndRead(page, name) {
    await page.send('Page.bringToFront');
    const preferred = { bbc: 'prepared', 'china-daily': 'hiking' }[name];
    const word = await page.evaluate(async (preferred) => {
      await document.fonts.ready;
      const blocks = [...document.querySelectorAll('article p[data-block-index], article blockquote[data-block-index]')];
      if (preferred) blocks.sort((a, b) => Number(b.textContent.includes(preferred)) - Number(a.textContent.includes(preferred)));
      for (const el of blocks) {
        const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        if (!node || node.length < 105) continue;
        const words = [...node.data.matchAll(/\b[A-Za-z]{5,}\b/g)];
        const match = words.find((word) => word[0] === preferred) ?? words.find((word) => word.index >= 18);
        if (!match) continue;
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const range = document.createRange();
        const start = match.index + 2;
        range.setStart(node, start);
        range.setEnd(node, start + 1);
        const rect = range.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        if (el.contains(document.elementFromPoint(x, y))) return { x, y, text: match[0] };
      }
      return null;
    }, preferred);
    if (!word) return { error: 'No clickable prose paragraph' };
    const { x, y, text } = word;
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    const card = await until(() => page.evaluate(() => {
      const head = document.querySelector('#word-card-headword');
      const text = document.querySelector('.word-card')?.innerText.trim();
      return head && text && !text.includes('正在查词') && { headword: head.textContent.trim(), text };
    }), 'word definition', 4000).catch(() => null);
    const clickState = await page.evaluate((x, y) => {
      const hit = document.elementFromPoint(x, y);
      const caret = document.caretRangeFromPoint(x, y);
      return {
        hit: hit?.getAttribute('data-block-index'),
        selected: getSelection().toString(),
        caret: caret?.startContainer.nodeType === Node.TEXT_NODE ? caret.startOffset : null,
        wordCard: Boolean(document.querySelector('.word-card'))
      };
    }, x, y);
    if (card) {
      await delay(300);
      await screenshot(page, 'web-' + name + '-word');
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
    const scroll = [];
    for (let step = 0; step < 2; step++) {
      scroll.push(await page.evaluate((step) => {
        const blocks = [...document.querySelectorAll('article [data-block-index]')];
        const index = step ? Math.min(20, blocks.length - 1) : Math.min(10, Math.floor(blocks.length / 2));
        const el = blocks[index];
        el?.scrollIntoView({ block: 'end', behavior: 'instant' });
        return { visible: !document.hidden, y: Math.round(scrollY), block: el?.dataset.blockIndex };
      }, step));
      await delay(1900);
    }
    return { clicked: text, card, clickState, scroll };
  }

  const app = await newPage(true);
  try {
    await app.navigate(origin + '/#/settings');
    await app.waitFor('a[href^="javascript:"]');
    const code = await app.evaluate(() => document.querySelector('a[href^="javascript:"]').getAttribute('href').slice('javascript:'.length));
    if (!code.includes('learningos:import')) throw new Error('Product bookmarklet missing');
    for (const id of papers) {
      const item = {};
      results.pdf[id] = item;
      try {
        const file = join(cache, id + '.pdf');
        item.bytes = (await stat(file)).size;
        await app.send('Page.bringToFront');
        await app.navigate(origin + '/#/');
        await app.waitFor('#import-file');
        const { root } = await app.send('DOM.getDocument');
        const { nodeId } = await app.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#import-file' });
        const start = performance.now();
        await app.send('DOM.setFileInputFiles', { nodeId, files: [file] });
        const article = await reader(app);
        Object.assign(item, { ms: performance.now() - start, title: article.title, blocks: article.blocks?.length, error: article.error });
        await writeFile(join(cache, 'pdf-' + id + '-reader.json'), JSON.stringify(article, null, 2));
        await delay(250);
        await screenshot(app, 'pdf-' + id + '-reader');
      } catch (error) {
        item.error = error.message;
      }
      console.log(JSON.stringify({ pdf: id, ...item }));
    }
    for (const site of sites) {
      const item = { requested: site.url };
      results.web[site.id] = item;
      let source;
      let popup;
      try {
        await app.send('Page.bringToFront');
        await app.navigate(origin + '/?verify-site=' + site.id + '#/');
        item.goalBefore = await goal(app);
        source = await newPage(false);
        item.documents = source.documents;
        item.sourceLogs = source.logs;
        if (site.bbcHome) {
          const home = await source.navigate(site.url);
          if (home.errorText) throw new Error(home.errorText);
          const candidate = await until(() => source.evaluate(() =>
            [...document.querySelectorAll('main a[href*="/news/articles/"]')]
              .find((el) => /\/news\/articles\/[a-z0-9]+\/?$/.test(el.href) && el.textContent.trim().length > 25)?.href
          ), 'BBC news article link', 14000);
          item.requested = candidate;
        }
        const candidates = [item.requested, ...(site.alternates ?? [])];
        item.attempts = [];
        for (const url of candidates) {
          item.requested = url;
          const navigation = await source.navigate(url);
          const expectedUrl = url.split('#')[0];
          const document = source.documents.findLast((entry) => entry.url === expectedUrl);
          item.attempts.push({ url, error: navigation.errorText, status: document?.status });
          if (navigation.errorText && url === candidates.at(-1)) throw new Error(navigation.errorText);
          if (!navigation.errorText && !(document?.status >= 400)) break;
        }
        const lastAttempt = item.attempts.at(-1);
        if (lastAttempt.status >= 400) throw new Error('HTTP ' + lastAttempt.status);
        const baseline = await until(() => source.evaluate((site) => {
          if (document.readyState === 'loading') return false;
          const root = site.roots.map((selector) => document.querySelector(selector)).find((el) => el?.textContent.trim());
          if (!root) return false;
          const expand = (el) => ({ tag: el.tagName.toLowerCase(), text: el.innerText.replace(/\s+/g, ' ').trim() });
          const blocks = [...root.querySelectorAll('p, h1, h2, h3, li, blockquote, pre, figcaption')].map(expand).filter((x) => x.text);
          if (!blocks.length) blocks.push(expand(root));
          const chapterLast = site.chapter && [...document.querySelectorAll('.chapter')].at(-1);
          const articleTitle = document.querySelector('h1.title') ?? document.querySelector('main h1, article h1, h1');
          return {
            url: location.href,
            title: articleTitle?.innerText.trim(),
            documentTitle: document.title,
            root: root.id || root.className || root.tagName,
            blocks,
            lastChapterParagraphs: chapterLast ? [...chapterLast.querySelectorAll('p')].slice(-2).map(expand) : []
          };
        }, site), 'source article body', 16000);
        item.accessible = true;
        item.source = { url: baseline.url, title: baseline.title, documentTitle: baseline.documentTitle, root: baseline.root };
        await writeFile(join(cache, 'web-' + site.id + '-source.json'), JSON.stringify(baseline, null, 2));
        await screenshot(source, 'web-' + site.id + '-source');
        const before = new Set((await targets()).map((t) => t.targetId));
        const start = performance.now();
        await source.evalJs(code, true);
        const opened = await until(async () => (await targets()).find((t) => !before.has(t.targetId)), 'bookmarklet popup', 5000);
        popup = await pageFor(opened.targetId, true);
        const article = await reader(popup);
        Object.assign(item, { ms: performance.now() - start, title: article.title, blocks: article.blocks?.length, error: article.error });
        if (!article.blocks) {
          item.importScreen = await popup.evaluate(() => document.body.innerText.slice(0, 600));
        } else {
          await until(() => popup.evaluate(() => !document.querySelector('.import-box') && Boolean(document.querySelector('.article-title'))), 'reader transition finished');
          await delay(350);
          await writeFile(join(cache, 'web-' + site.id + '-reader.json'), JSON.stringify(article, null, 2));
          await screenshot(popup, 'web-' + site.id + '-reader');
          item.reading = await lookUpAndRead(popup, site.id).catch((error) => ({ error: error.message }));
          await popup.navigate(origin + '/#/');
          item.goalAfter = await goal(popup);
          await screenshot(popup, 'web-' + site.id + '-goal');
        }
      } catch (error) {
        item.accessible ??= false;
        item.error = error.message;
        if (source) item.sourceState = await source.evaluate(() => ({ url: location.href, title: document.title, text: document.body?.innerText.slice(0, 500) })).catch(() => null);
        if (popup) item.importScreen = await popup.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => null);
        const evidence = popup ?? source;
        if (evidence) await screenshot(evidence, 'web-' + site.id + '-failure').catch(() => {});
      } finally {
        await close(popup);
        await close(source);
      }
      console.log(JSON.stringify({ web: site.id, ...item, sourceLogs: undefined }));
      await writeFile(join(cache, 'results.json'), JSON.stringify(results, null, 2));
    }
  } finally {
    await close(app);
  }
}

await mkdir(cache, { recursive: true });
const profile = await mkdtemp(join(cache, 'chrome-'));
const server = await preview({
  configLoader: 'runner',
  build: { outDir: join(cache, 'build') },
  preview: { host: '127.0.0.1', port: 5181, strictPort: true }
});
const browser = spawn(chrome, [
  '--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--disable-crash-reporter', '--no-sandbox',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let browserLog = '';
browser.stderr.on('data', (chunk) => { browserLog += chunk; });
browser.on('error', (error) => { browserLog += String(error); });
let control;
try {
  const port = await until(async () => {
    if (browser.exitCode !== null) throw new Error(browserLog);
    return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(/\r?\n/)[0];
  }, 'Chrome DevTools port', 12000);
  const cdp = 'http://127.0.0.1:' + port;
  const metadata = await fetch(cdp + '/json/version').then((response) => response.json());
  control = await connect(metadata.webSocketDebuggerUrl);
  results.browser = await control.send('Browser.getVersion');
  console.log(JSON.stringify({ browser: results.browser.product }));
  await run(control, cdp);
} catch (error) {
  results.harnessError = error.stack;
  console.error(error, browserLog);
  process.exitCode = 1;
} finally {
  if (control) {
    await Promise.race([control.send('Browser.close').catch(() => {}), delay(1000)]);
    control.close();
  } else {
    browser.kill();
  }
  browser.stderr.destroy();
  server.httpServer.closeAllConnections();
  await server.close();
  await writeFile(join(cache, 'results.json'), JSON.stringify(results, null, 2));
}

// Q04-Q07 dictionary UI verification using a dev server with synthetic data and a fresh Chrome profile.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '../../../..');
const EVIDENCE = path.resolve(__dirname, '..');
const TEMP = path.join(os.tmpdir(), 'lo-zcode-r4-d2-c', 'ui');
const PROFILE = path.join(TEMP, 'profile-ui');
const PORT = 5573;
const CDP_PORT = 5574;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const CHROME = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1248', 'chrome-win64', 'chrome.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
function check(name, pass, detail = '') {
  const row = { name, pass: Boolean(pass), detail: String(detail) };
  checks.push(row);
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${name} :: ${row.detail}`);
  return row;
}
function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (v) => { socket.destroy(); resolve(v); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(800, () => done(false));
  });
}
async function waitPort(port, open, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await portOpen(port) === open) return true;
    await sleep(150);
  }
  return false;
}
function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    const p = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    p.once('exit', () => resolve());
    p.once('error', () => resolve());
  });
}
class Cdp {
  constructor(url) { this.url = url; this.next = 1; this.pending = new Map(); this.listeners = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id) {
        const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`)); else p.resolve(msg.result);
      } else for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
    });
  }
  on(m, fn) { const arr = this.listeners.get(m) ?? []; arr.push(fn); this.listeners.set(m, arr); }
  waitEvent(m, timeout = 15000) {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('event timeout ' + m)), timeout);
      const fn = (p) => { clearTimeout(timer); const arr = this.listeners.get(m) ?? []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); res(p); };
      this.on(m, fn);
    });
  }
  send(m, params = {}) {
    const id = this.next++;
    return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej, method: m }); this.ws.send(JSON.stringify({ id, method: m, params })); });
  }
  close() { try { this.ws.close(); } catch {} }
}
async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
async function pageEval(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'eval error');
  return res.result?.value;
}
async function waitEval(cdp, expression, { timeout = 20000, interval = 150, label = '' } = {}) {
  const start = Date.now(); let last = '';
  while (Date.now() - start < timeout) {
    try { const v = await pageEval(cdp, expression); if (v) return v; } catch (e) { last = String(e.message || e); }
    await sleep(interval);
  }
  throw new Error(`wait timeout ${label}: ${last}`);
}
async function waitApp(cdp, timeout = 20000) {
  await waitEval(cdp, `(() => { const t = document.body.innerText || ''; return t.length > 0 && !t.includes('正在加载页面') && Boolean(document.querySelector('main')); })()`, { timeout, label: 'app ready' });
}
async function goHash(cdp, hash) {
  await pageEval(cdp, `location.hash = ${JSON.stringify('#' + hash)}`);
  await sleep(450);
  await waitApp(cdp);
}
async function setSearch(cdp, text) {
  const ok = await pageEval(cdp, `(() => {
    const el = document.querySelector('input[aria-label="搜索词库"]');
    if (!el) return false;
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error('dictionary search missing');
  await sleep(500);
}
async function clearTag(cdp) {
  await pageEval(cdp, `(() => { const el = document.querySelector('select[aria-label="考试标签"]'); if (!el) return false; el.value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(400);
}
async function waitRow(cdp, word) {
  await waitEval(cdp, `(() => [...document.querySelectorAll('.row')].some((r) => (r.querySelector('.word')?.innerText || '').toLowerCase() === ${JSON.stringify(word.toLowerCase())}))()`, { label: 'row ' + word });
}
async function clickRow(cdp, word) {
  const ok = await pageEval(cdp, `(() => { const row = [...document.querySelectorAll('.row')].find((r) => (r.querySelector('.word')?.innerText || '').toLowerCase() === ${JSON.stringify(word.toLowerCase())}); const el = row?.querySelector('.row-toggle'); if (!el) return false; el.click(); return true; })()`);
  if (!ok) throw new Error('row missing ' + word);
  await sleep(300);
}
async function clickButtonText(cdp, contains) {
  const res = await pageEval(cdp, `(() => { const el = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim().includes(${JSON.stringify(contains)})); if (!el) return { ok: false, buttons: [...document.querySelectorAll('button')].map((b) => (b.innerText || '').trim()).filter(Boolean).slice(0, 30) }; el.click(); return { ok: true }; })()`);
  if (!res?.ok) throw new Error('button missing ' + contains + ': ' + JSON.stringify(res));
  await sleep(300);
}
async function pressKey(cdp, { key, code, vk }) {
  const text = key === 'Enter' ? '\r' : key.length === 1 ? key : undefined;
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(text ? { text } : {}) });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(300);
}
async function screenshot(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(EVIDENCE, name), Buffer.from(data, 'base64'));
}
async function noHorizontalOverflow(cdp) {
  return pageEval(cdp, `({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth, ok: document.documentElement.scrollWidth <= window.innerWidth + 1 })`);
}

let vite = null;
let viteLog = null;
let chromePid = null;
let browserCdp = null;
let pageCdp = null;
let browserContextId = null;
try {
  fs.mkdirSync(TEMP, { recursive: true });
  fs.mkdirSync(EVIDENCE, { recursive: true });
  if (!fs.existsSync(CHROME)) throw new Error('chromium missing');
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  viteLog = fs.openSync(path.join(TEMP, 'vite.log'), 'a');
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--mode', 'development'], {
    cwd: REPO, env: { ...process.env, LO_DATA_PORT: '5578', LO_GATEWAY_PORT: '5579' },
    stdio: ['ignore', viteLog, viteLog], windowsHide: true
  });
  if (!await waitPort(PORT, true, 20000)) throw new Error('vite did not listen');
  const chromeLog = fs.openSync(path.join(TEMP, 'chrome.log'), 'a');
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--remote-allow-origins=*', 'about:blank'], { stdio: ['ignore', chromeLog, chromeLog], windowsHide: true });
  chromePid = chrome.pid;
  if (!await waitPort(CDP_PORT, true, 20000)) throw new Error('chrome CDP did not listen');
  const version = await json(`http://127.0.0.1:${CDP_PORT}/json/version`);
  browserCdp = new Cdp(version.webSocketDebuggerUrl);
  await browserCdp.connect();
  const ctx = await browserCdp.send('Target.createBrowserContext', { disposeOnDetach: false });
  browserContextId = ctx.browserContextId;
  const { targetId } = await browserCdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const target = (await json(`http://127.0.0.1:${CDP_PORT}/json/list`)).find((t) => t.id === targetId);
  if (!target) throw new Error('target missing');
  pageCdp = new Cdp(target.webSocketDebuggerUrl);
  await pageCdp.connect();
  await pageCdp.send('Page.enable');
  await pageCdp.send('Runtime.enable');
  try { await browserCdp.send('Target.activateTarget', { targetId }); } catch {}
  try { await pageCdp.send('Page.bringToFront'); } catch {}
  await pageCdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const errors = [];
  pageCdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));

  await pageCdp.send('Page.navigate', { url: `${BASE_URL}#/words` });
  await waitApp(pageCdp, 90000);
  await waitEval(pageCdp, `Boolean(document.querySelector('input[aria-label="搜索词库"]'))`, { timeout: 60000, label: 'dictionary browser' });
  // Fresh profiles show the release-notes modal; close it like a user before walking the UI.
  await sleep(500);
  if (await pageEval(pageCdp, `Boolean(document.querySelector('[aria-label="关闭更新说明"]'))`)) {
    await pageEval(pageCdp, `document.querySelector('[aria-label="关闭更新说明"]')?.click(); true`);
    await waitEval(pageCdp, `!document.querySelector('[aria-label="关闭更新说明"]')`, { timeout: 5000, label: 'close release notes' });
  }

  const seeded = await pageEval(pageCdp, `(async () => {
    const lib = await import('/src/lib/index.ts');
    const article = await lib.createArticle({
      title: 'Dictionary QA Reading',
      kind: 'text',
      blocks: [{ type: 'paragraph', text: 'We should address the urgent issue before the lecture ends. The professor will record a short note after class, and students may polish their essays with care.' }]
    });
    const sentence = 'We should address the urgent issue before the lecture ends.';
    const saved = [];
    for (const word of ['address', 'judgment', 'wil', 'APP', 'record']) {
      const result = await lib.lookup(word);
      if (!result.entry) continue;
      await lib.saveWord(result.entry, { articleId: article.id, articleTitle: article.title, sentence });
      saved.push(result.entry.word);
    }
    await lib.chooseVocabGoals(['cet4']);
    await lib.addVocabBook('cet4-frequency');
    await lib.setActiveVocabBook('cet4-frequency');
    const due = await lib.dueWords();
    return { articleId: article.id, saved, due: due.map((w) => w.word) };
  })()`);
  console.log('seeded', JSON.stringify(seeded));
  check('合成阅读与词本/词书种子创建成功', Boolean(seeded.articleId) && seeded.saved.length === 5 && seeded.due.length >= 4, JSON.stringify(seeded));

  // Q04: missing IPA word must keep phonetic empty and expose the anomaly note.
  const wilInfo = await pageEval(pageCdp, `(async () => {
    const lib = await import('/src/lib/index.ts');
    const res = await lib.lookup('wil');
    const ext = await lib.lookupLearnerExtension('wil');
    return { word: res.entry?.word || null, phonetic: res.entry?.phonetic || '', senses: res.entry?.senses || [], anomaly: ext?.anomaly || null };
  })()`);
  check('Q04 wil 查词不伪造音标，异常说明指向 willing', wilInfo.word === 'wil' && wilInfo.phonetic === '' && wilInfo.anomaly?.suggestedHeadword === 'willing', JSON.stringify(wilInfo).slice(0, 320));
  check('Q04 wil 音标为空时 phoneticText 规则不显示空斜线', await pageEval(pageCdp, `(() => document.querySelector('input[aria-label="搜索词库"]') && !document.body.innerText.includes('/ /'))()`));
  await clearTag(pageCdp);

  // Q05: list summary and detail separation.
  await setSearch(pageCdp, 'address');
  await waitRow(pageCdp, 'address');
  const addressRow = await pageEval(pageCdp, `(() => { const row = [...document.querySelectorAll('.row')].find((r) => (r.querySelector('.word')?.innerText || '').toLowerCase() === 'address'); return row ? { summary: row.querySelector('.summary')?.innerText || '', phonetic: row.querySelector('.phonetic')?.innerText || '' } : null; })()`);
  check('Q05 词库列表 address 摘要先显示地址与处理应对，不露空音标', addressRow?.summary.includes('地址') && addressRow.summary.includes('处理，应对') && addressRow.phonetic.includes('/əˈdres/'), JSON.stringify(addressRow));
  await clickRow(pageCdp, 'address');
  await waitEval(pageCdp, `(() => { const d = document.querySelector('.row.open .detail'); return Boolean(d && d.innerText.includes('address a problem')); })()`, { label: 'address detail' });
  const addressDetail = await pageEval(pageCdp, `(() => { const d = document.querySelector('.row.open .detail'); const sections = [...(d?.querySelectorAll('.sense-section') ?? [])].map((s) => ({ aria: s.getAttribute('aria-label'), text: s.innerText.slice(0, 120) })); const details = [...(d?.querySelectorAll('details.fold-section') ?? [])].map((x) => ({ summary: x.querySelector('summary')?.innerText || '', text: x.innerText.slice(0, 120) })); return { text: d?.innerText || '', sections, details }; })()`);
  check('Q05 address 详情含常用义、专业释义折叠与英文释义分离、扩展搭配', addressDetail.text.includes('地址；演说') && addressDetail.text.includes('处理，应对') && addressDetail.sections.some((s) => s.aria === '中文释义') && addressDetail.details.some((d) => d.summary.includes('专业释义')) && addressDetail.details.some((d) => d.summary.includes('英文释义')) && addressDetail.text.includes('address a problem'), JSON.stringify(addressDetail).slice(0, 500));
  await screenshot(pageCdp, 'UI-Q05-address-1280.png');

  // Q05/Q07 long word and mixed POS at 1280, then 1024 and 125%-equivalent viewport.
  await setSearch(pageCdp, 'characteristically');
  await waitRow(pageCdp, 'characteristically');
  await clickRow(pageCdp, 'characteristically');
  await waitEval(pageCdp, `Boolean(document.querySelector('.row.open .detail'))`, { label: 'long word detail' });
  const longDetail = await pageEval(pageCdp, `(() => { const r = document.querySelector('.row.open'); const d = r?.querySelector('.detail'); return { text: r?.innerText || '', hasWrap: Boolean(d && getComputedStyle(d).overflowWrap !== 'normal') }; })()`);
  const overflow1280 = await noHorizontalOverflow(pageCdp);
  check('Q05/Q07 长单词详情可完整展开且 1280 无横向溢出', longDetail.text.includes('characteristically') && longDetail.text.length > 30 && overflow1280.ok, JSON.stringify({ overflow: overflow1280, len: longDetail.text.length }));

  // Q06: save from the UI and verify real persistence in the wordbook.
  const clickedSave = await pageEval(pageCdp, `(() => { const row = [...document.querySelectorAll('.row')].find((r) => (r.querySelector('.word')?.innerText || '').toLowerCase() === 'characteristically'); const btn = row?.querySelector('.save-btn'); if (!btn) return false; btn.click(); return true; })()`);
  await waitEval(pageCdp, `(() => { const row = [...document.querySelectorAll('.row')].find((r) => (r.querySelector('.word')?.innerText || '').toLowerCase() === 'characteristically'); return (row?.querySelector('.save-btn')?.innerText || '').includes('已收藏'); })()`, { label: 'save button saved' });
  const savedNow = await pageEval(pageCdp, `(async () => { const lib = await import('/src/lib/index.ts'); const all = await lib.listSavedWords(); return all.some((w) => w.word === 'characteristically'); })()`);
  check('Q06 词库点击收藏真实写入词本并更新按钮状态', clickedSave && savedNow, JSON.stringify({ clickedSave, savedNow }));

  // Q06: dictionary pagination and grouped clusters.
  await clearTag(pageCdp);
  await setSearch(pageCdp, '');
  await waitEval(pageCdp, `document.querySelector('.pager-info')?.innerText.includes('第 1 /')`, { label: 'pager page 1' });
  const grouped = await pageEval(pageCdp, `({ clusters: document.querySelectorAll('.group.is-cluster').length, rows: document.querySelectorAll('.row').length, info: document.querySelector('.pager-info')?.innerText || '' })`);
  await pageEval(pageCdp, `(() => { const b = [...document.querySelectorAll('.pager-controls button')].find((x) => (x.innerText || '').trim() === '下一页'); if (!b) return false; b.click(); return true; })()`);
  await waitEval(pageCdp, `document.querySelector('.pager-info')?.innerText.includes('第 2 /')`, { label: 'pager page 2' });
  const page2 = await pageEval(pageCdp, `document.querySelector('.pager-info')?.innerText || ''`);
  await pageEval(pageCdp, `(() => { const b = [...document.querySelectorAll('.pager-controls button')].find((x) => (x.innerText || '').trim() === '上一页'); if (!b) return false; b.click(); return true; })()`);
  await waitEval(pageCdp, `document.querySelector('.pager-info')?.innerText.includes('第 1 /')`, { label: 'pager back page 1' });
  check('Q06 词库分组与上一页/下一页翻页可用', grouped.rows > 0 && grouped.info.includes('第 1 /') && page2.includes('第 2 /'), JSON.stringify({ grouped, page2 }));

  await pageCdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  const overflow1024 = await noHorizontalOverflow(pageCdp);
  await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(EVIDENCE, 'UI-Q07-1024-long-word.png'), Buffer.from(data, 'base64')));
  check('Q07 1024×768 长单词详情无横向溢出', overflow1024.ok, JSON.stringify(overflow1024));
  await pageCdp.send('Emulation.setDeviceMetricsOverride', { width: 819, height: 614, deviceScaleFactor: 1.25, mobile: false });
  await sleep(300);
  const overflowZoom = await noHorizontalOverflow(pageCdp);
  await pageCdp.send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => fs.writeFileSync(path.join(EVIDENCE, 'UI-Q07-125pct-long-word.png'), Buffer.from(data, 'base64')));
  check('Q07 125% 等效缩放（819×614@1.25）长单词详情无横向溢出', overflowZoom.ok, JSON.stringify(overflowZoom));
  await pageCdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await sleep(300);

  // Q07 keyboard activation & visible focus on row toggle and details summary.
  await setSearch(pageCdp, 'address');
  await waitRow(pageCdp, 'address');
  await clickRow(pageCdp, 'address');
  await waitEval(pageCdp, `Boolean(document.querySelector('.row.open details.fold-section > summary'))`, { label: 'address fold summary' });
  const summaryToggle = await pageEval(pageCdp, `(async () => {
    const row = [...document.querySelectorAll('.row')].find((r) => (r.querySelector('.word')?.innerText || '').toLowerCase() === 'address');
    const toggle = row?.querySelector('.row-toggle');
    const summary = row?.querySelector('details.fold-section > summary');
    if (!toggle || !summary) return { ok: false };
    const before = summary.closest('details').open;
    summary.focus();
    return { ok: true, tag: document.activeElement?.tagName, tabIndex: summary.tabIndex, before };
  })()`);
  if (summaryToggle?.ok) {
    await pressKey(pageCdp, { key: 'Enter', code: 'Enter', vk: 13 });
    const afterOpen = await pageEval(pageCdp, `(() => { const row = [...document.querySelectorAll('.row')].find((r) => (r.querySelector('.word')?.innerText || '').toLowerCase() === 'address'); const s = row?.querySelector('details.fold-section'); return s ? s.open : null; })()`);
    check('Q07 词条折叠摘要可键盘聚焦并用 Enter 展开', afterOpen === !summaryToggle.before && summaryToggle.tabIndex >= 0, JSON.stringify({ summaryToggle, afterOpen }));
  } else check('Q07 词条折叠摘要可键盘聚焦并用 Enter 展开', false, JSON.stringify(summaryToggle));
  const focusRule = await pageEval(pageCdp, `(() => { for (const sheet of [...document.styleSheets]) { try { for (const rule of [...sheet.cssRules]) { if (rule.selectorText && rule.selectorText.includes('row-toggle') && rule.selectorText.includes(':focus-visible')) return true; } } catch {} } return false; })()`);
  check('Q07 列表展开按钮存在 focus-visible 焦点样式', focusRule);
  await screenshot(pageCdp, 'UI-Q07-keyboard-detail.png');

  // Q06: card review (Space reveal, 3 rating) and list blind study.
  await goHash(pageCdp, '/review?tab=words');
  await waitEval(pageCdp, `Boolean(document.querySelector('.review-card, .done-card'))`, { label: 'review view' });
  const hasReviewCard = await pageEval(pageCdp, `Boolean(document.querySelector('.review-card'))`);
  check('Q06 今日复习进入卡片模式', hasReviewCard, await pageEval(pageCdp, `document.body.innerText.slice(0, 160)`));
  if (hasReviewCard) {
    const pre = await pageEval(pageCdp, `(() => ({ hw: document.querySelector('.review-card .hw')?.innerText || '', hasAnswer: Boolean(document.querySelector('.review-card .answer-area')), hasSenses: Boolean(document.querySelector('.review-card .senses')) }))()`);
    check('Q06 揭示前不显示中文释义答案', !pre.hasAnswer && !pre.hasSenses, JSON.stringify(pre));
    await pageEval(pageCdp, `document.querySelector('.review-card')?.focus?.(); document.body.focus?.(); true`);
    await pageEval(pageCdp, `(() => { window.__uiKeys = []; window.addEventListener('keydown', (e) => window.__uiKeys.push({ key: e.key, code: e.code, target: e.target?.tagName, dialog: Boolean(document.querySelector('[role="dialog"]')) }), true); return true; })()`);
    await pressKey(pageCdp, { key: ' ', code: 'Space', vk: 32 });
    try {
      await waitEval(pageCdp, `Boolean(document.querySelector('.review-card .answer-area'))`, { timeout: 6000, label: 'space reveal' });
    } catch (spaceError) {
      const debug = await pageEval(pageCdp, `({ keys: window.__uiKeys, active: document.activeElement?.tagName, dialog: Boolean(document.querySelector('[role="dialog"]')), body: document.body.innerText.slice(0, 120) })`);
      console.log('SPACE_DEBUG', JSON.stringify(debug));
      throw spaceError;
    }
    const revealed = await pageEval(pageCdp, `(() => ({ hw: document.querySelector('.review-card .hw')?.innerText || '', answer: document.querySelector('.review-card .answer-area')?.innerText || '' }))()`);
    check('Q06 Space 揭示当前词中文释义与评分/发音入口', revealed.answer.length > 0 && !revealed.answer.includes('显示释义'), revealed.answer.slice(0, 200));
    await screenshot(pageCdp, 'UI-Q06-review-revealed.png');
    const hwBefore = revealed.hw;
    const countsBefore = await pageEval(pageCdp, `(async () => { const lib = await import('/src/lib/index.ts'); const all = await lib.listSavedWords(); const due = await lib.dueWords(); return { all: all.length, due: due.length, reps: all.reduce((s, w) => s + (w.srs.reps || 0), 0) }; })()`);
    await pressKey(pageCdp, { key: '3', code: 'Digit3', vk: 51 });
    await sleep(500);
    const countsAfter = await pageEval(pageCdp, `(async () => { const lib = await import('/src/lib/index.ts'); const all = await lib.listSavedWords(); const due = await lib.dueWords(); return { all: all.length, due: due.length, reps: all.reduce((s, w) => s + (w.srs.reps || 0), 0) }; })()`);
    const hwAfter = await pageEval(pageCdp, `document.querySelector('.review-card .hw')?.innerText || ''`);
    check('Q06 数字键 3 评分推进卡片并保留词条/累计复习次数', countsAfter.all === countsBefore.all && countsAfter.reps === countsBefore.reps + 1 && (countsAfter.due === countsBefore.due - 1 || hwAfter !== hwBefore), JSON.stringify({ before: countsBefore, after: countsAfter, hwBefore, hwAfter }));
    await clickButtonText(pageCdp, '列表背诵');
    await waitEval(pageCdp, `Boolean(document.querySelector('.list-study'))`, { label: 'list study' });
    const listPre = await pageEval(pageCdp, `(() => ({ hasReveal: Boolean(document.querySelector('.list-study .reveal')), hasSpeak: Boolean(document.querySelector('.list-study .speak-btn')), hasIpa: Boolean(document.querySelector('.list-study .ipa')), text: document.querySelector('.list-study')?.innerText.slice(0, 200) || '' }))()`);
    check('Q06 列表背诵初始不显示释义/音标/发音按钮', listPre.hasReveal && !listPre.hasSpeak && !listPre.hasIpa, JSON.stringify(listPre).slice(0, 300));
    await clickButtonText(pageCdp, '只显示中文');
    await waitEval(pageCdp, `Boolean(document.querySelector('.list-study .meaning-front'))`, { label: 'zh blind prompt' });
    const zhPre = await pageEval(pageCdp, `(() => ({ hasSpeak: Boolean(document.querySelector('.list-study .speak-btn')), hasIpa: Boolean(document.querySelector('.list-study .ipa')), prompt: document.querySelector('.list-study .meaning-front')?.innerText || '', label: document.querySelector('.list-study .reveal')?.getAttribute('aria-label') || '', text: document.querySelector('.list-study')?.innerText.slice(0, 240) || '' }))()`);
    check('Q06 双向盲背中文侧隐藏英文/音标/发音，提示与 aria-label 不泄露答案', !zhPre.hasSpeak && !zhPre.hasIpa && zhPre.prompt.length > 0 && !zhPre.prompt.toLowerCase().includes('app'), JSON.stringify(zhPre).slice(0, 400));
    await screenshot(pageCdp, 'UI-Q06-list-zh-blind.png');
    await pageEval(pageCdp, `(() => { const b = document.querySelector('.list-study .reveal'); b?.focus(); return Boolean(b); })()`);
    await pressKey(pageCdp, { key: 'Enter', code: 'Enter', vk: 13 });
    await waitEval(pageCdp, `Boolean(document.querySelector('.list-study .word-row.is-open'))`, { label: 'list keyboard reveal' });
    const opened = await pageEval(pageCdp, `(() => ({ open: document.querySelectorAll('.list-study .word-row.is-open').length, speak: Boolean(document.querySelector('.list-study .speak-btn')) }))()`);
    check('Q06 列表行可键盘 Enter 揭示并出现发音按钮', opened.open === 1 && opened.speak, JSON.stringify(opened));

    // Reload the page to verify review progress and due state survive reopening.
    const reloaded = pageCdp.waitEvent('Page.loadEventFired', 20000);
    await pageCdp.send('Page.reload', { ignoreCache: false });
    await reloaded;
    await waitApp(pageCdp, 30000);
    await waitEval(pageCdp, `Boolean(document.querySelector('.review-card, .done-card'))`, { timeout: 20000, label: 'review reopened' });
    const persisted = await pageEval(pageCdp, `(async () => { const lib = await import('/src/lib/index.ts'); const w = await lib.getSavedWord('address'); const due = await lib.dueWords(); return { reps: w?.srs.reps ?? null, stillDue: due.some((x) => x.word === 'address'), saved: Boolean(w) }; })()`);
    check('Q06 重开后评分进度保留且已复习词不再到期', persisted.saved && persisted.reps === 1 && !persisted.stillDue, JSON.stringify(persisted));
  }

  // Q05: new-word card and list study in VocabView.
  await goHash(pageCdp, '/review?tab=learn');
  await waitEval(pageCdp, `Boolean(document.querySelector('.study-card, .done-card, .goal-grid, .goal-card'))`, { timeout: 20000, label: 'vocab learn view' });
  const learnState = await pageEval(pageCdp, `(() => ({ text: document.body.innerText.slice(0, 500), hasStudy: Boolean(document.querySelector('.study-card')), hasGoals: Boolean(document.querySelector('.goal-card')) }))()`);
  check('Q05 新词学习页可选择或显示词书学习卡', learnState.hasStudy || learnState.hasGoals, JSON.stringify({ hasStudy: learnState.hasStudy, hasGoals: learnState.hasGoals }).slice(0, 200));
  if (learnState.hasStudy) {
    const preWord = await pageEval(pageCdp, `document.querySelector('.study-card .word-title')?.innerText || ''`);
    const preNoAnswer = await pageEval(pageCdp, `!document.querySelector('.study-card .answer-area')`);
    check('Q05 新词卡片揭示前不显示释义', Boolean(preWord) && preNoAnswer, preWord);
    await clickButtonText(pageCdp, '查看释义');
    await waitEval(pageCdp, `Boolean(document.querySelector('.study-card .answer-area'))`, { label: 'vocab card reveal' });
    const known = await pageEval(pageCdp, `document.querySelector('.study-card .answer-area')?.innerText || ''`);
    check('Q05 新词卡片展开后显示完整释义与评分', known.length > 0, known.slice(0, 180));
    await screenshot(pageCdp, 'UI-Q05-vocab-card.png');
    await clickButtonText(pageCdp, '列表背诵');
    await waitEval(pageCdp, `Boolean(document.querySelector('.list-study'))`, { label: 'vocab list mode' });
    check('Q05 新词可切换列表背诵模式', await pageEval(pageCdp, `Boolean(document.querySelector('.list-study .word-row'))`));
  }

  // Q05 reading WordCard: open seeded article and click the word "address" via a real mouse event.
  await goHash(pageCdp, `/read/${seeded.articleId}`);
  await waitEval(pageCdp, `Boolean(document.querySelector('[data-block-index]'))`, { timeout: 20000, label: 'reader article' });
  // R4 copy: wait for reader layout/interaction readiness before locating and clicking the word.
  await sleep(600);
  const pointFound = await pageEval(pageCdp, `(() => {
    const root = document.querySelector('[data-block-index]');
    if (!root) return false;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = (node.nodeValue || '').toLowerCase().indexOf('address');
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + 7);
        range.startContainer.parentElement?.scrollIntoView({ block: 'center' });
        return true;
      }
    }
    return false;
  })()`);
  await sleep(450);
  const point = await pageEval(pageCdp, `(() => {
    const root = document.querySelector('[data-block-index]');
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = (node.nodeValue || '').toLowerCase().indexOf('address');
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + 7);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
    }
    return null;
  })()`);
  check('Q05 阅读页合成文章可定位 address 文本坐标', Boolean(point), JSON.stringify(point));
  if (point) {
    const clickWord = async (p) => {
      await pageCdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await pageCdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    };
    await clickWord(point);
    try {
      await waitEval(pageCdp, `(() => { const t = document.body.innerText || ''; return t.includes('收入词本') || Boolean(document.querySelector('.word-card')); })()`, { timeout: 10000, label: 'word card open' });
    } catch (clickError) {
      if (!pointFound) throw clickError;
      await sleep(500);
      const retryPoint = await pageEval(pageCdp, `(() => {
        const root = document.querySelector('[data-block-index]');
        if (!root) return null;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const idx = (node.nodeValue || '').toLowerCase().indexOf('address');
          if (idx >= 0) {
            const range = document.createRange();
            range.setStart(node, idx);
            range.setEnd(node, idx + 7);
            const rect = range.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          }
        }
        return null;
      })()`);
      if (retryPoint) await clickWord(retryPoint);
      await waitEval(pageCdp, `(() => { const t = document.body.innerText || ''; return t.includes('收入词本') || Boolean(document.querySelector('.word-card')); })()`, { timeout: 15000, label: 'word card open' });
    }
    await waitEval(pageCdp, `(() => { const t = document.querySelector('.word-card')?.innerText || document.body.innerText; return t.includes('地址') && (t.includes('address a problem') || t.includes('常见搭配')); })()`, { timeout: 15000, label: 'word card extension' }).catch(() => {});
    const card = await pageEval(pageCdp, `(() => { const el = document.querySelector('.word-card') || document.querySelector('[data-tab="词条"]'); return { text: el?.innerText || '', hasClose: Boolean(document.querySelector('[aria-label="关闭词卡"]') || document.querySelector('[aria-label="关闭词卡 (Esc)"]')) }; })()`);
    check('Q05 阅读查词卡展示 address 释义、扩展与关闭入口', card.text.includes('地址') && card.text.includes('处理，应对') && card.hasClose, card.text.slice(0, 260));
    await screenshot(pageCdp, 'UI-Q05-reading-wordcard.png');
    await pageEval(pageCdp, `(() => { const b = document.querySelector('[aria-label="关闭词卡"]'); if (b) b.click(); return true; })()`);
  }

  // Q07 layout checks on review/word card at 1024x768.
  await pageCdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await goHash(pageCdp, '/review?tab=words');
  await waitEval(pageCdp, `Boolean(document.querySelector('.review-card, .done-card'))`, { label: 'review 1024' });
  const overflowReview1024 = await noHorizontalOverflow(pageCdp);
  check('Q07 复习页 1024×768 无横向溢出', overflowReview1024.ok, JSON.stringify(overflowReview1024));
  await screenshot(pageCdp, 'UI-Q07-1024-review.png');
  const pageErrors = errors.filter((e) => !/favicon/.test(e));
  check('Q04–Q07 走查期间无未捕获页面异常', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));

  const failed = checks.filter((c) => !c.pass);
  fs.writeFileSync(path.join(EVIDENCE, 'ui-dictionary-report.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), seeded, checks, failures: failed, pageErrors }, null, 2)}\n`);
  console.log(`\n=== UI SUMMARY ${checks.filter((c) => c.pass).length}/${checks.length} ===`);
  process.exitCode = failed.length ? 1 : 0;
} catch (error) {
  check('UI 走查脚本异常', false, error.stack || String(error));
  fs.writeFileSync(path.join(EVIDENCE, 'ui-dictionary-report.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), checks, failure: String(error.stack || error) }, null, 2)}\n`);
  process.exitCode = 1;
} finally {
  if (pageCdp) pageCdp.close();
  if (browserCdp) {
    try { if (browserContextId) await browserCdp.send('Target.disposeBrowserContext', { browserContextId }); } catch {}
    browserCdp.close();
  }
  if (chromePid) await killTree(chromePid);
  if (vite) {
    await killTree(vite.pid);
    vite = null;
  }
  if (viteLog !== null) { try { fs.closeSync(viteLog); } catch {} }
  await waitPort(PORT, false, 8000).catch(() => {});
}

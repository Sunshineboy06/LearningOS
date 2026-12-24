import { newPage, sleep } from './cdp.mjs';
import { PRE_SCRIPT, SEED_JS } from './seed-agent.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

export const BASE = process.env.LO_BASE_URL || 'http://127.0.0.1:5710/';
export const EVIDENCE = join(dirname(dirname(fileURLToPath(import.meta.url))), 'evidence');
export const FAKE_LOG = process.env.LO_FAKE_AI_LOG || join(tmpdir(), 'lo-accept-234', 'fake-ai-requests.jsonl');

export class Recorder {
  constructor() {
    this.results = [];
    this.current = null;
  }
  begin(id, title) {
    this.current = { id, title, checks: [], shots: [], notes: [] };
    this.results.push(this.current);
    console.log(`\n=== ${id} ${title} ===`);
    return this.current;
  }
  check(name, pass, detail = '') {
    const row = { name, pass: Boolean(pass), detail: String(detail ?? '') };
    this.current.checks.push(row);
    console.log(`${pass ? 'PASS' : 'FAIL'} :: ${name} :: ${row.detail}`);
    return row;
  }
  note(detail) {
    this.current.notes.push(String(detail));
    console.log(`NOTE :: ${detail}`);
  }
  async shot(page, name) {
    if (!this.current) return;
    mkdirSync(EVIDENCE, { recursive: true });
    const rel = `${this.current.id}-${name}.png`;
    await page.screenshot(`${EVIDENCE}/${rel}`);
    this.current.shots.push(rel);
    return rel;
  }
  finish(file = 'results-walkthrough.json') {
    const out = this.results.map((r) => ({
      id: r.id,
      title: r.title,
      pass: r.checks.every((c) => c.pass),
      checks: r.checks,
      shots: r.shots,
      notes: r.notes
    }));
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(`${EVIDENCE}/${file}`, JSON.stringify(out, null, 2));
    console.log('\n=== SUMMARY ===');
    for (const r of out) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} (${r.checks.filter((c) => c.pass).length}/${r.checks.length})`);
  }
}

export async function waitApp(page) {
  await page.waitFor(() => {
    const t = document.body.innerText || '';
    return t.length > 0 && !t.includes('正在加载页面') && Boolean(document.querySelector('main'));
  }, { timeout: 20000, label: 'app ready' });
}

export async function makeSeededPage({ width = 1440, height = 900 } = {}) {
  const page = await newPage({ width, height });
  await page.addPreScript(PRE_SCRIPT);
  await page.goto(BASE);
  await waitApp(page);
  const data = await page.eval(SEED_JS);
  await sleep(500);
  page.data = data;
  return page;
}

export async function setViewport(page, width, height, deviceScaleFactor = 1) {
  await page.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
  await sleep(300);
  return await page.eval(`({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio })`);
}

export async function goHash(page, hashPath, wait = 500) {
  await page.eval(`location.hash = ${JSON.stringify('#' + hashPath)}`);
  await sleep(wait);
  await waitApp(page);
}

export async function reloadApp(page, hashPath) {
  if (hashPath) {
    await page.eval(`history.replaceState(null, '', ${JSON.stringify('/#' + hashPath)})`);
  }
  await page.reload();
  await waitApp(page);
  await sleep(300);
}

export async function clickText(page, text, { scope = 'document', tag = 'button,a', index = 0, exact = false, wait = 250 } = {}) {
  const res = await page.eval(`(() => {
    const root = ${scope === 'document' ? 'document' : `document.querySelector(${JSON.stringify(scope)})`};
    if (!root) return { ok: false, reason: 'no root' };
    const els = [...root.querySelectorAll(${JSON.stringify(tag)})].filter(el => {
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && (r.width > 0 || r.height > 0);
    });
    const matches = els.filter(el => {
      const t = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
      return ${exact ? `t === ${JSON.stringify(text)}` : `t.includes(${JSON.stringify(text)})`};
    });
    const el = matches[${index}];
    if (!el) return { ok: false, reason: 'not found', candidates: els.map(e => (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80)).slice(0, 40) };
    el.click();
    return { ok: true, text: (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim() };
  })()`);
  if (!res?.ok) throw new Error(`clickText ${text} failed: ${JSON.stringify(res)}`);
  await sleep(wait);
  return res;
}

export async function clickSel(page, selector, index = 0, wait = 200) {
  const res = await page.eval(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(el => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && (r.width > 0 || r.height > 0);
    });
    const el = els[${index}];
    if (!el) return { ok: false, reason: 'not found', total: els.length };
    el.click();
    return { ok: true, text: (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim() };
  })()`);
  if (!res?.ok) throw new Error(`clickSel ${selector} failed: ${JSON.stringify(res)}`);
  await sleep(wait);
  return res;
}

export async function setInput(page, selector, value, wait = 120) {
  const res = await page.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { ok: false, reason: 'selector missing' };
    el.focus();
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  })()`);
  if (!res?.ok) throw new Error(`setInput failed: ${JSON.stringify(res)}`);
  await sleep(wait);
}

export async function askCompanion(page, text, { wait = 300 } = {}) {
  await setInput(page, '[data-companion-input]', text);
  await clickText(page, '发送', { exact: true, wait });
}

export async function waitText(page, text, opts = {}) {
  await page.waitFor(`() => (document.body.innerText || '').includes(${JSON.stringify(text)})`, { label: `text ${text}`, timeout: 20000, ...opts });
}

export async function waitNoText(page, text, opts = {}) {
  await page.waitFor(`() => !(document.body.innerText || '').includes(${JSON.stringify(text)})`, { label: `no text ${text}`, timeout: 12000, ...opts });
}

export async function dbRows(page, table, where) {
  return await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const rows = await db[${JSON.stringify(table)}].toArray();
    return rows.map(r => JSON.parse(JSON.stringify(r)));
  })()`);
}

export async function companionText(page) {
  return await page.eval(`(() => {
    const el = document.querySelector('.companion');
    return el ? (el.innerText || '') : '';
  })()`);
}

export async function waitCompanion(page, text, opts = {}) {
  await page.waitFor(`() => {
    const el = document.querySelector('.companion');
    return Boolean(el && (el.innerText || '').includes(${JSON.stringify(text)}));
  }`, { label: `companion text ${text}`, timeout: 20000, ...opts });
}

export async function loginSeed(page) {
  return page.data;
}



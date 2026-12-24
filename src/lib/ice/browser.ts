import type { IceToolResult } from '../types';
import {
  browserSurfaceAction,
  browserSurfaceEval,
  isDesktopShell,
  normalizePublicBrowserUrl,
  openReadingBrowser,
  type StudyBrowserAction,
  type StudyBrowserSurfaceKey
} from '../desktop-api';
import { fail } from './manifest';

const ok = (data: unknown): IceToolResult => ({ ok: true, data });

const SURFACES: readonly StudyBrowserSurfaceKey[] = ['window', 'pane'];
const REF_RE = /^e\d{1,4}$/;
const SCRIPT_TAIL = '\n';
const READ_SCRIPT = `(function(){
  try {
    var old = document.querySelectorAll('[data-ice-ref]');
    for (var i = 0; i < old.length; i++) old[i].removeAttribute('data-ice-ref');
    var nodes = Array.prototype.slice.call(document.querySelectorAll(
      'a[href],button,input,textarea,select,[role="button"],[role="link"],[contenteditable="true"],summary'
    )).slice(0, 150);
    var elements = [];
    for (var j = 0; j < nodes.length; j++) {
      var el = nodes[j];
      var ref = 'e' + (j + 1);
      el.setAttribute('data-ice-ref', ref);
      var label = (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || el.getAttribute('placeholder') || el.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
      var item = { ref: ref, tag: el.tagName.toLowerCase() };
      if (el.getAttribute('type')) item.type = el.getAttribute('type');
      if (el.getAttribute('href')) item.href = String(el.href || '').slice(0, 300);
      if (label) item.label = label;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (el.type !== 'password') item.value = String(el.value || '').slice(0, 80);
        if (el.disabled) item.disabled = true;
      }
      if (el.tagName === 'SELECT') {
        item.options = Array.prototype.slice.call(el.options).slice(0, 20).map(function(o){
          return { value: String(o.value || '').slice(0, 80), label: (o.textContent || '').trim().slice(0, 60) };
        });
      }
      elements.push(item);
    }
    var text = ((document.body && document.body.innerText) || '').replace(/\\s+/g, ' ').trim();
    return JSON.stringify({
      url: location.href,
      title: document.title || '',
      ready: document.readyState || '',
      text: text.slice(0, 6000),
      textTruncated: text.length > 6000,
      elements: elements
    });
  } catch (e) {
    return JSON.stringify({ error: String((e && e.message) || e) });
  }
})()${SCRIPT_TAIL}`;

function clickScript(ref: string): string {
  return `(function(ref){
    try {
      var el = document.querySelector('[data-ice-ref="' + ref + '"]');
      if (!el) return JSON.stringify({ ok: false, error: '元素已失效，请先调用 browser.read 重新读取页面' });
      try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (_) {}
      el.click();
      var label = (el.getAttribute('aria-label') || el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
      return JSON.stringify({ ok: true, tag: el.tagName.toLowerCase(), label: label, url: location.href, title: document.title });
    } catch (e) {
      return JSON.stringify({ ok: false, error: String((e && e.message) || e) });
    }
  })(${JSON.stringify(ref)})`;
}

function fillScript(ref: string, text: string): string {
  return `(function(ref, text){
    try {
      var el = document.querySelector('[data-ice-ref="' + ref + '"]');
      if (!el) return JSON.stringify({ ok: false, error: '元素已失效，请先调用 browser.read 重新读取页面' });
      var tag = el.tagName;
      if (tag === 'SELECT') {
        var opts = Array.prototype.slice.call(el.options);
        var match = opts.find(function(o){ return o.value === text; }) ||
          opts.find(function(o){ return (o.textContent || '').trim() === text.trim(); }) ||
          opts.find(function(o){ return (o.textContent || '').toLowerCase().indexOf(text.toLowerCase()) >= 0; });
        if (!match) return JSON.stringify({ ok: false, error: '下拉选项中没有找到：' + text });
        el.value = match.value;
      } else if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (tag === 'INPUT' && el.type === 'file') {
          return JSON.stringify({ ok: false, error: '这是文件上传框，不能直接填写；需要上传文件时请让用户自己选择' });
        }
        var proto = tag === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        var setter = Object.getOwnPropertyDescriptor(proto, 'value');
        if (setter && setter.set) setter.set.call(el, text); else el.value = text;
      } else if (el.isContentEditable) {
        el.textContent = text;
      } else {
        return JSON.stringify({ ok: false, error: '这个元素不能填写，请用 browser.read 查找输入框' });
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      var value = el.type === 'password' ? '' : String(el.value || el.textContent || '').slice(0, 120);
      return JSON.stringify({ ok: true, value: value, url: location.href, title: document.title });
    } catch (e) {
      return JSON.stringify({ ok: false, error: String((e && e.message) || e) });
    }
  })(${JSON.stringify(ref)}, ${JSON.stringify(text)})`;
}

function findScript(query: string): string {
  return `(function(query){
    try {
      var text = ((document.body && document.body.innerText) || '').replace(/\\s+/g, ' ');
      var lower = text.toLowerCase();
      var q = query.toLowerCase();
      var matches = [];
      var from = 0;
      while (matches.length < 8) {
        var idx = lower.indexOf(q, from);
        if (idx < 0) break;
        matches.push(text.slice(Math.max(0, idx - 60), Math.min(text.length, idx + q.length + 120)));
        from = idx + Math.max(1, q.length);
      }
      return JSON.stringify({ ok: true, query: query, count: matches.length, matches: matches, url: location.href, title: document.title });
    } catch (e) {
      return JSON.stringify({ ok: false, error: String((e && e.message) || e) });
    }
  })(${JSON.stringify(query)})`;
}

function scrollScript(direction: string): string {
  return `(function(direction){
    try {
      var height = window.innerHeight || 600;
      if (direction === 'top') window.scrollTo(0, 0);
      else if (direction === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight || document.body.scrollHeight || 0);
      else window.scrollBy(0, direction === 'up' ? -height * 0.8 : height * 0.8);
      return JSON.stringify({ ok: true, scrollY: window.scrollY || 0, scrollHeight: document.documentElement.scrollHeight || 0 });
    } catch (e) {
      return JSON.stringify({ ok: false, error: String((e && e.message) || e) });
    }
  })(${JSON.stringify(direction)})`;
}

interface BrowserEvalResult {
  surface: StudyBrowserSurfaceKey;
  raw: string;
}

async function evalFirstAvailable(script: string): Promise<BrowserEvalResult> {
  let lastError = '';
  for (const surface of SURFACES) {
    try {
      const raw = await browserSurfaceEval(surface, script);
      return { surface, raw };
    } catch (error) {
      lastError = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
    }
  }
  throw new Error(lastError || '浏览器尚未打开');
}

function parseEvalJson(raw: string): Record<string, unknown> | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === 'string') {
      const nested = JSON.parse(parsed) as unknown;
      return nested && typeof nested === 'object' && !Array.isArray(nested) ? nested as Record<string, unknown> : undefined;
    }
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

const NO_BROWSER = '内置学习浏览器页面尚未就绪；请先调用 library.open_in_browser 或 browser.navigate 打开网址，稍等片刻再调用 browser.read';

export async function runBrowserCapability(name: string, args: Record<string, unknown>): Promise<IceToolResult> {
  if (name === 'browser.navigate') {
    const url = typeof args.url === 'string' ? args.url.trim() : '';
    const action = typeof args.action === 'string' ? args.action : '';
    if (!url && !action) return fail('invalid_input', '请提供 url，或提供 action（back/forward/reload）', ['url', 'action']);
    if (url) {
      let href: string;
      try {
        href = normalizePublicBrowserUrl(url);
      } catch (error) {
        return fail('invalid_input', error instanceof Error ? error.message : '仅支持打开公开网页链接', ['url']);
      }
      try {
        await openReadingBrowser(href);
      } catch (error) {
        return fail('execution_failed', error instanceof Error && error.message ? error.message : '学习浏览器未能打开');
      }
      return { ok: true, data: { opened: true, url: href }, summary: `已用学习浏览器打开 ${href}` };
    }
    if (!['back', 'forward', 'reload'].includes(action)) return fail('invalid_input', 'action 只支持 back、forward、reload', ['action']);
    try {
      let done = false;
      let last = '';
      for (const surface of SURFACES) {
        try {
          await browserSurfaceAction(surface, action as StudyBrowserAction);
          done = true;
          break;
        } catch (error) {
          last = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
        }
      }
      if (!done) return fail('execution_failed', last || NO_BROWSER);
      return ok({ action });
    } catch {
      return fail('execution_failed', '学习浏览器操作失败');
    }
  }

  let script: string;
  if (name === 'browser.read') {
    script = READ_SCRIPT;
  } else if (name === 'browser.click') {
    const ref = typeof args.ref === 'string' ? args.ref.trim() : '';
    if (!REF_RE.test(ref)) return fail('invalid_input', '请用 browser.read 返回的元素 ref（如 e1）', ['ref']);
    script = clickScript(ref);
  } else if (name === 'browser.fill') {
    const ref = typeof args.ref === 'string' ? args.ref.trim() : '';
    if (!REF_RE.test(ref)) return fail('invalid_input', '请用 browser.read 返回的元素 ref（如 e1）', ['ref']);
    const text = typeof args.text === 'string' ? args.text : String(args.text ?? '');
    if (text.length > 10_000) return fail('invalid_input', '填写内容过长', ['text']);
    script = fillScript(ref, text);
  } else if (name === 'browser.find') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) return fail('invalid_input', '请提供要查找的文字', ['query']);
    if (query.length > 200) return fail('invalid_input', '查找文字过长', ['query']);
    script = findScript(query);
  } else if (name === 'browser.scroll') {
    const direction = typeof args.direction === 'string' ? args.direction : 'down';
    if (!['up', 'down', 'top', 'bottom'].includes(direction)) return fail('invalid_input', 'direction 只支持 up、down、top、bottom', ['direction']);
    script = scrollScript(direction);
  } else {
    return fail('not_supported', '当前没有这个浏览器接口');
  }
  if (!isDesktopShell()) {
    return fail('not_supported', '学习浏览器页面操作需要在桌面应用中运行；网页版只能用系统浏览器打开链接');
  }

  let evaluated: BrowserEvalResult;
  try {
    evaluated = await evalFirstAvailable(script);
  } catch {
    return fail('not_found', NO_BROWSER);
  }
  const data = parseEvalJson(evaluated.raw);
  if (!data) return fail('execution_failed', '浏览器页面没有返回可读结果，请确认页面已加载后重试');
  if (typeof data.error === 'string' && data.error) return fail('execution_failed', data.error);
  if (data.ok === false) return fail('execution_failed', typeof data.error === 'string' && data.error ? data.error : '浏览器页面操作未完成');
  const surface = evaluated.surface;
  if (name === 'browser.read') {
    const elements = Array.isArray(data.elements) ? data.elements : [];
    return { ok: true, data: { ...data, surface }, summary: `已读取「${String(data.title || '网页')}」：${elements.length} 个可交互元素` };
  }
  if (name === 'browser.click') return { ok: true, data: { ...data, surface }, summary: `已点击 ${String(data.tag || '元素')}${data.label ? `「${String(data.label)}」` : ''}` };
  if (name === 'browser.fill') return { ok: true, data: { ...data, surface }, summary: '已填写并触发表单输入事件' };
  if (name === 'browser.find') return { ok: true, data: { ...data, surface }, summary: `找到 ${String(data.count ?? 0)} 处匹配` };
  return { ok: true, data: { ...data, surface }, summary: `已滚动页面（scrollY=${String(data.scrollY ?? 0)}）` };
}

export const BROWSER_EVAL_SCRIPTS = { READ_SCRIPT, clickScript, fillScript, findScript, scrollScript };

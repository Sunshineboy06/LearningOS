import type { IceToolResult } from '../types';
import {
  browserSurfaceAction,
  browserSurfaceEval,
  closeReadingBrowser,
  getStudyBrowserStatus,
  isDesktopShell,
  normalizePublicBrowserUrl,
  openReadingBrowser,
  type StudyBrowserAction,
  type StudyBrowserStatus,
  type StudyBrowserSurfaceKey
} from '../desktop-api';
import { fail } from './manifest';

const ok = (data: unknown): IceToolResult => ({ ok: true, data });

const SURFACES: readonly StudyBrowserSurfaceKey[] = ['window', 'pane'];
const REF_RE = /^e\d{1,4}$/;
const SCRIPT_TAIL = '\n';
const POLL_INTERVAL_MS = 120;
const NAVIGATE_READY_TIMEOUT_MS = 12_000;
const INTERACTION_SETTLE_TIMEOUT_MS = 8_000;
const NAV_DETECT_WINDOW_MS = 360;
const SPA_SETTLE_MS = 220;
const DEFAULT_READ_LIMIT = 6000;
const MAX_READ_LIMIT = 20_000;

function readScript(offset = 0, limit = DEFAULT_READ_LIMIT): string {
  const safeOffset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  const safeLimit = Number.isSafeInteger(limit) && limit >= 1
    ? Math.min(MAX_READ_LIMIT, limit)
    : DEFAULT_READ_LIMIT;
  return `(function(offset, limit){
  try {
    var old = document.querySelectorAll('[data-ice-ref]');
    for (var i = 0; i < old.length; i++) old[i].removeAttribute('data-ice-ref');
    var rawNodes = Array.prototype.slice.call(document.querySelectorAll(
      'a[href],button,input,textarea,select,[role="button"],[role="link"],[contenteditable="true"],summary'
    ));
    var nodes = [];
    for (var k = 0; k < rawNodes.length && nodes.length < 150; k++) {
      var cand = rawNodes[k];
      if (cand.tagName === 'INPUT' && cand.type === 'hidden') continue;
      if (cand.hidden || cand.getAttribute('aria-hidden') === 'true') continue;
      if (typeof getComputedStyle === 'function') {
        var style = getComputedStyle(cand);
        if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;
      }
      nodes.push(cand);
    }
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
    var fullText = ((document.body && document.body.innerText) || '').replace(/\\s+/g, ' ').trim();
    var totalChars = fullText.length;
    var slice = fullText.slice(offset, offset + limit);
    var endOffset = offset + slice.length;
    var hasMore = endOffset < totalChars;
    return JSON.stringify({
      url: location.href,
      title: document.title || '',
      ready: document.readyState || '',
      text: slice,
      offset: offset,
      limit: limit,
      totalChars: totalChars,
      textTruncated: hasMore,
      hasMore: hasMore,
      nextOffset: hasMore ? endOffset : null,
      elements: elements
    });
  } catch (e) {
    return JSON.stringify({ error: String((e && e.message) || e) });
  }
})(${JSON.stringify(safeOffset)}, ${JSON.stringify(safeLimit)})${SCRIPT_TAIL}`;
}

const READ_SCRIPT = readScript(0, DEFAULT_READ_LIMIT);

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

function fillScript(ref: string, text: string, submit = false): string {
  return `(function(ref, text, submit){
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
      var submitted = false;
      if (submit) {
        try {
          if (typeof el.focus === 'function') el.focus();
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
          el.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
          el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
          if (el.form) {
            if (typeof el.form.requestSubmit === 'function') el.form.requestSubmit();
            else if (typeof el.form.submit === 'function') el.form.submit();
          }
          submitted = true;
        } catch (_) {}
      }
      var value = el.type === 'password' ? '' : String(el.value || el.textContent || '').slice(0, 120);
      return JSON.stringify({ ok: true, value: value, submitted: submitted, url: location.href, title: document.title });
    } catch (e) {
      return JSON.stringify({ ok: false, error: String((e && e.message) || e) });
    }
  })(${JSON.stringify(ref)}, ${JSON.stringify(text)}, ${JSON.stringify(submit)})`;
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

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function safeBrowserStatus(): Promise<StudyBrowserStatus | null> {
  if (!isDesktopShell()) return null;
  try {
    return await getStudyBrowserStatus();
  } catch {
    return null;
  }
}

async function waitForBrowserSettle(opts: {
  timeoutMs: number;
  prevNavSeq?: number;
  detectWindowMs?: number;
  requireSurfaceReady?: boolean;
  signal?: AbortSignal;
}): Promise<StudyBrowserStatus | null> {
  if (!isDesktopShell()) return null;
  const deadline = Date.now() + opts.timeoutMs;
  const detectDeadline = opts.detectWindowMs ? Date.now() + opts.detectWindowMs : 0;
  let last = await safeBrowserStatus();
  if (!last) return null;
  let sawNavOrLoading = opts.prevNavSeq === undefined
    ? true
    : last.loading || last.navSeq !== opts.prevNavSeq;

  while (Date.now() < deadline && !opts.signal?.aborted) {
    const readySurface = last.windowReady || last.paneReady;
    if (opts.prevNavSeq !== undefined && !sawNavOrLoading) {
      if (last.loading || last.navSeq !== opts.prevNavSeq) {
        sawNavOrLoading = true;
      } else if (Date.now() >= detectDeadline) {
        // Click or action did not start a full navigation; return promptly after brief SPA settle.
        return last;
      }
    }
    const surfaceOk = opts.requireSurfaceReady ? readySurface : true;
    if (sawNavOrLoading && surfaceOk && !last.loading) {
      await abortableSleep(SPA_SETTLE_MS, opts.signal);
      return (await safeBrowserStatus()) ?? last;
    }
    await abortableSleep(POLL_INTERVAL_MS, opts.signal);
    const next = await safeBrowserStatus();
    if (!next) return last;
    last = next;
  }
  return last;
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

const NO_BROWSER = '内置学习浏览器页面尚未就绪；请先调用 browser.navigate 打开网址';

export async function runBrowserCapability(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal
): Promise<IceToolResult> {
  if (name === 'browser.close') {
    if (!isDesktopShell()) {
      return { ok: true, data: { closed: false }, summary: '当前为网页版，无需关闭内置浏览器窗口' };
    }
    try {
      const closed = await closeReadingBrowser();
      return {
        ok: true,
        data: { closed },
        summary: closed ? '已关闭学习浏览器窗口' : '学习浏览器窗口已处于关闭状态'
      };
    } catch (error) {
      return fail('execution_failed', error instanceof Error && error.message ? error.message : '关闭学习浏览器失败');
    }
  }

  if (name === 'browser.navigate') {
    const url = typeof args.url === 'string' ? args.url.trim() : '';
    const action = typeof args.action === 'string' ? args.action : '';
    const show = args.show === true;
    if (!url && !action) return fail('invalid_input', '请提供 url，或提供 action（back/forward/reload）', ['url', 'action']);
    if (url) {
      let href: string;
      try {
        href = normalizePublicBrowserUrl(url);
      } catch (error) {
        return fail('invalid_input', error instanceof Error ? error.message : '仅支持打开公开网页链接', ['url']);
      }
      try {
        await openReadingBrowser(href, '', { background: !show });
      } catch (error) {
        return fail('execution_failed', error instanceof Error && error.message ? error.message : '学习浏览器未能打开');
      }
      const status = await waitForBrowserSettle({
        timeoutMs: NAVIGATE_READY_TIMEOUT_MS,
        requireSurfaceReady: true,
        signal
      });
      if (signal?.aborted) return fail('cancelled', '操作已停止');
      const finalUrl = status?.url || href;
      const title = status?.title || '';
      const ready = status ? (status.windowReady && !status.loading) : true;
      return {
        ok: true,
        data: {
          opened: true,
          url: finalUrl,
          ...(title ? { title } : {}),
          ready,
          background: !show
        },
        summary: show
          ? `已用学习浏览器打开 ${title || finalUrl}`
          : `已在后台加载 ${title || finalUrl}`
      };
    }
    if (!['back', 'forward', 'reload'].includes(action)) return fail('invalid_input', 'action 只支持 back、forward、reload', ['action']);
    const before = await safeBrowserStatus();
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
      const after = await waitForBrowserSettle({
        timeoutMs: INTERACTION_SETTLE_TIMEOUT_MS,
        prevNavSeq: before?.navSeq,
        detectWindowMs: NAV_DETECT_WINDOW_MS,
        signal
      });
      if (signal?.aborted) return fail('cancelled', '操作已停止');
      return ok({
        action,
        ...(after?.url ? { url: after.url } : {}),
        ...(after?.title ? { title: after.title } : {})
      });
    } catch {
      return fail('execution_failed', '学习浏览器操作失败');
    }
  }

  let script: string;
  let shouldSettleAfter = false;
  if (name === 'browser.read') {
    const rawOffset = args.offset;
    const rawLimit = args.limit;
    if (rawOffset !== undefined && (!Number.isSafeInteger(rawOffset) || (rawOffset as number) < 0)) {
      return fail('invalid_input', 'offset 必须是大于等于 0 的整数', ['offset']);
    }
    if (rawLimit !== undefined && (!Number.isSafeInteger(rawLimit) || (rawLimit as number) < 1 || (rawLimit as number) > MAX_READ_LIMIT)) {
      return fail('invalid_input', `limit 必须是 1 到 ${MAX_READ_LIMIT} 之间的整数`, ['limit']);
    }
    const offset = typeof rawOffset === 'number' ? rawOffset : 0;
    const limit = typeof rawLimit === 'number' ? rawLimit : DEFAULT_READ_LIMIT;
    script = offset === 0 && limit === DEFAULT_READ_LIMIT ? READ_SCRIPT : readScript(offset, limit);
  } else if (name === 'browser.click') {
    const ref = typeof args.ref === 'string' ? args.ref.trim() : '';
    if (!REF_RE.test(ref)) return fail('invalid_input', '请用 browser.read 返回的元素 ref（如 e1）', ['ref']);
    script = clickScript(ref);
    shouldSettleAfter = true;
  } else if (name === 'browser.fill') {
    const ref = typeof args.ref === 'string' ? args.ref.trim() : '';
    if (!REF_RE.test(ref)) return fail('invalid_input', '请用 browser.read 返回的元素 ref（如 e1）', ['ref']);
    const text = typeof args.text === 'string' ? args.text : String(args.text ?? '');
    if (text.length > 10_000) return fail('invalid_input', '填写内容过长', ['text']);
    const submit = args.submit === true;
    script = fillScript(ref, text, submit);
    shouldSettleAfter = submit;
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

  if (name === 'browser.read') {
    const status = await safeBrowserStatus();
    if (status && (status.windowOpen && (!status.windowReady || status.loading))) {
      await waitForBrowserSettle({
        timeoutMs: INTERACTION_SETTLE_TIMEOUT_MS,
        requireSurfaceReady: true,
        signal
      });
      if (signal?.aborted) return fail('cancelled', '操作已停止');
    }
  }

  const before = shouldSettleAfter ? await safeBrowserStatus() : null;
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

  if (shouldSettleAfter) {
    const after = await waitForBrowserSettle({
      timeoutMs: INTERACTION_SETTLE_TIMEOUT_MS,
      prevNavSeq: before?.navSeq,
      detectWindowMs: NAV_DETECT_WINDOW_MS,
      signal
    });
    if (signal?.aborted) return fail('cancelled', '操作已停止');
    if (after?.url) data.url = after.url;
    if (after?.title) data.title = after.title;
  }

  const surface = evaluated.surface;
  if (name === 'browser.read') {
    const elements = Array.isArray(data.elements) ? data.elements : [];
    const totalChars = typeof data.totalChars === 'number' ? data.totalChars : undefined;
    const offset = typeof data.offset === 'number' ? data.offset : 0;
    const textLen = typeof data.text === 'string' ? data.text.length : 0;
    const pageHint = totalChars !== undefined && (offset > 0 || data.hasMore === true)
      ? `，正文 ${offset}–${offset + textLen} / 共 ${totalChars} 字`
      : '';
    return {
      ok: true,
      data: { ...data, surface },
      summary: `已读取「${String(data.title || '网页')}」：${elements.length} 个可交互元素${pageHint}`
    };
  }
  if (name === 'browser.click') return { ok: true, data: { ...data, surface }, summary: `已点击 ${String(data.tag || '元素')}${data.label ? `「${String(data.label)}」` : ''}` };
  if (name === 'browser.fill') return { ok: true, data: { ...data, surface }, summary: data.submitted ? '已填写并提交表单' : '已填写并触发表单输入事件' };
  if (name === 'browser.find') return { ok: true, data: { ...data, surface }, summary: `找到 ${String(data.count ?? 0)} 处匹配` };
  return { ok: true, data: { ...data, surface }, summary: `已滚动页面（scrollY=${String(data.scrollY ?? 0)}）` };
}

const BROWSER_OPENING_TOOLS = new Set(['browser.navigate', 'library.open_in_browser', 'library.search_books']);
const BROWSER_AUTOMATION_TOOLS = new Set(['browser.read', 'browser.find', 'browser.click', 'browser.fill', 'browser.scroll']);
const USER_KEEP_BROWSER_RE = /(?:用|在).{0,6}浏览器.{0,8}(?:打开|看|播放|浏览)|(?:打开|进入|访问).{0,16}(?:网页|网站|链接|视频|b站|bilibili|mooc|youtube|官网|页面)|看视频|给我看|留着浏览器|保留浏览器|别关浏览器|不要关浏览器/i;

export interface IceBrowserSessionDeps {
  getStatus?: () => Promise<StudyBrowserStatus | null>;
  closeWindow?: () => Promise<boolean>;
}

/**
 * Tracks standalone study-browser ownership within one Ice turn so temporary browser windows
 * opened for searching or reading are deterministically closed when the turn ends, while
 * preserving windows the user already had open or explicitly asked to view.
 */
export class IceBrowserSession {
  private snapshotted = false;
  private existedVisibleBeforeTurn = false;
  private openedByTurn = false;
  private keepOpenForUser = false;
  private openedViaOpenInBrowser = false;
  private usedAutomationAfterOpen = false;
  private readonly getStatus: () => Promise<StudyBrowserStatus | null>;
  private readonly closeWindow: () => Promise<boolean>;

  constructor(deps: IceBrowserSessionDeps = {}) {
    this.getStatus = deps.getStatus ?? safeBrowserStatus;
    this.closeWindow = deps.closeWindow ?? closeReadingBrowser;
  }

  static isOpeningTool(name: string, args: Record<string, unknown>): boolean {
    if (!BROWSER_OPENING_TOOLS.has(name)) return false;
    if (name === 'browser.navigate') return typeof args.url === 'string' && args.url.trim().length > 0;
    return true;
  }

  async beforeTool(name: string, args: Record<string, unknown>): Promise<void> {
    if (this.snapshotted || !IceBrowserSession.isOpeningTool(name, args)) return;
    this.snapshotted = true;
    try {
      const status = await this.getStatus();
      this.existedVisibleBeforeTurn = Boolean(status?.windowOpen && status?.windowVisible);
    } catch {
      this.existedVisibleBeforeTurn = false;
    }
  }

  recordTool(name: string, args: Record<string, unknown>, result: IceToolResult): void {
    if (name === 'browser.close' && result.ok) {
      this.openedByTurn = false;
      this.keepOpenForUser = false;
      this.openedViaOpenInBrowser = false;
      this.usedAutomationAfterOpen = false;
      return;
    }
    const rejectedBeforeOpen = !result.ok && (
      result.code === 'invalid_input' || result.code === 'not_supported' || result.code === 'denied'
    );
    if (name === 'library.search_books' && !rejectedBeforeOpen) {
      if (!this.existedVisibleBeforeTurn) this.openedByTurn = true;
      this.keepOpenForUser = true;
      return;
    }
    if (name === 'library.open_in_browser' && !rejectedBeforeOpen) {
      if (!this.existedVisibleBeforeTurn) this.openedByTurn = true;
      this.openedViaOpenInBrowser = true;
      this.usedAutomationAfterOpen = false;
      // The model declares ownership through the tool contract instead of the host guessing from the
      // user's wording: keepOpen means the user wants this window and it survives the turn.
      if (args.keepOpen === true) this.keepOpenForUser = true;
      return;
    }
    if (name === 'browser.navigate' && typeof args.url === 'string' && args.url.trim() && !rejectedBeforeOpen) {
      if (!this.existedVisibleBeforeTurn) this.openedByTurn = true;
      if (args.show === true) this.keepOpenForUser = true;
      return;
    }
    if (BROWSER_AUTOMATION_TOOLS.has(name) && this.openedByTurn) {
      this.usedAutomationAfterOpen = true;
    }
  }

  shouldAutoClose(userPrompt: string): boolean {
    if (!this.openedByTurn || this.keepOpenForUser) return false;
    if (this.openedViaOpenInBrowser) {
      if (!this.usedAutomationAfterOpen) return false;
      if (USER_KEEP_BROWSER_RE.test(userPrompt)) return false;
    }
    return true;
  }

  async cleanup(userPrompt: string): Promise<boolean> {
    if (!this.shouldAutoClose(userPrompt)) return false;
    this.openedByTurn = false;
    try {
      return await this.closeWindow();
    } catch {
      return false;
    }
  }
}

export const BROWSER_EVAL_SCRIPTS = { READ_SCRIPT, readScript, clickScript, fillScript, findScript, scrollScript };


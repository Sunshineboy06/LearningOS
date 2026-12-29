import { afterEach, describe, expect, it, vi } from 'vitest';

const desktopMocks = vi.hoisted(() => ({
  isDesktop: false,
  openReadingBrowser: vi.fn(async () => {}),
  closeReadingBrowser: vi.fn(async () => true),
  getStudyBrowserStatus: vi.fn(async (): Promise<{
    windowOpen: boolean;
    windowVisible: boolean;
    windowReady: boolean;
    paneReady: boolean;
    loading: boolean;
    navSeq: number;
    url?: string;
    title?: string;
  } | null> => null),
  browserSurfaceAction: vi.fn(async () => {}),
  browserSurfaceEval: vi.fn(async (_surface?: string, _script?: string) => '')
}));

vi.mock('../desktop-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../desktop-api')>();
  return {
    ...actual,
    isDesktopShell: () => desktopMocks.isDesktop,
    openReadingBrowser: desktopMocks.openReadingBrowser,
    closeReadingBrowser: desktopMocks.closeReadingBrowser,
    getStudyBrowserStatus: desktopMocks.getStudyBrowserStatus,
    browserSurfaceAction: desktopMocks.browserSurfaceAction,
    browserSurfaceEval: desktopMocks.browserSurfaceEval
  };
});

import { BROWSER_EVAL_SCRIPTS, IceBrowserSession, runBrowserCapability } from './browser';
import * as lib from '../index';
import { db } from '../db';

afterEach(async () => {
  desktopMocks.isDesktop = false;
  desktopMocks.openReadingBrowser.mockReset().mockResolvedValue(undefined);
  desktopMocks.closeReadingBrowser.mockReset().mockResolvedValue(true);
  desktopMocks.getStudyBrowserStatus.mockReset().mockResolvedValue(null);
  desktopMocks.browserSurfaceAction.mockReset().mockResolvedValue(undefined);
  desktopMocks.browserSurfaceEval.mockReset().mockResolvedValue('');
  vi.unstubAllGlobals();
  localStorage.clear();
  await Promise.all(db.tables.map((table) => table.clear()));
});

describe('Ice browser page capabilities', () => {
  it('reads visible text, filters hidden controls, and tags interactive elements with refs', () => {
    document.body.innerHTML = `
      <h1>线性代数</h1>
      <p>点击下面的按钮继续学习。</p>
      <input type="hidden" name="csrf" value="abc" />
      <a href="https://example.com/hidden" style="display:none">隐藏链接</a>
      <button aria-hidden="true">隐藏按钮</button>
      <a href="https://example.com/next">下一章</a>
      <button>开始练习</button>
      <input type="text" placeholder="搜索课程" value="矩阵" />
      <input type="password" value="secret" />
      <select><option value="a">选项一</option><option value="b">选项二</option></select>
    `;
    const raw = eval(BROWSER_EVAL_SCRIPTS.READ_SCRIPT) as string;
    const data = JSON.parse(raw) as {
      text: string;
      elements: Array<{ ref: string; tag: string; label?: string; value?: string; type?: string; options?: unknown[] }>;
    };
    expect(data.text).toContain('线性代数');
    expect(data.elements).toHaveLength(5);
    expect(data.elements.some((el) => el.label === '隐藏链接' || el.label === '隐藏按钮' || el.type === 'hidden')).toBe(false);
    expect(data.elements[0]).toMatchObject({ ref: 'e1', tag: 'a', label: '下一章' });
    const input = data.elements.find((el) => el.tag === 'input' && el.type === 'text');
    expect(input).toMatchObject({ label: '搜索课程', value: '矩阵' });
    const password = data.elements.find((el) => el.type === 'password');
    expect(password?.value).toBeUndefined();
    expect(document.querySelector('[data-ice-ref="e1"]')?.textContent).toBe('下一章');
  });

  it('clicks a tagged element and reports its label', () => {
    document.body.innerHTML = '<button id="go">开始练习</button>';
    eval(BROWSER_EVAL_SCRIPTS.READ_SCRIPT);
    let clicked = false;
    document.getElementById('go')!.addEventListener('click', () => { clicked = true; });
    const result = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.clickScript('e1')) as string) as { ok: boolean; tag: string; label: string };
    expect(result).toMatchObject({ ok: true, tag: 'button', label: '开始练习' });
    expect(clicked).toBe(true);
    const missing = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.clickScript('e99')) as string) as { ok: boolean; error: string };
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('元素已失效');
  });

  it('fills inputs, selects options, optionally submits, and never reports password values', () => {
    document.body.innerHTML = `
      <form id="search-form"><input id="title" type="text" /></form>
      <textarea id="note"></textarea>
      <select id="level"><option value="a">选项一</option><option value="b">选项二</option></select>
      <input id="upload" type="file" />
    `;
    eval(BROWSER_EVAL_SCRIPTS.READ_SCRIPT);
    const form = document.getElementById('search-form') as HTMLFormElement;
    const input = document.getElementById('title') as HTMLInputElement;
    const textarea = document.getElementById('note') as HTMLTextAreaElement;
    const select = document.getElementById('level') as HTMLSelectElement;
    let submitted = false;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submitted = true;
    });
    const filled = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.fillScript('e1', '高等数学', true)) as string) as { ok: boolean; value: string; submitted: boolean };
    expect(filled).toMatchObject({ ok: true, value: '高等数学', submitted: true });
    expect(input.value).toBe('高等数学');
    expect(submitted).toBe(true);
    eval(BROWSER_EVAL_SCRIPTS.fillScript('e2', '多行内容'));
    expect(textarea.value).toBe('多行内容');
    const selected = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.fillScript('e3', '选项二')) as string) as { ok: boolean; value: string };
    expect(selected).toMatchObject({ ok: true, value: 'b' });
    expect(select.value).toBe('b');
    const file = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.fillScript('e4', 'C:\\secret.txt')) as string) as { ok: boolean; error: string };
    expect(file.ok).toBe(false);
    expect(file.error).toContain('文件上传框');
  });

  it('finds text and scrolls the page', () => {
    document.body.innerHTML = '<p>极限的定义是 ε-δ 语言，极限思想贯穿微积分。</p>';
    const found = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.findScript('极限')) as string) as { ok: boolean; count: number; matches: string[] };
    expect(found.ok).toBe(true);
    expect(found.count).toBe(2);
    expect(found.matches[0]).toContain('极限的定义');
    const scrolled = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.scrollScript('bottom')) as string) as { ok: boolean; scrollY: number };
    expect(scrolled.ok).toBe(true);
  });

  it('rejects invalid refs and unsupported actions', async () => {
    expect(await runBrowserCapability('browser.click', { ref: 'body' })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.fill', { ref: '', text: 'x' })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.navigate', { action: 'download' })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.read', {})).toMatchObject({ ok: false, code: 'not_supported' });
    expect(await runBrowserCapability('browser.unknown', {})).toMatchObject({ ok: false, code: 'not_supported' });
  });

  it('navigates silently in background by default, waits for page load, and supports show: true and browser.close', async () => {
    desktopMocks.isDesktop = true;
    desktopMocks.getStudyBrowserStatus
      .mockResolvedValueOnce({ windowOpen: true, windowVisible: false, windowReady: false, paneReady: false, loading: true, navSeq: 1 })
      .mockResolvedValue({
        windowOpen: true,
        windowVisible: false,
        windowReady: true,
        paneReady: false,
        loading: false,
        navSeq: 1,
        url: 'https://cn.bing.com/search?q=%E9%AB%98%E7%AD%89%E6%95%B0%E5%AD%A6',
        title: '高等数学 - 必应'
      });

    const nav = await runBrowserCapability('browser.navigate', { url: 'https://cn.bing.com/search?q=%E9%AB%98%E7%AD%89%E6%95%B0%E5%AD%A6' });
    expect(desktopMocks.openReadingBrowser).toHaveBeenCalledWith(
      'https://cn.bing.com/search?q=%E9%AB%98%E7%AD%89%E6%95%B0%E5%AD%A6',
      '',
      { background: true }
    );
    expect(nav).toMatchObject({
      ok: true,
      data: { opened: true, ready: true, background: true, title: '高等数学 - 必应' }
    });

    await runBrowserCapability('browser.navigate', { url: 'https://www.bilibili.com/', show: true });
    expect(desktopMocks.openReadingBrowser).toHaveBeenLastCalledWith('https://www.bilibili.com/', '', { background: false });

    const closed = await runBrowserCapability('browser.close', {});
    expect(desktopMocks.closeReadingBrowser).toHaveBeenCalledTimes(1);
    expect(closed).toMatchObject({ ok: true, data: { closed: true } });
  });

  it('waits for an in-flight load before browser.read executes', async () => {
    desktopMocks.isDesktop = true;
    desktopMocks.getStudyBrowserStatus
      .mockResolvedValueOnce({ windowOpen: true, windowVisible: false, windowReady: false, paneReady: false, loading: true, navSeq: 1 })
      .mockResolvedValueOnce({ windowOpen: true, windowVisible: false, windowReady: false, paneReady: false, loading: true, navSeq: 1 })
      .mockResolvedValue({ windowOpen: true, windowVisible: false, windowReady: true, paneReady: false, loading: false, navSeq: 1, url: 'https://example.com', title: '高数' });
    desktopMocks.browserSurfaceEval.mockResolvedValue(JSON.stringify({
      url: 'https://example.com',
      title: '高数',
      ready: 'complete',
      text: '微积分基础',
      textTruncated: false,
      elements: []
    }));

    const res = await runBrowserCapability('browser.read', {});
    expect(res).toMatchObject({ ok: true, data: { title: '高数', text: '微积分基础' } });
    expect(desktopMocks.getStudyBrowserStatus.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('paginates long page text via offset and limit and validates bounds', async () => {
    const longText = `开头段落${'甲'.repeat(3000)}中间段落${'乙'.repeat(3000)}结尾段落${'丙'.repeat(1200)}`;
    document.body.innerHTML = `<article>${longText}</article><a href="https://example.com/1">详情</a>`;

    const page1 = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.readScript(0, 3000)) as string) as {
      text: string;
      offset: number;
      limit: number;
      totalChars: number;
      textTruncated: boolean;
      hasMore: boolean;
      nextOffset: number | null;
      elements: unknown[];
    };
    expect(page1.offset).toBe(0);
    expect(page1.limit).toBe(3000);
    expect(page1.text).toHaveLength(3000);
    expect(page1.text.startsWith('开头段落')).toBe(true);
    expect(page1.totalChars).toBeGreaterThan(7000);
    expect(page1.textTruncated).toBe(true);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(3000);
    expect(page1.elements).toHaveLength(1);

    const page2 = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.readScript(page1.nextOffset!, 3000)) as string) as typeof page1;
    expect(page2.offset).toBe(3000);
    expect(page2.text).toContain('中间段落');
    expect(page2.hasMore).toBe(true);
    expect(page2.nextOffset).toBe(6000);

    const page3 = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.readScript(page2.nextOffset!, 3000)) as string) as typeof page1;
    expect(page3.offset).toBe(6000);
    expect(page3.text).toContain('结尾段落');
    expect(page3.textTruncated).toBe(false);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextOffset).toBeNull();

    desktopMocks.isDesktop = true;
    expect(await runBrowserCapability('browser.read', { offset: -1 })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.read', { limit: 0 })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.read', { limit: 25000 })).toMatchObject({ ok: false, code: 'invalid_input' });

    desktopMocks.browserSurfaceEval.mockImplementationOnce(async (_surface?: string, script?: string) => eval(script ?? '') as string);
    const viaCapability = await runBrowserCapability('browser.read', { offset: 3000, limit: 3000 });
    expect(viaCapability).toMatchObject({
      ok: true,
      data: { offset: 3000, limit: 3000, hasMore: true, nextOffset: 6000 }
    });
  });
});

describe('IceBrowserSession turn lifecycle auto-close', () => {
  const closedStatus = async () => ({
    windowOpen: false,
    windowVisible: false,
    windowReady: false,
    paneReady: false,
    loading: false,
    navSeq: 0
  });
  const visibleStatus = async () => ({
    windowOpen: true,
    windowVisible: true,
    windowReady: true,
    paneReady: false,
    loading: false,
    navSeq: 2
  });

  it('auto-closes when Ice searches via browser.navigate + browser.read', async () => {
    const closeWindow = vi.fn(async () => true);
    const session = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await session.beforeTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' });
    session.recordTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' }, { ok: true, data: { opened: true } });
    session.recordTool('browser.read', {}, { ok: true, data: { text: '高等数学' } });
    expect(session.shouldAutoClose('搜索高等数学')).toBe(true);
    expect(await session.cleanup('搜索高等数学')).toBe(true);
    expect(closeWindow).toHaveBeenCalledTimes(1);
    expect(await session.cleanup('搜索高等数学')).toBe(false);
  });

  it('auto-closes when Ice uses library.open_in_browser followed by browser.read for a search request', async () => {
    const closeWindow = vi.fn(async () => true);
    const session = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await session.beforeTool('library.open_in_browser', { url: 'https://cn.bing.com/search?q=高等数学' });
    session.recordTool('library.open_in_browser', { url: 'https://cn.bing.com/search?q=高等数学' }, { ok: true, data: { opened: true } });
    session.recordTool('browser.read', {}, { ok: true, data: { text: '高等数学' } });
    expect(session.shouldAutoClose('搜索高等数学')).toBe(true);
    expect(await session.cleanup('搜索高等数学')).toBe(true);
    expect(closeWindow).toHaveBeenCalledTimes(1);
  });

  it('keeps the window open when user explicitly asked to open or view it, or for book search', async () => {
    const closeWindow = vi.fn(async () => true);

    const openOnly = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await openOnly.beforeTool('library.open_in_browser', { url: 'https://www.bilibili.com/' });
    openOnly.recordTool('library.open_in_browser', { url: 'https://www.bilibili.com/' }, { ok: true, data: { opened: true } });
    expect(openOnly.shouldAutoClose('用内置浏览器打开 B 站')).toBe(false);

    const openAndClick = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await openAndClick.beforeTool('library.open_in_browser', { url: 'https://www.bilibili.com/' });
    openAndClick.recordTool('library.open_in_browser', { url: 'https://www.bilibili.com/' }, { ok: true, data: { opened: true } });
    openAndClick.recordTool('browser.read', {}, { ok: true, data: {} });
    openAndClick.recordTool('browser.click', { ref: 'e1' }, { ok: true, data: {} });
    expect(openAndClick.shouldAutoClose('帮我用内置浏览器打开 B 站搜高数网课，点开第一个视频给我看')).toBe(false);

    const books = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await books.beforeTool('library.search_books', { query: '高等数学' });
    books.recordTool('library.search_books', { query: '高等数学' }, { ok: true, data: { opened: true } });
    expect(books.shouldAutoClose('找高等数学教材')).toBe(false);

    const explicitShow = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await explicitShow.beforeTool('browser.navigate', { url: 'https://www.icourse163.org', show: true });
    explicitShow.recordTool('browser.navigate', { url: 'https://www.icourse163.org', show: true }, { ok: true, data: { opened: true } });
    expect(explicitShow.shouldAutoClose('搜索高等数学')).toBe(false);

    expect(closeWindow).not.toHaveBeenCalled();
  });

  it('never auto-closes a browser window that was already visibly open before the turn', async () => {
    const closeWindow = vi.fn(async () => true);
    const session = new IceBrowserSession({ getStatus: visibleStatus, closeWindow });
    await session.beforeTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' });
    session.recordTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' }, { ok: true, data: { opened: true } });
    session.recordTool('browser.read', {}, { ok: true, data: {} });
    expect(session.shouldAutoClose('搜索高等数学')).toBe(false);
    expect(await session.cleanup('搜索高等数学')).toBe(false);
    expect(closeWindow).not.toHaveBeenCalled();
  });

  it('cleans up even if navigation was cancelled mid-load, and does not double-close after browser.close', async () => {
    const closeWindow = vi.fn(async () => true);
    const aborted = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await aborted.beforeTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' });
    aborted.recordTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' }, { ok: false, code: 'cancelled', message: '操作已停止', recoverable: true, suggestions: [] });
    expect(await aborted.cleanup('搜索高等数学')).toBe(true);
    expect(closeWindow).toHaveBeenCalledTimes(1);

    const explicitClose = new IceBrowserSession({ getStatus: closedStatus, closeWindow });
    await explicitClose.beforeTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' });
    explicitClose.recordTool('browser.navigate', { url: 'https://cn.bing.com/search?q=高等数学' }, { ok: true, data: {} });
    explicitClose.recordTool('browser.close', {}, { ok: true, data: { closed: true } });
    expect(await explicitClose.cleanup('搜索高等数学')).toBe(false);
    expect(closeWindow).toHaveBeenCalledTimes(1);
  });

  it('auto-closes browser in runIceTurn after searching and preserves reply after a recovered browser error', async () => {
    desktopMocks.isDesktop = true;
    lib.setAiSettings({ baseUrl: 'http://127.0.0.1:5541/v1', apiKey: 'sk-test-only', model: 'mock' });
    const ctx: lib.IcePageContext = { page: 'today', title: '今天', route: '#/today' };
    lib.setIcePageContext(ctx);

    desktopMocks.getStudyBrowserStatus
      .mockResolvedValueOnce({ windowOpen: false, windowVisible: false, windowReady: false, paneReady: false, loading: false, navSeq: 0 })
      .mockResolvedValue({
        windowOpen: true,
        windowVisible: false,
        windowReady: true,
        paneReady: false,
        loading: false,
        navSeq: 1,
        url: 'https://cn.bing.com/search?q=%E9%AB%98%E7%AD%89%E6%95%B0%E5%AD%A6',
        title: '高等数学 - 必应'
      });
    desktopMocks.browserSurfaceEval
      .mockResolvedValueOnce(JSON.stringify({
        url: 'https://cn.bing.com/search?q=%E9%AB%98%E7%AD%89%E6%95%B0%E5%AD%A6',
        title: '高等数学 - 必应',
        ready: 'complete',
        text: '高等数学包括极限、微积分、级数与微分方程。',
        textTruncated: false,
        elements: [{ ref: 'e1', tag: 'a', label: '高等数学简介' }]
      }))
      .mockResolvedValueOnce(JSON.stringify({ ok: false, error: '元素已失效，请先调用 browser.read 重新读取页面' }));

    const replies = [
      Response.json({
        choices: [{
          message: {
            content: '',
            tool_calls: [{ id: 't1', type: 'function', function: { name: 'browser__navigate', arguments: JSON.stringify({ url: 'https://cn.bing.com/search?q=%E9%AB%98%E7%AD%89%E6%95%B0%E5%AD%A6' }) } }]
          },
          finish_reason: 'tool_calls'
        }],
        usage: { prompt_tokens: 10, completion_tokens: 5 }
      }),
      Response.json({
        choices: [{
          message: {
            content: '',
            tool_calls: [
              { id: 't2', type: 'function', function: { name: 'browser__read', arguments: '{}' } },
              { id: 't3', type: 'function', function: { name: 'browser__click', arguments: JSON.stringify({ ref: 'e99' }) } }
            ]
          },
          finish_reason: 'tool_calls'
        }],
        usage: { prompt_tokens: 10, completion_tokens: 5 }
      }),
      Response.json({
        choices: [{
          message: { content: '高等数学核心内容涵盖极限、微积分、无穷级数与常微分方程。' },
          finish_reason: 'stop'
        }],
        usage: { prompt_tokens: 10, completion_tokens: 12 }
      })
    ];
    vi.stubGlobal('fetch', vi.fn(async () => replies.shift()!));

    const result = await lib.runIceTurn({ content: '联网搜索高等数学', context: ctx });
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.content).toContain('高等数学核心内容');
    expect(desktopMocks.openReadingBrowser).toHaveBeenCalledWith(
      'https://cn.bing.com/search?q=%E9%AB%98%E7%AD%89%E6%95%B0%E5%AD%A6',
      '',
      { background: true }
    );
    expect(desktopMocks.closeReadingBrowser).toHaveBeenCalledTimes(1);
  });
});


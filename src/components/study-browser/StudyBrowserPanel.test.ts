import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

type FakePage = {
  sessionId: string;
  pageId: string;
  title: string;
  source: string;
  domain: string;
  canBack: boolean;
  canForward: boolean;
  links: Array<{ handle: string; label: string; kind: 'page' | 'pdf' | 'txt' }>;
  paragraphs: Array<{ handle: string; text: string }>;
};

const h = vi.hoisted(() => {
  const st: { page: FakePage | null; listener: ((page: FakePage | null) => void) | null; capability: { available: boolean; message: string } } = {
    page: null,
    listener: null,
    capability: { available: true, message: '仅阅读同站公开 HTTPS 静态网页，不加载脚本和图片。' }
  };
  const browser = {
    capability: vi.fn(),
    start: vi.fn(),
    current: vi.fn(),
    subscribe: vi.fn(),
    navigate: vi.fn(),
    find: vi.fn(),
    select: vi.fn(),
    propose: vi.fn(),
    download: vi.fn(),
    importDownloaded: vi.fn(),
    reject: vi.fn(),
    stop: vi.fn()
  };
  return { st, browser };
});

vi.mock('../../lib', () => ({
  studyBrowser: h.browser,
  openBookBrowser: vi.fn(async () => {}),
  openReadingBrowser: vi.fn(async () => {})
}));

import StudyBrowserPanel from './StudyBrowserPanel.svelte';

let app: ReturnType<typeof mount> | null = null;

function makePage(over: Partial<FakePage> = {}): FakePage {
  return {
    sessionId: 'sess-1',
    pageId: 'page-1',
    title: '分析讲义',
    source: 'https://example.org/notes',
    domain: 'example.org',
    canBack: false,
    canForward: false,
    links: [],
    paragraphs: [
      { handle: 'b1', text: '第一段：极限的定义。' },
      { handle: 'b2', text: '第二段：一致连续的定义。' }
    ],
    ...over
  };
}

function mountPanel(overrides: Record<string, unknown> = {}) {
  app = mount(StudyBrowserPanel, {
    target: document.body,
    props: {
      taskId: 'lesson:l1',
      spaceId: 'sp1',
      spaceName: '高数',
      ...overrides
    }
  });
  flushSync();
}

function button(label: string) {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === label
  );
}

async function setField(selector: string, value: string) {
  const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
  if (!el) throw new Error('missing ' + selector);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

async function startWith(page: FakePage) {
  mountPanel();
  await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
  await setField('#study-browser-url', 'https://example.org/notes');
  button('允许并打开')!.click();
  await vi.waitFor(() => expect(document.body.textContent).toContain(page.title));
  flushSync();
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
  h.st.page = null;
  h.st.listener = null;
  h.st.capability = { available: true, message: '仅阅读同站公开 HTTPS 静态网页，不加载脚本和图片。' };
  h.browser.capability.mockImplementation(async () => h.st.capability);
  h.browser.subscribe.mockImplementation((fn: (page: FakePage | null) => void) => {
    h.st.listener = fn;
    return () => { if (h.st.listener === fn) h.st.listener = null; };
  });
  h.browser.current.mockImplementation(() => h.st.page);
  h.browser.start.mockImplementation(async () => {
    const p = makePage();
    h.st.page = p;
    h.st.listener?.(p);
    return p;
  });
  h.browser.stop.mockImplementation(() => {
    h.st.page = null;
    h.st.listener?.(null);
  });
  h.browser.navigate.mockResolvedValue(makePage({ pageId: 'page-2', title: '第二页', canBack: true }));
  h.browser.find.mockReturnValue([]);
  h.browser.select.mockReturnValue({ handle: 'b2', text: '第二段：一致连续的定义。', source: 'https://example.org/notes' });
  h.browser.propose.mockImplementation(async (
    _pageId: string,
    _linkHandle: string,
    target: { spaceId: string; planId?: string }
  ) => ({
    spaceId: target.spaceId,
    ...(target.planId ? { planId: target.planId } : {}),
    handle: 'l2', source: 'https://example.org/a.pdf', name: 'a.pdf', size: null, kind: 'pdf'
  }));
  h.browser.download.mockResolvedValue({ status: 'downloaded', handle: 'l2', message: '已下载到内存，待确认导入。' });
  h.browser.importDownloaded.mockResolvedValue({ status: 'imported', handle: 'l2', articleId: 'art-1', message: '已导入课程资料。' });
  h.browser.reject.mockImplementation(() => {});
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('StudyBrowserPanel', () => {
  it('prefills a reading-home address and offers the same quick entries as the standalone dialog', async () => {
    mountPanel({ spaceId: '', spaceName: '阅读', initialUrl: 'https://example.org/notes' });
    await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
    expect(document.querySelector<HTMLInputElement>('#study-browser-url')?.value).toBe(
      'https://example.org/notes'
    );
    expect(document.body.textContent).toContain('学习浏览器');
    expect(button('B 站')).toBeTruthy();
    expect(button('中国大学 MOOC')).toBeTruthy();
    expect(button('独立窗口打开')).toBeTruthy();
  });

  it('explains the manual fallback when the desktop browser is unavailable', async () => {
    h.st.capability = { available: false, message: '此版本无法读取网页，请手动下载 PDF 或文本后从本地导入。' };
    mountPanel();
    await vi.waitFor(() => expect(document.body.textContent).toContain('当前环境不能直接读取网页'));
    expect(document.body.textContent).toContain('手动下载有权使用的 PDF / 文本后');
    expect(document.body.textContent).toContain('Z-Library');
    expect(document.querySelector('#study-browser-url')).toBeNull();
  });

  it('confirms the site scope before starting and renders untrusted page text as plain text', async () => {
    h.browser.start.mockImplementation(async () => {
      const p = makePage({
        paragraphs: [
          { handle: 'b1', text: '<b>不要执行</b><img src=x onerror=alert(1)><script>alert(2)</script>' },
          { handle: 'b2', text: '极限定义正文' }
        ]
      });
      h.st.page = p;
      h.st.listener?.(p);
      return p;
    });
    mountPanel();
    await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
    await setField('#study-browser-url', 'http://example.org/notes');
    button('允许并打开')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('只支持公开的 https:// 网页'));
    expect(h.browser.start).not.toHaveBeenCalled();

    await setField('#study-browser-url', 'https://example.org/notes');
    expect(document.body.textContent).toContain('example.org');
    expect(document.body.textContent).toContain('将只访问');
    button('允许并打开')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('分析讲义'));
    expect(h.browser.start).toHaveBeenCalledWith('https://example.org/notes', 'lesson:l1', expect.anything());
    expect(document.querySelector('.sb-domain')?.textContent).toContain('example.org');
    expect(document.querySelector('.sb-scope')?.textContent).toContain('只读');
    const text = document.querySelector('.sb-text')?.textContent ?? '';
    expect(text).toContain('<b>不要执行</b>');
    expect(document.querySelector('.sb-text script')).toBeNull();
    expect(document.querySelector('.sb-text img')).toBeNull();
    expect(document.querySelector('.sb-text b')).toBeNull();
  });

  it('navigates back/forward and stops with a clean confirmation form', async () => {
    h.st.capability = { available: true, message: '' };
    h.browser.start.mockImplementation(async () => {
      const p = makePage({ canBack: true });
      h.st.page = p;
      return p;
    });
    await startWith({ title: '分析讲义' } as FakePage);
    button('后退')!.click();
    await vi.waitFor(() => expect(h.browser.navigate).toHaveBeenCalledWith('page-1', { kind: 'back' }, expect.anything()));
    await vi.waitFor(() => expect(document.body.textContent).toContain('第二页'));

    button('停止浏览')!.click();
    await vi.waitFor(() => expect(h.browser.stop).toHaveBeenCalled());
    expect(document.body.textContent).toContain('已停止浏览');
    expect(document.querySelector('#study-browser-url')).not.toBeNull();
  });

  it('finds text in the page, previews a selected paragraph locally and hands it to the companion', async () => {
    const onUseSelection = vi.fn();
    h.browser.start.mockImplementation(async () => {
      const p = makePage();
      h.st.page = p;
      return p;
    });
    h.browser.find.mockReturnValue(['b2']);
    h.browser.select.mockReturnValue({ handle: 'b2', text: '第二段：一致连续的定义。', source: 'https://example.org/notes' });
    mountPanel({ onUseSelection });
    await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
    await setField('#study-browser-url', 'https://example.org/notes');
    button('允许并打开')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('第一段'));
    flushSync();

    await setField('input[aria-label="在当前网页内查找"]', '一致连续');
    button('查找')!.click();
    await vi.waitFor(() => expect(h.browser.find).toHaveBeenCalledWith('page-1', '一致连续'));
    expect(document.body.textContent).toContain('找到 1 段');
    expect(document.querySelector('.sb-text mark')?.textContent).toBe('一致连续');

    const pickButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.sb-pick'));
    pickButtons[1].click();
    await vi.waitFor(() => expect(document.querySelector('.sb-sel')).not.toBeNull());
    expect(h.browser.select).toHaveBeenCalledWith('page-1', 'b2');
    expect(document.querySelector('.sb-sel-text')?.textContent).toContain('第二段：一致连续的定义。');
    expect(document.querySelector('.sb-sel')?.textContent).toContain('example.org/notes');

    button('向伴学引用此段')!.click();
    flushSync();
    expect(onUseSelection).toHaveBeenCalledWith({
      text: '第二段：一致连续的定义。',
      source: 'https://example.org/notes',
      title: '分析讲义'
    });
    expect(document.body.textContent).toContain('已把这段摘录带入伴学上下文');
  });

  it('requires explicit propose → download → import confirmation and shows partial/import targets', async () => {
    const onOpenArticle = vi.fn();
    h.browser.start.mockImplementation(async () => {
      const p = makePage({ links: [{ handle: 'l2', label: '讲义 PDF', kind: 'pdf' }] });
      h.st.page = p;
      return p;
    });
    mountPanel({ onOpenArticle });
    await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
    await setField('#study-browser-url', 'https://example.org/notes');
    button('允许并打开')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲义 PDF'));
    flushSync();
    button('下载「讲义 PDF」')!.click();
    await vi.waitFor(() => expect(document.querySelector('.sb-proposal')).not.toBeNull());
    expect(h.browser.propose).toHaveBeenCalledWith('page-1', 'l2', { spaceId: 'sp1' }, expect.anything());
    expect(document.body.textContent).toContain('a.pdf');
    expect(document.body.textContent).toContain('大小未知');
    expect(h.browser.download).not.toHaveBeenCalled();

    button('确认下载')!.click();
    await vi.waitFor(() => expect(h.browser.download).toHaveBeenCalledWith('l2', expect.anything()));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已下载到内存，待确认导入'));
    expect(h.browser.importDownloaded).not.toHaveBeenCalled();

    button('确认导入到「高数」')!.click();
    await vi.waitFor(() => expect(h.browser.importDownloaded).toHaveBeenCalledWith('l2', expect.anything()));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已导入课程资料'));
    button('打开《a.pdf》')!.click();
    expect(onOpenArticle).toHaveBeenCalledWith('art-1');
  });

  it('cancels a proposed download without downloading or importing anything', async () => {
    h.browser.start.mockImplementation(async () => {
      const p = makePage({ links: [{ handle: 'l2', label: '讲义 PDF', kind: 'pdf' }] });
      h.st.page = p;
      return p;
    });
    await startWith({ title: '分析讲义' } as FakePage);
    button('下载「讲义 PDF」')!.click();
    await vi.waitFor(() => expect(document.querySelector('.sb-proposal')).not.toBeNull());
    button('取消')!.click();
    flushSync();
    expect(h.browser.reject).toHaveBeenCalledWith('l2');
    expect(h.browser.download).not.toHaveBeenCalled();
    expect(h.browser.importDownloaded).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('已取消，没有下载或导入任何文件');
  });

  it('lets an exam import choose the target course and passes plan context', async () => {
    h.browser.start.mockImplementation(async () => {
      const p = makePage({ links: [{ handle: 'l2', label: '讲义 PDF', kind: 'pdf' }] });
      h.st.page = p;
      return p;
    });
    mountPanel({
      spaceId: 'sp1',
      planId: 'plan1',
      planName: '期末联考',
      spaceOptions: [
        { id: 'sp1', name: '高数' },
        { id: 'sp2', name: '数学分析' }
      ]
    });
    await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
    await setField('#study-browser-url', 'https://example.org/notes');
    button('允许并打开')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('讲义 PDF'));
    flushSync();
    button('下载「讲义 PDF」')!.click();
    await vi.waitFor(() => expect(document.querySelector('.sb-proposal')).not.toBeNull());
    flushSync();
    expect(document.querySelector('.sb-proposal')?.textContent).toContain('「期末联考」 · 高数');
    h.browser.propose.mockClear();
    await setField('select[aria-label="下载文件归属课程"]', 'sp2');
    await vi.waitFor(() =>
      expect(h.browser.propose).toHaveBeenCalledWith('page-1', 'l2', { spaceId: 'sp2', planId: 'plan1' }, expect.anything())
    );
    // Switching the target rebuilds the pending proposal, so the label matches what will be imported.
    await vi.waitFor(() => expect(document.querySelector('.sb-proposal')).not.toBeNull());
    expect(h.browser.reject).toHaveBeenCalledWith('l2');
    expect(document.querySelector('.sb-proposal')?.textContent).toContain('「期末联考」 · 数学分析');
    button('确认下载')!.click();
    await vi.waitFor(() => expect(h.browser.download).toHaveBeenCalledWith('l2', expect.anything()));
    await vi.waitFor(() => expect(document.body.textContent).toContain('已下载到内存，待确认导入'));
    expect(document.querySelector('select[aria-label="下载文件归属课程"]')).toBeNull();
    expect(document.body.textContent).toContain('确认导入到「期末联考」 · 数学分析');
  });

  it('keeps stop available while opening and ignores a late start settlement after stopping', async () => {
    let rejectStart!: (err: Error) => void;
    h.browser.start.mockImplementation(
      () => new Promise<FakePage>((_, reject) => { rejectStart = reject; })
    );
    mountPanel();
    await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
    await setField('#study-browser-url', 'https://example.org/notes');
    button('允许并打开')!.click();
    await vi.waitFor(() => expect(button('停止浏览')).toBeTruthy());
    flushSync();
    const stop = button('停止浏览')!;
    expect(stop.disabled).toBe(false);
    stop.click();
    flushSync();
    expect(h.browser.stop).toHaveBeenCalled();
    expect(document.body.textContent).toContain('已停止浏览');
    expect(button('允许并打开')).toBeTruthy();
    rejectStart(new Error('已停止浏览。'));
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.sb-alert')).toBeNull();
    expect(document.body.textContent).toContain('已停止浏览');
  });

  it('stops a busy navigation without letting the late error overwrite the stopped notice', async () => {
    let rejectNav!: (err: Error) => void;
    h.browser.start.mockImplementation(async () => {
      const p = makePage({ canBack: true });
      h.st.page = p;
      return p;
    });
    h.browser.navigate.mockImplementation(
      () => new Promise<FakePage>((_, reject) => { rejectNav = reject; })
    );
    await startWith({ title: '分析讲义' } as FakePage);
    button('后退')!.click();
    await vi.waitFor(() => expect(h.browser.navigate).toHaveBeenCalled());
    flushSync();
    const stop = button('停止浏览')!;
    expect(stop.disabled).toBe(false);
    stop.click();
    flushSync();
    expect(h.browser.stop).toHaveBeenCalled();
    rejectNav(new Error('已停止浏览。'));
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.sb-alert')).toBeNull();
    expect(document.body.textContent).toContain('已停止浏览');
    expect(document.querySelector('#study-browser-url')).not.toBeNull();
  });

  it('clears the old selection when the page changes externally', async () => {
    h.browser.start.mockImplementation(async () => {
      const p = makePage();
      h.st.page = p;
      return p;
    });
    await startWith({ title: '分析讲义' } as FakePage);
    flushSync();
    const pickButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.sb-pick'));
    pickButtons[1].click();
    flushSync();
    expect(document.querySelector('.sb-sel')).not.toBeNull();
    h.st.page = makePage({ pageId: 'page-2', title: '第二页' });
    h.st.listener?.(h.st.page);
    flushSync();
    expect(document.body.textContent).toContain('第二页');
    expect(document.querySelector('.sb-sel')).toBeNull();
  });

  it('surfaces a denied start and an expired page without pretending it loaded', async () => {
    h.browser.start.mockRejectedValue(new Error('超出本次授权。仅支持同站公开 HTTPS 网页，请去掉查询参数。'));
    mountPanel();
    await vi.waitFor(() => expect(document.querySelector('#study-browser-url')).not.toBeNull());
    await setField('#study-browser-url', 'https://example.org/notes');
    button('允许并打开')!.click();
    await vi.waitFor(() => expect(document.querySelector('.sb-alert')?.textContent).toContain('超出本次授权'));
    expect(document.querySelector('.sb-text')).toBeNull();

    if (app) unmount(app);
    document.body.innerHTML = '';
    h.browser.start.mockImplementation(async () => {
      const p = makePage({ canBack: true });
      h.st.page = p;
      return p;
    });
    h.browser.navigate.mockRejectedValue(new Error('页面或操作已过期，请重新打开。'));
    h.st.page = makePage({ canBack: true });
    await startWith({ title: '分析讲义' } as FakePage);
    h.st.page = null;
    button('后退')!.click();
    await vi.waitFor(() => expect(document.querySelector('.sb-alert')?.textContent).toContain('过期'));
    expect(document.querySelector('#study-browser-url')).not.toBeNull();
  });
});

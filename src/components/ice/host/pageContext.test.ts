import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildIcePageContext,
  clonePageContext,
  collectInteractiveControls,
  collectVisibleItems,
  isElementRendered,
  isElementVisible,
  MAX_SELECTION_LENGTH,
  normalizeSelection,
  readReaderStateFromDocument,
  readSelectionText,
  sanitizePageActions,
  sanitizeVisibleItems
} from './pageContext';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('buildIcePageContext', () => {
  it('always includes the required route/page/title fields', () => {
    expect(buildIcePageContext({ route: { name: 'today' } })).toEqual({
      route: '#/',
      page: 'today',
      title: '今天'
    });
  });

  it('carries entity ids and current tab for every page type', () => {
    expect(
      buildIcePageContext({ route: { name: 'lesson', id: 'lesson-1' } })
    ).toMatchObject({ route: '#/lessons/lesson-1', page: 'lesson', title: '课堂', lessonId: 'lesson-1' });

    expect(
      buildIcePageContext({ route: { name: 'space-detail', id: 'space-1', tab: 'notes' } })
    ).toMatchObject({
      route: '#/spaces/space-1?tab=notes',
      page: 'space',
      spaceId: 'space-1',
      tab: 'notes'
    });

    expect(
      buildIcePageContext({ route: { name: 'read', id: 'article-1', tab: 'chat' } })
    ).toMatchObject({
      route: '#/read/article-1?tab=chat',
      page: 'reader',
      articleId: 'article-1',
      tab: 'chat'
    });

    expect(
      buildIcePageContext({ route: { name: 'exam', id: 'plan-1' } })
    ).toMatchObject({ page: 'exam', examPlanId: 'plan-1', route: '#/exam/plan-1' });

    expect(
      buildIcePageContext({ route: { name: 'review', tab: 'cards', spaceId: 'space-2' } })
    ).toMatchObject({ page: 'review', tab: 'cards', spaceId: 'space-2' });

    expect(
      buildIcePageContext({ route: { name: 'settings', focus: 'ai' } })
    ).toMatchObject({ page: 'settings', tab: 'ai', route: '#/settings?tab=ai' });

    expect(
      buildIcePageContext({ route: { name: 'reading', tab: 'discover' } })
    ).toMatchObject({ page: 'reading', tab: 'discover', route: '#/reading?tab=discover' });

    expect(
      buildIcePageContext({ route: { name: 'reading', tab: 'shelf', folder: 'english' } })
    ).toMatchObject({
      page: 'reading',
      tab: 'shelf',
      route: '#/reading?tab=shelf&folder=english'
    });

    expect(buildIcePageContext({ route: { name: 'english' } })).toMatchObject({
      page: 'coach',
      route: '#/english'
    });

    expect(buildIcePageContext({ route: { name: 'notifications', tab: 'tasks' } })).toMatchObject({
      page: 'ice',
      tab: 'tasks',
      route: '#/notifications?tab=tasks'
    });
  });

  it('normalises selection, visible items, pending text and page actions', () => {
    const longSelection = `  ${'a'.repeat(500)}  `;
    const context = buildIcePageContext({
      route: { name: 'lesson', id: 'l1' },
      selection: longSelection,
      visibleItems: ['  极限的定义  ', '极限的定义', '', '第二讲', '   ', ...Array.from({ length: 20 }, (_, i) => `条目 ${i}`)],
      pending: '  等待确认  删除笔记  ',
      availablePageActions: ['open_companion', 'open_companion', 'open_shelf', '  ']
    });
    expect(context.selection).toHaveLength(MAX_SELECTION_LENGTH);
    expect(context.selection).not.toContain('\n');
    expect(context.visibleItems?.[0]).toBe('极限的定义');
    expect(context.visibleItems).toHaveLength(12);
    expect(new Set(context.visibleItems).size).toBe(12);
    expect(context.pending).toBe('等待确认 删除笔记');
    expect(context.availablePageActions).toEqual(['open_companion', 'open_shelf']);
  });

  it('omits empty optional fields and never emits undefined keys', () => {
    const context = buildIcePageContext({
      route: { name: 'today' },
      selection: '   ',
      visibleItems: [],
      pending: '   ',
      availablePageActions: []
    });
    expect(Object.keys(context).sort()).toEqual(['page', 'route', 'title']);
    expect(JSON.parse(JSON.stringify(context))).toEqual(context);
  });

  it('normalises empty/CRLF selections', () => {
    expect(normalizeSelection('')).toBeUndefined();
    expect(normalizeSelection('  \n ')).toBeUndefined();
    expect(normalizeSelection('第一行\r\n第二行')).toBe('第一行\n第二行');
    expect(sanitizeVisibleItems(undefined)).toEqual([]);
    expect(sanitizePageActions(undefined)).toEqual([]);
  });

  it('clonePageContext returns a plain snapshot', () => {
    const context = buildIcePageContext({
      route: { name: 'read', id: 'a1', tab: 'chat' },
      articleTitle: '高等数学',
      pageNumber: 3,
      pageCount: 12,
      visibleItems: ['A'],
      availablePageActions: ['open_companion']
    });
    const clone = clonePageContext(context);
    expect(clone).toEqual(context);
    expect(clone).toMatchObject({ articleTitle: '高等数学', pageNumber: 3, pageCount: 12 });
    clone.visibleItems?.push('B');
    clone.availablePageActions?.push('x');
    expect(context.visibleItems).toEqual(['A']);
    expect(context.availablePageActions).toEqual(['open_companion']);
  });

  it('only carries reading state on the reader route and omits empty values', () => {
    expect(
      buildIcePageContext({
        route: { name: 'reading', tab: 'shelf' },
        articleTitle: '高等数学',
        pageNumber: 3
      })
    ).not.toHaveProperty('articleTitle');
    expect(
      buildIcePageContext({ route: { name: 'read', id: 'a1' }, articleTitle: '   ', pageNumber: 0 })
    ).not.toHaveProperty('articleTitle');
  });

  it('reads the visible reader title and page from DOM attributes', () => {
    document.body.innerHTML = `
      <div class="reader-page" data-ice-article-title="《人民日报》每日电子报" data-ice-page="4" data-ice-page-count="20">
        <h1>人民日报</h1>
      </div>
    `;
    expect(readReaderStateFromDocument()).toEqual({
      articleTitle: '《人民日报》每日电子报',
      pageNumber: 4,
      pageCount: 20
    });
    document.body.innerHTML = '';
    expect(readReaderStateFromDocument()).toEqual({});
  });

  it('keeps generic controls in snapshots and clones them deeply', () => {
    const context = buildIcePageContext({
      route: { name: 'today' },
      controls: [
        { target: 'ctl1', label: '新建笔记', role: 'button' },
        { target: 'ctl2', label: '排序', role: 'select', state: '当前：最新', options: ['最新', '最早'] }
      ]
    });
    expect(context.controls).toEqual([
      { target: 'ctl1', label: '新建笔记', role: 'button' },
      { target: 'ctl2', label: '排序', role: 'select', state: '当前：最新', options: ['最新', '最早'] }
    ]);
    const clone = clonePageContext(context);
    clone.controls![1].options!.push('最热');
    expect(context.controls![1].options).toEqual(['最新', '最早']);
  });
});

describe('DOM context helpers', () => {
  it('collects visible headings and data-ice-item entries', () => {
    document.body.innerHTML = `
      <div class="main-area">
        <h1>阅读</h1>
        <h2 style="display: none">隐藏标题</h2>
        <h2>我的书架</h2>
        <div data-ice-item>当前条目</div>
      </div>
    `;
    const root = document.querySelector('.main-area');
    expect(collectVisibleItems(root)).toEqual(['当前条目', '阅读', '我的书架']);
  });

  it('reports visibility for connected, hidden and detached elements', () => {
    document.body.innerHTML = '<div class="main-area"><h1>可见</h1><h2 hidden>隐藏</h2><p style="display:none">无</p></div>';
    const root = document.querySelector('.main-area')!;
    const h1 = root.querySelector('h1')!;
    expect(isElementVisible(h1)).toBe(true);
    expect(isElementVisible(root.querySelector('h2'))).toBe(false);
    expect(isElementVisible(root.querySelector('p'))).toBe(false);
    expect(isElementVisible(document.createElement('div'))).toBe(false);
    expect(isElementVisible(null)).toBe(false);
    expect(isElementRendered(root.querySelector('h2'))).toBe(false);
    expect(isElementRendered(h1)).toBe(true);
  });

  it('discovers every visible interactive control with labels and states', () => {
    document.body.innerHTML = `
      <div class="main-area">
        <button type="button">新建笔记</button>
        <button type="button" aria-pressed="true" title="切换专注">专注</button>
        <button type="button" role="tab" aria-selected="false">书架</button>
        <label for="q">搜索课程</label><input id="q" placeholder="输入关键词" />
        <select aria-label="排序"><option value="new" selected>最新</option><option value="old">最早</option></select>
        <input type="checkbox" aria-label="仅看收藏" checked />
        <button type="button" disabled>删除</button>
        <div style="display: none"><button type="button">隐藏按钮</button></div>
      </div>
      <div data-ice-host><button type="button">Ice 内部</button></div>
      <nav><button type="button" data-ice-entry>呼出 Ice</button></nav>
      <section class="companion"><button type="button">伴学内部</button></section>
      <dialog open><button type="button">确认导入</button></dialog>
    `;
    const controls = collectInteractiveControls(document);
    const byLabel = new Map(controls.map((control) => [control.label, control]));
    expect([...byLabel.keys()]).toEqual(expect.arrayContaining([
      '新建笔记',
      '切换专注',
      '书架',
      '搜索课程',
      '排序',
      '仅看收藏',
      '删除',
      '确认导入'
    ]));
    expect(byLabel.get('切换专注')).toMatchObject({ role: 'button', state: '已按下' });
    expect(byLabel.get('书架')).toMatchObject({ role: 'tab', state: '未选中' });
    expect(byLabel.get('搜索课程')).toMatchObject({ role: 'input', hint: '输入关键词' });
    expect(byLabel.get('排序')).toMatchObject({
      role: 'select',
      state: '当前：最新',
      options: ['最新', '最早']
    });
    expect(byLabel.get('仅看收藏')).toMatchObject({ role: 'checkbox', state: '已勾选' });
    expect(byLabel.get('删除')).toMatchObject({ role: 'button', state: '已禁用', disabled: true });
    expect(byLabel.has('隐藏按钮')).toBe(false);
    expect(byLabel.has('Ice 内部')).toBe(false);
    expect(byLabel.has('呼出 Ice')).toBe(false);
    expect(byLabel.has('伴学内部')).toBe(false);
  });

  it('memoizes ancestor visibility and avoids double getComputedStyle per control', () => {
    const buttons = Array.from({ length: 20 }, (_, i) => `<button type="button">按钮 ${i}</button>`).join('');
    document.body.innerHTML = `
      <div class="main-area">
        <div class="w1"><div class="w2"><div class="w3"><div class="w4"><div class="w5">${buttons}</div></div></div></div></div>
      </div>
    `;
    const spy = vi.spyOn(window, 'getComputedStyle');
    try {
      const controls = collectInteractiveControls(document);
      expect(controls).toHaveLength(20);
      // 20 buttons + 7 shared ancestors (w5..w1, main-area, body, html) <= 32 calls (was ~280+ before C-01).
      expect(spy.mock.calls.length).toBeLessThanOrEqual(32);
    } finally {
      spy.mockRestore();
    }
  });

  it('reads a real DOM selection and ignores empty selections', () => {
    document.body.innerHTML = '<div class="main-area"><p id="p">选中的文字</p></div>';
    const p = document.querySelector('#p')!;
    const range = document.createRange();
    range.selectNodeContents(p);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    expect(readSelectionText(document)).toBe('选中的文字');
    selection.removeAllRanges();
    expect(readSelectionText(document)).toBeUndefined();
  });

  it('limits selections to the main content area and checks both endpoints', () => {
    const selection = window.getSelection()!;
    const selectNode = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      selection.removeAllRanges();
      selection.addRange(range);
    };
    document.body.innerHTML = `
      <div class="main-area"><p id="main-text">主内容文字</p></div>
      <aside id="sidebar">侧边栏私有文字</aside>
    `;
    const mainText = document.querySelector('#main-text')!;
    const sidebar = document.querySelector('#sidebar')!;
    selectNode(mainText);
    expect(readSelectionText(document)).toBe('主内容文字');

    selectNode(sidebar);
    expect(readSelectionText(document)).toBeUndefined();

    // Range starting in the main area and ending in the sidebar is rejected.
    const range = document.createRange();
    const mainNode = mainText.firstChild!;
    const sideNode = sidebar.firstChild!;
    range.setStart(mainNode, 0);
    range.setEnd(sideNode, sideNode.textContent!.length);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(readSelectionText(document)).toBeUndefined();
    selection.removeAllRanges();
  });

  it('falls back to main/body when .main-area is absent and ignores outside content', () => {
    const selection = window.getSelection()!;
    document.body.innerHTML = '<main><p id="in-main">正文</p></main><aside id="outside">外面</aside>';
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('#in-main')!);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(readSelectionText(document)).toBe('正文');

    range.selectNodeContents(document.querySelector('#outside')!);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(readSelectionText(document)).toBeUndefined();
    selection.removeAllRanges();
  });

  it('excludes form controls and every contenteditable variant except contenteditable="false"', () => {
    const selection = window.getSelection()!;
    document.body.innerHTML = `
      <div class="main-area">
        <p id="plain">普通段落</p>
        <div id="ce-empty" contenteditable="">空属性编辑区</div>
        <div id="ce-presence" contenteditable>无值属性编辑区</div>
        <div id="ce-plain" contenteditable="plaintext-only">纯文本编辑区</div>
        <div id="ce-true" contenteditable="true">富文本编辑区</div>
        <div id="ce-false" contenteditable="false">只读说明文字</div>
        <button id="btn" type="button">按钮文字</button>
        <select id="sel"><option>选项文字</option></select>
        <textarea id="ta">文本域内容</textarea>
        <input id="inp" value="输入框内容" />
      </div>
    `;
    const select = (selector: string) => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(selector)!);
      selection.removeAllRanges();
      selection.addRange(range);
    };
    select('#plain');
    expect(readSelectionText(document)).toBe('普通段落');
    selection.removeAllRanges();

    for (const id of ['ce-empty', 'ce-presence', 'ce-plain', 'ce-true', 'btn', 'sel']) {
      select(`#${id}`);
      expect(readSelectionText(document), id).toBeUndefined();
      selection.removeAllRanges();
    }

    select('#ce-false');
    expect(readSelectionText(document)).toBe('只读说明文字');
    selection.removeAllRanges();

    // A focused input/textarea suppresses stale page selections.
    select('#plain');
    document.querySelector<HTMLInputElement>('#inp')!.focus();
    expect(readSelectionText(document)).toBeUndefined();
    document.querySelector<HTMLTextAreaElement>('#ta')!.focus();
    expect(readSelectionText(document)).toBeUndefined();
    selection.removeAllRanges();
  });

  it('prioritizes in-viewport controls, raises cap above 200, and exposes range slider semantics', () => {
    document.body.innerHTML = `
      <div class="main-area">
        <button id="off-btn" type="button">屏外按钮</button>
        <button id="in-btn" type="button">视口按钮</button>
        <input id="scale" type="range" aria-label="桌宠缩放" min="50" max="200" value="125" />
      </div>
    `;
    const offBtn = document.querySelector<HTMLButtonElement>('#off-btn')!;
    const inBtn = document.querySelector<HTMLButtonElement>('#in-btn')!;
    const slider = document.querySelector<HTMLInputElement>('#scale')!;
    vi.spyOn(offBtn, 'getBoundingClientRect').mockReturnValue({
      top: 2400, bottom: 2440, left: 10, right: 120, width: 110, height: 40, x: 10, y: 2400, toJSON: () => ({})
    });
    vi.spyOn(inBtn, 'getBoundingClientRect').mockReturnValue({
      top: 40, bottom: 80, left: 10, right: 120, width: 110, height: 40, x: 10, y: 40, toJSON: () => ({})
    });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      top: 100, bottom: 130, left: 10, right: 200, width: 190, height: 30, x: 10, y: 100, toJSON: () => ({})
    });

    const controls = collectInteractiveControls(document);
    expect(controls.map((c) => c.label)).toEqual(['视口按钮', '桌宠缩放', '屏外按钮']);
    expect(controls[1]).toMatchObject({
      role: 'slider',
      state: '当前值：125（范围 50–200）'
    });

    // Supports more than 200 controls on large pages (up to 350).
    document.body.innerHTML = `<div class="main-area">${Array.from({ length: 240 }, (_, i) => `<button type="button">项${i + 1}</button>`).join('')}</div>`;
    expect(collectInteractiveControls(document)).toHaveLength(240);
  });
});

import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import { extractHtmlCandidates, parseFeedCandidates, parsePeopleEpaperLayout, extractPeopleEpaperPdfUrl, isPeopleEpaperUrl } from './bookshelf';
import { mapLimited } from './gateway';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.metadata.clear(), db.memories.clear(), db.articles.clear(), db.articleSummaries.clear()]);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('禁止联网'); }));
});
afterEach(() => {
  lib.setIceFileBackend();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('opens the built-in book search window from Ice with a sanitized query', async () => {
  const open = vi.fn();
  vi.stubGlobal('open', open);
  const run = (args: Record<string, string> = {}) => lib.executeIceTool({ name: 'library.search_books', args });
  expect(await run({ query: '线性代数' })).toMatchObject({
    ok: true,
    data: { opened: true, query: '线性代数' }
  });
  expect(open).toHaveBeenCalledWith(
    'https://zh.z-library.sk/s/' + encodeURIComponent('线性代数'),
    '_blank',
    'noopener,noreferrer'
  );
  expect((await run()).ok).toBe(true);
  expect(open).toHaveBeenLastCalledWith('https://zh.z-library.sk/', '_blank', 'noopener,noreferrer');
  expect(await run({ query: '../etc' })).toMatchObject({ code: 'invalid_input' });
  expect(await run({ query: 'x'.repeat(81) })).toMatchObject({ code: 'invalid_input' });
});

it('opens public pages and videos in the persistent study browser from Ice', async () => {
  const open = vi.fn();
  vi.stubGlobal('open', open);
  const run = (args: Record<string, string> = {}) => lib.executeIceTool({ name: 'library.open_in_browser', args });
  const video = 'https://www.bilibili.com/video/BV1xx411c7mD?t=30';
  expect(await run({ url: video, title: '线性代数 第一讲' })).toMatchObject({
    ok: true,
    data: { opened: true, url: video }
  });
  expect(open).toHaveBeenLastCalledWith(video, '_blank', 'noopener,noreferrer');
  expect(await run({})).toMatchObject({ code: 'invalid_input' });
  expect(await run({ url: 'http://127.0.0.1:5191/admin' })).toMatchObject({ code: 'execution_failed' });
});

it('files require exact approvals, prevent replay, preserve edits and support undo', async () => {
  const files = new Map([['原文.md', '原文']]);
  const read = vi.fn(async (path: string) => files.get(path) ?? null);
  const write = vi.fn(async (path: string, expected: string | null, next: string | null) => {
    if ((files.get(path) ?? null) !== expected) return false;
    if (next === null) files.delete(path); else files.set(path, next);
    return true;
  });
  lib.setIceFileBackend({ read, compareAndWrite: write });
  let approved = false;
  const tool = (name: string, args: Record<string, unknown>, sessionId = 's') => lib.executeIceTool({ name: 'files.' + name, args }, {
    sessionId, ui: async () => ({ ok: true, approved, scope: 'once' })
  });
  const request = { path: '原文.md', purpose: '更正定义', scope: 'once', preview: '预览', content: '新版', diff: '原文改为新版', operation: 'edit' };
  expect(await tool('request_permission', request)).toMatchObject({ code: 'denied' });
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  approved = true;
  for (const path of ['../原文.md', 'C:/x.txt', 'a.cmd', '注入.js', 'a.ps1']) expect((await tool('request_permission', { ...request, path })).ok).toBe(false);
  const grant = await tool('request_permission', request);
  if (!grant.ok) throw new Error(grant.message);
  const args = { grantId: (grant.data as lib.IceFileGrant).grantId, path: request.path, content: request.content };
  expect((await tool('edit', args, 'other')).ok).toBe(false);
  expect((await tool('edit', { ...args, path: '别的.md' })).ok).toBe(false);
  // Execution content no longer needs byte-exact equality with the permission preview.
  const edit = await tool('edit', { ...args, content: '新版（执行时传入）' });
  expect(edit.ok).toBe(true);
  expect(files.get(request.path)).toBe('新版（执行时传入）');
  expect((await tool('edit', args)).ok).toBe(false);
  if (!edit.ok) throw new Error(edit.message);
  expect((await tool('undo', { undoToken: edit.undoToken })).ok).toBe(true);
  expect(files.get(request.path)).toBe('原文');
  vi.useFakeTimers({ toFake: ['Date'] });
  const create = { ...request, operation: 'create', path: '笔记.txt' };
  const grant2 = await tool('request_permission', create);
  if (!grant2.ok) throw new Error(grant2.message);
  const cmd = { ...args, path: create.path, grantId: (grant2.data as lib.IceFileGrant).grantId };
  vi.advanceTimersByTime(16 * 60000);
  expect(await tool('create', cmd)).toMatchObject({ code: 'expired' });
  const grant3 = await tool('request_permission', create);
  if (!grant3.ok) throw new Error(grant3.message);
  expect((await tool('create', { ...cmd, grantId: (grant3.data as lib.IceFileGrant).grantId })).ok).toBe(true);
  expect(files.get(create.path)).toBe('新版');
});

it('uploads workspace files, lists/reads them, and generates files only after approval', async () => {
  const notes = new File(['第一章 极限\n\n当 x 趋近于 a 时，函数值趋近于 L。'], '高数笔记.md', { type: 'text/markdown' });
  const uploaded = await lib.importIceWorkspaceFile(notes);
  expect(uploaded).toMatchObject({ path: '高数笔记.md', name: '高数笔记.md', truncated: false });
  expect(uploaded.text).toContain('函数值趋近于 L');
  const duplicate = await lib.importIceWorkspaceFile(notes);
  expect(duplicate.path).toBe('高数笔记-2.md');
  expect((await lib.listIceWorkspaceFiles()).map(file => file.path)).toEqual(expect.arrayContaining(['高数笔记.md', '高数笔记-2.md']));

  const call = (name: string, args: Record<string, unknown> = {}, ui = async () => ({ ok: true, approved: false })) =>
    lib.executeIceTool({ name, args }, { sessionId: 'workspace-session', ui });
  const listed = await call('files.list');
  expect(listed.ok).toBe(true);
  if (!listed.ok) throw new Error(listed.message);
  expect((listed.data as { files: Array<{ path: string }>; source: string }).source).toBe('workspace');
  expect((listed.data as { files: Array<{ path: string }> }).files.map(file => file.path)).toContain('高数笔记.md');
  expect(await call('files.read', { path: '高数笔记.md' })).toMatchObject({
    ok: true,
    data: { path: '高数笔记.md', truncated: false }
  });
  expect(await call('files.read', { path: '不存在.md' })).toMatchObject({ code: 'not_found' });
  expect(await call('files.request_permission', {
    operation: 'create', path: '危险.exe', purpose: '测试', preview: 'x', scope: 'once', content: 'x'
  })).toMatchObject({ code: 'denied' });

  const request = {
    operation: 'create', path: '总结.md', purpose: '整理上传的笔记',
    preview: '# 总结\n\n极限定义', scope: 'once', content: '# 总结\n\n极限定义'
  };
  expect(await call('files.request_permission', request)).toMatchObject({ code: 'denied' });
  expect(await lib.readIceWorkspaceFile('总结.md')).toBeNull();
  const approved = await call('files.request_permission', request, async () => ({ ok: true, approved: true, scope: 'once' }));
  if (!approved.ok) throw new Error(approved.message);
  const grantId = (approved.data as { grantId: string }).grantId;
  const generated = await call('files.create', { grantId, path: '总结.md', content: request.content });
  expect(generated).toMatchObject({ ok: true, summary: '已生成 总结.md', data: { path: '总结.md', workspace: true } });
  expect(await lib.readIceWorkspaceFile('总结.md')).toBe('# 总结\n\n极限定义');

  const editRequest = {
    operation: 'edit', path: '总结.md', purpose: '补充标题', preview: '# 总结\n\n补充',
    scope: 'once', content: '# 总结\n\n补充', diff: '增加「补充」'
  };
  const editGrant = await call('files.request_permission', editRequest, async () => ({ ok: true, approved: true, scope: 'once' }));
  if (!editGrant.ok) throw new Error(editGrant.message);
  const edited = await call('files.edit', {
    grantId: (editGrant.data as { grantId: string }).grantId,
    path: '总结.md',
    content: editRequest.content
  });
  expect(edited).toMatchObject({ ok: true, summary: '已保存 总结.md' });
  expect(await lib.readIceWorkspaceFile('总结.md')).toBe('# 总结\n\n补充');

  expect(lib.validDependencyPackage('npm', 'left-pad')).toBe(true);
  expect(lib.validDependencyPackage('npm', '@scope/pkg@^1.2.3')).toBe(true);
  expect(lib.validDependencyPackage('pip', 'numpy==1.26.4')).toBe(true);
  for (const bad of ['--evil', 'a;rm -rf /', '../x', 'a b']) {
    expect(lib.validDependencyPackage('npm', bad), bad).toBe(false);
    expect(lib.validDependencyPackage('pip', bad), bad).toBe(false);
  }
  expect(await call('deps.install', { manager: 'npm', package: 'left-pad', purpose: '测试' }, async () => ({ ok: true, approved: false })))
    .toMatchObject({ code: 'denied' });
  expect(await call('deps.install', { manager: 'npm', package: 'left-pad', purpose: '测试' }, async () => ({ ok: true, approved: true })))
    .toMatchObject({ code: 'not_supported' });
});

it('bookshelf uses local dates, deduplicates URLs and bodies, isolates failures, stores readable text offline', async () => {
  const initial = await lib.getBookshelfSettings();
  expect(initial.enabled).toBe(true);
  expect(initial.sources.length).toBeGreaterThanOrEqual(2);
  await expect(lib.setBookshelfSettings({ ...initial, enabled: false })).resolves.toMatchObject({ enabled: false });
  expect((await lib.refreshBookshelf()).enabled).toBe(false);
  expect((await lib.refreshBookshelf({ force: true })).enabled).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  const prefix = 'https://reading.example.test/';
  const urls = ['fail', 'one', 'one#abc', 'copy', 'two', 'three'].map(v => prefix + v);
  await expect(lib.setBookshelfSettings({ enabled: true, dailyLimit: 3, sources: ['https://127.0.0.1/'] })).rejects.toThrow();
  await lib.setBookshelfSettings({ enabled: true, dailyLimit: 2, sources: urls });
  const stub = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
    if (url.endsWith('fail')) throw new Error('失败');
    const title = url.endsWith('copy') ? 'one' : url.split('/').at(-1);
    return new Response('<html><head><title>' + title + '</title></head><body><article><p>' +
      ('Learning science is an interesting topic, and the author discusses it in this article. ' + title + ' ').repeat(15) +
      '</p><script>bad()</script></article></body></html>', { headers: { 'Content-Type': 'text/html' } });
  });
  vi.stubGlobal('fetch', stub);
  const phases: string[] = [];
  const [one, two] = await Promise.all([lib.refreshBookshelf({ onProgress: e => phases.push(e.phase) }), lib.refreshBookshelf()]);
  expect(phases).toEqual(['check', 'fetch', 'failed', 'fetch', 'extract', 'save', 'fetch', 'extract', 'fetch', 'extract', 'save', 'done']);
  expect(one).toEqual(two);
  expect(one.errors).toHaveLength(1);
  expect(one.items).toHaveLength(2);
  expect(stub).toHaveBeenCalledTimes(4);
  expect((await lib.listReadingArticles('english'))).toHaveLength(0);
  expect((await lib.listReadingArticles('reading'))).toHaveLength(2);
  const articleId = one.items[0].articleId;
  expect(await lib.saveBookshelfItem(articleId)).toBe(true);
  expect((await lib.getBookshelfDaily()).items[0].saved).toBe(true);
  expect(await lib.dismissBookshelfItem(articleId)).toBe(true);
  expect((await lib.getBookshelfDaily()).items).toHaveLength(1);
  expect(await lib.dismissBookshelfItem(articleId, false)).toBe(true);
  expect((await lib.getBookshelfDaily()).items).toHaveLength(2);
  const article = await lib.getArticle(articleId);
  expect(article?.blocks[0].text).toContain('Learning science');
  expect(JSON.stringify(article?.blocks)).not.toContain('bad()');
  await lib.refreshBookshelf();
  expect(stub).toHaveBeenCalledTimes(4);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.advanceTimersByTime(86400000);
  const afterDay = await lib.refreshBookshelf();
  expect(afterDay.items).toHaveLength(2);
  expect((await lib.listReadingArticles()).length).toBe(3);
  expect(await lib.getArticle(articleId)).toBeTruthy();
});

it('imports Sixth Tone RSS articles through their canonical short URL', async () => {
  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 1,
    sources: ['https://api.sixthtone.com/cont/output/rssApi']
  });
  const stub = vi.fn(async (url: string) => {
    if (url === 'https://api.sixthtone.com/cont/output/rssApi') {
      return new Response(
        '<rss version="2.0"><channel><item>' +
        '<title><![CDATA[How China Finds a Local Language]]></title>' +
        '<link><![CDATA[https://www.sixthtone.com/news/1019421/How China Finds a Local Language]]></link>' +
        '<pubDate>Dec 22, 2026</pubDate>' +
        '<description><![CDATA[Chinese scientists explain El Niño.]]></description>' +
        '</item></channel></rss>',
        { headers: { 'Content-Type': 'application/xml; charset=utf-8' } }
      );
    }
    if (url === 'https://www.sixthtone.com/news/1019421') {
      return new Response(
        '<html><head><title>How China Finds a Local Language</title></head><body><article>' +
        '<p>' + 'Chinese scientists and journalists explain El Niño through local memory and science. '.repeat(25) + '</p>' +
        '</article></body></html>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    throw new Error('unexpected request ' + url);
  });
  vi.stubGlobal('fetch', stub);
  const result = await lib.refreshBookshelf({ force: true });
  expect(result.errors).toEqual([]);
  expect(result.items).toHaveLength(1);
  expect(result.items[0]).toMatchObject({
    title: 'How China Finds a Local Language',
    url: 'https://www.sixthtone.com/news/1019421'
  });
  expect(stub.mock.calls.map(([url]) => url)).toEqual([
    'https://api.sixthtone.com/cont/output/rssApi',
    'https://www.sixthtone.com/news/1019421'
  ]);
});
it('memory filters sensitive fields and disabled capture, deduplicates, locks conflicts and supports cleanup', async () => {
  const event = { kind: 'conversation', sourceId: 'turn1', text: '喜欢分步讲解', category: 'preference' } as const;
  lib.setMemoryEnabled(false);
  expect(await lib.recordIceMemoryEvent(event)).toBeUndefined();
  lib.setMemoryEnabled(true);
  expect(await lib.recordIceMemoryEvent({ ...event, text: '密码：假数据' })).toBeUndefined();
  await lib.recordIceMemoryEvent(event);
  await lib.recordIceMemoryEvent({ ...event, sourceId: 'turn2' });
  const first = await lib.consolidateIceMemory();
  expect(first.candidateIds).toHaveLength(1);
  expect((await lib.getIceMemoryState()).summaries[0].eventIds).toHaveLength(2);
  expect(await lib.undoIceMemoryBatch(first.id)).toBe(true);
  const second = await lib.consolidateIceMemory();
  const memory = await lib.confirmIceMemory(second.candidateIds[0]);
  expect(await lib.iceMemoryContext('分步')).toContain(event.text);
  await lib.toggleMemoryLock(memory.id, true);
  await lib.recordIceMemoryEvent({ ...event, text: '希望只看答案' });
  const conflict = await lib.consolidateIceMemory();
  expect(conflict.conflictIds).toHaveLength(1);
  await expect(lib.resolveIceMemoryConflict(conflict.conflictIds[0], 'replace')).rejects.toThrow('解锁');
  await lib.resolveIceMemoryConflict(conflict.conflictIds[0], 'keep_existing');
  expect(await lib.exportIceMemoryData()).not.toContain('假数据');
  await lib.clearIceMemoryData();
  expect((await lib.getIceMemoryState()).events).toEqual([]);
  lib.setMemoryEnabled(false);
  expect(await lib.iceMemoryContext('分步')).toEqual([]);
  expect((await lib.listMemories()).length).toBe(1);
  await lib.toggleMemoryLock(memory.id, false);
  await lib.deleteMemory(memory.id);
  expect(await lib.listMemories()).toHaveLength(0);
});


it('enables daily push by default, keeps saved settings, and never fetches while disabled', async () => {
  const initial = await lib.getBookshelfSettings();
  expect(initial).toEqual({
    enabled: true,
    dailyLimit: 3,
    englishExam: 'cet',
    englishLimit: 2,
    sources: [
      'https://paper.people.com.cn/rmrb/pc/layout/index.html',
      'https://www.chinadaily.com.cn/',
      'https://api.sixthtone.com/cont/output/rssApi',
      'https://www.bjreview.com/'
    ]
  });
  await lib.setBookshelfSettings({ ...initial, enabled: false });
  expect((await lib.refreshBookshelf()).enabled).toBe(false);
  expect((await lib.refreshBookshelf({ force: true })).enabled).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: true,
      dailyLimit: 2,
      sources: ['https://feeds.example.test/atom.xml']
    })
  });
  expect(await lib.getBookshelfSettings()).toEqual({
    enabled: true,
    dailyLimit: 2,
    englishExam: 'cet',
    englishLimit: 2,
    sources: ['https://feeds.example.test/atom.xml']
  });
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: false,
      dailyLimit: 2,
      sources: ['https://feeds.example.test/atom.xml']
    })
  });
  expect(await lib.getBookshelfSettings()).toEqual({
    enabled: false,
    dailyLimit: 2,
    englishExam: 'cet',
    englishLimit: 2,
    sources: ['https://feeds.example.test/atom.xml']
  });
});

it('parses Atom/RSS feeds plus same-site listing links with migrated defaults', async () => {
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: false,
      dailyLimit: 3,
      sources: [
        'https://www.ruanyifeng.com/blog/',
        'https://language.chinadaily.com.cn/',
        'https://theconversation.com/global',
        'https://sspai.com/',
        'https://www.21voa.com/'
      ]
    })
  });
  const migrated = await lib.getBookshelfSettings();
  expect(migrated.enabled).toBe(false);
  expect(migrated.sources).toEqual([
    'https://paper.people.com.cn/rmrb/pc/layout/index.html',
    'https://www.chinadaily.com.cn/',
    'https://api.sixthtone.com/cont/output/rssApi',
    'https://www.bjreview.com/'
  ]);
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: true,
      dailyLimit: 3,
      sources: [
        'https://www.ruanyifeng.com/blog/atom.xml',
        'https://language.chinadaily.com.cn/',
        'https://theconversation.com/global/articles.atom',
        'https://sspai.com/feed',
        'https://www.solidot.org/index.rss'
      ]
    })
  });
  expect((await lib.getBookshelfSettings()).sources).toEqual([
    'https://paper.people.com.cn/rmrb/pc/layout/index.html',
    'https://www.chinadaily.com.cn/',
    'https://api.sixthtone.com/cont/output/rssApi',
    'https://www.bjreview.com/'
  ]);
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: true,
      dailyLimit: 3,
      sources: [
        'https://www.people.com.cn/',
        'https://en.people.cn/',
        'https://www.quantamagazine.org/feed/'
      ]
    })
  });
  expect((await lib.getBookshelfSettings()).sources).toEqual([
    'https://paper.people.com.cn/rmrb/pc/layout/index.html',
    'https://www.chinadaily.com.cn/',
    'https://api.sixthtone.com/cont/output/rssApi',
    'https://www.bjreview.com/'
  ]);
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: true,
      dailyLimit: 3,
      sources: [
        'https://paper.people.com.cn/rmrb/pc/layout/index.html',
        'https://www.quantamagazine.org/feed/'
      ]
    })
  });
  expect((await lib.getBookshelfSettings()).sources).toEqual([
    'https://paper.people.com.cn/rmrb/pc/layout/index.html',
    'https://www.chinadaily.com.cn/',
    'https://api.sixthtone.com/cont/output/rssApi',
    'https://www.bjreview.com/'
  ]);
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({
      enabled: true,
      dailyLimit: 3,
      sources: [
        'https://en.people.cn/',
        'https://feeds.example.test/keep.xml'
      ]
    })
  });
  expect((await lib.getBookshelfSettings()).sources).toEqual(['https://feeds.example.test/keep.xml']);

  const listing = extractHtmlCandidates(
    '<a href="/102775/">频道首页</a><a href="/index.html">首页</a>' +
    '<a href="http://politics.people.com.cn/n1/2026/1217/c1001-1.html">较早的一篇要闻标题</a>' +
    '<a href="http://politics.people.com.cn/n1/2026/1222/c1001-2.html">最新的人民日报要闻标题</a>',
    'https://www.people.com.cn/'
  );
  expect(listing[0]).toMatchObject({
    url: 'http://politics.people.com.cn/n1/2026/1222/c1001-2.html',
    title: '最新的人民日报要闻标题'
  });
  expect(listing.some(item => /index\.html|\/102775\//.test(item.url))).toBe(false);

  await lib.setBookshelfSettings({
    enabled: true,
    dailyLimit: 3,
    englishExam: 'cet',
    englishLimit: 3,
    sources: ['https://feeds.example.test/atom.xml', 'https://news.example.test/']
  });
  const atom = `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom">
    <entry><title>Atom 精选文章</title><link rel="alternate" href="https://feeds.example.test/posts/atom-one.html"/>
    <updated>2026-12-22T08:00:00Z</updated><summary>摘要一</summary></entry>
    <entry><title>第二篇</title><link href="https://feeds.example.test/posts/atom-two.html"/></entry>
  </feed>`;
  const stub = vi.fn(async (url: string) => {
    if (url.endsWith('/atom.xml')) {
      return new Response(atom, { headers: { 'Content-Type': 'application/atom+xml' } });
    }
    if (url === 'https://news.example.test/') {
      return new Response('<html><body><nav><a href="/about">关于我们</a></nav><main>' +
        '<a href="/a/202612/22/story.html">深入理解学习科学的最新研究</a></main></body></html>',
        { headers: { 'Content-Type': 'text/html' } });
    }
    if (url.includes('/a/202612/22/story.html')) throw new Error('文章页拒绝抓取');
    const second = url.includes('atom-two');
    const articleHtml = `<html><head><title>${second ? '第二篇文章' : 'Atom 精选文章'}</title></head><body><article><p>${
      (second
        ? 'The second feed entry has its own distinct body and should not be deduplicated against the first item. '
        : 'Learning science is an interesting topic and this feed entry keeps a complete article body for offline reading. ').repeat(12)
    }</p></article></body></html>`;
    return new Response(articleHtml, { headers: { 'Content-Type': 'text/html' } });
  });
  vi.stubGlobal('fetch', stub);
  const daily = await lib.refreshBookshelf({ force: true });
  expect(daily.errors).toEqual([]);
  expect(daily.items).toHaveLength(3);
  const feedItem = daily.items.find(item => item.url.includes('/posts/atom-one.html'));
  expect(feedItem?.title).toContain('Atom 精选文章');
  const stubItem = daily.items.find(item => item.url === 'https://news.example.test/a/202612/22/story.html');
  expect(stubItem).toMatchObject({
    title: '深入理解学习科学的最新研究',
    summary: '深入理解学习科学的最新研究',
    source: 'news.example.test'
  });
  expect(await lib.getArticle(stubItem!.articleId)).toBeTruthy();
  const parsed = parseFeedCandidates(
    '<feed><entry><title>双编码摘要</title><link href="https://feeds.example.test/posts/encoded.html"/>' +
    '<summary><![CDATA[&lt;p&gt;真正的摘要内容&lt;a href="https://feeds.example.test/x"&gt;查看全文&lt;/a&gt;&lt;/p&gt;]]></summary></entry></feed>',
    'https://feeds.example.test/atom.xml'
  );
  expect(parsed[0]).toMatchObject({ title: '双编码摘要', summary: '真正的摘要内容' });

  const sixthTone = parseFeedCandidates(
    '<rss version="2.0"><channel><item>' +
    '<title><![CDATA[How China Finds a Local Language]]></title>' +
    '<link><![CDATA[https://www.sixthtone.com/news/1019421/How China Finds a Local Language]]></link>' +
    '<pubDate>Dec 22, 2026</pubDate>' +
    '<description><![CDATA[<a href="https://www.sixthtone.com/news/1019421"><img src="x.jpg"></a></br>Chinese scientists explain El Niño.]]></description>' +
    '</item></channel></rss>',
    'https://api.sixthtone.com/cont/output/rssApi'
  );
  expect(sixthTone[0]).toMatchObject({
    url: 'https://www.sixthtone.com/news/1019421',
    title: 'How China Finds a Local Language',
    summary: 'Chinese scientists explain El Niño.'
  });
});

it('parses only the selected People\'s Daily e-paper sections from the latest layout', () => {
  const base = 'https://paper.people.com.cn/rmrb/pc/layout/index.html';
  const editions = parsePeopleEpaperLayout(
    '<a href="202612/21/node_01.html"><img><br>第01版 要闻</a>' +
    '<a href="202612/22/node_01.html"><img><br>第01版 要闻</a>' +
    '<a href="202612/22/node_05.html"><img><br>第05版 评论</a>' +
    '<a href="202612/22/node_06.html"><img><br>第06版 国际</a>' +
    '<a href="202612/22/node_07.html"><img><br>第07版 文化</a>' +
    '<a href="202612/22/node_08.html"><img><br>第08版 广告</a>' +
    '<a href="202612/22/node_09.html"><img><br>第09版 人文</a>' +
    '<a href="202612/22/node_10.html"><img><br>第10版 综合</a>' +
    '<a href="http://paper.people.com.cn/rmrbhwb/paperindex.htm">人民日报海外版</a>',
    base
  );
  expect(editions.map((e) => [e.page, e.label])).toEqual([
    [1, '第01版 要闻'],
    [6, '第06版 国际'],
    [7, '第07版 文化'],
    [9, '第09版 人文'],
    [10, '第10版 综合']
  ]);
  expect(editions.map((e) => e.title)).toContain('人民日报 2026年12月22日 第01版 要闻');
  const nodeUrl = 'https://paper.people.com.cn/rmrb/pc/layout/202612/22/node_01.html';
  const pdf = extractPeopleEpaperPdfUrl(
    '<a href="../../../attachement/202612/22/e17c971d.pdf" download="rmrb2026122201.pdf">PDF下载</a>',
    nodeUrl
  );
  expect(pdf).toBe('https://paper.people.com.cn/rmrb/pc/attachement/202612/22/e17c971d.pdf');
  expect(isPeopleEpaperUrl(pdf!)).toBe(true);
  expect(isPeopleEpaperUrl('https://example.test/rmrb/pc/layout/index.html')).toBe(false);
});

it('imports the whole People\'s Daily e-paper issue as one merged PDF article', async () => {
  const pdf = await (await import('node:fs/promises')).readFile(
    (await import('node:path')).resolve(process.cwd(), 'public/samples/learning-os-sample.pdf')
  );
  const layout = 'https://paper.people.com.cn/rmrb/pc/layout/index.html';
  const node1 = 'https://paper.people.com.cn/rmrb/pc/layout/202612/22/node_01.html';
  const node2 = 'https://paper.people.com.cn/rmrb/pc/layout/202612/22/node_02.html';
  const pdfUrl1 = 'https://paper.people.com.cn/rmrb/pc/attachement/202612/22/test1.pdf';
  const pdfUrl2 = 'https://paper.people.com.cn/rmrb/pc/attachement/202612/22/test2.pdf';
  await lib.setBookshelfSettings({ enabled: true, dailyLimit: 1, sources: [layout] });
  const stub = vi.fn(async (url: string) => {
    if (url === layout) {
      return new Response(
        '<a href="202612/22/node_01.html">第01版 要闻</a>' +
        '<a href="202612/22/node_02.html">第02版 要闻</a>' +
        '<a href="202612/22/node_03.html">第03版 评论</a>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    if (url === node1) {
      return new Response(`<a href="../../../attachement/202612/22/test1.pdf">PDF下载</a>`, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
    if (url === node2) {
      return new Response(`<a href="../../../attachement/202612/22/test2.pdf">PDF下载</a>`, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
    if (url === pdfUrl1 || url === pdfUrl2) {
      return new Response(pdf, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
    }
    throw new Error('unexpected ' + url);
  });
  vi.stubGlobal('fetch', stub);
  vi.doMock('pdfjs-dist', () => ({
    GlobalWorkerOptions: { workerSrc: '' },
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 1,
        getMetadata: async () => ({ info: { Title: '人民日报' } }),
        getPage: async () => ({
          getViewport: () => ({ width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }),
          getTextContent: async () => ({ items: [] }),
          cleanup: () => {}
        })
      }),
      destroy: async () => {}
    })
  }));
  try {
    const daily = await lib.refreshBookshelf({ force: true });
    expect(daily.errors).toEqual([]);
    expect(daily.items).toHaveLength(1);
    expect(daily.items[0]).toMatchObject({
      title: '人民日报 2026年12月22日（2版）',
      summary: '人民日报电子版 PDF · 精选要闻/人文/文化/国际/综合 · 共 2 版',
      source: '人民日报电子版',
      url: node1
    });
    const summary = await lib.getArticle(daily.items[0].articleId);
    expect(summary).toMatchObject({
      kind: 'pdf',
      source: node1,
      siteName: '人民日报',
      hasBlob: true,
      pageCount: 1
    });
    const blob = await lib.getArticleBlob(daily.items[0].articleId);
    expect(blob?.mimeType).toBe('application/pdf');
    expect(blob?.data.byteLength).toBeGreaterThan(pdf.byteLength);
    let mergedText = '';
    const bytes = new Uint8Array(blob!.data);
    for (let i = 0; i < bytes.length; i++) mergedText += String.fromCharCode(bytes[i]);
    expect(mergedText).toContain('/Count 6');
  } finally {
    vi.doUnmock('pdfjs-dist');
  }
});

it('limits push imports to configured pages and keeps English and general text independent', async () => {
  const imported = await lib.executeIceTool({ name: 'library.import', args: { title: '普通书籍', text: 'This is a general reading book.' } });
  expect(imported.ok).toBe(true);
  await lib.importText('Adapted text.', '英语课程', { readingNamespace: 'english' });
  expect((await lib.listReadingArticles('reading')).map(a => a.title)).toEqual(['普通书籍']);
  expect((await lib.listReadingArticles('english')).map(a => a.title)).toEqual(['英语课程']);
  expect(await lib.executeIceTool({ name: 'bookshelf.import_url', args: { url: 'https://unknown.example.test/' } })).toMatchObject({ code: 'denied' });
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps only evidence in scope and clears derived candidates by event kind', async () => {
  await lib.recordIceMemoryEvent({ kind: 'behavior', text: '练习写作', sourceId: 'task', category: 'habit' });
  await lib.recordIceMemoryEvent({ kind: 'conversation', text: '阅读原著', sourceId: 'chat', category: 'goal' });
  await lib.consolidateIceMemory();
  await lib.clearIceMemoryData({ kind: 'behavior' });
  const state = await lib.getIceMemoryState();
  expect(state.events.map(e => e.kind)).toEqual(['conversation']);
  expect(state.candidates.map(c => c.content)).toEqual(['阅读原著']);
  expect(await lib.rejectIceMemoryCandidate(state.candidates[0].id)).toBe(true);
  expect((await lib.getIceMemoryState()).candidates).toHaveLength(0);
});

it('blocks private literals, local DNS and wildcard address aliases before fetch, including old settings', async () => {
  const sources = ['10.0.0.3', '172.16.1.1', '192.168.0.1', '169.254.169.254', '2130706433',
    '0x7f000001', '[::1]', '[fd00::2]', '[::ffff:127.0.0.1]', 'router.corp', 'docs.localdomain',
    'localhost.example.test', '127.0.0.1.nip.io', '10-0-0-1.sslip.io', 'localtest.me',
    'sub.localtest.me', '192-168-0-1.example.test', 'docs.lvh.me'].map(host => 'https://' + host + '/');
  for (const url of sources) {
    await expect(lib.setBookshelfSettings({ enabled: true, dailyLimit: 2, sources: [url] })).rejects.toThrow();
  }
  await db.metadata.put({ key: 'ice.bookshelf.settings.v1', value: JSON.stringify({ enabled: true, dailyLimit: 2, sources }) });
  await lib.refreshBookshelf({ force: true });
  expect(fetch).not.toHaveBeenCalled();
});

it('runs bounded concurrent work while preserving input order', async () => {
  let active = 0;
  let maxActive = 0;
  const order: number[] = [];
  const out = await mapLimited([1, 2, 3, 4, 5, 6, 7], 4, async (item) => {
    active++;
    maxActive = Math.max(maxActive, active);
    order.push(item);
    await new Promise((resolve) => setTimeout(resolve, item % 2 ? 12 : 1));
    active--;
    return item * 2;
  });
  expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
  expect(maxActive).toBeGreaterThan(1);
  expect(maxActive).toBeLessThanOrEqual(4);
  expect(order.slice(0, 4)).toEqual([1, 2, 3, 4]);
});

it('reads and searches workspace files with bounded concurrency while preserving order', async () => {
  const root: Record<string, string> = {
    '一.md': '共享关键词一',
    '二.md': '共享关键词二',
    '三.md': '共享关键词三',
    '四.md': '共享关键词四'
  };
  let active = 0;
  let maxActive = 0;
  lib.setIceFileBackend({
    read: async (path) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return root[path] ?? null;
    },
    compareAndWrite: async () => false,
    list: async () => Object.keys(root).map((path) => ({ path, size: 10, updatedAt: 0 }))
  });
  const call = (name: string, args: Record<string, unknown>) =>
    lib.executeIceTool({ name, args }, { sessionId: 'parallel-files-session' });

  const paths = ['一.md', '二.md', '三.md', '四.md'];
  const many = await call('files.read_many', { paths });
  expect(many.ok).toBe(true);
  if (!many.ok) throw new Error(many.message);
  const files = (many.data as { files: { path: string; content?: string }[] }).files;
  expect(files.map((file) => file.path)).toEqual(paths);
  expect(files.map((file) => file.content)).toEqual(paths.map((path) => root[path]));
  expect(maxActive).toBeGreaterThan(1);
  expect(maxActive).toBeLessThanOrEqual(4);

  active = 0;
  maxActive = 0;
  const search = await call('files.search', { query: '共享关键词' });
  expect(search.ok).toBe(true);
  if (!search.ok) throw new Error(search.message);
  const matches = (search.data as { matches: { path: string; line: number }[] }).matches;
  expect(matches.map((match) => match.path)).toEqual(paths);
  expect(matches.every((match) => match.line === 1)).toBe(true);
  expect(maxActive).toBeGreaterThan(1);
  expect(maxActive).toBeLessThanOrEqual(4);
});

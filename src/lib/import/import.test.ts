import { describe, expect, it, vi } from 'vitest';
import { bookmarkletSource, importFile, importHtml, importText, listenForBookmarklet } from './index';
import { ImportError } from './errors';
import articleHtml from './fixtures/article.html?raw';

const origin = 'https://field-notes.example';
const url = origin + '/research/wetlands';

describe('HTML and file import', () => {
  it('extracts metadata, structural blocks and plain table rows', async () => {
    const article = await importHtml(articleHtml, url);
    expect(article).toMatchObject({
      title: 'How wetlands protect a coastline',
      kind: 'web',
      siteName: 'Field Notes',
      byline: 'Ada Chen',
      source: url
    });
    expect(article.blocks).toEqual(expect.arrayContaining([
      { type: 'h2', text: 'Field observations' },
      { type: 'quote', text: 'The soil changes slowly. We returned the next spring.' },
      { type: 'li', text: 'Record the weather' },
      { type: 'li', text: 'Check wind direction' },
      { type: 'pre', text: 'rainfall = 4 depth = 7' },
      { type: 'p', text: 'Site Observation' },
      { type: 'p', text: 'North marsh Fine sediment' }
    ]));
    expect(article.blocks.map(({ text }) => text).join(' ')).not.toMatch(/<a|Navigation|should not/);
  });

  it('rejects empty HTML with an ImportError', async () => {
    await expect(importHtml('<html><body><img alt="Only a picture"></body></html>'))
      .rejects.toMatchObject({ name: 'ImportError', code: 'empty' });
  });

  it('keeps the article lead before a separately scored guide body', async () => {
    const intro = [
      'A coastline changes as the tide carries sediment along the shore.',
      'Our survey team measured the same beach four times during spring.',
      'The measurements show how different storms shape the same area.',
      'The guide explains how readers can repeat each field observation.'
    ];
    const article = await importHtml(
      '<title>Monitoring the coast</title><main><div class="layout__header reference-layout__header">' +
      '<h1>Monitoring the coast</h1><details><p>This account status notice is not part of the guide.</p></details>' +
      intro.map((text) => '<p>' + text + '</p>').join('') +
      '</div><aside><h2>Contents</h2><a href="#methods">Survey methods</a></aside>' +
      '<div class="layout__body" id="article-body"><section><h2 id="methods">Survey methods</h2>' +
      '<p>The observers walked the northern and southern beaches every morning. ' +
      'They compared sand levels from stakes with known coordinates and recorded the visible changes.</p>' +
      '<p>In the second week, the observers also counted stones and driftwood at each location. ' +
      'They recorded the nearest tide height so field notes could be compared between days.</p></section></div></main>'
    );
    expect(article.blocks.filter((block) => block.type === 'p').slice(0, 4).map((block) => block.text)).toEqual(intro);
    for (const text of intro) expect(article.blocks.filter((block) => block.text === text)).toHaveLength(1);
    expect(article.blocks.map((block) => block.text).join(' ')).not.toContain('account status notice');
  });

  it('keeps a single spaced byline and excludes article controls and version history', async () => {
    const article = await importHtml(
      '<title>Field notes on bird migration</title><main><article><h1>Field notes on bird migration</h1>' +
      '<div data-component="byline-block"><time>3 hours ago</time><button>Save</button>' +
      '<span>Ada Chen</span><span>and</span><span>Noah Reed,</span><span>science reporter</span></div>' +
      '<p>Share</p><p>分享</p><div><span>Share - WeChat</span></div><p>微信</p><a class="download-button" href="/papers/01">View PDF</a>' +
      '<a download href="/papers/01.html">HTML (experimental)</a>' +
      '<p>The migration route follows a broad valley with shallow stretches of water. ' +
      'The investigators observed the same flock at dawn throughout the month.</p>' +
      '<p>The original notes list each stop, describing where the flock chose to rest. ' +
      'The log also records the wind direction and the times at which the birds departed.</p>' +
      '<div class="revision-history"><h2>Revision history</h2><a href="#v1">[v1]</a><a href="#v2">[v2]</a></div>' +
      '</article></main>'
    );
    expect(article.byline).toBe('Ada Chen and Noah Reed, science reporter');
    const text = article.blocks.map((block) => block.text).join(' ');
    expect(text).toContain('The migration route');
    expect(text).not.toMatch(/Ada Chen|3 hours ago|Share|分享|微信|View PDF|HTML \(experimental\)|Revision history|\[v1\]/);
  });

  it('imports text and local HTML with their filenames as the source', async () => {
    const text = await importFile(new File(['First line\ncontinues.\n\nSecond paragraph.'], 'Reading.MD'));
    expect(text).toMatchObject({
      title: 'Reading',
      kind: 'text',
      source: 'Reading.MD',
      blocks: [
        { type: 'p', text: 'First line continues.' },
        { type: 'p', text: 'Second paragraph.' }
      ]
    });
    const html = await importFile(new File([articleHtml], 'wetlands.htm'));
    expect(html).toMatchObject({ title: 'How wetlands protect a coastline', source: 'wetlands.htm' });
  });

  it.each(['txt', 'md', 'html'])('rejects undecodable %s files before adding an article', async (extension) => {
    const { listArticles } = await import('../articles');
    const before = await listArticles();
    const broken = new File([new Uint8Array([70, 114, 97, 110, 0xe7, 97, 105, 115])], `broken.${extension}`);
    await expect(importFile(broken)).rejects.toMatchObject({ code: 'parse', message: expect.stringContaining('UTF-8') });
    expect(await listArticles()).toEqual(before);
  });

  it.each([false, true])('detects BOM-marked UTF-16 text, big endian %s', async (bigEndian) => {
    const text = 'A survey of coastlines.\r\n\r\n潮水带走了沙子。';
    const bytes = new Uint8Array(2 * (text.length + 1));
    const view = new DataView(bytes.buffer);
    view.setUint16(0, 0xfeff, !bigEndian);
    for (let i = 0; i < text.length; i++) view.setUint16(2 * (i + 1), text.charCodeAt(i), !bigEndian);
    const article = await importFile(new File([bytes], 'Coast.txt'));
    expect(article.blocks.map(({ text }) => text)).toEqual(['A survey of coastlines.', '潮水带走了沙子。']);
  });

  it('rejects binary data saved with a text extension', async () => {
    const file = new File([new Uint8Array([0x41, 0x00, 0x42, 0x00])], 'binary.txt');
    await expect(importFile(file)).rejects.toMatchObject({ code: 'parse', message: expect.stringContaining('UTF-8') });
  });

  it('preserves paragraphs across newline styles without splitting ordinary line wraps', async () => {
    const article = await importText('A line\rwraps.\r\rSecond\r\nline.\n\nThird line.');
    expect(article.blocks.map(({ text }) => text)).toEqual(['A line wraps.', 'Second line.', 'Third line.']);
  });

  it('rejects large and unknown files before reading them', async () => {
    const large = new File([], 'paper.pdf');
    Object.defineProperty(large, 'size', { value: 50 * 1024 * 1024 + 1 });
    await expect(importFile(large)).rejects.toMatchObject({ code: 'too-large' });
    await expect(importFile(new File([], 'paper.docx'))).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('bookmarklet import', () => {
  const payload = { type: 'learningos:import', v: 1, url, title: 'Wetlands', html: articleHtml };

  it('acknowledges retries and imports each page only once', async () => {
    const acknowledge = vi.fn();
    const source = { postMessage: acknowledge } as unknown as Window;
    const onArticle = vi.fn();
    const onError = vi.fn();
    const unsubscribe = listenForBookmarklet(onArticle, onError);
    try {
      for (let i = 0; i < 3; i++) window.dispatchEvent(new MessageEvent('message', { data: payload, origin, source }));
      expect(acknowledge.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ type: 'learningos:ack' }, origin]));
      await vi.waitFor(() => expect(onArticle).toHaveBeenCalledTimes(1));
      expect(onArticle).toHaveBeenCalledWith(expect.objectContaining({ source: url }));
      expect(onError).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
    window.dispatchEvent(new MessageEvent('message', { data: payload, origin, source }));
    expect(acknowledge).toHaveBeenCalledTimes(3);
  });

  it('rejects oversized UTF-8 payloads and ignores invalid messages', () => {
    const acknowledge = vi.fn();
    const source = { postMessage: acknowledge } as unknown as Window;
    const onArticle = vi.fn();
    const onError = vi.fn();
    const unsubscribe = listenForBookmarklet(onArticle, onError);
    try {
      window.dispatchEvent(new MessageEvent('message', { data: { ...payload, v: 2 }, origin, source }));
      window.dispatchEvent(new MessageEvent('message', { data: payload, origin: 'https://elsewhere.example', source }));
      const data = { ...payload, html: '字'.repeat(Math.ceil((8 * 1024 * 1024 + 1) / 3)) };
      window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
      window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
      expect(acknowledge).toHaveBeenCalledTimes(2);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(expect.any(ImportError));
      expect(onError.mock.calls[0][0]).toMatchObject({ code: 'too-large' });
      expect(onArticle).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it('opens the app, posts every 300 ms and stops after an authenticated acknowledgement', () => {
    const app = 'https://reader.example/path%20name/#/settings';
    const target = 'https://reader.example';
    const alerts = vi.fn();
    const send = vi.fn();
    const popUp = { postMessage: send };
    const open = vi.fn(() => popUp);
    const addListener = vi.fn();
    const removeListener = vi.fn();
    const startInterval = vi.fn((_retry: () => void, _delay: number) => 1);
    const startTimeout = vi.fn(() => 2);
    const clearInterval = vi.fn();
    const clearTimeout = vi.fn();
    const bookmark = bookmarkletSource(app);
    expect(bookmark).toMatch(/^javascript:/);
    const run = new Function(
      'document', 'location', 'alert', 'open', 'addEventListener', 'removeEventListener',
      'setInterval', 'setTimeout', 'clearInterval', 'clearTimeout', bookmark.slice('javascript:'.length)
    );
    run(
      { contentType: 'text/html', title: payload.title, documentElement: { outerHTML: articleHtml } },
      { href: url }, alerts, open, addListener, removeListener, startInterval, startTimeout, clearInterval, clearTimeout
    );
    expect(open).toHaveBeenCalledWith(target + '/path%20name/#/import', 'learningos-import');
    expect(send).toHaveBeenCalledWith(payload, target);
    expect(startInterval).toHaveBeenCalledWith(expect.any(Function), 300);
    expect(startTimeout).toHaveBeenCalledWith(expect.any(Function), 15000);
    const retry = startInterval.mock.calls[0][0];
    retry();
    expect(send).toHaveBeenCalledTimes(2);
    const ack = addListener.mock.calls[0][1];
    ack({ source: popUp, origin, data: { type: 'learningos:ack' } });
    expect(clearInterval).not.toHaveBeenCalled();
    ack({ source: popUp, origin: target, data: { type: 'learningos:ack' } });
    expect(clearInterval).toHaveBeenCalledWith(1);
    expect(clearTimeout).toHaveBeenCalledWith(2);
    expect(removeListener).toHaveBeenCalledWith('message', ack);
    expect(alerts).not.toHaveBeenCalled();
  });

  it('prompts users viewing a PDF to download it before importing', () => {
    const alert = vi.fn();
    const open = vi.fn();
    const script = bookmarkletSource('https://reader.example/').slice('javascript:'.length);
    new Function('document', 'alert', 'open', script)({ contentType: 'application/pdf' }, alert, open);
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('下载 PDF'));
    expect(open).not.toHaveBeenCalled();
  });
});

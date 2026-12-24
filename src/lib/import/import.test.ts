import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { getArticleBlob, getArticlePages, listArticles, updateArticleMeta } from '../articles';
import { db } from '../db';
import { bookmarkletSource, importFile, importHtml, importText, listenForBookmarklet } from './index';
import { ImportError } from './errors';
import articleHtml from './fixtures/article.html?raw';
import { buildLegacyPptFixture } from './fixtures/legacyPpt';

const textEncoder = new TextEncoder();

function buildMinimalZip(entries: Array<{ name: string; content: string }>): ArrayBuffer {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of entries) {
    const nameBytes = textEncoder.encode(item.name);
    const raw = textEncoder.encode(item.content);
    const compressed = new Uint8Array(deflateRawSync(raw));

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, compressed);
    cdParts.push(cdh);
    offset += lfh.length + compressed.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const p of cdParts) cdSize += p.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);

  const out = new Uint8Array(cdOffset + cdSize + eocd.length);
  let cursor = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out.buffer;
}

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

  it('repairs garbled HTML titles before naming the imported article', async () => {
    const body = 'This article explains how a small change in a coastal wetland can protect nearby homes from storm waves. '.repeat(4);
    const article = await importHtml(
      `<html><head><title>\u00ce\u00c4\u00b5\u00b5\u00b1\u00ea\u00cc\u00e2</title></head><body><main><h1>Wetland notes</h1><p>${body}</p><p>${body}</p></main></body></html>`
    );
    expect(article.title).toBe('文档标题');
  });

  it('imports markdown, text and local HTML with their filenames as the source', async () => {
    const mdSource = 'First line\ncontinues.\n\nSecond paragraph.';
    const text = await importFile(new File([mdSource], 'Reading.MD'));
    expect(text).toMatchObject({
      title: 'Reading',
      kind: 'markdown',
      source: 'Reading.MD',
      rawMarkdown: mdSource,
      blocks: [
        { type: 'p', text: 'First line continues.' },
        { type: 'p', text: 'Second paragraph.' }
      ]
    });
    const html = await importFile(new File([articleHtml], 'wetlands.htm'));
    expect(html).toMatchObject({ title: 'How wetlands protect a coastline', source: 'wetlands.htm' });
  });

  it('imports docx, pptx, xlsx, and csv files with rawMarkdown, pages, and space metadata', async () => {
    const docxZip = buildMinimalZip([
      {
        name: 'word/document.xml',
        content:
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Docx Title</w:t></w:r></w:p>' +
          '<w:p><w:r><w:t>Docx body paragraph.</w:t></w:r></w:p></w:body></w:document>'
      }
    ]);
    const docxArticle = await importFile(new File([docxZip], 'notes.docx'), {
      spaceId: 'space-1',
      sourceType: 'notes'
    });
    expect(docxArticle).toMatchObject({
      title: 'Docx Title',
      kind: 'docx',
      source: 'notes.docx',
      spaceId: 'space-1',
      sourceType: 'notes'
    });
    expect(docxArticle.rawMarkdown).toContain('# Docx Title');

    const pptxZip = buildMinimalZip([
      {
        name: 'ppt/slides/slide1.xml',
        content:
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>' +
          '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Deck Intro</a:t></a:r></a:p></p:txBody></p:sp>' +
          '</p:spTree></p:cSld></p:sld>'
      },
      {
        name: 'ppt/slides/slide2.xml',
        content:
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>' +
          '<p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Second slide text</a:t></a:r></a:p></p:txBody></p:sp>' +
          '</p:spTree></p:cSld></p:sld>'
      }
    ]);
    const pptxArticle = await importFile(new File([pptxZip], 'lecture.pptx'), { spaceId: 'space-1' });
    expect(pptxArticle).toMatchObject({
      title: 'Deck Intro',
      kind: 'pptx',
      sourceType: 'slides',
      pageCount: 2,
      lastPage: 1
    });
    const pptxPages = await getArticlePages(pptxArticle.id);
    expect(pptxPages).toHaveLength(2);
    expect(pptxPages[1].text).toContain('Second slide text');

    const xlsxZip = buildMinimalZip([
      {
        name: 'xl/worksheets/sheet1.xml',
        content:
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="inlineStr"><is><t>Topic</t></is></c><c r="B1" t="inlineStr"><is><t>Hours</t></is></c></row>' +
          '<row r="2"><c r="A2" t="inlineStr"><is><t>Linear Algebra</t></is></c><c r="B2"><v>4</v></c></row>' +
          '</sheetData></worksheet>'
      }
    ]);
    const xlsxArticle = await importFile(new File([xlsxZip], 'plan.xlsx'));
    expect(xlsxArticle).toMatchObject({ kind: 'xlsx', pageCount: 1 });
    expect(xlsxArticle.rawMarkdown).toContain('| Linear Algebra | 4 |');

    const csvArticle = await importFile(new File(['Term,Gloss\nEntropy,Uncertainty'], 'terms.csv'));
    expect(csvArticle).toMatchObject({ title: 'terms', kind: 'csv' });
    expect(csvArticle.rawMarkdown).toContain('| Entropy | Uncertainty |');

    const filtered = await listArticles({ spaceId: 'space-1' });
    expect(filtered.map((a) => a.id)).toEqual(expect.arrayContaining([docxArticle.id, pptxArticle.id]));

    const updated = await updateArticleMeta(pptxArticle.id, { lastPage: 2, studyStatus: 'in_progress' });
    expect(updated).toMatchObject({ lastPage: 2, studyStatus: 'in_progress' });
  });

  it('imports legacy binary .ppt files as slide materials', async () => {
    const article = await importFile(new File([buildLegacyPptFixture()], '旧版课件.ppt'), {
      spaceId: 'space-1'
    });
    expect(article).toMatchObject({
      title: '旧版标题',
      kind: 'pptx',
      source: '旧版课件.ppt',
      sourceType: 'slides',
      pageCount: 2,
      lastPage: 1
    });
    expect(article.rawMarkdown).toContain('## 旧版标题');
    expect(article.rawMarkdown).toContain('## Slide 2');
    const pages = await getArticlePages(article.id);
    expect(pages).toHaveLength(2);
    expect(pages[1].text).toContain('Legacy bullet');
  });

  it('persists raw PDF binary blob, paginated text, and scanned PDFs via pdf.ts', async () => {
    const mockGetDocument = vi.fn(({ data }: { data: Uint8Array }) => {
      // Simulate worker buffer mutation to verify pdf.ts protects the stored original ArrayBuffer.
      data.fill(0);
      const isScanned = mockGetDocument.mock.calls.length === 2;
      const pagesData = isScanned
        ? [[], []]
        : [
            [{ str: 'Neural Reading Notes', transform: [18, 0, 0, 18, 72, 700], width: 180, height: 18 }],
            [{ str: 'Second page content for study.', transform: [11, 0, 0, 11, 72, 680], width: 200, height: 11 }]
          ];

      return {
        destroy: vi.fn(async () => {}),
        promise: Promise.resolve({
          numPages: pagesData.length,
          getMetadata: async () => ({ info: isScanned ? {} : { Title: 'PDF Metadata Title' } }),
          getPage: async (pageNum: number) => ({
            getViewport: () => ({ width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] }),
            getTextContent: async () => ({ items: pagesData[pageNum - 1] }),
            cleanup: () => {}
          })
        })
      };
    });

    vi.doMock('pdfjs-dist', () => ({
      GlobalWorkerOptions: { workerSrc: '' },
      getDocument: mockGetDocument
    }));

    try {
      const originalBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
      const file = new File([originalBytes], 'paper.pdf', { type: 'application/pdf' });
      const imported = await importFile(file, { spaceId: 'space-pdf' });

      expect(imported).toMatchObject({
        title: 'PDF Metadata Title',
        kind: 'pdf',
        source: 'paper.pdf',
        spaceId: 'space-pdf',
        pageCount: 2,
        lastPage: 1,
        hasBlob: true,
        studyStatus: 'not_started'
      });

      const blob = await getArticleBlob(imported.id);
      expect(blob).toBeDefined();
      expect(blob!.size).toBe(originalBytes.byteLength);
      // Original bytes remain intact even though pdfjs mutated its copy.
      expect(new Uint8Array(blob!.data)).toEqual(originalBytes);

      const pages = await getArticlePages(imported.id);
      expect(pages).toHaveLength(2);
      expect(pages[0].page).toBe(1);
      expect(pages[0].text).toContain('Neural Reading Notes');
      expect(pages[1].page).toBe(2);
      expect(pages[1].text).toContain('Second page content for study.');

      // Second call: scanned image-only PDF with 2 pages and 0 text is preserved for native PDF viewer.
      const scannedFile = new File([originalBytes], 'scanned-notes.pdf', { type: 'application/pdf' });
      const scanned = await importFile(scannedFile);
      expect(scanned).toMatchObject({
        title: 'scanned-notes',
        kind: 'pdf',
        pageCount: 2,
        hasBlob: true,
        lastPage: 1,
        blocks: []
      });
      expect(await getArticleBlob(scanned.id)).toBeDefined();
      expect(await getArticlePages(scanned.id)).toHaveLength(2);

      await db.materialBlobs.bulkDelete([imported.id, scanned.id]);
    } finally {
      vi.doUnmock('pdfjs-dist');
    }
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

  it.each([60, 200])('imports and converts a %i MB file', async (mb) => {
    const file = new File(['A short sample.'], 'notes.txt');
    Object.defineProperty(file, 'size', { value: mb * 1024 * 1024 });
    expect((await importFile(file)).blocks[0].text).toBe('A short sample.');
    const { convertFile } = await import('../convert');
    expect((await convertFile(file, 'markdown')).text).toContain('A short sample.');
  });

  it('rejects large and unknown files before reading them', async () => {
    const large = new File([], 'paper.pdf');
    Object.defineProperty(large, 'size', { value: 200 * 1024 * 1024 + 1 });
    await expect(importFile(large)).rejects.toMatchObject({ code: 'too-large', message: '文件超过 200 MB，请压缩或拆分后再导入' });
    const { convertFile } = await import('../convert');
    await expect(convertFile(large, 'markdown')).rejects.toThrow('文件超过 200 MB，请压缩或拆分后再转换');
    await expect(importFile(new File([], 'archive.zip'))).rejects.toMatchObject({ code: 'unsupported' });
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

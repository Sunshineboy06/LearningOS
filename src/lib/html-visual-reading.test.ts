import { describe, expect, it } from 'vitest';
import { collectHtmlBlocks, htmlToPlainBlocks, parseReadableHtml } from './html-reader';
import { importMarkdown, importReadableHtml } from './import';
import { db } from './db';
import './study-fixture';
import { decideVisualPolicy, shouldOfferDiagramInteraction } from './visual-policy';
import { parseDiagramSpec } from './diagram';
import type { ArticleSummary, StudySpace } from './types';
import { orderReadingHomeItems, computeReadingHomeGrid } from '../components/reading/readingHomeOrder';
import type { ShelfFolderState } from '../components/reading/shelfFolders';

describe('HTML reader sanitization and import', () => {
  it('keeps semantic structure and strips scripts, events and unsafe styles/links', () => {
    const result = parseReadableHtml(`<html><head><title>测试网页</title></head><body>
      <h1 onclick="x()">标题</h1>
      <p style="color: red; position: fixed">正文 <script>alert(1)</script></p>
      <table><tr><th>A</th></tr><tr><td colspan="2">1</td></tr></table>
      <ul><li>项</li></ul>
      <a href="javascript:alert(1)">坏链接</a>
      <a href="https://example.com/a">好链接</a>
      <a href="/relative">相对链接</a>
      <img src="https://evil.test/x.png" onerror="hack()" alt="远程图" />
      <iframe src="https://evil.test"></iframe>
    </body></html>`);
    expect(result.title).toBe('测试网页');
    expect(result.html).toContain('<h1>标题</h1>');
    expect(result.html).toContain('<table>');
    expect(result.html).toContain('colspan="2"');
    expect(result.html).toContain('https://example.com/a');
    expect(result.html).not.toContain('script');
    expect(result.html).not.toContain('onerror');
    expect(result.html).not.toContain('onclick');
    expect(result.html).not.toContain('javascript:');
    expect(result.html).not.toContain('position');
    expect(result.html).not.toContain('evil.test/x.png');
    expect(result.html).not.toContain('/relative');
    expect(result.html).not.toContain('iframe');
    expect(result.text).toContain('正文');
  });

  it('imports markdown and safe HTML into renderable article kinds', async () => {
    await db.articles.clear();
    const md = await importMarkdown('# 标题\n\n- 一\n- 二', '讲义', {});
    expect(md.kind).toBe('markdown');
    expect(md.rawMarkdown).toContain('# 标题');
    expect(md.blocks.length).toBeGreaterThan(0);
    const html = await importReadableHtml('<article><h2>小节</h2><p><strong>重点</strong></p></article>', '网页', {});
    expect(html.kind).toBe('html');
    expect(html.rawHtml).toContain('<h2>小节</h2>');
    expect(html.rawHtml).toContain('<strong>重点</strong>');
  });

  it('walks complex HTML blocks in the same order as htmlToPlainBlocks without duplicates', () => {
    const html = `<article>
      <h1>Title <em>em</em></h1>
      <div>
        <p>First <strong>bold</strong> <a href="https://example.com">link</a></p>
        <ul>
          <li>Outer <ul><li>Inner</li></ul></li>
          <li>Second</li>
        </ul>
      </div>
      <blockquote><p>Quoted words</p></blockquote>
      <pre><code>let x = 1;</code></pre>
      <table>
        <thead><tr><th>A</th><th>B</th></tr></thead>
        <tbody><tr><td>1</td><td>2</td></tr></tbody>
      </table>
      <div>   </div>
      <p>   </p>
      <section><p>Deep</p></section>
    </article>`;
    const parsed = parseReadableHtml(html);
    const entries = collectHtmlBlocks(parsed.nodes);
    const blocks = htmlToPlainBlocks(html);
    expect(blocks).toEqual([
      { type: 'h1', text: 'Title em' },
      { type: 'p', text: 'First bold link' },
      { type: 'li', text: 'Outer Inner' },
      { type: 'li', text: 'Second' },
      { type: 'quote', text: 'Quoted words' },
      { type: 'pre', text: 'let x = 1;' },
      { type: 'p', text: 'A | B' },
      { type: 'p', text: '1 | 2' },
      { type: 'p', text: 'Deep' }
    ]);
    expect(entries.map((entry) => ({ type: entry.type, text: entry.text }))).toEqual(blocks);
    expect(entries.map((entry) => entry.node.tag)).toEqual([
      'h1', 'p', 'li', 'li', 'blockquote', 'pre', 'tr', 'tr', 'p'
    ]);
    expect(new Set(entries.map((entry) => entry.node)).size).toBe(entries.length);
    expect(blocks.some((block) => block.text === 'Inner')).toBe(false);
  });

  it('allows safe data and same-origin blob images while rejecting unsafe sources', () => {
    const origin = window.location.origin;
    const blobSrc = origin && origin !== 'null' ? `blob:${origin}/image-123` : 'blob:null/image-123';
    const oversized = `data:image/png;base64,${'A'.repeat(2_800_000)}`;
    const result = parseReadableHtml(`<article>
      <p>图片</p>
      <img id="bad" class="x" onclick="hack()" src="javascript:alert(1)" alt="脚本" />
      <img src="https://evil.test/x.png" alt="远程" />
      <img src="/local/a.png" alt="相对" />
      <img src="file:///C:/secret.png" alt="本地" />
      <img src="${blobSrc}" alt="临时" />
      <img src="blob:https://evil.test/0f1e" alt="跨源" />
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="内联" />
      <img src="data:image/svg+xml;base64,PHN2Zz4=" alt="矢量" />
      <img src="${oversized}" alt="超大" />
    </article>`);
    expect(result.html).not.toContain('javascript:');
    expect(result.html).not.toContain('evil.test');
    expect(result.html).not.toContain('/local/a.png');
    expect(result.html).not.toContain('file:///C:/secret.png');
    expect(result.html).not.toContain('data:image/svg+xml');
    expect(result.html.length).toBeLessThan(100_000);
    expect(result.html).not.toContain('onclick');
    expect(result.html).not.toContain('class=');
    expect(result.html).not.toContain('id=');
    expect(result.html).toContain(`src="${blobSrc}"`);
    expect(result.html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
  });
});

describe('visual policy', () => {
  it('requires diagrams for explicit/confused requests and prefers them for concepts', () => {
    expect(decideVisualPolicy({ latest: '给我画个图说明极坐标面积元' })).toMatchObject({ level: 'require', maxDiagrams: 1 });
    expect(decideVisualPolicy({ latest: '还是看不懂，太抽象了' }).level).toBe('require');
    expect(decideVisualPolicy({ latest: '为什么导数的几何意义是切线斜率？' })).toMatchObject({ level: 'prefer', category: 'calculus' });
    expect(decideVisualPolicy({ latest: '矩阵的特征值怎么理解' }).category).toBe('linear-algebra');
    expect(decideVisualPolicy({ latest: '为什么导数的几何意义是切线斜率？' })).toMatchObject({ kind: 'function' });
    expect(decideVisualPolicy({ latest: '三重积分的积分区域投影怎么画？' })).toMatchObject({ kind: 'region', maxDiagrams: 2 });
    expect(decideVisualPolicy({ latest: '第二型曲面积分怎么选方法，给我画个流程图' })).toMatchObject({ kind: 'flow' });
    expect(decideVisualPolicy({ latest: '连续与一致连续的区别是什么' })).toMatchObject({ kind: 'compare' });
    expect(decideVisualPolicy({ latest: '这个算法的执行过程' })).toMatchObject({ kind: 'flow' });
    expect(decideVisualPolicy({ latest: '为什么导数的几何意义是切线斜率？' }).directive).toContain('图文邻近');
    expect(decideVisualPolicy({ latest: '还是看不懂', previousHadDiagram: true }).directive).toContain('换一个角度');
    expect(decideVisualPolicy({ latest: '矩阵的特征值怎么理解', previousHadDiagram: true, previousConfused: true, earlierUserTurns: 1 })).toMatchObject({ level: 'prefer', directive: expect.stringContaining('换一个角度') });
    expect(shouldOfferDiagramInteraction('给我画个图说明极坐标面积元', '只用文字解释。')).toBe(true);
    expect(shouldOfferDiagramInteraction('给我画个图说明极坐标面积元', '```lo-diagram\n{"type":"geo"}\n```')).toBe(false);
    expect(shouldOfferDiagramInteraction('把错题保存到错题本', '已保存。')).toBe(false);
  });
  it('suppresses diagrams for operations, facts and explicit no-visual requests', () => {
    expect(decideVisualPolicy({ latest: '把刚才的错题整理保存到错题本' })).toMatchObject({ level: 'none', maxDiagrams: 0 });
    expect(decideVisualPolicy({ latest: '不要画图，直接用文字解释' }).level).toBe('none');
    expect(decideVisualPolicy({ latest: '单词 abandon 是什么意思' }).level).toBe('none');
    expect(decideVisualPolicy({ latest: '今天好累，不想学了' }).level).toBe('none');
  });
});

describe('diagram new primitives and animation fields', () => {
  it('parses vector, bar, matrix and trace elements plus step duration/autoplay', () => {
    const spec = {
      version: 1, type: 'plot',
      view: { xMin: -3, xMax: 3, yMin: -2, yMax: 4 },
      params: [{ id: 'a', label: '切点', min: -2, max: 2, step: 0.1, value: 1 }],
      elements: [
        { kind: 'curve', expr: 'x^2', color: 'blue' },
        { id: 't', kind: 'trace', expr: 'x^2', at: 'a', tangent: true, label: '切点' },
        { kind: 'vector', from: [0, 0], to: [2, 1], showComponents: true },
        { kind: 'bar', x: -2, y: 0, width: 1, height: 1.5, label: '面积' },
        { kind: 'matrix', rows: [[1, 2], ['a', 4]], x: 0, y: 3, cellWidth: 0.5, cellHeight: 0.5 }
      ],
      steps: [{ label: '移动切点', params: { a: 2 }, duration: 800, autoplay: true }]
    };
    const parsed = parseDiagramSpec(JSON.stringify(spec));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.spec.elements.map((el) => el.kind)).toEqual(['curve', 'trace', 'vector', 'bar', 'matrix']);
      expect(parsed.spec.steps[0]).toMatchObject({ duration: 800, autoplay: true });
    }
    const bad = parseDiagramSpec(JSON.stringify({ ...spec, steps: [{ label: 'x', duration: 999999 }] }));
    expect(bad.ok).toBe(false);
    const script = parseDiagramSpec(JSON.stringify({ ...spec, elements: [{ kind: 'curve', expr: 'alert(1)' }] }));
    expect(script.ok).toBe(false);
  });
});

describe('reading home ordering and responsive grid', () => {
  const space = { id: 'sp-course', name: '数学分析', deletedAt: undefined } as StudySpace;
  const article = (id: string, overrides: Partial<ArticleSummary>): ArticleSummary => ({
    id, title: id, kind: 'markdown', blocks: [] as never, wordCount: 0, createdAt: 1, updatedAt: 10, progress: 0, ...overrides
  } as ArticleSummary);
  it('orders non-empty course folders, English, custom folders, then loose by lastOpenedAt', () => {
    const state: ShelfFolderState = { folders: [{ id: 'f1', name: '论文', createdAt: 1 }], assignments: { loose1: 'f1' } };
    const items = orderReadingHomeItems([
      article('course1', { spaceId: 'sp-course', updatedAt: 5, lastOpenedAt: 100 }),
      article('eng', { readingNamespace: 'english', updatedAt: 3, lastOpenedAt: 500 }),
      article('loose1', { readingNamespace: 'reading', lastOpenedAt: 400 }),
      article('looseOld', { readingNamespace: 'reading', lastOpenedAt: 20 }),
      article('looseNew', { readingNamespace: 'reading', lastOpenedAt: 900 })
    ], [space], state);
    expect(items.map((item) => item.kind === 'folder' ? `folder:${item.id}` : `article:${item.article.id}`)).toEqual([
      'folder:course-sp-course', 'folder:english', 'folder:f1', 'article:looseNew', 'article:looseOld'
    ]);
  });
  it('computes columns from width and rows from height', () => {
    const small = computeReadingHomeGrid(520, 600);
    const wideTall = computeReadingHomeGrid(1400, 1100);
    expect(wideTall.columns).toBeGreaterThan(small.columns);
    expect(wideTall.rows).toBeGreaterThan(small.rows);
    expect(small.count).toBe(small.columns * small.rows);
  });
});
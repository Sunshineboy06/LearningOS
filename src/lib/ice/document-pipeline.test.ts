import { describe, expect, it, vi } from 'vitest';
import '../study-fixture';
import * as lib from '../index';

describe('Ice document pipeline', () => {
  it('keeps lo-* layout classes, ids and anchors when saving an HTML document to the library', async () => {
    const ui = vi.fn(async () => ({ ok: true }));
    lib.setIcePageContext({ page: 'today', title: '今天', route: '#/today' });
    const html = `<article class="lo-doc">
      <header class="lo-cover"><h1 class="lo-cover-title">极限讲义</h1><p class="lo-cover-meta">数学分析III</p></header>
      <nav class="lo-toc"><div class="lo-toc-title">目录</div><ol><li><a href="#sec-1">第一章 极限</a></li></ol></nav>
      <section class="lo-section" id="sec-1"><h2>第一章 极限</h2>
        <div class="lo-callout is-key"><p>夹逼准则</p></div>
        <div class="lo-callout is-answer"><p>答案：0</p></div>
      </section>
    </article>`;
    const saved = await lib.executeIceTool({
      name: 'library.save_markdown',
      args: { title: '极限讲义', html, format: 'html' }
    }, { sessionId: 's-doc-pipe', ui });
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error(saved.message);
    const data = saved.data as { id: string; format: string; url: string };
    expect(data.format).toBe('html');
    expect(data.url).toBe(`#/read/${encodeURIComponent(data.id)}`);

    const article = await lib.getArticle(data.id);
    expect(article?.kind).toBe('html');
    expect(article?.rawHtml).toContain('class="lo-doc"');
    expect(article?.rawHtml).toContain('class="lo-callout is-key"');
    expect(article?.rawHtml).toContain('id="sec-1"');
    expect(article?.rawHtml).toContain('href="#sec-1"');

    const read = await lib.executeIceTool({
      name: 'library.read_article',
      args: { articleId: data.id, offset: 0, limit: 4000 }
    }, { sessionId: 's-doc-pipe', ui });
    expect(read.ok).toBe(true);
    if (!read.ok) throw new Error(read.message);
    expect((read.data as { format: string; content: string }).format).toBe('html');
    expect((read.data as { content: string }).content).toContain('第一章 极限');
    expect((read.data as { content: string }).content).toContain('夹逼准则');
  });

  it('accepts an html document path in files.export_pdf rendering helpers', async () => {
    const source = '<article class="lo-doc"><section class="lo-section" id="a"><h2>标题</h2><p>正文</p></section></article>';
    const printable = await lib.renderPrintableHtml('', source, '测试文档');
    expect(printable).toContain('class="lo-doc"');
    expect(printable).toContain('id="a"');
    expect(printable).toContain('.lo-callout');
  });
});

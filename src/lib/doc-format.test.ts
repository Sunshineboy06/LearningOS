import { describe, expect, it } from 'vitest';
import { markdownToBlocks, parseMarkdown } from './markdown';
import { DOC_CLASS_NAMES, parseReadableHtml, sanitizeReadableHtml } from './html-reader';
import { renderPrintableHtml } from './print-html';

describe('controlled document HTML', () => {
  it('keeps whitelisted lo-* classes, safe ids and same-document anchors only', () => {
    const result = sanitizeReadableHtml(`<article class="lo-doc evil" id="root">
      <section class="lo-section" id="sec-1"><h2 class="lo-card-title">第一章</h2>
        <div class="lo-callout is-key onmouseover='hack()'"><p>重点</p></div>
        <a href="#sec-1">回到第一章</a>
        <a href="#bad id">坏锚点</a>
        <a href="javascript:alert(1)">脚本</a>
        <img id="pic" class="lo-card" src="https://evil.test/a.png" alt="远程">
      </section>
      <style>.x{color:red}</style></article>`);
    expect(result.html).toContain('class="lo-doc"');
    expect(result.html).toContain('class="lo-section"');
    expect(result.html).toContain('class="lo-card-title"');
    expect(result.html).toContain('class="lo-callout is-key"');
    expect(result.html).toContain('id="sec-1"');
    expect(result.html).toContain('href="#sec-1"');
    expect(result.html).not.toContain('evil');
    expect(result.html).not.toContain('onmouseover');
    expect(result.html).not.toContain('bad id');
    expect(result.html).not.toContain('javascript:');
    expect(result.html).not.toContain('<style');
    expect(result.html).not.toContain('color:red');
    // id on an image is not an anchor target, so it is still dropped.
    expect(result.html).not.toContain('id="pic"');
    expect(DOC_CLASS_NAMES).toContain('lo-callout');
  });

  it('keeps plain non-whitelisted class attributes removed', () => {
    const result = parseReadableHtml('<p class="danger">正文</p>');
    expect(result.html).toBe('<p>正文</p>');
  });
});

describe('Markdown callout alerts', () => {
  it('parses GitHub-style alerts and strips the marker from plain reading blocks', () => {
    const blocks = parseMarkdown('> [!NOTE]\n> 重点内容\n\n> [!WARNING] 易错\n> 不要漏条件\n\n> 普通引用');
    expect(blocks[0]).toMatchObject({ type: 'blockquote', alert: 'note' });
    expect(blocks[1]).toMatchObject({ type: 'blockquote', alert: 'warning' });
    expect(blocks[2]).toMatchObject({ type: 'blockquote' });
    expect('alert' in blocks[2]).toBe(false);
    const plain = markdownToBlocks('> [!TIP]\n> 先看条件');
    expect(plain.map((block) => block.text)).toEqual(['先看条件']);
    expect(plain.map((block) => block.text).join('\n')).not.toContain('[!TIP]');
    const withTitle = markdownToBlocks('> [!IMPORTANT] 核心结论\n> 结论正文');
    expect(withTitle.map((block) => block.text).join(' ')).toContain('核心结论');
    expect(withTitle.map((block) => block.text).join(' ')).not.toContain('[!IMPORTANT]');
  });
});

describe('printable document HTML', () => {
  it('renders Markdown with a cover, callouts, automatic TOC and lo-* print styles', async () => {
    const md = [
      '# 高数讲义',
      '',
      '> [!NOTE]',
      '> 重点提示',
      '',
      '## 第一章 极限',
      '内容一',
      '## 第二章 连续',
      '内容二',
      '## 第三章 导数',
      '内容三',
      '## 第四章 积分',
      '内容四'
    ].join('\n');
    const html = await renderPrintableHtml(md, '', '高数讲义');
    expect(html).toContain('class="lo-cover"');
    expect(html).toContain('高数讲义');
    expect(html).toContain('class="lo-toc"');
    expect(html).toContain('href="#doc-sec-');
    expect(html).toContain('id="doc-sec-');
    expect(html).toContain('class="lo-callout is-note"');
    expect(html).toContain('.lo-callout.is-key');
    expect(html).toContain('.lo-screen-only');
    // The duplicate first H1 is folded into the cover, not printed twice as a body heading.
    expect(html.match(/高数讲义/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).not.toContain('<h1>高数讲义</h1>');
  });

  it('keeps sanitized lo-* classes and anchors when rendering an HTML document to PDF HTML', async () => {
    const doc = `<article class="lo-doc"><header class="lo-cover"><h1 class="lo-cover-title">期末复习</h1></header>
      <nav class="lo-toc"><a href="#sec-1">第一章</a></nav>
      <section class="lo-section" id="sec-1"><h2>第一章</h2>
        <div class="lo-callout is-key evil"><p>重点</p></div>
        <script>window.__pwn = 1</script>
      </section></article>`;
    const html = await renderPrintableHtml('', doc, '期末复习');
    expect(html).toContain('class="lo-doc"');
    expect(html).toContain('class="lo-callout is-key"');
    expect(html).not.toContain('evil');
    expect(html).toContain('href="#sec-1"');
    expect(html).toContain('id="sec-1"');
    expect(html).not.toContain('<script');
    expect(html).toContain('.lo-cover-title');
  });

  it('renders $...$ and $$...$$ inside HTML documents as MathML for PDF output', async () => {
    const doc = `<article class="lo-doc"><section class="lo-section">
      <p>函数 $f(x)=x^2$ 在点 $x_0$ 处连续。</p>
      <p>$$\\frac{a}{b}+c^2$$</p>
      <div class="lo-callout is-definition"><p>定义：$\\lim_{x \\to 0} x = 0$</p></div>
    </section></article>`;
    const html = await renderPrintableHtml('', doc, '数学讲义');
    expect(html).toMatch(/<math display="inline"><mrow><mi[^>]*>f<\/mi>/);
    expect(html).toContain('<mfrac>');
    expect(html).toContain('<msup>');
    expect(html).toContain('<math display="block">');
    expect(html).toContain('class="lo-callout is-definition"');
    // Plain currency-like text without a closing delimiter is left untouched.
    const plain = await renderPrintableHtml('', '<p>价格是 $5，没有闭合。</p>', '价格');
    expect(plain).toContain('价格是 $5，没有闭合。');
    expect(plain).not.toContain('<math');
  });

  it('keeps the semantic callout modifiers in the controlled class whitelist', () => {
    const result = sanitizeReadableHtml('<div class="lo-callout is-definition is-mistake is-extra evil"><p>内容</p></div>');
    expect(result.html).toContain('class="lo-callout is-definition is-mistake is-extra"');
    expect(result.html).not.toContain('evil');
  });
});

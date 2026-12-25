import { describe, expect, it } from 'vitest';
import { polishHtmlAst, protectMathLessThanInHtml } from './document-polish';
import { parseReadableHtml, serializeHtmlNodes } from './html-reader';
import { renderPrintableHtml } from './print-html';

describe('document polish pipeline', () => {
  it('protects math inequalities like 0 < x < 1 from being swallowed by DOMParser', () => {
    const raw = '<article class="lo-doc"><p>当 0 < x < 1 且 a<b 时，函数单调递增。</p></article>';
    expect(protectMathLessThanInHtml(raw)).toContain('0 &lt; x &lt; 1');
    const parsed = parseReadableHtml(raw);
    expect(parsed.text).toContain('0 < x < 1');
    expect(parsed.text).toContain('a<b');
    expect(parsed.text).toContain('函数单调递增');
  });

  it('converts residual inline Markdown in prose while preserving math and code blocks', () => {
    const raw = '<article class="lo-doc"><p>这是 **核心结论** 与 `O(n)`，公式 $a**2 + b$ 不变。</p><pre><code>**raw**</code></pre></article>';
    const polished = polishHtmlAst(parseReadableHtml(raw).nodes);
    const out = serializeHtmlNodes(polished);
    expect(out).toContain('<strong>核心结论</strong>');
    expect(out).toContain('<code>O(n)</code>');
    expect(out).toContain('$a**2 + b$');
    expect(out).toContain('<pre><code>**raw**</code></pre>');
  });

  it('compacts short covers, deduplicates repeated H1, and repairs broken TOC anchors', () => {
    const raw = `<article class="lo-doc">
      <header class="lo-cover"><h1 class="lo-cover-title">泰勒公式速查</h1></header>
      <h1>泰勒公式速查</h1>
      <nav class="lo-toc"><div class="lo-toc-title">目录</div><ol><li><a href="#missing-id">坏锚点</a></li></ol></nav>
      <section class="lo-section"><h2>常见展开</h2><p>正文</p></section>
      <section class="lo-section"><h2>余项估计</h2><p>正文</p></section>
    </article>`;
    const polished = polishHtmlAst(parseReadableHtml(raw).nodes);
    const out = serializeHtmlNodes(polished);
    expect(out).toContain('class="lo-cover is-compact"');
    // Repeated standalone H1 removed, cover title preserved once
    expect(out.match(/泰勒公式速查/g)?.length).toBe(1);
    // TOC rebuilt against real section IDs
    expect(out).not.toContain('#missing-id');
    expect(out).toContain('href="#sec-1"');
    expect(out).toContain('常见展开');
    expect(out).toContain('余项估计');
  });

  it('renders self-contained printable HTML with publication typography, page counters and embedded SVG', async () => {
    const raw = `<article class="lo-doc">
      <header class="lo-cover"><h1 class="lo-cover-title">微积分讲义</h1></header>
      <section class="lo-section" id="s1">
        <h2>导数与切线</h2>
        <p>当 0 < x < 2 时，导数 $f'(x) = 2x$。</p>
        <div class="lo-callout is-key"><p>**核心公式**：切线斜率即导数。</p></div>
        <figure class="lo-figure" data-lo-kind="diagram">
          <pre class="lo-figure-spec">{"version":1,"type":"plot","title":"y=x^2","elements":[{"kind":"curve","expr":"x^2","from":-2,"to":2}]}</pre>
        </figure>
      </section>
    </article>`;
    const html = await renderPrintableHtml('', raw, '微积分讲义');
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('counter(page)');
    expect(html).toContain('<math');
    expect(html).toContain('<svg');
    expect(html).toContain('<strong>核心公式</strong>');
    expect(html).toContain('0 &lt; x &lt; 2');
  });
});

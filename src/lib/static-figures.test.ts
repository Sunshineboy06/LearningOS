import { describe, expect, it } from 'vitest';
import { DIAGRAM_FORMAT_EXAMPLE, SCENE3D_FORMAT_EXAMPLE } from './index';
import { parseReadableHtml, sanitizeReadableHtml } from './html-reader';
import { renderPrintableHtml } from './print-html';

const attr = (json: string) => json.replace(/'/g, '&#39;');

describe('handout static figures', () => {
  it('turns markdown lo-diagram and lo-scene3d fences into static figures beside MathML', async () => {
    const markdown = [
      '# 讲义标题',
      '',
      '正文段落',
      '',
      '$$x^2 + y^2$$',
      '',
      '```lo-diagram',
      DIAGRAM_FORMAT_EXAMPLE,
      '```',
      '',
      '```lo-scene3d',
      SCENE3D_FORMAT_EXAMPLE,
      '```',
      '',
      '正文结尾。'
    ].join('\n');
    const html = await renderPrintableHtml(markdown, '', '讲义标题');
    expect(html).toContain('lo-figure-diagram');
    expect(html).toContain('lo-figure-scene3d');
    expect(html).toContain('<math display="block">');
    expect(html).toContain('正文结尾');
    expect(html).not.toContain('&lt;svg');
    expect(html).not.toContain('"version":1');
    expect(html).toContain('<svg');
    expect(html).toContain('lo-figure-grid is-multi');
    expect(html).not.toContain('<script');
  });

  it('renders sanitized HTML data-lo figures and rejects invalid data without injection', async () => {
    const htmlSource = `<article class="lo-doc">
      <h2>图示</h2>
      <figure class="lo-figure" data-lo-diagram='${attr(DIAGRAM_FORMAT_EXAMPLE)}'></figure>
      <figure class="lo-figure" data-lo-scene3d='${attr(SCENE3D_FORMAT_EXAMPLE)}'></figure>
      <figure class="lo-figure" data-lo-diagram='not-json'></figure>
      <figure class="lo-figure" data-lo-diagram='${attr(JSON.stringify({
        version: 1,
        type: 'plot',
        title: '<script>alert(1)</script>',
        elements: [{ kind: 'point', x: 0, y: 0, label: '<img src=x onerror=alert(1)>' }]
      }))}'></figure>
    </article>`;
    const sanitized = parseReadableHtml(htmlSource);
    expect(JSON.stringify(sanitized.nodes)).toContain('data-lo-diagram');
    const html = await renderPrintableHtml('', htmlSource, '图示');
    expect(html).toContain('lo-figure-diagram');
    expect(html).toContain('lo-figure-scene3d');
    expect(html).toContain('lo-figure-error');
    expect(html).toContain('图形数据无效');
    expect(html).not.toContain('data-lo-diagram');
    expect(html).not.toContain('data-lo-scene3d');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
  });

  it('drops oversized or control-character figure payloads in the HTML sanitizer', () => {
    const huge = 'x'.repeat(24001);
    const result = sanitizeReadableHtml(`<figure class="lo-figure" data-lo-diagram='${huge}' onclick="alert(1)"><figcaption>说明</figcaption></figure>`);
    const serialized = JSON.stringify(result.nodes);
    expect(serialized).toContain('"class":"lo-figure"');
    expect(serialized).not.toContain('data-lo-diagram');
    expect(serialized).not.toContain('onclick');
    const control = sanitizeReadableHtml(`<figure class="lo-figure" data-lo-scene3d='{"a":"\\u0007"}'></figure>`);
    expect(JSON.stringify(control.nodes)).toContain('data-lo-scene3d');
  });
});
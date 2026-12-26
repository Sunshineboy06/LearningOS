import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import HtmlReader, {
  alignHtmlBlocks,
  applyBlockHighlights,
  cachedMathNodes,
  cachedMathSegments
} from './HtmlReader.svelte';
import { htmlToPlainBlocks } from '../../lib/html-reader';
import { DIAGRAM_FORMAT_EXAMPLE, SCENE3D_FORMAT_EXAMPLE } from '../../lib';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function render(source: string, props: Record<string, unknown> = {}) {
  app = mount(HtmlReader, { target: document.body, props: { source, ...props } });
  flushSync();
}

describe('HtmlReader performance helpers', () => {
  it('aligns blocks with normalized lookups, duplicates and the 512-block lookahead window', () => {
    expect(
      alignHtmlBlocks(
        [{ text: 'Heading' }, { text: 'a | b text' }, { text: 'orphan' }],
        [{ text: 'Intro' }, { text: 'Heading' }, { text: 'a b text' }]
      )
    ).toEqual([1, 2, -1]);
    expect(alignHtmlBlocks([{ text: 'one' }, { text: 'two' }], undefined)).toEqual([0, 1]);
    expect(
      alignHtmlBlocks(
        [{ text: 'A' }, { text: 'A' }],
        [{ text: 'A' }, { text: 'B' }, { text: 'A' }]
      )
    ).toEqual([0, 2]);

    const blocks = Array.from({ length: 600 }, (_, index) => ({ text: `block ${index}` }));
    expect(alignHtmlBlocks([{ text: 'block 511' }], blocks)).toEqual([511]);
    expect(alignHtmlBlocks([{ text: 'block 512' }], blocks)).toEqual([-1]);
    expect(alignHtmlBlocks([{ text: 'block 511' }, { text: 'block 0' }], blocks)).toEqual([
      511, -1
    ]);
  });

  it('caches split math segments and parsed MathML nodes for repeated text', () => {
    const first = cachedMathSegments('速度 $v = dx/dt$ 恒定');
    const second = cachedMathSegments('速度 $v = dx/dt$ 恒定');
    expect(second).toBe(first);
    expect(first.map((segment) => segment.type)).toEqual(['text', 'math', 'text']);
    expect(first[1]).toMatchObject({ math: 'v = dx/dt', display: false });
    const other = cachedMathSegments('另一段 $a^2$');
    expect(other.some((segment) => segment.math === 'a^2')).toBe(true);
    expect(other).not.toBe(first);

    const nodesA = cachedMathNodes('\\frac{a}{b}');
    const nodesB = cachedMathNodes('\\frac{a}{b}');
    expect(nodesB).toBe(nodesA);
    expect(nodesA[0]).toMatchObject({ kind: 'mfrac' });
  });

  it('toggles reading/focus classes incrementally when the reading block advances', () => {
    const touched: string[] = [];
    const element = (label: string) =>
      ({
        classList: {
          add: (name: string) => touched.push(`+${label}:${name}`),
          remove: (name: string) => touched.push(`-${label}:${name}`),
          toggle: (name: string, force?: boolean) => {
            touched.push(`${force ? '+' : '-'}${label}:${name}`);
          }
        }
      }) as unknown as HTMLElement;
    const elements = new Map<number, HTMLElement>([
      [0, element('0')],
      [1, element('1')],
      [2, element('2')],
      [3, element('3')]
    ]);

    const initial = applyBlockHighlights(elements, 0, new Set([0, 1]));
    expect(touched).toEqual([
      '+0:is-reading',
      '+0:is-focus',
      '-1:is-reading',
      '+1:is-focus',
      '-2:is-reading',
      '-2:is-focus',
      '-3:is-reading',
      '-3:is-focus'
    ]);

    touched.length = 0;
    applyBlockHighlights(elements, 1, new Set([1, 2]), initial);
    expect(touched).toEqual(['-0:is-reading', '+1:is-reading', '-0:is-focus', '+2:is-focus']);

    touched.length = 0;
    applyBlockHighlights(elements, 1, new Set([1, 2]), {
      reading: 1,
      focus: new Set([1, 2])
    });
    expect(touched).toEqual([]);
  });
});

describe('HtmlReader block indexing and safe rendering', () => {
  it('renders stable data-block-index attributes matching htmlToPlainBlocks', () => {
    const source = `<article>
      <h1 class="evil" onclick="hack()">标题</h1>
      <p>第一段</p>
      <ul><li>项目一</li><li>项目二</li></ul>
      <blockquote><p>引用</p></blockquote>
      <table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>
    </article>`;
    const blocks = htmlToPlainBlocks(source);
    render(source, { blocks });
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-block-index]'));
    const textOf = (node: HTMLElement) =>
      node.tagName === 'TR'
        ? Array.from(node.querySelectorAll('th, td')).map((cell) => cell.textContent?.trim()).join(' | ')
        : node.textContent?.replace(/\s+/g, ' ').trim();
    expect(nodes.map((node) => Number(node.dataset.blockIndex))).toEqual(blocks.map((_, index) => index));
    expect(nodes.map(textOf)).toEqual(blocks.map((block) => block.text));
    expect(nodes.map((node) => node.tagName.toLowerCase())).toEqual(['h1', 'p', 'li', 'li', 'blockquote', 'tr', 'tr']);
    expect(document.querySelector('[data-block-index="0"]')?.hasAttribute('onclick')).toBe(false);
    expect(document.querySelector('[data-block-index="0"]')?.classList.contains('evil')).toBe(false);
    expect(document.querySelector('.html-reader [id]')).toBeNull();
  });

  it('guards against stale or shorter stored blocks without crashing', () => {
    const source = '<article><h2>Alpha</h2><p>Beta text</p><p>Gamma text</p></article>';
    render(source, {
      blocks: [
        { type: 'p', text: 'Intro' },
        { type: 'h2', text: 'Alpha' },
        { type: 'p', text: 'Gamma text' }
      ]
    });
    expect(document.querySelector('h2')?.getAttribute('data-block-index')).toBe('1');
    const paragraphs = Array.from(document.querySelectorAll('p'));
    expect(paragraphs[0].hasAttribute('data-block-index')).toBe(false);
    expect(paragraphs[1].getAttribute('data-block-index')).toBe('2');
    expect(document.querySelector('[data-block-index="3"]')).toBeNull();

    unmount(app!);
    app = null;
    document.body.innerHTML = '';
    render(source, { blocks: [{ type: 'p', text: 'only' }] });
    expect(document.querySelector('[data-block-index]')).toBeNull();
    expect(document.querySelector('h2')?.textContent).toBe('Alpha');
  });

  it('marks reading and focus blocks', () => {
    render('<article><p>One</p><p>Two</p><p>Three</p></article>', {
      blocks: [
        { type: 'p', text: 'One' },
        { type: 'p', text: 'Two' },
        { type: 'p', text: 'Three' }
      ],
      readingBlockIndex: 1,
      focusBlocks: new Set([1, 2])
    });
    expect(document.querySelector('[data-block-index="0"]')?.classList.contains('is-reading')).toBe(false);
    expect(document.querySelector('[data-block-index="0"]')?.classList.contains('is-focus')).toBe(false);
    expect(document.querySelector('[data-block-index="1"]')?.classList.contains('is-reading')).toBe(true);
    expect(document.querySelector('[data-block-index="1"]')?.classList.contains('is-focus')).toBe(true);
    expect(document.querySelector('[data-block-index="2"]')?.classList.contains('is-focus')).toBe(true);
    expect(document.querySelector('[data-block-index="2"]')?.classList.contains('is-reading')).toBe(false);
  });

  it('shows safe placeholders for blocked images and renders data/blob images', () => {
    const origin = window.location.origin;
    const blobSrc = origin && origin !== 'null' ? `blob:${origin}/image-123` : 'blob:null/image-123';
    render(`<article>
      <p>图片段落</p>
      <img src="https://evil.test/x.png" onerror="hack()" alt="远程图" />
      <img src="/local/a.png" alt="本地图" />
      <img src="javascript:alert(1)" alt="脚本图" />
      <img src="blob:https://evil.test/0f1e" alt="跨源图" />
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="内联图" />
      <img src="${blobSrc}" alt="临时图" />
    </article>`);
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('img'));
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      'data:image/png;base64,iVBORw0KGgo=',
      blobSrc
    ]);
    expect(images.every((img) => !img.hasAttribute('onerror'))).toBe(true);
    const placeholders = Array.from(document.querySelectorAll('.remote-image'));
    expect(placeholders).toHaveLength(4);
    expect(placeholders.map((node) => node.textContent)).toEqual([
      expect.stringContaining('远程图'),
      expect.stringContaining('本地图'),
      expect.stringContaining('脚本图'),
      expect.stringContaining('跨源图')
    ]);
    expect(document.body.innerHTML).not.toContain('evil.test');
    expect(document.body.innerHTML).not.toContain('/local/a.png');
    expect(document.body.innerHTML).not.toContain('javascript:');
  });

  it('renders controlled lo-* document classes, merges reading state without losing them, and follows internal anchors', () => {
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      render(`<article class="lo-doc">
        <nav class="lo-toc"><a href="#sec-1">第一章</a></nav>
        <section class="lo-section" id="sec-1">
          <h2 class="lo-card-title">第一章 极限</h2>
          <div class="lo-callout is-key evil"><p>重点内容</p></div>
        </section>
      </article>`, {
        blocks: [
          { type: 'h2', text: '第一章 极限' },
          { type: 'p', text: '重点内容' }
        ],
        readingBlockIndex: 0
      });
      const heading = document.querySelector<HTMLElement>('h2');
      expect(heading?.classList.contains('lo-card-title')).toBe(true);
      expect(heading?.classList.contains('is-reading')).toBe(true);
      const callout = document.querySelector<HTMLElement>('.lo-callout');
      expect(callout?.classList.contains('is-key')).toBe(true);
      expect(callout?.classList.contains('evil')).toBe(false);
      expect(document.querySelector('.lo-toc a')?.getAttribute('href')).toBe('#sec-1');
      const anchor = document.querySelector<HTMLAnchorElement>('.lo-toc a');
      anchor?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[id="sec-1"]')?.classList.contains('lo-anchor-hit')).toBe(true);
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it('renders inline and display math inside HTML text nodes as MathML', () => {
    render(`<article class="lo-doc"><section class="lo-section">
      <p>函数 $f(x)=x^2$ 在 $x_0$ 处连续。</p>
      <p>$$\\frac{a}{b}$$</p>
    </section></article>`, {
      blocks: [
        { type: 'p', text: '函数 f(x)=x^2 在 x_0 处连续。' },
        { type: 'p', text: 'a/b' }
      ]
    });
    const inline = document.querySelector('math[display="inline"]');
    expect(inline).not.toBeNull();
    expect(inline?.querySelector('msup')).not.toBeNull();
    expect(inline?.querySelector('mi')?.textContent).toBe('f');
    const block = document.querySelector('.md-math-block math[display="block"]');
    expect(block).not.toBeNull();
    expect(block?.querySelector('mfrac')).not.toBeNull();
    expect(document.querySelector('.html-reader')?.textContent).toContain('函数');
    // Formulas are rendered, not echoed as raw TeX delimiters.
    expect(document.querySelector('.html-reader')?.textContent).not.toContain('$f(x)');
    expect(document.querySelector('.html-reader')?.textContent).not.toContain('$$');
  });

  it('renders controlled lo-figure static figures as local data-URI images without raw HTML injection', () => {
    const attr = (json: string) => json.replace(/'/g, '&#39;');
    render(`<article class="lo-doc">
      <p>图前说明</p>
      <figure class="lo-figure" data-lo-diagram='${attr(DIAGRAM_FORMAT_EXAMPLE)}'></figure>
      <figure class="lo-figure" data-lo-scene3d='${attr(SCENE3D_FORMAT_EXAMPLE)}'></figure>
      <figure class="lo-figure" data-lo-diagram='not-json'></figure>
    </article>`);
    const figures = Array.from(document.querySelectorAll('.lo-figure'));
    expect(figures).toHaveLength(2);
    expect(figures[0].getAttribute('data-lo-static-figure')).toBe('diagram');
    expect(figures[1].getAttribute('data-lo-static-figure')).toBe('scene3d');
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('.lo-figure img'));
    expect(images.length).toBeGreaterThanOrEqual(5);
    expect(images.every((img) => img.getAttribute('src')?.startsWith('data:image/svg+xml;charset=utf-8,'))).toBe(true);
    expect(document.body.textContent).toContain('图前说明');
    expect(document.body.textContent).toContain('抛物面与平面围成的区域');
    expect(document.body.textContent).toContain('极坐标面积元');
    expect(document.querySelector('.lo-figure-error')?.textContent).toContain('图形数据无效');
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('[onclick]')).toBeNull();
  });
});
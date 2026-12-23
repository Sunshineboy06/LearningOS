import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import HtmlReader from './HtmlReader.svelte';
import { htmlToPlainBlocks } from '../../lib/html-reader';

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
});
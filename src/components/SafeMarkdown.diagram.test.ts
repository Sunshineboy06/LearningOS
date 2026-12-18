import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { DIAGRAM_FORMAT_EXAMPLE, DIAGRAM_MAX_CHARS, parseDiagramSpec } from '../lib';
import SafeMarkdown from './SafeMarkdown.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function render(source: string, opts: { diagrams?: boolean; streaming?: boolean } = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(SafeMarkdown, {
    target: document.body,
    props: { source, diagrams: opts.diagrams ?? true, streaming: opts.streaming ?? false }
  });
  flushSync();
}

const wait = async (check: () => void) => {
  const deadline = Date.now() + 2000;
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
      flushSync();
    }
  }
};

describe('SafeMarkdown diagrams (G1/G3/G4)', () => {
  it('renders a valid versioned diagram locally with params, steps, labels and zoom', async () => {
    render(`前文解释。\n\n\`\`\`lo-diagram\n${DIAGRAM_FORMAT_EXAMPLE}\n\`\`\`\n\n后文继续解释。`);
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.body.textContent).toContain('前文解释');
    expect(document.body.textContent).toContain('后文继续解释');
    expect(document.querySelector('.diagram-svg')).not.toBeNull();
    expect(document.body.textContent).toContain('极坐标面积元');
    expect(document.body.textContent).toContain('半径 r = 1.5');

    const slider = document.querySelector<HTMLInputElement>('.diagram-param input[type="range"]')!;
    expect(slider).not.toBeNull();
    slider.value = '3';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(document.body.textContent).toContain('半径 r = 3');

    // Steps change labels and hidden-annotation state.
    const next = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '下一步');
    expect(next).toBeTruthy();
    next!.click();
    flushSync();
    expect(document.body.textContent).toContain('第 2/2 步');
    expect(document.body.textContent).toContain('半径加倍');
    const hide = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '隐藏标注');
    expect(hide).toBeTruthy();
    hide!.click();
    flushSync();
    expect(document.body.textContent).toContain('揭晓标注');
    expect(document.body.textContent).toContain('？');

    // Zoom overlay opens and closes without replacing the reading content.
    const zoom = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '放大');
    zoom!.click();
    flushSync();
    expect(document.querySelector('.diagram-zoom-layer')).not.toBeNull();
    const close = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-zoom-layer .diagram-btn')).find((b) => b.textContent?.trim() === '关闭');
    close!.click();
    flushSync();
    expect(document.querySelector('.diagram-zoom-layer')).toBeNull();
  });

  it('shows a placeholder while a diagram fence is still streaming, then draws once complete', async () => {
    render('解释\n```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":0,"y":0}]', { streaming: true });
    expect(document.body.textContent).toContain('正在绘制图形…');
    expect(document.querySelector('.md-diagram-source')).toBeNull();
    render(`解释\n\`\`\`lo-diagram\n${JSON.stringify({ version: 1, type: 'plot', title: '完成后', elements: [{ kind: 'point', x: 0, y: 0, label: '原点' }] })}\n\`\`\``, { streaming: true });
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.body.textContent).toContain('完成后');
    expect(document.body.textContent).toContain('原点');
  });

  it('falls back to an explanation and expandable source for truncated, invalid, unknown-version and unsafe data', async () => {
    render('其他回答 **保留** 与 $x^2$\n```lo-diagram\n{"version":1,"type":"plot","elements":[');
    expect(document.body.textContent).toContain('其他回答');
    expect(document.body.textContent).toContain('这张图暂时无法显示');
    expect(document.querySelector('.md-diagram-source')).not.toBeNull();
    expect(document.querySelector('pre')?.textContent).toContain('"version":1');
    expect(document.body.textContent).toContain('保留');

    render('正文\n```lo-diagram\n' + JSON.stringify({ version: 9, type: 'plot', elements: [] }) + '\n```');
    expect(document.body.textContent).toContain('不支持的图形版本');
    expect(document.body.textContent).toContain('查看绘图源码');

    render('正文\n```lo-diagram\n' + JSON.stringify({
      version: 1,
      type: 'plot',
      elements: [{ kind: 'label', x: 0, y: 0, text: '<img src="https://evil.example/x.png" onerror="alert(1)">', href: 'https://evil.example' }]
    }) + '\n```');
    expect(document.body.textContent).toContain('不允许的属性 href');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('.diagram-svg')).toBeNull();

    render('正文\n```lo-diagram\n' + JSON.stringify({
      version: 1,
      type: 'plot',
      elements: [{ kind: 'label', x: 0, y: 0, text: '<script>alert(1)</script>' }]
    }) + '\n```');
    // Text is rendered as an escaped SVG text node; no script element is ever created.
    expect(document.querySelector('script')).toBeNull();
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.querySelector('.diagram-svg')?.textContent).toContain('<script>alert(1)</script>');

    render('正文\n```lo-diagram\n' + 'x'.repeat(DIAGRAM_MAX_CHARS + 10) + '\n```');
    expect(document.body.textContent).toContain('超过大小限制');

    // Ordinary code blocks remain readable and copyable.
    render('正文\n```ts\nconst x = 1;\n```');
    expect(document.body.textContent).toContain('const x = 1;');
    expect(document.querySelector('.md-code-copy')).not.toBeNull();

    // Imported/ordinary content without the teaching flag keeps its original code-block behavior.
    render(`正文\n\`\`\`lo-diagram\n${DIAGRAM_FORMAT_EXAMPLE}\n\`\`\``, { diagrams: false });
    expect(document.body.textContent).toContain('lo-diagram');
    expect(document.querySelector('.diagram-block')).toBeNull();
  });

  it('rejects invalid diagram specs through the shared parser', () => {
    expect(parseDiagramSpec(DIAGRAM_FORMAT_EXAMPLE).ok).toBe(true);
    expect(parseDiagramSpec(JSON.stringify({ version: 1, type: 'plot', elements: [{ kind: 'node', id: 'a', label: 'x' }] })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ version: 1, type: 'graph', elements: [{ kind: 'node', id: 'a' }] })).ok).toBe(true);
  });
});

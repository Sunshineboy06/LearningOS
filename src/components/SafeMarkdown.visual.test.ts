import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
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

describe('SafeMarkdown lo-visual interactive widgets', () => {
  it('renders a sandboxed iframe with design system for valid lo-visual blocks', () => {
    const md = `讲解驻波：

\`\`\`lo-visual
<!-- title: 一端固定一端自由的驻波 -->
<!-- caption: 切换谐波查看波节与波腹 -->
<div class="stage"><svg viewBox="0 0 500 200"><path d="M 20 100 Q 250 20 480 100" stroke="var(--accent)" fill="none" stroke-width="3"/></svg></div>
<div class="controls"><div class="seg"><button class="active">n=1</button><button>n=3</button></div></div>
\`\`\``;
    render(md);
    const iframe = document.body.querySelector('iframe.lo-visual-frame') as HTMLIFrameElement | null;
    expect(iframe).toBeTruthy();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    const srcdoc = iframe?.getAttribute('srcdoc') ?? '';
    expect(srcdoc).toContain("default-src 'none'");
    expect(srcdoc).toContain('window.LO');
    expect(document.body.textContent).toContain('一端固定一端自由的驻波');
    expect(document.body.textContent).toContain('切换谐波查看波节与波腹');
  });

  it('shows a streaming placeholder while the lo-visual fence is unclosed', () => {
    const md = '正在画：\n```lo-visual\n<svg viewBox="0 0 100 100">';
    render(md, { streaming: true });
    expect(document.body.textContent).toContain('正在绘制交互图解');
    expect(document.body.querySelector('iframe')).toBeNull();
  });

  it('blocks external URLs and renders a safe fallback with source viewer', () => {
    const md = '```lo-visual\n<svg><image href="https://evil.test/x.png"/></svg>\n```';
    render(md);
    expect(document.body.querySelector('iframe')).toBeNull();
    expect(document.body.textContent).toContain('不允许引用外部链接');
  });
});

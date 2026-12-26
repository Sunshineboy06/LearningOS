import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import StreamingMarkdown from './StreamingMarkdown.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function render(source: string, opts: { compact?: boolean; diagrams?: boolean } = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(StreamingMarkdown, {
    target: document.body,
    props: { source, compact: false, diagrams: true, ...opts }
  });
  flushSync();
}

describe('StreamingMarkdown', () => {
  it('isolates each settled block and the growing tail in their own renderer', () => {
    render('第一段。\n\n第二段。\n\n第三段正在写');
    const roots = Array.from(document.querySelectorAll('.safe-md'));
    expect(roots).toHaveLength(3);
    expect(roots.map((root) => root.textContent?.trim())).toEqual(['第一段。', '第二段。', '第三段正在写']);
    expect(document.querySelectorAll('.safe-md.is-chunk')).toHaveLength(3);
  });

  it('streams an unclosed ordinary code fence as plain preformatted code', () => {
    render('说明\n\n```ts\nconst a = 1;\nconst b = ');
    const code = document.querySelector('.streaming-code');
    expect(code).not.toBeNull();
    expect(code?.textContent).toContain('ts');
    expect(code?.querySelector('pre')?.textContent).toBe('const a = 1;\nconst b = ');
    expect(document.querySelector('.md-code-copy')).toBeNull();
    expect(document.querySelectorAll('.safe-md')).toHaveLength(1);
  });

  it('keeps diagram fences on the SafeMarkdown placeholder path', () => {
    render('说明\n\n```lo-diagram\n{ partial');
    expect(document.querySelector('.streaming-code')).toBeNull();
    expect(document.body.textContent).toContain('正在绘制图形');
  });

  it('streams an unclosed display math block as raw text until it closes', () => {
    render('结论\n\n$$\nx=1');
    const pending = document.querySelector('.streaming-math');
    expect(pending?.textContent).toContain('x=1');
    expect(document.querySelector('math')).toBeNull();

    render('结论\n\n$$\nx=1\n$$\n\n');
    expect(document.querySelector('.streaming-math')).toBeNull();
    expect(document.querySelector('math')).not.toBeNull();
  });

  it('renders a closed code fence through Markdown once its block settles', () => {
    render('前文\n\n```ts\nconst a = 1;\n```\n\n后续正在写');
    expect(document.querySelector('.streaming-code')).toBeNull();
    expect(document.querySelector('.md-code-copy')).not.toBeNull();
    expect(document.body.textContent).toContain('const a = 1;');
  });
});

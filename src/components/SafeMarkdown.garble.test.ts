import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SafeMarkdown from './SafeMarkdown.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function render(source: string, strict = false) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(SafeMarkdown, { target: document.body, props: { source, strict } });
  flushSync();
}

describe('SafeMarkdown garbled-text handling', () => {
  it('repairs mojibake before parsing and shows a notice', () => {
    render('# \u00ce\u00c4\u00b5\u00b5\u00b1\u00ea\u00cc\u00e2\n\n- \u00e8\u00b5\u0084\u00e6\u0096\u0099\u00e5\u00af\u00bc\u00e5\u0085\u00a5');
    const text = document.body.textContent ?? '';
    expect(text).toContain('文档标题');
    expect(text).toContain('资料导入');
    expect(text).toContain('已自动修复');
    expect(document.querySelector('.md-garble-note')).not.toBeNull();
  });

  it('hides unrepairable garbled Markdown in strict mode until the reader chooses to show it', () => {
    render('# 高数期末\n\n第一章 \uFFFD\uFFFD 乱码内容', true);
    expect(document.querySelector('.md-garble-block')).not.toBeNull();
    expect(document.body.textContent).toContain('已暂停显示');
    expect(document.body.textContent).not.toContain('乱码内容');

    const button = document.querySelector<HTMLButtonElement>('.md-garble-btn');
    expect(button).not.toBeNull();
    button!.click();
    flushSync();
    expect(document.body.textContent).toContain('乱码内容');
  });

  it('keeps normal Markdown unchanged without a notice', () => {
    render('## 考点\n\n- 极限的定义\n- 公式 $\\lim_{x\\to a} f(x)=L$');
    expect(document.body.textContent).toContain('极限的定义');
    expect(document.querySelector('.md-garble-note')).toBeNull();
    expect(document.querySelector('.md-garble-block')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { BROWSER_EVAL_SCRIPTS, runBrowserCapability } from './browser';

describe('Ice browser page capabilities', () => {
  it('reads visible text and tags interactive elements with refs', () => {
    document.body.innerHTML = `
      <h1>线性代数</h1>
      <p>点击下面的按钮继续学习。</p>
      <a href="https://example.com/next">下一章</a>
      <button>开始练习</button>
      <input type="text" placeholder="搜索课程" value="矩阵" />
      <input type="password" value="secret" />
      <select><option value="a">选项一</option><option value="b">选项二</option></select>
    `;
    const raw = eval(BROWSER_EVAL_SCRIPTS.READ_SCRIPT) as string;
    const data = JSON.parse(raw) as {
      text: string;
      elements: Array<{ ref: string; tag: string; label?: string; value?: string; type?: string; options?: unknown[] }>;
    };
    expect(data.text).toContain('线性代数');
    expect(data.elements.length).toBeGreaterThanOrEqual(5);
    expect(data.elements[0]).toMatchObject({ ref: 'e1', tag: 'a', label: '下一章' });
    const input = data.elements.find((el) => el.tag === 'input' && el.type === 'text');
    expect(input).toMatchObject({ label: '搜索课程', value: '矩阵' });
    const password = data.elements.find((el) => el.type === 'password');
    expect(password?.value).toBeUndefined();
    expect(document.querySelector('[data-ice-ref="e1"]')?.textContent).toBe('下一章');
  });

  it('clicks a tagged element and reports its label', () => {
    document.body.innerHTML = '<button id="go">开始练习</button>';
    eval(BROWSER_EVAL_SCRIPTS.READ_SCRIPT);
    let clicked = false;
    document.getElementById('go')!.addEventListener('click', () => { clicked = true; });
    const result = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.clickScript('e1')) as string) as { ok: boolean; tag: string; label: string };
    expect(result).toMatchObject({ ok: true, tag: 'button', label: '开始练习' });
    expect(clicked).toBe(true);
    const missing = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.clickScript('e99')) as string) as { ok: boolean; error: string };
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('元素已失效');
  });

  it('fills inputs, selects options and never reports password values', () => {
    document.body.innerHTML = `
      <input id="title" type="text" />
      <textarea id="note"></textarea>
      <select id="level"><option value="a">选项一</option><option value="b">选项二</option></select>
      <input id="upload" type="file" />
    `;
    eval(BROWSER_EVAL_SCRIPTS.READ_SCRIPT);
    const input = document.getElementById('title') as HTMLInputElement;
    const textarea = document.getElementById('note') as HTMLTextAreaElement;
    const select = document.getElementById('level') as HTMLSelectElement;
    eval(BROWSER_EVAL_SCRIPTS.fillScript('e1', '新标题'));
    expect(input.value).toBe('新标题');
    eval(BROWSER_EVAL_SCRIPTS.fillScript('e2', '多行内容'));
    expect(textarea.value).toBe('多行内容');
    const selected = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.fillScript('e3', '选项二')) as string) as { ok: boolean; value: string };
    expect(selected).toMatchObject({ ok: true, value: 'b' });
    expect(select.value).toBe('b');
    const file = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.fillScript('e4', 'C:\\secret.txt')) as string) as { ok: boolean; error: string };
    expect(file.ok).toBe(false);
    expect(file.error).toContain('文件上传框');
  });

  it('finds text and scrolls the page', () => {
    document.body.innerHTML = '<p>极限的定义是 ε-δ 语言，极限思想贯穿微积分。</p>';
    const found = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.findScript('极限')) as string) as { ok: boolean; count: number; matches: string[] };
    expect(found.ok).toBe(true);
    expect(found.count).toBe(2);
    expect(found.matches[0]).toContain('极限的定义');
    const scrolled = JSON.parse(eval(BROWSER_EVAL_SCRIPTS.scrollScript('bottom')) as string) as { ok: boolean; scrollY: number };
    expect(scrolled.ok).toBe(true);
  });

  it('rejects invalid refs and unsupported actions', async () => {
    expect(await runBrowserCapability('browser.click', { ref: 'body' })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.fill', { ref: '', text: 'x' })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.navigate', { action: 'download' })).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await runBrowserCapability('browser.read', {})).toMatchObject({ ok: false, code: 'not_supported' });
    expect(await runBrowserCapability('browser.unknown', {})).toMatchObject({ ok: false, code: 'not_supported' });
  });
});

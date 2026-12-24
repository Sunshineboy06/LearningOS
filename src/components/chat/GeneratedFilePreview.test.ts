import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import '../../lib/study-fixture';
import * as lib from '../../lib';
import { db } from '../../lib/db';
import GeneratedFilePreview from './GeneratedFilePreview.svelte';

let app: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  delete (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker;
  vi.restoreAllMocks();
});

async function mountPreview(path: string) {
  app = mount(GeneratedFilePreview, { target: document.body, props: { path, onClose: () => {} } });
  flushSync();
}

describe('GeneratedFilePreview', () => {
  it('previews markdown rendered without raw markers and saves it to the library', async () => {
    await lib.writeIceWorkspaceFile('总结/讲义.md', '# 第一章\n\n**重点**：极限定义\n\n| A | B |\n|---|---|\n| 1 | 2 |');
    await mountPreview('总结/讲义.md');
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();
    const paper = document.querySelector('.preview-paper');
    expect(paper).toBeTruthy();
    expect(paper?.textContent).toContain('第一章');
    expect(paper?.textContent).not.toContain('**');
    expect(paper?.textContent).not.toContain('##');
    expect(paper?.querySelector('table')).toBeTruthy();
    const save = Array.from(document.querySelectorAll<HTMLButtonElement>('.preview-btn')).find((b) => b.textContent?.includes('保存到资料库'));
    expect(save).toBeTruthy();
    save!.click();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const articles = await db.articleSummaries.toArray();
    expect(articles.map((a) => ({ title: a.title, kind: a.kind }))).toContainEqual({ title: '讲义.md', kind: 'markdown' });
  });

  it('previews HTML safely and renders plain text with line numbers', async () => {
    await lib.writeIceWorkspaceFile('pages/demo.html', '<article><h1>网页标题</h1><script>window.__pwn=1</script><table><tr><td>单元格</td></tr></table></article>');
    await mountPreview('pages/demo.html');
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();
    const reader = document.querySelector('.preview-paper .html-reader');
    expect(reader?.textContent).toContain('网页标题');
    expect(reader?.querySelector('table')).toBeTruthy();
    expect(reader?.querySelector('script')).toBeNull();
    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    await lib.writeIceWorkspaceFile('note.txt', '第一行\n第二行');
    await mountPreview('note.txt');
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();
    const lines = document.querySelectorAll('.preview-code .code-line');
    expect(lines).toHaveLength(2);
    expect(lines[0]?.textContent).toContain('第一行');
  });

  it('shows where the workspace file lives and saves a copy through the native save dialog', async () => {
    await lib.writeIceWorkspaceFile('输出/报告.html', '<article><h1>报告标题</h1></article>');
    const written: Blob[] = [];
    (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker = vi.fn(
      async (options: { suggestedName?: string }) => ({
        name: options.suggestedName,
        createWritable: async () => ({
          write: async (blob: Blob) => { written.push(blob); },
          close: async () => {}
        })
      })
    );
    await mountPreview('输出/报告.html');
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();

    const origin = document.querySelector('[data-preview-origin]');
    expect(origin?.textContent).toContain('Ice 工作区');
    expect(origin?.textContent).toContain('输出/报告.html');

    const save = Array.from(document.querySelectorAll<HTMLButtonElement>('.preview-btn'))
      .find((button) => button.textContent?.includes('保存到本地'));
    expect(save).toBeTruthy();
    save!.click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();

    expect(written).toHaveLength(1);
    expect(document.querySelector('.preview-notice')?.textContent).toContain('已保存到本地');
  });

  it('previews generated HTML documents with built-in layout classes and Markdown callouts', async () => {
    await lib.writeIceWorkspaceFile('docs/讲义.html', `<article class="lo-doc">
      <header class="lo-cover"><h1 class="lo-cover-title">极限讲义</h1></header>
      <nav class="lo-toc"><a href="#sec-1">第一章</a></nav>
      <section class="lo-section" id="sec-1"><h2>第一章</h2>
        <div class="lo-callout is-key"><p>重点：夹逼准则</p></div>
      </section>
    </article>`);
    await mountPreview('docs/讲义.html');
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();
    const doc = document.querySelector('.preview-paper .html-reader');
    expect(doc?.querySelector('.lo-doc')).toBeTruthy();
    expect(doc?.querySelector('.lo-cover-title')?.textContent).toContain('极限讲义');
    expect(doc?.querySelector('.lo-callout.is-key')?.textContent).toContain('夹逼准则');
    expect(doc?.querySelector('.lo-toc a')?.getAttribute('href')).toBe('#sec-1');
    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    await lib.writeIceWorkspaceFile('docs/要点.md', '# 要点\n\n> [!WARNING]\n> 注意边界条件\n\n> 普通引用');
    await mountPreview('docs/要点.md');
    await new Promise((resolve) => setTimeout(resolve, 30));
    flushSync();
    const callout = document.querySelector('.preview-paper .md-callout.is-warning');
    expect(callout?.textContent).toContain('注意');
    expect(callout?.textContent).toContain('注意边界条件');
    expect(callout?.textContent).not.toContain('[!WARNING]');
  });
});

import { afterEach, describe, expect, it } from 'vitest';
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
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceToolStep } from '../../lib';
import ArtifactReview from './ArtifactReview.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function mountReview(props: Record<string, unknown>) {
  app = mount(ArtifactReview, {
    target: document.body,
    props: { request: '', reply: '', ...props }
  });
  flushSync();
}

function findButton(label: string, root: ParentNode = document): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
    (button) => button.textContent?.replace(/\s+/g, ' ').trim() === label
  );
}

const writeStep: IceToolStep = {
  id: 'w1',
  name: 'files.write',
  title: '写入文件',
  status: 'done',
  args: { path: '高数/讲义.md', content: '# 第一章 极限\n1. 求极限\n2. 求连续\n\n参考答案\n1. 0' },
  result: { ok: true, data: { path: '高数/讲义.md', mode: 'create', totalChars: 44 } }
};

const pdfStep: IceToolStep = {
  id: 'p1',
  name: 'files.export_pdf',
  title: '导出 PDF',
  status: 'done',
  result: {
    ok: true,
    data: { path: '高数/讲义.pdf', title: '高数讲义', size: 2048, articleId: 'art-1', url: '#/read/art-1' }
  }
};

describe('ArtifactReview', () => {
  it('shows a compact acceptance summary with missing hints, file entry, flash hint and continue button', () => {
    const continued: string[] = [];
    const opened: string[] = [];
    mountReview({
      request: '生成一份讲义，共2章，出4道题，附参考答案',
      reply: '已完成讲义。',
      steps: [writeStep, pdfStep],
      model: 'gemini-2.5-flash',
      onOpenFile: (path: string) => opened.push(path),
      onContinue: (prompt: string) => continued.push(prompt)
    });

    const card = document.querySelector<HTMLElement>('[data-artifact-review]')!;
    expect(card).not.toBeNull();
    expect(card.textContent).toContain('产出验收');
    expect(card.textContent).toContain('章');
    expect(card.textContent).toContain('题');
    expect(card.textContent).toContain('含答案/解析');
    expect(card.querySelector('[data-artifact-missing]')?.textContent).toContain('缺');
    expect(card.querySelector('[data-artifact-flash]')?.textContent).toContain('长资料建议切换到更强的模型');

    const pdfLink = card.querySelector<HTMLAnchorElement>('a[href="#/read/art-1"]');
    expect(pdfLink?.textContent).toContain('PDF');
    expect(pdfLink?.textContent).toContain('高数讲义');

    const fileButton = findButton('文件 · 高数/讲义.md', card);
    expect(fileButton).toBeTruthy();
    fileButton!.click();
    expect(opened).toEqual(['高数/讲义.md']);

    const continueButton = findButton('继续补全', card)!;
    expect(continueButton).toBeTruthy();
    expect(continueButton.disabled).toBe(false);
    continueButton.click();
    expect(continued).toHaveLength(1);
    expect(continued[0]).toContain('补齐');
    expect(continued[0]).toContain('覆盖清单');
    expect(continued[0]).toContain('已有文件');
    expect(continued[0]).toContain('答案');
    expect(continued[0]).toContain('缺');
  });

  it('shows clickable generated file chips for an ordinary question without acceptance or continue controls', () => {
    const opened: string[] = [];
    mountReview({
      request: '帮我看看这个作业应该怎么做',
      reply: '先读数据，再建模，最后写实验报告。\n\n我已经帮你生成了文件。',
      steps: [writeStep, pdfStep],
      onOpenFile: (path: string) => opened.push(path)
    });

    const card = document.querySelector<HTMLElement>('[data-artifact-review]')!;
    expect(card).not.toBeNull();
    expect(card.hasAttribute('data-generated-files')).toBe(true);
    expect(card.textContent).toContain('已生成文件');
    expect(card.textContent).not.toContain('产出验收');
    expect(card.querySelector('[data-artifact-continue]')).toBeNull();
    expect(card.querySelector('[data-artifact-summary]')).toBeNull();

    const fileButton = findButton('文件 · 高数/讲义.md', card);
    expect(fileButton).toBeTruthy();
    fileButton!.click();
    expect(opened).toEqual(['高数/讲义.md']);
  });

  it('renders nothing for an ordinary reply and disables continue while streaming', () => {
    mountReview({ request: '这两个概念有什么区别？', reply: '它们不一样。', onContinue: () => {} });
    expect(document.querySelector('[data-artifact-review]')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    mountReview({
      request: '生成一份完整讲义',
      reply: '# 第一章 极限\n内容',
      busy: true,
      onContinue: () => {}
    });
    const button = findButton('继续补全')!;
    expect(button).toBeTruthy();
    expect(button.disabled).toBe(true);
  });

  it('suppresses acceptance card on failed replies while preserving chips for already generated files', () => {
    mountReview({
      request: '给我生成第四次课程测试讲义，一个小时速通版',
      reply: 'PDF 生成失败',
      failed: true,
      onContinue: () => {}
    });
    expect(document.querySelector('[data-artifact-review]')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    mountReview({
      request: '给我生成第四次课程测试讲义，一个小时速通版',
      reply: 'PDF 生成失败',
      steps: [writeStep],
      failed: true,
      onContinue: () => {}
    });
    const card = document.querySelector<HTMLElement>('[data-artifact-review]')!;
    expect(card).not.toBeNull();
    expect(card.textContent).toContain('已生成文件');
    expect(card.textContent).not.toContain('产出验收');
    expect(card.querySelector('[data-artifact-continue]')).toBeNull();
  });
});
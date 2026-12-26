import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import IceAuthorizationCard from './IceAuthorizationCard.svelte';
import type { IceAuthorizationDecision, IceAuthorizationRequest } from './types';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function mountCard(
  request: IceAuthorizationRequest,
  onDecision: (decision: IceAuthorizationDecision) => void = vi.fn(),
  extra: Record<string, unknown> = {}
) {
  app = mount(IceAuthorizationCard, { target: document.body, props: { request, onDecision, ...extra } });
  flushSync();
  return document.querySelector<HTMLElement>('.ice-auth-card')!;
}

function button(card: HTMLElement, label: string): HTMLButtonElement {
  return Array.from(card.querySelectorAll<HTMLButtonElement>('button')).find(
    (item) => item.textContent?.trim() === label
  )!;
}

describe('IceAuthorizationCard', () => {
  it('presents a file creation request as a friendly summary with deduped preview and scope choices', () => {
    const decisions: IceAuthorizationDecision[] = [];
    const card = mountCard({
      capability: 'files.request_permission',
      title: '确认文件操作',
      params: {
        operation: 'create',
        path: '高数笔记-极限.md',
        purpose: '整理复习提纲',
        preview: '第一行\n第二行',
        content: '第一行\n第二行',
        diff: '新增文件',
        scope: 'session'
      }
    }, (decision) => decisions.push(decision));

    expect(card.querySelector('#ice-auth-title')?.textContent).toBe('要创建文件：高数笔记-极限.md');
    expect(card.textContent).toContain('确认文件操作');
    expect(card.textContent).toContain('创建文件');
    expect(card.querySelector('[data-auth-key="path"]')?.textContent).toContain('高数笔记-极限.md');
    expect(card.querySelector('[data-auth-key="purpose"]')?.textContent).toContain('整理复习提纲');
    expect(card.querySelectorAll('[data-auth-key="preview"]')).toHaveLength(1);
    expect(card.querySelectorAll('[data-auth-key="content"]')).toHaveLength(0);
    expect(card.querySelector('[data-auth-key="diff"]')?.textContent).toContain('新增文件');
    expect(card.textContent).not.toContain('files.request_permission');
    expect(card.textContent).toContain('允许本次会话');
    expect(card.textContent).toContain('Esc');
    expect(button(card, '允许本次会话').classList.contains('is-primary')).toBe(true);
    expect(button(card, '允许本次').classList.contains('is-secondary')).toBe(true);

    button(card, '允许本次').click();
    expect(decisions).toEqual([{ approved: true, scope: 'once' }]);
  });

  it('collapses long previews to the first lines and expands on demand', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `第 ${i + 1} 行`);
    const card = mountCard({
      capability: 'files.request_permission',
      title: '确认写入工作区文件',
      params: { operation: 'overwrite', path: '讲义.md', preview: lines.join('\n') }
    });
    const body = card.querySelector('.auth-preview-body')!;
    expect(body.textContent).toContain('第 8 行');
    expect(body.textContent).not.toContain('第 9 行');
    expect(card.querySelector('.auth-preview-foot')?.textContent).toContain('共 30 行');

    const toggle = card.querySelector<HTMLButtonElement>('.auth-preview-toggle')!;
    expect(toggle.textContent).toContain('展开全部');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    flushSync();
    expect(card.querySelector('.auth-preview-body')?.textContent).toContain('第 30 行');
    expect(card.querySelector('.auth-preview-toggle')?.textContent).toContain('收起');
    expect(card.querySelector('.auth-preview-toggle')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('marks deletion as dangerous and keeps session, once and Esc decisions intact', () => {
    const decisions: IceAuthorizationDecision[] = [];
    const request: IceAuthorizationRequest = {
      capability: 'files.delete',
      title: '确认删除文件',
      params: { path: '旧版讲义.pdf', preview: '旧内容' }
    };
    const card = mountCard(request, (decision) => decisions.push(decision));
    expect(card.querySelector('#ice-auth-title')?.textContent).toBe('要删除文件：旧版讲义.pdf');
    expect(card.classList.contains('is-danger')).toBe(true);
    expect(card.querySelector('.auth-impact')?.textContent).toContain('删除后');
    button(card, '允许本次会话').click();
    expect(decisions.at(-1)).toEqual({ approved: true, scope: 'session' });

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    const escCard = mountCard(request, (decision) => decisions.push(decision));
    escCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(decisions.at(-1)).toEqual({ approved: false, message: '已拒绝' });
  });

  it('explains dependency installation with package, purpose, scope and command', () => {
    const card = mountCard({
      capability: 'deps.install',
      title: '确认安装依赖',
      params: {
        manager: 'npm',
        package: 'katex',
        purpose: '渲染数学公式',
        scope: '仅安装到 Ice 独立依赖目录，不修改系统环境',
        command: 'npm install --ignore-scripts --no-audit --no-fund katex'
      }
    });
    expect(card.querySelector('#ice-auth-title')?.textContent).toBe('要安装依赖：katex');
    expect(card.querySelector('[data-auth-key="manager"]')?.textContent).toContain('npm');
    expect(card.querySelector('[data-auth-key="package"]')?.textContent).toContain('katex');
    expect(card.querySelector('[data-auth-key="purpose"]')?.textContent).toContain('渲染数学公式');
    expect(card.querySelector('[data-auth-key="scope"]')?.textContent).toContain('Ice 独立依赖目录');
    const command = card.querySelector('[data-auth-key="command"] pre');
    expect(command?.textContent).toContain('npm install');
    expect(command?.classList.contains('is-mono')).toBe(true);
  });

  it('asks for a document format with a highlighted recommendation and returns the chosen format', () => {
    const decisions: IceAuthorizationDecision[] = [];
    const request: IceAuthorizationRequest = {
      capability: 'document.format',
      title: '选择生成格式',
      stepLabel: '选择生成格式',
      params: {
        kind: 'document-format',
        skill: '讲义 / 学习资料',
        recommended: 'pdf',
        reason: '你提到需要打印，PDF 版式固定，适合提交或打印。'
      }
    };
    const card = mountCard(request, (decision) => decisions.push(decision));

    expect(card.querySelector('#ice-auth-title')?.textContent).toContain('选择生成格式');
    expect(card.textContent).toContain('讲义 / 学习资料');
    expect(card.textContent).toContain('你提到需要打印');
    expect(card.textContent).not.toContain('document.format');
    const options = Array.from(card.querySelectorAll<HTMLButtonElement>('[data-format-choice]'));
    expect(options.map((item) => item.dataset.formatChoice)).toEqual(['html', 'markdown', 'pdf']);
    const recommended = card.querySelector<HTMLButtonElement>('[data-format-choice="pdf"]')!;
    expect(recommended.dataset.recommended).toBe('true');
    expect(recommended.textContent).toContain('推荐');
    expect(card.querySelector('[data-format-choice="html"]')?.textContent).not.toContain('推荐');

    card.querySelector<HTMLButtonElement>('[data-format-choice="markdown"]')!.click();
    expect(decisions).toEqual([{ approved: true, scope: 'once', choice: 'markdown' }]);

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    const second = mountCard(request, (decision) => decisions.push(decision));
    second.querySelector<HTMLButtonElement>('[data-format-choice="pdf"]')!.click();
    expect(decisions.at(-1)).toEqual({ approved: true, scope: 'once', choice: 'pdf' });

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    const third = mountCard(request, (decision) => decisions.push(decision));
    button(third, '取消').click();
    expect(decisions.at(-1)).toEqual({ approved: false, message: '已拒绝' });
  });
});

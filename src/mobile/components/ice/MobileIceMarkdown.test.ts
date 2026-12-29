import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MobileIceMarkdown from './MobileIceMarkdown.svelte';
import MobileIceDrawerContent from './MobileIceDrawerContent.svelte';

vi.mock('../../../lib', async () => {
  const markdown = await vi.importActual<typeof import('../../../lib/markdown')>('../../../lib/markdown');
  const garble = await vi.importActual<typeof import('../../../lib/text-garble')>('../../../lib/text-garble');
  return {
    parseMarkdown: markdown.parseMarkdown,
    repairGarbledText: garble.repairGarbledText
  };
});

let app: ReturnType<typeof mount> | null = null;

function render(source: string, streaming = false) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(MobileIceMarkdown, {
    target: document.body,
    props: { source, streaming }
  });
  flushSync();
}

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('MobileIceMarkdown 排版', () => {
  it('把 Ice 回复的标题、加粗、列表与行内公式渲染为结构化排版', () => {
    render('## 核心公式\n\n**牛顿第二定律**：$\\vec{F}=m\\vec{a}$\n\n- 第一项\n- 第二项');

    expect(document.querySelector('.ice-md-h2')?.textContent).toContain('核心公式');
    expect(document.querySelector('strong')?.textContent).toContain('牛顿第二定律');
    expect(document.querySelectorAll('.ice-md-li')).toHaveLength(2);

    const inlineMath = document.querySelector('.ice-md-math-inline math[display="inline"]');
    expect(inlineMath).not.toBeNull();
    expect(inlineMath?.querySelectorAll('mover').length).toBe(2);
    expect(inlineMath?.querySelectorAll('mi').length).toBeGreaterThanOrEqual(3);

    const text = document.body.textContent ?? '';
    expect(text).not.toContain('**');
    expect(text).not.toContain('\\vec');
  });

  it('块级数学物理公式使用可横向滚动的公式卡，并渲染分式、矢量、常数、积分与根号', () => {
    render(
      '$$\n\\frac{1}{2}mv^2 + \\vec{p}\\cdot\\vec{v} = \\hbar\\omega, \\quad ' +
        '\\left(\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\\right)\n$$'
    );

    const block = document.querySelector('.ice-md-math-block');
    expect(block).not.toBeNull();
    expect(block?.getAttribute('title')).toContain('\\frac{1}{2}mv^2');
    const math = block?.querySelector('math[display="block"]');
    expect(math).not.toBeNull();
    expect(math?.querySelectorAll('mfrac').length).toBe(2);
    expect(math?.querySelectorAll('mover').length).toBe(2);
    expect(math?.querySelectorAll('msqrt').length).toBe(1);
    expect(math?.querySelectorAll('mo.mo-large').length).toBeGreaterThanOrEqual(1);
    expect(math?.textContent).toContain('ℏ');
    expect(math?.textContent).toContain('∫');
    expect(document.body.textContent).not.toContain('\\frac');
  });

  it('分段函数与矩阵环境按表格与伸缩括号排版', () => {
    render(
      '$$\n\\begin{cases} x > 0 & a \\\\ x \\le 0 & b \\end{cases}\n$$\n\n' +
        '$$\n\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}\n$$'
    );

    const blocks = document.querySelectorAll('.ice-md-math-block');
    expect(blocks).toHaveLength(2);
    expect(blocks[0].querySelectorAll('mtable mtr')).toHaveLength(2);
    expect(blocks[0].querySelectorAll('mtd')).toHaveLength(4);
    expect(blocks[0].querySelector('mo[fence="true"]')?.textContent).toBe('{');
    expect(blocks[1].querySelector('mo[fence="true"]')?.textContent).toBe('(');
  });

  it('流式输出时未闭合公式先显示占位，闭合后切换为正式公式并保留光标', () => {
    render('正在推导：\n\n$$\nF=ma', true);
    const pending = document.querySelector('.ice-md-pending-math');
    expect(pending?.textContent).toContain('正在排版公式');
    expect(pending?.textContent).toContain('F=ma');
    expect(document.querySelector('math')).toBeNull();

    render('正在推导：\n\n$$\nF=ma\n$$\n', true);
    expect(document.querySelector('.ice-md-pending-math')).toBeNull();
    expect(document.querySelector('.ice-md-math-block math')).not.toBeNull();
    expect(document.querySelector('.ice-md-caret')).not.toBeNull();
  });

  it('流式代码块先以轻量卡片展示，闭合后才出现复制操作', () => {
    render('示例\n\n```ts\nconst a = 1;\nconst b = ', true);
    const pending = document.querySelector('.ice-md-pending-code');
    expect(pending).not.toBeNull();
    expect(pending?.textContent).toContain('ts');
    expect(pending?.textContent).toContain('生成中');
    expect(document.querySelector('.ice-md-code-copy')).toBeNull();

    render('示例\n\n```ts\nconst a = 1;\n```\n', true);
    expect(document.querySelector('.ice-md-pending-code')).toBeNull();
    expect(document.querySelector('.ice-md-code-copy')).not.toBeNull();
  });

  it('代码、表格与任务列表均安全声明式渲染，不产生可执行 HTML', () => {
    render(
      '| 物理量 | 符号 |\n| --- | --- |\n| 速度 | $v$ |\n\n' +
        '- [x] 已推导\n- [ ] 待验证\n\n' +
        '`npm test`\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))\n\n<img src=x onerror=alert(1)>'
    );

    expect(document.querySelectorAll('.ice-md-table tbody tr')).toHaveLength(1);
    expect(document.querySelector('.ice-md-table td math')).not.toBeNull();
    expect(document.querySelectorAll('.ice-md-task-box.is-checked')).toHaveLength(1);
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('a[href^="javascript:" i]')).toBeNull();
    expect(document.body.textContent).toContain('<script>alert(1)</script>');
  });
});

describe('MobileIceDrawerContent 回复排版接入', () => {
  it('Ice 助手回复走 Markdown 与公式排版，用户提问保持纯文本气泡', () => {
    document.body.innerHTML = '';
    app = mount(MobileIceDrawerContent as never, {
      target: document.body,
      props: {
        messages: [
          { id: 'u1', role: 'user', content: '求导公式是什么？' },
          {
            id: 'a1',
            role: 'assistant',
            content: '## 导数定义\n\n$f\'(x)=\\lim_{h\\to 0}\\frac{f(x+h)-f(x)}{h}$\n\n- 第一步'
          }
        ]
      }
    });
    flushSync();

    const assistant = document.querySelector('.chat-row.is-assistant .bubble');
    expect(assistant?.querySelector('.ice-markdown')).not.toBeNull();
    expect(assistant?.querySelector('h2')?.textContent).toContain('导数定义');
    expect(assistant?.querySelector('math mfrac')).not.toBeNull();
    expect(assistant?.querySelectorAll('li')).toHaveLength(1);

    const user = document.querySelector('.chat-row.is-user .bubble-text');
    expect(user?.textContent).toBe('求导公式是什么？');
  });
});

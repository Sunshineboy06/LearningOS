import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceToolStep, StudyToolEvent } from '../../../lib';
import IceStepTrail from './IceStepTrail.svelte';
import IceToolSteps from './IceToolSteps.svelte';
import IceCopyButton from './IceCopyButton.svelte';
import {
  formatIceDuration,
  iceDetailText,
  iceShortText,
  iceStepActivity,
  iceStepArgsText,
  iceStepCounts,
  iceStepResultText,
  iceStepStatusLabel,
  iceStepSummary,
  mergeIceStep,
  settleIceSteps
} from './iceSteps';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function step(overrides: Partial<IceToolStep> = {}): IceToolStep {
  return {
    id: 'step-1',
    name: 'notes.create',
    title: '创建学习笔记',
    status: 'running',
    ...overrides
  };
}

function mountInto(component: unknown, props: Record<string, unknown>) {
  app = mount(component as never, { target: document.body, props });
  flushSync();
}

describe('ice step helpers', () => {
  it('merges steps by id, keeps order and settles unfinished steps', () => {
    const a = step({ id: 'a', name: 'nav.open_lesson', title: '打开课堂' });
    const b = step({ id: 'b', name: 'notes.create', title: '创建学习笔记' });
    let list = mergeIceStep([], a);
    list = mergeIceStep(list, b);
    list = mergeIceStep(list, { ...a, status: 'done', durationMs: 120 });
    expect(list.map((item) => item.id)).toEqual(['a', 'b']);
    expect(list[0].status).toBe('done');
    expect(list[0].durationMs).toBe(120);

    const settled = settleIceSteps(list, 'cancelled', '已停止，未完成的操作不会保存。');
    expect(settled[0].status).toBe('done');
    expect(settled[1].status).toBe('cancelled');
    expect(settled[1].result?.ok).toBe(false);
    expect(iceStepCounts(settled)).toEqual({ total: 2, running: 0, done: 1, error: 0, cancelled: 1 });
  });

  it('never presents a failed step as a successful result', () => {
    const ok = step({
      status: 'done',
      result: { ok: true, data: { title: '笔记' }, summary: '已保存笔记' }
    });
    const fail = step({
      id: 'f',
      status: 'error',
      result: { ok: false, code: 'invalid_input', message: '缺少标题', recoverable: true, suggestions: [] }
    });
    expect(iceStepSummary(ok)).toBe('已保存笔记');
    expect(iceStepSummary(fail)).toBe('缺少标题');
    expect(iceStepSummary(ok)).not.toContain('未完成');
    expect(iceStepSummary(step({ status: 'running' }))).toBe('执行中…');
    expect(iceStepStatusLabel('error')).toBe('未完成');
    expect(iceStepStatusLabel('cancelled')).toBe('已取消');
    expect(iceStepStatusLabel('done')).toBe('已完成');
    expect(iceShortText('\u0001  标题\n换行 ', 40)).toBe('标题 换行');
    expect(formatIceDuration(240)).toBe('240 ms');
    expect(formatIceDuration(1500)).toBe('1.5 s');
    expect(formatIceDuration(undefined)).toBe('');
    expect(iceStepActivity(step({ name: 'files.patch', args: { path: '讲义.html' }, progress: { label: '正在修改 讲义.html · 25659 字' } }))).toBe('正在修改 讲义.html · 25659 字');
    expect(iceStepActivity(step({ name: 'files.read_many', progress: { label: '正在读取 a', current: 2, total: 5 } }))).toBe('正在读取 a · 2/5');
  });
});

describe('IceStepTrail', () => {
  it('shows immediate thinking feedback before the first tool step arrives', () => {
    mountInto(IceStepTrail, { steps: [], running: true });
    const details = document.querySelector<HTMLDetailsElement>('[data-ice-step-trail]')!;
    expect(details).not.toBeNull();
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('正在思考');
  });

  it('collapses into a compact row and expands while a step is running', () => {
    const running = [
      step({ id: 'a', name: 'nav.open_lesson', title: '打开课堂', status: 'running' }),
      step({
        id: 'b',
        name: 'notes.create',
        title: '创建学习笔记',
        status: 'done',
        durationMs: 230,
        result: { ok: true, data: {}, summary: '已保存笔记' }
      })
    ];
    mountInto(IceStepTrail, { steps: running, running: true });
    const details = document.querySelector<HTMLDetailsElement>('[data-ice-step-trail]')!;
    expect(details).not.toBeNull();
    expect(details.open).toBe(true);
    expect(details.getAttribute('data-running')).toBe('true');
    expect(details.textContent).toContain('正在调用能力');
    expect(details.textContent).toContain('已完成 1/2 步');
    expect(details.querySelectorAll('.ice-step-row')).toHaveLength(2);
    expect(details.querySelector('.step-spin')).not.toBeNull();
    expect(details.querySelector('[data-motion="animated-list"]')).not.toBeNull();
    expect(details.querySelector('[data-motion="animated-list"]')?.getAttribute('role')).toBe('list');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    mountInto(IceStepTrail, { steps: [running[1]], running: false });
    const done = document.querySelector<HTMLDetailsElement>('[data-ice-step-trail]')!;
    expect(done.open).toBe(false);
    expect(done.textContent).toContain('已完成 1 步');
    expect(done.textContent).toContain('工具耗时 230 ms');
    expect(done.textContent).not.toContain('正在调用能力');
  });

  it('shows failed reasons and stays expanded for problem turns', () => {
    const steps = [
      step({
        id: 'x',
        name: 'review.create_flashcard',
        title: '制作闪卡',
        status: 'error',
        result: { ok: false, code: 'invalid_input', message: '卡片正面不能为空', recoverable: true, suggestions: [] }
      })
    ];
    mountInto(IceStepTrail, { steps, running: false });
    const details = document.querySelector<HTMLDetailsElement>('[data-ice-step-trail]')!;
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('1 步未完成');
    expect(details.querySelector('.ice-step-row.is-error .step-status')?.textContent).toBe('未完成');
    expect(details.querySelector('.ice-step-row.is-error .step-detail')?.textContent).toContain('卡片正面不能为空');
  });

  it('keeps the running summary stable and only surfaces steps that actually last', () => {
    vi.useFakeTimers();
    try {
      const label = '正在修改 数学分析III_第四次课程测试_讲义.html · 25659 字';
      const long = step({
        id: 'p',
        name: 'files.patch',
        title: '局部修改工作区文本文件（可用 oldText/newText、edits 批量替换，或 startLine/endLine 原子替换行范围，避免整篇重发）',
        status: 'running',
        args: { path: '数学分析III_第四次课程测试_讲义.html' },
        progress: { label }
      });
      mountInto(IceStepTrail, { steps: [long], running: true });
      const summary = () => document.querySelector('.step-summary-text')?.textContent ?? '';
      expect(summary()).toBe('正在调用能力 · 已完成 0/1 步');
      expect(document.querySelector('.process-now')).toBeNull();
      expect(document.querySelector('.step-summary-icon .step-spin')).not.toBeNull();
      vi.advanceTimersByTime(260);
      flushSync();
      expect(summary()).toBe(`正在调用能力 · 已完成 0/1 步 · ${label}`);
      expect(summary().split('正在修改').length - 1).toBe(1);
      expect(document.querySelector('.process-now-text')?.textContent).toBe(label);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the spinner while running even when an earlier step failed', () => {
    mountInto(IceStepTrail, {
      steps: [
        step({
          id: 'f',
          name: 'files.read',
          status: 'error',
          result: { ok: false, code: 'not_found', message: '工作区中没有这个文件', recoverable: true, suggestions: [] }
        }),
        step({ id: 'r', name: 'files.read', status: 'running' })
      ],
      running: true
    });
    const icon = document.querySelector('.step-summary-icon')!;
    expect(icon.querySelector('.step-spin')).not.toBeNull();
    expect(icon.textContent?.trim()).toBe('');
    expect(document.querySelector('.step-summary-text')?.textContent).toBe('正在调用能力 · 已完成 0/2 步');
  });

  it('expands thinking and detailed tool arguments/results from the process button', () => {
    const detailed = step({
      id: 'n1',
      name: 'notes.create',
      title: '创建学习笔记',
      status: 'done',
      args: { spaceId: 'math-3', title: '第四次测试讲义', markdown: '正文' },
      result: { ok: true, data: { id: 'note-1', title: '第四次测试讲义' }, summary: '已保存笔记' }
    });
    expect(iceStepArgsText(detailed)).toContain('第四次测试讲义');
    expect(iceStepResultText(detailed)).toContain('note-1');
    expect(iceDetailText('第一行\n第二行')).toBe('第一行\n第二行');
    expect(iceStepArgsText(step({ args: {} }))).toBe('');

    mountInto(IceStepTrail, { steps: [detailed], reasoning: '先读第四次测试，再整理讲义。', running: false });
    const details = document.querySelector<HTMLDetailsElement>('[data-ice-step-trail]')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('.step-summary-action')?.textContent).toBe('查看思考与工具详情');
    expect(details.querySelector('[data-motion="animated-list"]')).not.toBeNull();

    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    flushSync();
    expect(details.querySelector('.step-summary-action')?.textContent).toBe('收起详情');
    expect(details.querySelector('[data-process-section="reasoning"]')?.textContent).toContain('先读第四次测试');
    expect(details.querySelector('.step-block')?.textContent).toContain('调用参数');
    expect(details.textContent).toContain('note-1');
    expect(details.querySelector('.process-reasoning')?.textContent).toContain('先读第四次测试');
  });

  it('keeps raw JSON arguments and results folded by default even while running or on error (D-05)', () => {
    const runningStep = step({
      id: 'r1',
      name: 'files.read',
      title: '读取文件',
      status: 'running',
      args: { path: '讲义.md' }
    });
    const errorStep = step({
      id: 'e1',
      name: 'notes.create',
      title: '创建笔记',
      status: 'error',
      args: { title: '极限' },
      result: { ok: false, code: 'invalid_input', message: '缺少课程信息', recoverable: true, suggestions: [] }
    });
    mountInto(IceStepTrail, { steps: [runningStep, errorStep], running: true });
    const rawDetails = Array.from(document.querySelectorAll<HTMLDetailsElement>('.step-raw'));
    expect(rawDetails).toHaveLength(2);
    for (const raw of rawDetails) {
      expect(raw.open).toBe(false);
    }
    expect(document.querySelector('.ice-step-row.is-error .step-detail')?.textContent).toContain('缺少课程信息');
  });
});

describe('IceToolSteps', () => {
  it('wraps the study tool trail in a collapsible summary and stays compact when finished', () => {
    const running: StudyToolEvent[] = [
      { callId: 'c1', tool: 'search', state: 'running' },
      { callId: 'c2', tool: 'save_note', state: 'running' }
    ];
    mountInto(IceToolSteps, { events: running, running: true });
    const details = document.querySelector<HTMLDetailsElement>('[data-ice-tool-steps]')!;
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('正在检索课程资料…');
    expect(details.querySelectorAll('.tool-row')).toHaveLength(2);
    expect(details.querySelector('.tool-trail')).not.toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    const done: StudyToolEvent[] = [
      {
        callId: 'c3',
        tool: 'save_note',
        state: 'done',
        result: { kind: 'note', id: 'note-1', label: '极限定义' }
      }
    ];
    mountInto(IceToolSteps, { events: done, running: false });
    const collapsed = document.querySelector<HTMLDetailsElement>('[data-ice-tool-steps]')!;
    expect(collapsed.open).toBe(false);
    expect(collapsed.textContent).toContain('已完成 1 个工具步骤');
    expect(collapsed.querySelector('.tool-trail')?.textContent).toContain('极限定义');
  });

  it('opens for failed tool events and keeps existing failure copy', () => {
    const events: StudyToolEvent[] = [
      {
        callId: 'c4',
        tool: 'make_card',
        state: 'failed',
        message: '卡片正面不能为空'
      }
    ];
    mountInto(IceToolSteps, { events, running: false });
    const details = document.querySelector<HTMLDetailsElement>('[data-ice-tool-steps]')!;
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('未完成');
    expect(details.querySelector('.tool-row.is-failed .tool-state')?.textContent).toBe('未完成');
    expect(details.querySelector('.tool-trail')?.textContent).toContain('卡片正面不能为空');
  });
});

describe('IceCopyButton', () => {
  it('copies the answer text and reports success', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    mountInto(IceCopyButton, { text: '要复制的回答', label: '复制回答' });
    const button = document.querySelector<HTMLButtonElement>('.ice-copy-btn')!;
    expect(button.getAttribute('aria-label')).toBe('复制回答');
    expect(button.textContent).toContain('复制');
    button.click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(writeText).toHaveBeenCalledWith('要复制的回答');
    expect(button.textContent).toContain('已复制');
    expect(button.getAttribute('aria-label')).toContain('已复制');
    expect(button.getAttribute('aria-label')).toContain('复制回答');
  });
});

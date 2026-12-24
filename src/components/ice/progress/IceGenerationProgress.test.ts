import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';

vi.mock('../../../lib', () => ({
  DIAGRAM_FENCE: 'lo-diagram',
  parseDiagramSpec: () => null,
  parseMarkdown: (source: string) =>
    source.trim() ? [{ type: 'paragraph', children: [{ type: 'text', text: source }] }] : [],
  repairGarbledText: (text: string) => ({
    garbled: false,
    text,
    repaired: false,
    remaining: false,
    reasons: []
  }),
  classifyMaterial: () => 'course-material'
}));

import IceGenerationProgress from './IceGenerationProgress.svelte';
import {
  ICE_GENERATION_PHASES,
  ICE_PROGRESS_COPY,
  iceGenerationPhaseLabel,
  liveGenerationPhase,
  type IceProgressIndicatorProps
} from './iceProgress';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function mountProgress(props: Record<string, unknown>, target: string | null = null) {
  const host = document.createElement('div');
  if (target) host.id = target;
  document.body.appendChild(host);
  app = mount(IceGenerationProgress, { target: host, props });
  flushSync();
  return document.querySelector<HTMLElement>('[data-ice-progress]')!;
}

describe('Ice progress helpers', () => {
  it('derives honest phases from live runtime signals without percentages', () => {
    expect(liveGenerationPhase({ sending: true })).toBe('thinking');
    expect(liveGenerationPhase({ sending: true, hasRunningStep: true })).toBe('tool');
    expect(liveGenerationPhase({ sending: true, hasSteps: true })).toBe('organizing');
    expect(liveGenerationPhase({ sending: true, streaming: true })).toBe('streaming');
    expect(liveGenerationPhase({ sending: true, streaming: true, hasRunningStep: true })).toBe('tool');
    expect(liveGenerationPhase({ sending: true, done: true })).toBe('done');
    expect(liveGenerationPhase({ sending: true, error: true })).toBe('error');
    expect(liveGenerationPhase({ sending: true, cancelled: true })).toBe('cancelled');
    expect(liveGenerationPhase({ sending: false })).toBe('idle');
    expect(liveGenerationPhase({ sending: true, taskStatus: '正在检索资料' })).toBe('tool');
  });

  it('has Simplified Chinese stage copy for every phase and no numeric percentage', () => {
    expect(new Set(ICE_GENERATION_PHASES).size).toBe(8);
    for (const phase of ICE_GENERATION_PHASES) {
      expect(iceGenerationPhaseLabel(phase)).toBe(ICE_PROGRESS_COPY[phase].label);
      expect(ICE_PROGRESS_COPY[phase].label).not.toMatch(/\d+\s*%/);
    }
  });
});

describe('IceGenerationProgress component', () => {
  it('supports a replacement indicator snippet without changing stage semantics', () => {
    const indicator = createRawSnippet((ctx: () => IceProgressIndicatorProps) => ({
      render: () => `<span data-custom-indicator="${ctx().phase}:${ctx().active}"></span>`
    }));
    const el = mountProgress({ phase: 'tool', indicator });
    expect(el.getAttribute('data-phase')).toBe('tool');
    expect(el.querySelector('[data-custom-indicator]')?.getAttribute('data-custom-indicator')).toBe('tool:true');
    expect(el.querySelector('.progress-pulse')).toBeNull();
    expect(el.textContent).toContain('正在调用工具 / 查阅资料');
  });

  it('shows the thinking stage with TextShimmer and skeleton placeholder', () => {
    const el = mountProgress({ phase: 'thinking' });
    expect(el.getAttribute('data-phase')).toBe('thinking');
    expect(el.textContent).toContain('正在理解你的问题');
    expect(el.textContent).not.toMatch(/\d+\s*%/);
    expect(el.querySelector('[data-motion="text-shimmer"]')).not.toBeNull();
    expect(el.querySelector('[data-motion="text-shimmer"]')?.getAttribute('role')).toBe('status');
    expect(el.querySelectorAll('.ice-progress-skeleton .line')).toHaveLength(3);
    expect(el.querySelector('.ice-progress-track')).not.toBeNull();
  });

  it('shows tool/organizing hints and hides the skeleton once streaming text arrives', () => {
    let el = mountProgress({ phase: 'tool', hint: '正在执行第 2 步' });
    expect(el.textContent).toContain('正在调用工具 / 查阅资料');
    expect(el.textContent).toContain('正在执行第 2 步');
    expect(el.querySelector('.ice-progress-skeleton')).not.toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    el = mountProgress({ phase: 'organizing' });
    expect(el.textContent).toContain('正在整理回答');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    el = mountProgress({ phase: 'streaming', streamingText: '第一段流式回答' });
    expect(el.classList.contains('is-streaming')).toBe(true);
    expect(el.textContent).toContain('正在输出');
    expect(el.querySelector('.ice-progress-stream')?.textContent).toContain('第一段流式回答');
    expect(el.querySelector('.ice-progress-skeleton')).toBeNull();
    expect(el.querySelector('[data-motion="text-shimmer"]')).not.toBeNull();
  });

  it('renders done, cancelled and error states with retry only on real failure', () => {
    let el = mountProgress({ phase: 'done', message: '回答已生成' });
    expect(el.getAttribute('data-phase')).toBe('done');
    expect(el.getAttribute('role')).toBe('status');
    expect(el.textContent).toContain('已完成');
    expect(el.textContent).toContain('回答已生成');
    expect(el.querySelector('.ice-progress-skeleton')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    el = mountProgress({ phase: 'cancelled', message: '已停止生成' });
    expect(el.getAttribute('data-phase')).toBe('cancelled');
    expect(el.textContent).toContain('已停止');
    expect(el.textContent).toContain('已停止生成');
    expect(el.querySelector('.ice-progress-retry')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    const onRetry = vi.fn();
    el = mountProgress({ phase: 'error', message: '模型请求超时', retryable: true, onRetry });
    expect(el.getAttribute('data-phase')).toBe('error');
    expect(el.getAttribute('role')).toBe('alert');
    expect(el.textContent).toContain('生成失败');
    expect(el.textContent).toContain('模型请求超时');
    expect(el.textContent).not.toContain('已完成');
    const retry = el.querySelector<HTMLButtonElement>('.ice-progress-retry')!;
    expect(retry.textContent).toContain('重试');
    retry.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows a retry hint when retryable without a handler, and accepts custom titles', () => {
    const el = mountProgress({ phase: 'error', retryable: true });
    expect(el.textContent).toContain('可以重试');
    expect(el.querySelector('.ice-progress-retry')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    const custom = mountProgress({ phase: 'thinking', title: '正在生成考点梳理', compact: true });
    expect(custom.textContent).toContain('正在生成考点梳理');
    expect(custom.classList.contains('is-compact')).toBe(true);
  });

  it('keeps one live region for the stage label and keeps streaming text outside it', () => {
    const liveSelector = '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]';
    const liveNodesOf = (root: HTMLElement) => [
      ...(root.matches(liveSelector) ? [root] : []),
      ...Array.from(root.querySelectorAll(liveSelector))
    ];
    let el = mountProgress({ phase: 'tool', hint: '正在执行第 2 步' });
    expect(el.getAttribute('role')).toBe('group');
    expect(el.getAttribute('aria-live')).toBeNull();
    const liveNodes = liveNodesOf(el);
    expect(liveNodes).toHaveLength(1);
    const stageLive = liveNodes[0];
    expect(stageLive.getAttribute('data-motion')).toBe('text-shimmer');
    expect(stageLive.getAttribute('role')).toBe('status');
    expect(stageLive.getAttribute('aria-live')).toBe('polite');
    expect(stageLive.getAttribute('aria-label')).toContain('正在调用工具 / 查阅资料');
    expect(stageLive.getAttribute('aria-label')).toContain('正在执行第 2 步');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    el = mountProgress({ phase: 'streaming', streamingText: '第一段流式回答' });
    expect(liveNodesOf(el)).toHaveLength(1);
    expect(liveNodesOf(el)[0]?.getAttribute('data-motion')).toBe('text-shimmer');
    const stream = el.querySelector<HTMLElement>('.ice-progress-stream')!;
    expect(stream.textContent).toContain('第一段流式回答');
    expect(stream.getAttribute('aria-busy')).toBe('true');
    expect(stream.getAttribute('aria-live')).toBeNull();
    expect(stream.closest(liveSelector)).toBeNull();
  });

  it('uses a single assertive alert for errors and a focusable retry button', () => {
    const liveSelector = '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]';
    const liveNodesOf = (root: HTMLElement) => [
      ...(root.matches(liveSelector) ? [root] : []),
      ...Array.from(root.querySelectorAll(liveSelector))
    ];
    const onRetry = vi.fn();
    const el = mountProgress({
      phase: 'error',
      message: '模型请求超时',
      streamingText: '不应进入 live region 的部分输出',
      onRetry
    });
    expect(el.getAttribute('role')).toBe('alert');
    expect(el.getAttribute('aria-live')).toBe('assertive');
    expect(el.getAttribute('aria-atomic')).toBe('true');
    expect(liveNodesOf(el)).toHaveLength(1);
    expect(liveNodesOf(el)[0]).toBe(el);
    expect(el.textContent).toContain('生成失败');
    expect(el.textContent).toContain('模型请求超时');
    // Streaming content is not rendered inside a terminal live alert.
    expect(el.querySelector('.ice-progress-stream')).toBeNull();
    const retry = el.querySelector<HTMLButtonElement>('.ice-progress-retry')!;
    expect(retry.getAttribute('type')).toBe('button');
    expect(retry.tabIndex).toBe(0);
    retry.focus();
    expect(document.activeElement).toBe(retry);
    retry.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps terminal done and cancelled states as a single polite status region', () => {
    const liveSelector = '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]';
    const liveNodesOf = (root: HTMLElement) => [
      ...(root.matches(liveSelector) ? [root] : []),
      ...Array.from(root.querySelectorAll(liveSelector))
    ];
    let el = mountProgress({ phase: 'cancelled', message: '已停止生成' });
    expect(el.getAttribute('role')).toBe('status');
    expect(el.getAttribute('aria-live')).toBe('polite');
    expect(liveNodesOf(el)).toHaveLength(1);
    expect(el.textContent).toContain('已停止');
    expect(el.querySelector('[data-motion="text-shimmer"]')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    el = mountProgress({ phase: 'done', message: '回答已生成' });
    expect(el.getAttribute('role')).toBe('status');
    expect(liveNodesOf(el)).toHaveLength(1);
    expect(el.querySelector('[data-motion="text-shimmer"]')).toBeNull();
  });

  it('respects prefers-reduced-motion in CSS and TextShimmer', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/ice/progress/IceGenerationProgress.svelte'),
      'utf8'
    );
    expect(source).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(source).toMatch(/animation:\s*none\s*!important/);

    const original = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false
      })
    });
    try {
      const el = mountProgress({ phase: 'thinking' });
      expect(el.querySelector('[data-motion="text-shimmer"]')?.getAttribute('data-reduced')).toBe('true');
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: original });
    }
  });
});

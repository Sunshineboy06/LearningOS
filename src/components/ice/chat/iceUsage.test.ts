import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { AgentTurnMetricsSummary } from '../../../lib';
import IceUsageLine from './IceUsageLine.svelte';
import IceSessionUsage from './IceSessionUsage.svelte';
import { deriveIceUsage, formatTokenCount, formatUsageSeconds, summarizeIceConversation } from './iceUsage';

let app: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

const metrics: AgentTurnMetricsSummary = {
  firstOutputMs: 500,
  totalMs: 2500,
  modelCalls: 1,
  toolCalls: 0,
  succeededTools: 0,
  failedTools: 0,
  cancelledTools: 0,
  contextTokens: 20_000,
  contextWindow: 128_000,
  usage: { known: true, promptTokens: 12_000, completionTokens: 1000, totalTokens: 13_000 }
};

describe('Ice usage helpers', () => {
  it('formats token counts and durations compactly', () => {
    expect(formatTokenCount(undefined)).toBe('—');
    expect(formatTokenCount(940)).toBe('940');
    expect(formatTokenCount(1234)).toBe('1.2k');
    expect(formatTokenCount(128_000)).toBe('128k');
    expect(formatTokenCount(1_048_576)).toBe('1.05M');
    expect(formatUsageSeconds(420)).toBe('420 ms');
    expect(formatUsageSeconds(2500)).toBe('2.50 s');
  });

  it('derives context percentage, token totals and output speed', () => {
    const view = deriveIceUsage(metrics);
    expect(view.percent).toBe(15.6);
    expect(view.tokenText).toBe('Token 入 12.0k · 出 1.0k · 共 13.0k');
    expect(view.speedText).toBe('500 tok/s');
    expect(view.latencyText).toBe('首字 500 ms');
    expect(view.totalText).toBe('总耗时 2.50 s');
    expect(view.title).toContain('本轮上下文估计约 20000 tokens');
  });

  it('measures output speed only over model generation time, not user approval waiting', () => {
    const view = deriveIceUsage({ ...metrics, firstOutputMs: 10, totalMs: 9000, generationMs: 2000 });
    expect(view.speedText).toBe('500 tok/s');
    expect(view.totalText).toBe('总耗时 9.00 s');
    expect(view.modelText).toBe('模型 2.00 s');
    expect(view.toolText).toBe('工具 7.00 s');
    expect(view.breakdownText).toBe('模型 2.00 s · 工具 7.00 s');
    expect(view.title).toContain('模型耗时 2.00 s');
    expect(view.title).toContain('工具耗时 7.00 s');
  });

  it('splits model and tool time when generationMs is present', () => {
    const view = deriveIceUsage({ ...metrics, totalMs: 9000, generationMs: 7000 });
    expect(view.totalText).toBe('总耗时 9.00 s');
    expect(view.modelText).toBe('模型 7.00 s');
    expect(view.toolText).toBe('工具 2.00 s');
    expect(view.breakdownText).toBe('模型 7.00 s · 工具 2.00 s');
    expect(view.title).toContain('模型耗时 7.00 s');
    expect(view.title).toContain('工具耗时 2.00 s');
  });

  it('omits the breakdown without a valid generationMs', () => {
    for (const candidate of [
      metrics,
      { ...metrics, totalMs: 9000, generationMs: 9500 },
      { ...metrics, totalMs: 9000, generationMs: -1 },
      { ...metrics, totalMs: 9000, generationMs: Number.NaN }
    ]) {
      const view = deriveIceUsage(candidate);
      expect(view.modelText).toBe('');
      expect(view.toolText).toBe('');
      expect(view.breakdownText).toBe('');
      expect(view.totalText).toBe(`总耗时 ${formatUsageSeconds(candidate.totalMs)}`);
      expect(view.title).not.toContain('模型耗时');
      expect(view.title).not.toContain('工具耗时');
    }
  });

  it('keeps unknown provider usage honest while still showing estimated context', () => {
    const view = deriveIceUsage({ ...metrics, usage: { known: false } });
    expect(view.tokenText).toBe('Token 用量未返回');
    expect(view.speedText).toBe('');
    expect(view.contextTokens).toBe(20_000);
  });

  it('renders context usage, tokens and speed in the panel usage line', () => {
    app = mount(IceUsageLine, { target: document.body, props: { metrics } });
    flushSync();
    const details = document.querySelector<HTMLDetailsElement>('[data-usage-details]')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toContain('用量');
    details.open = true;
    flushSync();
    const text = document.querySelector('[data-ice-usage]')?.textContent ?? '';
    expect(text).toContain('上下文');
    expect(text).toContain('约 20.0k / 128k · 15.6%');
    expect(text).toContain('Token 入 12.0k · 出 1.0k · 共 13.0k');
    expect(text).toContain('输出速率 500 tok/s');
    expect(text).toContain('首字 500 ms');
  });

  it('summarizes whole-conversation context, total token consumption and latest speed', () => {
    const second: AgentTurnMetricsSummary = {
      ...metrics,
      firstOutputMs: 200,
      totalMs: 4200,
      generationMs: 3000,
      contextTokens: 30_000,
      usage: { known: true, promptTokens: 14_000, completionTokens: 1200, totalTokens: 15_200 }
    };
    const summary = summarizeIceConversation([metrics, undefined, second]);
    expect(summary).toMatchObject({
      turns: 2,
      contextTokens: 30_000,
      contextWindow: 128_000,
      totalPromptTokens: 26_000,
      totalCompletionTokens: 2200,
      totalTokens: 28_200
    });
    expect(summary.outputTokensPerSec).toBeCloseTo(400, 5);
  });

  it('renders the bottom-left conversation summary bar', () => {
    const summary = summarizeIceConversation([metrics]);
    app = mount(IceSessionUsage, { target: document.body, props: { usage: summary } });
    flushSync();
    const text = document.querySelector('[data-ice-session-usage]')?.textContent ?? '';
    expect(text).toContain('总上下文');
    expect(text).toContain('约 20.0k / 128k · 15.6%');
    expect(text).toContain('总消耗 Token 入 12.0k / 出 1.0k / 共 13.0k');
    expect(text).toContain('速率 500 tok/s');
    expect(document.querySelector('[data-session-context]')).not.toBeNull();
    expect(document.querySelector('[data-session-tokens]')).not.toBeNull();
    expect(document.querySelector('[data-session-speed]')).not.toBeNull();
  });

  it('shows live context and elapsed time in the summary bar while generating', () => {
    app = mount(IceSessionUsage, {
      target: document.body,
      props: {
        usage: summarizeIceConversation([]),
        live: true,
        startedAt: Date.now() - 1500,
        liveContext: { promptTokens: 3000, contextWindow: 128_000 }
      }
    });
    flushSync();
    const text = document.querySelector('[data-ice-session-usage]')?.textContent ?? '';
    expect(text).toContain('约 3.0k / 128k');
    expect(text).toContain('生成中');
    expect(text).toContain('已用时');
  });

  it('shows only first-token and total timing in timing-only per-answer mode', () => {
    app = mount(IceUsageLine, { target: document.body, props: { metrics, timingOnly: true } });
    flushSync();
    const root = document.querySelector('[data-ice-usage]');
    const text = root?.textContent ?? '';
    expect(root?.getAttribute('data-usage-mode')).toBe('timing');
    expect(text).toContain('首字 500 ms');
    expect(text).toContain('总耗时 2.50 s');
    expect(text).not.toContain('上下文');
    expect(text).not.toContain('Token');
    expect(text).not.toContain('tok/s');
    expect(document.querySelector('[data-usage-breakdown]')).toBeNull();
  });

  it('renders the model and tool breakdown in timing-only mode when generationMs is present', () => {
    app = mount(IceUsageLine, {
      target: document.body,
      props: { metrics: { ...metrics, totalMs: 9000, generationMs: 7000 }, timingOnly: true }
    });
    flushSync();
    const root = document.querySelector('[data-ice-usage]');
    const text = root?.textContent ?? '';
    expect(text).toContain('总耗时 9.00 s');
    expect(document.querySelector('[data-usage-model]')?.textContent).toBe('模型 7.00 s');
    expect(document.querySelector('[data-usage-tool]')?.textContent).toBe('工具 2.00 s');
    expect(root?.getAttribute('title')).toContain('模型 7.00 s');
    expect(root?.getAttribute('title')).toContain('工具 2.00 s');
  });

  it('shows a live elapsed timer while a turn is generating', () => {
    app = mount(IceUsageLine, {
      target: document.body,
      props: { live: true, startedAt: Date.now() - 1200, context: { promptTokens: 3000, contextWindow: 128_000 } }
    });
    flushSync();
    const root = document.querySelector('[data-ice-usage]');
    const summary = root?.querySelector('summary');
    expect(summary?.textContent).toContain('用量');
    expect(summary?.textContent).toContain('生成中');
    expect(summary?.textContent).toContain('已用时');
    const text = root?.textContent ?? '';
    expect(text).toContain('生成中');
    expect(text).toContain('约 3.0k / 128k');
  });
});
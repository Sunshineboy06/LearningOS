import type { AgentTurnMetricsSummary, IceConversationUsage } from '../../../lib';

export interface IceUsageContext {
  promptTokens?: number;
  contextTokens?: number;
  contextWindow?: number;
  model?: string;
}

export interface IceUsageView {
  contextTokens?: number;
  contextWindow?: number;
  percent?: number;
  tokenText: string;
  speedText: string;
  latencyText: string;
  totalText: string;
  modelText: string;
  toolText: string;
  breakdownText: string;
  title: string;
}

export function formatTokenCount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '—';
  const n = Math.round(value);
  if (n < 1000) return String(n);
  if (n < 1_000_000) {
    const k = n / 1000;
    return `${k >= 100 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `${(n / 1_000_000).toFixed(2)}M`;
}

export function formatUsageSeconds(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatUsageSpeed(speed: number | undefined): string {
  if (speed === undefined || !Number.isFinite(speed) || speed <= 0) return '';
  return speed >= 1000
    ? `${(speed / 1000).toFixed(1)}k tok/s`
    : `${speed >= 100 ? speed.toFixed(0) : speed.toFixed(1)} tok/s`;
}

export function outputSpeed(metrics: AgentTurnMetricsSummary): number | undefined {
  if (!metrics.usage?.known || metrics.usage.completionTokens === undefined || metrics.usage.completionTokens <= 0) {
    return undefined;
  }
  const generationMs = metrics.generationMs !== undefined && metrics.generationMs > 0
    ? metrics.generationMs
    : Math.max(1, metrics.totalMs - (metrics.firstOutputMs ?? 0));
  const speed = metrics.usage.completionTokens / (generationMs / 1000);
  return Number.isFinite(speed) && speed > 0 ? speed : undefined;
}

export function summarizeIceConversation(
  metricsList: ReadonlyArray<AgentTurnMetricsSummary | null | undefined>
): IceConversationUsage {
  let turns = 0;
  let contextTokens: number | undefined;
  let contextWindow: number | undefined;
  let totalPromptTokens: number | undefined;
  let totalCompletionTokens: number | undefined;
  let totalTokens: number | undefined;
  let outputTokensPerSec: number | undefined;
  for (const metrics of metricsList) {
    if (!metrics) continue;
    turns++;
    if (metrics.contextTokens !== undefined) contextTokens = metrics.contextTokens;
    if (metrics.contextWindow !== undefined) contextWindow = metrics.contextWindow;
    const speed = outputSpeed(metrics);
    if (speed !== undefined) outputTokensPerSec = speed;
    if (metrics.usage?.known) {
      const prompt = metrics.usage.promptTokens;
      const completion = metrics.usage.completionTokens;
      const total = metrics.usage.totalTokens ?? (prompt !== undefined || completion !== undefined
        ? (prompt ?? 0) + (completion ?? 0)
        : undefined);
      if (prompt !== undefined) totalPromptTokens = (totalPromptTokens ?? 0) + prompt;
      if (completion !== undefined) totalCompletionTokens = (totalCompletionTokens ?? 0) + completion;
      if (total !== undefined) totalTokens = (totalTokens ?? 0) + total;
    }
  }
  return {
    turns,
    ...(contextTokens !== undefined ? { contextTokens } : {}),
    ...(contextWindow !== undefined ? { contextWindow } : {}),
    ...(totalPromptTokens !== undefined ? { totalPromptTokens } : {}),
    ...(totalCompletionTokens !== undefined ? { totalCompletionTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(outputTokensPerSec !== undefined ? { outputTokensPerSec } : {})
  };
}

export function deriveIceUsage(
  metrics?: AgentTurnMetricsSummary | null,
  context?: IceUsageContext | null
): IceUsageView {
  const contextTokens = metrics?.contextTokens ?? context?.contextTokens ?? context?.promptTokens;
  const contextWindow = metrics?.contextWindow ?? context?.contextWindow;
  const percent =
    contextTokens !== undefined && contextWindow && contextWindow > 0
      ? Math.min(999, Math.round((contextTokens / contextWindow) * 1000) / 10)
      : undefined;

  let tokenText = 'Token 用量未返回';
  if (metrics?.usage?.known) {
    const { promptTokens, completionTokens, totalTokens } = metrics.usage;
    const total = totalTokens ?? (promptTokens !== undefined || completionTokens !== undefined
      ? (promptTokens ?? 0) + (completionTokens ?? 0)
      : undefined);
    if (promptTokens !== undefined || completionTokens !== undefined || total !== undefined) {
      tokenText = `Token 入 ${formatTokenCount(promptTokens)} · 出 ${formatTokenCount(completionTokens)} · 共 ${formatTokenCount(total)}`;
    }
  }

  let speedText = '';
  const speed = metrics ? outputSpeed(metrics) : undefined;
  if (speed !== undefined) speedText = formatUsageSpeed(speed);

  const latencyText = metrics?.firstOutputMs !== undefined
    ? `首字 ${formatUsageSeconds(metrics.firstOutputMs)}`
    : '';
  const totalText = metrics ? `总耗时 ${formatUsageSeconds(metrics.totalMs)}` : '';
  let modelText = '';
  let toolText = '';
  let breakdownText = '';
  let modelTitle = '';
  let toolTitle = '';
  const totalMs = metrics?.totalMs;
  const generationMs = metrics?.generationMs;
  if (
    metrics &&
    typeof generationMs === 'number' && Number.isFinite(generationMs) && generationMs >= 0 &&
    typeof totalMs === 'number' && Number.isFinite(totalMs) && totalMs >= 0 && totalMs >= generationMs
  ) {
    const toolMs = totalMs - generationMs;
    const modelDuration = formatUsageSeconds(generationMs);
    const toolDuration = formatUsageSeconds(toolMs);
    modelText = `模型 ${modelDuration}`;
    toolText = `工具 ${toolDuration}`;
    breakdownText = `${modelText} · ${toolText}`;
    modelTitle = `模型耗时 ${modelDuration}`;
    toolTitle = `工具耗时 ${toolDuration}`;
  }
  const title = [
    contextTokens !== undefined ? `本轮上下文估计约 ${Math.round(contextTokens)} tokens` : '',
    contextWindow ? `窗口 ${Math.round(contextWindow)} tokens` : '',
    metrics ? tokenText : '',
    speedText ? `输出速率 ${speedText}` : '',
    latencyText,
    totalText,
    modelTitle,
    toolTitle
  ].filter(Boolean).join('；');

  return { contextTokens, contextWindow, percent, tokenText, speedText, latencyText, totalText, modelText, toolText, breakdownText, title };
}
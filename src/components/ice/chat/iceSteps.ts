import type { IceToolStep } from '../../../lib';

export interface IceStepCounts {
  total: number;
  running: number;
  done: number;
  error: number;
  cancelled: number;
}

/** Plain one-line text for labels / messages; strips control characters and truncates. */
export function iceShortText(raw: unknown, max = 96): string {
  if (typeof raw !== 'string') return '';
  const clean = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1))}…`;
}

function dataHint(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const record = data as Record<string, unknown>;
  for (const key of ['summary', 'label', 'title', 'name', 'message']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

export function iceStepStatusLabel(status: IceToolStep['status']): string {
  if (status === 'running') return '执行中';
  if (status === 'done') return '已完成';
  if (status === 'error') return '未完成';
  return '已取消';
}

/** Safe plain-text summary for a step row; failures never look like successful results. */
export function iceStepSummary(step: IceToolStep): string {
  const result = step.result;
  if (result) {
    if (result.ok) {
      const summary = iceShortText(result.summary ?? dataHint(result.data));
      return summary || (step.status === 'done' ? '已完成' : '');
    }
    return iceShortText(result.message) || '这一步没有完成，可以稍后重试。';
  }
  if (step.status === 'running') return '执行中…';
  if (step.status === 'cancelled') return '已取消，未完成的操作不会保存。';
  if (step.status === 'error') return '这一步没有完成，可以稍后重试。';
  return '';
}

/** Multi-line plain text for the process viewer; strips control chars except newlines/tabs. */
export function iceDetailText(raw: unknown, max = 4000): string {
  let text: string;
  if (typeof raw === 'string') {
    text = raw;
  } else {
    try {
      text = JSON.stringify(raw, null, 2) ?? '';
    } catch {
      text = String(raw);
    }
  }
  const clean = text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}\n…（已截断，共 ${clean.length} 字符）`;
}

export function iceStepArgsText(step: IceToolStep, max = 2400): string {
  if (!step.args || typeof step.args !== 'object') return '';
  if (Object.keys(step.args).length === 0) return '';
  return iceDetailText(step.args, max);
}

export function iceStepResultText(step: IceToolStep, max = 3600): string {
  const result = step.result;
  if (!result) return '';
  if (!result.ok) {
    const record: Record<string, unknown> = { code: result.code, message: result.message };
    if (result.suggestions?.length) record.suggestions = result.suggestions;
    return iceDetailText(record, max);
  }
  const record: Record<string, unknown> = {};
  if (result.summary) record.summary = result.summary;
  if (result.data !== undefined) record.data = result.data;
  return Object.keys(record).length ? iceDetailText(record, max) : '';
}

/** Inserts or replaces a step by id while preserving first-seen order. */
export function mergeIceStep(steps: readonly IceToolStep[], next: IceToolStep, limit = 60): IceToolStep[] {
  if (!next || typeof next !== 'object') return [...steps];
  const normalized: IceToolStep = {
    id: String(next.id || next.name || 'step'),
    name: String(next.name || ''),
    title: String(next.title || next.name || 'Ice 步骤'),
    status: next.status,
    ...(next.args && typeof next.args === 'object' ? { args: next.args } : {}),
    ...(next.result ? { result: next.result } : {}),
    ...(typeof next.durationMs === 'number' && Number.isFinite(next.durationMs)
      ? { durationMs: next.durationMs }
      : {})
  };
  const index = steps.findIndex((item) => item.id === normalized.id);
  if (index >= 0) {
    const copy = [...steps];
    copy[index] = normalized;
    return copy;
  }
  const merged = [...steps, normalized];
  return merged.length > limit ? merged.slice(merged.length - limit) : merged;
}

/** Marks still-running steps terminal when a turn ends without a completed reply. */
export function settleIceSteps(
  steps: readonly IceToolStep[],
  status: 'cancelled' | 'error',
  message?: string
): IceToolStep[] {
  return steps.map((step) => {
    if (step.status !== 'running') return step;
    const result = {
      ok: false as const,
      code: status,
      message:
        message ??
        (status === 'cancelled'
          ? '已停止，未完成的操作不会保存。'
          : '连接中断，未完成的操作没有保存。'),
      recoverable: true,
      suggestions: []
    };
    return { ...step, status, result };
  });
}

export function iceStepCounts(steps: readonly IceToolStep[]): IceStepCounts {
  const counts: IceStepCounts = { total: 0, running: 0, done: 0, error: 0, cancelled: 0 };
  for (const step of steps) {
    counts.total++;
    if (step.status === 'running') counts.running++;
    else if (step.status === 'done') counts.done++;
    else if (step.status === 'error') counts.error++;
    else counts.cancelled++;
  }
  return counts;
}

export function formatIceDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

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
export function mergeIceStep(steps: readonly IceToolStep[], next: IceToolStep, limit = 200): IceToolStep[] {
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
      : {}),
    ...(next.progress && typeof next.progress === 'object' ? { progress: { ...next.progress } } : {})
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

/** Friendly running label, e.g. "正在读取《讲义》" instead of a raw tool name. */
export function iceStepAction(step: Pick<IceToolStep, 'name' | 'title' | 'args' | 'progress'>): string {
  const name = step.name || '';
  if (step.progress?.label) return step.progress.label;
  const args = (step.args ?? {}) as Record<string, unknown>;
  const target = typeof args.path === 'string' ? args.path
    : typeof args.workspacePath === 'string' ? args.workspacePath
    : typeof args.title === 'string' ? args.title
    : typeof args.query === 'string' ? `「${args.query}」`
    : typeof args.name === 'string' ? args.name
    : typeof args.courseName === 'string' ? args.courseName
    : '';
  const short = target.length > 42 ? target.slice(0, 41) + '…' : target;
  const quoted = short ? `《${short.replace(/^《|》$/g, '')}》` : '';
  if (name === 'files.read' || name === 'files.read_many') return `正在读取${quoted || '文件'}`;
  if (name === 'files.write') return `${args.mode === 'append' ? '正在追加写入' : '正在写入'}${quoted || '文件'}`;
  if (name === 'files.patch') return `正在修改${quoted || '文件'}`;
  if (name === 'files.search' || name === 'library.search_articles' || name === 'notes.search') return `正在搜索${quoted || '内容'}`;
  if (name === 'files.list') return '正在查看工作区文件';
  if (name === 'files.move') return '正在移动文件';
  if (name === 'files.delete') return `正在删除${quoted || '文件'}`;
  if (name === 'files.export_pdf') return `正在生成 PDF${quoted ? ' ' + quoted : ''}`;
  if (name === 'library.save_markdown' || name === 'library.import') return `正在保存${quoted || '资料'}到资料库`;
  if (name === 'library.list_folders') return '正在查看阅读文件夹';
  if (name === 'library.create_folder') return `正在创建阅读文件夹${quoted}`;
  if (name === 'library.move_to_folder') return `正在归档到阅读文件夹${typeof args.folderName === 'string' && args.folderName.trim() ? `「${args.folderName.trim()}」` : ''}`;
  if (name === 'study.save') return `正在保存${quoted || '内容'}到学习空间`;
  if (name === 'study.undo') return '正在撤销上次覆盖保存';
  if (name === 'library.read_article') return `正在读取${quoted || '资料'}`;
  if (name === 'notes.create') return `正在保存${quoted || '笔记'}到知识库`;
  if (name === 'notes.append' || name === 'notes.update') return '正在更新知识库笔记';
  if (name === 'wrongs.add') return '正在保存到错题本';
  if (name === 'wrongs.list') return '正在整理错题本';
  if (name === 'exam.generate_outline' || name === 'exam.save_outline') return '正在整理考点';
  if (name === 'courses.list_materials' || name === 'courses.resolve' || name === 'courses.list') return '正在查看课程资料';
  if (name === 'review.create_flashcard') return '正在制作闪卡';
  if (name === 'plan.create_task' || name === 'plan.update_task') return '正在安排学习任务';
  if (name.startsWith('nav.') || name === 'library.open_article') return step.title || '正在打开页面';
  if (name.startsWith('ui.')) return step.title || '正在操作界面';
  return step.title || '正在处理';
}

/** Label after a step has finished, used in the compact timeline row. */
export function iceStepDoneLabel(step: IceToolStep): string {
  const args = (step.args ?? {}) as Record<string, unknown>;
  const target = typeof args.path === 'string' ? args.path
    : typeof args.workspacePath === 'string' ? args.workspacePath
    : typeof args.title === 'string' ? args.title
    : typeof args.query === 'string' ? `「${args.query}」`
    : '';
  const short = target.length > 46 ? target.slice(0, 45) + '…' : target;
  if (!step.name) return step.title || '步骤';
  if (step.name === 'files.read' || step.name === 'files.read_many') return `读取 ${short || '文件'}`;
  if (step.name === 'files.write') return `${args.mode === 'append' ? '追加' : '写入'} ${short || '文件'}`;
  if (step.name === 'files.patch') return `修改 ${short || '文件'}`;
  if (step.name === 'files.search' || step.name === 'library.search_articles' || step.name === 'notes.search') return `搜索 ${short || '内容'}`;
  if (step.name === 'files.export_pdf') return `生成 PDF${short ? ' ' + short : ''}`;
  if (step.name === 'library.save_markdown' || step.name === 'library.import') return `保存到资料库${short ? ' ' + short : ''}`;
  if (step.name === 'library.list_folders') return '查看阅读文件夹';
  if (step.name === 'library.create_folder') return `创建阅读文件夹${typeof args.name === 'string' && args.name.trim() ? `「${args.name.trim()}」` : ''}`;
  if (step.name === 'library.move_to_folder') return `归档到阅读文件夹${typeof args.folderName === 'string' && args.folderName.trim() ? `「${args.folderName.trim()}」` : ''}`;
  if (step.name === 'study.save') return `保存${short ? ' ' + short : ''}`;
  if (step.name === 'study.undo') return '撤销覆盖保存';
  if (step.name === 'notes.create') return `写入知识库${short ? ' ' + short : ''}`;
  if (step.name === 'wrongs.add') return '保存错题';
  if (step.name === 'exam.generate_outline' || step.name === 'exam.save_outline') return '整理考点';
  if (step.name === 'files.list' || step.name === 'files.stat') return '查看文件';
  const handled = ['files.', 'library.', 'notes.', 'wrongs.', 'exam.', 'courses.', 'review.', 'plan.', 'study.'].some((prefix) => step.name.startsWith(prefix));
  return handled ? iceStepAction(step).replace(/^正在/, '') : (step.title || step.name);
}

/** One-line running activity for the summary/now row; never repeats a progress label twice. */
export function iceStepActivity(step: Pick<IceToolStep, 'name' | 'title' | 'args' | 'progress'>): string {
  const action = iceStepAction(step);
  const progress = step.progress;
  const ratio = progress && typeof progress.current === 'number' && typeof progress.total === 'number' && progress.total > 0
    ? `${Math.min(progress.current, progress.total)}/${progress.total}`
    : '';
  if (!ratio || action.includes(ratio)) return action;
  return action ? `${action} · ${ratio}` : ratio;
}

export function iceStepProgressText(step: Pick<IceToolStep, 'progress'>): string {
  const progress = step.progress;
  if (!progress) return '';
  const parts: string[] = [];
  if (progress.label) parts.push(progress.label);
  if (typeof progress.current === 'number' && typeof progress.total === 'number' && progress.total > 0) {
    parts.push(`${Math.min(progress.current, progress.total)}/${progress.total}`);
  }
  return parts.join(' · ');
}

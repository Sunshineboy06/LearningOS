/** Shared phases for any AI generation task (Ice answers, outlines, quizzes, summaries, drafts). */
export type IceGenerationPhase =
  | 'idle'
  | 'thinking'
  | 'tool'
  | 'organizing'
  | 'streaming'
  | 'done'
  | 'error'
  | 'cancelled';

export const ICE_GENERATION_PHASES: readonly IceGenerationPhase[] = [
  'idle',
  'thinking',
  'tool',
  'organizing',
  'streaming',
  'done',
  'error',
  'cancelled'
];

export const ICE_PROGRESS_COPY: Record<IceGenerationPhase, { label: string; hint: string }> = {
  idle: { label: '准备就绪', hint: '' },
  thinking: { label: '正在理解你的问题', hint: '正在梳理上下文…' },
  tool: { label: '正在调用工具 / 查阅资料', hint: '按步骤执行中…' },
  organizing: { label: '正在整理回答', hint: '马上开始输出…' },
  streaming: { label: '正在输出', hint: '' },
  done: { label: '已完成', hint: '' },
  error: { label: '生成失败', hint: '' },
  cancelled: { label: '已停止', hint: '' }
};

export interface LiveGenerationSignal {
  sending?: boolean;
  streaming?: boolean;
  hasSteps?: boolean;
  hasRunningStep?: boolean;
  done?: boolean;
  error?: boolean;
  cancelled?: boolean;
  taskStatus?: string;
}

/** Context passed to a custom progress indicator animation. */
export interface IceProgressIndicatorProps {
  phase: IceGenerationPhase;
  active: boolean;
}

/**
 * Derives an honest phase from live runtime signals. There is deliberately no percentage:
 * the UI only reports the real stage it is in.
 */
export function liveGenerationPhase(signal: LiveGenerationSignal): IceGenerationPhase {
  if (signal.cancelled) return 'cancelled';
  if (signal.error) return 'error';
  if (signal.done) return 'done';
  if (signal.hasRunningStep) return 'tool';
  if (signal.streaming) return 'streaming';
  if (signal.hasSteps) return 'organizing';
  if (signal.taskStatus && signal.taskStatus.trim()) return 'tool';
  return signal.sending ? 'thinking' : 'idle';
}

export function iceGenerationPhaseLabel(phase: IceGenerationPhase): string {
  return ICE_PROGRESS_COPY[phase]?.label ?? ICE_PROGRESS_COPY.thinking.label;
}

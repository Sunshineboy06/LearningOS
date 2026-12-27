import { streamCompleteWithFinish, type AiMessage, type StreamCompleteOptions } from '../ai';
import type { AiSettings, IceExecutionOptions, IceMode, IceToolCall, IceToolProgress, IceToolResult, IceToolStep, IceTurnMetrics } from '../types';
import { autoEnableCapabilityNames, capability, defaultIceCapabilityNames, fail, getIceToolSchemasFor, iceCapabilityNames, normalizeSearchArgs, validate } from './manifest';

type Native = { id: string; type: 'function'; function: { name: string; arguments: string; }; };
type Frame = { step: number; text: string; calls: IceToolCall[]; error?: unknown; finishReason?: string; };
type ProgressCallback = (progress: IceToolProgress) => void;
type Execute = (call: IceToolCall, onProgress: ProgressCallback) => Promise<IceToolResult>;
const callProgress = new WeakMap<IceToolCall, ProgressCallback>();

/** Returns the isolated progress callback registered for one in-flight tool call. */
export function toolProgressFor(call: IceToolCall): ProgressCallback | undefined {
  return callProgress.get(call);
}

const WRITE_ARG_LIMIT = 400;
const MAX_ENABLED_CAPABILITIES = 160;
const MAX_TOOL_CALLS_PER_ROUND = 32;
const TOOL_PROGRESS_INTERVAL_MS = 120;
const TOOL_PROGRESS_CHAR_STEP = 400;
const COMPRESSED_PLACEHOLDER = /^…（已成功写入，共 \d+ 字，正文不再在历史中重复携带）$/;
const COMPRESSED_MARK = '正文不再在历史中重复携带';
const WRITING_CAPABILITIES = new Set([
  'files.write', 'files.patch', 'library.save_markdown', 'library.update_article',
  'notes.create', 'notes.append', 'notes.update', 'study.save', 'wrongs.add',
  'exam.save_outline', 'exam.generate_outline'
]);

/** Detects write args copied back from compressed history, which would otherwise write the placeholder text. */
export function compressedWriteEcho(args: Record<string, unknown>): 'none' | 'full' | 'partial' {
  let echo: 'none' | 'full' | 'partial' = 'none';
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      if (COMPRESSED_PLACEHOLDER.test(value.trim())) {
        if (echo === 'none') echo = 'full';
      } else if (value.includes(COMPRESSED_MARK)) {
        echo = 'partial';
      }
    } else if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(visit);
    }
  };
  visit(args);
  return echo;
}
function compressArgValue(value: unknown): unknown {
  if (typeof value === 'string') return value.length > WRITE_ARG_LIMIT
    ? `…（已成功写入，共 ${value.length} 字，正文不再在历史中重复携带）`
    : value;
  if (Array.isArray(value)) return value.map(compressArgValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = compressArgValue(item);
    return out;
  }
  return value;
}
function compressWriteCall(call: Native): Native {
  if (call.function.arguments.length <= WRITE_ARG_LIMIT) return call;
  try {
    const parsed = JSON.parse(call.function.arguments || '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return call;
    return { ...call, function: { ...call.function, arguments: JSON.stringify(compressArgValue(parsed)) } };
  } catch {
    return call;
  }
}

type ToolDelta = { key: number; call: Native; addedArgs: number; };
function toolProgressLabel(name: string, argsText: string, chars: number): string {
  const cap = capability(name);
  const title = (cap?.title ?? name).split(/[（(]/)[0].trim();
  const match = /"(?:path|title|outputPath|workspacePath)"\s*:\s*"((?:[^"\\]|\\.){1,60})/.exec(argsText);
  const target = match?.[1]
    ?.replace(/\\"/g, '"')
    .replace(/\.(?:md|markdown|html?|txt|pdf|json)$/i, '')
    .trim()
    .split('/')
    .filter(Boolean)
    .pop();
  if (WRITING_CAPABILITIES.has(name)) {
    const subject = target || '内容';
    return chars > 0 ? `正在撰写${subject}… 已生成 ${chars} 字` : `正在撰写${subject}`;
  }
  const subject = target || title;
  return chars > 0 ? `正在准备${subject}… 已生成 ${chars} 字` : `正在准备${subject}`;
}

function readCalls(parts: Map<number, Native>, chunks: unknown[], onDelta?: (delta: ToolDelta) => void) {
  chunks.forEach((chunk, i) => {
    const c = chunk as Partial<Native> & { index?: number; };
    const key = c?.index ?? i;
    if (!Number.isInteger(key) || key < 0 || key >= MAX_TOOL_CALLS_PER_ROUND) throw new Error('工具数量超限');
    const call = parts.get(key) ?? { id: '', type: 'function', function: { name: '', arguments: '' } };
    call.id += c.id ?? '';
    call.function.name += c.function?.name ?? '';
    const added = c.function?.arguments ?? '';
    call.function.arguments += added;
    if (call.function.arguments.length > 1_000_000) throw new Error('工具参数过长');
    parts.set(key, call);
    onDelta?.({ key, call, addedArgs: added.length });
  });
}

export class IceRuntime {
  readonly mode: IceMode;
  readonly steps: IceToolStep[] = [];
  readonly metrics: IceTurnMetrics = { requests: 0, toolCalls: 0, durationMs: 0 };
  private start = Date.now();
  private native = true;
  private pending: Native[] = [];
  private lastText = '';
  private enabled: Set<string>;
  private blocked = new Map<string, string>();
  private roundAbort: AbortController | null = null;
  private roundAbortReason = '';
  constructor(private options: IceExecutionOptions = {}) {
    this.mode = options.mode ?? 'ice';
    this.enabled = new Set(defaultIceCapabilityNames(this.mode));
  }

  /** Temporarily blocks tools for this turn; the optional reason is returned when the model still calls them. */
  blockCapabilities(names: Iterable<string>, reason?: string) {
    for (const name of names) {
      this.blocked.set(name, reason ?? '');
      this.enabled.delete(name);
    }
  }

  /** Returns true when a capability was explicitly blocked for this turn by the host. */
  isBlocked(name: string): boolean {
    return this.blocked.has(name);
  }

  /** Aborts only the active model stream request (used by the repetition circuit breaker). */
  abortCurrentRequest(reason = 'round_aborted') {
    this.roundAbortReason = reason;
    this.roundAbort?.abort();
  }

  /** Preloads capability groups that match this turn's text (current input and recent user turns). */
  enableForText(text: string) {
    for (const name of autoEnableCapabilityNames(text, this.mode)) {
      if (this.enabled.size >= MAX_ENABLED_CAPABILITIES) break;
      if (!this.blocked.has(name)) this.enabled.add(name);
    }
  }

  /** Preloads explicit capability names chosen from the current page context. */
  enableCapabilities(names: Iterable<string>) {
    for (const name of names) {
      if (this.enabled.size >= MAX_ENABLED_CAPABILITIES) break;
      const cap = capability(name);
      if (!cap || cap.group === 'coach' || this.blocked.has(name)) continue;
      this.enabled.add(name);
    }
  }

  enabledCapabilityNames(): string[] {
    return iceCapabilityNames(this.mode).filter(name => this.enabled.has(name));
  }

  private enableFromSearch(data: unknown[]) {
    if (this.mode !== 'ice') return;
    for (const item of data) {
      if (this.enabled.size >= MAX_ENABLED_CAPABILITIES) break;
      const name = item && typeof item === 'object' ? (item as { name?: unknown; }).name : undefined;
      if (typeof name !== 'string' || !name || this.blocked.has(name)) continue;
      const cap = capability(name);
      if (!cap || cap.group === 'coach') continue;
      this.enabled.add(name);
    }
  }

  async dispatch(call: IceToolCall, execute: Execute): Promise<IceToolResult> {
    if (call.name === 'ice.search_capabilities') {
      const args = normalizeSearchArgs(call.args);
      call = { ...call, args };
    }
    const start = Date.now();
    const step: IceToolStep = { id: call.id || crypto.randomUUID(), name: call.name, title: capability(call.name)?.title ?? '未知能力', status: 'running', ...(call.args ? { args: call.args } : {}) };
    this.options.onEvent?.({ type: 'step', step: { ...step } });
    this.metrics.toolCalls++;
    const onProgress: ProgressCallback = (progress) => {
      step.progress = { ...step.progress, ...progress };
      this.options.onEvent?.({ type: 'step_progress', id: step.id, progress: step.progress });
    };
    callProgress.set(call, onProgress);
    let result: IceToolResult;
    try {
      this.options.signal?.throwIfAborted();
      result = this.blocked.has(call.name)
        ? fail('denied', this.blocked.get(call.name) || '本轮选区原文已提供，无需重复检索资料，请直接基于选中原文回答。')
        : validate(call.name, call.args, this.mode) ?? await this.executeWithAbort(call, execute, onProgress);
    } catch {
      result = this.options.signal?.aborted ? fail('cancelled', '操作已停止') : fail('execution_failed', '执行失败，请检查目标状态');
    } finally {
      callProgress.delete(call);
    }
    step.durationMs = Date.now() - start;
    step.result = result;
    step.status = result.ok ? 'done' : result.code === 'cancelled' ? 'cancelled' : 'error';
    this.steps.push(step);
    this.options.onEvent?.({ type: 'step', step });
    return result;
  }

  private executeWithAbort(call: IceToolCall, execute: Execute, onProgress: ProgressCallback): Promise<IceToolResult> {
    const signal = this.options.signal;
    if (!signal) return execute(call, onProgress);
    if (signal.aborted) return Promise.resolve(fail('cancelled', '操作已停止'));
    return new Promise<IceToolResult>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        resolve(fail('cancelled', '操作已停止'));
      };
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        fn();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      execute(call, onProgress).then(
        (value) => finish(() => resolve(value)),
        (error) => finish(() => reject(error))
      );
    });
  }

  async batch(calls: IceToolCall[], execute: Execute, after?: (result: IceToolResult, call: IceToolCall) => void) {
    const isParallelizable = (call: IceToolCall) => {
      const cap = capability(call.name);
      return cap?.readOnly === true && cap.effects.length === 0;
    };
    // Segment mixed batches: consecutive pure read-only calls run in parallel,
    // while writes or UI-effect calls execute strictly in order.
    const results: IceToolResult[] = [];
    let i = 0;
    while (i < calls.length) {
      if (this.options.signal?.aborted) break;
      if (isParallelizable(calls[i])) {
        let j = i + 1;
        while (j < calls.length && isParallelizable(calls[j])) j++;
        if (j - i > 1) {
          const slice = calls.slice(i, j);
          const batchResults = await Promise.all(slice.map((call) => this.dispatch(call, execute)));
          batchResults.forEach((result, offset) => {
            results.push(result);
            after?.(result, slice[offset]);
          });
          i = j;
          continue;
        }
      }
      const call = calls[i++];
      const result = await this.dispatch(call, execute);
      results.push(result);
      after?.(result, call);
    }
    return results;
  }

  // Both skins use this iterator. A skin may finish early after a terminal card.
  async *rounds(provider: AiSettings, messages: AiMessage[], limit: number, options: StreamCompleteOptions = {}, finalInstruction?: string): AsyncGenerator<Frame> {
    const switchToCompatibility = () => {
      this.native = false;
      // A channel without function calling may also reject prior tool-role messages.
      for (let i = 1; i < messages.length; i++) {
        const m = messages[i] as unknown as { role: string; content: string; tool_calls?: Native[]; };
        if (m.role === 'tool') messages[i] = { role: 'user', content: JSON.stringify({ toolResult: m.content }) };
        else if (m.tool_calls) messages[i] = {
          role: 'assistant', content: JSON.stringify({
            toolCalls: m.tool_calls.map(c => ({
              name: c.function.name.replace('__', '.'), args: JSON.parse(c.function.arguments || '{}')
            }))
          })
        };
      }
      const enabledSchemas = getIceToolSchemasFor(this.enabled, this.mode);
      messages[0] = { role: 'system', content: messages[0].content + '\n使用兼容 JSON 工具调用。可用接口：' + JSON.stringify(enabledSchemas) };
    };
    try {
      for (let step = 0; step < limit; step++) {
        const finalStep = Boolean(finalInstruction) && step === limit - 1;
        this.options.onEvent?.({ type: 'thinking' });
        const parts = new Map<number, Native>();
        const preparing = new Map<number, { id: string; emitted: boolean; lastChars: number; lastAt: number; }>();
        const reportToolDelta = ({ key, call, addedArgs }: ToolDelta) => {
          const dotName = call.function.name.replace('__', '.');
          const cap = capability(dotName);
          let state = preparing.get(key);
          if (!state) {
            state = { id: call.id || `call_${step}_${key}`, emitted: false, lastChars: 0, lastAt: 0 };
            preparing.set(key, state);
          }
          if (!call.id) call.id = state.id;
          if (!state.emitted) {
            if (!cap) return;
            state.emitted = true;
            state.id = call.id || state.id;
            const chars = call.function.arguments.length;
            state.lastChars = chars;
            state.lastAt = Date.now();
            this.options.onEvent?.({
              type: 'step',
              step: {
                id: state.id, name: dotName, title: cap.title, status: 'running',
                progress: { label: toolProgressLabel(dotName, call.function.arguments, chars) }
              }
            });
            return;
          }
          if (!addedArgs) return;
          const chars = call.function.arguments.length;
          const now = Date.now();
          if (chars > state.lastChars && (chars - state.lastChars >= TOOL_PROGRESS_CHAR_STEP || now - state.lastAt >= TOOL_PROGRESS_INTERVAL_MS)) {
            state.lastChars = chars;
            state.lastAt = now;
            this.options.onEvent?.({
              type: 'step_progress',
              id: state.id,
              progress: { label: toolProgressLabel(dotName, call.function.arguments, chars) }
            });
          }
        };
        let text = '';
        let receivedText = false;
        const request = async () => {
          this.metrics.requests++;
          const requestMessages = finalStep
            ? [...messages, { role: 'user' as const, content: finalInstruction! }]
            : messages;
          const roundController = new AbortController();
          const combined = new AbortController();
          this.roundAbort = roundController;
          this.roundAbortReason = '';
          const forwardOuter = () => combined.abort();
          const forwardRound = () => combined.abort();
          if (this.options.signal?.aborted) combined.abort();
          else this.options.signal?.addEventListener('abort', forwardOuter, { once: true });
          roundController.signal.addEventListener('abort', forwardRound, { once: true });
          try {
            return await streamCompleteWithFinish(provider, requestMessages, {
              ...options, signal: combined.signal,
              ...(this.native && !finalStep ? { tools: getIceToolSchemasFor(this.enabled, this.mode), onToolDelta: (chunks) => readCalls(parts, chunks, reportToolDelta) } : {}),
              temperature: step ? 0.2 : options.temperature ?? 0.3,
              onReasoningDelta: (delta) => {
                if (delta) this.options.onEvent?.({ type: 'reasoning', delta });
              },
              onCompleteMeta: ({ usage, finishReason, firstTokenMs, latencyMs }) => {
                if (this.metrics.firstOutputMs === undefined && firstTokenMs !== undefined) {
                  this.metrics.firstOutputMs = firstTokenMs;
                }
                if (Number.isFinite(latencyMs) && latencyMs >= 0) {
                  this.metrics.generationMs = (this.metrics.generationMs ?? 0) + latencyMs;
                }
                if (usage) {
                  this.metrics.inputTokens = (this.metrics.inputTokens ?? 0) + usage.promptTokens;
                  this.metrics.outputTokens = (this.metrics.outputTokens ?? 0) + usage.completionTokens;
                }
                if (parts.size && finishReason === 'length') throw new Error('工具输出被截断');
              },
              // Forward generated text as it arrives; the turn layer decides whether it is displayable.
              onDelta: (delta, full) => {
                if (full.trim()) receivedText = true;
                options.onDelta?.(delta, full);
              }
            });
          } finally {
            this.options.signal?.removeEventListener('abort', forwardOuter);
            roundController.signal.removeEventListener('abort', forwardRound);
            if (this.roundAbort === roundController) this.roundAbort = null;
          }
        };
        try {
          let result;
          try { result = await request(); }
          catch (e) {
            if (this.roundAbortReason && !this.options.signal?.aborted) {
              yield { step, text: '', calls: [], finishReason: this.roundAbortReason };
              return;
            }
            const status = (e as { status?: number; })?.status;
            if (parts.size || receivedText || this.options.signal?.aborted) throw e;
            if (this.native && [400, 404, 415, 422, 501].includes(status ?? 0)) switchToCompatibility();
            else if (this.mode === 'coach' || ![502, 503, 504].includes(status ?? 0)) throw e;
            // Only retry the failed model request. Never repeat an executed tool batch.
            result = await request();
          }
          for (const [key, state] of preparing) {
            if (!state.emitted) continue;
            const call = parts.get(key);
            if (!call) continue;
            const chars = call.function.arguments.length;
            if (chars <= state.lastChars) continue;
            state.lastChars = chars;
            state.lastAt = Date.now();
            this.options.onEvent?.({
              type: 'step_progress',
              id: state.id,
              progress: { label: toolProgressLabel(call.function.name.replace('__', '.'), call.function.arguments, chars) }
            });
          }
          text = result.text;
          this.options.signal?.throwIfAborted();
          this.pending = [...parts.values()];
          this.lastText = text;
          const calls = this.pending.map((c, i) => {
            c.id ||= 'call_' + step + '_' + i;
            return { id: c.id, name: c.function.name.replace('__', '.'), args: JSON.parse(c.function.arguments || '{}') };
          });
          yield { step, text, calls, ...(result.finishReason ? { finishReason: result.finishReason } : {}) };
        } catch (error) {
          yield { step, text: '', calls: [], error };
          if (
            error instanceof Error &&
            (error.message === '工具输出被截断' || error.message.includes('AI 模型输出被长度限制截断'))
          ) {
            continue;
          }
          return;
        }
      }
    } finally { this.metrics.durationMs = Date.now() - this.start; }
  }

  feedback(messages: AiMessage[], results: IceToolResult[], compat: unknown) {
    if (this.pending.length) {
      const history = this.pending.map((call, i) => {
        const name = call.function.name.replace('__', '.');
        const result = results[i];
        if (this.native && name === 'ice.search_capabilities' && result?.ok && Array.isArray(result.data)) {
          this.enableFromSearch(result.data);
        }
        const cap = capability(name);
        return cap && cap.readOnly === false && cap.group !== 'browser' && result?.ok === true ? compressWriteCall(call) : call;
      });
      // Tool roles are transport-only and never persisted as chat messages.
      messages.push({ role: 'assistant', content: this.lastText, tool_calls: history } as AiMessage);
      this.pending.forEach((c, i) => messages.push({
        role: 'tool', tool_call_id: c.id, content: JSON.stringify(results[i] ?? fail('cancelled', '未执行'))
      } as unknown as AiMessage));
    } else {
      messages.push({ role: 'assistant', content: this.lastText }, { role: 'user', content: JSON.stringify(compat) });
    }
  }
}

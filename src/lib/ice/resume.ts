import type { AiMessage } from '../ai';
import { estimateTokensFromText } from '../ai-providers';
import { db } from '../db';
import { internalPrefix } from '../storage/api';
import type { IceToolStep } from '../types';
import { capability } from './manifest';

const KEY_PREFIX = `${internalPrefix}ice-resume:`;
export const ICE_RESUME_TTL_MS = 60 * 60 * 1000;
const MAX_ROUNDS = 24;
const MAX_NOTES = 12;
const MAX_ROUND_CHARS = 60_000;
const MAX_STORED_CHARS = 180_000;
const PREVIEW_CHARS = 800;
const MIN_BUDGET_TOKENS = 3000;
const MAX_BUDGET_TOKENS = 24_000;

export interface IceResumeRound {
  key: string;
  name: string;
  title: string;
  args: Record<string, unknown>;
  resultText: string;
  durationMs?: number;
}

export interface IceResumeCheckpoint {
  v: 1;
  sessionId: string;
  turnId: string;
  task: string;
  createdAt: number;
  rounds: IceResumeRound[];
  notes: string[];
}

export interface IceResumeBundle {
  messages: AiMessage[];
  note: string;
  tokens: number;
}

function resumeKey(sessionId: string): string {
  return `${KEY_PREFIX}${sessionId}`;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function slimArgs(input?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input ?? {})) {
    if (typeof value === 'string') {
      out[key] = value.length > 600 ? `${value.slice(0, 300)}…（共 ${value.length} 字）` : value;
    } else if (value === null || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    } else {
      const raw = JSON.stringify(value);
      out[key] = raw && raw.length <= 600 ? value : { omitted: true, chars: raw?.length ?? 0 };
    }
  }
  return out;
}

function capResultText(value: unknown): string {
  const raw = JSON.stringify(value) ?? 'null';
  return raw.length > MAX_ROUND_CHARS
    ? `${raw.slice(0, MAX_ROUND_CHARS)}…（结果过长，共 ${raw.length} 字符，已截断）`
    : raw;
}

function describeStep(step: IceToolStep): string {
  const cap = capability(step.name);
  const title = step.title || cap?.title || step.name;
  const head = `${step.name}（${title}）`;
  const result = step.result;
  if (result && result.ok === false) {
    const message = typeof result.message === 'string' && result.message.trim() ? result.message.trim() : result.code;
    return `${head}未完成：${message}`.slice(0, 300);
  }
  if (result && result.ok === true) {
    const bits: string[] = [];
    if (result.summary) bits.push(result.summary);
    const data = asRecord(result.data);
    if (data) {
      for (const key of ['path', 'title', 'id', 'url', 'chars', 'totalChars', 'count']) {
        const value = data[key];
        if (typeof value === 'string' && value.trim()) bits.push(`${key}=${value.slice(0, 120)}`);
        else if (typeof value === 'number' && Number.isFinite(value)) bits.push(`${key}=${value}`);
      }
    }
    const detail = [...new Set(bits)].slice(0, 3).join(' · ');
    return `${head}成功${detail ? `：${detail}` : ''}`.slice(0, 300);
  }
  return head;
}

function pushRound(rounds: IceResumeRound[], round: IceResumeRound): void {
  const existing = rounds.findIndex((item) => item.key === round.key);
  if (existing >= 0) rounds[existing] = round;
  else rounds.push(round);
}

function pushNote(notes: string[], note: string): void {
  if (note && !notes.includes(note)) notes.push(note);
}

/** Keeps a local-only record of completed steps so a stopped turn can be continued after the next message. */
export async function saveIceResume(input: {
  sessionId: string;
  turnId: string;
  task: string;
  steps: readonly IceToolStep[];
  previous?: IceResumeCheckpoint;
  now?: number;
}): Promise<void> {
  const rounds: IceResumeRound[] = [];
  const notes: string[] = [];
  if (input.previous?.sessionId === input.sessionId) {
    for (const round of input.previous.rounds ?? []) {
      if (round && typeof round.name === 'string' && typeof round.resultText === 'string') pushRound(rounds, round);
    }
    for (const note of input.previous.notes ?? []) pushNote(notes, note);
  }
  for (const step of input.steps) {
    if (step.status !== 'done' && step.status !== 'error') continue;
    const cap = capability(step.name);
    if (step.status === 'done' && cap?.readOnly === true && step.result?.ok === true) {
      const args = slimArgs(step.args);
      pushRound(rounds, {
        key: `${step.name}|${JSON.stringify(args)}`,
        name: step.name,
        title: step.title || cap.title || step.name,
        args,
        resultText: capResultText(step.result),
        ...(typeof step.durationMs === 'number' ? { durationMs: step.durationMs } : {})
      });
    } else {
      pushNote(notes, describeStep(step));
    }
  }
  while (rounds.length > MAX_ROUNDS) rounds.shift();
  while (rounds.length > 1) {
    const total = rounds.reduce((sum, round) => sum + round.resultText.length, 0);
    if (total <= MAX_STORED_CHARS) break;
    rounds.shift();
  }
  const trimmedNotes = notes.slice(-MAX_NOTES);
  if (!rounds.length && !trimmedNotes.length) return;
  const checkpoint: IceResumeCheckpoint = {
    v: 1,
    sessionId: input.sessionId,
    turnId: input.turnId,
    task: input.task.slice(0, 4000),
    createdAt: input.now ?? Date.now(),
    rounds,
    notes: trimmedNotes
  };
  await db.metadata.put({ key: resumeKey(input.sessionId), value: JSON.stringify(checkpoint) });
}

export async function readIceResume(sessionId: string, now = Date.now()): Promise<IceResumeCheckpoint | undefined> {
  const key = resumeKey(sessionId);
  try {
    const row = await db.metadata.get(key);
    if (!row?.value) return undefined;
    const parsed = JSON.parse(row.value) as Partial<IceResumeCheckpoint> | null;
    const valid = parsed && parsed.v === 1 && parsed.sessionId === sessionId && typeof parsed.turnId === 'string'
      && typeof parsed.task === 'string' && typeof parsed.createdAt === 'number'
      && Array.isArray(parsed.rounds) && Array.isArray(parsed.notes);
    const fresh = valid && now - parsed!.createdAt! <= ICE_RESUME_TTL_MS && parsed!.createdAt! <= now + 60_000;
    if (!fresh) {
      await db.metadata.delete(key);
      return undefined;
    }
    return parsed as IceResumeCheckpoint;
  } catch {
    return undefined;
  }
}

export async function clearIceResumeInTx(sessionId: string): Promise<void> {
  await db.metadata.delete(resumeKey(sessionId));
}

function messageTokens(messages: AiMessage[]): number {
  let total = 0;
  for (const message of messages) {
    const raw = message as unknown as { content?: unknown; tool_calls?: unknown };
    total += estimateTokensFromText(typeof raw.content === 'string' ? raw.content : JSON.stringify(raw.content ?? '')) + 4;
    if (raw.tool_calls) total += estimateTokensFromText(JSON.stringify(raw.tool_calls));
  }
  return total;
}

export function buildIceResume(
  checkpoint: IceResumeCheckpoint,
  opts: { contextWindow: number; includeTaskPrefix?: boolean }
): IceResumeBundle | undefined {
  const rounds = (checkpoint.rounds ?? []).filter((round) =>
    round && typeof round.name === 'string' && typeof round.resultText === 'string' && asRecord(round.args));
  const notes = (checkpoint.notes ?? []).filter((note) => typeof note === 'string' && note.trim());
  if (!rounds.length && !notes.length) return undefined;
  const budget = Math.max(MIN_BUDGET_TOKENS, Math.min(MAX_BUDGET_TOKENS, Math.floor(Math.max(8000, opts.contextWindow) * 0.2)));
  const items = rounds.map((round) => ({ round, content: round.resultText }));
  const buildMessages = (): AiMessage[] => {
    const messages: AiMessage[] = [];
    if (opts.includeTaskPrefix && checkpoint.task.trim()) messages.push({ role: 'user', content: checkpoint.task });
    items.forEach((item, index) => {
      const callId = `ice_resume_${index}`;
      const toolCall = {
        id: callId,
        type: 'function',
        function: { name: item.round.name.replace('.', '__'), arguments: JSON.stringify(item.round.args ?? {}) }
      };
      messages.push({ role: 'assistant', content: '', tool_calls: [toolCall] } as unknown as AiMessage);
      messages.push({ role: 'tool', tool_call_id: callId, content: item.content } as unknown as AiMessage);
    });
    return messages;
  };
  let messages = buildMessages();
  let tokens = messageTokens(messages);
  for (let i = 0; i < items.length && tokens > budget; i++) {
    if (items[i].content.length <= PREVIEW_CHARS + 80) continue;
    items[i].content = `${items[i].content.slice(0, PREVIEW_CHARS)}…（较早的读取结果已压缩，需要完整内容时请重新读取）`;
    messages = buildMessages();
    tokens = messageTokens(messages);
  }
  let omitted = 0;
  while (items.length > 1 && tokens > budget) {
    items.shift();
    omitted++;
    messages = buildMessages();
    tokens = messageTokens(messages);
  }
  while (tokens > budget && items[0] && items[0].content.length > 400) {
    items[0].content = `${items[0].content.slice(0, Math.max(400, budget * 2))}…（结果过长已截断）`;
    messages = buildMessages();
    tokens = messageTokens(messages);
  }
  const parts: string[] = [];
  if (omitted > 0) parts.push(`（更早的 ${omitted} 条读取步骤因长度限制已省略。）`);
  if (notes.length) parts.push(`上一轮被中断前已完成或尝试过的其他步骤：\n${notes.slice(-8).map((note) => `- ${note}`).join('\n')}`);
  parts.push('[宿主提示] 本轮附带同一任务上一轮被中断前的执行记录（只读工具结果见上文，其他步骤见上方列表）。若与本次输入相关，请直接复用，不要重复读取相同资料，也不要重复已经成功的写入步骤；如需继续写入，请先核对文件当前状态。');
  return { messages, note: parts.join('\n\n'), tokens };
}

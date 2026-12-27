import type { AiMessage } from '../ai';
import { estimateTokensFromText } from '../ai-providers';
import { db } from '../db';
import { iceTasksChanged } from '../events';
import { internalPrefix } from '../storage/api';
import type { IceToolStep } from '../types';
import { capability } from './manifest';

function collapseRepeatedDraftLines(text: string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let prevKey = '';
  let run = 0;
  for (const line of lines) {
    const key = line.replace(/\s+/g, '');
    if (key.length >= 6 && key.length <= 160 && key === prevKey) {
      run++;
      if (run >= 2) continue;
    } else if (key.length > 0) {
      prevKey = key;
      run = 1;
    }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

const KEY_PREFIX = `${internalPrefix}ice-resume:`;
const INDEX_KEY = `${internalPrefix}ice-resume-index`;
export const ICE_RESUME_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ROUNDS = 48;
const MAX_NOTES = 24;
const MAX_ROUND_CHARS = 80_000;
const MAX_STORED_CHARS = 360_000;
const MAX_DRAFT_CHARS = 120_000;
const MAX_DRAFT_STEPS = 80;
const MAX_INDEX_ENTRIES = 30;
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

export interface IceResumeDraftStep {
  name: string;
  title: string;
  status: IceToolStep['status'];
  durationMs?: number;
}

/** Partial answer and progress captured while a turn is still streaming. */
export interface IceResumeDraft {
  text: string;
  status: 'cancelled' | 'failed';
  updatedAt: number;
  contextTokens?: number;
  contextWindow?: number;
  steps?: IceResumeDraftStep[];
}

export interface IceResumeCheckpoint {
  v: 1;
  sessionId: string;
  turnId: string;
  task: string;
  createdAt: number;
  rounds: IceResumeRound[];
  notes: string[];
  draft?: IceResumeDraft;
  scope?: IceResumeScope;
}

export interface IceResumeScope {
  spaceId?: string;
  lessonId?: string;
  examPlanId?: string;
  articleId?: string;
}

export interface IceResumeBundle {
  messages: AiMessage[];
  note: string;
  tokens: number;
}

const SCOPE_KEYS = ['spaceId', 'lessonId', 'examPlanId', 'articleId'] as const;
const RESUME_SIMILARITY_THRESHOLD = 0.3;
const RESUME_INTENT = /继续|接着|刚才|上次|之前|中断|没做完|未完成|恢复|续写|补完|补全|写完|剩下的|剩余|没写完|还没(?:做完|写完|完成|弄完)|卡住|重试|再试|接着来|上一轮|上一条/;

function resumeKey(sessionId: string): string {
  return `${KEY_PREFIX}${sessionId}`;
}

function preservedResumeKey(sessionId: string, turnId: string): string {
  return `${resumeKey(sessionId)}#${encodeURIComponent(turnId)}`;
}

function sanitizeScope(value: unknown): IceResumeScope | undefined {
  const raw = asRecord(value);
  if (!raw) return undefined;
  const scope: IceResumeScope = {};
  for (const key of SCOPE_KEYS) {
    const item = raw[key];
    if (typeof item === 'string' && item.trim()) scope[key] = item.trim();
  }
  return Object.keys(scope).length ? scope : undefined;
}

export function resumeScopeCompatible(a?: IceResumeScope, b?: IceResumeScope): boolean {
  if (!a || !b) return true;
  for (const key of SCOPE_KEYS) {
    if (a[key] && b[key] && a[key] !== b[key]) return false;
  }
  return true;
}

export function resumeScopeMatchScore(a?: IceResumeScope, b?: IceResumeScope): number {
  if (!a || !b) return 0;
  let score = 0;
  for (const key of SCOPE_KEYS) {
    if (a[key] && b[key] && a[key] === b[key]) score++;
  }
  return score;
}

export function looksLikeResumeRequest(text: string): boolean {
  return RESUME_INTENT.test(text);
}

function resumeTokens(text: string): Set<string> {
  const lower = text.toLowerCase();
  const tokens = new Set<string>();
  for (const match of lower.matchAll(/[a-z0-9_]{2,}/g)) tokens.add(match[0]);
  for (const match of lower.matchAll(/[\u3400-\u4dbf\u4e00-\u9fff]+/g)) {
    const run = match[0];
    if (run.length === 1) tokens.add(run);
    else for (let i = 0; i < run.length - 1; i++) tokens.add(run.slice(i, i + 2));
  }
  return tokens;
}

export function resumeTaskSimilarity(a: string, b: string): number {
  const left = resumeTokens(a);
  const right = resumeTokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) {
    if (right.has(token)) shared++;
  }
  return shared / Math.min(left.size, right.size);
}

export function pickIceResumeCheckpoint(
  candidates: readonly IceResumeCheckpoint[],
  text: string,
  scope?: IceResumeScope
): IceResumeCheckpoint | undefined {
  const compatible = candidates.filter((checkpoint) => resumeScopeCompatible(checkpoint.scope, scope));
  const intent = looksLikeResumeRequest(text);
  const relevant = intent
    ? compatible
    : compatible.filter((checkpoint) => resumeTaskSimilarity(text, checkpoint.task) >= RESUME_SIMILARITY_THRESHOLD);
  if (!relevant.length) return undefined;
  return [...relevant].sort((a, b) => {
    const scopeDiff = resumeScopeMatchScore(b.scope, scope) - resumeScopeMatchScore(a.scope, scope);
    if (scopeDiff) return scopeDiff;
    const similarityDiff = resumeTaskSimilarity(text, b.task) - resumeTaskSimilarity(text, a.task);
    if (similarityDiff) return similarityDiff;
    return b.createdAt - a.createdAt;
  })[0];
}

interface IceResumeIndexEntry {
  sessionId: string;
  turnId: string;
  task: string;
  createdAt: number;
  scope?: IceResumeScope;
}

async function readResumeIndex(): Promise<IceResumeIndexEntry[]> {
  try {
    const row = await db.metadata.get(INDEX_KEY);
    if (!row?.value) return [];
    const parsed = JSON.parse(row.value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item): IceResumeIndexEntry[] => {
      const rec = asRecord(item);
      if (!rec || typeof rec.sessionId !== 'string' || typeof rec.turnId !== 'string'
        || typeof rec.task !== 'string' || typeof rec.createdAt !== 'number') return [];
      const scope = sanitizeScope(rec.scope);
      return [{
        sessionId: rec.sessionId,
        turnId: rec.turnId,
        task: rec.task,
        createdAt: rec.createdAt,
        ...(scope ? { scope } : {})
      }];
    });
  } catch {
    return [];
  }
}

async function writeResumeIndex(entries: IceResumeIndexEntry[]): Promise<void> {
  try {
    if (!entries.length) {
      await db.metadata.delete(INDEX_KEY);
      return;
    }
    await db.metadata.put({ key: INDEX_KEY, value: JSON.stringify(entries.slice(0, MAX_INDEX_ENTRIES)) });
  } catch {
    // The index is an accelerator for cross-session recovery; failures must not break saving.
  }
}

async function indexResume(entry: IceResumeIndexEntry): Promise<void> {
  const next = [
    entry,
    ...(await readResumeIndex()).filter(
      (item) => !(item.sessionId === entry.sessionId && item.turnId === entry.turnId)
    )
  ];
  await writeResumeIndex(next);
}

async function unindexResume(sessionId: string, turnId?: string): Promise<void> {
  const entries = await readResumeIndex();
  const next = entries.filter((item) =>
    item.sessionId !== sessionId || (turnId !== undefined && item.turnId !== turnId)
  );
  if (next.length !== entries.length) await writeResumeIndex(next);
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

function sanitizeDraft(value: unknown): IceResumeDraft | undefined {
  const raw = asRecord(value);
  if (!raw || typeof raw.text !== 'string' || typeof raw.updatedAt !== 'number') return undefined;
  const status = raw.status === 'cancelled' ? 'cancelled' : raw.status === 'failed' ? 'failed' : undefined;
  if (!status) return undefined;
  const steps = Array.isArray(raw.steps)
    ? raw.steps.flatMap((item): IceResumeDraftStep[] => {
        const step = asRecord(item);
        if (!step || typeof step.name !== 'string' || typeof step.title !== 'string') return [];
        const stepStatus = step.status;
        if (stepStatus !== 'running' && stepStatus !== 'done' && stepStatus !== 'error' && stepStatus !== 'cancelled') {
          return [];
        }
        return [{
          name: step.name,
          title: step.title,
          status: stepStatus,
          ...(typeof step.durationMs === 'number' && Number.isFinite(step.durationMs)
            ? { durationMs: step.durationMs }
            : {})
        }];
      }).slice(-MAX_DRAFT_STEPS)
    : [];
  const draft: IceResumeDraft = {
    text: collapseRepeatedDraftLines(raw.text.slice(0, MAX_DRAFT_CHARS)),
    status,
    updatedAt: raw.updatedAt,
    ...(typeof raw.contextTokens === 'number' && Number.isFinite(raw.contextTokens)
      ? { contextTokens: raw.contextTokens }
      : {}),
    ...(typeof raw.contextWindow === 'number' && Number.isFinite(raw.contextWindow)
      ? { contextWindow: raw.contextWindow }
      : {}),
    ...(steps.length ? { steps } : {})
  };
  return draft;
}

function parseCheckpointValue(
  raw: string | undefined,
  sessionId: string,
  now: number
): IceResumeCheckpoint | undefined {
  if (raw === undefined) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<IceResumeCheckpoint> | null;
    const valid = parsed && parsed.v === 1 && parsed.sessionId === sessionId && typeof parsed.turnId === 'string'
      && typeof parsed.task === 'string' && typeof parsed.createdAt === 'number'
      && Array.isArray(parsed.rounds) && Array.isArray(parsed.notes);
    const fresh = valid && now - parsed!.createdAt! <= ICE_RESUME_TTL_MS && parsed!.createdAt! <= now + 60_000;
    if (!fresh) return undefined;
    const draft = sanitizeDraft(parsed!.draft);
    const checkpoint = { ...(parsed as IceResumeCheckpoint) };
    if (draft) checkpoint.draft = draft;
    else delete checkpoint.draft;
    const scope = sanitizeScope(parsed!.scope);
    if (scope) checkpoint.scope = scope;
    else delete checkpoint.scope;
    return checkpoint;
  } catch {
    return undefined;
  }
}

async function preserveExistingCheckpoint(
  sessionId: string,
  nextTurnId: string,
  previous?: IceResumeCheckpoint
): Promise<void> {
  try {
    const base = resumeKey(sessionId);
    const row = await db.metadata.get(base);
    if (!row?.value) return;
    const parsed = parseCheckpointValue(row.value, sessionId, Date.now());
    if (!parsed || parsed.turnId === nextTurnId) return;
    if (previous && previous.sessionId === sessionId && previous.turnId === parsed.turnId) return;
    await db.metadata.put({ key: preservedResumeKey(sessionId, parsed.turnId), value: row.value });
    await indexResume({
      sessionId,
      turnId: parsed.turnId,
      task: parsed.task.slice(0, 160),
      createdAt: parsed.createdAt,
      ...(parsed.scope ? { scope: parsed.scope } : {})
    });
  } catch {
    // Preserving an unrelated unfinished checkpoint is best-effort.
  }
}

async function readSessionCheckpoints(sessionId: string, now: number): Promise<IceResumeCheckpoint[]> {
  const base = resumeKey(sessionId);
  let rows: Array<{ key: string; value?: string }>;
  try {
    rows = (await db.metadata.toArray()).filter(
      (row) => row.key === base || row.key.startsWith(`${base}#`)
    );
  } catch {
    return [];
  }
  const byTurn = new Map<string, IceResumeCheckpoint>();
  for (const row of rows) {
    const checkpoint = parseCheckpointValue(row.value, sessionId, now);
    if (!checkpoint) {
      let staleTurnId: string | undefined;
      try {
        const raw = asRecord(JSON.parse(row.value ?? 'null'));
        if (typeof raw?.turnId === 'string') staleTurnId = raw.turnId;
      } catch {
        staleTurnId = undefined;
      }
      try {
        await db.metadata.delete(row.key);
      } catch {
        // Ignore cleanup failures; the stale entry is skipped below.
      }
      if (staleTurnId) await unindexResume(sessionId, staleTurnId);
      continue;
    }
    const existing = byTurn.get(checkpoint.turnId);
    if (!existing || checkpoint.createdAt >= existing.createdAt) byTurn.set(checkpoint.turnId, checkpoint);
  }
  return [...byTurn.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export async function readSessionIceResumes(sessionId: string, now = Date.now()): Promise<IceResumeCheckpoint[]> {
  return readSessionCheckpoints(sessionId, now);
}

/** Keeps a local-only record of completed steps so a stopped turn can be continued after the next message. */
export async function saveIceResume(input: {
  sessionId: string;
  turnId: string;
  task: string;
  steps: readonly IceToolStep[];
  previous?: IceResumeCheckpoint;
  draft?: IceResumeDraft;
  scope?: IceResumeScope;
  now?: number;
}): Promise<void> {
  const rounds: IceResumeRound[] = [];
  const notes: string[] = [];
  const sameTurn = input.previous?.sessionId === input.sessionId && input.previous.turnId === input.turnId;
  if (input.previous) {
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
  const draft = input.draft
    ? sanitizeDraft(input.draft)
    : sameTurn && input.previous?.draft
      ? sanitizeDraft(input.previous.draft)
      : undefined;
  if (!rounds.length && !trimmedNotes.length && !draft?.text.trim() && !draft?.steps?.length) return;
  const scope = sanitizeScope(input.scope);
  const checkpoint: IceResumeCheckpoint = {
    v: 1,
    sessionId: input.sessionId,
    turnId: input.turnId,
    task: input.task.slice(0, 4000),
    createdAt: input.now ?? Date.now(),
    rounds,
    notes: trimmedNotes,
    ...(draft ? { draft } : {}),
    ...(scope ? { scope } : {})
  };
  await preserveExistingCheckpoint(input.sessionId, input.turnId, input.previous);
  await db.metadata.put({ key: resumeKey(input.sessionId), value: JSON.stringify(checkpoint) });
  await indexResume({
    sessionId: input.sessionId,
    turnId: input.turnId,
    task: checkpoint.task.slice(0, 160),
    createdAt: checkpoint.createdAt,
    ...(scope ? { scope } : {})
  });
  iceTasksChanged.emit();
}

export async function readIceResume(sessionId: string, now = Date.now()): Promise<IceResumeCheckpoint | undefined> {
  const checkpoints = await readSessionCheckpoints(sessionId, now);
  return checkpoints[0];
}

export async function clearIceResumeInTx(sessionId: string, turnId?: string): Promise<void> {
  const base = resumeKey(sessionId);
  if (turnId !== undefined) {
    await db.metadata.delete(preservedResumeKey(sessionId, turnId));
    try {
      const row = await db.metadata.get(base);
      if (row?.value) {
        const raw = asRecord(JSON.parse(row.value));
        if (raw?.turnId === turnId) await db.metadata.delete(base);
      }
    } catch {
      // A malformed primary entry is left for normal expiry cleanup.
    }
    await unindexResume(sessionId, turnId);
    iceTasksChanged.emit();
    return;
  }
  const rows = await db.metadata.toArray();
  const keys = rows
    .filter((row) => row.key === base || row.key.startsWith(`${base}#`))
    .map((row) => row.key);
  if (keys.length) await db.metadata.bulkDelete(keys);
  await unindexResume(sessionId);
  iceTasksChanged.emit();
}

/** All still-fresh interrupted Ice tasks, newest first, for cross-session recovery. */
export async function listIceResumes(now = Date.now()): Promise<IceResumeCheckpoint[]> {
  const entries = await readResumeIndex();
  const bySession = new Map<string, IceResumeCheckpoint[]>();
  const checkpoints = new Map<string, IceResumeCheckpoint>();
  for (const entry of entries) {
    let sessionCheckpoints = bySession.get(entry.sessionId);
    if (!sessionCheckpoints) {
      sessionCheckpoints = await readSessionCheckpoints(entry.sessionId, now);
      bySession.set(entry.sessionId, sessionCheckpoints);
    }
    const checkpoint = sessionCheckpoints.find((item) => item.turnId === entry.turnId);
    if (checkpoint) checkpoints.set(`${checkpoint.sessionId}|${checkpoint.turnId}`, checkpoint);
  }
  return [...checkpoints.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export async function readLatestIceResume(
  now = Date.now(),
  excludeSessionId?: string,
  scope?: IceResumeScope
): Promise<IceResumeCheckpoint | undefined> {
  const candidates = (await listIceResumes(now)).filter(
    (checkpoint) => checkpoint.sessionId !== excludeSessionId && resumeScopeCompatible(checkpoint.scope, scope)
  );
  if (!scope) return candidates[0];
  return candidates
    .map((checkpoint) => ({ checkpoint, score: resumeScopeMatchScore(checkpoint.scope, scope) }))
    .sort((a, b) => b.score - a.score || b.checkpoint.createdAt - a.checkpoint.createdAt)[0]?.checkpoint;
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
  opts: { contextWindow: number; includeTaskPrefix?: boolean; fromOtherSession?: boolean }
): IceResumeBundle | undefined {
  const rounds = (checkpoint.rounds ?? []).filter((round) =>
    round && typeof round.name === 'string' && typeof round.resultText === 'string' && asRecord(round.args));
  const notes = (checkpoint.notes ?? []).filter((note) => typeof note === 'string' && note.trim());
  const draftText = typeof checkpoint.draft?.text === 'string' ? checkpoint.draft.text.trim() : '';
  if (!rounds.length && !notes.length && !draftText) return undefined;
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
  if (draftText) {
    parts.push('上一轮在中断前已经生成了一部分回答，并保留在对话历史中（见上一条助手消息）。请在这部分内容的基础上继续完成剩余部分，不要重复已经输出的开头，也不要重复已经成功的操作。');
  }
  if (rounds.length || notes.length) {
    const source = opts.fromOtherSession ? '另一个会话中未完成任务的' : '同一任务上一轮被中断前的';
    parts.push(`[宿主提示] 本轮附带${source}执行记录（只读工具结果见上文，其他步骤见上方列表）。若与本次输入相关，请直接复用，不要重复读取相同资料，也不要重复已经成功的写入步骤；如需继续写入，请先核对文件当前状态。`);
  } else if (draftText) {
    parts.push('[宿主提示] 上一轮在生成回答时被中断，没有可复用的工具执行记录；请从已保留的部分回答继续完成。');
  }
  return { messages, note: parts.join('\n\n'), tokens };
}

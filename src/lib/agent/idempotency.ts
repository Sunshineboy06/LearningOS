import { getArticle } from '../articles';
import { db } from '../db';
import { listExamSheets } from '../exam-plans-store';
import { getFlashcard } from '../flashcards';
import { getNote } from '../notes-store';
import { internalPrefix } from '../storage/api';
import { sha256Hex } from '../study-utils';
import type { AgentStudyTool, StudyResult } from '../types';

const IDEM_KEY_PREFIX = `${internalPrefix}agent-idem:`;
const MAX_LEDGER_ENTRIES = 40;

export interface AgentCommitRecord {
  turnKey: string;
  actionKey: string;
  slotKey?: string;
  tool: AgentStudyTool;
  result: StudyResult;
  committedAt: number;
  completed: boolean;
}

const activeSessionTurns = new Set<string>();

/**
 * Ensures at most one active agent turn runs per chat session in the current instance,
 * preventing concurrent double-clicks from duplicating persistent writes.
 */
export function acquireSessionTurnGuard(sessionId: string): () => void {
  if (activeSessionTurns.has(sessionId)) {
    throw new Error('当前对话正在处理上一条请求，请稍候或先停止。');
  }
  activeSessionTurns.add(sessionId);
  let released = false;
  return () => {
    if (!released) {
      released = true;
      activeSessionTurns.delete(sessionId);
    }
  };
}

export function idempotencyMetaKey(sessionId: string): string {
  return `${IDEM_KEY_PREFIX}${sessionId}`;
}

export async function computeTurnKey(input: {
  sessionId: string;
  prevAssistantId: string;
  content: string;
  quoteMessageId?: string;
  quoteText?: string;
  outlineId?: string;
  examScope?: string;
  lessonId?: string;
}): Promise<string> {
  const normalized = JSON.stringify([
    input.sessionId,
    input.prevAssistantId,
    input.content.replace(/\s+/g, ' ').trim(),
    input.quoteMessageId ?? '',
    (input.quoteText ?? '').replace(/\s+/g, ' ').trim(),
    input.outlineId ?? '',
    input.examScope ?? '',
    input.lessonId ?? ''
  ]);
  return sha256Hex(new TextEncoder().encode(normalized).buffer);
}

export async function computeActionKey(
  tool: AgentStudyTool,
  targetId: string,
  canonicalPayload: unknown
): Promise<string> {
  const raw = JSON.stringify([tool, targetId, canonicalPayload]);
  return sha256Hex(new TextEncoder().encode(raw).buffer);
}

async function readLedger(sessionId: string): Promise<AgentCommitRecord[]> {
  const row = await db.metadata.get(idempotencyMetaKey(sessionId));
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? (parsed as AgentCommitRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeLedger(sessionId: string, entries: AgentCommitRecord[]): Promise<void> {
  const trimmed = entries.slice(-MAX_LEDGER_ENTRIES);
  if (trimmed.length === 0) {
    await db.metadata.delete(idempotencyMetaKey(sessionId));
    return;
  }
  await db.metadata.put({ key: idempotencyMetaKey(sessionId), value: JSON.stringify(trimmed) });
}

async function isResultAlive(result: StudyResult, examPlanId?: string): Promise<boolean> {
  switch (result.kind) {
    case 'note':
      return Boolean(await getNote(result.id));
    case 'card':
      return Boolean(await getFlashcard(result.id));
    case 'outline': {
      if (!examPlanId) return false;
      const sheets = await listExamSheets(examPlanId);
      return sheets.some((s) => s.id === result.id);
    }
    case 'practice': {
      if (!result.questionIds.length) return false;
      const plan = await db.examPlans.get(result.planId);
      if (!plan || plan.deletedAt !== undefined) return false;
      const rows = await db.questionBank.bulkGet(result.questionIds);
      return rows.every((q) => Boolean(q && q.deletedAt === undefined));
    }
    case 'article': {
      const article = await getArticle(result.id);
      return Boolean(article && article.deletedAt === undefined);
    }
    case 'wrong': {
      const wrong = await db.wrongQuestions.get(result.id);
      return Boolean(wrong && wrong.deletedAt === undefined);
    }
    case 'evidence':
    case 'web_excerpt':
      return false;
    case 'coach_handoff':
      return Boolean(await db.englishCoachSessions.get(result.sessionId));
    case 'study_task': {
      const task = await db.studyTasks.get(result.id);
      if (result.action === 'cancelled') {
        return Boolean(task && task.deletedAt !== undefined);
      }
      return Boolean(task && task.deletedAt === undefined);
    }
  }
}

/**
 * Finds a committed write matching the exact turnKey (session + preceding assistant id + user
 * request) and actionKey, covering both failed-save retries and exact withdraw-and-resend retries.
 * Subsequent turns advance prevAssistantId (new turnKey), so next-turn requests like "再来一版"
 * never collide. Deleted or deactivated targets are purged and never reused.
 */
export async function findReusableCommit(
  sessionId: string,
  turnKey: string,
  actionKey: string,
  examPlanId?: string,
  slotKey?: string
): Promise<AgentCommitRecord | undefined> {
  const entries = await readLedger(sessionId);
  let idx = entries.findIndex(
    (entry) => entry.turnKey === turnKey && entry.actionKey === actionKey
  );
  if (idx < 0 && slotKey) {
    idx = entries.findIndex(
      (entry) => entry.turnKey === turnKey && entry.slotKey === slotKey && !entry.completed
    );
  }
  if (idx < 0) return undefined;
  const hit = entries[idx];
  const alive = await isResultAlive(hit.result, examPlanId);
  if (!alive) {
    const next = [...entries.slice(0, idx), ...entries.slice(idx + 1)];
    await writeLedger(sessionId, next);
    return undefined;
  }
  return hit;
}

/** Records a pending commit inside an already-open rw transaction that includes db.metadata. */
export async function recordPendingCommitInTx(
  sessionId: string,
  record: Omit<AgentCommitRecord, 'committedAt' | 'completed'>
): Promise<void> {
  const entries = await readLedger(sessionId);
  const filtered = entries.filter(
    (e) =>
      !(
        e.turnKey === record.turnKey &&
        (e.actionKey === record.actionKey || (record.slotKey && e.slotKey === record.slotKey && !e.completed))
      )
  );
  filtered.push({
    ...record,
    committedAt: Date.now(),
    completed: false
  });
  await writeLedger(sessionId, filtered);
}

export async function recordPendingCommit(
  sessionId: string,
  record: Omit<AgentCommitRecord, 'committedAt' | 'completed'>
): Promise<void> {
  await db.transaction('rw', db.metadata, async () => {
    await recordPendingCommitInTx(sessionId, record);
  });
}

/** Must be invoked inside the same rw Dexie transaction that commits the assistant ChatMessage. */
export async function markTurnCompletedInTx(sessionId: string, turnKey: string): Promise<void> {
  const entries = await readLedger(sessionId);
  if (!entries.some((e) => !e.completed && e.turnKey === turnKey)) return;
  const next = entries.map((e) => (e.turnKey === turnKey ? { ...e, completed: true } : e));
  await writeLedger(sessionId, next);
}

export async function clearSessionIdempotencyInTx(sessionId: string): Promise<void> {
  await db.metadata.delete(idempotencyMetaKey(sessionId));
}

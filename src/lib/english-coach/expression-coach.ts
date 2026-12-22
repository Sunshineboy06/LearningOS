import { db } from '../db';
import { listExpressions, recordSkillEvidence, saveExpression } from '../english-store';
import { englishCoachChanged as changed } from '../events';
import { sha256Hex } from '../study-utils';
import type {
  EnglishCoachActionResult,
  EnglishCoachConfirmActionOptions,
  EnglishCoachPendingAction,
  EnglishCoachSessionDetail,
  Expression
} from '../types';
import {
  getEnglishCoachSession,
  isProposalHandledInTx,
  markProposalHandledInTx,
  setPendingAction
} from './store';
import { nextStamp } from './shared';

const PROPOSAL_TTL_MS = 30 * 60 * 1000;

export async function computePendingActionHash(
  sessionId: string,
  payload: Record<string, unknown>
): Promise<string> {
  const canonical = JSON.stringify([
    sessionId,
    typeof payload.text === 'string' ? payload.text.trim() : '',
    typeof payload.meaning === 'string' ? payload.meaning.trim() : '',
    typeof payload.example === 'string' ? payload.example.trim() : '',
    typeof payload.source === 'string' ? payload.source : 'reading',
    typeof payload.sourceId === 'string' ? payload.sourceId : '',
    typeof payload.term === 'string' ? payload.term.trim() : '',
    typeof payload.dimension === 'string' ? payload.dimension : ''
  ]);
  return sha256Hex(new TextEncoder().encode(canonical).buffer);
}

export async function queryExpressions(query?: string): Promise<Expression[]> {
  return listExpressions(query);
}

export async function proposeSaveExpression(
  sessionId: string,
  input: {
    text: string;
    meaning?: string;
    example?: string;
    source?: Expression['source'];
    sourceId?: string;
    taskId?: string | null;
    materialId?: string | null;
  }
): Promise<EnglishCoachPendingAction> {
  const cleanText = input.text.trim();
  if (!cleanText) throw new Error('表达内容不能为空');
  const payload: Record<string, unknown> = {
    text: cleanText,
    ...(input.meaning ? { meaning: input.meaning.trim() } : {}),
    ...(input.example ? { example: input.example.trim() } : {}),
    source: input.source ?? 'reading',
    ...(input.sourceId ? { sourceId: input.sourceId } : {})
  };
  const now = Date.now();
  const contentHash = await computePendingActionHash(sessionId, payload);
  const action: EnglishCoachPendingAction = {
    id: crypto.randomUUID(),
    sessionId,
    taskId: input.taskId ?? null,
    materialId: input.materialId ?? null,
    contentHash,
    expiresAt: now + PROPOSAL_TTL_MS,
    status: 'pending',
    kind: 'save_expression',
    title: `收藏表达「${cleanText}」`,
    description: input.meaning ? `${cleanText}：${input.meaning}` : cleanText,
    payload,
    createdAt: now
  };
  await setPendingAction(sessionId, action);
  return action;
}

export async function applySaveExpression(input: {
  text: string;
  meaning?: string;
  example?: string;
  source?: Expression['source'];
  sourceId?: string;
}): Promise<Expression> {
  const cleanText = input.text.trim();
  const normalized = cleanText.toLowerCase().replace(/\s+/g, ' ');
  const existing = (await listExpressions(cleanText)).find(
    (item) => item.text.trim().toLowerCase().replace(/\s+/g, ' ') === normalized
  );
  if (existing) return existing;
  return saveExpression({
    text: cleanText,
    ...(input.meaning ? { meaning: input.meaning.trim() } : {}),
    ...(input.example ? { example: input.example.trim() } : {}),
    source: input.source ?? 'reading',
    ...(input.sourceId ? { sourceId: input.sourceId } : {})
  });
}

export async function resolvePendingCoachAction(
  sessionId: string,
  proposalId: string,
  approved: boolean,
  opts: EnglishCoachConfirmActionOptions = {}
): Promise<EnglishCoachActionResult> {
  type Verdict =
    | { kind: 'early'; reason: NonNullable<EnglishCoachActionResult['reason']>; message: string }
    | { kind: 'apply'; action: EnglishCoachPendingAction };

  // Pre-compute expected SHA-256 hash OUTSIDE the Dexie transaction so WebCrypto microtasks
  // never trigger Dexie PrematureCommitError while the transaction still re-verifies payload equality atomically.
  const preSession = await db.englishCoachSessions.get(sessionId);
  const preAction = preSession?.pendingActions?.find((a) => a.id === proposalId);
  const preCanonical = preAction ? JSON.stringify(preAction.payload) : '';
  const preExpectedHash = preAction ? await computePendingActionHash(sessionId, preAction.payload) : '';

  const verdict = await db.transaction('rw', [db.englishCoachSessions, db.metadata], async (): Promise<Verdict> => {
    const session = await db.englishCoachSessions.get(sessionId);
    if (!session) throw new Error('找不到该会话');

    if (await isProposalHandledInTx(sessionId, proposalId)) {
      return {
        kind: 'early',
        reason: 'already_handled',
        message: '该确认项已处理，未重复写入。'
      };
    }

    const current = Array.isArray(session.pendingActions) ? session.pendingActions : [];
    const action = current.find((a) => a.id === proposalId);
    if (!action) {
      const otherSessions = await db.englishCoachSessions.toArray();
      const livesElsewhere = otherSessions.some(
        (s) => s.id !== sessionId && Array.isArray(s.pendingActions) && s.pendingActions.some((a) => a.id === proposalId)
      );
      if (livesElsewhere) {
        return {
          kind: 'early',
          reason: 'session_mismatch',
          message: '该确认项不属于当前会话，已拒绝写入。'
        };
      }
      return {
        kind: 'early',
        reason: 'not_found',
        message: '该确认项已处理或已过期。'
      };
    }

    const removeAndMark = async () => {
      const now = nextStamp(session.updatedAt);
      const next = current.filter((a) => a.id !== proposalId);
      await db.englishCoachSessions.put({ ...session, pendingActions: next, updatedAt: now });
      await markProposalHandledInTx(sessionId, proposalId);
    };

    if (action.sessionId && action.sessionId !== sessionId) {
      await removeAndMark();
      return {
        kind: 'early',
        reason: 'session_mismatch',
        message: '该确认项不属于当前会话，已拒绝写入。'
      };
    }

    if (action.expiresAt !== undefined && Date.now() > action.expiresAt) {
      await removeAndMark();
      return {
        kind: 'early',
        reason: 'expired',
        message: '该确认项已过期，未写入表达库。'
      };
    }

    const payloadChangedDuringTx = !preAction || JSON.stringify(action.payload) !== preCanonical;
    const payloadText = typeof action.payload.text === 'string' ? action.payload.text.trim() : '';
    const hashTampered =
      payloadChangedDuringTx ||
      (action.contentHash !== undefined && action.contentHash !== preExpectedHash) ||
      (opts.expectedContentHash !== undefined && opts.expectedContentHash !== preExpectedHash) ||
      (opts.expectedText !== undefined && opts.expectedText.trim() !== payloadText);
    if (hashTampered) {
      await removeAndMark();
      return {
        kind: 'early',
        reason: 'tampered',
        message: '待确认内容已变化或校验未通过，已拒绝写入。'
      };
    }

    await removeAndMark();

    if (!approved) {
      return {
        kind: 'early',
        reason: 'rejected',
        message: `已取消「${action.title}」，未做任何写入。`
      };
    }

    return { kind: 'apply', action };
  });

  changed.emit();

  if (verdict.kind === 'early') {
    const detail = (await getEnglishCoachSession(sessionId))!;
    return {
      approved,
      applied: false,
      proposalId,
      reason: verdict.reason,
      message: verdict.message,
      detail
    };
  }

  const { action } = verdict;
  if (action.kind === 'save_expression') {
    const p = action.payload;
    const text = typeof p.text === 'string' ? p.text : '';
    if (!text.trim()) {
      const detail = (await getEnglishCoachSession(sessionId))!;
      return {
        approved: true,
        applied: false,
        proposalId,
        reason: 'tampered',
        message: '表达内容无效，未写入表达库。',
        detail
      };
    }
    const saved = await applySaveExpression({
      text,
      meaning: typeof p.meaning === 'string' ? p.meaning : undefined,
      example: typeof p.example === 'string' ? p.example : undefined,
      source: (typeof p.source === 'string' ? p.source : 'reading') as Expression['source'],
      sourceId: typeof p.sourceId === 'string' ? p.sourceId : undefined
    });
    const detail = (await getEnglishCoachSession(sessionId))!;
    return {
      approved: true,
      applied: true,
      proposalId,
      reason: 'approved',
      expressionId: saved.id,
      message: `已将「${saved.text}」保存到你的个人表达库。`,
      detail
    };
  }

  if (action.kind === 'record_skill_evidence') {
    const p = action.payload;
    const term = typeof p.term === 'string' ? p.term : '';
    const dim = (typeof p.dimension === 'string' ? p.dimension : 'write') as 'read' | 'listen' | 'write' | 'speak';
    const correct = p.correct !== false;
    if (term.trim()) await recordSkillEvidence(term, dim, correct);
    const detail = (await getEnglishCoachSession(sessionId))!;
    return {
      approved: true,
      applied: true,
      proposalId,
      reason: 'approved',
      message: `已记录「${term}」的练习证据。`,
      detail
    };
  }

  const detail = (await getEnglishCoachSession(sessionId))!;
  return {
    approved: true,
    applied: false,
    proposalId,
    reason: 'approved',
    message: '已确认操作。',
    detail
  };
}

/**
 * Evaluate whether a learner sentence actively uses target expressions from their expression bank.
 */
export function checkExpressionUsage(
  sentence: string,
  targetExpressions: Expression[]
): { used: Expression[]; missed: Expression[] } {
  const lower = sentence.toLowerCase();
  const used: Expression[] = [];
  const missed: Expression[] = [];
  for (const expr of targetExpressions) {
    const norm = expr.text.trim().toLowerCase();
    if (!norm) continue;
    // Match whole phrase or key content stems (>= 4 chars) when inflected
    if (lower.includes(norm)) {
      used.push(expr);
      continue;
    }
    const words = norm.split(/\s+/).filter((w) => w.length >= 3);
    if (words.length >= 2 && words.every((w) => lower.includes(w.slice(0, Math.max(3, w.length - 2))))) {
      used.push(expr);
    } else {
      missed.push(expr);
    }
  }
  return { used, missed };
}

export async function recordExpressionPracticeEvidence(
  detail: EnglishCoachSessionDetail,
  usedExpressions: Expression[]
): Promise<void> {
  if (detail.session.preferences?.allowSaveEvidence === false) return;
  for (const expr of usedExpressions) {
    await recordSkillEvidence(expr.text, 'write', true);
  }
}

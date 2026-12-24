import type { ChatAttachment, ChatMessage, IceDeskTurnView } from '../../../lib';

export const ICE_DESK_SESSION_KEY = 'lo:ice-desk:session';

export interface RestoredDeskTurn {
  turn: IceDeskTurnView;
  priorRows: ChatMessage[];
  attachments: ChatAttachment[];
}

/** Restores the last user/assistant pair when generation was interrupted before completion. */
export function findInterruptedDeskTurn(
  sessionId: string,
  rows: readonly ChatMessage[]
): RestoredDeskTurn | undefined {
  if (rows.length < 2) return undefined;
  const last = rows[rows.length - 1];
  if (!last || last.role !== 'assistant' || !last.status || last.status === 'complete') return undefined;
  let userIndex = -1;
  for (let i = rows.length - 2; i >= 0; i -= 1) {
    const candidate = rows[i];
    if (!candidate) continue;
    if (candidate.role === 'user') {
      if (!last.turnId || !candidate.turnId || candidate.turnId === last.turnId) userIndex = i;
      break;
    }
    if (candidate.role === 'assistant') break;
  }
  if (userIndex < 0) return undefined;
  const user = rows[userIndex]!;
  const cancelled = last.status === 'cancelled';
  const turn: IceDeskTurnView = {
    sessionId,
    turnId: last.turnId ?? user.turnId ?? user.id,
    userText: user.content,
    assistantText: last.content,
    phase: cancelled ? 'stopped' : 'error',
    statusText: cancelled ? '已停止，保留已生成的部分' : '已中断，保留已生成的部分',
    ...(user.createdAt !== undefined ? { startedAt: user.createdAt } : {}),
    ...(last.turnMetrics ? { turnMetrics: last.turnMetrics } : {}),
    ...(last.turnMetrics?.contextTokens !== undefined ? { contextTokens: last.turnMetrics.contextTokens } : {}),
    ...(last.turnMetrics?.contextWindow !== undefined ? { contextWindow: last.turnMetrics.contextWindow } : {})
  };
  const attachments = (user.attachments ?? []).filter((item) => item.kind === 'file');
  return { turn, priorRows: rows.slice(0, userIndex), attachments };
}

export function readRememberedDeskSession(): string | undefined {
  try {
    return localStorage.getItem(ICE_DESK_SESSION_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberDeskSession(sessionId: string | undefined): void {
  try {
    if (sessionId) localStorage.setItem(ICE_DESK_SESSION_KEY, sessionId);
    else localStorage.removeItem(ICE_DESK_SESSION_KEY);
  } catch {
    // Storage may be unavailable; recovery is best-effort.
  }
}

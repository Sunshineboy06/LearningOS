import type { IceDeskPatch, IceDeskSnapshot } from '../../../lib';

/**
 * Applies a main-window patch to a pet/panel snapshot. Patches from an older epoch, a
 * non-increasing seq, or a finished/replaced turn are ignored so late events can never
 * overwrite the current conversation.
 */
export function applyIceDeskPatch(
  current: IceDeskSnapshot | null,
  patch: IceDeskPatch
): IceDeskSnapshot | null {
  if (!current) {
    if (patch.kind !== 'snapshot') return null;
    return patch.snapshot.epoch === patch.epoch && patch.snapshot.seq === patch.seq
      ? patch.snapshot
      : null;
  }
  if (patch.epoch < current.epoch) return null;
  if (patch.epoch > current.epoch) {
    if (patch.kind !== 'snapshot') return null;
    return patch.snapshot.epoch === patch.epoch && patch.snapshot.seq === patch.seq
      ? patch.snapshot
      : null;
  }
  if (patch.seq <= current.seq) return null;

  switch (patch.kind) {
    case 'snapshot':
      return patch.snapshot.epoch === patch.epoch && patch.snapshot.seq === patch.seq
        ? patch.snapshot
        : null;
    case 'turn_text': {
      const turn = current.activeTurn;
      if (!turn || turn.sessionId !== patch.sessionId || turn.turnId !== patch.turnId) return null;
      return { ...current, seq: patch.seq, activeTurn: { ...turn, assistantText: patch.text } };
    }
    case 'turn_reasoning': {
      const turn = current.activeTurn;
      if (!turn || turn.sessionId !== patch.sessionId || turn.turnId !== patch.turnId) return null;
      return { ...current, seq: patch.seq, activeTurn: { ...turn, reasoning: patch.text } };
    }
    case 'turn_phase': {
      const turn = current.activeTurn;
      if (!turn || turn.sessionId !== patch.sessionId || turn.turnId !== patch.turnId) return null;
      return {
        ...current,
        seq: patch.seq,
        activeTurn: { ...turn, phase: patch.phase, statusText: patch.statusText }
      };
    }
    case 'approval':
      return { ...current, seq: patch.seq, pendingApproval: patch.approval };
    case 'panel':
      return { ...current, seq: patch.seq, panelOpen: patch.panelOpen, surface: patch.surface };
    case 'motion':
      return {
        ...current,
        seq: patch.seq,
        motion: patch.motion,
        ...(patch.notice !== undefined ? { notice: patch.notice } : {})
      };
    default:
      return null;
  }
}
import { describe, expect, it } from 'vitest';
import type { IceDeskPatch, IceDeskSnapshot } from '../../../lib';
import { applyIceDeskPatch } from './iceDeskState';

function base(epoch = 1, seq = 5): IceDeskSnapshot {
  return {
    epoch,
    seq,
    surface: 'float',
    panelOpen: true,
    motion: 'idle',
    sessionId: 's1',
    activeTurn: {
      sessionId: 's1',
      turnId: 't1',
      userText: '问题',
      assistantText: '',
      phase: 'streaming'
    }
  };
}

describe('applyIceDeskPatch', () => {
  it('accepts only a matching snapshot as the first state', () => {
    const snapshot = base();
    expect(
      applyIceDeskPatch(null, { epoch: 1, seq: 5, kind: 'snapshot', snapshot })
    ).toEqual(snapshot);
    expect(
      applyIceDeskPatch(null, { epoch: 1, seq: 5, kind: 'motion', motion: 'talk' })
    ).toBeNull();
    expect(
      applyIceDeskPatch(null, {
        epoch: 2,
        seq: 6,
        kind: 'snapshot',
        snapshot: base(1, 6)
      })
    ).toBeNull();
  });

  it('drops stale epochs and non-increasing sequence numbers', () => {
    const current = base();
    expect(applyIceDeskPatch(current, { epoch: 0, seq: 9, kind: 'motion', motion: 'talk' })).toBeNull();
    expect(applyIceDeskPatch(current, { epoch: 1, seq: 5, kind: 'motion', motion: 'talk' })).toBeNull();
    expect(applyIceDeskPatch(current, { epoch: 1, seq: 4, kind: 'motion', motion: 'talk' })).toBeNull();
    expect(applyIceDeskPatch(current, { epoch: 2, seq: 9, kind: 'motion', motion: 'talk' })).toBeNull();
    expect(
      applyIceDeskPatch(current, { epoch: 2, seq: 9, kind: 'snapshot', snapshot: base(2, 9) })
    ).toEqual(base(2, 9));
  });

  it('updates only the matching live turn and ignores text from an older turn', () => {
    const current = base();
    const next = applyIceDeskPatch(current, {
      epoch: 1,
      seq: 6,
      kind: 'turn_text',
      sessionId: 's1',
      turnId: 't1',
      text: '完整正文'
    });
    expect(next?.activeTurn?.assistantText).toBe('完整正文');
    expect(next?.seq).toBe(6);

    expect(
      applyIceDeskPatch(next, {
        epoch: 1,
        seq: 7,
        kind: 'turn_text',
        sessionId: 's1',
        turnId: 't-old',
        text: '迟到正文'
      })
    ).toBeNull();
    expect(next?.activeTurn?.assistantText).toBe('完整正文');
  });

  it('updates phase, approval, panel and motion patches with increasing seq', () => {
    let current = base();
    const patches: IceDeskPatch[] = [
      {
        epoch: 1,
        seq: 6,
        kind: 'turn_phase',
        sessionId: 's1',
        turnId: 't1',
        phase: 'done',
        statusText: '已完成'
      },
      {
        epoch: 1,
        seq: 7,
        kind: 'approval',
        approval: {
          approvalId: 'a1',
          requestId: 'r1',
          sessionId: 's1',
          turnId: 't1',
          capability: 'notes.create',
          title: '创建笔记',
          params: { title: '极限' }
        }
      },
      { epoch: 1, seq: 8, kind: 'panel', panelOpen: false, surface: 'page' },
      { epoch: 1, seq: 9, kind: 'motion', motion: 'done', notice: 'done' }
    ];
    for (const patch of patches) {
      current = applyIceDeskPatch(current, patch)!;
    }
    expect(current.activeTurn?.phase).toBe('done');
    expect(current.pendingApproval?.approvalId).toBe('a1');
    expect(current.panelOpen).toBe(false);
    expect(current.surface).toBe('page');
    expect(current.motion).toBe('done');
    expect(current.notice).toBe('done');
    const cleared = applyIceDeskPatch(current, { epoch: 1, seq: 10, kind: 'approval' });
    expect(cleared?.pendingApproval).toBeUndefined();
  });
});
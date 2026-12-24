import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChatMessage } from '../../../lib';
import {
  ICE_DESK_SESSION_KEY,
  findInterruptedDeskTurn,
  readRememberedDeskSession,
  rememberDeskSession
} from './iceDeskRecovery';

function row(overrides: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'role' | 'content'>): ChatMessage {
  return {
    sessionId: 's1',
    turnId: 't1',
    createdAt: 100,
    ...overrides
  } as ChatMessage;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe('iceDeskRecovery', () => {
  it('restores a failed partial assistant answer with usage, prior rows and file attachments', () => {
    const rows: ChatMessage[] = [
      row({ id: 'old-u', role: 'user', content: '上一问', turnId: 't0', createdAt: 1 }),
      row({ id: 'old-a', role: 'assistant', content: '上一答', turnId: 't0', status: 'complete', createdAt: 2 }),
      row({
        id: 'u1',
        role: 'user',
        content: '帮我生成讲义',
        createdAt: 10,
        attachments: [
          { kind: 'image', mime: 'image/png', assetId: 'img-1' },
          { kind: 'file', mime: 'text/plain', name: '笔记.md', workspacePath: '笔记.md' }
        ]
      }),
      row({
        id: 'a1',
        role: 'assistant',
        content: '讲义前半部分…',
        status: 'failed',
        createdAt: 11,
        turnMetrics: {
          totalMs: 2400,
          modelCalls: 2,
          toolCalls: 3,
          succeededTools: 2,
          failedTools: 1,
          cancelledTools: 0,
          contextTokens: 12_000,
          contextWindow: 128_000,
          usage: { known: false }
        }
      })
    ];
    const restored = findInterruptedDeskTurn('s1', rows);
    expect(restored?.turn).toMatchObject({
      sessionId: 's1',
      turnId: 't1',
      userText: '帮我生成讲义',
      assistantText: '讲义前半部分…',
      phase: 'error',
      statusText: '已中断，保留已生成的部分',
      startedAt: 10,
      contextTokens: 12_000,
      contextWindow: 128_000,
      turnMetrics: { toolCalls: 3, succeededTools: 2, failedTools: 1 }
    });
    expect(restored?.priorRows.map((item) => item.id)).toEqual(['old-u', 'old-a']);
    expect(restored?.attachments).toMatchObject([
      { kind: 'file', name: '笔记.md', workspacePath: '笔记.md' }
    ]);
  });

  it('renders cancelled answers as stopped and ignores completed or mismatched turns', () => {
    const cancelled = findInterruptedDeskTurn('s1', [
      row({ id: 'u1', role: 'user', content: '问题' }),
      row({ id: 'a1', role: 'assistant', content: '已生成的半截', status: 'cancelled', createdAt: 101 })
    ]);
    expect(cancelled?.turn).toMatchObject({
      phase: 'stopped',
      statusText: '已停止，保留已生成的部分',
      assistantText: '已生成的半截'
    });

    expect(findInterruptedDeskTurn('s1', [
      row({ id: 'u1', role: 'user', content: '问题' }),
      row({ id: 'a1', role: 'assistant', content: '完整回答', status: 'complete', createdAt: 101 })
    ])).toBeUndefined();
    expect(findInterruptedDeskTurn('s1', [
      row({ id: 'u1', role: 'user', content: '问题', turnId: 'other' }),
      row({ id: 'a1', role: 'assistant', content: '半截', status: 'failed', turnId: 't1', createdAt: 101 })
    ])).toBeUndefined();
    expect(findInterruptedDeskTurn('s1', [
      row({ id: 'u1', role: 'user', content: '只有问题' })
    ])).toBeUndefined();
  });

  it('remembers the last desk session in local storage', () => {
    expect(readRememberedDeskSession()).toBeUndefined();
    rememberDeskSession('s1');
    expect(localStorage.getItem(ICE_DESK_SESSION_KEY)).toBe('s1');
    expect(readRememberedDeskSession()).toBe('s1');
    rememberDeskSession(undefined);
    expect(readRememberedDeskSession()).toBeUndefined();
  });
});

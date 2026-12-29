import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../lib/db';
import { createChatFolder, assignChatSessionFolder } from '../../../lib/chat-history';
import { createChatSession, saveChatTurn } from '../../../lib/chat-store';
import { createSpace } from '../../../lib/spaces';
import type { ChatHistoryGroups, ChatMessage } from '../../../lib';
import {
  MOBILE_CHAT_SESSION_STORAGE_KEY,
  clearLastMobileChatSessionId,
  deleteMobileChatSession,
  flattenMobileHistorySections,
  formatMobileHistoryTime,
  loadMobileChatHistory,
  loadMobileChatSession,
  mapChatMessagesToMobileMessages,
  mobileHistoryClientLabel,
  readLastMobileChatSessionId,
  writeLastMobileChatSessionId
} from './mobileChatHistory';

beforeEach(async () => {
  await db.open();
  localStorage.clear();
});

afterEach(async () => {
  localStorage.clear();
  await Promise.all([
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.chatFolders.clear(),
    db.spaces.clear()
  ]);
});

describe('mobileChatHistory 纯函数', () => {
  it('mapChatMessagesToMobileMessages 按顺序映射用户/助手消息并跳过空白与系统记录', () => {
    const rows = [
      { id: 'u1', role: 'user', content: '极限的定义？', createdAt: 1 },
      { id: 'a1', role: 'assistant', content: '趋近。', status: 'complete', createdAt: 2 },
      { id: 'a2', role: 'assistant', content: '   ', status: 'complete', createdAt: 3 },
      { id: 'a3', role: 'assistant', content: '失败的片段', status: 'failed', createdAt: 4 },
      { id: 's1', role: 'system', content: '忽略系统', createdAt: 5 }
    ] as unknown as ChatMessage[];

    expect(mapChatMessagesToMobileMessages(rows)).toEqual([
      { id: 'u1', role: 'user', content: '极限的定义？' },
      { id: 'a1', role: 'assistant', content: '趋近。' },
      { id: 'a3', role: 'assistant', content: '失败的片段', error: true }
    ]);
  });

  it('formatMobileHistoryTime 区分今天、昨天、今年与跨年', () => {
    const now = new Date(2026, 11, 30, 15, 30).getTime();
    expect(formatMobileHistoryTime(new Date(2026, 11, 30, 9, 5).getTime(), now)).toBe('09:05');
    expect(formatMobileHistoryTime(new Date(2026, 11, 29, 21, 0).getTime(), now)).toBe('昨天 21:00');
    expect(formatMobileHistoryTime(new Date(2026, 11, 1, 8, 0).getTime(), now)).toBe('12月1日');
    expect(formatMobileHistoryTime(new Date(2025, 4, 4, 8, 0).getTime(), now)).toBe('2025年5月4日');
    expect(formatMobileHistoryTime(Number.NaN, now)).toBe('');
  });

  it('mobileHistoryClientLabel 按使用端给出中文标签', () => {
    expect(mobileHistoryClientLabel('mobile')).toBe('移动端');
    expect(mobileHistoryClientLabel('web')).toBe('网页端');
    expect(mobileHistoryClientLabel('desktop')).toBe('桌面端');
    expect(mobileHistoryClientLabel(undefined)).toBe('桌面端');
  });

  it('记住最近一次打开的会话编号', () => {
    expect(readLastMobileChatSessionId()).toBeNull();
    writeLastMobileChatSessionId('sess-1');
    expect(localStorage.getItem(MOBILE_CHAT_SESSION_STORAGE_KEY)).toBe('sess-1');
    expect(readLastMobileChatSessionId()).toBe('sess-1');
    clearLastMobileChatSessionId();
    expect(readLastMobileChatSessionId()).toBeNull();
  });

  it('flattenMobileHistorySections 跳过空分组并输出稳定 key', () => {
    const session = {
      id: 's1',
      title: '会话',
      client: 'mobile' as const,
      createdAt: 1,
      updatedAt: 2
    };
    const groups: ChatHistoryGroups = {
      folders: [
        { folderId: 'empty', name: '空文件夹', sessions: [] },
        { folderId: 'f1', name: '期末复习', sessions: [session] }
      ],
      courses: [{ spaceId: 'sp1', title: '高等数学', sessions: [session] }],
      unclassified: [{ client: 'mobile', label: '移动端', sessions: [session] }]
    };
    expect(flattenMobileHistorySections(groups)).toEqual([
      { key: 'folder:f1', label: '文件夹 · 期末复习', sessions: [session] },
      { key: 'course:sp1', label: '课程 · 高等数学', sessions: [session] },
      { key: 'client:mobile', label: '移动端', sessions: [session] }
    ]);
  });
});

describe('mobileChatHistory 读取三端同步的会话', () => {
  it('按文件夹、课程与使用端分组，并排除深究子会话', async () => {
    const space = await createSpace({ name: '高等数学' });
    const folder = await createChatFolder('期末复习');
    await db.chatSessions.bulkAdd([
      { id: 'folder-session', title: '错题整理', client: 'desktop', folderId: folder.id, createdAt: 1, updatedAt: 10 },
      { id: 'course-session', title: '极限复习', client: 'desktop', spaceId: space.id, createdAt: 1, updatedAt: 9 },
      { id: 'mobile-session', title: '手机提问', client: 'mobile', origin: 'ice', createdAt: 1, updatedAt: 8 },
      { id: 'desktop-session', title: '旧桌面会话', client: 'desktop', createdAt: 1, updatedAt: 7 },
      {
        id: 'sub-session',
        title: '深究子窗口',
        client: 'desktop',
        parentSessionId: 'course-session',
        createdAt: 1,
        updatedAt: 999
      }
    ]);

    const snapshot = await loadMobileChatHistory();
    const keys = snapshot.sections.map((section) => section.key);
    expect(keys).toContain(`folder:${folder.id}`);
    expect(keys).toContain(`course:${space.id}`);
    expect(keys).toContain('client:mobile');
    expect(keys).toContain('client:desktop');
    const ids = snapshot.sections.flatMap((section) => section.sessions.map((item) => item.id));
    expect(ids).toEqual(
      expect.arrayContaining(['folder-session', 'course-session', 'mobile-session', 'desktop-session'])
    );
    expect(ids).not.toContain('sub-session');
    expect(snapshot.sections.find((section) => section.key === `folder:${folder.id}`)?.label).toBe('文件夹 · 期末复习');
    expect(snapshot.sections.find((section) => section.key === `course:${space.id}`)?.label).toBe('课程 · 高等数学');
  });

  it('重新打开会话时按时间返回全部消息，删除后会话与消息一并移除', async () => {
    const session = await createChatSession({ title: '极限的定义', client: 'mobile', origin: 'ice' });
    await saveChatTurn({ sessionId: session.id, userContent: '什么是极限？', assistantContent: '描述趋近的过程。' });
    await saveChatTurn({ sessionId: session.id, userContent: '举一个例子', assistantContent: 'x 趋近于 2。' });

    const loaded = await loadMobileChatSession(session.id);
    expect(loaded?.session.id).toBe(session.id);
    expect(loaded?.messages.map((message) => [message.role, message.content])).toEqual([
      ['user', '什么是极限？'],
      ['assistant', '描述趋近的过程。'],
      ['user', '举一个例子'],
      ['assistant', 'x 趋近于 2。']
    ]);

    expect(await deleteMobileChatSession(session.id)).toBe(true);
    expect(await loadMobileChatSession(session.id)).toBeNull();
    expect(await db.chatMessages.where('sessionId').equals(session.id).count()).toBe(0);
  });

  it('文件夹归属优先于课程分组', async () => {
    const space = await createSpace({ name: '线性代数' });
    const folder = await createChatFolder('考前整理');
    const session = await createChatSession({ title: '特征值', client: 'mobile', spaceId: space.id });
    await assignChatSessionFolder(session.id, folder.id);

    const snapshot = await loadMobileChatHistory();
    expect(snapshot.sections.find((section) => section.key === `folder:${folder.id}`)?.sessions[0]?.id).toBe(session.id);
    expect(snapshot.sections.find((section) => section.key === `course:${space.id}`)).toBeUndefined();
  });
});

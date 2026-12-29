import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  assignChatSessionFolder,
  chatClientLabel,
  createChatFolder,
  deleteChatFolder,
  detectChatClient,
  groupChatHistory,
  listChatFolders,
  renameChatFolder
} from './chat-history';
import { createChatSession, listChatMessages, saveChatTurn } from './chat-store';
import type { ChatSession } from './types';

beforeEach(async () => {
  await db.open();
});

afterEach(async () => {
  await Promise.all([
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.chatFolders.clear()
  ]);
});

describe('chat history classification', () => {
  it('creates folders and validates names and duplicates', async () => {
    const folder = await createChatFolder('  期末复习  ');
    expect(folder.name).toBe('期末复习');
    expect((await listChatFolders()).map((item) => item.name)).toEqual(['期末复习']);
    await expect(createChatFolder('   ')).rejects.toThrow('请输入文件夹名称');
    await expect(createChatFolder('期末复习')).rejects.toThrow('同名');
    await expect(createChatFolder('x'.repeat(41))).rejects.toThrow('不能超过 40');
    const renamed = await renameChatFolder(folder.id, '高数期末');
    expect(renamed.name).toBe('高数期末');
    await expect(renameChatFolder('missing', '其他')).rejects.toThrow('找不到');
  });

  it('assigns sessions to folders and clears them when the folder is deleted', async () => {
    const folder = await createChatFolder('错题本');
    const session = await createChatSession({ title: '错题讨论', client: 'desktop' });
    expect(session.client).toBe('desktop');
    await assignChatSessionFolder(session.id, folder.id);
    expect((await db.chatSessions.get(session.id))?.folderId).toBe(folder.id);
    await expect(assignChatSessionFolder(session.id, 'missing')).rejects.toThrow('找不到这个文件夹');
    await deleteChatFolder(folder.id);
    expect(await db.chatFolders.get(folder.id)).toBeUndefined();
    const cleared = await db.chatSessions.get(session.id);
    expect(cleared?.folderId).toBeUndefined();
  });

  it('groups explicitly: folder > course > unclassified by client (legacy rows count as desktop)', () => {
    const sessions: ChatSession[] = [
      { id: 'f', title: '文件夹里的课内对话', spaceId: 's1', folderId: 'f1', client: 'desktop', createdAt: 1, updatedAt: 10 },
      { id: 'c', title: '课程对话', spaceId: 's1', client: 'desktop', createdAt: 1, updatedAt: 9 },
      { id: 'd', title: '桌面旧会话', createdAt: 1, updatedAt: 8 },
      { id: 'm', title: '手机提问', client: 'mobile', createdAt: 1, updatedAt: 7 },
      { id: 'w', title: '网页提问', client: 'web', createdAt: 1, updatedAt: 6 },
      { id: 'sub', title: '深究子窗口', parentSessionId: 'c', client: 'desktop', createdAt: 1, updatedAt: 5 },
      { id: 'gone', title: '已删除课程的对话', spaceId: 'deleted-space', client: 'desktop', createdAt: 1, updatedAt: 4 }
    ];
    const groups = groupChatHistory(sessions, {
      spaces: [{ id: 's1', name: '高等数学' }],
      folders: [{ id: 'f1', name: '期末复习', createdAt: 1, updatedAt: 2 }]
    });
    expect(groups.folders).toHaveLength(1);
    expect(groups.folders[0]).toMatchObject({ folderId: 'f1', name: '期末复习' });
    expect(groups.folders[0].sessions.map((s) => s.id)).toEqual(['f']);
    expect(groups.courses).toHaveLength(1);
    expect(groups.courses[0]).toMatchObject({ spaceId: 's1', title: '高等数学' });
    expect(groups.courses[0].sessions.map((s) => s.id)).toEqual(['c']);
    expect(groups.unclassified.map((g) => g.label)).toEqual(['桌面端', '移动端', '网页端']);
    expect(groups.unclassified[0].sessions.map((s) => s.id)).toEqual(['d', 'gone']);
    expect(groups.unclassified[1].sessions.map((s) => s.id)).toEqual(['m']);
    expect(groups.unclassified[2].sessions.map((s) => s.id)).toEqual(['w']);
    // Child deep-dive windows never appear as top-level history entries.
    expect(JSON.stringify(groups)).not.toContain('"sub"');
  });

  it('keeps empty folders in groups so newly created folders are visible', () => {
    const groups = groupChatHistory([], {
      spaces: [],
      folders: [{ id: 'f1', name: '空文件夹', createdAt: 1, updatedAt: 1 }]
    });
    expect(groups.folders).toHaveLength(1);
    expect(groups.folders[0].sessions).toEqual([]);
  });

  it('labels clients and detects a usage end', () => {
    expect(chatClientLabel('desktop')).toBe('桌面端');
    expect(chatClientLabel('mobile')).toBe('移动端');
    expect(chatClientLabel('web')).toBe('网页端');
    expect(chatClientLabel(undefined)).toBe('桌面端');
    expect(['desktop', 'mobile', 'web']).toContain(detectChatClient());
  });

  it('saveChatTurn persists a completed mobile Q&A turn and updates the title', async () => {
    const session = await createChatSession({ title: '新对话', client: 'mobile', origin: 'ice' });
    await saveChatTurn({
      sessionId: session.id,
      userContent: '什么是极限？',
      assistantContent: '极限描述趋近的过程。'
    });
    const messages = await listChatMessages(session.id);
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ['user', '什么是极限？'],
      ['assistant', '极限描述趋近的过程。']
    ]);
    const updated = await db.chatSessions.get(session.id);
    expect(updated?.title).toBe('什么是极限？');
    expect(updated?.client).toBe('mobile');
    expect(updated!.updatedAt).toBeGreaterThan(session.updatedAt - 1);
  });
});

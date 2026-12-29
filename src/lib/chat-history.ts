import { db } from './db';
import { chatChanged } from './events';
import { isDesktopShell } from './desktop-api';
import type {
  ChatClient,
  ChatFolder,
  ChatHistoryGroups,
  ChatSession
} from './types';

const MAX_FOLDER_NAME = 40;

export function detectChatClient(): ChatClient {
  if (typeof window !== 'undefined') {
    const bridge = window as unknown as { __LO_ANDROID__?: unknown };
    if (bridge.__LO_ANDROID__) return 'mobile';
  }
  if (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent ?? '')) {
    return 'mobile';
  }
  if (isDesktopShell()) return 'desktop';
  return 'web';
}

export function normalizeChatClient(client: unknown): ChatClient {
  return client === 'mobile' || client === 'web' || client === 'desktop' ? client : 'desktop';
}

export function chatClientLabel(client: unknown): string {
  switch (normalizeChatClient(client)) {
    case 'mobile':
      return '移动端';
    case 'web':
      return '网页端';
    default:
      return '桌面端';
  }
}

function sanitizeFolderName(raw: unknown): string {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new Error('请输入文件夹名称');
  if (name.length > MAX_FOLDER_NAME) throw new Error(`文件夹名称不能超过 ${MAX_FOLDER_NAME} 个字`);
  return name;
}

export async function listChatFolders(): Promise<ChatFolder[]> {
  return db.chatFolders.toArray().then((rows) =>
    rows.sort((a, b) => b.updatedAt - a.updatedAt)
  );
}

export async function createChatFolder(rawName: string): Promise<ChatFolder> {
  const name = sanitizeFolderName(rawName);
  const existing = await db.chatFolders.toArray();
  if (existing.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('已存在同名文件夹');
  }
  const now = Date.now();
  const folder: ChatFolder = { id: crypto.randomUUID(), name, createdAt: now, updatedAt: now };
  await db.chatFolders.add(folder);
  chatChanged.emit();
  return folder;
}

export async function renameChatFolder(id: string, rawName: string): Promise<ChatFolder> {
  const name = sanitizeFolderName(rawName);
  const folder = await db.chatFolders.get(id);
  if (!folder) throw new Error('找不到这个文件夹');
  const existing = await db.chatFolders.toArray();
  if (existing.some((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('已存在同名文件夹');
  }
  const next: ChatFolder = { ...folder, name, updatedAt: Date.now() };
  await db.chatFolders.put(next);
  chatChanged.emit();
  return next;
}

export async function deleteChatFolder(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', [db.chatFolders, db.chatSessions], async () => {
    await db.chatFolders.delete(id);
    await db.chatSessions
      .where('folderId')
      .equals(id)
      .modify((session) => {
        delete session.folderId;
        session.updatedAt = now;
      });
  });
  chatChanged.emit();
}

export async function assignChatSessionFolder(
  sessionId: string,
  folderId: string | null
): Promise<void> {
  const session = await db.chatSessions.get(sessionId);
  if (!session) throw new Error('找不到这个对话');
  if (folderId) {
    const folder = await db.chatFolders.get(folderId);
    if (!folder) throw new Error('找不到这个文件夹');
  }
  const next: ChatSession = { ...session, updatedAt: Date.now() };
  if (folderId) next.folderId = folderId;
  else delete next.folderId;
  await db.chatSessions.put(next);
  chatChanged.emit();
}

export interface GroupChatHistoryOptions {
  spaces?: Array<{ id: string; name: string }>;
  folders?: ChatFolder[];
}

export function groupChatHistory(
  sessions: readonly ChatSession[],
  options: GroupChatHistoryOptions = {}
): ChatHistoryGroups {
  const folderMap = new Map((options.folders ?? []).map((folder) => [folder.id, folder]));
  const spaceMap = new Map((options.spaces ?? []).map((space) => [space.id, space.name]));
  const sorted = sessions
    .filter((session) => !session.parentSessionId)
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const folderBuckets = new Map<string, ChatSession[]>();
  const courseBuckets = new Map<string, ChatSession[]>();
  const clientBuckets = new Map<ChatClient, ChatSession[]>();

  for (const session of sorted) {
    if (session.folderId && folderMap.has(session.folderId)) {
      const list = folderBuckets.get(session.folderId) ?? [];
      list.push(session);
      folderBuckets.set(session.folderId, list);
      continue;
    }
    if (session.spaceId && spaceMap.has(session.spaceId)) {
      const list = courseBuckets.get(session.spaceId) ?? [];
      list.push(session);
      courseBuckets.set(session.spaceId, list);
      continue;
    }
    const client = normalizeChatClient(session.client);
    const list = clientBuckets.get(client) ?? [];
    list.push(session);
    clientBuckets.set(client, list);
  }

  const folderOrder = (options.folders ?? []).slice().sort((a, b) => b.updatedAt - a.updatedAt);
  const folders = folderOrder.map((folder) => ({
    folderId: folder.id,
    name: folder.name,
    sessions: folderBuckets.get(folder.id) ?? []
  }));

  const courses = [...courseBuckets.entries()]
    .map(([spaceId, list]) => ({
      spaceId,
      title: spaceMap.get(spaceId) ?? '未命名课程',
      sessions: list
    }))
    .sort((a, b) => (b.sessions[0]?.updatedAt ?? 0) - (a.sessions[0]?.updatedAt ?? 0));

  const unclassified: ChatHistoryGroups['unclassified'] = (['desktop', 'mobile', 'web'] as const)
    .map((client) => ({
      client,
      label: chatClientLabel(client),
      sessions: clientBuckets.get(client) ?? []
    }))
    .filter((group) => group.sessions.length > 0);

  return { folders, courses, unclassified };
}

export function describeChatSessionGroup(
  session: ChatSession,
  options: GroupChatHistoryOptions = {}
): string {
  if (session.folderId) {
    const folder = (options.folders ?? []).find((item) => item.id === session.folderId);
    if (folder) return `文件夹 · ${folder.name}`;
  }
  if (session.spaceId) {
    const space = (options.spaces ?? []).find((item) => item.id === session.spaceId);
    if (space) return `课程 · ${space.name}`;
  }
  return chatClientLabel(session.client);
}

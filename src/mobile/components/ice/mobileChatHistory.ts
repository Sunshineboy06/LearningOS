/**
 * 安卓端 Ice 历史会话：
 * - 读取三端同步落到本机的 chatSessions / chatMessages（轻量同步 Tier 1a 双向表）；
 * - 复用桌面端分类规则（文件夹 > 课程 > 使用端）并压平成适合抽屉展示的分组列表；
 * - 记住最近一次打开的会话编号，下次打开 Ice 对话框自动恢复。
 */
import type {
  ChatFolder,
  ChatHistoryGroups,
  ChatMessage,
  ChatSession
} from '../../../lib';
import type { MobileIceMessage } from './mobileIceRuntime';

export const MOBILE_CHAT_SESSION_STORAGE_KEY = 'lo.mobile.ice.session.v1';

export interface MobileChatHistorySection {
  key: string;
  label: string;
  sessions: ChatSession[];
}

export interface MobileChatHistorySnapshot {
  sessions: ChatSession[];
  groups: ChatHistoryGroups;
  sections: MobileChatHistorySection[];
}

export interface MobileChatHistoryLoaded {
  session: ChatSession;
  messages: MobileIceMessage[];
}

interface HistoryLib {
  listChatSessions?: () => Promise<ChatSession[]>;
  listChatFolders?: () => Promise<ChatFolder[]>;
  listSpaces?: () => Promise<Array<{ id: string; name: string }>>;
  getChatSession?: (id: string) => Promise<ChatSession | undefined>;
  listChatMessages?: (id: string) => Promise<ChatMessage[]>;
  deleteChatSession?: (id: string) => Promise<void>;
  groupChatHistory?: (
    sessions: readonly ChatSession[],
    options?: {
      spaces?: Array<{ id: string; name: string }>;
      folders?: ChatFolder[];
    }
  ) => ChatHistoryGroups;
}

async function loadHistoryLib(): Promise<HistoryLib> {
  try {
    return (await import('../../../lib')) as unknown as HistoryLib;
  } catch {
    return {};
  }
}

function emptyGroups(): ChatHistoryGroups {
  return { folders: [], courses: [], unclassified: [] };
}

export function mobileHistoryClientLabel(client: unknown): string {
  if (client === 'mobile') return '移动端';
  if (client === 'web') return '网页端';
  return '桌面端';
}

function fallbackGroupSessions(sessions: readonly ChatSession[]): ChatHistoryGroups {
  const buckets: Record<'desktop' | 'mobile' | 'web', ChatSession[]> = {
    desktop: [],
    mobile: [],
    web: []
  };
  for (const session of sessions) {
    const client = session.client === 'mobile' ? 'mobile' : session.client === 'web' ? 'web' : 'desktop';
    buckets[client].push(session);
  }
  return {
    folders: [],
    courses: [],
    unclassified: (['desktop', 'mobile', 'web'] as const)
      .map((client) => ({
        client,
        label: mobileHistoryClientLabel(client),
        sessions: buckets[client]
      }))
      .filter((group) => group.sessions.length > 0)
  };
}

export function flattenMobileHistorySections(
  groups: ChatHistoryGroups
): MobileChatHistorySection[] {
  const sections: MobileChatHistorySection[] = [];
  for (const folder of groups.folders) {
    if (!folder.sessions.length) continue;
    sections.push({
      key: `folder:${folder.folderId}`,
      label: `文件夹 · ${folder.name}`,
      sessions: folder.sessions
    });
  }
  for (const course of groups.courses) {
    if (!course.sessions.length) continue;
    sections.push({
      key: `course:${course.spaceId}`,
      label: `课程 · ${course.title}`,
      sessions: course.sessions
    });
  }
  for (const group of groups.unclassified) {
    if (!group.sessions.length) continue;
    sections.push({
      key: `client:${group.client}`,
      label: group.label,
      sessions: group.sessions
    });
  }
  return sections;
}

export function mapChatMessagesToMobileMessages(
  messages: readonly ChatMessage[]
): MobileIceMessage[] {
  const out: MobileIceMessage[] = [];
  for (const message of messages) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue;
    const content = typeof message.content === 'string' ? message.content : '';
    if (!content.trim()) continue;
    out.push({
      id: message.id,
      role: message.role,
      content,
      ...(message.role === 'assistant' && message.status === 'failed' ? { error: true } : {})
    });
  }
  return out;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatMobileHistoryTime(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const current = new Date(now);
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate();
  const clock = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (sameDay) return clock;
  const yesterday = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${clock}`;
  }
  if (date.getFullYear() === current.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function readLastMobileChatSessionId(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const value = localStorage.getItem(MOBILE_CHAT_SESSION_STORAGE_KEY);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function writeLastMobileChatSessionId(sessionId: string): void {
  try {
    if (typeof localStorage === 'undefined' || !sessionId) return;
    localStorage.setItem(MOBILE_CHAT_SESSION_STORAGE_KEY, sessionId);
  } catch {
    // Storage is best effort; the in-memory session still works.
  }
}

export function clearLastMobileChatSessionId(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(MOBILE_CHAT_SESSION_STORAGE_KEY);
  } catch {
    // ignore unavailable storage
  }
}

export async function loadMobileChatHistory(): Promise<MobileChatHistorySnapshot> {
  const lib = await loadHistoryLib();
  if (typeof lib.listChatSessions !== 'function') {
    return { sessions: [], groups: emptyGroups(), sections: [] };
  }
  const sessions = await lib.listChatSessions();
  const [folders, spaces] = await Promise.all([
    typeof lib.listChatFolders === 'function' ? lib.listChatFolders().catch(() => []) : Promise.resolve([]),
    typeof lib.listSpaces === 'function' ? lib.listSpaces().catch(() => []) : Promise.resolve([])
  ]);
  const mainSessions = sessions.filter((session) => !session.parentSessionId);
  const groups =
    typeof lib.groupChatHistory === 'function'
      ? lib.groupChatHistory(mainSessions, {
          spaces: spaces.map((space) => ({ id: space.id, name: space.name })),
          folders
        })
      : fallbackGroupSessions(mainSessions);
  return {
    sessions: mainSessions,
    groups,
    sections: flattenMobileHistorySections(groups)
  };
}

export async function loadMobileChatSession(
  sessionId: string
): Promise<MobileChatHistoryLoaded | null> {
  if (!sessionId) return null;
  const lib = await loadHistoryLib();
  if (typeof lib.listChatMessages !== 'function') return null;
  let session: ChatSession | undefined;
  if (typeof lib.getChatSession === 'function') {
    session = await lib.getChatSession(sessionId);
  } else if (typeof lib.listChatSessions === 'function') {
    session = (await lib.listChatSessions()).find((item) => item.id === sessionId);
  }
  if (!session) return null;
  const messages = await lib.listChatMessages(sessionId);
  const ordered = messages
    .slice()
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  return {
    session,
    messages: mapChatMessagesToMobileMessages(ordered)
  };
}

export async function deleteMobileChatSession(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
  const lib = await loadHistoryLib();
  if (typeof lib.deleteChatSession !== 'function') return false;
  await lib.deleteChatSession(sessionId);
  return true;
}

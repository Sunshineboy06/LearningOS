import { chatChanged } from './events';

export type {
  CreateChatSessionInput,
  ListChatSessionsFilter,
  SendChatMessageStreamParams,
  ChatMessageToFlashcardOptions
} from './chat-store';

export const onChatChanged = chatChanged.subscribe;

type Store = typeof import('./chat-store');
const load = () => import('./chat-store');

export const createChatSession: Store['createChatSession'] = async (...args) =>
  (await load()).createChatSession(...args);

export const getOrCreateLessonChatSession: Store['getOrCreateLessonChatSession'] = async (...args) =>
  (await load()).getOrCreateLessonChatSession(...args);

export const getOrCreateArticleChatSession: Store['getOrCreateArticleChatSession'] = async (...args) =>
  (await load()).getOrCreateArticleChatSession(...args);

export const listChatSessions: Store['listChatSessions'] = async (...args) =>
  (await load()).listChatSessions(...args);

export const deleteChatSession: Store['deleteChatSession'] = async (...args) =>
  (await load()).deleteChatSession(...args);

export const listChatMessages: Store['listChatMessages'] = async (...args) =>
  (await load()).listChatMessages(...args);

export const retrieveMaterialCitations: Store['retrieveMaterialCitations'] = async (...args) =>
  (await load()).retrieveMaterialCitations(...args);

export const sendChatMessageStream: Store['sendChatMessageStream'] = async (...args) =>
  (await load()).sendChatMessageStream(...args);

export const chatMessageToFlashcard: Store['chatMessageToFlashcard'] = async (...args) =>
  (await load()).chatMessageToFlashcard(...args);

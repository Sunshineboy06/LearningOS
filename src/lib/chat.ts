import { chatChanged } from './events';

export type {
  CreateChatSessionInput,
  CreateChatSubSessionInput,
  ListChatSessionsFilter,
  SendChatMessageStreamParams,
  SaveChatTurnInput,
  ChatMessageToFlashcardOptions,
  WithdrawChatMessageResult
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

export const getChatSession: Store['getChatSession'] = async (...args) =>
  (await load()).getChatSession(...args);

export const createChatSubSession: Store['createChatSubSession'] = async (...args) =>
  (await load()).createChatSubSession(...args);

export const listChatSessions: Store['listChatSessions'] = async (...args) =>
  (await load()).listChatSessions(...args);

export const deleteChatSession: Store['deleteChatSession'] = async (...args) =>
  (await load()).deleteChatSession(...args);

export const listChatMessages: Store['listChatMessages'] = async (...args) =>
  (await load()).listChatMessages(...args);

export const withdrawChatMessage: Store['withdrawChatMessage'] = async (...args) =>
  (await load()).withdrawChatMessage(...args);

export const retrieveMaterialCitations: Store['retrieveMaterialCitations'] = async (...args) =>
  (await load()).retrieveMaterialCitations(...args);

export const saveChatTurn: Store['saveChatTurn'] = async (...args) =>
  (await load()).saveChatTurn(...args);

export const sendChatMessageStream: Store['sendChatMessageStream'] = async (...args) =>
  (await load()).sendChatMessageStream(...args);

export const chatMessageToFlashcard: Store['chatMessageToFlashcard'] = async (...args) =>
  (await load()).chatMessageToFlashcard(...args);

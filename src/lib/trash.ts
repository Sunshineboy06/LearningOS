import { trashChanged } from './events';

export type {
  MoveToTrashInput,
  TrashStats
} from './trash-store';

export const onTrashChanged = trashChanged.subscribe;

export const DEFAULT_TRASH_RETENTION_DAYS = 30;

type Store = typeof import('./trash-store');
const load = () => import('./trash-store');

export const moveToTrash: Store['moveToTrash'] = async (...args) =>
  (await load()).moveToTrash(...args);

export const listTrashItems: Store['listTrashItems'] = async (...args) =>
  (await load()).listTrashItems(...args);

export const getTrashStats: Store['getTrashStats'] = async (...args) =>
  (await load()).getTrashStats(...args);

export const restoreTrashItem: Store['restoreTrashItem'] = async (...args) =>
  (await load()).restoreTrashItem(...args);

export const purgeTrashItem: Store['purgeTrashItem'] = async (...args) =>
  (await load()).purgeTrashItem(...args);

export const emptyTrash: Store['emptyTrash'] = async (...args) =>
  (await load()).emptyTrash(...args);

export const purgeExpiredTrash: Store['purgeExpiredTrash'] = async (...args) =>
  (await load()).purgeExpiredTrash(...args);

// Thin adapter around the frozen bookshelf contract (src/lib/index.ts). Keeping the calls in one
// place lets tests inject a deterministic client (for pending refreshes / failures) without
// touching the core layer. Production always uses the real exported functions.
import {
  confirmDeleteExpiredDailyPushes,
  getBookshelfDaily,
  getBookshelfSettings,
  refreshBookshelf,
  saveBookshelfItem,
  setBookshelfSettings,
  snoozeExpiredDailyPushes,
  type BookshelfDaily,
  type BookshelfSettings
} from '../../lib/light';

export interface BookshelfClient {
  getDaily: () => Promise<BookshelfDaily>;
  refresh: (options?: { force?: boolean; signal?: AbortSignal }) => Promise<BookshelfDaily>;
  getSettings: () => Promise<BookshelfSettings>;
  setSettings: (settings: BookshelfSettings) => Promise<BookshelfSettings>;
  confirmDeleteExpired?: (articleIds: string[]) => Promise<void>;
  snoozeExpiredCleanup?: (articleIds: string[]) => Promise<void>;
  keepExpired?: (articleIds: string[]) => Promise<void>;
}

export const realBookshelfClient: BookshelfClient = {
  getDaily: async () => getBookshelfDaily(),
  refresh: async (options) => refreshBookshelf(options),
  getSettings: async () => getBookshelfSettings(),
  setSettings: async (settings) => setBookshelfSettings(settings),
  confirmDeleteExpired: async (articleIds) => confirmDeleteExpiredDailyPushes(articleIds),
  snoozeExpiredCleanup: async (articleIds) => snoozeExpiredDailyPushes(articleIds),
  keepExpired: async (articleIds) => {
    for (const id of articleIds) await saveBookshelfItem(id, true);
  }
};

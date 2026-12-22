// Thin adapter around the frozen bookshelf contract (src/lib/index.ts). Keeping the calls in one
// place lets tests inject a deterministic client (for pending refreshes / failures) without
// touching the core layer. Production always uses the real exported functions.
import {
  getBookshelfDaily,
  getBookshelfSettings,
  refreshBookshelf,
  setBookshelfSettings,
  type BookshelfDaily,
  type BookshelfSettings
} from '../../lib';

export interface BookshelfClient {
  getDaily: () => Promise<BookshelfDaily>;
  refresh: (options?: { force?: boolean; signal?: AbortSignal }) => Promise<BookshelfDaily>;
  getSettings: () => Promise<BookshelfSettings>;
  setSettings: (settings: BookshelfSettings) => Promise<BookshelfSettings>;
}

export const realBookshelfClient: BookshelfClient = {
  getDaily: async () => getBookshelfDaily(),
  refresh: async (options) => refreshBookshelf(options),
  getSettings: async () => getBookshelfSettings(),
  setSettings: async (settings) => setBookshelfSettings(settings)
};

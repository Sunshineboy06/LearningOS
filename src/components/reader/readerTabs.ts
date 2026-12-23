export interface ReaderTabOrigin {
  label: string;
  hash: string;
}

export interface ReaderTab {
  id: string;
  title?: string;
  page?: number;
  origin: ReaderTabOrigin;
  direct: boolean;
  updatedAt: number;
}

export const MAX_READER_TABS = 8;
export const READER_TABS_STORAGE_KEY = 'lo.reader.tabs.v1';

function validOrigin(value: unknown): ReaderTabOrigin | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<ReaderTabOrigin>;
  if (typeof raw.label !== 'string' || typeof raw.hash !== 'string') return null;
  const label = raw.label.trim().slice(0, 40);
  const hash = raw.hash.trim();
  if (!label || !hash || !hash.startsWith('/') || hash.startsWith('//')) return null;
  return { label, hash: hash.slice(0, 300) };
}

export function openReaderTab(
  tabs: ReaderTab[],
  input: { id: string; page?: number; origin: ReaderTabOrigin; direct: boolean; title?: string }
): ReaderTab[] {
  const id = input.id.trim();
  if (!id) return tabs;
  const origin = validOrigin(input.origin) ?? { label: '阅读', hash: '/reading' };
  const title = input.title?.trim().slice(0, 160) || undefined;
  const existing = tabs.find((tab) => tab.id === id);
  if (existing) {
    return tabs.map((tab) => tab.id === id
      ? {
          ...tab,
          ...(title ? { title } : {}),
          ...(input.page && input.page > 1 ? { page: input.page } : {}),
          origin,
          direct: input.direct,
          updatedAt: Date.now()
        }
      : tab);
  }
  const next: ReaderTab = {
    id,
    ...(title ? { title } : {}),
    ...(input.page && input.page > 1 ? { page: input.page } : {}),
    origin,
    direct: input.direct,
    updatedAt: Date.now()
  };
  return [...tabs, next].slice(-MAX_READER_TABS);
}

export function updateReaderTab(
  tabs: ReaderTab[],
  id: string,
  patch: { title?: string; page?: number }
): ReaderTab[] {
  const title = patch.title?.trim().slice(0, 160);
  const page = patch.page && patch.page > 1 ? patch.page : undefined;
  if (!title && page === undefined) return tabs;
  let changed = false;
  const next = tabs.map((tab) => {
    if (tab.id !== id) return tab;
    const nextTitle = title ?? tab.title;
    const nextPage = page ?? tab.page;
    if (nextTitle === tab.title && nextPage === tab.page) return tab;
    changed = true;
    return {
      ...tab,
      ...(nextTitle ? { title: nextTitle } : {}),
      ...(nextPage ? { page: nextPage } : {}),
      updatedAt: Date.now()
    };
  });
  return changed ? next : tabs;
}

export function closeReaderTab(
  tabs: ReaderTab[],
  id: string,
  activeId: string
): { tabs: ReaderTab[]; activeId: string | null } {
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return { tabs, activeId: activeId || null };
  const remaining = tabs.filter((tab) => tab.id !== id);
  if (id !== activeId) {
    return { tabs: remaining, activeId: activeId || null };
  }
  const next = remaining[index] ?? remaining[index - 1] ?? null;
  return { tabs: remaining, activeId: next?.id ?? null };
}

export function loadReaderTabs(storage: Storage | undefined = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined): ReaderTab[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(READER_TABS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ReaderTab[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rawTab = item as Partial<ReaderTab>;
      if (typeof rawTab.id !== 'string' || !rawTab.id.trim()) continue;
      const origin = validOrigin(rawTab.origin);
      if (!origin) continue;
      const id = rawTab.id.trim().slice(0, 200);
      if (!id) continue;
      if (out.some((tab) => tab.id === id)) continue;
      out.push({
        id,
        ...(typeof rawTab.title === 'string' && rawTab.title.trim() ? { title: rawTab.title.trim().slice(0, 160) } : {}),
        ...(typeof rawTab.page === 'number' && Number.isInteger(rawTab.page) && rawTab.page > 1 ? { page: rawTab.page } : {}),
        origin,
        direct: rawTab.direct === true,
        updatedAt: typeof rawTab.updatedAt === 'number' && Number.isFinite(rawTab.updatedAt) ? rawTab.updatedAt : Date.now()
      });
      if (out.length >= MAX_READER_TABS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveReaderTabs(
  tabs: ReaderTab[],
  storage: Storage | undefined = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined
): void {
  if (!storage) return;
  try {
    storage.setItem(READER_TABS_STORAGE_KEY, JSON.stringify(tabs.slice(-MAX_READER_TABS)));
  } catch {
    // Restricted storage: tabs remain in memory for this page lifetime.
  }
}
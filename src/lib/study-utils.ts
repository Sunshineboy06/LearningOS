import type { Table } from 'dexie';

export function active<T extends { deletedAt?: number }>(row: T | undefined): row is T {
  return row !== undefined && row.deletedAt === undefined;
}

export async function findActive<T extends { deletedAt?: number }>(table: Table<T, string>, id: string) {
  const row = await table.get(id);
  return active(row) ? row : undefined;
}

export async function patchActive<T extends { id: string; deletedAt?: number }>(
  table: Table<T, string>, id: string, patch: Partial<T>
) {
  return table.db.transaction('rw', table, async () => {
    const row = await findActive(table, id);
    if (!row) return;
    const next = { ...row, ...patch, id };
    await table.put(next);
    return next;
  });
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function localDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

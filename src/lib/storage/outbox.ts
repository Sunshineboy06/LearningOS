import type { IndexableType, Transaction } from 'dexie';
import { db } from '../db';
import { internalPrefix } from './api';

export const pending = internalPrefix + 'send:';
// Derived translations and local usage order are absent from the service schema.
export const localCache = (name: string) => name === 'semanticVectors' || name === 'translationParagraphs' || name === 'contextMeanings';
export const queueKey = (table: string, key: unknown) => pending + JSON.stringify([table,key]);
export type Entry = { table: string; key: IndexableType; time: number; nonce: string };
const muted = new WeakSet<IDBTransaction>();
const scheduled = new WeakSet<IDBTransaction>();
export function mute(tx: Transaction) { muted.add(tx.idbtrans); }
export function isMuted(tx: Transaction): boolean { return muted.has(tx.idbtrans); }
let installed = false;
let wake: (() => void) | undefined;
export function restoreJournal() {
  if (!installed) watch(() => {});
}
export function watch(onCommit?: () => void) {
  wake = onCommit;
  db.journaling = !!wake;
  if (installed || !wake) return;
  installed = true;
  for (const table of db.tables) {
    if (localCache(table.name)) continue;
    function record(tx: Transaction, key: IndexableType) {
      const raw = tx.idbtrans;
      if (!wake || muted.has(raw) || !raw.objectStoreNames.contains('metadata') ||
        (table.name === 'metadata' && String(key).startsWith(internalPrefix))) return;
      const entry: Entry = { table:table.name, key, time:Date.now(), nonce:crypto.randomUUID() };
      // Raw IDB bypasses the metadata hook and commits the queue key with the business row.
      raw.objectStore('metadata').put({ key:queueKey(table.name,key), value:JSON.stringify(entry) });
      if (!scheduled.has(raw)) {
        scheduled.add(raw);
        raw.addEventListener('complete', () => wake?.(), { once:true });
      }
    }
    table.hook('creating', function (_key,_obj,tx) {
      this.onsuccess = key => record(tx,key);
    });
    table.hook('updating', function (_mods,key,_obj,tx) {
      this.onsuccess = () => record(tx,key);
    });
    table.hook('deleting', function (key,_obj,tx) {
      this.onsuccess = () => record(tx,key);
    });
  }
}

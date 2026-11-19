import type { AccountUser, SavedWord } from './types';

export type StoredSrsState = SavedWord['srs'] & { learningSteps?: number };

type SyncValue = {
  word: Pick<SavedWord, 'contexts' | 'savedAt'> & { srs: StoredSrsState };
  day: { words: number };
  pref: { value: number };
};

export type SyncKind = keyof SyncValue;
export type SyncRecord = {
  [K in SyncKind]: { kind: K; key: string; updatedAt: number } &
    ({ deleted: false; data: SyncValue[K] } | { deleted: true; data: null });
}[SyncKind];

export interface SyncBatch {
  requestId: string;
  records: SyncRecord[];
}

export interface SyncCheckpoint {
  key: string;
  cursor: number;
  lastSyncedAt?: number;
  batch?: SyncBatch;
}

export interface SyncAcknowledgement {
  owner: string;
  kind: SyncKind;
  key: string;
  updatedAt: number;
}

// Give successive writes to the same record distinct timestamps even in one tick.
export const nextUpdatedAt = (previous = -1): number => Math.max(Date.now(), previous + 1);
export const accountKey = ({ username, createdAt }: AccountUser): string => JSON.stringify([username, createdAt]);

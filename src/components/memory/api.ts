import {
  aiConfigured,
  analyzeSpaceMemories,
  clearIceMemoryData,
  confirmIceMemory,
  confirmMemory,
  consolidateIceMemory,
  createMemory,
  deleteMemory,
  detectMemoryConflicts,
  exportIceMemoryData,
  getIceMemoryState,
  isMemoryEnabled,
  listSpaces,
  onMemoryChanged,
  rejectIceMemoryCandidate,
  rejectMemory,
  resolveIceMemoryConflict,
  setMemoryEnabled,
  toggleMemoryLock,
  undoIceMemoryBatch,
  updateMemory
} from '../../lib';
import type { MemoryCenterApi, MemoryDraft, MemoryEditPatch } from './memoryView';

/** Real adapter over the public contract exports in `src/lib/index.ts`. */
export const memoryCenterApi: MemoryCenterApi = {
  getState: () => getIceMemoryState(),
  listSpaces: () => listSpaces({ includeArchived: true }),
  isEnabled: () => isMemoryEnabled(),
  setEnabled: (enabled) => setMemoryEnabled(enabled),
  subscribe: (cb) => onMemoryChanged(cb),
  consolidate: () => consolidateIceMemory(),
  confirmCandidate: (candidateId) => confirmIceMemory(candidateId),
  resolveConflict: (conflictId, resolution, content) =>
    resolveIceMemoryConflict(conflictId, resolution, content),
  undoBatch: (batchId) => undoIceMemoryBatch(batchId),
  clearJournal: (filter) => (filter ? clearIceMemoryData(filter) : clearIceMemoryData()),
  exportAll: () => exportIceMemoryData(),
  createMemory: (input: MemoryDraft) => createMemory(input),
  updateMemory: (id, patch: MemoryEditPatch) => updateMemory(id, patch),
  confirmMemory: (id) => confirmMemory(id),
  rejectMemory: (id) => rejectMemory(id),
  toggleLock: (id, locked) => toggleMemoryLock(id, locked),
  deleteMemory: (id) => deleteMemory(id),
  rejectCandidate: (candidateId) => rejectIceMemoryCandidate(candidateId),
  analyzeSpaceMemories: (spaceId) => analyzeSpaceMemories(spaceId),
  detectConflicts: (spaceId) => detectMemoryConflicts(spaceId),
  aiConfigured: () => aiConfigured()
};

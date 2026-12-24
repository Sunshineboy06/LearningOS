import { vi } from 'vitest';
import { flushSync } from 'svelte';
import type {
  IceMemoryBatch,
  IceMemoryCandidate,
  IceMemoryConflict,
  IceMemoryEvent,
  IceMemoryState,
  IceMemorySummary,
  LearnerMemoryProfile,
  LongTermMemory,
  MemoryConflictDetail,
  StudySpace
} from '../../lib';
import type { MemoryCenterApi, MemoryEditPatch } from './memoryView';

export function makeSpace(overrides: Partial<StudySpace> = {}): StudySpace {
  const now = Date.now();
  return {
    id: 'sp1',
    name: '概率论',
    category: 'math',
    description: '',
    status: 'active',
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

export function makeMemory(overrides: Partial<LongTermMemory> = {}): LongTermMemory {
  const now = Date.now() - 60_000;
  return {
    id: 'm1',
    spaceId: 'sp1',
    category: 'preference',
    content: '讲证明前先给直觉',
    evidence: '来自第三次对话',
    sourceType: 'chat',
    sourceId: 'src-m1',
    confidence: 0.82,
    status: 'confirmed',
    tags: ['推导'],
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

export function makeEvent(overrides: Partial<IceMemoryEvent> = {}): IceMemoryEvent {
  return {
    id: 'e1',
    kind: 'behavior',
    sourceId: 'reader:article-1',
    category: 'habit',
    text: '阅读了《概率论》第 3 章',
    createdAt: Date.now() - 60_000,
    spaceId: 'sp1',
    ...overrides
  };
}

export function makeSummary(overrides: Partial<IceMemorySummary> = {}): IceMemorySummary {
  return {
    id: 's1',
    eventIds: ['e1'],
    text: '摘要：用户连续阅读了概率论第 3 章',
    createdAt: Date.now() - 60_000,
    spaceId: 'sp1',
    ...overrides
  };
}

export function makeIceCandidate(overrides: Partial<IceMemoryCandidate> = {}): IceMemoryCandidate {
  const base = makeMemory({
    id: 'cand1',
    category: 'terminology',
    content: '矩阵乘法顺序',
    evidence: 'chat-src-1',
    sourceType: 'chat',
    sourceId: 's1',
    confidence: 0.6,
    status: 'candidate',
    tags: undefined
  });
  return {
    ...base,
    summaryId: 's1',
    batchId: 'b1',
    ...overrides
  };
}

export function makeIceConflict(overrides: Partial<IceMemoryConflict> = {}): IceMemoryConflict {
  return {
    id: 'cf1',
    existingMemoryId: 'm1',
    candidateMemoryId: 'cand1',
    existingContent: '讲证明前先给直觉',
    candidateContent: '矩阵乘法顺序',
    reason: '同类记忆可能有变化，请确认',
    detectedAt: Date.now() - 30_000,
    batchId: 'b1',
    ...overrides
  };
}

export function makeBatch(overrides: Partial<IceMemoryBatch> = {}): IceMemoryBatch {
  return {
    id: 'b1',
    createdAt: Date.now() - 30_000,
    summaryIds: ['s1'],
    candidateIds: ['cand1'],
    conflictIds: ['cf1'],
    ...overrides
  };
}

export function makeState(overrides: Partial<IceMemoryState> = {}): IceMemoryState {
  return {
    events: [],
    summaries: [],
    candidates: [],
    conflicts: [],
    batches: [],
    memories: [],
    ...overrides
  };
}

export function makeProfile(overrides: Partial<LearnerMemoryProfile> = {}): LearnerMemoryProfile {
  const now = Date.now() - 60_000;
  return {
    generatedAt: now,
    insufficientEvidence: false,
    sections: {
      identity: [],
      goal: [],
      preference: [],
      habit: [],
      confusion: [],
      english: []
    },
    unknown: [],
    ...overrides
  };
}

export interface FakeApiHandle {
  api: MemoryCenterApi;
  state: { current: IceMemoryState };
  enabled: { current: boolean };
}

export function makeApi(
  initial: { state?: IceMemoryState; spaces?: StudySpace[]; enabled?: boolean } = {},
  overrides: Partial<MemoryCenterApi> = {}
): FakeApiHandle {
  const state = { current: initial.state ?? makeState() };
  const enabled = { current: initial.enabled ?? true };
  const spaces = initial.spaces ?? [makeSpace()];
  const api: MemoryCenterApi = {
    getState: vi.fn(async () => state.current),
    listSpaces: vi.fn(async () => spaces),
    isEnabled: vi.fn(() => enabled.current),
    setEnabled: vi.fn((next: boolean) => {
      enabled.current = next;
    }),
    subscribe: vi.fn(() => () => {}),
    consolidate: vi.fn(
      async (): Promise<IceMemoryBatch> => ({
        id: 'batch-empty',
        createdAt: Date.now(),
        summaryIds: [],
        candidateIds: [],
        conflictIds: []
      })
    ),
    confirmCandidate: vi.fn(async () => makeMemory({ status: 'confirmed' })),
    resolveConflict: vi.fn(async () => true),
    undoBatch: vi.fn(async () => true),
    clearJournal: vi.fn(async () => undefined),
    exportAll: vi.fn(async () => JSON.stringify(state.current, null, 2)),
    createMemory: vi.fn(async () => makeMemory({ id: 'm-new', sourceType: 'manual' })),
    updateMemory: vi.fn(async (id: string, patch: MemoryEditPatch) => makeMemory({ id, ...patch })),
    confirmMemory: vi.fn(async (id: string) => makeMemory({ id, status: 'confirmed' })),
    rejectMemory: vi.fn(async (id: string) => makeMemory({ id, status: 'rejected' })),
    toggleLock: vi.fn(async (id: string) => makeMemory({ id })),
    deleteMemory: vi.fn(async () => true),
    rejectCandidate: vi.fn(async () => true),
    analyzeSpaceMemories: vi.fn(async () => ({
      ok: true,
      message: '已提炼 1 条候选',
      created: [],
      skippedDuplicates: 0,
      conflicts: []
    })),
    analyzeLearnerMemories: vi.fn(async () => ({
      ok: true,
      message: '已从全部对话提炼 1 条候选',
      created: [],
      skippedDuplicates: 0,
      conflicts: []
    })),
    organizeMemoriesWithAi: vi.fn(async () => ({
      ok: true,
      message: 'AI 整理完成。',
      batch: null,
      createdCandidateIds: [],
      conflictIds: [],
      notes: []
    })),
    buildLearnerProfile: vi.fn(async () => makeProfile()),
    detectConflicts: vi.fn(async (): Promise<MemoryConflictDetail[]> => []),
    aiConfigured: vi.fn(() => true),
    ...overrides
  };
  return { api, state, enabled };
}

export function allButtons(root: ParentNode = document): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
}

export function buttonIn(root: ParentNode, text: string): HTMLButtonElement {
  const normalized = text.replace(/\s+/g, ' ').trim();
  const found = allButtons(root).find((button) =>
    (button.textContent ?? '').replace(/\s+/g, ' ').trim().includes(normalized)
  );
  if (!found) throw new Error(`Button not found: ${text}`);
  return found;
}

export function tabByText(text: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((button) =>
    (button.textContent ?? '').replace(/\s+/g, ' ').includes(text)
  );
  if (!found) throw new Error(`Tab not found: ${text}`);
  return found;
}

export function clickButton(text: string, root: ParentNode = document): HTMLButtonElement {
  const button = buttonIn(root, text);
  button.click();
  flushSync();
  return button;
}

export function setFieldValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
): void {
  element.value = value;
  if (element instanceof HTMLSelectElement) {
    const option = Array.from(element.options).find((item) => item.value === value);
    if (option) option.selected = true;
    element.value = value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }
  flushSync();
}

export function q<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Element not found: ${selector}`);
  return found;
}

export function localDateString(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

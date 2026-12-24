import type {
  AnalyzeSpaceMemoriesResult,
  IceMemoryBatch,
  IceMemoryCandidate,
  IceMemoryConflict,
  IceMemoryEvent,
  IceMemoryState,
  IceMemorySummary,
  LearnerMemoryProfile,
  LearnerProfileSectionKey,
  LongTermMemory,
  MemoryCategory,
  MemoryConflictDetail,
  OrganizeMemoriesResult,
  StudySpace
} from '../../lib';

export type MemoryTabKey = 'confirmed' | 'candidate' | 'archived' | 'conflicts' | 'profile' | 'data';
export type MemoryConflictResolution = NonNullable<IceMemoryConflict['resolution']>;
export type MemoryClearScope = 'journal' | 'memories' | 'all';
export type EventKindFilter = 'all' | 'behavior' | 'conversation';

/** Mirrors the range filter accepted by core `clearIceMemoryData(filter)`. */
export interface MemoryClearFilter {
  spaceId?: string;
  kind?: IceMemoryEvent['kind'];
  from?: number;
  to?: number;
}

export interface MemoryDraft {
  content: string;
  category: MemoryCategory;
  spaceId?: string | null;
  evidence?: string;
  tags?: string[];
  status?: 'confirmed' | 'candidate';
  locked?: boolean;
}

export interface MemoryEditPatch {
  content?: string;
  category?: MemoryCategory;
  spaceId?: string | null;
}

export type DownloadText = (filename: string, content: string, mime?: string) => void;

/**
 * Everything the memory center needs from the core layer. The default implementation lives in
 * `api.ts` and is wired to the public `src/lib/index.ts` exports; tests inject a fake object so
 * the UI never depends on a live database.
 */
export interface MemoryCenterApi {
  getState(): Promise<IceMemoryState>;
  listSpaces(): Promise<StudySpace[]>;
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  subscribe(cb: () => void): () => void;
  consolidate(): Promise<IceMemoryBatch>;
  confirmCandidate(candidateId: string): Promise<LongTermMemory>;
  resolveConflict(conflictId: string, resolution: MemoryConflictResolution, content?: string): Promise<boolean>;
  undoBatch(batchId: string): Promise<boolean>;
  clearJournal(filter?: MemoryClearFilter): Promise<void>;
  exportAll(): Promise<string>;
  createMemory(input: MemoryDraft): Promise<LongTermMemory>;
  updateMemory(id: string, patch: MemoryEditPatch): Promise<LongTermMemory | undefined>;
  confirmMemory(id: string): Promise<LongTermMemory | undefined>;
  rejectMemory(id: string): Promise<LongTermMemory | undefined>;
  toggleLock(id: string, locked: boolean): Promise<LongTermMemory | undefined>;
  deleteMemory(id: string): Promise<boolean>;
  rejectCandidate(candidateId: string): Promise<boolean>;
  analyzeSpaceMemories?(spaceId: string): Promise<AnalyzeSpaceMemoriesResult>;
  analyzeLearnerMemories?(opts?: { spaceId?: string | null; full?: boolean }): Promise<AnalyzeSpaceMemoriesResult>;
  organizeMemoriesWithAi?(scope?: { spaceId?: string | null; includeGlobal?: boolean }): Promise<OrganizeMemoriesResult>;
  buildLearnerProfile?(scope: string | null | undefined): Promise<LearnerMemoryProfile>;
  detectConflicts?(spaceId: string): Promise<MemoryConflictDetail[]>;
  aiConfigured?(): boolean;
}

export interface MemoryDataFilter {
  kind: EventKindFilter;
  date: string;
  space: string;
  query: string;
}

export const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  identity: '身份背景',
  preference: '学习偏好',
  confusion: '易混概念',
  terminology: '专业术语',
  habit: '学习习惯',
  goal: '学习目标'
};

export const CATEGORIES = Object.keys(CATEGORY_LABELS) as MemoryCategory[];

export const PROFILE_SECTION_LABELS: Record<LearnerProfileSectionKey, string> = {
  identity: '身份背景',
  goal: '学习目标',
  preference: '学习偏好',
  habit: '学习习惯',
  confusion: '易混概念',
  english: '英语学习证据'
};

export const PROFILE_SECTION_ORDER: LearnerProfileSectionKey[] = [
  'identity',
  'goal',
  'preference',
  'habit',
  'confusion',
  'english'
];

export const SOURCE_LABELS: Record<LongTermMemory['sourceType'], string> = {
  manual: '手动录入',
  chat: '对话提炼',
  exam: '测验归纳',
  reading: '阅读沉淀',
  ai: 'AI 分析'
};

export const EVENT_KIND_LABELS: Record<IceMemoryEvent['kind'], string> = {
  behavior: '学习行为',
  conversation: '对话事件'
};

export const EMPTY_MEMORY_STATE: IceMemoryState = {
  events: [],
  summaries: [],
  candidates: [],
  conflicts: [],
  batches: [],
  memories: []
};

/** Mirrors `LOCKED_MEMORY_TAG` in the memory store; kept local so the view stays dependency-free. */
export function isMemoryLockedLocal(memory: Pick<LongTermMemory, 'tags'>): boolean {
  return Boolean(memory.tags?.includes('locked'));
}

export function localDate(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatPercent(value: number): string {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  return `${Math.round(clamped * 100)}%`;
}

export function matchesSpace(spaceId: string | null | undefined, scope: string): boolean {
  if (scope === 'all') return true;
  if (scope === 'global') return !spaceId;
  return spaceId === scope;
}

export function filterMemoryEvents(
  events: readonly IceMemoryEvent[],
  filter: MemoryDataFilter
): IceMemoryEvent[] {
  const q = filter.query.trim().toLowerCase();
  return events.filter((event) => {
    if (filter.kind !== 'all' && event.kind !== filter.kind) return false;
    if (!matchesSpace(event.spaceId, filter.space)) return false;
    if (filter.date && localDate(event.createdAt) !== filter.date) return false;
    if (!q) return true;
    return (
      event.text.toLowerCase().includes(q) ||
      event.sourceId.toLowerCase().includes(q) ||
      CATEGORY_LABELS[event.category].toLowerCase().includes(q)
    );
  });
}

export function filterMemorySummaries(
  summaries: readonly IceMemorySummary[],
  events: readonly IceMemoryEvent[],
  filter: MemoryDataFilter
): IceMemorySummary[] {
  const q = filter.query.trim().toLowerCase();
  const eventById = new Map(events.map((event) => [event.id, event]));
  return summaries.filter((summary) => {
    if (!matchesSpace(summary.spaceId, filter.space)) return false;
    if (filter.date && localDate(summary.createdAt) !== filter.date) return false;
    if (
      filter.kind !== 'all' &&
      !summary.eventIds.some((eventId) => eventById.get(eventId)?.kind === filter.kind)
    ) {
      return false;
    }
    if (!q) return true;
    return summary.text.toLowerCase().includes(q);
  });
}

export function buildFilteredExport(
  state: IceMemoryState,
  filter: MemoryDataFilter,
  now = Date.now()
): string {
  const events = filterMemoryEvents(state.events, filter).sort((a, b) => b.createdAt - a.createdAt);
  const summaries = filterMemorySummaries(state.summaries, state.events, filter).sort(
    (a, b) => b.createdAt - a.createdAt
  );
  return JSON.stringify(
    {
      exportedAt: new Date(now).toISOString(),
      filter: {
        kind: filter.kind,
        date: filter.date || null,
        space: filter.space,
        query: filter.query.trim()
      },
      events,
      summaries
    },
    null,
    2
  );
}

export function downloadText(filename: string, content: string, mime = 'application/json'): void {
  try {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return;
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  } catch {
    // Environments without downloads (tests, restricted webviews) still keep the exported JSON in memory.
  }
}

export const LOCKED_MEMORY_LABEL = '锁定，不让自动整理改动';

export function batchSummaryText(batch: IceMemoryBatch): string {
  if (batch.candidateIds.length === 0 && batch.conflictIds.length === 0) {
    return batch.summaryIds.length > 0
      ? `整理完成：更新 ${batch.summaryIds.length} 条摘要，没有新的待确认记忆。`
      : '整理完成：没有新的行为或对话数据需要整理。';
  }
  if (batch.organizedWithAi) {
    return `AI 整理完成：生成 ${batch.candidateIds.length} 条待确认记忆，有 ${batch.conflictIds.length} 处需要你确认。`;
  }
  return `整理完成：生成 ${batch.candidateIds.length} 条待确认记忆，有 ${batch.conflictIds.length} 处和之前的记录不一致。`;
}

/**
 * Mirrors the sensitive-content pattern in core `src/lib/ice/memory.ts` so manually
 * created/edited memories are rejected before saving instead of silently disappearing from
 * `getIceMemoryState()` (which filters memories via `safeMemory`).
 */
const SENSITIVE_MEMORY_PATTERN =
  /(?:client[_ -]?secret|refresh[_ -]?token|cookie|token\s*[:=]|secret\s*[:=]|账号|账户|private key|password|passwd|密钥|密码|口令|验证码|私钥|剪贴板|身份证|银行卡|api[ _-]?key|access[ _-]?token|authorization|bearer\s|sk-[\w-]+|-----BEGIN|https?:\/\/|[\w.+-]+@[\w.-]+\.|\d{11,})/i;

export function isSensitiveMemoryText(value: string | null | undefined): boolean {
  return Boolean(value && SENSITIVE_MEMORY_PATTERN.test(value));
}

export interface SensitiveMemoryFields {
  content?: string | null;
  evidence?: string | null;
  sourceId?: string | null;
  spaceId?: string | null;
  tags?: readonly string[] | null;
}

/** Returns the Chinese label of the first field that matches core's sensitive filter. */
export function findSensitiveMemoryField(fields: SensitiveMemoryFields): string | null {
  if (isSensitiveMemoryText(fields.content)) return '内容';
  if (isSensitiveMemoryText(fields.evidence)) return '依据或备注';
  if (isSensitiveMemoryText(fields.sourceId)) return '来源记录';
  if (isSensitiveMemoryText(fields.spaceId)) return '所属课程';
  if ((fields.tags ?? []).some((tag) => isSensitiveMemoryText(tag))) return '标签';
  return null;
}

export function sensitiveMemoryMessage(field: string): string {
  return `${field}包含疑似敏感信息（如链接、邮箱、密码或密钥、验证码、证件/银行卡号、11 位以上数字），无法保存为学习记忆。请修改后再试。`;
}

/** Local calendar day range as inclusive timestamps (mirrors the UI date filter). */
export function localDayRange(date: string): { from: number; to: number } | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day) {
    return undefined;
  }
  const end = new Date(year, month - 1, day + 1, 0, 0, 0, 0);
  return { from: start.getTime(), to: end.getTime() - 1 };
}

export interface JournalClearPlanInput {
  /** `undefined` = all courses (no space filter); `''` matches no events (safe no-op). */
  spaceId?: string;
  kind: EventKindFilter;
  date: string;
}

/**
 * Builds the `clearIceMemoryData(filter)` argument. Returns `undefined` only when there is no
 * space/kind/date restriction, which tells core to clear the whole journal (all courses).
 */
export function buildJournalClearFilter(options: JournalClearPlanInput): MemoryClearFilter | undefined {
  const filter: MemoryClearFilter = {};
  let hasFilter = false;
  if (options.spaceId !== undefined) {
    filter.spaceId = options.spaceId;
    hasFilter = true;
  }
  if (options.kind !== 'all') {
    filter.kind = options.kind;
    hasFilter = true;
  }
  const range = options.date ? localDayRange(options.date) : undefined;
  if (range) {
    filter.from = range.from;
    filter.to = range.to;
    hasFilter = true;
  }
  return hasFilter ? filter : undefined;
}

export interface JournalClearTargets {
  events: IceMemoryEvent[];
  summaries: IceMemorySummary[];
  candidates: IceMemoryCandidate[];
  conflicts: IceMemoryConflict[];
  batches: IceMemoryBatch[];
}

/**
 * Mirrors core `clearIceMemoryData(filter)` derivation: matching events are removed, summaries
 * referencing them are discarded, then candidates/conflicts/batches derived from those summaries.
 * Without a filter, everything in the journal (including orphan rows) is cleared.
 */
export function journalClearTargets(state: IceMemoryState, filter?: MemoryClearFilter): JournalClearTargets {
  if (!filter) {
    return {
      events: state.events,
      summaries: state.summaries,
      candidates: state.candidates,
      conflicts: state.conflicts,
      batches: state.batches
    };
  }
  const events = state.events.filter(
    (event) =>
      (filter.spaceId === undefined || filter.spaceId === event.spaceId) &&
      (!filter.kind || filter.kind === event.kind) &&
      (filter.from === undefined || event.createdAt >= filter.from) &&
      (filter.to === undefined || event.createdAt <= filter.to)
  );
  const removedEventIds = new Set(events.map((event) => event.id));
  const summaryIds = new Set(
    state.summaries
      .filter((summary) => summary.eventIds.some((eventId) => removedEventIds.has(eventId)))
      .map((summary) => summary.id)
  );
  const summaries = state.summaries.filter((summary) => summaryIds.has(summary.id));
  const candidates = state.candidates.filter((candidate) => summaryIds.has(candidate.summaryId));
  const candidateIds = new Set(candidates.map((candidate) => candidate.id));
  return {
    events,
    summaries,
    candidates,
    conflicts: state.conflicts.filter((conflict) =>
      conflict.candidateMemoryId ? candidateIds.has(conflict.candidateMemoryId) : false
    ),
    batches: state.batches.filter((batch) => batch.summaryIds.some((summaryId) => summaryIds.has(summaryId)))
  };
}

export interface ConflictCleanupResult {
  attempted: number;
  rejected: number;
  failed: number;
  errors: string[];
}

/**
 * After deleting long-term memories, Ice conflicts that referenced them as `existingMemoryId`
 * cannot be resolved by `resolveIceMemoryConflict`. Calls `rejectIceMemoryCandidate` for each
 * affected candidate so core removes both the candidate and its conflicts.
 */
export async function cleanupConflictsForDeletedMemories(
  api: Pick<MemoryCenterApi, 'getState' | 'rejectCandidate'>,
  deletedMemoryIds: readonly string[]
): Promise<ConflictCleanupResult> {
  const result: ConflictCleanupResult = { attempted: 0, rejected: 0, failed: 0, errors: [] };
  if (deletedMemoryIds.length === 0) return result;
  const deleted = new Set(deletedMemoryIds);
  let state: IceMemoryState;
  try {
    state = await api.getState();
  } catch (err) {
    result.failed += 1;
    result.errors.push(err instanceof Error ? err.message : '读取冲突数据失败');
    return result;
  }
  const candidateIds = new Set<string>();
  for (const conflict of state.conflicts) {
    if (deleted.has(conflict.existingMemoryId) && conflict.candidateMemoryId) {
      candidateIds.add(conflict.candidateMemoryId);
    }
  }
  if (candidateIds.size === 0) return result;
  if (typeof api.rejectCandidate !== 'function') {
    result.failed += candidateIds.size;
    result.errors.push('当前接口不支持忽略候选记忆');
    return result;
  }
  for (const candidateId of candidateIds) {
    result.attempted += 1;
    try {
      const ok = await api.rejectCandidate(candidateId);
      if (ok === true) {
        result.rejected += 1;
      } else {
        result.failed += 1;
        result.errors.push('未能清理关联的整理候选或冲突');
      }
    } catch (err) {
      result.failed += 1;
      result.errors.push(err instanceof Error ? err.message : '清理关联冲突失败');
    }
  }
  return result;
}

/**
 * Returns a Chinese stale reason when an Ice conflict can no longer be resolved through the
 * normal actions (existing memory gone/changed, or candidate gone), otherwise `null`.
 */
export function conflictStaleReason(
  conflict: Pick<IceMemoryConflict, 'existingMemoryId' | 'candidateMemoryId' | 'existingContent'>,
  memoryById: ReadonlyMap<string, LongTermMemory>,
  candidateById: ReadonlyMap<string, IceMemoryCandidate>
): string | null {
  const existing = memoryById.get(conflict.existingMemoryId);
  if (!existing) return '原记忆已删除或不存在';
  if (existing.content !== conflict.existingContent) return '原记忆内容已变化';
  const candidateId = conflict.candidateMemoryId;
  if (!candidateId) return '候选记忆已不存在';
  const candidate = candidateById.get(candidateId) ?? memoryById.get(candidateId);
  if (!candidate) return '候选记忆已不存在';
  return null;
}

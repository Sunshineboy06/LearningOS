import { LOCKED_MEMORY_TAG, isMemoryEnabled, isMemoryLocked, buildBilingualBag, cosineSimilarity, textSimilarity } from './memory';
import { aiConfigured, complete, getAiSettings, parseAiJson } from './ai';
import { db } from './db';
import { memoryChanged, timelineChanged, trashChanged } from './events';
import {
  AiError,
  type LongTermMemory,
  type MemoryCategory,
  type MemoryConflict,
  type MemoryStatus,
  type TimelineEvent,
  type TrashItem
} from './types';

const TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const VALID_CATEGORIES: ReadonlySet<MemoryCategory> = new Set([
  'preference',
  'confusion',
  'terminology',
  'habit',
  'goal'
]);

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: '学习偏好',
  confusion: '易混概念',
  terminology: '专业术语',
  habit: '学习习惯',
  goal: '学习目标'
};

const NEGATIVE_MARKERS = [
  '不要', '不想', '不喜欢', '不偏好', '不希望', '不需要', '不用', '避免', '讨厌', '反感', '排斥',
  '切忌', '拒绝', '停止', '不再', '并非', '不是', '别用', '别', '无需', '少用', '不擅长', '不懂',
  'not', 'never', 'avoid', 'dislike', 'dont', "don't", 'no', 'stop', 'hate', 'without'
];

const POSITIVE_MARKERS = [
  '喜欢', '偏好', '希望', '需要', '习惯', '优先', '总是', '经常', '擅长', '倾向', '推荐', '多用',
  'prefer', 'like', 'love', 'always', 'want', 'need', 'enjoy', 'favor', 'focus'
];

const OPPOSING_TERM_PAIRS: ReadonlyArray<[string[], string[]]> = [
  [['简短', '简洁', '精简', '概括', '短句', 'brief', 'concise', 'short'], ['详细', '深入', '详尽', '展开', '长文', 'detailed', 'thorough', 'verbose']],
  [['中文', '汉语', '母语', 'chinese'], ['纯英文', '全英文', '仅英文', 'english only']],
  [['早上', '早晨', '清晨', '上午', 'morning'], ['晚上', '夜间', '深夜', '熬夜', 'night', 'evening']],
  [['理论', '公式', '推导', 'theory'], ['实战', '案例', '代码', '例子', 'practice', 'example']],
  [['快节奏', '速成', '加速', 'fast'], ['慢节奏', '循序渐进', '放慢', 'slow']]
];

export interface CreateMemoryInput {
  spaceId?: string | null;
  category: MemoryCategory;
  content: string;
  evidence?: string;
  sourceType?: LongTermMemory['sourceType'];
  sourceId?: string;
  confidence?: number;
  status?: MemoryStatus;
  tags?: string[];
  locked?: boolean;
}

/** W4: what the user may correct on a memory. `spaceId: null` makes it global. */
export interface UpdateMemoryPatch {
  content?: string;
  category?: MemoryCategory;
  spaceId?: string | null;
}

export interface MemoryConflictDetail extends MemoryConflict {
  similarity: number;
  conflictKind: 'contradiction' | 'duplicate';
}

export interface AnalyzeSpaceMemoriesResult {
  ok: boolean;
  reason?: 'no_chats' | 'ai_not_configured' | 'ai_parse_failed' | 'ai_error';
  message: string;
  created: LongTermMemory[];
  skippedDuplicates: number;
  conflicts: MemoryConflictDetail[];
}

function normalizeTags(tags?: string[], locked?: boolean): string[] | undefined {
  const set = new Set<string>();
  for (const tag of tags ?? []) {
    const trimmed = tag.trim();
    if (trimmed) set.add(trimmed);
  }
  if (locked === true) set.add(LOCKED_MEMORY_TAG);
  if (locked === false) set.delete(LOCKED_MEMORY_TAG);
  return set.size > 0 ? Array.from(set) : undefined;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.7;
  return Math.max(0, Math.min(1, value));
}

function normalizeForVector(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, ' ')
    .trim();
}

function stripPolarityWords(text: string): string {
  let out = text.toLowerCase();
  for (const marker of [...NEGATIVE_MARKERS, ...POSITIVE_MARKERS]) {
    if (/^[a-z']+$/i.test(marker)) {
      out = out.replace(new RegExp(`\\b${marker.replace(/'/g, "'?")}\\b`, 'gi'), ' ');
    } else {
      out = out.replaceAll(marker, ' ');
    }
  }
  return out;
}

/** Build a bilingual (Chinese 2-gram + English word/bigram) bag-of-features vector. */

function hasMarker(text: string, markers: readonly string[]): boolean {
  const lower = text.toLowerCase();
  for (const marker of markers) {
    if (/^[a-z']+$/i.test(marker)) {
      if (new RegExp(`\\b${marker.replace(/'/g, "'?")}\\b`, 'i').test(lower)) return true;
    } else if (lower.includes(marker)) {
      return true;
    }
  }
  return false;
}

function termIsNegated(text: string, index: number): boolean {
  const prefix = text.slice(Math.max(0, index - 8), index);
  return /(?:不要|不想|不喜欢|不偏好|不用|避免|别|无需|停止|不再|并非|不是|不|not\s+|never\s+|avoid\s+|don'?t\s+|no\s+)$/i.test(prefix.trimEnd());
}

function hasAffirmedTerm(text: string, terms: readonly string[]): boolean {
  const lower = text.toLowerCase();
  for (const term of terms) {
    let idx = lower.indexOf(term);
    while (idx !== -1) {
      if (!termIsNegated(lower, idx)) return true;
      idx = lower.indexOf(term, idx + term.length);
    }
  }
  return false;
}

function hasOpposingTerms(a: string, b: string): boolean {
  for (const [groupA, groupB] of OPPOSING_TERM_PAIRS) {
    const aLeft = hasAffirmedTerm(a, groupA);
    const aRight = hasAffirmedTerm(a, groupB);
    const bLeft = hasAffirmedTerm(b, groupA);
    const bRight = hasAffirmedTerm(b, groupB);
    if ((aLeft && !aRight && bRight && !bLeft) || (aRight && !aLeft && bLeft && !bRight)) {
      return true;
    }
  }
  return false;
}

function sharedTokenCount(a: Map<string, number>, b: Map<string, number>): number {
  let shared = 0;
  for (const k of a.keys()) {
    if (b.has(k)) shared++;
  }
  return shared;
}

function hasPolarityConflict(a: string, b: string): boolean {
  const negA = hasMarker(a, NEGATIVE_MARKERS);
  const negB = hasMarker(b, NEGATIVE_MARKERS);
  const posA = hasMarker(a, POSITIVE_MARKERS);
  const posB = hasMarker(b, POSITIVE_MARKERS);

  const bagA = buildBilingualBag(stripPolarityWords(a));
  const bagB = buildBilingualBag(stripPolarityWords(b));
  const topicSim = cosineSimilarity(bagA, bagB);
  const shared = sharedTokenCount(bagA, bagB);

  if (negA !== negB) {
    if (topicSim >= 0.22 && (shared >= 2 || topicSim >= 0.35) && (posA || posB || topicSim >= 0.4)) {
      return true;
    }
  }
  if (hasOpposingTerms(a, b) && (topicSim >= 0.1 || shared >= 1)) {
    return true;
  }
  return false;
}

async function recordMemoryTimeline(memory: LongTermMemory): Promise<void> {
  const event: TimelineEvent = {
    id: crypto.randomUUID(),
    type: 'memory_confirmed',
    title: `确认长期记忆：${memory.content.slice(0, 36)}`,
    detail: `[${CATEGORY_LABELS[memory.category]}] ${memory.content}`,
    spaceId: memory.spaceId ?? undefined,
    entityId: memory.id,
    meta: { category: memory.category, sourceType: memory.sourceType },
    createdAt: Date.now()
  };
  await db.timelineEvents.add(event);
  timelineChanged.emit();
}

export async function listMemories(
  spaceId?: string | null,
  status?: MemoryStatus
): Promise<LongTermMemory[]> {
  let rows: LongTermMemory[];
  if (typeof spaceId === 'string' && spaceId.trim()) {
    rows = await db.memories.where('spaceId').equals(spaceId).toArray();
  } else {
    rows = await db.memories.toArray();
    if (spaceId === null) {
      rows = rows.filter((m) => m.spaceId == null);
    }
  }
  return rows
    .filter((m) => m.deletedAt === undefined && (!status || m.status === status))
    .sort((a, b) => {
      const lockDiff = Number(isMemoryLocked(b)) - Number(isMemoryLocked(a));
      if (lockDiff !== 0) return lockDiff;
      return b.updatedAt - a.updatedAt;
    });
}

export async function createMemory(input: CreateMemoryInput): Promise<LongTermMemory> {
  const content = input.content.trim();
  if (!content) throw new Error('记忆内容不能为空');
  if (!VALID_CATEGORIES.has(input.category)) {
    throw new Error(`不支持的记忆分类：${String(input.category)}`);
  }

  const now = Date.now();
  const sourceType = input.sourceType ?? 'manual';
  const status: MemoryStatus = input.status ?? (sourceType === 'manual' ? 'confirmed' : 'candidate');
  const confidence = clamp01(input.confidence ?? (sourceType === 'manual' ? 1 : 0.72));

  const memory: LongTermMemory = {
    id: crypto.randomUUID(),
    spaceId: input.spaceId ?? null,
    category: input.category,
    content,
    evidence: input.evidence?.trim() || undefined,
    sourceType,
    sourceId: input.sourceId,
    confidence,
    status,
    tags: normalizeTags(input.tags, input.locked),
    createdAt: now,
    updatedAt: now
  };

  await db.memories.add(memory);
  memoryChanged.emit();
  return memory;
}

/**
 * W4: the user corrects a memory in place. Status, lock and evidence are kept; an edited
 * candidate still waits for confirmation. Locked memories can be edited by the user (the lock
 * only guards against deletion and AI clean-ups).
 */
export async function updateMemory(id: string, patch: UpdateMemoryPatch): Promise<LongTermMemory | undefined> {
  const existing = await db.memories.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;
  const content = patch.content !== undefined ? patch.content.trim() : existing.content;
  if (!content) throw new Error('记忆内容不能为空');
  if (patch.category !== undefined && !VALID_CATEGORIES.has(patch.category)) {
    throw new Error(`不支持的记忆分类：${String(patch.category)}`);
  }
  let spaceId = existing.spaceId ?? null;
  if (patch.spaceId !== undefined) {
    spaceId = patch.spaceId && patch.spaceId.trim() ? patch.spaceId : null;
    if (spaceId) {
      const space = await db.spaces.get(spaceId);
      if (!space || space.deletedAt !== undefined) throw new Error('找不到这门课程');
    }
  }
  const updated: LongTermMemory = {
    ...existing,
    content,
    category: patch.category ?? existing.category,
    spaceId,
    updatedAt: Date.now()
  };
  await db.memories.put(updated);
  memoryChanged.emit();
  return updated;
}

export async function confirmMemory(id: string): Promise<LongTermMemory | undefined> {
  const existing = await db.memories.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;
  const wasConfirmed = existing.status === 'confirmed';
  const updated: LongTermMemory = {
    ...existing,
    status: 'confirmed',
    updatedAt: Date.now()
  };
  await db.memories.put(updated);
  memoryChanged.emit();
  if (!wasConfirmed) {
    await recordMemoryTimeline(updated);
  }
  return updated;
}

export async function rejectMemory(id: string): Promise<LongTermMemory | undefined> {
  const existing = await db.memories.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;
  if (isMemoryLocked(existing)) {
    throw new Error('该记忆已锁定，请先解锁后再拒绝');
  }
  const updated: LongTermMemory = {
    ...existing,
    status: 'rejected',
    updatedAt: Date.now()
  };
  await db.memories.put(updated);
  memoryChanged.emit();
  return updated;
}

export async function toggleMemoryLock(id: string, locked: boolean): Promise<LongTermMemory | undefined> {
  const existing = await db.memories.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;
  const updated: LongTermMemory = {
    ...existing,
    tags: normalizeTags(existing.tags, locked),
    updatedAt: Date.now()
  };
  await db.memories.put(updated);
  memoryChanged.emit();
  return updated;
}

export async function deleteMemory(id: string, opts?: { force?: boolean }): Promise<boolean> {
  const existing = await db.memories.get(id);
  if (!existing || existing.deletedAt !== undefined) return false;
  if (isMemoryLocked(existing) && !opts?.force) {
    throw new Error('该记忆已锁定，请先解锁后再删除');
  }
  const now = Date.now();
  const updated: LongTermMemory = {
    ...existing,
    deletedAt: now,
    updatedAt: now
  };
  const trashItem: TrashItem = {
    id: `memory:${existing.id}`,
    entityType: 'memory',
    entityId: existing.id,
    title: existing.content.slice(0, 60),
    spaceId: existing.spaceId ?? undefined,
    snapshot: existing,
    deletedAt: now,
    expiresAt: now + TRASH_TTL_MS
  };
  await db.transaction('rw', db.memories, db.trashItems, async () => {
    await db.memories.put(updated);
    await db.trashItems.put(trashItem);
  });
  memoryChanged.emit();
  trashChanged.emit();
  return true;
}

export async function detectMemoryConflicts(spaceId: string): Promise<MemoryConflictDetail[]> {
  const all = (await listMemories(spaceId)).filter((m) => m.status !== 'rejected');
  if (all.length < 2) return [];

  const vectors = all.map((m) => buildBilingualBag(m.content));
  const conflicts: MemoryConflictDetail[] = [];
  const now = Date.now();

  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      const sameCategory = a.category === b.category;
      const rawSim = cosineSimilarity(vectors[i], vectors[j]);
      const normalizedSame = normalizeForVector(a.content) === normalizeForVector(b.content);
      const contradiction = sameCategory && hasPolarityConflict(a.content, b.content);
      const duplicate = normalizedSame || (sameCategory ? rawSim >= 0.6 : rawSim >= 0.8);

      if (!contradiction && !duplicate) continue;

      // Order: confirmed first as existing, else older first
      let existing = a;
      let candidate = b;
      if (b.status === 'confirmed' && a.status !== 'confirmed') {
        existing = b;
        candidate = a;
      } else if (a.status === b.status && b.createdAt < a.createdAt) {
        existing = b;
        candidate = a;
      }

      const similarity = normalizedSame ? 1 : Number(rawSim.toFixed(3));
      const conflictKind = contradiction ? 'contradiction' : 'duplicate';
      const reason = contradiction
        ? `同类别（${CATEGORY_LABELS[existing.category]}）记忆存在语义冲突，建议确认保留其一`
        : `内容高度相似（相似度 ${Math.round(similarity * 100)}%），建议合并或去重`;

      conflicts.push({
        id: `conflict:${existing.id}:${candidate.id}`,
        existingMemoryId: existing.id,
        candidateMemoryId: candidate.id,
        existingContent: existing.content,
        candidateContent: candidate.content,
        reason,
        detectedAt: now,
        resolved: false,
        similarity,
        conflictKind
      });
    }
  }

  return conflicts.sort((a, b) => {
    if (a.conflictKind !== b.conflictKind) return a.conflictKind === 'contradiction' ? -1 : 1;
    return b.similarity - a.similarity;
  });
}

interface ParsedMemoriesResult {
  valid: boolean;
  items: Array<{
    category: MemoryCategory;
    content: string;
    evidence?: string;
    confidence: number;
    tags?: string[];
  }>;
}

function parseExtractedMemories(raw: string): ParsedMemoriesResult {
  const parsed = parseAiJson(raw);
  let list: unknown[] | undefined;

  if (parsed && Array.isArray(parsed.memories)) {
    list = parsed.memories;
  } else {
    // Fallback if model returned a bare JSON array (including valid empty `[]`)
    const cleaned = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? raw;
    try {
      const maybeArray = JSON.parse(cleaned);
      if (Array.isArray(maybeArray)) list = maybeArray;
    } catch {
      list = undefined;
    }
  }

  if (!list) return { valid: false, items: [] };
  const results: ParsedMemoriesResult['items'] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawCat = typeof rec.category === 'string' ? rec.category.trim().toLowerCase() : '';
    const category: MemoryCategory = VALID_CATEGORIES.has(rawCat as MemoryCategory)
      ? (rawCat as MemoryCategory)
      : 'preference';
    const content = typeof rec.content === 'string' ? rec.content.trim() : '';
    if (!content) continue;
    const evidence = typeof rec.evidence === 'string' && rec.evidence.trim() ? rec.evidence.trim() : undefined;
    const confidence = clamp01(typeof rec.confidence === 'number' ? rec.confidence : 0.72);
    const tags = Array.isArray(rec.tags)
      ? rec.tags.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).map((t) => t.trim())
      : undefined;
    results.push({ category, content, evidence, confidence, tags });
  }
  return { valid: true, items: results };
}

export async function analyzeSpaceMemories(
  spaceId: string,
  signal?: AbortSignal
): Promise<AnalyzeSpaceMemoriesResult> {
  // Collect all chat sessions in this space (directly attached or via articles in this space)
  const [spaceSessions, spaceArticles] = await Promise.all([
    db.chatSessions.where('spaceId').equals(spaceId).toArray(),
    db.articleSummaries.where('spaceId').equals(spaceId).toArray()
  ]);

  const activeArticleIds = spaceArticles
    .filter((a) => a.deletedAt === undefined)
    .map((a) => a.id);

  const articleSessions = activeArticleIds.length > 0
    ? await db.chatSessions.where('articleId').anyOf(activeArticleIds).toArray()
    : [];

  const sessionMap = new Map<string, (typeof spaceSessions)[number]>();
  for (const s of [...spaceSessions, ...articleSessions]) {
    sessionMap.set(s.id, s);
  }
  const sessionIds = Array.from(sessionMap.keys());

  const messages = sessionIds.length > 0
    ? (await db.chatMessages.where('sessionId').anyOf(sessionIds).toArray()).sort(
        (a, b) => a.createdAt - b.createdAt
      )
    : [];

  if (messages.length === 0) {
    return {
      ok: false,
      reason: 'no_chats',
      message: '当前课程尚无对话记录，请先在伴读问答中交流后再提取长期记忆。',
      created: [],
      skippedDuplicates: 0,
      conflicts: await detectMemoryConflicts(spaceId)
    };
  }

  const settings = getAiSettings();
  if (!aiConfigured() || !settings) {
    return {
      ok: false,
      reason: 'ai_not_configured',
      message: '未配置 AI API Key，无法自动分析跨会话记忆。请前往设置配置后重试，或手动添加记忆。',
      created: [],
      skippedDuplicates: 0,
      conflicts: await detectMemoryConflicts(spaceId)
    };
  }

  const existingMemories = (await listMemories(spaceId)).filter((m) => m.status !== 'rejected');
  const recentMessages = messages.slice(-40);
  const transcript = recentMessages
    .map((m) => `${m.role === 'user' ? '学习者' : '助教'}：${m.content.slice(0, 400)}`)
    .join('\n')
    .slice(0, 8000);

  const existingSummary = existingMemories.length > 0
    ? existingMemories.map((m) => `- [${m.category}] ${m.content}`).join('\n')
    : '（暂无已有记忆）';

  const systemPrompt = [
    '你是学习者长期记忆分析助手。请从下面的课程学习对话中提取值得长期保留的学习者画像记忆。',
    '分类仅限：preference（学习偏好）、confusion（易混概念/薄弱误区）、terminology（常用专业术语）、habit（学习习惯）、goal（学习目标）。',
    '只输出严格 JSON：{"memories":[{"category":"preference","content":"简洁的简体中文记忆描述","evidence":"对话依据简述","confidence":0.8,"tags":["标签"]}]}。',
    '要求：最多提取 6 条高价值记忆；不要重复已有记忆；如果对话中没有明显长期记忆，返回 {"memories":[]}。'
  ].join('\n');

  const userPrompt = `已有记忆：\n${existingSummary}\n\n最近对话记录：\n${transcript}`;

  let rawResponse: string;
  try {
    rawResponse = await complete(
      settings,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      900,
      signal
    );
  } catch (error) {
    if (error instanceof AiError && error.code === 'aborted') {
      throw error;
    }
    const message = error instanceof Error ? error.message : 'AI 分析失败';
    return {
      ok: false,
      reason: 'ai_error',
      message,
      created: [],
      skippedDuplicates: 0,
      conflicts: await detectMemoryConflicts(spaceId)
    };
  }

  const parsedResult = parseExtractedMemories(rawResponse);
  if (!parsedResult.valid) {
    return {
      ok: false,
      reason: 'ai_parse_failed',
      message: 'AI 返回的内容格式无法解析，请稍后重试。',
      created: [],
      skippedDuplicates: 0,
      conflicts: await detectMemoryConflicts(spaceId)
    };
  }
  const extracted = parsedResult.items;

  const created: LongTermMemory[] = [];
  let skippedDuplicates = 0;
  const comparePool = [...existingMemories];

  for (const item of extracted) {
    const isDuplicate = comparePool.some(
      (existing) =>
        normalizeForVector(existing.content) === normalizeForVector(item.content) ||
        (existing.category === item.category && textSimilarity(existing.content, item.content) >= 0.85)
    );
    if (isDuplicate) {
      skippedDuplicates++;
      continue;
    }
    const now = Date.now();
    const memory: LongTermMemory = {
      id: crypto.randomUUID(),
      spaceId,
      category: item.category,
      content: item.content,
      evidence: item.evidence,
      sourceType: 'chat',
      sourceId: sessionIds[sessionIds.length - 1],
      confidence: item.confidence,
      status: 'candidate',
      tags: normalizeTags(item.tags, false),
      createdAt: now,
      updatedAt: now
    };
    await db.memories.add(memory);
    created.push(memory);
    comparePool.push(memory);
  }

  if (created.length > 0) memoryChanged.emit();
  const conflicts = await detectMemoryConflicts(spaceId);

  return {
    ok: true,
    message: created.length > 0
      ? `已提取 ${created.length} 条候选记忆${skippedDuplicates > 0 ? `（跳过 ${skippedDuplicates} 条重复）` : ''}。`
      : '未发现需要新增的长期记忆。',
    created,
    skippedDuplicates,
    conflicts
  };
}

export async function buildMemoryPromptContext(
  spaceId?: string | null,
  opts: { includeGlobal?: boolean; maxItems?: number; maxChars?: number; touchLastUsed?: boolean } = {}
): Promise<string> {
  // W4: the master switch is off, so no AI feature gets long-term memories.
  if (!isMemoryEnabled()) return '';
  const includeGlobal = opts.includeGlobal ?? true;
  const maxItems = Math.max(1, opts.maxItems ?? 20);
  const maxChars = Math.max(200, opts.maxChars ?? 1600);

  const [spaceConfirmed, globalConfirmed] = await Promise.all([
    spaceId ? listMemories(spaceId, 'confirmed') : Promise.resolve([]),
    includeGlobal || !spaceId ? listMemories(null, 'confirmed') : Promise.resolve([])
  ]);

  const seen = new Set<string>();
  const combined: LongTermMemory[] = [];
  for (const m of [...spaceConfirmed, ...globalConfirmed]) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    combined.push(m);
  }

  if (combined.length === 0) return '';

  combined.sort((a, b) => {
    const lockDiff = Number(isMemoryLocked(b)) - Number(isMemoryLocked(a));
    if (lockDiff !== 0) return lockDiff;
    const scopeDiff = Number(Boolean(b.spaceId)) - Number(Boolean(a.spaceId));
    if (scopeDiff !== 0) return scopeDiff;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return b.updatedAt - a.updatedAt;
  });

  const header = '【学习者长期记忆（请在回答、讲解与规划时优先遵循）】';
  const lines: string[] = [header];
  let totalChars = header.length;
  const usedIds: string[] = [];

  for (const m of combined.slice(0, maxItems)) {
    const line = `- [${CATEGORY_LABELS[m.category]}] ${m.content}`;
    if (totalChars + line.length + 1 > maxChars) break;
    lines.push(line);
    totalChars += line.length + 1;
    usedIds.push(m.id);
  }

  if (usedIds.length === 0) return '';

  if (opts.touchLastUsed) {
    const now = Date.now();
    await db.transaction('rw', db.memories, async () => {
      for (const id of usedIds) {
        await db.memories.update(id, { lastUsedAt: now });
      }
    });
  }

  return lines.join('\n');
}

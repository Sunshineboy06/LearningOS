import type { IceMemoryBatch, IceMemoryCandidate, IceMemoryConflict, IceMemoryEvent, IceMemoryState, IceToolResult, MemoryCategory, LongTermMemory } from '../types';
import { db } from '../db';
import { listMemories, isMemoryEnabled, isMemoryLocked, createMemory, updateMemory, deleteMemory, textSimilarity } from '../memory';
import { formatLocalDate } from '../planner';
import { fail } from './manifest';

type Journal = Omit<IceMemoryState, 'memories'>;
const key = 'ice.memory.journal.v1';
const id = () => crypto.randomUUID();
const sensitive = /(?:client[_ -]?secret|refresh[_ -]?token|cookie|token\s*[:=]|secret\s*[:=]|账号|账户|private key|password|passwd|密钥|密码|口令|验证码|私钥|剪贴板|身份证|银行卡|api[ _-]?key|access[ _-]?token|authorization|bearer\s|sk-[\w-]+|-----BEGIN|https?:\/\/|[\w.+-]+@[\w.-]+\.|\d{11,})/i;
const clean = (s: string) => !!s.trim() && !sensitive.test(s);
function safeMemory(m: LongTermMemory) {
  return [m.content, m.evidence, m.sourceId, m.spaceId, ...(m.tags ?? [])].every(v => !v || !sensitive.test(v));
}
const fresh = (): Journal => ({ events: [], summaries: [], candidates: [], conflicts: [], batches: [] });
async function load(): Promise<Journal> {
  const row = await db.metadata.get(key);
  return row?.value ? JSON.parse(row.value) : fresh();
}
function save(data: Journal) { return db.metadata.put({ key, value: JSON.stringify(data) }); }
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>) {
  const next = tail.then(fn, fn);
  tail = next.catch(() => { });
  return next;
}
export async function getIceMemoryState(): Promise<IceMemoryState> {
  const memories = (await listMemories()).filter(m => safeMemory(m));
  return { ...await load(), memories };
}
export async function exportIceMemoryData() { return JSON.stringify(await getIceMemoryState(), null, 2); }
export function clearIceMemoryData(filter?: { spaceId?: string; kind?: IceMemoryEvent['kind']; from?: number; to?: number; }) {
  return serial(async () => {
    if (!filter) return db.metadata.delete(key);
    const data = await load();
    const removed = new Set(data.events.filter(e =>
      (filter.spaceId === undefined || filter.spaceId === e.spaceId) && (!filter.kind || filter.kind === e.kind) &&
      (filter.from === undefined || e.createdAt >= filter.from) && (filter.to === undefined || e.createdAt <= filter.to)
    ).map(e => e.id));
    if (!removed.size) return;
    data.events = data.events.filter(e => !removed.has(e.id));
    // Discard derived summaries when a contributing source is removed.
    const affected = new Set(data.summaries.filter(s => s.eventIds.some(e => removed.has(e))).map(s => s.id));
    data.summaries = data.summaries.filter(s => !affected.has(s.id));
    for (const c of data.candidates) if (affected.has(c.summaryId)) removeCandidate(data, c.id);
    data.batches = data.batches.filter(b => !b.summaryIds.some(s => affected.has(s)));
    await save(data);
  });
}
export function rejectIceMemoryCandidate(candidateId: string) {
  return serial(async () => {
    const data = await load();
    if (!data.candidates.some(c => c.id === candidateId)) return false;
    removeCandidate(data, candidateId);
    await save(data);
    return true;
  });
}

export async function recordIceMemoryEvent(input: Omit<IceMemoryEvent, 'createdAt' | 'id'>) {
  const event = await serial(async () => {
    if (!isMemoryEnabled() || !clean(input.text) || !clean(input.sourceId) || sensitive.test(input.spaceId ?? '')) return;
    if (!['behavior', 'conversation'].includes(input.kind) || !['preference', 'goal', 'terminology', 'confusion', 'habit'].includes(input.category)) return;
    const journal = await load();
    const e: IceMemoryEvent = {
      id: id(), kind: input.kind, sourceId: input.sourceId.slice(0, 150), category: input.category,
      text: input.text.trim().slice(0, 500), createdAt: Date.now(), spaceId: input.spaceId
    };
    journal.events.push(e);
    if (journal.events.length > 1000) {
      const protectedIds = new Set(journal.summaries.flatMap(summary => summary.eventIds));
      const index = journal.events.findIndex(event => !protectedIds.has(event.id));
      if (index !== -1 && index < journal.events.length - 1) journal.events.splice(index, 1);
    }
    if (!isMemoryEnabled()) return;
    await save(journal);
    return e;
  });
  if (event) {
    const data = await load();
    const used = new Set(data.summaries.flatMap(s => s.eventIds));
    const pending = data.events.filter(e => !used.has(e.id));
    if (pending.length >= 10 || pending.some(e => formatLocalDate(new Date(e.createdAt)) !== formatLocalDate(new Date()))) {
      await consolidateIceMemory();
    }
  }
  return event;
}

export function consolidateIceMemory() {
  return serial(async () => {
    const data = await load();
    const batch: IceMemoryBatch = { id: id(), createdAt: Date.now(), candidateIds: [], summaryIds: [], conflictIds: [] };
    if (!isMemoryEnabled()) return batch;
    const used = new Set(data.summaries.flatMap(s => s.eventIds));
    const known = (await listMemories()).filter(m => safeMemory(m));
    for (const e of data.events) {
      if (used.has(e.id) || !clean(e.text)) continue;
      const text = e.text.replace(/\s+/g, ' ').slice(0, 200);
      const sameScope = [...known, ...data.candidates].filter(m => m.status !== 'rejected' && m.category === e.category && (m.spaceId ?? undefined) === e.spaceId);
      const norm = (s: string) => s.toLowerCase().replace(/[\s，。！.!]/g, '');
      const same = sameScope.find(m => norm(m.content) === norm(text) ||
        (e.category === 'habit' && textSimilarity(m.content, text) > 0.96));
      const prior = same && data.summaries.find(s => s.id === same.sourceId && batch.summaryIds.includes(s.id));
      if (prior) { prior.eventIds.push(e.id); continue; }
      const summary = { id: id(), text, eventIds: [e.id], createdAt: batch.createdAt, spaceId: e.spaceId };
      batch.summaryIds.push(summary.id);
      data.summaries.push(summary);
      if (same) continue;
      const candidate: IceMemoryCandidate = {
        id: id(), category: e.category, content: text, spaceId: e.spaceId, confidence: 0.6,
        evidence: e.sourceId, sourceType: e.kind === 'conversation' ? 'chat' : 'ai', sourceId: summary.id, summaryId: summary.id,
        batchId: batch.id, status: 'candidate', createdAt: batch.createdAt, updatedAt: batch.createdAt
      };
      data.candidates.push(candidate);
      batch.candidateIds.push(candidate.id);
      const conflict = sameScope.find(m => m.status === 'confirmed' && clean(m.content) &&
        (textSimilarity(m.content, text) >= 0.45 || m.evidence === e.sourceId || e.category === 'preference' || e.category === 'goal'));
      if (conflict) {
        const item: IceMemoryConflict = {
          id: id(), batchId: batch.id, existingMemoryId: conflict.id, candidateMemoryId: candidate.id,
          existingContent: conflict.content, candidateContent: text, reason: '同类记忆可能有变化，请确认', detectedAt: batch.createdAt
        };
        data.conflicts.push(item);
        batch.conflictIds.push(item.id);
      }
    }
    if (batch.summaryIds.length && isMemoryEnabled()) {
      data.batches.push(batch);
      await save(data);
    }
    return batch;
  });
}
function removeCandidate(data: Journal, candidateId: string) {
  data.candidates = data.candidates.filter(c => c.id !== candidateId);
  data.conflicts = data.conflicts.filter(c => c.candidateMemoryId !== candidateId);
}
async function promote(c: IceMemoryCandidate) {
  const { content, category, sourceType, sourceId, spaceId, evidence } = c;
  return createMemory({ content, category, sourceType, sourceId, spaceId, evidence, status: 'confirmed', confidence: 1 });
}
export function confirmIceMemory(candidateId: string) {
  return serial(async () => {
    const data = await load();
    const c = data.candidates.find(x => x.id === candidateId);
    if (!c || data.conflicts.some(x => x.candidateMemoryId === candidateId)) throw new Error('请先检查候选及冲突');
    const memory = await promote(c);
    removeCandidate(data, candidateId);
    await save(data);
    return memory;
  });
}
export function resolveIceMemoryConflict(conflictId: string, resolution: NonNullable<IceMemoryConflict['resolution']>, content?: string) {
  return serial(async () => {
    const data = await load();
    const item = data.conflicts.find(c => c.id === conflictId);
    const c = data.candidates.find(c => c.id === item?.candidateMemoryId);
    const old = (await listMemories()).find(m => m.id === item?.existingMemoryId);
    if (!item || !old || !c || old.content !== item.existingContent) throw new Error('记忆已变化');
    if (resolution === 'keep_both') await promote(c);
    else if (resolution === 'merge' || resolution === 'replace') {
      if (isMemoryLocked(old)) throw new Error('请先解锁记忆');
      const next = resolution === 'merge' ? content : c.content;
      if (!next || !clean(next)) throw new Error('需要安全的合并内容');
      if (!await updateMemory(old.id, { content: next })) throw new Error('原记忆不存在');
    } else if (resolution !== 'keep_existing') throw new Error('处理方式无效');
    removeCandidate(data, c.id);
    await save(data);
    return true;
  });
}
export function undoIceMemoryBatch(batchId: string) {
  return serial(async () => {
    const data = await load();
    const batch = data.batches.find(b => b.id === batchId);
    if (!batch || batch.candidateIds.some(id => !data.candidates.some(c => c.id === id))) return false;
    data.batches = data.batches.filter(b => b.id !== batchId);
    data.summaries = data.summaries.filter(s => !batch.summaryIds.includes(s.id));
    for (const id of batch.candidateIds) removeCandidate(data, id);
    await save(data);
    return true;
  });
}
export async function selectIceMemories(query: string, spaceId?: string, budget = 300) {
  if (!isMemoryEnabled()) return [];
  const rows = (await listMemories(undefined, 'confirmed')).filter(m => (!m.spaceId || m.spaceId === spaceId) && clean(m.content));
  const score = (m: typeof rows[number]) => textSimilarity(m.content, query) * 3 + m.confidence +
    (isMemoryLocked(m) ? 1 : 0) + 1 / (1 + Math.max(0, Date.now() - m.updatedAt) / 2592000000);
  const output: typeof rows = [];
  for (const m of rows.sort((a, b) => score(b) - score(a))) {
    const cost = new TextEncoder().encode(m.content).length + 4;
    if (cost > budget) continue;
    budget -= cost;
    output.push(m);
  }
  return output;
}
export async function iceMemoryContext(query: string, spaceId?: string, budget = 300) {
  return (await selectIceMemories(query, spaceId, budget)).map(m => m.content);
}

export async function recordIceActivity(sourceId: string, mode: 'ice' | 'coach', names: string[], spaceId?: string) {
  // Only host-defined labels are retained. No raw chat, model output or attachment content.
  const labels: Record<string, string> = {
    'review.create_flashcard': '制作闪卡', 'notes.create': '整理笔记', 'exam.create_plan': '安排考试',
    'exam.create_questions': '练习试题', 'exam.generate_outline': '梳理考点', 'plan.create_task': '安排学习任务',
    'dictionary.lookup': '查词', 'coach.manage_quiz': '英语练习', 'coach.grade_draft': '英语写作',
    'coach.analyze_pronunciation': '发音练习', 'coach.read_material_range': '英语阅读'
  };
  const topics = [...new Set(names.filter(n => Object.hasOwn(labels, n)).map(n => labels[n]))];
  if (!topics.length || !isMemoryEnabled()) return;
  await recordIceMemoryEvent({
    kind: 'conversation', category: 'habit', sourceId, spaceId,
    text: (mode === 'coach' ? '英语练习' : '学习对话') + '中使用了' + topics.join('、')
  });
}

export async function memoryTool(name: string, a: Record<string, string>, allowed?: string[]): Promise<IceToolResult> {
  if (!isMemoryEnabled()) return fail('denied', '记忆功能已关闭');
  if (a.content && !clean(a.content)) return fail('denied', '不能收录敏感信息');
  const rows = (await listMemories(a.spaceId ?? null, 'confirmed')).filter(m => clean(m.content));
  if (name === 'memory.consolidate') {
    const batch = await consolidateIceMemory();
    return { ok: true, data: { count: batch.candidateIds.length }, undoToken: batch.id };
  }
  if (name === 'memory.resolve_conflict') {
    const data = await load();
    const item = data.conflicts.find(x => x.id === a.conflictId);
    const c = data.candidates.find(x => x.id === item?.candidateMemoryId);
    if (!c || (c.spaceId && allowed && !allowed.includes(c.spaceId))) return fail('denied', '冲突不在授权范围');
    return { ok: true, data: await resolveIceMemoryConflict(a.conflictId, a.resolution as NonNullable<IceMemoryConflict['resolution']>, a.content) };
  }
  if (name === 'memory.create') return { ok: true, data: await createMemory({ spaceId: a.spaceId, category: a.category as MemoryCategory, content: a.content, status: 'candidate', sourceType: 'ai' }) };
  if (name === 'memory.list' || name === 'memory.search' || name === 'footprints.list_memories') {
    return { ok: true, data: rows.filter(m => !a.query || m.content.includes(a.query)).map(({ id, category, content }) => ({ id, category, content })) };
  }
  const m = rows.find(x => x.id === a.memoryId);
  if (!m || isMemoryLocked(m)) return fail('denied', '记忆不存在或已锁定');
  if (name === 'memory.forget') return serial(async () => {
    if (!await deleteMemory(m.id)) return fail('not_found', '记忆不存在');
    const data = await load();
    const source = data.summaries.find(s => s.id === m.sourceId);
    if (source) {
      data.events = data.events.filter(e => !source.eventIds.includes(e.id));
      data.summaries = data.summaries.filter(s => s.id !== source.id);
    }
    data.conflicts = data.conflicts.filter(c => c.existingMemoryId !== m.id);
    await save(data);
    return { ok: true as const, data: { id: m.id } };
  });
  const updated = await updateMemory(m.id, { content: a.content });
  return updated ? { ok: true, data: { id: m.id } } : fail('not_found', '记忆不存在');
}

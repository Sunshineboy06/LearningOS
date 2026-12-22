import { notesChanged as changed } from './events';
import type { ListNotesFilter, CreateNoteInput, SaveNotePatch, GenerateDigestOptions } from './notes';
import type {
  KnowledgeNote,
  MarkdownExportFile,
  NoteLayer,
  NoteLinkSuggestion,
  NoteProposal,
  NoteSource
} from './types';
import { active, findActive, patchActive, localDate } from './study-utils';
import { db } from './db';
import { recordTimelineEvent } from './timeline';

import { insertNote } from './note-storage';
import { changeTrash } from './study-trash';
import { textSimilarity } from './memory';
import { ask, compose, parseResult } from './study-ai';
import { reviewTextLocally } from './ai-review';
import { resolveTierProvider } from './model-tiers';

/** Newest first. */
export async function listNotes(filter: ListNotesFilter = {}): Promise<KnowledgeNote[]> {
  const layers = filter.layer === undefined ? undefined : ([] as NoteLayer[]).concat(filter.layer);
  const q = filter.query?.trim().toLowerCase();
  return (await db.knowledgeNotes.toArray()).filter(active)
    .filter((n) => (!layers || layers.includes(n.layer)) &&
      (!filter.spaceId || n.spaceId === filter.spaceId) &&
      (!filter.lessonId || n.lessonId === filter.lessonId) &&
      (!q || n.title.toLowerCase().includes(q) || n.markdown.toLowerCase().includes(q)))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getNote(id: string): Promise<KnowledgeNote | undefined> {
  return findActive(db.knowledgeNotes, id);
}

export async function createNote(input: CreateNoteInput): Promise<KnowledgeNote> {
  const note = await db.transaction('rw', db.knowledgeNotes, db.spaces, () => insertNote(input));
  changed.emit();
  return note;
}

/** A user edit: sets userEdited = true. */
export async function saveNote(id: string, patch: SaveNotePatch): Promise<KnowledgeNote | undefined> {
  const next = await patchActive(db.knowledgeNotes, id, { ...patch, userEdited: true, updatedAt: Date.now() });
  if (next) changed.emit();
  return next;
}

export async function deleteNote(id: string): Promise<void> {
  await changeTrash('note', id, 'hide');
}

/** Summarises raw conversations / lesson notes of a period into one 'digest' note. */
export async function generateDigest(opts: GenerateDigestOptions = {}): Promise<KnowledgeNote> {
  opts.signal?.throwIfAborted();
  const from = opts.from ?? new Date().setHours(0, 0, 0, 0);
  const to = opts.to ?? Date.now();
  const sources: NoteSource[] = [];
  const parts: string[] = [];
  const matches = (row: { spaceId?: string }) => !opts.spaceId || row.spaceId === opts.spaceId;
  const sessions = new Map((await db.chatSessions.toArray()).filter(matches).map(s => [s.id, s]));
  const messages = await db.chatMessages.where('createdAt').between(from, to, true, true).toArray();
  const included = new Set<string>();
  for (const m of messages) {
    const s = sessions.get(m.sessionId);
    if (!s) continue;
    if (!included.has(s.id)) sources.push({ type: 'chat', id: s.id, label: s.title });
    included.add(s.id);
    parts.push((m.role === 'user' ? '问题 · ' : '回答 · ') + m.content);
  }
  for (const q of await db.inquiries.where('createdAt').between(from, to, true, true).toArray()) {
    if (!active(q) || !matches(q)) continue;
    sources.push({ type: 'inquiry', id: q.id, label: q.text.slice(0, 60) });
    if (!q.messageId || !messages.some(m => m.id === q.messageId)) parts.push('- ' + q.text);
  }
  for (const l of await db.lessons.where('updatedAt').between(from, to, true, true).toArray()) {
    if (!active(l) || !matches(l) || !l.notesMarkdown) continue;
    sources.push({ type: 'lesson', id: l.id, label: l.title });
    parts.push('## ' + l.title, l.notesMarkdown);
  }
  const markdown = parts.length ? await compose('light', 'note', '按问题、结论和待验证点归纳学习小结，保留 LaTeX。',
    parts.join('\n\n'), opts) : '该时间段没有提问、对话或已确认的课堂笔记。';
  return createNote({ layer: 'digest', title: '学习小结', markdown, spaceId: opts.spaceId, sources });
}

/** Suggests what to add to confirmed knowledge from a digest. Nothing is written until applied. */
export async function proposeFromDigest(digestId: string, signal?: AbortSignal): Promise<NoteProposal[]> {
  signal?.throwIfAborted();
  const digest = await getNote(digestId);
  if (!digest || digest.layer !== 'digest') throw new Error('找不到这份小结');
  if (!digest.sources.length && !digest.userEdited && digest.markdown === '该时间段没有提问、对话或已确认的课堂笔记。') return [];
  const candidates = (await listNotes({ layer: 'knowledge', spaceId: digest.spaceId }))
    .map(n => ({ id: n.id, title: n.title, markdown: n.markdown.slice(0, 1600),
      score: textSimilarity(digest.markdown, n.title + '\n' + n.markdown) }))
    .sort((a, b) => b.score - a.score).slice(0, 5);
  type Suggestion = Pick<NoteProposal, 'noteId' | 'title' | 'appendMarkdown'>;
  let suggestions: Suggestion[];
  if (resolveTierProvider('light')) {
    const result = await ask('light', 'note',
      '对照已有笔记，仅提出新增内容，返回 JSON 数组 [{ "noteId": "命中的已有 id，新笔记省略", "title": "标题", "appendMarkdown": "增量内容" }]',
      JSON.stringify({ digest: digest.markdown, candidates }), { signal, spaceId: digest.spaceId });
    suggestions = parseResult(result.text);
    if (!Array.isArray(suggestions)) throw new Error('知识建议格式错误');
  } else {
    const match = candidates.find(c => c.score >= 0.45);
    suggestions = [{ noteId: match?.id, title: match?.title ?? digest.title, appendMarkdown: digest.markdown }];
  }
  const rows: NoteProposal[] = [];
  for (const s of suggestions) {
    if (!s || typeof s.appendMarkdown !== 'string' || !s.appendMarkdown.trim()) continue;
    const target = candidates.find(c => c.id === s.noteId);
    if (s.noteId && !target) continue;
    const appendMarkdown = reviewTextLocally(s.appendMarkdown).text;
    const title = typeof s.title === 'string' ? reviewTextLocally(s.title).text : (target?.title ?? digest.title);
    rows.push({ id: crypto.randomUUID(), title, noteId: target?.id, appendMarkdown, fromNoteId: digestId,
      sources: [{ type: 'note', id: digestId, label: digest.title }], status: 'pending', createdAt: Date.now() });
  }
  const fresh = await db.transaction('rw', db.noteProposals, async () => {
    const known = new Set((await db.noteProposals.where('fromNoteId').equals(digestId).toArray()).map(proposalKey));
    const unique = rows.filter(row => {
      const key = proposalKey(row);
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    await db.noteProposals.bulkAdd(unique);
    return unique;
  });
  if (fresh.length) changed.emit();
  return fresh;
}

function proposalKey(p: NoteProposal) {
  return JSON.stringify([p.fromNoteId, p.noteId ?? p.title, p.appendMarkdown.trim().replace(/\s+/g, ' ')]);
}

export async function listNoteProposals(status: NoteProposal['status'] = 'pending'): Promise<NoteProposal[]> {
  return db.noteProposals.where('status').equals(status).reverse().sortBy('createdAt');
}

export async function applyNoteProposal(id: string): Promise<KnowledgeNote> {
  const note = await db.transaction('rw', db.noteProposals, db.knowledgeNotes, db.spaces, async () => {
    const p = await db.noteProposals.get(id);
    if (p?.status !== 'pending') throw new Error('找不到待处理的建议');
    const duplicate = await db.noteProposals.where('status').equals('applied')
      .and(row => proposalKey(row) === proposalKey(p)).first();
    if (duplicate) {
      await db.noteProposals.update(id, { status: 'dismissed' });
      return;
    }
    const target = p.noteId && await getNote(p.noteId);
    if (p.noteId && !target) throw new Error('请先恢复目标笔记');
    const digest = p.fromNoteId && await getNote(p.fromNoteId);
    const next = target ? {
      ...target, sources: [...target.sources, ...p.sources], updatedAt: Date.now(),
      markdown: target.markdown + '\n\n## 补充 · ' + localDate() + '\n\n' + p.appendMarkdown
    } : await insertNote({ layer: 'knowledge', title: p.title, markdown: p.appendMarkdown,
      sources: p.sources, spaceId: digest ? digest.spaceId : undefined });
    if (target) await db.knowledgeNotes.put(next);
    await db.noteProposals.update(id, { status: 'applied' });
    return next;
  });
  if (!note) {
    changed.emit();
    throw new Error('同一份补充已经应用');
  }
  await recordTimelineEvent({ type: 'note_confirmed', title: note.title, entityId: note.id, spaceId: note.spaceId });
  changed.emit();
  return note;
}

export async function dismissNoteProposal(id: string): Promise<void> {
  await db.noteProposals.where('id').equals(id).and(p => p.status === 'pending').modify({ status: 'dismissed' });
  changed.emit();
}

export async function suggestNoteLinks(noteId: string, limit = 5): Promise<NoteLinkSuggestion[]> {
  const note = await getNote(noteId);
  if (!note) return [];
  const suggestions: NoteLinkSuggestion[] = [];
  for (const n of await listNotes()) {
    if (n.id === noteId || note.links.includes(n.id)) continue;
    const reasons = [];
    const similarity = textSimilarity(n.title + n.markdown, note.title + note.markdown);
    if (n.lessonId && note.lessonId === n.lessonId) reasons.push('同一讲');
    if (n.spaceId && note.spaceId === n.spaceId) reasons.push('同一门课');
    if (similarity > 0.1) reasons.push('共同术语');
    if (reasons.length) suggestions.push({ noteId: n.id, title: n.title, reason: reasons.join('、'),
      score: Math.min(1, reasons.length * 0.2 + similarity * 0.4) });
  }
  return suggestions.sort((a, b) => b.score - a.score).slice(0, limit);
}

async function connect(a: string, b: string, add: boolean) {
  if (a === b) return;
  await db.transaction('rw', db.knowledgeNotes, async () => {
    const [left, right] = await db.knowledgeNotes.bulkGet([a, b]);
    if (add && (!active(left) || !active(right))) return;
    for (const row of [left, right]) {
      if (!row) continue;
      const id = row.id === a ? b : a;
      const links = row.links.filter(x => x !== id);
      if (add) links.push(id);
      await db.knowledgeNotes.update(row.id, { links, updatedAt: Date.now() });
    }
  });
  changed.emit();
}

export async function linkNotes(a: string, b: string): Promise<void> {
  await connect(a, b, true);
}

export async function unlinkNotes(a: string, b: string): Promise<void> {
  await connect(a, b, false);
}

export async function exportKnowledgeMarkdown(): Promise<MarkdownExportFile[]> {
  const notes = await listNotes({ layer: ['digest', 'knowledge'] });
  const filenames = new Map<string, number>();
  for (const n of notes) {
    const name = n.path.split('/').at(-1)!.toLowerCase();
    filenames.set(name, (filenames.get(name) ?? 0) + 1);
  }
  const titles = new Map(notes.map(n => {
    const name = n.path.split('/').at(-1)!;
    const plain = name === n.title + '.md' && filenames.get(name.toLowerCase()) === 1;
    return [n.id, plain ? n.title : n.path.replace(/\.md$/i, '') + '|' + n.title];
  }));
  const courses = new Map((await db.spaces.toArray()).map(s => [s.id, s.name]));
  const lessons = new Map((await db.lessons.toArray()).map(l => [l.id, l.title]));
  return notes.map(n => {
    const meta = { title: n.title, layer: n.layer, course: courses.get(n.spaceId ?? '') ?? null,
      lesson: lessons.get(n.lessonId ?? '') ?? null, sources: n.sources,
      created: new Date(n.createdAt).toISOString(), updated: new Date(n.updatedAt).toISOString() };
    const yaml = Object.entries(meta).map(([k,v]) => k + ': ' + JSON.stringify(v));
    const links = n.links.flatMap(id => titles.has(id) ? ['- [[' + titles.get(id) + ']]'] : []);
    return { path: n.path, content: ['---', ...yaml, '---', '', n.markdown,
      ...(links.length ? ['', '## 相关', '', ...links] : []), ''].join('\n') };
  });
}

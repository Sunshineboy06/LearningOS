import { db } from './db';
import { inquiriesChanged } from './events';
import { createNote } from './notes-store';
import { active } from './study-utils';
import type { ChatMessage, Inquiry, KnowledgeNote, NoteSource } from './types';

async function turns(ids: string[]) {
  const answers = (await db.chatMessages.bulkGet(ids)).filter((m): m is ChatMessage => m?.role === 'assistant');
  const sessions = [...new Set(answers.map(m => m.sessionId))];
  const messages = await db.chatMessages.where('sessionId').anyOf(sessions).sortBy('createdAt');
  const wanted = new Set(ids);
  const last = new Map<string, ChatMessage>();
  const questions = new Map<string, ChatMessage>();
  for (const message of messages) {
    const prev = last.get(message.sessionId);
    if (wanted.has(message.id) && message.role === 'assistant' && prev?.role === 'user')
      questions.set(message.id, prev);
    last.set(message.sessionId, message);
  }
  const rows = await db.inquiries.where('messageId').anyOf([...questions.values()].map(m => m.id)).toArray();
  const lookup = new Map(rows.filter(active).map(q => [q.messageId, q]));
  return answers.map(answer => {
    const question = questions.get(answer.id);
    return { answer, question, inquiry: question && lookup.get(question.id) };
  });
}

async function notesFor(ids: string[]) {
  const idsSet = new Set(ids);
  const found = new Map<string, KnowledgeNote>();
  await db.knowledgeNotes.where('layer').equals('raw').each(note => {
    if (!active(note)) return;
    for (const source of note.sources) {
      if (source.type === 'chat' && idsSet.has(source.id)) found.set(source.id, note);
    }
  });
  return found;
}

export async function saveAnswerToNotes(id: string): Promise<{ note: KnowledgeNote; created: boolean }> {
  return db.transaction('rw', [db.knowledgeNotes, db.spaces, db.chatSessions, db.chatMessages, db.inquiries,
  db.articleSummaries], async () => {
    const prior = (await notesFor([id])).get(id);
    if (prior) return { note: prior, created: false };
    const turn = (await turns([id]))[0];
    if (!turn?.question) throw new Error('找不到回答或对应的问题');
    const { answer, question, inquiry } = turn;
    const session = await db.chatSessions.get(answer.sessionId);
    if (!session) throw new Error('找不到对应的会话');
    const sources: NoteSource[] = [{ type: 'chat', id, label: session.title }];
    const articleId = inquiry?.articleId ?? session.articleId ?? answer.citations?.find(c => c.articleId)?.articleId;
    if (articleId) {
      const article = await db.articleSummaries.get(articleId);
      const citation = answer.citations?.find(c => c.articleId === articleId);
      sources.push({
        type: 'article', id: articleId, label: article?.title ?? citation?.label ?? '原资料',
        page: inquiry?.page ?? citation?.page
      });
    }
    const note = await createNote({
      layer: 'raw', title: Array.from(question.content.trim()).slice(0, 40).join(''),
      markdown: answer.content, sources, spaceId: session.spaceId, lessonId: session.lessonId
    });
    return { note, created: true };
  });
}

export async function setAnswerNotUnderstood(id: string, value: boolean): Promise<Inquiry | undefined> {
  const next = await db.transaction('rw', db.chatMessages, db.inquiries, async () => {
    const row = (await turns([id]))[0]?.inquiry;
    if (!row || (row.stuckAt !== undefined) === value) return row;
    row.updatedAt = Date.now();
    if (value) {
      row.statusBeforeStuck = row.status;
      row.stuckAt = row.updatedAt;
      row.status = 'open';
    } else {
      row.status = row.statusBeforeStuck ?? 'open';
      delete row.statusBeforeStuck;
      delete row.stuckAt;
    }
    await db.inquiries.put(row);
    return row;
  });
  if (next) inquiriesChanged.emit();
  return next;
}

export async function answerFlags(ids: string[]): Promise<Record<string, { noteId?: string; notUnderstood: boolean }>> {
  if (!ids.length) return {};
  const [notes, rows] = await Promise.all([notesFor(ids), turns(ids)]);
  const marked = new Set(rows.filter(t => t.inquiry?.stuckAt !== undefined).map(t => t.answer.id));
  return Object.fromEntries(ids.map(id => {
    const note = notes.get(id);
    return [id, { ...(note ? { noteId: note.id } : {}), notUnderstood: marked.has(id) }];
  }));
}

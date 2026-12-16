import { db } from './db';
import { active, findActive, localDate } from './study-utils';
import { notesChanged } from './events';
import type { CreateNoteInput } from './notes';
import type { KnowledgeNote } from './types';

function slug(title: string) {
  const name = title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '') || '未命名';
  return /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) ? '_' + name : name;
}

// Caller holds a write transaction on knowledgeNotes and spaces.
export async function insertNote(input: CreateNoteInput) {
  const now = Date.now();
  const course = input.spaceId && await db.spaces.get(input.spaceId);
  const folder = input.layer === 'knowledge' ? 'courses/' + slug(course ? course.name : '通用')
    : input.layer === 'digest' ? 'reflections' : 'raw';
  const base = input.path
    ? input.path.replace(/\.md$/i, '').split('/').map(slug).join('/')
    : folder + '/' + (input.layer === 'digest' ? localDate() + ' ' : '') + slug(input.title);
  let path = base + '.md';
  const paths = new Set((await db.knowledgeNotes.orderBy('path').keys()).map(k => String(k).toLowerCase()));
  for (let n = 2; paths.has(path.toLowerCase()); n++) path = base + ' ' + n + '.md';
  const note: KnowledgeNote = { ...input, id: crypto.randomUUID(), sources: input.sources?.map(s => ({ ...s })) ?? [],
    links: [], path, userEdited: false, createdAt: now, updatedAt: now };
  await db.knowledgeNotes.add(note);
  return note;
}

export async function confirmKnowledge(lessonId: string, markdown: string) {
  const result = await db.transaction('rw', db.lessons, db.knowledgeNotes, db.spaces, async () => {
    const lesson = await findActive(db.lessons, lessonId);
    if (!lesson) throw new Error('找不到这节课');
    const next = { ...lesson, notesMarkdown: markdown, status: 'organized' as const, updatedAt: Date.now() };
    await db.lessons.put(next);
    const existing = await db.knowledgeNotes.where('lessonId').equals(lessonId)
      .and(n => active(n) && n.layer === 'knowledge' && n.sources.some(s => s.type === 'lesson' && s.id === lessonId)).first();
    if (!existing) {
      await insertNote({ layer: 'knowledge', lessonId, spaceId: lesson.spaceId,
        title: `第${lesson.index}讲 ${lesson.title}`, markdown,
        sources: [{ type: 'lesson', id: lessonId, label: lesson.title }] });
    } else if (existing.markdown !== markdown && lesson.notesMarkdown !== markdown) {
      const protectedText = existing.userEdited || existing.markdown !== lesson.notesMarkdown;
      await db.knowledgeNotes.update(existing.id, { updatedAt: next.updatedAt,
        markdown: protectedText ? existing.markdown + '\n\n## 课堂更新 · ' + localDate() + '\n\n' + markdown : markdown });
    }
    return next;
  });
  notesChanged.emit();
  return result;
}

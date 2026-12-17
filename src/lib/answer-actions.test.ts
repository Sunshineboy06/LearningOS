import { expect, it } from 'vitest';
import { seedCourses } from './study-fixture';
import { db } from './db';
import { createArticle } from './articles';
import { answerFlags, saveAnswerToNotes, setAnswerNotUnderstood } from './answer-actions';
import { getRevisitInquiries, listInquiries, updateInquiry } from './inquiries-store';
import { getGrowthStories, listInsights } from './insights';

async function seed(withArticle = false) {
  const a = withArticle ? await createArticle({ kind: 'text', title: '标题', blocks: [{ type: 'p', text: 'A page' }] }) : undefined;
  await seedCourses('s');
  await db.chatSessions.add({ id: 'chat', title: '第一讲', spaceId: 's', lessonId: 'l', articleId: a?.id, createdAt: 1, updatedAt: 3 });
  await db.chatMessages.bulkAdd([
    { id: 'u', sessionId: 'chat', role: 'user', content: '  ' + '题'.repeat(44), createdAt: 2 },
    { id: 'a', sessionId: 'chat', role: 'assistant', content: '**原文**', createdAt: 3 },
    { id: 'u2', sessionId: 'chat', role: 'user', content: '下一题', createdAt: 4 },
    { id: 'b', sessionId: 'chat', role: 'assistant', content: '答', createdAt: 5 }
  ]);
  await db.inquiries.add({
    id: 'i', messageId: 'u', sessionId: 'chat', text: '测试题', spaceId: 's', articleId: a?.id,
    page: a ? 7 : undefined, source: 'chat', status: 'verified', kind: 'general', createdAt: 1, resolvedAt: 5, updatedAt: 5
  });
  return a;
}

it('serializes simultaneous saves and preserves exact provenance', async () => {
  const a = await seed(true);
  const results = await Promise.all([saveAnswerToNotes('a'), saveAnswerToNotes('a')]);
  expect(results.map(x => x.created).sort()).toEqual([false, true]);
  expect(await db.knowledgeNotes.count()).toBe(1);
  expect(results[0].note).toMatchObject({
    layer: 'raw', title: '题'.repeat(40), markdown: '**原文**', spaceId: 's', lessonId: 'l',
    sources: [{ type: 'chat', id: 'a', label: '第一讲' }, { type: 'article', id: a!.id, label: '标题', page: 7 }]
  });
  expect(results[1].note.id).toBe(results[0].note.id);
});
it('handles no article and no recorded inquiry, flags are batched by answer', async () => {
  await seed();
  const { note } = await saveAnswerToNotes('b');
  expect(note.sources).toEqual([{ type: 'chat', id: 'b', label: '第一讲' }]);
  expect(await setAnswerNotUnderstood('b', true)).toBeUndefined();
  await setAnswerNotUnderstood('a', true);
  expect(await answerFlags(['b', 'a'])).toEqual({ a: { notUnderstood: true }, b: { noteId: note.id, notUnderstood: false } });
  await expect(saveAnswerToNotes('u')).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
it('prioritizes a marked question immediately, projects knowledge and undoes once', async () => {
  await seed();
  await db.inquiries.add({ id: 'other', page: 1, text: 'ordinary', source: 'manual', status: 'open', createdAt: Date.now() - 2 * 86400000, updatedAt: 1 });
  for (let i = 0; i < 2; i++) expect(await setAnswerNotUnderstood('a', true)).toMatchObject({ status: 'open', statusBeforeStuck: 'verified' });
  expect((await getRevisitInquiries()).map(q => q.id)).toEqual(['i', 'other']);
  expect((await listInquiries()).find(q => q.id === 'i')?.kind).toBe('knowledge');
  expect(await setAnswerNotUnderstood('a', false)).toMatchObject({ status: 'verified', kind: 'general', resolvedAt: 5 });
  expect((await answerFlags(['a'])).a.notUnderstood).toBe(false);
  await setAnswerNotUnderstood('a', true);
  await updateInquiry('i', { status: 'understood' });
  expect((await answerFlags(['a'])).a.notUnderstood).toBe(false);
});
it('filters cross-course insights and applies the story limit after filtering', async () => {
  await seedCourses('a', 'b');
  for (const [id, at] of [['a', 1], ['b', 3]] as const) {
    await db.inquiries.add({ id, text: id, spaceId: id, source: 'manual', status: 'verified', resolvedAt: at + 1, createdAt: at, updatedAt: at });
    await db.insights.add({
      id, title: id, summary: id, gapKind: 'fluency', spaceIds: id === 'a' ? ['a', 'b'] : ['b'], evidence: [],
      status: id === 'a' ? 'confirmed' : 'candidate', createdAt: at, updatedAt: at
    });
  }
  expect((await listInsights({ spaceId: 'a' })).map(x => x.id)).toEqual(['a']);
  expect(await listInsights({ spaceId: 'b' })).toHaveLength(2);
  expect(await listInsights('confirmed')).toHaveLength(1);
  expect((await getGrowthStories(1, { spaceId: 'a' }))[0]?.id).toBe('a');
  expect((await getGrowthStories(1))[0]?.id).toBe('b');
});

it('ignores trashed notes and keeps flags independent for later turns', async () => {
  await seed();
  const first = await saveAnswerToNotes('a');
  await db.knowledgeNotes.update(first.note.id, { deletedAt: 10 });
  expect(await answerFlags(['a', 'b'])).toEqual({
    a: { notUnderstood: false },
    b: { notUnderstood: false }
  });
  const replacement = await saveAnswerToNotes('a');
  expect(replacement.created).toBe(true);
  expect(replacement.note.id).not.toBe(first.note.id);
  expect((await saveAnswerToNotes('b')).note.title).toBe('下一题');
});

it('includes insights linked solely by their supporting evidence', async () => {
  await db.insights.add({
    id: 'proof', title: '证明', summary: '测试', gapKind: 'fluency', spaceIds: [],
    evidence: [{ type: 'inquiry', id: 'i', text: '问题', at: 1, spaceId: 's' }],
    status: 'candidate', createdAt: 1, updatedAt: 1
  });
  expect(await listInsights({ spaceId: 's' })).toHaveLength(1);
  expect(await listInsights({ spaceId: 'other' })).toHaveLength(0);
});

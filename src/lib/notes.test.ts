import { expect, it } from 'vitest';
import { mockAI } from './study-fixture';
import { createSpace } from './spaces';
import { createNote, saveNote, linkNotes, exportKnowledgeMarkdown, applyNoteProposal, proposeFromDigest,
  generateDigest, getNote } from './notes';
import { createInquiry } from './inquiries';

it('keeps paths stable and appends exactly once under concurrent confirmation', async () => {
  const spaceId = (await createSpace({ name: '概率论' })).id;
  const input = { layer: 'knowledge' as const, title: '条件概率', markdown: '$P(A)$', spaceId };
  const a = await createNote(input);
  const b = await createNote(input);
  expect(b.path).toBe('courses/概率论/条件概率 2.md');
  await saveNote(a.id,{title:'概率',markdown:'手写 $\\alpha$  '});
  await linkNotes(a.id,b.id);
  expect((await getNote(b.id))?.links).toContain(a.id);
  await createInquiry({text:'如何求条件概率', spaceId, source:'manual'});
  const digest = await generateDigest({ spaceId });
  expect(digest.markdown).toContain('如何求条件概率');
  mockAI([{noteId:a.id, appendMarkdown:'新内容'}, {noteId:'invalid', appendMarkdown:'无效'}]);
  const proposals = await proposeFromDigest(digest.id);
  expect(proposals).toHaveLength(1);
  const outcomes = await Promise.allSettled([1,2].map(() => applyNoteProposal(proposals[0].id)));
  expect(outcomes.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  const file = (await exportKnowledgeMarkdown()).find(f => f.path === a.path)!;
  for (const term of ['title: "概率"','course: "概率论"','sources:', 'created:', 'updated:', 'lesson:', '手写 $\\alpha$  \n\n## 补充','[[courses/概率论/条件概率 2|条件概率]]']) {
    expect(file.content).toContain(term);
  }
  expect(file.content.match(/新内容/g)).toHaveLength(1);
});
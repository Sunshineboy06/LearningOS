import { expect, it } from 'vitest';
import { mockAI, seedCourses } from './study-fixture';
import { db } from './db';
import { createInquiry, classifyInquiryGap, listInquiries, updateInquiry, getRevisitInquiries } from './inquiries';

it('filters, gates recent questions and preserves manual classification', async () => {
  await seedCourses('s');
  const calls = mockAI({ gapKind: 'fluency' });
  const q = await createInquiry({ text: 'Gamma 分布', source: 'manual', spaceId: 's', lessonId: 'l', articleId: 'a' });
  const now = Date.now();
  await db.inquiries.update(q.id, {createdAt: now - 86400000});
  expect(await getRevisitInquiries(3, now - 1)).toHaveLength(0);
  expect(await getRevisitInquiries(3, now)).toHaveLength(1);
  expect((await classifyInquiryGap(q.id)).gapKind).toBe('fluency');
  await updateInquiry(q.id, {gapKind: 'concept_missing',status: 'understood'});
  expect((await classifyInquiryGap(q.id)).gapSource).toBe('user');
  expect(calls).toHaveLength(1);
  const rows = await listInquiries({ query: 'gamma', spaceId: 's', articleId: 'a', lessonId: 'l',
    status: ['understood'], gapKind: 'concept_missing', from: now - 86400000, to: now, limit: 1 });
  expect(rows[0].resolvedAt).toBeTruthy();
  expect((await updateInquiry(q.id,{ status: 'open' }))?.resolvedAt).toBeUndefined();
});
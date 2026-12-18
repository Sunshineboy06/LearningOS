import { expect, it } from 'vitest';
import { mockAI } from './study-fixture';
import { createChatSession, sendChatMessageStream, listChatMessages } from './chat';
import { listInquiries } from './inquiries';
import { createLesson, listLessonAssets } from './lessons';
import { setModelTiers } from './model-tiers';

it('sends contextual prompts and transient images, stores asset references and inquiries', async () => {
  const calls = mockAI('回答');
  setModelTiers({strongModel: 'vision'});
  const lesson = await createLesson({ spaceId: 's', title: '条件期望' });
  const s = await createChatSession({ lessonId: lesson.id, examPlanId: 'plan' });
  const params = { sessionId: s.id, content: '为什么', sourceMode: 'chat' as const };
  await sendChatMessageStream({ ...params, thinkingMode: 'socratic', context: { page: 4, selection: '选中公式' },
    attachments: [{ kind: 'image', mime: 'image/png', dataUrl: 'data:image/png;base64,YWJj' }] });
  expect(calls[0].model).toBe('vision');
  for (const term of ['一步提示','条件期望','选中公式','4']) expect(calls[0].messages[0].content).toContain(term);
  expect(calls[0].messages.at(-1)?.content).toContainEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,YWJj' } });
  const messages = await listChatMessages(s.id);
  expect(JSON.stringify(messages)).not.toContain('base64');
  expect(messages[0].attachments?.[0].assetId).toBe((await listLessonAssets(lesson.id))[0].id);
  await sendChatMessageStream({ ...params, recordInquiry: false });
  expect(await listInquiries()).toMatchObject([{ source: 'lesson', examPlanId: 'plan', page: 4, thinkingMode: 'socratic', excerpt: '选中公式' }]);
  mockAI('不支持',400);
  await expect(sendChatMessageStream(params)).rejects.toMatchObject({ code: 'http' });
  expect(await listInquiries()).toHaveLength(2);
});
it('reports vision errors in Chinese while preserving questions and model usage', async () => {
  mockAI('unsupported', 400);
  const session = await createChatSession({articleId:'reader'});
  await expect(sendChatMessageStream({ sessionId:session.id, sourceMode:'chat', content:'图',
    attachments:[{kind:'image',mime:'image/png',dataUrl:'data:image/png;base64,YWJj'}] })).rejects.toThrow('视觉');
  expect(await listInquiries()).toMatchObject([{source:'reader',thinkingMode:'deep'}]);
  expect(JSON.stringify(await listChatMessages(session.id))).not.toContain('data:image/');
});

import { expect, it, vi } from 'vitest';
import { mockAI } from './study-fixture';
import { setAiSettings } from './ai';
import { createArticle, getArticlePage, saveArticlePageOcr } from './articles';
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
it('tells the model to read the attached current-page image instead of relying on TOC fragments', async () => {
  const calls = mockAI('回答');
  const article = await createArticle(
    { title: '概率论·录播课件（结课版）', kind: 'pdf', blocks: [], pageCount: 2, hasBlob: true },
    {
      pages: [
        { page: 1, text: '目录\n第 1 讲 事件与概率\n第 24 讲 假设检验', blocks: [] },
        { page: 2, text: '', blocks: [] }
      ]
    }
  );
  const session = await createChatSession({ articleId: article.id, sourceMode: 'material_assisted' });
  await sendChatMessageStream({
    sessionId: session.id,
    articleId: article.id,
    content: '详细解答ppt中假设检验的题目',
    sourceMode: 'material_assisted',
    currentPage: 2,
    attachments: [{ kind: 'image', mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,YWJj', name: '第 2 页' }]
  });
  const system = String(calls[0].messages[0].content);
  expect(system).toContain('当前阅读页（第 2 页）已作为图片附在本轮用户消息中');
  expect(system).toContain('以图片内容为准');
  expect(system).toContain('其他页检索片段（仅作补充，不是当前页）');
  expect(calls[0].messages.at(-1)?.content).toContainEqual({
    type: 'image_url',
    image_url: { url: 'data:image/jpeg;base64,YWJj' }
  });
  expect(JSON.stringify(await listChatMessages(session.id))).not.toContain('base64');
});
it('answers from a pinned material selection with limited nearby context instead of the whole page', async () => {
  const calls = mockAI('回答');
  const selected = '孤立系统中熵总是增加';
  const nearBefore = 'NEAR_BEFORE 先看一个封闭系统的例子。';
  const nearAfter = 'NEAR_AFTER 因此这个过程不可逆。';
  const farBefore = `FAR_BEFORE_MARKER ${'很远的页面前文。'.repeat(80)}`;
  const gapAfter = '过渡说明。'.repeat(100);
  const farAfter = `FAR_AFTER_MARKER ${'很远的页面后文。'.repeat(80)}`;
  const paragraphs = [
    farBefore,
    nearBefore,
    `${selected}，可用微观状态数说明。`,
    nearAfter,
    gapAfter,
    farAfter
  ];
  const article = await createArticle(
    { title: '热力学讲义', kind: 'pdf', blocks: [], pageCount: 11, hasBlob: true },
    {
      pages: [
        { page: 5, text: paragraphs.join('\n\n'), blocks: [] },
        { page: 6, text: 'OTHER_PAGE_MARKER 别的页内容。', blocks: [] }
      ]
    }
  );
  const session = await createChatSession({ articleId: article.id, sourceMode: 'material_assisted' });
  const selectionContext = paragraphs.join('\n\n');
  await sendChatMessageStream({
    sessionId: session.id,
    articleId: article.id,
    content: '为什么这里一定成立？',
    sourceMode: 'material_assisted',
    currentPage: 5,
    context: {
      articleId: article.id,
      page: 5,
      selection: selected,
      selectionContext
    }
  });
  const system = String(calls[0].messages[0].content);
  expect(system).toContain('本轮用户选中了一段材料原文作为问题焦点');
  expect(system).toContain('【用户选中的原文（本次问题焦点）】');
  expect(system).toContain(selected);
  expect(system).toContain('NEAR_BEFORE');
  expect(system).toContain('NEAR_AFTER');
  expect(system).toContain('附近少量前后文（仅辅助理解，不要用它替代选中原文）');
  expect(system).not.toContain('FAR_BEFORE_MARKER');
  expect(system).not.toContain('FAR_AFTER_MARKER');
  expect(system).not.toContain('OTHER_PAGE_MARKER');
  expect(system).not.toContain('当前阅读页（第 5 页）全文');
  expect(system).not.toContain('选中内容 ' + selected);
  expect(system.split(selected)).toHaveLength(2);
});
it('matches MathML italic selection text against plain DOM context', async () => {
  const calls = mockAI('回答');
  const article = await createArticle(
    { title: '公式选区', kind: 'pdf', blocks: [], pageCount: 1, hasBlob: true },
    {
      pages: [{
        page: 1,
        text: 'NEAR_FORMULA_BEFORE 求曲线积分，其中 x+y 为被积式。NEAR_FORMULA_AFTER 后续说明。',
        blocks: []
      }]
    }
  );
  const session = await createChatSession({ articleId: article.id, sourceMode: 'material_assisted' });
  await sendChatMessageStream({
    sessionId: session.id,
    articleId: article.id,
    content: '这一步怎么算？',
    sourceMode: 'material_assisted',
    currentPage: 1,
    context: {
      articleId: article.id,
      page: 1,
      selection: '𝑥+𝑦',
      selectionContext: 'NEAR_FORMULA_BEFORE 求曲线积分，其中 x+y 为被积式。NEAR_FORMULA_AFTER 后续说明。'
    }
  });
  const system = String(calls[0].messages[0].content);
  expect(system).toContain('【附近少量前后文（仅辅助理解，不要用它替代选中原文）】');
  expect(system).toContain('NEAR_FORMULA_BEFORE');
  expect(system).toContain('NEAR_FORMULA_AFTER');
});
it('answers a pinned selection directly without exposing duplicate retrieval tools to Ice', async () => {
  const calls = mockAI('直接基于选中原文作答。');
  const article = await createArticle(
    { title: '公式选区', kind: 'pdf', blocks: [], pageCount: 1, hasBlob: true },
    { pages: [{ page: 1, text: 'NEAR 求曲线积分，其中 x+y 为被积式。后续。', blocks: [] }] }
  );
  const session = await createChatSession({ articleId: article.id, sourceMode: 'material_assisted' });
  await sendChatMessageStream({
    sessionId: session.id,
    articleId: article.id,
    content: '这一步怎么算？',
    sourceMode: 'material_assisted',
    currentPage: 1,
    context: {
      articleId: article.id,
      page: 1,
      selection: 'x+y',
      selectionContext: 'NEAR 求曲线积分，其中 x+y 为被积式。后续。'
    },
    ice: {
      context: {
        page: 'reader',
        route: `#/read/${article.id}?tab=chat`,
        title: '沉浸阅读',
        tab: 'chat',
        articleId: article.id,
        articleTitle: '公式选区',
        pageNumber: 1,
        selection: 'x+y'
      }
    }
  });
  const firstRequest = calls[0] as unknown as { tools?: Array<{ function: { name: string } }> };
  const toolNames = (firstRequest.tools ?? []).map((tool) => tool.function.name);
  expect(toolNames).not.toContain('ice__current_context');
  expect(toolNames).not.toContain('library__read_article');
  expect(toolNames).not.toContain('library__search_articles');
  expect(toolNames).not.toContain('notes__search');
  expect(toolNames).toContain('notes__create');
  const system = String(calls[0].messages[0].content);
  expect(system).toContain('【选区直接回答】');
  expect(system).toContain('不要先检索文字');
  expect(system).toContain('【用户选中的原文（本次问题焦点）】');
  const messages = await listChatMessages(session.id);
  expect(messages.at(-1)?.content).toContain('直接基于选中原文作答');
});
it('stops selection-direct turns when the model keeps calling closed retrieval tools', async () => {
  setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'default-model' });
  const article = await createArticle(
    { title: '公式选区', kind: 'pdf', blocks: [], pageCount: 1, hasBlob: true },
    { pages: [{ page: 1, text: 'NEAR 求曲线积分，其中 x+y 为被积式。后续。', blocks: [] }] }
  );
  const session = await createChatSession({ articleId: article.id, sourceMode: 'material_assisted' });
  const requests: { tools?: unknown[]; messages: { role: string; content: string }[] }[] = [];
  const reply = (content: string, calls?: unknown[]) => new Response(JSON.stringify({
    choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }],
    usage: { prompt_tokens: 5, completion_tokens: 3 }
  }), { headers: { 'Content-Type': 'application/json' } });
  const search = (query: string) => [{
    id: `call-${query}`,
    type: 'function',
    function: { name: 'library__search_articles', arguments: JSON.stringify({ query }) }
  }];
  const responses = [
    reply('', search('极限')),
    reply('', search('连续')),
    reply('直接基于选中原文作答。')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)));
    return responses.shift() ?? reply('直接基于选中原文作答。');
  }));
  const failedSteps: string[] = [];
  const result = await sendChatMessageStream({
    sessionId: session.id,
    articleId: article.id,
    content: '这一步怎么算？',
    sourceMode: 'material_assisted',
    currentPage: 1,
    context: {
      articleId: article.id,
      page: 1,
      selection: 'x+y',
      selectionContext: 'NEAR 求曲线积分，其中 x+y 为被积式。后续。'
    },
    ice: {
      context: {
        page: 'reader',
        route: `#/read/${article.id}?tab=chat`,
        title: '沉浸阅读',
        tab: 'chat',
        articleId: article.id,
        articleTitle: '公式选区',
        pageNumber: 1,
        selection: 'x+y'
      },
      onEvent: (event) => {
        if (event.type === 'step' && event.step.status === 'error') failedSteps.push(event.step.name);
      }
    }
  });
  expect(result.content).toContain('直接基于选中原文作答');
  expect(failedSteps).toEqual(['library.search_articles', 'library.search_articles']);
  expect(requests).toHaveLength(3);
  expect(requests[2].tools).toBeUndefined();
  expect(String(requests[2].messages[0].content)).toContain('不要再调用任何工具');
  expect(requests[2].messages.some((message) => message.role === 'tool')).toBe(false);
});
it('uses cached per-page OCR text as the current page for later questions', async () => {
  const calls = mockAI('回答');
  const article = await createArticle(
    { title: '概率论·录播课件（结课版）', kind: 'pdf', blocks: [], pageCount: 2, hasBlob: true },
    {
      pages: [
        { page: 1, text: '目录\n第 1 讲 事件与概率\n第 24 讲 假设检验', blocks: [] },
        { page: 2, text: '', blocks: [] }
      ]
    }
  );
  const ocr = '假设检验：设总体服从正态分布，写出原假设与备择假设、检验统计量及拒绝域。';
  await saveArticlePageOcr(article.id, 2, ocr);
  expect(await getArticlePage(article.id, 2)).toMatchObject({ text: ocr, ocr: true, blocks: [] });

  const session = await createChatSession({ articleId: article.id, sourceMode: 'material_assisted' });
  await sendChatMessageStream({
    sessionId: session.id,
    articleId: article.id,
    content: '详细解答ppt中假设检验的题目',
    sourceMode: 'material_assisted',
    currentPage: 2
  });
  const system = String(calls[0].messages[0].content);
  expect(system).toContain('当前阅读页（第 2 页）全文');
  expect(system).toContain('假设检验：设总体服从正态分布');
  expect(system).not.toContain('已作为图片附在本轮用户消息中');
});
it('omits the legacy artifact policy from Ice turns while keeping document skill rules', async () => {
  const calls = mockAI('好的');
  const session = await createChatSession({});
  await sendChatMessageStream({
    sessionId: session.id,
    content: '帮我生成一份完整讲义',
    sourceMode: 'chat',
    ice: { context: { page: 'ice', route: '#/ice', title: 'Ice' } }
  });
  const system = String(calls[0].messages[0].content);
  expect(system).not.toContain('资料产出任务');
  expect(system).not.toContain('【本轮图形策略】');
  expect(system).not.toContain('本轮重点');
  expect(system).toContain('【文档技能】');
});

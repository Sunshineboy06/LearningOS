import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lib from './index';
import { db } from './db';

const COACH_TABLES = [
  'englishCoachSessions',
  'englishCoachMaterials',
  'englishCoachTasks',
  'englishCoachDrafts',
  'englishCoachMessages'
] as const;

async function clearCoachData() {
  await Promise.all([
    db.englishCoachSessions.clear(),
    db.englishCoachMaterials.clear(),
    db.englishCoachTasks.clear(),
    db.englishCoachDrafts.clear(),
    db.englishCoachMessages.clear(),
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialBlobs.clear(),
    db.materialPages.clear()
  ]);
  localStorage.clear();
}

function jsonAiResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

beforeEach(async () => {
  await clearCoachData();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('English Coach (英语「练」) core', () => {
  it('creates sessions with defaults and an optional initial material', async () => {
    const empty = await lib.createEnglishCoachSession();
    expect(empty.session.title).toBe('新对话');
    expect(empty.session.mode).toBe('translation');
    expect(empty.session.activeTaskId).toBe(empty.activeTask?.id);
    expect(empty.activeTask).toMatchObject({
      sessionId: empty.session.id,
      mode: 'translation',
      status: 'active',
      materialId: null
    });
    expect(empty.tasks).toHaveLength(1);
    expect(empty.material).toBeNull();
    expect(empty.materials).toEqual([]);
    expect(empty.draft).toBeNull();
    expect(empty.messages).toEqual([]);
    expect(await lib.getEnglishCoachSession(empty.session.id)).toEqual(empty);
    expect(await lib.getEnglishCoachSession('missing')).toBeNull();

    const withMaterial = await lib.createEnglishCoachSession({
      title: '  Writing practice  ',
      mode: 'writing',
      material: { title: 'My text', text: 'First line.\n\nSecond paragraph.' }
    });
    expect(withMaterial.session.title).toBe('Writing practice');
    expect(withMaterial.session.mode).toBe('writing');
    expect(withMaterial.material?.title).toBe('My text');
    expect(withMaterial.material?.sourceType).toBe('text');
    expect(withMaterial.material?.blocks).toEqual([
      { type: 'p', text: 'First line.' },
      { type: 'p', text: 'Second paragraph.' }
    ]);
    expect(withMaterial.activeTask?.mode).toBe('writing');
    expect(withMaterial.activeTask?.materialId).toBe(withMaterial.material?.id);
    expect(withMaterial.materials).toHaveLength(1);
    expect(withMaterial.material?.id).toBe(withMaterial.materials[0].id);
  });

  it('creates text/block materials with defaults, source metadata and empty-input errors', async () => {
    const session = await lib.createEnglishCoachSession();
    const heading = await lib.createEnglishCoachMaterial(session.session.id, {
      text: '  Hello world.\n\nSecond paragraph.  '
    });
    expect(heading.title).toBe('Hello world.');
    expect(heading.blocks).toEqual([
      { type: 'p', text: 'Hello world.' },
      { type: 'p', text: 'Second paragraph.' }
    ]);
    expect(heading.sourceType).toBe('text');

    const custom = await lib.createEnglishCoachMaterial(session.session.id, {
      blocks: [
        { type: 'h2', text: 'Title' },
        { type: 'p', text: '   ' },
        { type: 'p', text: 'Body' }
      ],
      title: 'Custom title',
      sourceType: 'generated',
      sourceId: 'gen-1',
      sourceTitle: 'Generator',
      sourceBlockIndex: 2,
      selection: '  Body  '
    });
    expect(custom.title).toBe('Custom title');
    expect(custom.sourceType).toBe('generated');
    expect(custom.sourceId).toBe('gen-1');
    expect(custom.sourceTitle).toBe('Generator');
    expect(custom.sourceBlockIndex).toBe(2);
    expect(custom.selection).toBe('Body');
    expect(custom.blocks).toEqual([
      { type: 'h2', text: 'Title' },
      { type: 'p', text: 'Body' }
    ]);

    await expect(lib.createEnglishCoachMaterial(session.session.id, { text: '  \n \t ' })).rejects.toThrow();
    await expect(lib.createEnglishCoachMaterial(session.session.id, { blocks: [{ type: 'p', text: '  ' }] })).rejects.toThrow();
    await expect(lib.createEnglishCoachMaterial('missing-session', { text: 'Hello' })).rejects.toThrow('找不到该会话');
  });

  it('snapshots article selections, paragraphs and full article without coupling to the original', async () => {
    const session = await lib.createEnglishCoachSession();
    const article = await lib.createArticle({
      title: 'Reading One',
      kind: 'text',
      blocks: [
        { type: 'h1', text: 'Heading' },
        { type: 'p', text: 'First paragraph here.' },
        { type: 'pre', text: 'const x = 1;' },
        { type: 'p', text: 'Second paragraph here.' }
      ]
    });
    const sid = session.session.id;

    const full = await lib.createEnglishCoachMaterialFromArticle(sid, article.id);
    expect(full.sourceType).toBe('reading');
    expect(full.sourceId).toBe(article.id);
    expect(full.sourceTitle).toBe('Reading One');
    expect(full.title).toBe('Reading One');
    expect(full.sourceBlockIndex).toBeUndefined();
    expect(full.blocks).toEqual([
      { type: 'h1', text: 'Heading' },
      { type: 'p', text: 'First paragraph here.' },
      { type: 'p', text: 'Second paragraph here.' }
    ]);

    const paragraph = await lib.createEnglishCoachMaterialFromArticle(sid, article.id, { blockIndex: 1 });
    expect(paragraph.sourceBlockIndex).toBe(1);
    expect(paragraph.title).toBe('Reading One · 第 2 段');
    expect(paragraph.blocks).toEqual([{ type: 'p', text: 'First paragraph here.' }]);

    const range = await lib.createEnglishCoachMaterialFromArticle(sid, article.id, {
      blockIndex: 1,
      start: 6,
      end: 15
    });
    expect(range.blocks).toEqual([{ type: 'p', text: 'paragraph' }]);
    expect(range.selection).toBe('paragraph');
    expect(range.sourceBlockIndex).toBe(1);

    const selected = await lib.createEnglishCoachMaterialFromArticle(sid, article.id, {
      blockIndex: 3,
      selection: '  Selected sentence.  '
    });
    expect(selected.blocks).toEqual([{ type: 'p', text: 'Selected sentence.' }]);
    expect(selected.selection).toBe('Selected sentence.');
    expect(selected.title).toBe('Reading One · 第 4 段');

    const fallback = await lib.createEnglishCoachMaterialFromArticle(sid, article.id, { blockIndex: 99 });
    expect(fallback.sourceBlockIndex).toBeUndefined();
    expect(fallback.blocks).toHaveLength(3);

    await expect(lib.createEnglishCoachMaterialFromArticle(sid, 'missing-article')).rejects.toThrow('找不到这篇文章');

    await lib.deleteArticle(article.id);
    const detail = await lib.getEnglishCoachSession(sid);
    expect(detail?.materials.find((material) => material.id === full.id)?.blocks).toHaveLength(3);
    expect(detail?.materials.find((material) => material.id === selected.id)?.blocks[0].text).toBe('Selected sentence.');
  });

  it('switches between modes, pauses old tasks, restores paused tasks, keeps drafts and never revives done tasks', async () => {
    const session = await lib.createEnglishCoachSession();
    const sid = session.session.id;
    const materialA = await lib.createEnglishCoachMaterial(sid, { title: 'Material A', text: 'Alpha text.' });
    let detail = await lib.setEnglishCoachMaterial(sid, materialA.id);
    expect(detail.activeTask?.materialId).toBe(materialA.id);
    expect(detail.material?.id).toBe(materialA.id);

    await expect(lib.setEnglishCoachMaterial(sid, 'missing-material')).rejects.toThrow();
    const other = await lib.createEnglishCoachSession();
    const foreign = await lib.createEnglishCoachMaterial(other.session.id, { text: 'Other material.' });
    await expect(lib.setEnglishCoachMaterial(sid, foreign.id)).rejects.toThrow();
    await expect(lib.switchEnglishCoachMode(sid, 'speaking', { materialId: foreign.id })).rejects.toThrow();
    await expect(lib.switchEnglishCoachMode(sid, 'nonsense' as never)).rejects.toThrow();

    const translationTaskId = detail.activeTask!.id;
    detail = await lib.switchEnglishCoachMode(sid, 'speaking');
    expect(detail.session.mode).toBe('speaking');
    expect(detail.activeTask).toMatchObject({ mode: 'speaking', status: 'active', materialId: materialA.id });
    expect(detail.activeTask?.id).not.toBe(translationTaskId);
    expect(detail.tasks).toHaveLength(2);
    expect(detail.tasks[0].status).toBe('active');
    expect(detail.tasks.find((task) => task.id === translationTaskId)?.status).toBe('paused');

    const same = await lib.switchEnglishCoachMode(sid, 'speaking');
    expect(same.activeTask?.id).toBe(detail.activeTask?.id);
    expect(same.tasks).toHaveLength(2);

    const translationDraft = await lib.saveEnglishCoachDraft(sid, 'translation', {
      content: '我的翻译草稿',
      cursor: 3,
      scrollTop: 120
    });
    // Per-material isolated draft ID keeps material A and material B separate.
    expect(translationDraft.id).toBe(`${sid}:translation:m:${materialA.id}`);
    expect(translationDraft.materialId).toBe(materialA.id);
    expect(await lib.getEnglishCoachDraft(sid, 'translation')).toMatchObject({
      content: '我的翻译草稿',
      cursor: 3,
      scrollTop: 120
    });
    expect(await lib.getEnglishCoachDraft(sid, 'listening')).toBeNull();
    expect((await lib.switchEnglishCoachMode(sid, 'speaking')).draft).toBeNull();

    detail = await lib.switchEnglishCoachMode(sid, 'translation');
    expect(detail.session.mode).toBe('translation');
    expect(detail.activeTask?.id).toBe(translationTaskId);
    expect(detail.activeTask?.status).toBe('active');
    expect(detail.activeTask?.materialId).toBe(materialA.id);
    expect(detail.tasks.find((task) => task.mode === 'speaking')?.status).toBe('paused');
    expect(detail.draft).toMatchObject({ content: '我的翻译草稿', cursor: 3, scrollTop: 120 });

    detail = await lib.switchEnglishCoachMode(sid, 'writing');
    const writingTaskId = detail.activeTask!.id;
    expect(detail.activeTask?.mode).toBe('writing');
    expect(detail.activeTask?.materialId).toBe(materialA.id);

    detail = await lib.completeEnglishCoachTask(sid);
    expect(detail.session.activeTaskId).toBeNull();
    expect(detail.activeTask).toBeNull();
    expect(detail.draft).toBeNull();
    expect(detail.tasks.every((task) => task.status !== 'done')).toBe(true);
    expect(detail.tasks).toHaveLength(2);
    expect((await db.englishCoachTasks.get(writingTaskId))?.status).toBe('done');

    detail = await lib.switchEnglishCoachMode(sid, 'writing');
    expect(detail.activeTask?.mode).toBe('writing');
    expect(detail.activeTask?.status).toBe('active');
    expect(detail.activeTask?.id).not.toBe(writingTaskId);
    expect((await db.englishCoachTasks.get(writingTaskId))?.status).toBe('done');

    const materialB = await lib.createEnglishCoachMaterial(sid, { title: 'Material B', text: 'Beta text.' });
    detail = await lib.switchEnglishCoachMode(sid, 'translation', { materialId: materialB.id });
    expect(detail.activeTask?.mode).toBe('translation');
    expect(detail.activeTask?.materialId).toBe(materialB.id);
    expect(detail.material?.id).toBe(materialB.id);
    // Switching to Material B keeps Material A's draft isolated and untouched.
    expect(detail.draft).toBeNull();
    expect(await lib.getEnglishCoachDraft(sid, 'translation', { materialId: materialA.id })).toMatchObject({
      content: '我的翻译草稿'
    });

    const updatedDraft = await lib.saveEnglishCoachDraft(sid, 'translation', { content: '更新草稿' });
    expect(updatedDraft.cursor).toBeUndefined();
    expect(updatedDraft.scrollTop).toBeUndefined();
    expect(updatedDraft.materialId).toBe(materialB.id);
    expect(await lib.getEnglishCoachDraft(sid, 'translation')).toEqual(updatedDraft);
  });

  it('restores or creates a task for the current mode when setting a material after completion', async () => {
    const session = await lib.createEnglishCoachSession({ mode: 'listening' });
    const material = await lib.createEnglishCoachMaterial(session.session.id, { text: 'Listen to this.' });
    await lib.completeEnglishCoachTask(session.session.id);
    expect((await lib.getEnglishCoachSession(session.session.id))?.activeTask).toBeNull();
    const detail = await lib.setEnglishCoachMaterial(session.session.id, material.id);
    expect(detail.activeTask?.mode).toBe('listening');
    expect(detail.activeTask?.status).toBe('active');
    expect(detail.activeTask?.materialId).toBe(material.id);
    expect(detail.material?.id).toBe(material.id);
  });

  it('handles offline local commands, title updates, and AI-free graceful degradation', async () => {
    const fetchMock = vi.fn(() => {
      throw new Error('network should not be called without AI configuration');
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const session = await lib.createEnglishCoachSession({
        material: { title: 'Sample', text: 'This is a sample sentence.' }
      });
      const sid = session.session.id;
      const fallback = await lib.sendEnglishCoachMessage(sid, '今天天气不错，随便聊聊');
      expect(fallback.degradedReason).toBe('no-ai');
      expect(fallback.reply).toContain('设置 › AI 与服务');
      expect(fallback.effect).toBeUndefined();
      expect(fallback.detail.session.title).toBe('今天天气不错，随便聊聊');
      expect(fallback.detail.messages.map((message) => message.role)).toEqual(['user', 'coach']);
      expect(fetchMock).not.toHaveBeenCalled();

      const read = await lib.sendEnglishCoachMessage(sid, '读一下这段');
      expect(read.effect).toBe('read');
      expect(read.reply).toContain('Sample');
      expect(read.detail.session.mode).toBe('translation');

      const stop = await lib.sendEnglishCoachMessage(sid, '停');
      expect(stop.effect).toBe('stop-reading');
      expect(stop.reply).toBe('已停止朗读。');
      expect(stop.detail.session.mode).toBe('translation');

      // Explicit unambiguous mode switch commands still work locally without AI
      const speaking = await lib.sendEnglishCoachMessage(sid, '切换到口语模式');
      expect(speaking.effect).toBe('record');
      expect(speaking.detail.session.mode).toBe('speaking');
      expect(speaking.detail.activeTask?.mode).toBe('speaking');
      const pausedTranslation = speaking.detail.tasks.find((task) => task.mode === 'translation');
      expect(pausedTranslation?.status).toBe('paused');

      // Ambiguous natural phrasing no longer hijacks modes blindly
      const natural = await lib.sendEnglishCoachMessage(sid, '这个怎么练');
      expect(natural.degradedReason).toBe('no-ai');
      expect(natural.detail.session.mode).toBe('speaking');

      const resumeTranslation = await lib.sendEnglishCoachMessage(sid, '继续刚才的翻译');
      expect(resumeTranslation.detail.session.mode).toBe('translation');
      expect(resumeTranslation.detail.activeTask?.id).toBe(pausedTranslation?.id);
      expect(resumeTranslation.reply).toContain('翻译');

      const backToSpeaking = await lib.sendEnglishCoachMessage(sid, '跟读');
      expect(backToSpeaking.detail.session.mode).toBe('speaking');
      expect(backToSpeaking.effect).toBe('record');

      await lib.switchEnglishCoachMode(sid, 'writing');
      const resumeLatest = await lib.sendEnglishCoachMessage(sid, '继续');
      expect(resumeLatest.detail.session.mode).toBe('speaking');
      expect(resumeLatest.reply).toContain('口语跟读');

      const listening = await lib.sendEnglishCoachMessage(sid, '开始盲听');
      expect(listening.detail.session.mode).toBe('listening');
      const expressions = await lib.sendEnglishCoachMessage(sid, '复习表达');
      expect(expressions.detail.session.mode).toBe('expressions');

      const messages = (await lib.getEnglishCoachSession(sid))!.messages;
      expect(messages.length).toBe(20);
      for (let i = 1; i < messages.length; i++) {
        expect(messages[i].createdAt).toBeGreaterThanOrEqual(messages[i - 1].createdAt);
      }
      for (let i = 0; i < messages.length; i++) {
        expect(messages[i].role).toBe(i % 2 === 0 ? 'user' : 'coach');
      }
      expect(fetchMock).not.toHaveBeenCalled();

      const fresh = await lib.createEnglishCoachSession();
      const noPaused = await lib.sendEnglishCoachMessage(fresh.session.id, '继续');
      expect(noPaused.detail.session.mode).toBe('translation');
      expect(noPaused.reply).toContain('没有暂停');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('generates an English material via Harness tool calling, attaches it and switches to speaking', async () => {
    lib.saveAiProvider({
      label: 'Test AI',
      baseUrl: 'https://ai.example.test/v1',
      apiKey: 'sk-test',
      model: 'deepseek-chat'
    });
    const generatedJson = JSON.stringify({
      title: 'AI Daily Brief: A Busy Week for Model Builders',
      blocks: [
        'Artificial intelligence is moving from research labs into everyday products.',
        'This week, companies focused on making models smaller and faster for phones and laptops.'
      ]
    });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'generate_material', args: { topic: '人工智能发展', kind: '日报', mode: 'speaking' } }]
      })))
      .mockResolvedValueOnce(jsonAiResponse(generatedJson))
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        reply: '已切换到口语跟读，围绕《AI Daily Brief: A Busy Week for Model Builders》可以开始跟读。',
        mode: 'speaking',
        effect: 'record'
      })));
    vi.stubGlobal('fetch', fetchMock);

    const session = await lib.createEnglishCoachSession({ mode: 'speaking' });
    const result = await lib.sendEnglishCoachMessage(session.session.id, '我想跟读一篇人工智能发展的日报');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const harnessBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body)) as {
      messages: { role: string; content: string }[];
      tools?: { type?: string; function?: { name?: string } }[];
    };
    expect(harnessBody.tools?.map((t) => t.function?.name)).toContain('coach__generate_material');
    const genBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.body)) as {
      messages: { role: string; content: string }[];
    };
    expect(genBody.messages[0].content).toContain('素材生成');
    expect(genBody.messages[1].content).toContain('人工智能发展');

    expect(result.detail.material).toMatchObject({
      title: 'AI Daily Brief: A Busy Week for Model Builders',
      sourceType: 'generated',
      sourceTitle: 'Coach 生成'
    });
    expect(result.detail.material?.blocks).toEqual([
      { type: 'p', text: 'Artificial intelligence is moving from research labs into everyday products.' },
      { type: 'p', text: 'This week, companies focused on making models smaller and faster for phones and laptops.' }
    ]);
    expect(result.detail.session.mode).toBe('speaking');
    expect(result.detail.activeTask?.materialId).toBe(result.detail.material?.id);
    expect(result.reply).toContain('AI Daily Brief');
    expect(result.effect).toBe('record');

    const followUp = await lib.sendEnglishCoachMessage(session.session.id, '用口语模式聊这个话题');
    expect(followUp.detail.material?.id).toBe(result.detail.material?.id);
    expect(followUp.detail.session.mode).toBe('speaking');
    expect(followUp.effect).toBe('record');
  });

  it('generates structured comprehension questions via tool calling and never pushes recording after the user declines it', async () => {
    lib.saveAiProvider({
      label: 'Test AI',
      baseUrl: 'https://ai.example.test/v1',
      apiKey: 'sk-test',
      model: 'deepseek-chat'
    });
    const quizPayload = JSON.stringify({
      questions: [
        {
          kind: 'choice',
          stem: 'What is the winter solstice?',
          options: ['A. The longest day', 'B. The shortest day', 'C. The hottest day', 'D. The first snow'],
          answer: 'B',
          hint: 'Look at the first paragraph.',
          explanation: 'Paragraph 1 states it is the shortest day of the year.',
          evidence: { blockIndex: 0, quote: 'The winter solstice is the shortest day of the year' }
        },
        {
          kind: 'choice',
          stem: 'What happens after the solstice?',
          options: ['A. Days grow longer', 'B. Days grow shorter', 'C. Night lasts all day', 'D. Winter ends'],
          answer: 'A',
          hint: 'Check paragraph 2.',
          explanation: 'Paragraph 2 says days begin to grow longer again.',
          evidence: { blockIndex: 1, quote: 'After the solstice, days begin to grow longer again.' }
        }
      ]
    });

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet4', count: 2, delivery: 'all' } }]
      })))
      .mockResolvedValueOnce(jsonAiResponse(quizPayload))
      .mockResolvedValueOnce(jsonAiResponse('好，不重复示范，我们可以继续围绕这篇文章练习。'))
      .mockResolvedValueOnce(jsonAiResponse('好，不录音。接下来你想听讲解还是做理解题？'))
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        effect: 'record',
        toolCalls: [{ tool: 'manage_quiz', args: { operation: 'create', examStyle: 'cet4', count: 2, delivery: 'all' } }]
      })))
      .mockResolvedValueOnce(jsonAiResponse(quizPayload));
    vi.stubGlobal('fetch', fetchMock);
    const session = await lib.createEnglishCoachSession({
      mode: 'speaking',
      material: {
        title: 'Understanding the Winter Solstice',
        text: 'The winter solstice is the shortest day of the year in the Northern Hemisphere.\n\nAfter the solstice, days begin to grow longer again.'
      }
    });
    const sid = session.session.id;

    const quiz = await lib.sendEnglishCoachMessage(sid, '你可以出一些问题');
    expect(quiz.reply).toContain('1. What is the winter solstice?');
    expect(quiz.effect).toBeUndefined();
    expect(quiz.detail.session.mode).toBe('speaking');
    expect(quiz.detail.material?.title).toBe('Understanding the Winter Solstice');

    const listened = await lib.sendEnglishCoachMessage(sid, '我已经听过了');
    expect(listened.effect).toBeUndefined();
    expect(listened.reply).not.toContain('开始录音');

    const refuse = await lib.sendEnglishCoachMessage(sid, '我不想录音');
    expect(refuse.effect).toBeUndefined();
    expect(refuse.reply).not.toContain('开始录音');
    expect(refuse.detail.session.preferences?.declineRecording).toBe(true);

    // Even if a subsequent AI response mistakenly asks for effect:'record', the guard blocks it
    const refuseQuiz = await lib.sendEnglishCoachMessage(sid, '你现在再出题吧');
    expect(refuseQuiz.effect).toBeUndefined();
    expect(refuseQuiz.reply).toContain('1. What is the winter solstice?');
  });

  it('explains that AI is required without forcing recording when no material or provider exists', async () => {
    const fetchMock = vi.fn(() => {
      throw new Error('network should not be called without AI configuration');
    });
    vi.stubGlobal('fetch', fetchMock);
    const empty = await lib.createEnglishCoachSession({ mode: 'speaking' });
    const noMaterial = await lib.sendEnglishCoachMessage(empty.session.id, '你现在出题吧');
    expect(noMaterial.effect).toBeUndefined();
    expect(noMaterial.degradedReason).toBe('no-ai');
    expect(noMaterial.reply).toContain('配置');
    expect(noMaterial.detail.material).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const withMaterial = await lib.createEnglishCoachSession({
      mode: 'speaking',
      material: { title: 'Winter', text: 'Winter is the coldest season of the year.' }
    });
    const noProvider = await lib.sendEnglishCoachMessage(withMaterial.session.id, '出几道理解题');
    expect(noProvider.effect).toBeUndefined();
    expect(noProvider.reply).toContain('配置');
    expect(noProvider.reply).not.toContain('开始录音');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explains that AI configuration is required instead of looping mode switches when generating without AI', async () => {
    const fetchMock = vi.fn(() => {
      throw new Error('network should not be called without AI configuration');
    });
    vi.stubGlobal('fetch', fetchMock);
    const session = await lib.createEnglishCoachSession({ mode: 'speaking' });
    const result = await lib.sendEnglishCoachMessage(session.session.id, '我想跟读一篇人工智能发展的日报');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.detail.material).toBeNull();
    expect(result.reply).toContain('设置');
    expect(result.reply).toContain('配置');
    expect(result.effect).toBeUndefined();
    expect(result.detail.session.mode).toBe('speaking');

    const topicOnly = await lib.sendEnglishCoachMessage(session.session.id, '一篇人工智能发展的日报');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(topicOnly.reply).toContain('配置');
    expect(topicOnly.detail.material).toBeNull();
    expect(topicOnly.detail.messages).toHaveLength(4);
  });

  it('passes previous conversation messages to AI so follow-ups can resolve prior topic', async () => {
    const noAiFetch = vi.fn(() => {
      throw new Error('network should not be called without AI configuration');
    });
    vi.stubGlobal('fetch', noAiFetch);
    const session = await lib.createEnglishCoachSession();
    await lib.sendEnglishCoachMessage(session.session.id, '我想跟读一篇人工智能发展的日报');
    expect(noAiFetch).not.toHaveBeenCalled();

    lib.saveAiProvider({
      label: 'Test AI',
      baseUrl: 'https://ai.example.test/v1',
      apiKey: 'sk-test',
      model: 'deepseek-chat'
    });
    const content = JSON.stringify({
      title: 'AI Daily Brief',
      blocks: [
        'Artificial intelligence is changing how students learn and study every day.',
        'New tools help learners practice speaking with quick feedback.'
      ]
    });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'generate_material', args: { topic: '人工智能发展', kind: '日报', mode: 'speaking' } }]
      })))
      .mockResolvedValueOnce(jsonAiResponse(content));
    vi.stubGlobal('fetch', fetchMock);
    const result = await lib.sendEnglishCoachMessage(session.session.id, '用口语模式聊这个话题');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body)) as {
      messages: { content: string }[];
    };
    expect(body.messages[1].content).toContain('人工智能发展');
    expect(result.detail.material?.title).toBe('AI Daily Brief');
    expect(result.detail.session.mode).toBe('speaking');
    expect(result.effect).toBe('record');
  });

  it('offers a retry when material generation fails and regenerates the previous request', async () => {
    lib.saveAiProvider({
      label: 'Test AI',
      baseUrl: 'https://ai.example.test/v1',
      apiKey: 'sk-test',
      model: 'deepseek-chat'
    });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        toolCalls: [{ tool: 'generate_material', args: { topic: '人工智能发展', kind: '日报', mode: 'speaking' } }]
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'server exploded' } }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      }))
      .mockResolvedValueOnce(jsonAiResponse(JSON.stringify({
        title: 'AI Daily Brief Retry',
        blocks: ['Artificial intelligence is becoming a daily topic for students.', 'Many schools now try new tools in class.']
      })));
    vi.stubGlobal('fetch', fetchMock);

    const session = await lib.createEnglishCoachSession({ mode: 'speaking' });
    const failed = await lib.sendEnglishCoachMessage(session.session.id, '来一篇人工智能发展的日报');
    expect(failed.detail.material).toBeNull();
    expect(failed.degradedReason).toBe('invalid-action');

    const retried = await lib.sendEnglishCoachMessage(session.session.id, '重试生成');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(retried.detail.material?.title).toBe('AI Daily Brief Retry');
    expect(retried.detail.session.mode).toBe('speaking');
    expect(retried.reply).toContain('AI Daily Brief Retry');
  });

  it('truncates the automatic session title to 24 characters and sets it only on the first user message', async () => {
    const longText = '  这是一个超过二十四个字的测试消息需要被截断显示吗  ';
    const session = await lib.createEnglishCoachSession({ title: '新对话' });
    const first = await lib.sendEnglishCoachMessage(session.session.id, longText);
    expect(first.detail.session.title).toBe(Array.from(longText.trim()).slice(0, 24).join(''));
    expect(Array.from(first.detail.session.title)).toHaveLength(24);
    const second = await lib.sendEnglishCoachMessage(session.session.id, '停');
    expect(second.detail.session.title).toBe(first.detail.session.title);

    const named = await lib.createEnglishCoachSession({ title: '固定标题' });
    const sent = await lib.sendEnglishCoachMessage(named.session.id, '读给我听');
    expect(sent.detail.session.title).toBe('固定标题');
  });

  it('lists home/recent/last sessions and skips sessions whose tasks are all done', async () => {
    const first = await lib.createEnglishCoachSession({ title: 'One' });
    const second = await lib.createEnglishCoachSession({ title: 'Two' });
    await lib.saveEnglishCoachDraft(first.session.id, 'translation', { content: 'bump updatedAt' });

    const sessions = await lib.listEnglishCoachSessions();
    expect(sessions.map((session) => session.id).slice(0, 2)).toEqual([
      first.session.id,
      second.session.id
    ]);
    expect(await lib.listEnglishCoachSessions(1)).toHaveLength(1);
    expect((await lib.listEnglishCoachSessions(1))[0].id).toBe(first.session.id);

    const home = await lib.getEnglishCoachHome();
    expect(home.recent[0].id).toBe(first.session.id);
    expect(home.lastSession?.session.id).toBe(first.session.id);
    expect((await lib.getLastEnglishCoachSession())?.session.id).toBe(first.session.id);

    await lib.completeEnglishCoachTask(first.session.id);
    expect((await lib.getLastEnglishCoachSession())?.session.id).toBe(second.session.id);
    await lib.completeEnglishCoachTask(second.session.id);
    expect(await lib.getLastEnglishCoachSession()).toBeNull();
    expect((await lib.getEnglishCoachHome()).lastSession).toBeNull();
    expect((await lib.getEnglishCoachHome()).recent).toHaveLength(2);
  });

  it('deletes a session and all of its children, emits the change signal and keeps other sessions', async () => {
    const target = await lib.createEnglishCoachSession({
      title: 'Delete me',
      material: { text: 'Hello material' }
    });
    const keep = await lib.createEnglishCoachSession({
      title: 'Keep me',
      material: { text: 'Keep material' }
    });
    await lib.createEnglishCoachMaterial(target.session.id, { text: 'Second material' });
    await lib.saveEnglishCoachDraft(target.session.id, 'translation', { content: 'draft' });
    await lib.sendEnglishCoachMessage(target.session.id, '读一下');
    await lib.switchEnglishCoachMode(target.session.id, 'speaking');

    let signals = 0;
    const unsubscribe = lib.onEnglishCoachChanged(() => { signals++; });
    try {
      await lib.deleteEnglishCoachSession(target.session.id);
    } finally {
      unsubscribe();
    }
    expect(signals).toBeGreaterThan(0);
    expect(await lib.getEnglishCoachSession(target.session.id)).toBeNull();
    for (const table of COACH_TABLES.filter((name) => name !== 'englishCoachSessions')) {
      expect(await db.table(table).where('sessionId').equals(target.session.id).count()).toBe(0);
    }
    const kept = await lib.getEnglishCoachSession(keep.session.id);
    expect(kept?.session.title).toBe('Keep me');
    expect(kept?.materials).toHaveLength(1);
    expect(await db.table('englishCoachSessions').count()).toBe(1);
  });

  it('exports and restores all Coach tables through backups while still accepting v10 backups without them', async () => {
    const session = await lib.createEnglishCoachSession({
      title: 'Backup session',
      mode: 'translation',
      material: { title: 'Backup material', text: 'Line one\nLine two' }
    });
    const sid = session.session.id;
    await lib.saveEnglishCoachDraft(sid, 'translation', { content: '草稿内容', cursor: 2, scrollTop: 50 });
    await lib.sendEnglishCoachMessage(sid, '读一下');
    await lib.switchEnglishCoachMode(sid, 'speaking');
    const before = await lib.getEnglishCoachSession(sid);
    expect(before?.tasks).toHaveLength(2);
    expect(before?.messages).toHaveLength(2);

    const exported = await lib.exportBackupJson();
    expect(exported.schemaVersion).toBe(10);
    expect(exported.counts.englishCoachSessions).toBe(1);
    expect(exported.counts.englishCoachMaterials).toBe(1);
    expect(exported.counts.englishCoachTasks).toBe(2);
    expect(exported.counts.englishCoachDrafts).toBe(1);
    expect(exported.counts.englishCoachMessages).toBe(2);

    await clearCoachData();
    expect(await lib.getEnglishCoachSession(sid)).toBeNull();
    await lib.importBackupJson(exported.json, { mode: 'replace', skipPreRestoreSnapshot: true });
    expect(await lib.getEnglishCoachSession(sid)).toEqual(before);
    expect(await lib.getEnglishCoachDraft(sid, 'translation')).toMatchObject({
      content: '草稿内容',
      cursor: 2,
      scrollTop: 50
    });

    const legacy = JSON.parse(exported.json) as {
      schemaVersion: number;
      tables: Record<string, unknown>;
      counts: Record<string, number>;
    };
    legacy.schemaVersion = 10;
    for (const table of COACH_TABLES) {
      delete legacy.tables[table];
      delete legacy.counts[table];
    }
    await expect(
      lib.importBackupJson(JSON.stringify(legacy), { mode: 'merge', skipPreRestoreSnapshot: true })
    ).resolves.toBeDefined();
    expect(await lib.getEnglishCoachSession(sid)).not.toBeNull();
  });
});

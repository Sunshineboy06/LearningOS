import { beforeEach, describe, expect, it, vi } from 'vitest';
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

beforeEach(async () => {
  await clearCoachData();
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
    expect(translationDraft.id).toBe(`${sid}:translation`);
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

    const updatedDraft = await lib.saveEnglishCoachDraft(sid, 'translation', { content: '更新草稿' });
    expect(updatedDraft.cursor).toBeUndefined();
    expect(updatedDraft.scrollTop).toBeUndefined();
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

  it('handles local Coach intents, title updates, clarification and AI-free fallback', async () => {
    const fetchMock = vi.fn(() => {
      throw new Error('network should not be called without AI configuration');
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const session = await lib.createEnglishCoachSession();
      const sid = session.session.id;
      const fallback = await lib.sendEnglishCoachMessage(sid, '今天天气不错，随便聊聊');
      expect(fallback.reply).toBe('你可以直接说想练什么，或点下方模式切换；我也可以帮你朗读当前材料。');
      expect(fallback.effect).toBeUndefined();
      expect(fallback.clarify).toBeUndefined();
      expect(fallback.detail.session.title).toBe('今天天气不错，随便聊聊');
      expect(fallback.detail.messages.map((message) => message.role)).toEqual(['user', 'coach']);
      expect(fallback.detail.messages[0].content).toBe('今天天气不错，随便聊聊');
      expect(fallback.detail.messages[1].content).toBe(fallback.reply);
      expect(fetchMock).not.toHaveBeenCalled();

      const read = await lib.sendEnglishCoachMessage(sid, '读一下这段');
      expect(read.effect).toBe('read');
      expect(read.reply).toBe('正在朗读当前材料/选句。');
      expect(read.detail.session.mode).toBe('translation');
      expect(read.detail.tasks).toHaveLength(1);

      const stop = await lib.sendEnglishCoachMessage(sid, '停');
      expect(stop.effect).toBe('stop-reading');
      expect(stop.reply).toBe('已停止朗读。');
      expect(stop.detail.session.mode).toBe('translation');

      const speaking = await lib.sendEnglishCoachMessage(sid, '我也想读一下，跟读');
      expect(speaking.effect).toBe('record');
      expect(speaking.detail.session.mode).toBe('speaking');
      expect(speaking.detail.activeTask?.mode).toBe('speaking');
      const pausedTranslation = speaking.detail.tasks.find((task) => task.mode === 'translation');
      expect(pausedTranslation?.status).toBe('paused');

      const clarify = await lib.sendEnglishCoachMessage(sid, '这个怎么练');
      expect(clarify.reply.length).toBeGreaterThan(0);
      expect(clarify.clarify).toEqual(['精听', '跟读', '翻译', '写作', '表达']);
      expect(clarify.detail.session.mode).toBe('speaking');

      const swap = await lib.sendEnglishCoachMessage(sid, '换一篇');
      expect(swap.reply).toContain('素材选择器');
      expect(swap.clarify).toEqual(['精听', '跟读', '翻译', '写作', '表达']);
      expect(swap.detail.session.mode).toBe('speaking');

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

      const writing = await lib.sendEnglishCoachMessage(sid, '帮我批改作文');
      expect(writing.detail.session.mode).toBe('writing');
      const listening = await lib.sendEnglishCoachMessage(sid, '开始盲听');
      expect(listening.detail.session.mode).toBe('listening');
      const expressions = await lib.sendEnglishCoachMessage(sid, '积累表达搭配');
      expect(expressions.detail.session.mode).toBe('expressions');

      const messages = (await lib.getEnglishCoachSession(sid))!.messages;
      expect(messages.length).toBe(24);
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

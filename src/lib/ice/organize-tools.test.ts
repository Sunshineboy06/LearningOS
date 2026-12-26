import { describe, expect, it, vi } from 'vitest';
import '../study-fixture';
import { seedCourses } from '../study-fixture';
import * as lib from '../index';
import { db } from '../db';

describe('Ice organize tools (library / notes / wrongs / files)', () => {
  it('saves markdown and HTML to the course library without an approval card', async () => {
    const space = await lib.createSpace({ name: '数学分析III', category: 'math' });
    const ui = vi.fn(async () => ({ ok: true, approved: false }));
    lib.setIcePageContext({ page: 'reader', title: '阅读', route: '#/read/x', spaceId: space.id });
    const md = await lib.executeIceTool({
      name: 'library.save_markdown',
      args: { title: '第四次测试讲义', markdown: '# 极限\n\n**重点**：夹逼准则\n\n| 题号 | 分值 |\n|---|---|\n| 1 | 10 |' }
    }, { sessionId: 's-org', ui });
    expect(md.ok).toBe(true);
    if (!md.ok) throw new Error(md.message);
    const mdData = md.data as { id: string; spaceId?: string; format: string; url: string };
    expect(mdData).toMatchObject({ spaceId: space.id, format: 'markdown' });
    const article = await lib.getArticle(mdData.id);
    expect(article?.kind).toBe('markdown');
    expect(article?.rawMarkdown).toContain('# 极限');
    expect(article?.spaceId).toBe(space.id);
    expect(ui).not.toHaveBeenCalled();

    const readPage = await lib.executeIceTool({
      name: 'library.read_article',
      args: { articleId: mdData.id, offset: 0, limit: 500 }
    }, { sessionId: 's-org', ui });
    expect(readPage.ok).toBe(true);
    if (readPage.ok) {
      expect(readPage.data).toMatchObject({ id: mdData.id, title: '第四次测试讲义', offset: 0 });
      expect((readPage.data as { content: string }).content).toContain('# 极限');
    }
    expect(ui).not.toHaveBeenCalled();

    const html = await lib.executeIceTool({
      name: 'library.save_markdown',
      args: { title: '网页合集', html: '<article><h1>合集</h1><script>alert(1)</script><table><tr><th>A</th></tr><tr><td>1</td></tr></table></article>' }
    }, { sessionId: 's-org', ui });
    expect(html.ok).toBe(true);
    if (!html.ok) throw new Error(html.message);
    const htmlArticle = await lib.getArticle((html.data as { id: string }).id);
    expect(htmlArticle?.kind).toBe('html');
    expect(htmlArticle?.rawHtml).toContain('<table>');
    expect(htmlArticle?.rawHtml).not.toContain('script');
    expect(ui).not.toHaveBeenCalled();
  });

  it('writes notes without spaceId and files into the knowledge base / wrong book', async () => {
    await seedCourses('course-a');
    const ui = vi.fn(async () => ({ ok: true, approved: false }));
    const note = await lib.executeIceTool({
      name: 'notes.create',
      args: { title: '极限方法总结', markdown: '## 夹逼准则\n\n- 放缩两端' }
    }, { sessionId: 's-org2', ui, context: { page: 'ice', title: 'Ice', route: '#/ice' } });
    expect(note.ok).toBe(true);
    if (!note.ok) throw new Error(note.message);
    const noteId = (note.data as { id: string }).id;
    const stored = await lib.getNote(noteId);
    expect(stored?.layer).toBe('knowledge');
    expect(stored?.spaceId).toBeUndefined();

    const appended = await lib.executeIceTool({
      name: 'notes.append',
      args: { noteId, markdown: '## 单调有界\n\n先证有界再证单调' }
    }, { sessionId: 's-org2', ui });
    expect(appended.ok).toBe(true);
    expect((await lib.getNote(noteId))?.markdown).toContain('单调有界');

    const wrong = await lib.executeIceTool({
      name: 'wrongs.add',
      args: {
        courseName: 'course-a', prompt: '求 lim x→0 sin x / x', answer: '1',
        type: 'fill_blank', explanation: '重要极限', wrongAnswer: '0', errorReason: '忘记重要极限'
      }
    }, { sessionId: 's-org2', ui });
    expect(wrong.ok).toBe(true);
    if (!wrong.ok) throw new Error(wrong.message);
    const wrongId = (wrong.data as { id: string }).id;
    expect((wrong.data as { spaceId: string }).spaceId).toBe('course-a');
    const wrongRow = await db.wrongQuestions.get(wrongId);
    expect(wrongRow?.spaceId).toBe('course-a');
    expect(wrongRow?.status).toBe('open');
    expect(wrongRow?.questionSnapshot?.prompt).toContain('sin x / x');
    const listed = await lib.executeIceTool({ name: 'wrongs.list', args: { spaceId: 'course-a' } }, { sessionId: 's-org2', ui });
    expect(listed.ok).toBe(true);
    if (listed.ok) expect((listed.data as unknown[]).length).toBe(1);

    const point = await lib.executeIceTool({
      name: 'knowledge.create_point',
      args: { spaceId: 'course-a', name: '重要极限', description: 'sin x / x' }
    }, { sessionId: 's-org2', ui });
    expect(point.ok).toBe(true);
    if (!point.ok) throw new Error(point.message);
    const pointId = (point.data as { id: string }).id;
    const updatedPoint = await lib.executeIceTool({
      name: 'knowledge.update_point',
      args: { pointId, description: '等价无穷小与重要极限' }
    }, { sessionId: 's-org2', ui });
    expect(updatedPoint.ok).toBe(true);
    if (updatedPoint.ok) {
      expect((updatedPoint.data as { description: string }).description).toBe('等价无穷小与重要极限');
    }
    expect(ui).not.toHaveBeenCalled();
  });

  it('routes study.save to the right store and returns undoToken for overwrites', async () => {
    await seedCourses('course-a');
    const ui = vi.fn(async () => ({ ok: true, approved: false }));
    const page: lib.IcePageContext = { page: 'reader', title: '阅读', route: '#/read/x', spaceId: 'course-a' };
    lib.setIcePageContext(page);
    const saved = await lib.executeIceTool({
      name: 'study.save',
      args: {
        title: '极限错题整理', markdown: '# 错题整理\n\n注意等价无穷小', prompt: '求 lim x→0 sin x / x',
        answer: '1', type: 'fill_blank', wrongAnswer: '0', errorReason: '忘记重要极限'
      }
    }, { sessionId: 's-save', ui, context: page });
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error(saved.message);
    const savedData = saved.data as { id: string; savedTo: string; spaceId: string; document: { id: string; savedTo: string; spaceId: string } };
    expect(savedData).toMatchObject({ savedTo: 'wrongs', spaceId: 'course-a' });
    expect(savedData.document).toMatchObject({ savedTo: 'library', spaceId: 'course-a' });
    expect(await db.wrongQuestions.get(savedData.id)).toBeTruthy();
    const doc = await lib.getArticle(savedData.document.id);
    expect(doc?.title).toBe('极限错题整理');

    const noteSaved = await lib.executeIceTool({
      name: 'study.save',
      args: { target: 'notes', title: '极限方法', markdown: '## 夹逼准则' }
    }, { sessionId: 's-save', ui, context: { page: 'ice', title: 'Ice', route: '#/ice' } });
    expect(noteSaved.ok).toBe(true);
    if (!noteSaved.ok) throw new Error(noteSaved.message);
    const noteData = noteSaved.data as { id: string; savedTo: string };
    expect(noteData.savedTo).toBe('notes');
    expect((await lib.getNote(noteData.id))?.layer).toBe('knowledge');

    const updatedNote = await lib.executeIceTool({
      name: 'notes.update',
      args: { noteId: noteData.id, markdown: '## 夹逼准则\n\n更新内容' }
    }, { sessionId: 's-save', ui });
    expect(updatedNote).toMatchObject({ ok: false, code: 'conflict' });
    const overwritten = await lib.executeIceTool({
      name: 'notes.update',
      args: { noteId: noteData.id, markdown: '## 夹逼准则\n\n更新内容', overwrite: true }
    }, { sessionId: 's-save', ui });
    expect(overwritten.ok).toBe(true);
    if (!overwritten.ok) throw new Error(overwritten.message);
    expect((await lib.getNote(noteData.id))?.markdown).toContain('更新内容');
    const undoNote = await lib.executeIceTool({ name: 'study.undo', args: { undoToken: overwritten.undoToken } }, { sessionId: 's-save', ui });
    expect(undoNote.ok).toBe(true);
    expect((await lib.getNote(noteData.id))?.markdown).toBe('## 夹逼准则');
    expect(await lib.executeIceTool({ name: 'study.undo', args: { undoToken: overwritten.undoToken } }, { sessionId: 's-save', ui }))
      .toMatchObject({ ok: false, code: 'not_found' });

    const updatedArticle = await lib.executeIceTool({
      name: 'library.update_article',
      args: { articleId: savedData.document.id, markdown: '# 新版本' }
    }, { sessionId: 's-save', ui });
    expect(updatedArticle).toMatchObject({ ok: false, code: 'conflict' });
    const articleOverwritten = await lib.executeIceTool({
      name: 'library.update_article',
      args: { articleId: savedData.document.id, markdown: '# 新版本', overwrite: true }
    }, { sessionId: 's-save', ui });
    expect(articleOverwritten.ok).toBe(true);
    if (!articleOverwritten.ok) throw new Error(articleOverwritten.message);
    expect((await lib.getArticle(savedData.document.id))?.rawMarkdown).toBe('# 新版本');
    const undoArticle = await lib.executeIceTool({ name: 'study.undo', args: { undoToken: articleOverwritten.undoToken } }, { sessionId: 's-save', ui });
    expect(undoArticle.ok).toBe(true);
    expect((await lib.getArticle(savedData.document.id))?.rawMarkdown).toContain('# 错题整理');
    expect(ui).not.toHaveBeenCalled();
  });

  it('supports nested files.write append/patch/move with session approval and undo', async () => {
    let approvals = 0;
    const ui = vi.fn(async (effect: lib.IceUiEffect) => {
      approvals++;
      expect(effect.type).toBe('request_authorization');
      return { ok: true, approved: true, scope: 'session' as const };
    });
    lib.setIceFileBackend();
    const run = (name: string, args: Record<string, unknown>) =>
      lib.executeIceTool({ name, args }, { sessionId: 's-files', ui });
    const create = await run('files.write', { path: '数学/讲义.md', content: '# 第一章\n\n极限定义' });
    expect(create.ok).toBe(true);
    if (!create.ok) throw new Error(create.message);
    const punctuated = await run('files.write', { path: '数学/模拟题（含答案）·第1套.md', content: '# 模拟题\n\n1. 题目' });
    expect(punctuated.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('数学/模拟题（含答案）·第1套.md')).toContain('模拟题');
    expect((await run('files.write', { path: '../escape.md', content: 'x' })).ok).toBe(false);
    expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toBe('# 第一章\n\n极限定义');
    const append = await run('files.write', { path: '数学/讲义.md', mode: 'append', content: '\n\n## 第二章\n\n连续' });
    expect(append.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toContain('## 第二章');
    const patch = await run('files.patch', { path: '数学/讲义.md', oldText: '连续', newText: '一致连续' });
    expect(patch.ok).toBe(true);
    if (!patch.ok) throw new Error(patch.message);
    expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toContain('一致连续');
    if (patch.ok && patch.undoToken) {
      const undone = await run('files.undo', { undoToken: patch.undoToken });
      expect(undone.ok).toBe(true);
      expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toContain('连续');
    }
    const bulk = await run('files.patch', {
      path: '数学/讲义.md',
      edits: [
        { oldText: '极限定义', newText: '极限定义（修订）' },
        { oldText: '第二章', newText: '第二讲' }
      ]
    });
    expect(bulk.ok).toBe(true);
    if (!bulk.ok) throw new Error(bulk.message);
    expect(bulk.data).toMatchObject({ replaced: 2, edits: 2 });
    expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toContain('第二讲');
    const rangePatch = await run('files.patch', { path: '数学/讲义.md', startLine: 1, endLine: 1, newText: '# 第一讲' });
    expect(rangePatch.ok).toBe(true);
    expect((await lib.readIceWorkspaceFile('数学/讲义.md'))?.startsWith('# 第一讲')).toBe(true);
    const undoLatest = await run('files.undo', {});
    expect(undoLatest.ok).toBe(true);
    expect((await lib.readIceWorkspaceFile('数学/讲义.md'))?.startsWith('# 第一章')).toBe(true);
    expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toContain('极限定义（修订）');
    const undoBulk = await run('files.undo', { undoToken: bulk.undoToken });
    expect(undoBulk.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toContain('极限定义');
    const uploaded = await lib.importIceWorkspaceFile(new File(['上传说明'], '上传说明.md', { type: 'text/markdown' }));
    const listed = await run('files.list', {});
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const files = (listed.data as { files: Array<{ path: string; source: string }> }).files;
      expect(files.find((file) => file.path === uploaded.path)?.source).toBe('upload');
      expect(files.find((file) => file.path === '数学/讲义.md')?.source).toBe('generated');
    }
    const sorted = await run('files.list', { ext: 'md', sort: 'name', order: 'asc' });
    expect(sorted.ok).toBe(true);
    if (sorted.ok) {
      const names = (sorted.data as { files: Array<{ path: string }> }).files.map((file) => file.path);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
      expect(names.every((name) => name.endsWith('.md'))).toBe(true);
    }
    await run('files.write', { path: '检索.md', content: '连续 1\n连续 2\n连续 3' });
    const paged = await run('files.search', { query: '连续', path: '检索.md', offset: 1, limit: 1 });
    expect(paged.ok).toBe(true);
    if (paged.ok) {
      expect(paged.data).toMatchObject({ offset: 1, limit: 1, total: 3 });
      expect((paged.data as { matches: Array<{ line: number }> }).matches.map((m) => m.line)).toEqual([2]);
    }
    const move = await run('files.move', { path: '数学/讲义.md', destination: '归档/第一章.md' });
    expect(move.ok).toBe(true);
    expect(await lib.readIceWorkspaceFile('数学/讲义.md')).toBeNull();
    expect(await lib.readIceWorkspaceFile('归档/第一章.md')).toContain('连续');
    const read = await run('files.read', { path: '归档/第一章.md', startLine: 1, endLine: 1 });
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.data).toMatchObject({ startLine: 1, endLine: 1, content: expect.stringContaining('# 第一章') });
    const search = await run('files.search', { query: '一致连续' });
    expect(search.ok).toBe(true);
    if (search.ok) expect((search.data as { total: number }).total).toBe(0);
    const search2 = await run('files.search', { query: '连续' });
    expect(search2.ok).toBe(true);
    if (search2.ok) expect((search2.data as { total: number }).total).toBeGreaterThan(0);
    // One session write approval, plus one explicit confirmation per files.undo call.
    expect(approvals).toBe(4);
  });

  it('rejects path traversal and unauthorized writes', async () => {
    const denied = await lib.executeIceTool({ name: 'files.write', args: { path: '../evil.md', content: 'x' } }, { sessionId: 's-deny' });
    expect(denied.ok).toBe(false);
    const blocked = vi.fn(async () => ({ ok: true, approved: false }));
    const no = await lib.executeIceTool({ name: 'files.write', args: { path: 'ok.md', content: 'x' } }, { sessionId: 's-deny', ui: blocked });
    expect(no.ok).toBe(false);
    expect(await lib.readIceWorkspaceFile('ok.md')).toBeNull();
    const escape = await lib.executeIceTool({ name: 'files.list', args: { path: 'a/../../b' } }, { sessionId: 's-deny' });
    expect(escape.ok).toBe(true);
  });
});
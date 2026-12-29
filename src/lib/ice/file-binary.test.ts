import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

const settings = { baseUrl: 'http://127.0.0.1:5535/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'ice', title: 'Ice', route: '#/ice' };
const message = (content: string, calls?: unknown[]) => Response.json({
  choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }],
  usage: { prompt_tokens: 10, completion_tokens: 5 }
});
const native = (id: string, name: string, args: unknown) => ({
  id, type: 'function', function: { name, arguments: JSON.stringify(args) }
});

const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3]);

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.metadata.clear(), db.chatSessions.clear(), db.chatMessages.clear()]);
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
});

afterEach(() => {
  lib.setIceFileBackend();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  lib.setIcePageContext(context);
});

it('lists, stats, deletes and undoes an existing PDF in the workspace', async () => {
  await lib.writeIceWorkspaceBinary('数学分析III_第四次测试_合集.pdf', pdfBytes, 'application/pdf');
  const listed = await lib.executeIceTool({ name: 'files.list', args: {} }, { sessionId: 'pdf-session' });
  expect(listed.ok).toBe(true);
  if (listed.ok) {
    expect((listed.data as { files: Array<{ path: string; kind?: string }> }).files)
      .toEqual([expect.objectContaining({ path: '数学分析III_第四次测试_合集.pdf', kind: 'binary' })]);
  }

  const stat = await lib.executeIceTool(
    { name: 'files.stat', args: { path: '数学分析III_第四次测试_合集.pdf' } },
    { sessionId: 'pdf-session' }
  );
  expect(stat.ok).toBe(true);
  if (stat.ok) expect(stat.data).toMatchObject({ exists: true, kind: 'binary' });
  if (stat.ok) expect((stat.data as { size: number }).size).toBeGreaterThan(0);

  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const removed = await lib.executeIceTool(
    { name: 'files.delete', args: { path: '数学分析III_第四次测试_合集.pdf' } },
    { sessionId: 'pdf-session', ui }
  );
  expect(removed.ok).toBe(true);
  expect(ui).toHaveBeenCalledTimes(1);
  expect(await lib.readIceWorkspaceBinary('数学分析III_第四次测试_合集.pdf')).toBeNull();
  if (removed.ok && removed.undoToken) {
    const undo = await lib.executeIceTool(
      { name: 'files.undo', args: { undoToken: removed.undoToken } },
      { sessionId: 'pdf-session', ui }
    );
    expect(undo.ok).toBe(true);
    expect(await lib.readIceWorkspaceBinary('数学分析III_第四次测试_合集.pdf')).toMatchObject({ mime: 'application/pdf' });
  } else {
    throw new Error('expected undoToken for PDF delete');
  }
});

it('moves a PDF without treating it as a missing text file', async () => {
  await lib.writeIceWorkspaceBinary('旧讲义.pdf', pdfBytes, 'application/pdf');
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const moved = await lib.executeIceTool(
    { name: 'files.move', args: { path: '旧讲义.pdf', destination: '归档/旧讲义.pdf' } },
    { sessionId: 'pdf-move', ui }
  );
  expect(moved.ok).toBe(true);
  expect(await lib.readIceWorkspaceBinary('旧讲义.pdf')).toBeNull();
  expect(await lib.readIceWorkspaceBinary('归档/旧讲义.pdf')).toMatchObject({ mime: 'application/pdf' });
});

it('reports a PDF read as a binary file instead of a missing file', async () => {
  await lib.writeIceWorkspaceBinary('旧版.pdf', pdfBytes, 'application/pdf');
  const read = await lib.executeIceTool(
    { name: 'files.read', args: { path: '旧版.pdf' } },
    { sessionId: 'pdf-read' }
  );
  expect(read.ok).toBe(false);
  if (!read.ok) {
    expect(read.code).not.toBe('not_found');
    expect(read.message).toMatch(/PDF|二进制/);
  }
});

it('skips a write call that echoes the compressed history placeholder instead of failing', async () => {
  const requests: Record<string, any>[] = [];
  const head = '<!doctype html><html><body><h1>讲义</h1>';
  const body = `<p>${'重积分换序与边界讨论。'.repeat(60)}</p>`;
  const placeholder = `…（已成功写入，共 ${body.length} 字，正文不再在历史中重复携带）`;
  const replies = [
    message('', [native('w1', 'files__write', { path: '讲义.html', content: head, mode: 'overwrite' })]),
    message('', [native('w2', 'files__write', { path: '讲义.html', content: body, mode: 'append' })]),
    message('', [native('w3', 'files__write', { path: '讲义.html', content: placeholder, mode: 'append' })]),
    message('讲义已完整写入。')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(String(init.body)));
    return replies.shift() ?? message('结束');
  }));
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const out = await lib.runIceTurn({
    content: '生成一份讲义',
    context,
    sessionId: 'compressed-echo',
    ui
  });
  expect(out.ok).toBe(true);
  expect(JSON.stringify(requests[2].messages)).toContain('正文不再在历史中重复携带');
  expect(out.steps.every((step) => step.status === 'done')).toBe(true);
  const echoed = out.steps[2];
  expect(echoed.result && echoed.result.ok ? echoed.result.summary : '').toContain('重复写入已跳过');
  const saved = await lib.readIceWorkspaceFile('讲义.html');
  expect(saved).toBe(head + body);
});

it('rejects a write that mixes the placeholder with new text so placeholder never lands in the file', async () => {
  const replies = [
    message('', [native('p1', 'files__write', {
      path: '混合.html',
      content: '…（已成功写入，共 500 字，正文不再在历史中重复携带）<p>新增段落</p>',
      mode: 'overwrite'
    })]),
    message('无法写入。')
  ];
  vi.stubGlobal('fetch', vi.fn(async () => replies.shift() ?? message('结束')));
  const ui = vi.fn(async (_effect: lib.IceUiEffect) => ({ ok: true, approved: true, scope: 'session' as const }));
  const out = await lib.runIceTurn({
    content: '继续写讲义',
    context,
    sessionId: 'partial-echo',
    ui
  });
  expect(out.ok).toBe(false);
  const failed = out.steps[0].result;
  expect(failed && !failed.ok ? failed.code : '').toBe('invalid_input');
  expect(out.content).toContain('不能用省略内容写入');
  expect(await lib.readIceWorkspaceFile('混合.html')).toBeNull();
  expect(ui.mock.calls.every(([effect]) => effect.target === 'document.format')).toBe(true);
});

it('stops repeating an identical failing tool call and lets the turn finish', async () => {
  const requests: Record<string, any>[] = [];
  const replies = [
    message('', [native('d1', 'files__delete', { path: '不存在.pdf' })]),
    message('', [native('d2', 'files__delete', { path: '不存在.pdf' })]),
    message('', [native('d3', 'files__delete', { path: '不存在.pdf' })]),
    message('已跳过不存在的旧文件，并完成讲义。')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(String(init.body)));
    return replies.shift() ?? message('结束');
  }));
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const out = await lib.runIceTurn({
    content: '重新生成讲义，工作区有旧 PDF 就删掉',
    context,
    sessionId: 'repeat-guard',
    ui
  });
  expect(out.ok).toBe(true);
  expect(out.content).toContain('已跳过');
  expect(out.steps).toHaveLength(3);
  expect(out.steps.at(-1)).toMatchObject({ status: 'error', result: { ok: false, code: 'denied' } });
  const last = out.steps.at(-1)?.result;
  expect(last && !last.ok ? last.message : '').toContain('重复');
  expect(requests).toHaveLength(4);
  expect(JSON.stringify(requests[3].messages)).toContain('重复操作已跳过');
  expect(JSON.stringify(requests[3].messages)).toContain('不要再次调用同一个失败操作');
});

it('stops a delete loop even when the model tries different missing paths', async () => {
  const replies = [
    message('', [native('a1', 'files__delete', { path: '旧版一.pdf' }), native('a2', 'files__delete', { path: '旧版二.pdf' })]),
    message('', [native('a3', 'files__delete', { path: '旧版三.pdf' })]),
    message('已跳过旧文件清理，讲义完成。')
  ];
  vi.stubGlobal('fetch', vi.fn(async () => replies.shift() ?? message('结束')));
  const ui = vi.fn(async (_effect: lib.IceUiEffect) => ({ ok: true, approved: true, scope: 'session' as const }));
  const out = await lib.runIceTurn({
    content: '清理旧版 PDF 后生成讲义',
    context,
    sessionId: 'delete-loop',
    ui
  });
  expect(out.ok).toBe(true);
  expect(out.content).toContain('讲义完成');
  expect(out.steps.map((step) => step.result && !step.result.ok ? step.result.code : 'ok'))
    .toEqual(['not_found', 'not_found', 'denied']);
  expect(ui.mock.calls.every(([effect]) => effect.target === 'document.format')).toBe(true);
});

it('rejects a no-op patch without touching the file or asking for approval', async () => {
  await lib.writeIceWorkspaceFile('讲义_v3.html', '<article>\n  </section>\n</article>');
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const result = await lib.executeIceTool({
    name: 'files.patch',
    args: { path: '讲义_v3.html', oldText: '  </section>\n</article>', newText: '  </section>\n</article>' }
  }, { sessionId: 'noop-patch', ui });
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.code).toBe('invalid_input');
    expect(result.message).toContain('不会改变文件内容');
  }
  expect(ui).not.toHaveBeenCalled();
  expect(await lib.readIceWorkspaceFile('讲义_v3.html')).toBe('<article>\n  </section>\n</article>');
});

it('matches files.patch oldText when only whitespace layout differs', async () => {
  await lib.writeIceWorkspaceFile('讲义_loose.html', '<article>\n  <h1>标题</h1>\n  <p>旧段落</p>\n</article>');
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const result = await lib.executeIceTool({
    name: 'files.patch',
    args: {
      path: '讲义_loose.html',
      oldText: '<h1>标题</h1> <p>旧段落</p>',
      newText: '<h1>新标题</h1>\n  <p>新段落</p>'
    }
  }, { sessionId: 'loose-patch', ui });
  expect(result.ok).toBe(true);
  const content = await lib.readIceWorkspaceFile('讲义_loose.html');
  expect(content).toContain('<h1>新标题</h1>');
  expect(content).not.toContain('旧段落');
});

it('treats an identical files.write create retry as a successful no-op', async () => {
  await lib.writeIceWorkspaceFile('讲义_same.html', '<article>同一份内容</article>');
  const result = await lib.executeIceTool({
    name: 'files.write',
    args: { path: '讲义_same.html', content: '<article>同一份内容</article>', mode: 'create' }
  }, { sessionId: 'duplicate-create' });
  expect(result).toMatchObject({ ok: true, data: { skipped: true, duplicate: true } });
});

it('skips a repeat of a successful write instead of appending it twice', async () => {
  await lib.writeIceWorkspaceFile('讲义.html', '<article>第一章</article>');
  const requests: Record<string, any>[] = [];
  const write = { path: '讲义.html', content: '\n<section>第二章</section>', mode: 'append' };
  const replies = [
    message('', [native('w1', 'files__write', write)]),
    message('', [native('w2', 'files__write', write)]),
    message('讲义已追加完整。')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(String(init.body)));
    return replies.shift() ?? message('结束');
  }));
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const out = await lib.runIceTurn({ content: '继续写第二章', context, sessionId: 'repeat-write-skip', ui });
  expect(out.ok).toBe(true);
  expect(out.content).toContain('讲义已追加完整');
  expect(out.steps.map((step) => step.status)).toEqual(['done', 'done']);
  const second = out.steps[1].result;
  expect(second && second.ok ? second.summary : '').toContain('重复写入已跳过');
  expect(await lib.readIceWorkspaceFile('讲义.html')).toBe('<article>第一章</article>\n<section>第二章</section>');
  expect(requests).toHaveLength(3);
});

it('stops a stubborn loop of identical writes after the repeat breaker trips', async () => {
  const requests: Record<string, any>[] = [];
  const write = { path: '循环.html', content: '<p>正文</p>', mode: 'overwrite' };
  const replies = [
    message('', [native('a1', 'files__write', write)]),
    message('', [native('a2', 'files__write', write)]),
    message('', [native('a3', 'files__write', write)]),
    message('', [native('a4', 'files__write', write)]),
    message('不应该再请求模型')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(String(init.body)));
    return replies.shift() ?? message('结束');
  }));
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const out = await lib.runIceTurn({ content: '优化讲义', context, sessionId: 'repeat-write-loop', ui });
  expect(out.steps.map((step) => step.status)).toEqual(['done', 'done', 'error', 'error']);
  expect(out.steps[2].result).toMatchObject({ ok: false, code: 'denied' });
  expect(out.content).toContain('已停止重复操作');
  expect(requests).toHaveLength(4);
  expect(await lib.readIceWorkspaceFile('循环.html')).toBe('<p>正文</p>');
});

it('stops a repeated no-op patch loop instead of running to the step limit', async () => {
  await lib.writeIceWorkspaceFile('讲义_v3.html', '<article>\n  </section>\n</article>');
  const requests: Record<string, any>[] = [];
  const patch = { path: '讲义_v3.html', oldText: '  </section>\n</article>', newText: '  </section>\n</article>' };
  const replies = [
    message('', [native('p1', 'files__patch', patch)]),
    message('', [native('p2', 'files__patch', patch)]),
    message('', [native('p3', 'files__patch', patch)]),
    message('', [native('p4', 'files__patch', patch)]),
    message('不应该再请求模型')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(String(init.body)));
    return replies.shift() ?? message('结束');
  }));
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const out = await lib.runIceTurn({ content: '继续优化讲义', context, sessionId: 'noop-patch-loop', ui });
  expect(out.ok).toBe(false);
  expect(out.steps.map((step) => step.status)).toEqual(['error', 'error', 'error', 'error']);
  expect(out.steps[0].result).toMatchObject({ ok: false, code: 'invalid_input' });
  expect(out.steps[2].result).toMatchObject({ ok: false, code: 'denied' });
  expect(out.content).toContain('不会改变文件内容');
  expect(requests).toHaveLength(4);
  expect(await lib.readIceWorkspaceFile('讲义_v3.html')).toBe('<article>\n  </section>\n</article>');
});

it('keeps the generated workspace PDF and reports a warning when saveToLibrary import fails', async () => {
  const printHtml = await import('../print-html');
  vi.spyOn(printHtml, 'exportPdfBytes').mockResolvedValue({
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
    engine: 'msedge.exe'
  });
  vi.spyOn(lib, 'importFile').mockRejectedValue(new Error('模拟 PDF 解析器不可用'));
  await lib.writeIceWorkspaceFile('讲义_pdf.html', '<article><h1>讲义</h1></article>');
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const result = await lib.executeIceTool({
    name: 'files.export_pdf',
    args: { sourcePath: '讲义_pdf.html', outputPath: '讲义_pdf.pdf', saveToLibrary: true }
  }, { sessionId: 'pdf-library-fallback', ui });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.message);
  expect(result.data).toMatchObject({
    path: '讲义_pdf.pdf',
    engine: 'msedge.exe',
    savedToLibrary: false,
    libraryWarning: expect.stringContaining('模拟 PDF 解析器不可用')
  });
  expect(result.summary).toContain('导入资料库未完成');
});

it('auto-mirrors generated HTML/Markdown docs into the reading shelf idempotently without duplicating chunks or non-doc code files', async () => {
  const space = await lib.createSpace({ name: '高等数学', category: 'math' });
  const spaceCtx: lib.IcePageContext = { page: 'space', route: `#/spaces/${space.id}`, title: '高等数学', spaceId: space.id };
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));

  // Turn 1: chunked write + append for an HTML doc, plus a .json file that must NOT enter the shelf.
  const replies1 = [
    message('', [native('w1', 'files__write', { path: '极限讲义.html', mode: 'create', content: '<article class="lo-doc"><h1>极限讲义</h1><p>第一章：定义</p>' })]),
    message('', [native('w2', 'files__write', { path: '极限讲义.html', mode: 'append', content: '<p>第二章：性质</p></article>' })]),
    message('', [native('w3', 'files__write', { path: 'config.json', mode: 'create', content: '{"ok":true}' })]),
    message('讲义已生成完毕。')
  ];
  vi.stubGlobal('fetch', vi.fn(async () => replies1.shift() ?? message('结束')));

  const turn1 = await lib.runIceTurn({
    content: '生成一份极限讲义 HTML',
    context: spaceCtx,
    sessionId: 'auto-shelf-1',
    ui
  });
  expect(turn1.ok).toBe(true);

  const afterTurn1 = await lib.listArticles({ spaceId: space.id });
  expect(afterTurn1).toHaveLength(1);
  expect(afterTurn1[0].title).toBe('极限讲义');
  expect(afterTurn1[0].kind).toBe('html');
  expect(afterTurn1.some((a) => a.title.includes('config'))).toBe(false);

  const lastWriteData = turn1.steps[1].result?.ok ? (turn1.steps[1].result.data as Record<string, unknown>) : {};
  expect(lastWriteData.articleId).toBe(afterTurn1[0].id);
  expect(lastWriteData.url).toBe(`#/read/${encodeURIComponent(afterTurn1[0].id)}`);

  // Turn 2: patching the same doc updates the existing shelf article in place instead of creating a duplicate.
  const replies2 = [
    message('', [native('p1', 'files__patch', { path: '极限讲义.html', oldText: '第二章：性质', newText: '第二章：夹逼准则与单调有界' })]),
    message('已更新第二章内容。')
  ];
  vi.stubGlobal('fetch', vi.fn(async () => replies2.shift() ?? message('结束')));
  const turn2 = await lib.runIceTurn({
    content: '帮我修改极限讲义第二章',
    context: spaceCtx,
    sessionId: 'auto-shelf-1',
    ui
  });
  expect(turn2.ok).toBe(true);

  const afterTurn2 = await lib.listArticles({ spaceId: space.id });
  expect(afterTurn2).toHaveLength(1);
  const fullArticle = await lib.getArticle(afterTurn2[0].id);
  expect(fullArticle?.rawHtml).toContain('夹逼准则与单调有界');
});

it('supports staged multi-chunk PDF export without leaving extra draft files or phantom cards', async () => {
  const printHtml = await import('../print-html');
  const renderedSources: string[] = [];
  vi.spyOn(printHtml, 'renderPrintableHtml').mockImplementation(async (md, html, title) => {
    renderedSources.push(md || html);
    return `<!doctype html><html><head><title>${title}</title></head><body>${md || html}</body></html>`;
  });
  vi.spyOn(printHtml, 'exportPdfBytes').mockResolvedValue({
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
    engine: 'msedge.exe'
  });
  const ui = vi.fn(async () => ({ ok: true, approved: true, scope: 'session' as const }));
  const sessionId = 'staged-pdf-session';

  const part1 = await lib.executeIceTool({
    name: 'files.export_pdf',
    args: { title: '高数期末总复习', outputPath: '高数期末总复习.pdf', markdown: '# 第一章 极限\n核心定理', stage: 'append' }
  }, { sessionId, ui });
  expect(part1.ok).toBe(true);
  expect(part1.ok && part1.data).toMatchObject({ staged: true, outputPath: '高数期末总复习.pdf' });

  const part2 = await lib.executeIceTool({
    name: 'files.export_pdf',
    args: { outputPath: '高数期末总复习.pdf', markdown: '# 第二章 导数\n求导法则', stage: 'append' }
  }, { sessionId, ui });
  expect(part2.ok).toBe(true);

  const finalRes = await lib.executeIceTool({
    name: 'files.export_pdf',
    args: { outputPath: '高数期末总复习.pdf', markdown: '# 第三章 积分\n换元与分部', stage: 'finish', saveToLibrary: false }
  }, { sessionId, ui });
  expect(finalRes.ok).toBe(true);
  expect(renderedSources).toHaveLength(1);
  expect(renderedSources[0]).toContain('第一章 极限');
  expect(renderedSources[0]).toContain('第二章 导数');
  expect(renderedSources[0]).toContain('第三章 积分');

  // Workspace only contains the final PDF, no leftover markdown/html source drafts.
  const files = await lib.listIceWorkspaceFiles();
  expect(files.map((f) => f.path)).toEqual(['高数期末总复习.pdf']);

  // Staged append steps are never surfaced as phantom PDF artifact cards.
  const review = lib.analyzeArtifactOutput({
    request: '帮我生成高数期末总复习 PDF',
    reply: '已导出完整 PDF。',
    steps: [
      { id: 's1', name: 'files.export_pdf', title: '导出 PDF', status: 'done', args: { outputPath: '高数期末总复习.pdf', stage: 'append' }, result: part1 },
      { id: 's2', name: 'files.export_pdf', title: '导出 PDF', status: 'done', args: { outputPath: '高数期末总复习.pdf', stage: 'finish' }, result: finalRes }
    ]
  });
  expect(review.files).toHaveLength(1);
  expect(review.files[0]).toMatchObject({ kind: 'pdf', path: '高数期末总复习.pdf' });
});

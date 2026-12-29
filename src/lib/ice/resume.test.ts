import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import {
  ICE_RESUME_TTL_MS,
  buildIceResume,
  clearIceResumeInTx,
  listIceResumes,
  readIceResume,
  readLatestIceResume,
  saveIceResume
} from './resume';

const settings = { baseUrl: 'http://127.0.0.1:5529/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'today', title: '今天', route: '#/today' };
const message = (content: string, calls?: unknown[]) => Response.json({
  choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }],
  usage: { prompt_tokens: 5, completion_tokens: 3 }
});
const native = (id: string, name: string, args: unknown) => ({
  id,
  type: 'function',
  function: { name, arguments: JSON.stringify(args) }
});

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('replays completed read-only results after an interrupted Ice turn and clears them on success', async () => {
  const requests: Record<string, any>[] = [];
  let secondRequestStarted: () => void = () => {};
  const secondRequest = new Promise<void>((resolve) => { secondRequestStarted = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')));
    if (requests.length === 1) return message('', [native('call_read_1', 'ice__current_context', {})]);
    if (requests.length === 2) {
      secondRequestStarted();
      return new Promise<Response>((_resolve, reject) => {
        const fail = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        const signal = init?.signal;
        if (signal?.aborted) fail();
        else signal?.addEventListener('abort', fail, { once: true });
      });
    }
    return message('好的，接着上一步继续完成。');
  }));

  const session = await lib.createChatSession({ sourceMode: 'chat' });
  const abort = new AbortController();
  const running = lib.sendChatMessageStream({
    sessionId: session.id,
    sourceMode: 'chat',
    content: '帮我重新生成该讲义好不好',
    turnId: 'turn-1',
    ice: { context },
    signal: abort.signal
  });
  await secondRequest;
  abort.abort();
  await expect(running).rejects.toMatchObject({ code: 'aborted' });

  const checkpoint = await readIceResume(session.id);
  expect(checkpoint?.turnId).toBe('turn-1');
  expect(checkpoint?.rounds.map((round) => round.name)).toEqual(['ice.current_context']);

  const reply = await lib.sendChatMessageStream({
    sessionId: session.id,
    sourceMode: 'chat',
    content: '卡住了吗，怎么需要这么久',
    turnId: 'turn-2',
    ice: { context }
  });
  expect(reply.content).toContain('接着上一步');

  const resumed = requests[2];
  expect(resumed).toBeTruthy();
  const messages = resumed.messages as Array<Record<string, any>>;
  const toolCall = messages.find((m) => m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length);
  expect(toolCall?.tool_calls?.[0]).toMatchObject({
    id: 'ice_resume_0',
    type: 'function',
    function: { name: 'ice__current_context' }
  });
  const toolResult = messages.find((m) => m.role === 'tool' && m.tool_call_id === 'ice_resume_0');
  expect(JSON.parse(String(toolResult?.content))).toMatchObject({ ok: true, data: context });
  expect(messages.some((m) => m.role === 'user' && String(m.content).includes('帮我重新生成该讲义好不好'))).toBe(true);
  const finalUser = messages.at(-1);
  expect(finalUser?.role).toBe('user');
  expect(String(finalUser?.content)).toContain('卡住了吗，怎么需要这么久');
  expect(String(finalUser?.content)).toContain('上一轮被中断前');

  expect(await readIceResume(session.id)).toBeUndefined();
  expect((await db.metadata.toArray()).some((row) => row.key.includes('ice-resume:'))).toBe(false);
});

it('keeps writes as compact notes and never replays large write payloads', async () => {
  const readResult = { ok: true as const, data: { articleId: 'a1', content: 'M'.repeat(4000) }, summary: '读取 4000 字' };
  const writeResult = {
    ok: true as const,
    data: { path: '讲义.md', mode: 'create', chars: 20_000, totalChars: 20_000 },
    summary: '已生成 讲义.md · 20000 字',
    undoToken: 'undo-1'
  };
  await saveIceResume({
    sessionId: 's1',
    turnId: 't1',
    task: '重做讲义',
    steps: [
      {
        id: 'r1',
        name: 'library.read_article',
        title: '读取资料',
        status: 'done',
        args: { articleId: 'a1', offset: 0, limit: 500 },
        result: readResult,
        durationMs: 12
      },
      {
        id: 'w1',
        name: 'files.write',
        title: '写入工作区文本文件',
        status: 'done',
        args: { path: '讲义.md', mode: 'create', content: 'W'.repeat(20_000) },
        result: writeResult,
        durationMs: 900
      },
      {
        id: 'e1',
        name: 'files.read',
        title: '读取工作区文本文件',
        status: 'error',
        args: { path: '缺失.md' },
        result: { ok: false, code: 'not_found', message: '工作区中没有这个文件', suggestions: [], recoverable: true }
      }
    ]
  });
  const checkpoint = await readIceResume('s1');
  expect(checkpoint?.rounds.map((round) => round.name)).toEqual(['library.read_article']);
  expect(checkpoint?.rounds[0].resultText).toContain('MMMM');

  const bundle = buildIceResume(checkpoint!, { contextWindow: 128_000 });
  expect(bundle).toBeTruthy();
  expect(bundle!.messages).toHaveLength(2);
  const assistant = bundle!.messages[0] as unknown as { tool_calls: Array<{ function: { name: string } }> };
  expect(assistant.tool_calls[0].function.name).toBe('library__read_article');
  expect(String((bundle!.messages[1] as unknown as { content: string }).content)).toContain('MMMM');
  expect(bundle!.note).toContain('files.write');
  expect(bundle!.note).toContain('已生成 讲义.md · 20000 字');
  expect(bundle!.note).toContain('工作区中没有这个文件');
  expect(bundle!.note).not.toContain('WWWW');
  expect(bundle!.note).toContain('不要重复读取相同资料');

  // Saving the same read call again replaces instead of duplicating, even across an interrupted resume.
  await saveIceResume({
    sessionId: 's1',
    turnId: 't2',
    task: '卡住了吗',
    steps: [
      {
        id: 'r1',
        name: 'library.read_article',
        title: '读取资料',
        status: 'done',
        args: { articleId: 'a1', offset: 0, limit: 500 },
        result: readResult
      }
    ],
    previous: checkpoint
  });
  expect((await readIceResume('s1'))?.rounds).toHaveLength(1);
});

it('compacts older read results to fit the context budget and expires stale checkpoints', async () => {
  await saveIceResume({
    sessionId: 's2',
    turnId: 't1',
    task: '整理资料',
    steps: [
      {
        id: 'r-old',
        name: 'library.read_article',
        title: '读取资料',
        status: 'done',
        args: { articleId: 'old', offset: 0, limit: 1000 },
        result: { ok: true, data: 'A'.repeat(30_000), summary: '旧结果' }
      },
      {
        id: 'r-new',
        name: 'library.read_article',
        title: '读取资料',
        status: 'done',
        args: { articleId: 'new', offset: 0, limit: 100 },
        result: { ok: true, data: 'B'.repeat(800), summary: '新结果' }
      }
    ]
  });
  const checkpoint = await readIceResume('s2');
  const bundle = buildIceResume(checkpoint!, { contextWindow: 16_000 });
  expect(bundle).toBeTruthy();
  expect(bundle!.tokens).toBeLessThanOrEqual(3200);
  const toolMessages = bundle!.messages.filter((m) => (m as unknown as { role: string }).role === 'tool');
  expect(String((toolMessages[0] as unknown as { content: string }).content)).toContain('较早的读取结果已压缩');
  expect(String((toolMessages[1] as unknown as { content: string }).content)).toContain('BBBB');

  expect(await readIceResume('other-session')).toBeUndefined();
  await db.metadata.put({
    key: 'lo:v2:ice-resume:s3',
    value: JSON.stringify({
      v: 1,
      sessionId: 's3',
      turnId: 't-old',
      task: '旧任务',
      createdAt: Date.now() - ICE_RESUME_TTL_MS - 1000,
      rounds: [],
      notes: ['files.read 失败：文件不存在']
    })
  });
  expect(await readIceResume('s3')).toBeUndefined();
  expect(await db.metadata.get('lo:v2:ice-resume:s3')).toBeUndefined();
});

it('indexes interrupted tasks so another session can resume them and clears the source on success', async () => {
  await saveIceResume({
    sessionId: 'session-a',
    turnId: 'turn-a',
    task: '整理线代讲义并写模拟题',
    steps: [{
      id: 'r1',
      name: 'library.read_article',
      title: '读取资料',
      status: 'done',
      args: { articleId: 'a1', offset: 0, limit: 200 },
      result: { ok: true, data: { title: '线代讲义', content: 'MATRIX-CONTENT' }, summary: '读取线代讲义' }
    }]
  });
  expect((await listIceResumes()).map((item) => item.sessionId)).toContain('session-a');
  expect((await readLatestIceResume(Date.now(), 'session-b'))?.sessionId).toBe('session-a');
  const bundle = buildIceResume((await readIceResume('session-a'))!, {
    contextWindow: 64_000,
    includeTaskPrefix: true,
    fromOtherSession: true
  });
  expect(bundle?.note).toContain('另一个会话中未完成任务的执行记录');
  expect(JSON.stringify(bundle?.messages)).toContain('MATRIX-CONTENT');

  const requests: Record<string, any>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')));
    return message('已接着完成讲义与模拟题。');
  }));
  const fresh = await lib.createChatSession({ sourceMode: 'chat' });
  const reply = await lib.sendChatMessageStream({
    sessionId: fresh.id,
    sourceMode: 'chat',
    content: '继续刚才的任务',
    turnId: 'turn-new',
    ice: { context }
  });
  expect(reply.content).toContain('接着完成');
  const serialized = JSON.stringify(requests[0]?.messages ?? []);
  expect(serialized).toContain('整理线代讲义并写模拟题');
  expect(serialized).toContain('MATRIX-CONTENT');
  expect(serialized).toContain('另一个会话中未完成任务的执行记录');
  expect(await readIceResume('session-a')).toBeUndefined();
  expect((await listIceResumes()).some((item) => item.sessionId === 'session-a')).toBe(false);
});

it('B-07: filters checkpoints by course scope and recovers a new session from task similarity', async () => {
  const readStep = (marker: string) => ({
    id: `r-${marker}`,
    name: 'library.read_article',
    title: '读取资料',
    status: 'done' as const,
    args: { articleId: marker, offset: 0, limit: 200 },
    result: { ok: true as const, data: { content: marker }, summary: `读取 ${marker}` }
  });
  await saveIceResume({
    sessionId: 'scope-a',
    turnId: 'turn-a',
    task: '整理线代讲义并写模拟题',
    steps: [readStep('MATRIX-LINEAR')],
    scope: { spaceId: 'space-a', lessonId: 'lesson-a' }
  });
  await saveIceResume({
    sessionId: 'scope-b',
    turnId: 'turn-b',
    task: '整理概率论讲义并写模拟题',
    steps: [readStep('PROBABILITY')],
    scope: { spaceId: 'space-b', lessonId: 'lesson-b' }
  });
  expect((await readIceResume('scope-a'))?.scope).toEqual({ spaceId: 'space-a', lessonId: 'lesson-a' });
  expect(await readLatestIceResume(Date.now(), 'new', { spaceId: 'space-b', lessonId: 'lesson-b' }))
    .toMatchObject({ sessionId: 'scope-b' });
  expect(await readLatestIceResume(Date.now(), 'new', { spaceId: 'space-a', lessonId: 'lesson-a' }))
    .toMatchObject({ sessionId: 'scope-a' });

  const requests: Record<string, any>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')));
    return message('已补完线代模拟题。');
  }));

  const wrongScope = await lib.createChatSession({ sourceMode: 'chat', spaceId: 'space-c', lessonId: 'lesson-c' });
  await lib.sendChatMessageStream({
    sessionId: wrongScope.id,
    sourceMode: 'chat',
    spaceId: 'space-c',
    lessonId: 'lesson-c',
    content: '继续刚才的任务',
    turnId: 'wrong-scope',
    ice: { context }
  });
  expect(JSON.stringify(requests[0]?.messages ?? [])).not.toContain('ice_resume_0');
  expect(await readIceResume('scope-a')).toBeDefined();

  const matching = await lib.createChatSession({ sourceMode: 'chat', spaceId: 'space-a', lessonId: 'lesson-a' });
  const reply = await lib.sendChatMessageStream({
    sessionId: matching.id,
    sourceMode: 'chat',
    spaceId: 'space-a',
    lessonId: 'lesson-a',
    content: '线代讲义还差模拟题',
    turnId: 'match-scope',
    ice: { context }
  });
  expect(reply.content).toContain('已补完');
  const serialized = JSON.stringify(requests.at(-1)?.messages ?? []);
  expect(serialized).toContain('ice_resume_0');
  expect(serialized).toContain('MATRIX-LINEAR');
  expect(await readIceResume('scope-a')).toBeUndefined();
});

it('B-07: preserves an unfinished checkpoint when an unrelated message is sent in the same session', async () => {
  const session = await lib.createChatSession({ sourceMode: 'chat', origin: 'ice', title: '恢复测试' });
  const userNow = Date.now() - 5000;
  await db.chatMessages.add({
    id: 'u-old',
    sessionId: session.id,
    role: 'user',
    turnId: 'turn-old',
    content: '帮我整理线代讲义',
    sourceMode: 'chat',
    thinkingMode: 'deep',
    createdAt: userNow
  });
  await db.chatMessages.add({
    id: 'a-old',
    sessionId: session.id,
    role: 'assistant',
    turnId: 'turn-old',
    content: '已读取讲义…',
    status: 'failed',
    sourceMode: 'chat',
    thinkingMode: 'deep',
    createdAt: userNow + 1
  });
  await db.chatSessions.update(session.id, { updatedAt: userNow + 1 });
  await saveIceResume({
    sessionId: session.id,
    turnId: 'turn-old',
    task: '帮我整理线代讲义',
    steps: [{
      id: 'r-old',
      name: 'library.read_article',
      title: '读取资料',
      status: 'done',
      args: { articleId: 'linear', offset: 0, limit: 200 },
      result: { ok: true, data: { content: 'MATRIX-LINEAR' }, summary: '读取线代讲义' }
    }],
    draft: { text: '已读取讲义…', status: 'failed', updatedAt: userNow + 2 }
  });
  const requests: Record<string, any>[] = [];
  const replies = [
    message('', [native('ctx', 'ice__current_context', {})]),
    message('今天有两节课。'),
    message('继续完成了线代讲义。')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')));
    return replies.shift() ?? message('结束');
  }));

  const unrelated = await lib.sendChatMessageStream({
    sessionId: session.id,
    sourceMode: 'chat',
    content: '今天有什么课',
    turnId: 'turn-unrelated',
    ice: { context }
  });
  expect(unrelated.content).toContain('今天有两节课');
  expect(JSON.stringify(requests[0]?.messages ?? [])).not.toContain('ice_resume_0');
  expect(JSON.stringify(requests[1]?.messages ?? [])).not.toContain('ice_resume_0');
  expect((await readIceResume(session.id))?.turnId).toBe('turn-old');

  const continued = await lib.sendChatMessageStream({
    sessionId: session.id,
    sourceMode: 'chat',
    content: '继续刚才的任务',
    turnId: 'turn-continue',
    ice: { context }
  });
  expect(continued.content).toContain('继续完成');
  const resumedRequest = JSON.stringify(requests.at(-1)?.messages ?? []);
  expect(resumedRequest).toContain('ice_resume_0');
  expect(resumedRequest).toContain('MATRIX-LINEAR');
  expect(await readIceResume(session.id)).toBeUndefined();
});

it('B-07: clearing one finished turn keeps other unfinished checkpoints in the same session', async () => {
  const step = (id: string) => ({
    id,
    name: 'library.read_article',
    title: '读取资料',
    status: 'done' as const,
    args: { articleId: id, offset: 0, limit: 100 },
    result: { ok: true as const, data: { content: id }, summary: `读取 ${id}` }
  });
  await saveIceResume({ sessionId: 'multi', turnId: 't1', task: '整理讲义', steps: [step('a')] });
  await saveIceResume({ sessionId: 'multi', turnId: 't2', task: '查一下课程表', steps: [step('b')] });
  expect(await readIceResume('multi')).toMatchObject({ turnId: 't2' });
  await clearIceResumeInTx('multi', 't2');
  expect(await readIceResume('multi')).toMatchObject({ turnId: 't1' });
});

it('does not falsely trigger write-claim failure when a resumed turn honestly summarizes prior completed writes', async () => {
  const space = await lib.createSpace({ name: '离散数学', category: 'math' });
  const spaceContext: lib.IcePageContext = {
    page: 'space',
    route: `#/spaces/${space.id}`,
    title: '离散数学',
    spaceId: space.id
  };
  const sessionA = await lib.createChatSession({ sourceMode: 'chat', spaceId: space.id });
  const sessionB = await lib.createChatSession({ sourceMode: 'chat', spaceId: space.id });
  const abort = new AbortController();
  let callsA = 0;
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    callsA++;
    if (callsA === 1) {
      return message('', [
        native('c1', 'courses__list', {}),
        native('c2', 'notes__create', { spaceId: space.id, title: '图论欧拉回路', markdown: '所有顶点度为偶数。' })
      ]);
    }
    abort.abort();
    const signal = init?.signal;
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  }));

  await expect(lib.sendChatMessageStream({
    sessionId: sessionA.id,
    sourceMode: 'chat',
    content: '帮我整理离散数学图论笔记',
    turnId: 'resume-write-a',
    ice: { context: spaceContext },
    signal: abort.signal
  })).rejects.toMatchObject({ code: 'aborted' });

  expect(await lib.listNotes({ spaceId: space.id })).toHaveLength(1);

  const reqB: Record<string, any>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    reqB.push(JSON.parse(String(init?.body ?? '{}')));
    return message('已接着刚才的进度继续，之前的图论笔记都已保存，没有重复写入。');
  }));

  const resumed = await lib.sendChatMessageStream({
    sessionId: sessionB.id,
    sourceMode: 'chat',
    content: '继续刚才的任务',
    turnId: 'resume-write-b',
    ice: { context: spaceContext }
  });
  expect(reqB).toHaveLength(1);
  expect(resumed.content).toContain('都已保存，没有重复写入');
  expect(resumed.content).not.toContain('本轮没有实际调用写入工具');
  expect(await lib.listNotes({ spaceId: space.id })).toHaveLength(1);
});
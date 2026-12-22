import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { createChatSession, listChatMessages } from './chat';
import { sendChatMessageStream } from './chat-store';
import { db } from './db';
import { importIceWorkspaceFile, readIceWorkspaceFile } from './index';

function sse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const delta of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

interface RequestBody {
  stream?: boolean;
  messages: Array<{ role: string; content: string }>;
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  localStorage.clear();
  setAiSettings({ baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test-file', model: 'gpt-3.5-turbo' });
  await db.open();
  await Promise.all([
    db.metadata.clear(),
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.inquiries.clear(),
    db.memories.clear(),
    db.timelineEvents.clear(),
    db.aiUsageLogs.clear()
  ]);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  localStorage.clear();
});

describe('Ice uploaded file attachments', () => {
  it('puts uploaded workspace text into the prompt, persists the file attachment and reports context usage', async () => {
    const upload = await importIceWorkspaceFile(new File(
      ['第 1 章 极限\n\nUNIQUE_FILE_CONTENT_42 定义：当 x 趋近于 a 时，f(x) 趋近于 L。'],
      '高数.md',
      { type: 'text/markdown' }
    ));
    expect(await readIceWorkspaceFile(upload.path)).toContain('UNIQUE_FILE_CONTENT_42');
    const session = await createChatSession({ sourceMode: 'chat' });
    const bodies: RequestBody[] = [];
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as RequestBody;
      bodies.push(body);
      return sse(['这是根据文件整理的重点。']);
    });
    const contextInfo: Array<{ promptTokens: number; contextWindow: number; model: string }> = [];
    const reply = await sendChatMessageStream({
      sessionId: session.id,
      content: '帮我总结这份文件',
      sourceMode: 'chat',
      attachments: [{ kind: 'file', mime: 'text/markdown', name: '高数.md', size: 120, workspacePath: upload.path }],
      onContextInfo: (info) => contextInfo.push(info)
    });
    expect(reply.content).toContain('重点');
    expect(bodies).toHaveLength(1);
    const userPrompt = bodies[0].messages.at(-1)?.content ?? '';
    expect(userPrompt).toContain('帮我总结这份文件');
    expect(userPrompt).toContain('[用户上传文件：高数.md（工作区路径：高数.md）');
    expect(userPrompt).toContain('UNIQUE_FILE_CONTENT_42');
    expect(contextInfo).toHaveLength(1);
    expect(contextInfo[0]).toMatchObject({ contextWindow: 16_385, model: 'gpt-3.5-turbo' });
    expect(contextInfo[0].promptTokens).toBeGreaterThan(0);
    expect(reply.turnMetrics?.contextWindow).toBe(16_385);
    expect(reply.turnMetrics?.contextTokens).toBeGreaterThan(0);

    const rows = await listChatMessages(session.id);
    const userRow = rows.find((row) => row.role === 'user');
    expect(userRow?.attachments).toEqual([
      expect.objectContaining({ kind: 'file', name: '高数.md', workspacePath: '高数.md', size: 120 })
    ]);
    expect(JSON.stringify(userRow?.attachments)).not.toContain('UNIQUE_FILE_CONTENT_42');
  });

  it('allows sending a file without extra text and falls back to a file prompt', async () => {
    const upload = await importIceWorkspaceFile(new File(['文件里的内容'], 'notes.txt', { type: 'text/plain' }));
    const session = await createChatSession({ sourceMode: 'chat' });
    const bodies: RequestBody[] = [];
    fetchMock.mockImplementation(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as RequestBody);
      return sse(['已阅读']);
    });
    const reply = await sendChatMessageStream({
      sessionId: session.id,
      content: '',
      sourceMode: 'chat',
      attachments: [{ kind: 'file', mime: 'text/plain', name: 'notes.txt', workspacePath: upload.path }]
    });
    expect(reply.content).toBe('已阅读');
    expect(bodies[0].messages.at(-1)?.content).toContain('请阅读并处理我上传的文件');
    const rows = await listChatMessages(session.id);
    expect(rows.find((row) => row.role === 'user')?.content).toBe('请阅读并处理我上传的文件');
  });
});
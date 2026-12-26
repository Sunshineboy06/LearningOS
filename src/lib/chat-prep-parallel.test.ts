import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import './study-fixture';
import { setAiSettings, streamComplete } from './ai';
import { createChatSession, sendChatMessageStream } from './chat-store';
import { db } from './db';
import { importIceWorkspaceFile } from './ice/workspace';
import { selectPromptMemories } from './memory';

vi.mock('./memory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./memory')>();
  return { ...actual, selectPromptMemories: vi.fn(actual.selectPromptMemories) };
});

vi.mock('./ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ai')>();
  return { ...actual, streamComplete: vi.fn() };
});

async function waitFor(check: () => boolean, timeout = 1500): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error('等待测试条件超时');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

beforeEach(() => {
  setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'default-model' });
  vi.mocked(streamComplete).mockReset().mockResolvedValue('已收到');
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('starts memory retrieval and uploaded-file reading in parallel before request assembly', async () => {
  const upload = await importIceWorkspaceFile(new File(['PARALLEL_FILE_CONTENT'], '并行.md', { type: 'text/markdown' }));
  const session = await createChatSession({ sourceMode: 'chat' });
  let memoryStarted = false;
  let releaseMemory!: () => void;
  const memoryGate = new Promise<void>((resolve) => { releaseMemory = resolve; });
  vi.mocked(selectPromptMemories).mockImplementation(async () => {
    memoryStarted = true;
    await memoryGate;
    return { text: '', memories: [] };
  });
  let workspaceReads = 0;
  let uploadPromptStarted = false;
  const originalGet = db.metadata.get.bind(db.metadata);
  vi.spyOn(db.metadata, 'get').mockImplementation(((key: string) => {
    if (typeof key === 'string' && key.startsWith('ice.workspace:')) {
      workspaceReads += 1;
      // The first read validates the attachment before the request; the second builds uploadedFilePrompt.
      if (workspaceReads >= 2) uploadPromptStarted = true;
    }
    return originalGet(key as never);
  }) as typeof db.metadata.get);
  const contextInfo = vi.fn();
  const running = sendChatMessageStream({
    sessionId: session.id,
    content: '请读附件并回答',
    sourceMode: 'chat',
    attachments: [{ kind: 'file', mime: 'text/markdown', name: '并行.md', workspacePath: upload.path }],
    onContextInfo: contextInfo
  });

  await waitFor(() => memoryStarted);
  await waitFor(() => uploadPromptStarted);
  expect(contextInfo).not.toHaveBeenCalled();

  releaseMemory();
  const reply = await running;
  expect(reply.content).toBe('已收到');
  expect(contextInfo).toHaveBeenCalledTimes(1);
});

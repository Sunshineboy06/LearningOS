import { afterEach, expect, it, vi } from 'vitest';
import { seedCourses } from '../study-fixture';
import { db } from '../db';
import { createExamPlan } from '../exam-plans';
import { studyBrowser as browser, StudyBrowserError } from './index';
import { save } from './save';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
afterEach(() => {
  browser.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const source = 'https://example.org/lecture';
const proposal = {
  handle: 'd',
  spaceId: 'A',
  name: 'file.txt',
  source: source + '.txt',
  kind: 'txt' as const,
  size: 4
};
const file = new File(['text'], proposal.name);
const page = {
  pageId: 'p',
  source,
  title: 'Math',
  domain: 'example.org',
  canBack: false,
  canForward: false,
  links: [
    { handle: 'l', kind: 'page', label: 'lecture' },
    { handle: 'f', kind: 'txt', label: 'text' }
  ],
  paragraphs: [{ handle: 'q', text: 'definition PRIVATE' }]
};
async function session() {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  invoke.mockReset().mockImplementation(async (_, { request }) =>
    JSON.stringify({
      result: ({ start: page, propose: proposal, download: btoa('text') } as Record<string, unknown>)[
        request.op
      ]
    })
  );
  return browser.start(source, 'task');
}

it('degrades without loading any site in a normal browser', async () => {
  expect((await browser.capability()).available).toBe(false);
  await expect(browser.start(source, 'task')).rejects.toMatchObject({ code: 'unsupported' });
});
it('isolates snapshots, task identity and selection boundaries; lookup stays local', async () => {
  const p = await session();
  p.paragraphs[0].text = 'edited';
  expect(browser.current('other')).toBeNull();
  expect(browser.find('p', 'DEFINITION')).toEqual(['q']);
  expect(browser.select('p', 'q', 0, 10)).toEqual({ source, handle: 'q', text: 'definition' });
  expect(() => browser.select('p', 'q', -1)).toThrow();
  expect(() => browser.find('stale', 'x')).toThrow();
  await expect(browser.navigate('p', { kind: 'open', handle: 'f' })).rejects.toMatchObject({
    code: 'denied'
  });
  await expect(browser.navigate('p', { kind: 'open', handle: source })).rejects.toMatchObject({
    code: 'denied'
  });
  expect(invoke).toHaveBeenCalledTimes(2);
});
it('discards a late response and refuses duplicate operations', async () => {
  await session();
  let release!: (value: string) => void;
  invoke.mockImplementationOnce(
    () =>
      new Promise<string>((r) => {
        release = r;
      })
  );
  const ctrl = new AbortController();
  const late = browser.navigate('p', { kind: 'open', handle: 'l' }, ctrl.signal);
  await vi.waitFor(() => expect(release).toBeDefined());
  await expect(browser.navigate('p', { kind: 'open', handle: 'l' })).rejects.toMatchObject({ code: 'busy' });
  ctrl.abort();
  release(JSON.stringify({ result: page }));
  await expect(late).rejects.toMatchObject({ code: 'cancelled' });
  expect(browser.current('task')).toBeNull();
});
it('expires all grants including pending downloads', async () => {
  vi.useFakeTimers();
  await session();
  await browser.propose('p', 'f', { spaceId: 'A' });
  vi.advanceTimersByTime(240001);
  expect(browser.current('task')).toBeNull();
  await expect(browser.download('d')).rejects.toMatchObject({ code: 'expired' });
});
it('reject and pre-download import cannot persist data', async () => {
  await session();
  const pending = await browser.propose('p', 'f', { spaceId: 'A' });
  await expect(browser.importDownloaded(pending.handle)).rejects.toMatchObject({ code: 'denied' });
  browser.reject(pending.handle);
  await expect(browser.download(pending.handle)).rejects.toMatchObject({ code: 'expired' });
  expect(await db.articles.count()).toBe(0);
});
it('binds the original target and returns the same receipt on retry', async () => {
  await seedCourses('A', 'B');
  await session();
  const pending = await browser.propose('p', 'f', { spaceId: 'A' });
  pending.spaceId = 'B';
  expect((await browser.download('d')).status).toBe('downloaded');
  expect(await db.articles.count()).toBe(0);
  const receipt = await browser.importDownloaded('d');
  expect(await browser.importDownloaded('d')).toEqual(receipt);
  expect(await db.articleSummaries.toArray()).toMatchObject([{ spaceId: 'A', source: proposal.source }]);
});
it('rolls back cancellation even after writing the article, timeline and exam association', async () => {
  await seedCourses('A');
  const plan = await createExamPlan({ title: 'Test', spaceIds: ['A'], date: '2030-01-01' });
  const count = await db.timelineEvents.count();
  let calls = 0;
  await expect(
    save(file, { ...proposal, planId: plan.id }, () => {
      if (++calls === 4) throw new StudyBrowserError('cancelled');
    })
  ).rejects.toMatchObject({ code: 'cancelled' });
  expect(await db.timelineEvents.count()).toBe(count);
  expect(await db.articles.count()).toBe(0);
  expect((await db.examPlans.get(plan.id))?.referenceArticleIds).toEqual([]);
});
it('rejects deleted courses and exams outside the chosen scope', async () => {
  await seedCourses('A', 'B');
  const plan = await createExamPlan({ title: 'Test', spaceIds: ['B'], date: '2030-01-01' });
  await expect(save(file, { ...proposal, planId: plan.id }, () => {})).rejects.toMatchObject({
    code: 'target'
  });
  await db.spaces.update('A', { deletedAt: 1 });
  await expect(save(file, proposal, () => {})).rejects.toMatchObject({ code: 'target' });
  expect(await db.articleSummaries.count()).toBe(0);
});
it('deduplicates concurrent imports per course, not across courses', async () => {
  await seedCourses('A', 'B');
  const results = await Promise.all(
    ['A', 'B', 'A'].map((spaceId) => save(file, { ...proposal, spaceId }, () => {}))
  );
  expect(results[0].articleId).toBe(results[2].articleId);
  expect(results[0].articleId).not.toBe(results[1].articleId);
  expect(await db.articles.count()).toBe(2);
});

it('runs the Agent browser bridge without leaking text and gates a cited note on user intent', async () => {
  const { executeValidatedTool } = await import('../agent/tools');
  const { validateToolArgs } = await import('../agent/policy');
  const { createChatSession } = await import('../chat-store');
  const { getEnglishCoachSession } = await import('../english-coach');
  await seedCourses('A');
  const chat = await createChatSession({ spaceId: 'A', sourceMode: 'chat' });
  await session();
  const run = (rawUserContent: string, tool: 'web_browse' | 'save_note' | 'handoff_english_coach', args: object) => {
    const ctx = {
      session: chat,
      browserTaskId: 'task',
      spaceId: 'A',
      courseMap: new Map(),
      rawUserContent,
      userContent: rawUserContent,
      turnKey: 'fixture-turn',
      userMessageId: 'fixture'
    } as import('../agent/tools').StudyToolHostContext;
    return executeValidatedTool(ctx, validateToolArgs(tool, args));
  };
  const args = { target: 'web_excerpt', pageId: 'p', webHandle: 'q' };
  const confirm = '请把这段网页摘录保存为笔记。';
  const handoff = '把这段英文交给英语 Coach 精读。';
  // Nothing may be saved before the user has actually seen a local preview.
  await expect(run(confirm, 'save_note', args)).rejects.toThrow(/预览/);
  expect(await db.knowledgeNotes.count()).toBe(0);
  const ask = '请在当前网页查找定义，预览摘录。';
  const lookup = await run(ask, 'web_browse', { action: 'find', pageId: 'p', query: 'definition' });
  expect(JSON.parse(lookup.modelSummary).matchedHandles).toEqual(['q']);
  expect(lookup.modelSummary).not.toContain('PRIVATE');
  const preview = await run(ask, 'web_browse', { action: 'select', pageId: 'p', handle: 'q' });
  expect(preview.result).toMatchObject({ kind: 'web_excerpt', text: 'definition PRIVATE' });
  expect(preview.modelSummary).not.toContain('PRIVATE');
  await expect(
    run('打开网页链接', 'web_browse', { action: 'navigate', pageId: 'p', navKind: 'open', handle: 'f' })
  ).rejects.toThrow();
  // The model cannot replace the excerpt text, widen/narrow its range, or smuggle text under its citation.
  await expect(run(confirm, 'save_note', { ...args, content: 'FORGED NOTE BODY' })).rejects.toThrow(/原文/);
  await expect(run(confirm, 'save_note', { ...args, start: 0, end: 5 })).rejects.toThrow(/不一致/);
  await expect(
    run(handoff, 'handoff_english_coach', { source: 'web_excerpt', pageId: 'p', webHandle: 'q', text: 'FORGED COACH TEXT' })
  ).rejects.toThrow(/原文/);
  expect(await db.knowledgeNotes.count()).toBe(0);
  expect(await db.englishCoachSessions.count()).toBe(0);
  await expect(run('不要保存笔记。', 'save_note', args)).rejects.toThrow();
  expect(await db.knowledgeNotes.count()).toBe(0);
  await run(confirm, 'save_note', args);
  await run(confirm, 'save_note', args);
  const notes = await db.knowledgeNotes.toArray();
  expect(notes).toHaveLength(1);
  expect(notes[0].spaceId).toBe('A');
  expect(notes[0].markdown).toContain(source);
  expect(notes[0].markdown).toContain('definition PRIVATE');
  expect(notes[0].markdown).not.toContain('FORGED');
  // A confirmed excerpt can be handed to the Coach only as the original previewed text.
  const handed = await run(handoff, 'handoff_english_coach', {
    source: 'web_excerpt',
    pageId: 'p',
    webHandle: 'q'
  });
  expect(handed.result).toMatchObject({ kind: 'coach_handoff' });
  const coachId = (handed.result as { sessionId: string }).sessionId;
  const detail = await getEnglishCoachSession(coachId);
  const materialText = detail?.materials
    .map((m) => m.blocks.map((block) => block.text).join(' '))
    .join('\n');
  expect(materialText).toContain('definition PRIVATE');
  expect(materialText).not.toContain('FORGED');
  browser.stop();
  await expect(run(confirm, 'save_note', args)).rejects.toThrow();
});

it('keeps the download for retry after a failed transaction without exposing database errors', async () => {
  await seedCourses('A');
  await session();
  await browser.propose('p', 'f', { spaceId: 'A' });
  await browser.download('d');
  const write = vi.spyOn(db.articleSummaries, 'add').mockRejectedValueOnce(new Error('PRIVATE'));
  await expect(browser.importDownloaded('d')).rejects.toMatchObject({ code: 'storage' });
  write.mockRestore();
  expect(await db.articles.count()).toBe(0);
  expect((await browser.importDownloaded('d')).status).toBe('imported');
  expect(await db.articles.count()).toBe(1);
  expect(invoke.mock.calls.filter(([, args]) => args.request.op === 'download')).toHaveLength(1);
});

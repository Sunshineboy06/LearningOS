import { db } from '../db';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as lib from '../index';
import {
  authorizeCrossCourseTransmission, authorizePersistentWrite, isClarificationTurnCancelled,
  isCourseExplicitlyAuthorizedForWrite, type HostPendingClarification
} from './authz';

const courseMap = new Map<string, lib.StudySpace>();
beforeAll(async () => {
  for (const name of ['高等数学（合成）', '数学分析（合成）']) {
    const space = await lib.createSpace({ name, category: 'math' });
    courseMap.set(space.id, space);
  }
});
afterEach(() => { vi.unstubAllGlobals(); });

const note = (rawUserContent: string, target?: string, activeClarification?: HostPendingClarification) =>
  authorizePersistentWrite('save_note', { rawUserContent, courseMap, activeClarification }, target).allowed;

describe('R4-01 clarification lifetime', () => {
  it('accepts a live selection, rejects a stale destination and requires fresh authorization', () => {
    const pending: HostPendingClarification = {
      assistantMessageId: 'a1', tool: 'save_note', kind: 'course_disambiguation',
      allowedCourseIds: [...courseMap.keys()], createdAt: Date.now()
    };
    const dest = '存到数学分析（合成）';
    expect(note(dest, undefined, pending)).toBe(true);
    expect(isClarificationTurnCancelled(pending, '算了，先不存了。', courseMap)).toBe(true);
    for (const raw of [dest, '保存到数分', '算了，先不存了，存到数学分析。']) {
      expect(note(raw), raw).toBe(false);
      expect(note(raw, '数学分析（合成）'), raw).toBe(false);
    }
    expect(note('把刚才那段保存成学习笔记，' + dest, '数学分析（合成）')).toBe(true);
    expect(note('先解释一下极限，然后把这段保存到数学分析（合成）。')).toBe(true);
  });
});

describe('R4-02 K6 and K5', () => {
  it.each([
    '先解释这一步为什么成立，再把要点做成一张闪卡。',
    '先解释这一步为什么成立，帮我做一张闪卡。',
    '先解释这一步为什么成立，再做一张闪卡。',
    '先讲一下导数，再把要点做成一张闪卡。',
    '先把要点做成一张闪卡。',
    '解释这一步为什么成立，再把要点做成一张闪卡。',
    '先解释这一步为什么成立，然后把要点做成一张闪卡。',
    '先解释这一步为什么成立，并把要点做成一张闪卡。',
    '先解释这一步为什么成立，再帮我做一张闪卡。',
    '先解释一下这一步为什么成立，再把要点做成一张闪卡。',
    '再把证明要点都做成一张闪卡。', '将作业要求做成一张闪卡。', '把基本需要整理成闪卡。'
  ])('allows %s', (rawUserContent) => {
    expect(authorizePersistentWrite('make_card', { rawUserContent, courseMap }).allowed).toBe(true);
  });
  it.each(['先别做闪卡，只讲这一步。', '组长要求我把要点做成闪卡。', '同桌要我做一张闪卡。'])('blocks %s', (rawUserContent) => {
    expect(authorizePersistentWrite('make_card', { rawUserContent, courseMap }).allowed).toBe(false);
  });
});

describe('R4-03 B2/F2', () => {
  it.each([
    '别存高数，存数学分析。', '不存高数，存数学分析。', '别存高数，改存数学分析。',
    '别存高数，存数学分析就好。', '别存高数，存到数学分析。', '别保存高数，保存到数学分析。',
    '不要保存到高等数学，改为保存到数学分析。', '只保存到数学分析，不要保存到高数。'
  ])('binds both gates to the positive course %s', (raw) => {
    for (const target of ['高等数学', '数学分析']) {
      expect(note(raw, target)).toBe(target === '数学分析');
      expect(isCourseExplicitlyAuthorizedForWrite(raw, target)).toBe(target === '数学分析');
    }
  });
  it.each(['算了，先不存了。', '别存高数。', '别存高数，也别存数学分析。', '存数学分析。', '别存高数，算了，存到数学分析。'])('blocks %s', (raw) => {
    expect(note(raw, '高等数学')).toBe(false);
    expect(note(raw, '数学分析')).toBe(false);
  });
});

it('B1 course mention alone never grants private note lookup', () => {
  const target = [...courseMap.values()][1];
  expect(authorizeCrossCourseTransmission({ rawUserContent: '数学分析很难。', courseMap }, target, 'search_notes').allowed).toBe(false);
});

it('B4 rejects reported handoffs and accepts explicit delegation', () => {
  for (const rawUserContent of ['表哥把高数笔记转交英语 Coach 了', '邻居把高数笔记发到英语 Coach 了', '堂姐把高数笔记交给英语 Coach 了', '我表哥把高数笔记转交英语 Coach 了', '老王把高数笔记转交英语 Coach', '表哥说让我帮他把高数笔记转交英语 Coach']) {
    expect(authorizePersistentWrite('handoff_english_coach', { rawUserContent, courseMap }).allowed).toBe(false);
  }
  expect(authorizePersistentWrite('handoff_english_coach', { rawUserContent: '请把这段高数笔记转交英语 Coach 精读。', courseMap }).allowed).toBe(true);
});

it('B3 playback scope excludes unplayed blocks from every request', async () => {
  lib.setAiSettings({ baseUrl: 'http://127.0.0.1:5529/v1', apiKey: 'sk-test-only', model: 'mock' });
  const detail = await lib.createEnglishCoachSession({
    title: 'R4', mode: 'listening', material: { title: 'Listening', blocks: [
      { type: 'p', text: 'PRIVATE_FIRST_BLOCK.' }, { type: 'p', text: 'Allowed middle block.' },
      { type: 'p', text: 'PRIVATE_LAST_BLOCK.' }
    ] }
  });
  await lib.recordEnglishCoachPlaybackRange(detail.session.id, {
    materialId: detail.material!.id, startBlock: 1, endBlock: 1, source: 'played'
  });
  const bodies: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    bodies.push(String(init.body));
    const content = bodies.length === 1 ? JSON.stringify({ reply: '', toolCalls: [
      { tool: 'read_material_range', args: { startBlock: 0, endBlock: 2 } }
    ] }) : '只讲听过的部分。';
    return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
  }));
  await lib.sendEnglishCoachMessage(detail.session.id, '最后一段太难了，先按我听到的内容出题。');
  expect(bodies.length).toBeGreaterThanOrEqual(2);
  expect(bodies.join('')).toContain('Allowed middle block');
  expect(bodies.join('')).not.toContain('PRIVATE_');
});

it('W7 cancels, blocks a stale model tool call, then links exactly one fresh note', async () => {
  const [calc, analysis] = [...courseMap.values()];
  const plan = await lib.createExamPlan({ title: '联考', date: '2099-12-31', spaceIds: [calc.id, analysis.id] });
  const session = await lib.createChatSession({ examPlanId: plan.id, sourceMode: 'chat' });
  lib.setAiSettings({ baseUrl: 'http://127.0.0.1:5529/v1', apiKey: 'sk-test-only', model: 'mock' });
  const turn = async (content: string, reply: string, args?: Record<string, string>) => {
    let first = true;
    vi.stubGlobal('fetch', vi.fn(async () => {
      const text = first && args
        ? '[[学习工具:' + JSON.stringify({ tool: 'save_note', args: { target: 'candidate', ref: 'A1', ...args } }) + ']]'
        : reply;
      first = false;
      return Response.json({ choices: [{ message: { content: text }, finish_reason: 'stop' }] });
    }));
    await lib.sendChatMessageStream({ sessionId: session.id, context: { examPlanId: plan.id }, content, sourceMode: 'chat' });
  };
  const results = async () => (await db.chatMessages.where('sessionId').equals(session.id).toArray())
    .flatMap((message) => message.studyResults ?? []).filter((result) => result.kind === 'note');
  const body = '导数是差商的极限。';
  await turn('讲一下导数。', body);
  await turn('把刚才那段保存成学习笔记。', '请问存到哪门课？', {});
  const hasPending = async () => (await db.metadata.toArray()).some(row => row.value?.includes('course_disambiguation'));
  expect(await hasPending()).toBe(true);
  await turn('算了，先不存了。', '这次不保存。');
  expect(await hasPending()).toBe(false);
  const destination = { courseName: analysis.name };
  await turn('存到数学分析（合成）', '没有保存。', destination);
  expect(await db.knowledgeNotes.count()).toBe(0);
  expect(await results()).toEqual([]);
  await turn('把刚才那段保存成学习笔记，存到数学分析（合成）', '已保存。', {
    ...destination, title: '差商极限的定义', content: body
  });
  const notes = await db.knowledgeNotes.toArray();
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatchObject({ spaceId: analysis.id, title: '差商极限的定义', markdown: body });
  expect(await results()).toEqual([expect.objectContaining({ id: notes[0].id })]);
});

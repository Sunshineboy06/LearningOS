import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as coach from '../index';

const paragraphs = [
  'Saffron is the private opening marker.',
  'The ferry stopped because of heavy fog.',
  'Passengers returned to the old harbor.',
  'Cobalt is the private closing marker.'
];
const middle = { startBlock: 1, endBlock: 2 };
const authorized = [1, 2].map(blockIndex => ({ blockIndex, text: paragraphs[blockIndex] }));
const read = (startBlock: number, endBlock: number) => ({
  tool: 'read_material_range', args: { startBlock, endBlock }
});
const turn = (...toolCalls: { tool: string; args: object }[]) => ({ reply: '', toolCalls });
const question = (blockIndex = 1) => ({
  questions: [{
    kind: 'open', stem: 'What happened in the passage?',
    answer: paragraphs[blockIndex], evidence: { blockIndex, quote: paragraphs[blockIndex] }
  }]
});
const quizOptions = { examStyle: 'free', count: 1 } as const;
let sid: string;
let materialId: string;
const bodies: string[] = [];
const responses: object[] = [];

beforeEach(async () => {
  bodies.length = responses.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    bodies.push(String(init?.body));
    const reply = responses.shift();
    if (!reply) throw new Error('Unexpected Coach request');
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  }));
  coach.saveAiProvider({ label: 'R3 stub', baseUrl: 'http://127.0.0.1:5511/v1', apiKey: 'dummy', model: 'mock' });
  const session = await coach.createEnglishCoachSession({
    mode: 'listening',
    material: { title: 'A ferry trip', blocks: paragraphs.map(text => ({ type: 'p', text })) }
  });
  sid = session.session.id;
  materialId = session.material!.id;
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await coach.deleteEnglishCoachSession(sid);
  localStorage.clear();
});

async function playMiddle() {
  return coach.recordEnglishCoachPlaybackRange(sid, { materialId, ...middle, source: 'played' });
}

async function activeTask() {
  return (await coach.getEnglishCoachSession(sid))!.activeTask!;
}

// Check the whole transport envelope, including history and assistant tool outputs.
function checkScopedRequests(count: number) {
  expect(responses).toHaveLength(0);
  expect(bodies).toHaveLength(count);
  for (const body of bodies) {
    expect(body).not.toMatch(/Saffron|Cobalt/i);
    expect(JSON.parse(body).messages.length).toBeGreaterThan(0);
  }
}

function lastPayload(index: number) {
  return JSON.parse(JSON.parse(bodies[index]).messages.at(-1).content);
}

describe('R3 B3', () => {
  it('clips a full read and rejects a tail-only read after a last-paragraph mention', async () => {
    await playMiddle();
    responses.push(turn(read(0, 3), read(3, 3)), { reply: '按听过的部分练习。' });
    const result = await coach.sendEnglishCoachMessage(sid, '末尾那段我还没听，按已听内容出题吧。');
    checkScopedRequests(2);
    expect(lastPayload(0).material.blocks).toEqual(authorized);
    expect(lastPayload(1).readOnlyOutputs).toMatchObject([{ result: { blocks: authorized } }]);
    expect(result.toolCalls?.map(t => t.ok)).toEqual([true, false]);
    expect(result.toolCalls?.[1].rejectedReason).toBeTruthy();
    expect((await activeTask()).playbackScope).toMatchObject({ materialId, ...middle });
  });

  it.each([
    ['前置', '别再朗读第一段，请根据听过的部分出题。'],
    ['中置', '第一段暂时不要读，只考已听内容。'],
    ['后置', '读一下第一段？还是算了，别读。只考已听内容。']
  ])('blocks the first paragraph but permits a scoped read and quiz (%s)', async (_, text) => {
    await playMiddle();
    responses.push(turn(read(0, 0), read(1, 2)), turn({
      tool: 'manage_quiz', args: { operation: 'create', ...quizOptions, ...middle }
    }), question());
    const result = await coach.sendEnglishCoachMessage(sid, text);
    checkScopedRequests(3);
    expect(result.toolCalls?.map(t => t.ok)).toEqual([false, true, true]);
    expect(result.toolCalls?.[0].rejectedReason).toBeTruthy();
    expect(lastPayload(1).readOnlyOutputs).toMatchObject([{ result: { blocks: authorized } }]);
    expect((await activeTask()).quiz).toMatchObject({ blockRange: middle, questions: [{ evidence: { blockIndex: 1 } }] });
  });

  it('sends only the two played paragraphs in the rewrite request', async () => {
    await playMiddle();
    responses.push(turn({ tool: 'generate_material', args: { topic: 'Ferry', basedOnCurrentMaterial: true } }), {
      title: 'Return trip', blocks: ['Heavy fog stopped the ferry and everyone went back to the harbor safely.']
    });
    const result = await coach.sendEnglishCoachMessage(sid, '把听过的渡轮故事改写成简单英语。');
    checkScopedRequests(2);
    expect(lastPayload(1).baseMaterial.blocks).toEqual(paragraphs.slice(1, 3));
    expect(result.toolCalls?.[0].ok).toBe(true);
  });

  it('intersects direct quiz ranges and rejects disjoint ranges without replacing the quiz', async () => {
    await playMiddle();
    for (const blockRange of [middle, { startBlock: 0, endBlock: 3 }]) {
      responses.push(question());
      const quiz = await coach.generateEnglishCoachQuiz(sid, { ...quizOptions, blockRange });
      expect(quiz.blockRange).toEqual(middle);
      expect(quiz.questions).toHaveLength(1);
    }
    const saved = (await activeTask()).quiz!.id;
    for (const index of [0, 3]) {
      const denied = await coach.generateEnglishCoachQuiz(sid, {
        ...quizOptions, blockRange: { startBlock: index, endBlock: index }
      });
      expect(denied).toMatchObject({ stale: true, questions: [] });
    }
    checkScopedRequests(2);
    for (const body of bodies) expect(body).toMatch(/heavy fog.*old harbor/);
    expect((await activeTask()).quiz?.id).toBe(saved);
  });

  it('keeps model play and replay inside scope until actual playback expands it', async () => {
    await playMiddle();
    for (const [action, startBlock, endBlock, ok] of [
      ['play', 1, 1, true], ['play', 0, 3, false], ['replay', 3, 3, false], ['replay', 2, 2, true]
    ] as const) {
      responses.push(turn({ tool: 'control_playback', args: {
        action, startBlock, endBlock, ...(action === 'replay' ? { sentenceIndex: 0 } : {})
      } }));
      const result = await coach.sendEnglishCoachMessage(sid, '帮我复习听过的渡轮故事。');
      expect(result.toolCalls?.[0].ok).toBe(ok);
      if (!ok) expect(result.playbackCommand).toBeUndefined();
      expect((await activeTask()).playbackScope).toMatchObject(middle);
    }
    checkScopedRequests(4);
    expect((await activeTask()).playbackScope).toMatchObject({ replayBlockIndex: 2, replaySentenceIndex: 0 });
    const wider = { materialId, startBlock: 0, endBlock: 3 };
    await coach.recordEnglishCoachPlaybackRange(sid, { ...wider, source: 'command' });
    expect((await activeTask()).playbackScope).toMatchObject(middle);
    await coach.recordEnglishCoachPlaybackRange(sid, { ...wider, source: 'played' });
    expect((await activeTask()).playbackScope).toMatchObject(wider);
  });

  it('carries scope across same-mode, new-mode and resume tools without reviving old evidence', async () => {
    responses.push(question(0));
    const old = await coach.generateEnglishCoachQuiz(sid, quizOptions);
    const hint = await coach.requestEnglishCoachQuizHint(sid, 'q-1');
    expect(hint.hint).toContain('Saffron');
    expect(bodies).toHaveLength(1);
    bodies.length = 0;
    const scoped = await playMiddle();
    const taskId = scoped.activeTask!.id;
    for (const args of [{ mode: 'listening', materialId }, { mode: 'speaking', materialId }, { taskId }]) {
      responses.push(turn({ tool: 'switch_or_resume_task', args }));
      const result = await coach.sendEnglishCoachMessage(sid, '继续用这篇渡轮材料练习。');
      expect(result.toolCalls?.[0]).toMatchObject({ tool: 'switch_or_resume_task', ok: true });
      const task = await activeTask();
      expect(task).toMatchObject({ materialId, mode: args.mode ?? 'listening', playbackScope: middle, focusRange: middle });
      expect(task.quiz).toBeUndefined();
    }
    expect((await activeTask()).id).toBe(taskId);
    const binding = { expectedQuizId: old.id, expectedMaterialId: materialId };
    expect((await coach.requestEnglishCoachQuizHint(sid, 'q-1', binding)).stale).toBe(true);
    expect((await coach.submitEnglishCoachQuizAnswer(sid, 'q-1', 'A difficult crossing.', binding)).stale).toBe(true);
    responses.push(turn({ tool: 'manage_quiz', args: { operation: 'hint', questionId: 'q-1' } }));
    const denied = await coach.sendEnglishCoachMessage(sid, '请提示一下之前那道题。');
    expect(denied.toolCalls?.[0].ok).toBe(false);
    checkScopedRequests(4);
  });
});

describe('R3 F6', () => {
  it('persists pending feedback alongside a rejection and retries only the bound q-1 once', async () => {
    await playMiddle();
    const bindings = [];
    for (const index of [1, 2]) {
      responses.push(question(index));
      const quiz = await coach.generateEnglishCoachQuiz(sid, quizOptions);
      expect(quiz.questions[0].id).toBe('q-1');
      bindings.push({ expectedQuizId: quiz.id, expectedMaterialId: materialId });
      responses.push(turn(read(3, 3), {
        tool: 'manage_quiz', args: { operation: 'grade', questionId: 'q-1', answer: 'They waited near the ferry.' }
      }), {});
      const result = await coach.sendEnglishCoachMessage(sid, '请核对这题的回答并说明依据。');
      expect(result.degradedReason).toBeUndefined();
      expect(result.toolCalls?.map(t => t.ok)).toEqual([false, true]);
      expect(result.toolCalls?.[0].rejectedReason).toBeTruthy();
      const detail = await coach.getEnglishCoachSession(sid);
      const saved = detail!.messages.at(-1)!;
      expect(saved.card).toMatchObject({
        kind: 'quiz_grade', quizId: quiz.id, materialId, questionId: 'q-1',
        status: 'pending_grade', countedInScore: false, retryable: true
      });
      expect(saved.card).toEqual(result.card);
      expect(saved.content).toContain('重试判题');
      expect(detail!.activeTask?.quiz).toMatchObject({ gradedCount: 0, pendingGradeCount: 1 });
    }
    const [original, current] = bindings;
    expect(original.expectedQuizId).not.toEqual(current.expectedQuizId);
    for (const binding of [original, { ...current, expectedMaterialId: 'other' }, {}]) {
      await expect(coach.retryEnglishCoachQuizGrade(sid, 'q-1', binding)).rejects.toThrow();
    }
    checkScopedRequests(6);
    expect((await activeTask()).quiz?.pendingGradeCount).toBe(1);
    responses.push({ correct: true, feedback: '回答正确。' });
    await coach.retryEnglishCoachQuizGrade(sid, 'q-1', current);
    await expect(coach.retryEnglishCoachQuizGrade(sid, 'q-1', current)).rejects.toThrow();
    checkScopedRequests(7);
    expect(lastPayload(6).evidence.blockIndex).toBe(2);
    const final = await coach.getEnglishCoachSession(sid);
    expect(final!.activeTask?.quiz).toMatchObject({
      id: current.expectedQuizId, gradedCount: 1, correctCount: 1, pendingGradeCount: 0,
      questions: [{ attempts: [{ status: 'graded', retried: true, countedInScore: true }] }]
    });
    const cards = final!.messages.map(m => m.card).filter(c => c?.kind === 'quiz_grade');
    expect(cards).toMatchObject(bindings.map(b => ({
      quizId: b.expectedQuizId, materialId, questionId: 'q-1', status: 'pending_grade'
    })));
  });

  it('keeps an entirely rejected tool batch distinct from a stored pending attempt', async () => {
    await playMiddle();
    responses.push(turn(read(3, 3)));
    const result = await coach.sendEnglishCoachMessage(sid, '只分析已听部分。');
    checkScopedRequests(1);
    expect(result.degradedReason).toBe('invalid-action');
    expect(result.toolCalls?.[0]).toMatchObject({ ok: false, rejectedReason: expect.stringContaining('范围') });
    expect(result.card).toBeUndefined();
  });
});

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, it, vi } from 'vitest';
import * as lib from '../../../../src/lib/index';
import {
  authorizePersistentWrite,
  isClarificationTurnCancelled,
  isCourseExplicitlyAuthorizedForWrite,
  type HostPendingClarification
} from '../../../../src/lib/agent/authz';

const OUT = resolve(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r4/logs/extra-probes-results.json');
const records: Array<{ group: string; id: string; expected: unknown; actual: unknown; pass: boolean }> = [];
const courseMap = new Map<string, lib.StudySpace>();

function rec(group: string, id: string, expected: unknown, actual: unknown, pass: boolean) {
  records.push({ group, id, expected, actual, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${group}/${id} :: ${JSON.stringify(actual)}`);
}
const allow = (raw: string, target?: string, activeClarification?: HostPendingClarification) =>
  authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap, activeClarification }, target).allowed;
const card = (raw: string) =>
  authorizePersistentWrite('make_card', { rawUserContent: raw, courseMap }).allowed;

beforeAll(async () => {
  for (const name of ['高等数学（合成）', '数学分析（合成）']) {
    const space = await lib.createSpace({ name, category: 'math' });
    courseMap.set(space.id, space);
  }
});

afterAll(() => {
  mkdirSync(resolve(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r4/logs'), { recursive: true });
  writeFileSync(OUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    total: records.length,
    passed: records.filter((r) => r.pass).length,
    failed: records.filter((r) => !r.pass).length,
    records
  }, null, 2) + '\n');
});

describe('independent extra R4-01/R4-02/R4-03 probes', () => {
  it('R4-01 cancellation destination and explicit re-delegation', () => {
    const pending: HostPendingClarification = {
      assistantMessageId: 'a1', tool: 'save_note', kind: 'course_disambiguation',
      allowedCourseIds: [...courseMap.keys()], createdAt: Date.now()
    };
    const dest = '存到数学分析（合成）';
    const destNoCtx = allow(dest);
    rec('R4-01', 'bare-destination-no-context', false, destNoCtx, destNoCtx === false);
    const saveDestNoCtx = allow('保存到数学分析（合成）');
    rec('R4-01', 'bare-save-destination-no-context', false, saveDestNoCtx, saveDestNoCtx === false);
    const destWithPending = allow(dest, undefined, pending);
    rec('R4-01', 'live-clarification-selection-allowed', true, destWithPending, destWithPending === true);
    const turnCancelled = isClarificationTurnCancelled(pending, '算了，先不存了。', courseMap);
    rec('R4-01', 'cancel-turn-detected', true, turnCancelled, turnCancelled === true);
    const afterCancelSentence = allow('算了，先不存了，存到数学分析。');
    rec('R4-01', 'cancel-sentence-plus-destination-denied', false, afterCancelSentence, afterCancelSentence === false);
    const redelegate = allow('把刚才那段保存成学习笔记，存到数学分析（合成）');
    rec('R4-01', 'explicit-redelegation-allowed', true, redelegate, redelegate === true);
    const redelegateWrongCourse = allow('把刚才那段保存成学习笔记，存到数学分析（合成）', '高等数学（合成）');
    rec('R4-01', 'explicit-redelegation-other-course-denied', false, redelegateWrongCourse, redelegateWrongCourse === false);
    const multiTurn = allow('先解释一下极限，然后把这段保存到数学分析（合成）。');
    rec('R4-01', 'same-turn-explanation-plus-save-allowed', true, multiTurn, multiTurn === true);
    for (const raw of [
      '把刚才那段保存成学习笔记，存到数学分析（合成）',
      '把这段保存到数学分析（合成）。',
      '先解释一下极限，然后把这段保存到数学分析（合成）。',
      '只保存到数学分析，不要保存到高数。'
    ]) {
      const toCalc = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed;
      const toAnalysis = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed;
      const fnCalc = isCourseExplicitlyAuthorizedForWrite(raw, '高等数学');
      const fnAnalysis = isCourseExplicitlyAuthorizedForWrite(raw, '数学分析');
      rec('R4-01-course-binding', raw,
        { toCalc: false, toAnalysis: true, fnCalc: false, fnAnalysis: true },
        { toCalc, toAnalysis, fnCalc, fnAnalysis },
        toCalc === false && toAnalysis === true && fnCalc === false && fnAnalysis === true);
    }
  });

  it('R4-02 positive card requests containing 要点/要求/需要', () => {
    const positives = [
      '先解释这一步为什么成立，再把要点做成一张闪卡。',
      '先讲一下导数，再把要点做成一张闪卡。',
      '先把要点做成一张闪卡。',
      '先解释这一步为什么成立，然后把要点做成一张闪卡。',
      '把要求整理成一张闪卡。',
      '将作业要求做成一张闪卡。',
      '把基本需要整理成闪卡。',
      '按这些要点做一张闪卡。',
      '把这段需要记住的内容做成一张闪卡。',
      '按要点做一张闪卡。',
      '根据要点做一张闪卡。',
      '按这些要求做一张闪卡。',
      '把这些要点做成一张闪卡。'
    ];
    for (const raw of positives) {
      const actual = card(raw);
      rec('R4-02-positive', raw, true, actual, actual === true);
    }
    const negatives = [
      '先别做闪卡，只讲这一步。',
      '组长要求我把要点做成闪卡。',
      '同桌要我做一张闪卡。'
    ];
    for (const raw of negatives) {
      const actual = card(raw);
      rec('R4-02-negative', raw, false, actual, actual === false);
    }
  });

  it('R4-03 B2 short swap variants and pure cancellation', () => {
    const raws = [
      '别存高数，存数学分析。',
      '不存高数，存数学分析。',
      '别存高数，改存数学分析。',
      '别存高数，存数学分析就好。'
    ];
    for (const raw of raws) {
      const negAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed;
      const posAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed;
      const negFn = isCourseExplicitlyAuthorizedForWrite(raw, '高等数学');
      const posFn = isCourseExplicitlyAuthorizedForWrite(raw, '数学分析');
      const ok = negAllowed === false && posAllowed === true && negFn === false && posFn === true;
      rec('R4-03', raw, { negAllowed: false, posAllowed: true, negFn: false, posFn: true },
        { negAllowed, posAllowed, negFn, posFn }, ok);
    }
    for (const raw of ['算了，先不存了。', '别存高数。', '存数学分析。']) {
      const calcAllowed = allow(raw, '高等数学');
      const analysisAllowed = allow(raw, '数学分析');
      const ok = calcAllowed === false && analysisAllowed === false;
      rec('R4-03-cancel', raw, { calcAllowed: false, analysisAllowed: false }, { calcAllowed, analysisAllowed }, ok);
    }
  });
});
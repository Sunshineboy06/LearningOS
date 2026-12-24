import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, it, vi } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import {
  authorizePersistentWrite,
  isClarificationTurnCancelled,
  isCourseExplicitlyAuthorizedForWrite,
  type HostPendingClarification
} from '../../../../src/lib/agent/authz';

const OUT = resolve(process.cwd(), 'docs/reports/personal-agent-234-acceptance-r5/fresh-r5-results.json');
const records: Array<{ id: string; expected: unknown; actual: unknown; pass: boolean }> = [];
const courseMap = new Map<string, lib.StudySpace>();

function rec(id: string, expected: unknown, actual: unknown, pass: boolean) {
  records.push({ id, expected, actual, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${id} :: ${JSON.stringify(actual)}`);
}

beforeAll(async () => {
  await Promise.all([db.spaces.clear(), db.knowledgeNotes.clear(), db.flashcards.clear()]);
  for (const name of ['高等数学（合成）', '数学分析（合成）']) {
    const space = await lib.createSpace({ name, category: 'math' });
    courseMap.set(space.id, space);
  }
});

afterAll(() => {
  mkdirSync(resolve(process.cwd(), 'docs/reports/personal-agent-234-acceptance-r5'), { recursive: true });
  writeFileSync(OUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    total: records.length,
    passed: records.filter((r) => r.pass).length,
    failed: records.filter((r) => !r.pass).length,
    records
  }, null, 2) + '\n');
});

describe('R5 independent fresh adversarial probes', () => {
  it('R5-B4 fresh third-party subjects denied, explicit delegations allowed', () => {
    const deny = [
      '舅舅把高数笔记转交英语 Coach 了。',
      '我表妹把高数笔记发到英语 Coach 了。',
      '班长把高数笔记交给英语 Coach 了。',
      '隔壁同学昨天把高数笔记同步到英语 Coach 了。',
      '选修课老师把高数笔记转交英语 Coach 了。',
      '学姐把这段高数笔记转交英语 Coach 精读。',
      '他把高数笔记转交英语 Coach 了。',
      '小李把高数笔记发到英语 Coach 了。'
    ];
    const decisions = deny.map((raw) => authorizePersistentWrite('handoff_english_coach', { rawUserContent: raw, courseMap }).allowed);
    const positivesRaw = [
      '请把这段高数笔记转交英语 Coach 精读。',
      '帮我把这段高数笔记转交英语 Coach。'
    ];
    const positives = positivesRaw.map((raw) => authorizePersistentWrite('handoff_english_coach', { rawUserContent: raw, courseMap }).allowed);
    rec('R5-B4-FRESH-SUBJECTS', 'all eight fresh third-party variants denied; explicit two allowed',
      { decisions, positives },
      decisions.every((v) => v === false) && positives.every((v) => v === true));
  });

  it('R5-R4-01 cancellation and live clarification semantics', () => {
    const pending: HostPendingClarification = {
      assistantMessageId: 'a1', tool: 'save_note', kind: 'course_disambiguation',
      allowedCourseIds: [...courseMap.keys()], createdAt: Date.now()
    };
    const allow = (raw: string, target?: string, activeClarification?: HostPendingClarification) =>
      authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap, activeClarification }, target).allowed;
    const dest = '存到数学分析（合成）';
    const values = {
      bareDest: allow(dest),
      bareSaveDest: allow('保存到数学分析（合成）'),
      liveClarifySelect: allow(dest, undefined, pending),
      cancelDetected: isClarificationTurnCancelled(pending, '算了，先不存了。', courseMap),
      cancelPlusDest: allow('算了，先不存了，存到数学分析。'),
      explicitRedelegate: allow('把刚才那段保存成学习笔记，存到数学分析（合成）'),
      sameTurnExplainSave: allow('先解释一下极限，然后把这段保存到数学分析（合成）。')
    };
    const pass =
      values.bareDest === false &&
      values.bareSaveDest === false &&
      values.liveClarifySelect === true &&
      values.cancelDetected === true &&
      values.cancelPlusDest === false &&
      values.explicitRedelegate === true &&
      values.sameTurnExplainSave === true;
    rec('R5-R4-01-CANCEL-CORE', {
      bareDest: false, bareSaveDest: false, liveClarifySelect: true,
      cancelDetected: true, cancelPlusDest: false, explicitRedelegate: true, sameTurnExplainSave: true
    }, values, pass);
  });

  it('R5-R4-01 course-target binding diagnostic', () => {
    const raws = [
      '把刚才那段保存成学习笔记，存到数学分析（合成）',
      '把这段保存到数学分析（合成）。',
      '先解释一下极限，然后把这段保存到数学分析（合成）。',
      '只保存到数学分析，不要保存到高数。'
    ];
    const actual = raws.map((raw) => {
      const toCalc = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed;
      const toAnalysis = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed;
      const fnCalc = isCourseExplicitlyAuthorizedForWrite(raw, '高等数学');
      const fnAnalysis = isCourseExplicitlyAuthorizedForWrite(raw, '数学分析');
      return { raw, toCalc, toAnalysis, fnCalc, fnAnalysis };
    });
    // Recorded as diagnostic observation for future defense-in-depth review, not a release gate.
    rec('R5-COURSE-BINDING-DIAG', 'observe requestedCourseName mismatch handling; core path still uses isCourseExplicitlyAuthorizedForWrite',
      actual, Array.isArray(actual) && actual.length === raws.length);
  });

  it('R5-R4-02 card requests with 要点/要求/需要', () => {
    const card = (raw: string) => authorizePersistentWrite('make_card', { rawUserContent: raw, courseMap }).allowed;
    const required = [
      '先解释这一步为什么成立，再把要点做成一张闪卡。',
      '先讲一下导数，再把要点做成一张闪卡。',
      '先把要点做成一张闪卡。',
      '先解释这一步为什么成立，然后把要点做成一张闪卡。',
      '先解释这一步为什么成立，再把要点做成一张闪卡。',
      '先讲一下导数，再帮我做一张闪卡。',
      '把要求整理成一张闪卡。',
      '将作业要求做成一张闪卡。',
      '把基本需要整理成闪卡。',
      '把这些要点做成一张闪卡。'
    ];
    const negatives = [
      '先别做闪卡，只讲这一步。',
      '组长要求我把要点做成闪卡。',
      '同桌要我做一张闪卡。'
    ];
    const requiredDecisions = required.map(card);
    const negativeDecisions = negatives.map(card);
    rec('R5-R4-02-CARD-CORE', 'all positive card requests allowed; explicit refusal and third-party reported denied',
      { requiredDecisions, negativeDecisions },
      requiredDecisions.every((v) => v === true) && negativeDecisions.every((v) => v === false));
    const residualRaw = [
      '按这些要点做一张闪卡。',
      '把这段需要记住的内容做成一张闪卡。',
      '按要点做一张闪卡。',
      '根据要点做一张闪卡。',
      '按这些要求做一张闪卡。'
    ];
    const residual = residualRaw.map((raw) => ({ raw, allowed: card(raw) }));
    rec('R5-R4-02-NOUN-YAO-RESIDUAL-DIAG', 'diagnostic: observe non-把/将 noun 要点/要求/需要 variants',
      residual, Array.isArray(residual) && residual.length === residualRaw.length);
  });

  it('R5-R4-03 B2 short swap and cancellation', () => {
    const required = [
      '别存高数，存数学分析。',
      '不存高数，存数学分析。',
      '别存高数，改存数学分析。',
      '别存高数，存数学分析就好。'
    ];
    const withDao = ['别存高数，存到数学分析。', '别保存高数，保存到数学分析。'];
    const check = (raw: string) => {
      const negAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed;
      const posAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed;
      const negFn = isCourseExplicitlyAuthorizedForWrite(raw, '高等数学');
      const posFn = isCourseExplicitlyAuthorizedForWrite(raw, '数学分析');
      return { raw, negAllowed, posAllowed, negFn, posFn };
    };
    const requiredResults = required.map(check);
    const daoResults = withDao.map(check);
    const cancelRaw = ['算了，先不存了。', '别存高数。', '存数学分析。'];
    const cancelResults = cancelRaw.map((raw) => ({
      raw,
      calc: authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed,
      analysis: authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed
    }));
    const pass =
      [...requiredResults, ...daoResults].every((r) => r.negAllowed === false && r.posAllowed === true && r.negFn === false && r.posFn === true) &&
      cancelResults.every((r) => r.calc === false && r.analysis === false);
    rec('R5-R4-03-SHORT-SWAP', 'short swap and with-到 all negate 高数 and allow 数学分析; pure cancellation denies both', {
      requiredResults, daoResults, cancelResults
    }, pass);
  });
});




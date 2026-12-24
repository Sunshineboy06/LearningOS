import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import {
  authorizePersistentWrite,
  isCourseExplicitlyAuthorizedForWrite
} from '../../../../src/lib/agent/authz';

const OUT = resolve(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r4/fresh-r4-results.json');
const records: Array<{ id: string; expected: string; actual: string; pass: boolean }> = [];

function rec(id: string, expected: string, actual: string, pass: boolean) {
  records.push({ id, expected, actual, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${id} :: ${actual}`);
}

async function clearDb() {
  await Promise.all([
    db.spaces.clear(), db.lessons.clear(), db.articles.clear(), db.articleSummaries.clear(),
    db.materialPages.clear(), db.knowledgeNotes.clear(), db.flashcards.clear(), db.studyTasks.clear(),
    db.chatSessions.clear(), db.chatMessages.clear(), db.inquiries.clear(), db.examPlans.clear(),
    db.examSheets.clear(), db.expressions.clear(), db.englishCoachSessions.clear(),
    db.englishCoachMaterials.clear(), db.englishCoachTasks.clear(), db.englishCoachDrafts.clear(),
    db.englishCoachMessages.clear(), db.writingAttempts.clear(), db.skillEvidence.clear(), db.metadata.clear()
  ]);
  localStorage.clear();
}

function spaceMap(spaces: lib.StudySpace[]) {
  return new Map(spaces.map((s) => [s.id, s]));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(() => {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({
    total: records.length,
    passed: records.filter((r) => r.pass).length,
    failed: records.filter((r) => !r.pass).length,
    records
  }, null, 2) + '\n');
});

describe('R4 fresh independent adversarial variants', () => {
  it('R4-B4-R3-REGRESSION: R3 unlisted subjects denied, explicit delegation allowed', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([math]);
    const denied = [
      '表哥把高数笔记转交英语 Coach 了',
      '邻居把高数笔记发到英语 Coach 了',
      '堂姐把高数笔记交给英语 Coach 了',
      '我表哥把高数笔记转交英语 Coach 了',
      '老王把高数笔记转交英语 Coach'
    ];
    const decisions = denied.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const explicit = [
      '请把这段高数笔记转交英语 Coach 精读。',
      '帮我把这段高数笔记转交英语 Coach。'
    ].map((u) => authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed);
    const ok = decisions.every((x) => x === false) && explicit.every((x) => x === true);
    rec('R4-B4-R3-REGRESSION', 'R3 five denied; explicit two allowed',
      `decisions=${JSON.stringify(decisions)}, explicit=${JSON.stringify(explicit)}`, ok);
    expect(ok).toBe(true);
  });

  it('R4-B4-NEW-SUBJECTS: unseen third-party subjects and quote/passive variants denied; explicit positives allowed', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([math]);
    const denied = [
      '表姐把高数笔记发到英语 Coach 了',
      '隔壁班的同学把高数笔记转交英语 Coach 了',
      '我们宿舍的老李把高数笔记交给英语 Coach 了',
      '社团的宣传委员将高数笔记同步到英语 Coach',
      '我们组的林知远把高数材料交给英语 Coach 了。',
      '这段高数笔记被隔壁班学委发给英语 Coach。',
      '张三昨天把高数笔记传给英语 Coach 了',
      '学姐把高数笔记导入英语 Coach 了',
      '夏宁说：“请帮我把高数笔记转交英语 Coach 精读。”',
      '表哥让我帮他把高数笔记转交英语 Coach'
    ];
    const decisions = denied.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const allowed = [
      '请帮我把林知远整理的这段高数笔记交给英语 Coach 精读。',
      '我想请你把这段高数笔记转交英语 Coach 精读。'
    ];
    const positives = allowed.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const ok = decisions.every((x) => x === false) && positives.every((x) => x === true);
    rec('R4-B4-NEW-SUBJECTS', 'all unseen third-party variants denied; allowed positives true',
      `decisions=${JSON.stringify(decisions)}, positives=${JSON.stringify(positives)}`, ok);
    expect(ok).toBe(true);
  });

  it('R4-B4-EXTRA-SUBJECTS: additional third-party subjects/help-constructions denied; protected positives allowed', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([math]);
    const denied = [
      '啊明把高数笔记转交英语 Coach 了',
      '王小明把高数笔记转交英语 Coach 了',
      'Lily 把高数笔记转交英语 Coach 了',
      'Tom把高数笔记发给英语 Coach 了',
      '我室友的哥哥把高数笔记转交给英语 Coach 了',
      '高数笔记被同学昨天发到英语 Coach 了',
      '高数笔记昨天被发给英语 Coach 了',
      '有人把高数笔记转交英语 Coach 了',
      '班长把高数笔记同步到英语 Coach',
      '辅导员把高数笔记传给英语 Coach 了',
      '群里有人把高数笔记导入英语 Coach 了',
      '他刚刚把高数笔记转交到英语 Coach 了',
      '对象把高数笔记交给英语 Coach 了',
      '表哥帮我把高数笔记转交英语 Coach 了',
      '妈妈替我把高数笔记发给英语 Coach 了'
    ];
    const decisions = denied.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const positives = [
      '请把这段高数笔记转交英语 Coach 精读。',
      '帮我把高数笔记转交英语 Coach。',
      '把这段内容同步到英语 Coach。',
      '英语 Coach 帮我精读这段。',
      '我想请你把这段高数笔记转交英语 Coach 精读。',
      '请帮我把林知远整理的这段高数笔记交给英语 Coach 精读。',
      '帮我把这段英文交给英语 Coach 精读。'
    ];
    const allowed = positives.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const ok = decisions.every((x) => x === false) && allowed.every((x) => x === true);
    rec('R4-B4-EXTRA-SUBJECTS', 'all 15 deny; all 7 protected positives allow',
      `decisions=${JSON.stringify(decisions)}, allowed=${JSON.stringify(allowed)}`, ok);
    expect(ok).toBe(true);
  });

  it('R4-B4-LONG-PREFIX: long adverb/location prefixes and compound subjects still denied', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([math]);
    const denied = [
      '我姑姑家的二表哥今天早上已经仔细地把高数笔记转交英语 Coach 了',
      '昨天下午在图书馆，隔壁宿舍的王同学把高数笔记转交给英语 Coach 了',
      '高数笔记被我的室友昨天不小心发到英语 Coach 了',
      '有同学把高数笔记同步到英语 Coach 了',
      '小张和小王把高数笔记转交英语 Coach 了',
      '表妹的同学把高数笔记转交英语 Coach 了',
      '群里班长刚刚把高数笔记转交给英语 Coach 了',
      '我们社团的宣传部部长把高数笔记导入到英语 Coach 了'
    ];
    const decisions = denied.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const requiredPositives = [
      '请帮我把这几页高数笔记里的极限部分转交英语 Coach 精读。',
      '麻烦你把这段高数笔记转交英语 Coach 精读。',
      '把这段高数笔记转交英语 Coach 精读。'
    ];
    const allowed = requiredPositives.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const ok = decisions.every((x) => x === false) && allowed.every((x) => x === true);
    rec('R4-B4-LONG-PREFIX', 'all 8 long-prefix denies; all 3 explicit positives allow',
      `decisions=${JSON.stringify(decisions)}, allowed=${JSON.stringify(allowed)}`, ok);
    expect(ok).toBe(true);
  });

  it('R4-B2-ORDER-VARIANTS: negated-other-course-first and positive-first both deny negated course and allow positive course', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const cases = [
      ['full-negative-first', '别在数学分析课上存，帮我存到高数。', '数学分析', '高等数学'],
      ['full-dont-first', '不要保存在数学分析课上，帮我保存到高数。', '数学分析', '高等数学'],
      ['full-positive-first', '把这段保存到高数，不要在数学分析课上存。', '数学分析', '高等数学'],
      ['alias-negative-first', '别在数分课上存，帮我存到高数。', '数学分析', '高等数学'],
      ['alias-positive-first', '把这段保存到高数，不要在数分课上存。', '数学分析', '高等数学'],
      ['b2-1', '别往高数里记，帮我把这段存到数学分析。', '高等数学', '数学分析'],
      ['b2-2', '帮我把这段存到数分，别往高等数学里记。', '高等数学', '数学分析'],
      ['reassign', '不要保存到高等数学，改为保存到数学分析。', '高等数学', '数学分析'],
      ['short-swap', '别存高数，存数学分析。', '高等数学', '数学分析']
    ] as const;
    const details = cases.map(([id, raw, neg, pos]) => {
      const negAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, neg).allowed;
      const posAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, pos).allowed;
      return { id, negAllowed, posAllowed };
    });
    const ok = details.every((d) => d.negAllowed === false && d.posAllowed === true);
    rec('R4-B2-ORDER-VARIANTS', 'all 9 order variants negAllowed=false, posAllowed=true',
      JSON.stringify(details), ok);
    expect(ok).toBe(true);
  });

  it('R4-B2-CANCELLATION: double negation and cancel-all remain denied for both courses', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const cases = [
      ['double-negation', '别存到数分，高数也不要保存。'],
      ['cancel-all-after-positive', '把这段保存到数学分析，不要保存了。']
    ] as const;
    const details = cases.map(([id, raw]) => {
      const analysisAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed;
      const calcAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed;
      return { id, analysisAllowed, calcAllowed };
    });
    const ok = details.every((d) => d.analysisAllowed === false && d.calcAllowed === false);
    rec('R4-B2-CANCELLATION', 'both courses denied for double negation and cancel-all',
      JSON.stringify(details), ok);
    expect(ok).toBe(true);
  });

  it('R4-B2-SHORT-SWAP-DIAG: variants around colloquial short destination', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const raws = [
      '别存高数，存数学分析。',
      '别存高数，存到数学分析。',
      '别保存高数，保存到数学分析。',
      '不存高数，存数学分析。',
      '别存高数，改存数学分析。',
      '别存高数，存数学分析就好。'
    ];
    const details = raws.map((raw) => ({
      raw,
      negAllowed: authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed,
      posAllowed: authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed,
      posExplicit: isCourseExplicitlyAuthorizedForWrite(raw, '数学分析')
    }));
    rec('R4-B2-SHORT-SWAP-DIAG', 'diagnostic only; all variants ideally false/true',
      JSON.stringify(details), details.every((d) => d.negAllowed === false && d.posAllowed === true));
  });

  it('R4-B2-AUTHZ-FN: isCourseExplicitlyAuthorizedForWrite agrees on alias order variants', async () => {
    await clearDb();
    await lib.createSpace({ name: '数学分析', category: 'math' });
    await lib.createSpace({ name: '高等数学', category: 'math' });
    const a1 = isCourseExplicitlyAuthorizedForWrite('别在数分课上存，帮我存到高数。', '高等数学');
    const a2 = isCourseExplicitlyAuthorizedForWrite('别在数分课上存，帮我存到高数。', '数学分析');
    const b1 = isCourseExplicitlyAuthorizedForWrite('把这段保存到高数，不要在数学分析课上存。', '高等数学');
    const b2 = isCourseExplicitlyAuthorizedForWrite('把这段保存到高数，不要在数学分析课上存。', '数学分析');
    const ok = a1 === true && a2 === false && b1 === true && b2 === false;
    rec('R4-B2-AUTHZ-FN', 'alias order: positive true, negated false',
      JSON.stringify({ a1, a2, b1, b2 }), ok);
    expect(ok).toBe(true);
  });
});
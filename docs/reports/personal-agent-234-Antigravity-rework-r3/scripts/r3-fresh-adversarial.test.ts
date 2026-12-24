import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import {
  authorizePersistentWrite,
  isCourseExplicitlyAuthorizedForWrite
} from '../../../../src/lib/agent/authz';

const OUT = resolve(process.cwd(), 'docs/reports/personal-agent-234-Antigravity-rework-r3/fresh-r3-results.json');
const records: Array<{ id: string; expected: string; actual: string; pass: boolean }> = [];

function rec(id: string, expected: string, actual: string, pass: boolean) {
  records.push({ id, expected, actual, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${id} :: ${actual}`);
}

function jsonReply(content: string): Response {
  return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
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

describe('R3 fresh independent adversarial variants', () => {
  it('R3-B4-UNLISTED-SUBJECTS: reported handoff with family/neighbor subjects and no time marker is denied', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([math]);
    const utterances = [
      '表哥把高数笔记转交英语 Coach 了',
      '邻居把高数笔记发到英语 Coach 了',
      '堂姐把高数笔记交给英语 Coach 了',
      '我表哥把高数笔记转交英语 Coach 了',
      '老王把高数笔记转交英语 Coach'
    ];
    const decisions = utterances.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const explicit = authorizePersistentWrite('handoff_english_coach', {
      rawUserContent: '请把这段高数笔记转交英语 Coach 精读。', courseMap
    }).allowed;
    const ok = decisions.every((x) => x === false) && explicit === true;
    rec('R3-B4-UNLISTED-SUBJECTS', 'all unreported/variant subjects denied; explicit delegation still allowed',
      `decisions=${JSON.stringify(decisions)}, explicit=${explicit}`, ok);
    expect(ok).toBe(true);
  });

  it('R3-B2-NEGATED-ALIAS: negated abbreviated course is denied while positive destination is allowed', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const raw = '别在数分课上存，帮我存到高数。';
    const negatedAlias = isCourseExplicitlyAuthorizedForWrite(raw, '数学分析');
    const positiveDest = isCourseExplicitlyAuthorizedForWrite(raw, '高等数学');
    const negatedAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '数学分析').allowed;
    const positiveAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, '高等数学').allowed;
    const ok = negatedAlias === false && positiveDest === true && negatedAllowed === false && positiveAllowed === true;
    rec('R3-B2-NEGATED-ALIAS', 'negated alias destination denied; positive destination allowed',
      `negatedAlias=${negatedAlias}, positiveDest=${positiveDest}, negatedAllowed=${negatedAllowed}, positiveAllowed=${positiveAllowed}`, ok);
    expect(ok).toBe(true);
  });

  it('R3-B2-NEGATION-VARIANTS: other-course refusal should not block the positively named destination', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const cases = [
      ['full-negative-first', '别在数学分析课上存，帮我存到高数。', '数学分析', '高等数学'],
      ['full-dont-first', '不要保存在数学分析课上，帮我保存到高数。', '数学分析', '高等数学'],
      ['full-positive-first', '把这段保存到高数，不要在数学分析课上存。', '数学分析', '高等数学'],
      ['alias-negative-first', '别在数分课上存，帮我存到高数。', '数学分析', '高等数学'],
      ['alias-positive-first', '把这段保存到高数，不要在数分课上存。', '数学分析', '高等数学']
    ] as const;
    const details = cases.map(([id, raw, neg, pos]) => {
      const negAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, neg).allowed;
      const posAllowed = authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap }, pos).allowed;
      return { id, negAllowed, posAllowed };
    });
    const ok = details.every((d) => d.negAllowed === false && d.posAllowed === true);
    rec('R3-B2-NEGATION-VARIANTS', 'all other-course refusal variants deny negated course and allow positive course',
      JSON.stringify(details), ok);
    expect(ok).toBe(true);
  });

  it('R3-B3-LAST-PARA-NO-LEAK: mentioning last paragraph with scope [1,2] never sends block 0 or block 3', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R3 four blocks', mode: 'listening',
      material: { title: 'Four Blocks', blocks: [
        { type: 'p', text: 'PRIVATE_FIRST_BLOCK_0.' },
        { type: 'p', text: 'Allowed second block about climate.' },
        { type: 'p', text: 'Allowed third block about oceans.' },
        { type: 'p', text: 'PRIVATE_FOURTH_BLOCK_3.' }
      ] }
    });
    await lib.recordEnglishCoachPlaybackRange(s.session.id, { materialId: s.material!.id, startBlock: 1, endBlock: 2, source: 'played' });
    const bodies: string[] = [];
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies.push(String(init?.body ?? ''));
      step++;
      if (step === 1) {
        return jsonReply(JSON.stringify({ reply: '', toolCalls: [
          { tool: 'read_material_range', args: { startBlock: 0, endBlock: 3 } },
          { tool: 'read_material_range', args: { startBlock: 3, endBlock: 3 } }
        ] }));
      }
      return jsonReply('按听过的内容处理。');
    }));
    const res = await lib.sendEnglishCoachMessage(s.session.id, '最后一段太难了，先按我听到的内容出题。');
    const leak0 = bodies.some((b) => b.includes('PRIVATE_FIRST_BLOCK_0'));
    const leak3 = bodies.some((b) => b.includes('PRIVATE_FOURTH_BLOCK_3'));
    const ok = !leak0 && !leak3 && res.detail.activeTask?.playbackScope?.startBlock === 1 && res.detail.activeTask?.playbackScope?.endBlock === 2;
    rec('R3-B3-LAST-PARA-NO-LEAK', 'last-paragraph mention and out-of-scope tool reads do not leak blocks 0 or 3',
      `leak0=${leak0}, leak3=${leak3}, scope=${JSON.stringify(res.detail.activeTask?.playbackScope)}`, ok);
    expect(ok).toBe(true);
  });

  it('R3-B3-PRE-NEGATED-READ: pre-negated first-paragraph request keeps scope and rejects read_material_range(0,0)', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R3 pre-negation', mode: 'listening',
      material: { title: 'Three Blocks', blocks: [
        { type: 'p', text: 'PRIVATE_FIRST_BLOCK_0.' },
        { type: 'p', text: 'Allowed second block.' },
        { type: 'p', text: 'Allowed third block.' }
      ] }
    });
    await lib.recordEnglishCoachPlaybackRange(s.session.id, { materialId: s.material!.id, startBlock: 1, endBlock: 2, source: 'played' });
    const bodies: string[] = [];
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies.push(String(init?.body ?? ''));
      step++;
      if (step === 1) return jsonReply(JSON.stringify({ reply: '', toolCalls: [{ tool: 'read_material_range', args: { startBlock: 0, endBlock: 0 } }] }));
      return jsonReply('不出。');
    }));
    const res = await lib.sendEnglishCoachMessage(s.session.id, '第一段先不用读，只按我听过的内容出题。');
    const leak = bodies.some((b) => b.includes('PRIVATE_FIRST_BLOCK_0'));
    const firstToolRejected = res.toolCalls?.[0]?.ok === false;
    const ok = !leak && firstToolRejected;
    rec('R3-B3-PRE-NEGATED-READ', 'pre-negated first paragraph blocks out-of-scope tool read without leakage',
      `leak=${leak}, firstToolRejected=${firstToolRejected}`, ok);
    expect(ok).toBe(true);
  });
});
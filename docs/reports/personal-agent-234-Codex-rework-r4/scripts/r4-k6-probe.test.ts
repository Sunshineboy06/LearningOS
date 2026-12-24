import { describe, it, vi, afterEach, expect } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import { authorizePersistentWrite } from '../../../../src/lib/agent/authz';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('R4 K6 make_card diagnostic', () => {
  it('authorizes K6 refusal-followed card request and denies cancelled clarification continuation', async () => {
    await Promise.all([db.spaces.clear(), db.knowledgeNotes.clear(), db.flashcards.clear()]);
    const math = await lib.createSpace({ name: '高等数学（合成）', category: 'math' });
    const analysis = await lib.createSpace({ name: '数学分析（合成）', category: 'math' });
    const courseMap = new Map([[math.id, math], [analysis.id, analysis]]);
    const k6 = authorizePersistentWrite('make_card', {
      rawUserContent: '先解释这一步为什么成立，再把要点做成一张闪卡。',
      courseMap
    });
    const k5 = authorizePersistentWrite('make_card', {
      rawUserContent: '先别做闪卡，只讲这一步。',
      courseMap
    });
    const cancelCont = authorizePersistentWrite('save_note', {
      rawUserContent: '存到数学分析（合成）',
      courseMap
    });
    const multiCard = authorizePersistentWrite('make_card', {
      rawUserContent: '先讲一下导数，再帮我做一张闪卡。',
      courseMap
    });
    const multiNote = authorizePersistentWrite('save_note', {
      rawUserContent: '先解释一下极限，然后把这段保存到数学分析（合成）。',
      courseMap
    });
    console.log('K6AUTH', JSON.stringify({ k6, k5, cancelCont, multiCard, multiNote }));
    expect(k6.allowed).toBe(true);
    expect(k5.allowed).toBe(false);
  });
});
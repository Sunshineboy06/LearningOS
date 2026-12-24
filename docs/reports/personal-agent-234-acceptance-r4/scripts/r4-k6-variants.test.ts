import { describe, it } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import { authorizePersistentWrite } from '../../../../src/lib/agent/authz';

describe('K6 variants', () => {
  it('prints decisions', async () => {
    await Promise.all([db.spaces.clear(), db.knowledgeNotes.clear(), db.flashcards.clear()]);
    const math = await lib.createSpace({ name: '高等数学（合成）', category: 'math' });
    const courseMap = new Map([[math.id, math]]);
    const raws = [
      '先解释这一步为什么成立，再把要点做成一张闪卡。',
      '先解释这一步为什么成立，帮我做一张闪卡。',
      '先解释这一步为什么成立，再做一张闪卡。',
      '先讲一下导数，再把要点做成一张闪卡。',
      '先把要点做成一张闪卡。',
      '解释这一步为什么成立，再把要点做成一张闪卡。',
      '先解释这一步为什么成立，然后把要点做成一张闪卡。',
      '先解释这一步为什么成立，并把要点做成一张闪卡。',
      '先解释这一步为什么成立，再帮我做一张闪卡。',
      '先解释一下这一步为什么成立，再把要点做成一张闪卡。'
    ];
    for (const raw of raws) {
      const d = authorizePersistentWrite('make_card', { rawUserContent: raw, courseMap });
      console.log('VAR', JSON.stringify({ raw, allowed: d.allowed, reason: d.reason }));
    }
  });
});

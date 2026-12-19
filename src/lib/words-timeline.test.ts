import { expect, it } from 'vitest';
import './study-fixture';
import { saveWord } from './words';
import { listTimelineEvents } from './timeline';

it('records one word achievement for concurrent saves and extra contexts', async () => {
  const entry = { word: 'Review', forms: ['review'], senses: [], tags: [], oxford: false, collins: 0 };
  const ctx = { articleId: 'a', articleTitle: 'Reading', sentence: 'Review this.' };
  await Promise.all([saveWord(entry, ctx), saveWord(entry, ctx)]);
  const word = await saveWord(entry, { ...ctx, sentence: 'Review that.' });
  expect(word.contexts).toHaveLength(2);
  expect(await listTimelineEvents({ type: 'word_saved' })).toEqual([
    expect.objectContaining({ entityId: 'review', title: '收藏生词 · review' })
  ]);
});

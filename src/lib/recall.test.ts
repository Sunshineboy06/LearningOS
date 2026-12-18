import { describe, expect, it } from 'vitest';
import './study-fixture';
import { createArticle } from './articles';
import { db } from './db';
import {
  addRecallToReview,
  buildRecallOutline,
  buildRecallPractice,
  checkRecallAnswer,
  deriveRecallClue,
  findRecallSuggestion,
  listRecallItems,
  recallCandidatesFromMessages,
  recallClueOptions,
  recallTransferPrompt,
  removeRecallItem,
  saveRecallItem,
  updateRecallItem
} from './recall';
import { setMemoryEnabled } from './memory';
import { listFlashcards, reviewFlashcard } from './flashcards';
import { DIAGRAM_FORMAT_EXAMPLE } from './diagram';

const UNIFORM = `一致连续的定义：对任意 ε>0，存在 δ>0，使得对任意 x,y∈I，当 |x-y|<δ 时，有 |f(x)-f(y)|<ε。
**对全区间统一有效**：同一个 δ 要对整个区间上的所有 x 都成立，不能随 x 变化。
${'```lo-diagram\n' + DIAGRAM_FORMAT_EXAMPLE + '\n```'}`;

describe('recall clues and natural recurrence', () => {
  it('derives, cycles and stores clues with traceable sources, dedupe and removal', async () => {
    const art = await createArticle({ title: '高数', kind: 'pdf', blocks: [{ type: 'p', text: '正文' }] });
    await db.chatSessions.add({ id: 'sess', title: '对话', spaceId: 'sp', createdAt: 1, updatedAt: 1 });
    await db.chatMessages.bulkAdd([
      { id: 'u1', sessionId: 'sess', role: 'user', content: '为什么极坐标面积元有 r？', createdAt: 1 },
      { id: 'a1', sessionId: 'sess', role: 'assistant', content: UNIFORM, createdAt: 2 }
    ]);
    const options = recallClueOptions(UNIFORM, '为什么极坐标面积元有 r？');
    expect(options.length).toBeGreaterThan(1);
    expect(options.some((clue) => clue.includes('极坐标面积元'))).toBe(true);
    expect(options.some((clue) => clue.includes('全区间') || clue.includes('统一'))).toBe(true);
    expect(deriveRecallClue(UNIFORM)).not.toBe('');

    const input = {
      kind: 'answer' as const,
      content: UNIFORM,
      messageId: 'a1',
      sessionId: 'sess',
      spaceId: 'sp',
      articleId: art.id,
      articleTitle: '高数',
      page: 4
    };
    const first = await saveRecallItem(input);
    expect(first.question).toBe('为什么极坐标面积元有 r？');
    expect(first.clue.length).toBeGreaterThan(4);
    const second = await saveRecallItem({ ...input, clue: '换个线索：从面积元的小扇形想起。' });
    expect(second.id).toBe(first.id);
    expect(second.clue).toBe('换个线索：从面积元的小扇形想起。');
    expect(await listRecallItems()).toHaveLength(1);

    const edited = await updateRecallItem(first.id, { clue: '用户改过的线索' });
    expect(edited?.clue).toBe('用户改过的线索');
    expect(edited?.clueEdited).toBe(true);

    await saveRecallItem({ kind: 'selection', content: '另一段选段', articleId: art.id, page: 7 });
    expect((await listRecallItems()).map((item) => item.page).sort()).toEqual([4, 7]);
    expect((await listRecallItems({ articleId: art.id, messageId: 'a1' }))).toHaveLength(1);

    const suggestion = await findRecallSuggestion({ articleId: art.id, page: 4, spaceId: 'sp' });
    expect(suggestion?.id).toBe(first.id);
    expect(await findRecallSuggestion({ articleId: art.id, page: 99 })).toBeUndefined();
    expect(await findRecallSuggestion({ spaceId: 'sp' })).toBeUndefined();
    expect(await findRecallSuggestion({ articleId: art.id, blockIndex: 0, query: '完全无关的词语' })).toBeUndefined();

    await removeRecallItem(first.id);
    expect(await findRecallSuggestion({ articleId: art.id, page: 4 })).toBeUndefined();
    expect((await listRecallItems({ includeDeleted: true })).find((item) => item.id === first.id)?.deletedAt).toBeTypeOf('number');
  });

  it('stays quiet when memory is off or the source article is deleted', async () => {
    const art = await createArticle({ title: '高数', kind: 'pdf', blocks: [{ type: 'p', text: '正文' }] });
    const gone = await createArticle({ title: '旧资料', kind: 'pdf', blocks: [{ type: 'p', text: '正文' }] });
    await db.articleSummaries.update(gone.id, { deletedAt: 5 });
    const saved = await saveRecallItem({ kind: 'selection', content: '一致连续', articleId: art.id, page: 2 });
    setMemoryEnabled(false);
    try {
      expect(await findRecallSuggestion({ articleId: art.id, page: 2 })).toBeUndefined();
    } finally {
      setMemoryEnabled(true);
    }
    expect((await findRecallSuggestion({ articleId: art.id, page: 2 }))?.id).toBe(saved.id);
    await saveRecallItem({ kind: 'selection', content: '旧内容', articleId: gone.id, page: 3 });
    expect(await findRecallSuggestion({ articleId: gone.id, page: 3 })).toBeUndefined();
  });
});

describe('recall practice copy, masking and local checking', () => {
  it('masks formulas and keywords in a practice copy without touching the source', () => {
    const source = '**关键条件**是 $\\frac{a}{b}$ 对任意 $x$ 都成立，并且同一个 δ 对所有 x 成立。';
    const first = buildRecallPractice(source, 0);
    const units = first.flatMap((block) => block.units ?? []);
    const forced = units.filter((unit) => unit.kind === 'math' || unit.kind === 'bold');
    expect(forced.length).toBeGreaterThan(0);
    expect(forced.every((unit) => unit.masked)).toBe(true);
    expect(units.some((unit) => unit.maskable)).toBe(true);
    expect(source).toContain('关键条件'); // source string unchanged
    const second = buildRecallPractice(source, 1);
    const masksFirst = units.map((unit) => unit.masked).join(',');
    const masksSecond = second.flatMap((block) => block.units ?? []).map((unit) => unit.masked).join(',');
    expect(masksFirst === masksSecond).toBeFalsy();

    const withDiagram = buildRecallPractice(UNIFORM, 0);
    expect(withDiagram.some((block) => block.type === 'diagram')).toBe(true);
    expect(buildRecallOutline(UNIFORM).some((line) => line.includes('极坐标面积元'))).toBe(true);
  });

  it('points out concrete missing qualifiers and formulas without calling AI', () => {
    const good = checkRecallAnswer(UNIFORM, '对任意 ε，存在同一个 δ，对整个区间统一有效，所有 x, y 在区间内只要距离小于 δ 就有 |f(x)-f(y)|<ε');
    expect(good.ok).toBe(true);
    const partial = checkRecallAnswer(UNIFORM, '对任意 ε 存在 δ 使 |f(x)-f(y)|<ε');
    expect(partial.ok).toBe(false);
    expect(partial.missing.join(' ')).toContain('统一');
    expect(partial.hint).toContain('还差一点');
    const empty = checkRecallAnswer(UNIFORM, '');
    expect(empty.ok).toBe(false);
    expect(empty.missing.length).toBeGreaterThan(0);
    expect(recallTransferPrompt(UNIFORM)).toContain('如果去掉');
    expect(recallTransferPrompt('$a+b=c$')).toContain('换一个条件');
  });

  it('selects only real answered questions for the optional session recall', () => {
    const candidates = recallCandidatesFromMessages([
      { id: 'u1', sessionId: 's', role: 'user', content: '问一', createdAt: 1 },
      { id: 'a1', sessionId: 's', role: 'assistant', content: '答一', createdAt: 2 },
      { id: 'u2', sessionId: 's', role: 'user', content: '问二', createdAt: 3 },
      { id: 'a2', sessionId: 's', role: 'assistant', content: '答二', createdAt: 4 }
    ]);
    expect(candidates.map((item) => item.question)).toEqual(['问二', '问一']);
    expect(recallCandidatesFromMessages([])).toEqual([]);
  });
});

describe('recall cards reuse FSRS only after confirmation and dedupe', () => {
  it('creates one card on repeated clicks, leaves scheduling alone until rated, and keeps it after clue removal', async () => {
    const item = await saveRecallItem({
      kind: 'answer',
      content: UNIFORM,
      question: '一致连续为什么要求同一个 δ？',
      articleId: 'art',
      articleTitle: '数学分析',
      page: 12
    });
    expect(await listFlashcards()).toHaveLength(0);
    const [a, b] = await Promise.all([addRecallToReview(item.id), addRecallToReview(item.id)]);
    expect(a.card.id).toBe(b.card.id);
    expect(await listFlashcards()).toHaveLength(1);
    const third = await addRecallToReview(item.id);
    expect(third.created).toBe(false);
    expect(await listFlashcards()).toHaveLength(1);
    expect(third.card.front).toBe('一致连续为什么要求同一个 δ？');
    expect(third.card.back).toContain('来源：数学分析 · 第 12 页');
    expect(third.card.back).toContain('lo-diagram');
    expect(third.card.tags).toContain('回忆');
    expect(third.card.srs.due).toBeLessThanOrEqual(Date.now());

    const before = (await listFlashcards())[0].srs.reps;
    expect(before).toBe(0); // skip/self-assessment before confirmation never creates or schedules a card
    await reviewFlashcard(third.card.id, 3);
    expect((await listFlashcards())[0].srs.reps).toBeGreaterThan(before);

    await removeRecallItem(item.id);
    expect((await listFlashcards())[0].id).toBe(third.card.id);
  });
});

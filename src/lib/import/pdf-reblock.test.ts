import { describe, expect, it, vi } from 'vitest';
import '../study-fixture';
import { createArticle, getArticle } from '../articles';
import { db } from '../db';
import type { Block, EnglishCoachMaterial, EnglishCoachTask } from '../types';
import type { ExtractedPdfResult } from './pdf';
import {
  mapBlockIndices,
  reblockPdfArticle,
  runPdfBlockSelfCheck,
  suspectedSplitPairs,
  type PdfBlockExtractor
} from './pdf-reblock';

const BROKEN: Block[] = [
  { type: 'p', text: '问好 + 抛题 Good morning, everyone. / Today I’d like to talk about a very' },
  { type: 'p', text: 'real question: / who should be held responsible when AI is wrong?' },
  { type: 'p', text: '总立场：共担 In my view, this should be a shared responsibility.' }
];

const FIXED: Block[] = [
  { type: 'p', text: '问好 + 抛题 Good morning, everyone. / Today I’d like to talk about a very real question: / who should be held responsible when AI is wrong?' },
  { type: 'p', text: '总立场：共担 In my view, this should be a shared responsibility.' }
];

function extractorFor(
  blocks: Block[],
  pages: Array<{ page: number; text: string; blocks?: Block[] }> = [
    { page: 1, text: 'new page one', blocks },
    { page: 2, text: '', blocks: [] }
  ]
): PdfBlockExtractor {
  return async () => ({
    article: { title: '口语背诵', kind: 'pdf', pageCount: 2, blocks },
    blob: { mimeType: 'application/pdf', data: new ArrayBuffer(0), size: 0, fileName: 'x.pdf' },
    pages
  }) as ExtractedPdfResult;
}

const body = (blocks: Block[]) => blocks.filter((b) => b.type !== 'pre' && b.text.trim()).map((b) => ({ ...b }));

async function seedBrokenArticle() {
  const article = await createArticle({
    title: '口语背诵',
    kind: 'pdf',
    source: 'x.pdf',
    pageCount: 2,
    hasBlob: true,
    blocks: BROKEN
  });
  await db.materialBlobs.put({
    articleId: article.id,
    mimeType: 'application/pdf',
    data: new ArrayBuffer(8),
    size: 8,
    fileName: 'x.pdf',
    updatedAt: 1
  });
  await db.materialPages.bulkPut([
    { articleId: article.id, page: 1, text: 'old page one', blocks: BROKEN.map((b) => ({ ...b })) },
    { articleId: article.id, page: 2, text: 'ocr text', blocks: [], ocr: true }
  ]);
  const material: EnglishCoachMaterial = {
    id: 'mat-1',
    sessionId: 'sess-1',
    title: '口语背诵',
    sourceType: 'reading',
    sourceId: article.id,
    sourceTitle: article.title,
    blocks: body(BROKEN),
    version: 1,
    createdAt: 1
  };
  await db.englishCoachMaterials.put(material);
  const task: EnglishCoachTask = {
    id: 'task-1',
    sessionId: 'sess-1',
    mode: 'listening',
    status: 'active',
    materialId: 'mat-1',
    blockIndex: 1,
    playbackScope: {
      materialId: 'mat-1',
      startBlock: 0,
      endBlock: 2,
      replayBlockIndex: 1,
      replaySentenceIndex: 0,
      source: 'played',
      updatedAt: 5
    },
    focusRange: { startBlock: 0, endBlock: 2 },
    quiz: {
      id: 'quiz-1',
      materialId: 'mat-1',
      examStyle: 'cet4',
      delivery: 'one_by_one',
      currentIndex: 0,
      blockRange: { startBlock: 0, endBlock: 2 },
      questions: [{
        id: 'q1',
        index: 0,
        kind: 'open',
        stem: 'What is the question?',
        answer: 'x',
        evidence: {
          blockIndex: 1,
          quote: 'who should be held responsible',
          sentenceIndex: 0,
          charStart: 2,
          charEnd: 32,
          verified: true
        },
        attempts: [],
        status: 'incorrect'
      }],
      createdAt: 1,
      updatedAt: 1
    },
    createdAt: 1,
    updatedAt: 5
  };
  await db.englishCoachTasks.put(task);
  await db.listeningProgress.put({ articleId: 'mat-1', stage: 'intensive', completed: ['blind'], hardSentences: [1, 2], updatedAt: 3 });
  await db.listeningProgress.put({ articleId: article.id, stage: 'blind', completed: [], hardSentences: [2], updatedAt: 3 });
  await db.captures.put({ id: 'cap-1', articleId: article.id, articleTitle: article.title, blockIndex: 2, text: 'shared responsibility', note: '', createdAt: 1 });
  await db.captures.put({ id: 'cap-2', articleId: article.id, articleTitle: article.title, blockIndex: 1, text: 'a phrase not in the rebuilt blocks', note: '', createdAt: 1 });
  return { article, material, task };
}

describe('PDF block self-check', () => {
  it('only flags prose paragraphs whose sentence continues in the next lowercase paragraph', () => {
    expect(suspectedSplitPairs(BROKEN).map((pair) => pair.index)).toEqual([0]);
    expect(suspectedSplitPairs(FIXED)).toEqual([]);
    expect(suspectedSplitPairs([
      { type: 'p', text: 'dz dx = ∬_(D) bz 1 − − dz dx。' },
      { type: 'p', text: 'zx a² c²' }
    ])).toEqual([]);
    expect(suspectedSplitPairs([
      { type: 'p', text: 'A full sentence that ends properly.' },
      { type: 'p', text: 'next paragraph starts lowercase but the last ended' }
    ])).toEqual([]);
    expect(suspectedSplitPairs([
      { type: 'p', text: 'Today I would like to talk about a very' },
      { type: 'h2', text: 'Next' },
      { type: 'p', text: 'real question: who is responsible?' }
    ])).toEqual([]);
    expect(mapBlockIndices(BROKEN, FIXED)).toEqual([0, 0, 1]);
  });

  it('reblocks a broken PDF article and remaps every dependent reference', async () => {
    const { article } = await seedBrokenArticle();
    const result = await reblockPdfArticle(article.id, { extract: extractorFor(FIXED) });
    expect(result).toMatchObject({
      status: 'updated',
      beforeBlocks: 3,
      afterBlocks: 2,
      beforeSuspected: 1,
      afterSuspected: 0,
      materialsUpdated: 1,
      tasksUpdated: 1,
      progressUpdated: 2,
      capturesUpdated: 2
    });

    expect((await getArticle(article.id))?.blocks).toEqual(FIXED);

    const material = await db.englishCoachMaterials.get('mat-1');
    expect(material?.blocks).toEqual(body(FIXED));
    expect(material?.version).toBe(2);

    const task = await db.englishCoachTasks.get('task-1');
    expect(task?.blockIndex).toBe(0);
    expect(task?.playbackScope).toMatchObject({ startBlock: 0, endBlock: 1, replayBlockIndex: 0, source: 'played' });
    expect(task?.playbackScope?.replaySentenceIndex).toBeUndefined();
    expect(task?.focusRange).toEqual({ startBlock: 0, endBlock: 1 });
    expect(task?.quiz?.blockRange).toEqual({ startBlock: 0, endBlock: 1 });
    expect(task?.quiz?.questions[0].evidence).toMatchObject({
      blockIndex: 0,
      quote: 'who should be held responsible',
      verified: true
    });
    expect(task?.quiz?.questions[0].evidence?.sentenceIndex).toBeUndefined();
    expect(task?.quiz?.questions[0].evidence?.charStart).toBeUndefined();
    expect(task?.updatedAt).toBeGreaterThan(5);

    expect((await db.listeningProgress.get('mat-1'))?.hardSentences).toEqual([0, 1]);
    expect((await db.listeningProgress.get(article.id))?.hardSentences).toEqual([1]);

    expect((await db.captures.get('cap-1'))?.blockIndex).toBe(1);
    expect((await db.captures.get('cap-2'))?.blockIndex).toBeUndefined();

    const pages = await db.materialPages.where('articleId').equals(article.id).toArray();
    expect(pages.find((p) => p.page === 1)).toMatchObject({ text: 'new page one', blocks: FIXED });
    expect(pages.find((p) => p.page === 2)).toMatchObject({ ocr: true, text: 'ocr text' });
  });

  it('refuses to touch content when the rebuilt text differs or does not improve', async () => {
    const { article } = await seedBrokenArticle();
    const altered = FIXED.map((block) => block.text.includes('real question')
      ? { ...block, text: block.text.replace('who should', 'who must') }
      : block);
    const changed = await reblockPdfArticle(article.id, { extract: extractorFor(altered) });
    expect(changed).toMatchObject({ status: 'skipped', reason: 'content-changed' });
    expect((await getArticle(article.id))?.blocks).toEqual(BROKEN);
    expect((await db.englishCoachTasks.get('task-1'))?.playbackScope?.endBlock).toBe(2);

    const same = await reblockPdfArticle(article.id, { extract: extractorFor(BROKEN) });
    expect(same).toMatchObject({ status: 'skipped', reason: 'not-improved' });
    expect((await getArticle(article.id))?.blocks).toEqual(BROKEN);
  });

  it('skips clean articles without loading the PDF, and leaves custom or selection materials intact', async () => {
    const clean = await createArticle({ title: '已正常', kind: 'pdf', pageCount: 1, hasBlob: true, blocks: FIXED });
    await db.materialBlobs.put({ articleId: clean.id, mimeType: 'application/pdf', data: new ArrayBuffer(4), size: 4, updatedAt: 1 });
    const skipExtract = vi.fn(extractorFor(FIXED));
    expect(await reblockPdfArticle(clean.id, { extract: skipExtract })).toMatchObject({ status: 'clean' });
    expect(skipExtract).not.toHaveBeenCalled();

    const { article } = await seedBrokenArticle();
    await db.englishCoachMaterials.clear();
    await db.englishCoachTasks.clear();
    const custom: EnglishCoachMaterial = {
      id: 'mat-custom',
      sessionId: 'sess-2',
      title: '手改素材',
      sourceType: 'reading',
      sourceId: article.id,
      sourceTitle: article.title,
      blocks: [{ type: 'p', text: 'Custom notes only' }],
      version: 1,
      createdAt: 1
    };
    const selection: EnglishCoachMaterial = {
      id: 'mat-selection',
      sessionId: 'sess-3',
      title: '选区',
      sourceType: 'reading',
      sourceId: article.id,
      sourceTitle: article.title,
      sourceBlockIndex: 2,
      selection: 'real question: / who should be held responsible',
      blocks: [{ type: 'p', text: 'real question: / who should be held responsible' }],
      version: 1,
      createdAt: 1
    };
    await db.englishCoachMaterials.bulkPut([custom, selection]);
    const result = await reblockPdfArticle(article.id, { extract: extractorFor(FIXED) });
    expect(result).toMatchObject({ status: 'updated', materialsUpdated: 1 });
    expect(await db.englishCoachMaterials.get('mat-custom')).toMatchObject({ blocks: custom.blocks, version: 1 });
    expect(await db.englishCoachMaterials.get('mat-selection')).toMatchObject({ sourceBlockIndex: 1, version: 2, blocks: selection.blocks });
  });

  it('checks each PDF article once in the background scan and remembers the result locally', async () => {
    await createArticle({ title: '已正常', kind: 'pdf', pageCount: 1, hasBlob: true, blocks: FIXED });
    const { article } = await seedBrokenArticle();
    await db.materialBlobs.put({ articleId: article.id, mimeType: 'application/pdf', data: new ArrayBuffer(8), size: 8, fileName: 'x.pdf', updatedAt: 1 });
    const extract = vi.fn(extractorFor(FIXED));
    const first = await runPdfBlockSelfCheck({ extract });
    expect(first.map((r) => [r.articleId, r.status])).toEqual([[article.id, 'updated']]);
    expect(extract).toHaveBeenCalledTimes(1);
    expect((await getArticle(article.id))?.blocks).toEqual(FIXED);

    const second = await runPdfBlockSelfCheck({ extract });
    expect(second).toEqual([]);
    expect(extract).toHaveBeenCalledTimes(1);
    const markers = (await db.metadata.toArray()).filter((row) => row.key.startsWith('lo:v2:pdf-reblock:v1:'));
    expect(markers.length).toBeGreaterThanOrEqual(2);
  });

  it('retries on a later run when the original PDF is missing or parsing failed', async () => {
    const { article } = await seedBrokenArticle();
    await db.materialBlobs.clear();
    const failing = vi.fn(async (): Promise<ExtractedPdfResult> => { throw new Error('parse failed'); });
    expect((await runPdfBlockSelfCheck({ extract: failing })).map((r) => r.reason)).toEqual(['no-original']);
    expect(failing).not.toHaveBeenCalled();
    await db.materialBlobs.put({ articleId: article.id, mimeType: 'application/pdf', data: new ArrayBuffer(8), size: 8, fileName: 'x.pdf', updatedAt: 1 });
    expect((await runPdfBlockSelfCheck({ extract: failing })).map((r) => r.reason)).toEqual(['extract-failed']);
    expect(failing).toHaveBeenCalledTimes(1);
    expect((await runPdfBlockSelfCheck({ extract: extractorFor(FIXED) })).map((r) => r.status)).toEqual(['updated']);
  });
});


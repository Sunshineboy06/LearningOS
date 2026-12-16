import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { setAiBudget } from './ai-providers';
import {
  createArticle,
  deleteArticle,
  getArticle,
  getArticleBlob,
  getArticlePages
} from './articles';
import { db } from './db';
import {
  buildAlignedPageSlices,
  buildVirtualPagesFromBlocks,
  cloneAndAlignTranslateArticle,
  continueAlignedTranslation,
  exportAlignedMarkdown,
  extractLeadingSentenceFragment,
  isPageEndingIncomplete,
  pairAlignedParagraphs,
  reconstructAlignedSourceText,
  retranslateAlignedPage
} from './page-alignment';
import type { AlignedTranslationProgress, Block, MaterialPage } from './types';

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const delta of chunks) {
        const line = `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`;
        controller.enqueue(encoder.encode(line));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

function makeJsonResponse(content: string): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 20, completion_tokens: 15, total_tokens: 35 }
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    }
  );
}

beforeEach(async () => {
  localStorage.clear();
  setAiSettings({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test-align',
    model: 'gpt-align-test'
  });
  await db.open();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  localStorage.clear();
  await Promise.all([
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialBlobs.clear(),
    db.materialPages.clear(),
    db.bilingualTranslations.clear(),
    db.memories.clear(),
    db.timelineEvents.clear(),
    db.aiUsageLogs.clear(),
    db.trashItems.clear()
  ]);
});

describe('isPageEndingIncomplete', () => {
  it('detects complete vs incomplete English endings, quotes, and footnotes', () => {
    expect(isPageEndingIncomplete('This sentence finishes cleanly.')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('He asked, "Does this work?"')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('The finding was replicated.[12]')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('The finding was replicated.²')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('The transformer architecture relies on')).toEqual({
      incomplete: true,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('However, the optimization converges slowly,')).toEqual({
      incomplete: true,
      hyphenated: false
    });
  });

  it('detects English hyphenated word breaks at page end', () => {
    expect(isPageEndingIncomplete('Modern NLP relies on trans-')).toEqual({
      incomplete: true,
      hyphenated: true
    });
    expect(isPageEndingIncomplete('This mechanism is self\u00AD')).toEqual({
      incomplete: true,
      hyphenated: true
    });
  });

  it('detects unclosed brackets and quotation marks', () => {
    expect(isPageEndingIncomplete('The parameter (as shown in Section 2.')).toEqual({
      incomplete: true,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('He stated: “We observe a clear trend.')).toEqual({
      incomplete: true,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('作者指出：「该方法在稀疏场景下。')).toEqual({
      incomplete: true,
      hyphenated: false
    });
  });

  it('protects common English abbreviations as incomplete while allowing ordinary words ending in period', () => {
    const abbrEndings = [
      'Common frameworks, e.g.',
      'That is, i.e.',
      'As proven by Dr.',
      'According to Prof.',
      'As illustrated in Fig.',
      'Substituting into Eq.',
      'Details are given in Ref.',
      'Further discussion in Sec.',
      'Published in Vol.',
      'Issue No.',
      'Reported by Vaswani et al.',
      'Attention vs.',
      'See p.',
      'See pp.',
      'Exports in the U.S.',
      'Founded by Acme Inc.',
      'Operated by Global Ltd.',
      'Located on Baker St.'
    ];
    for (const sample of abbrEndings) {
      expect(isPageEndingIncomplete(sample), sample).toEqual({
        incomplete: true,
        hyphenated: false
      });
    }

    // Ordinary words ending with the same letters must be treated as complete.
    for (const complete of ['The car came to a stop.', 'She finished first.', 'He played the piano.', 'Keep the summary brief.']) {
      expect(isPageEndingIncomplete(complete), complete).toEqual({
        incomplete: false,
        hyphenated: false
      });
    }
  });

  it('handles Chinese sentence endings and excludes isolated short headings', () => {
    expect(isPageEndingIncomplete('该方法在所有基准上都显著优于基线模型。')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('具体步骤如下：')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('自注意力机制能够直接建模任意两个位置之间的')).toEqual({
      incomplete: true,
      hyphenated: false
    });

    // Standalone headings must NOT be marked incomplete.
    expect(isPageEndingIncomplete('## Chapter 2: Related Work')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('第一章 深度学习基础')).toEqual({
      incomplete: false,
      hyphenated: false
    });
    expect(isPageEndingIncomplete('前面一段内容完整结束。\n\n实验设置')).toEqual({
      incomplete: false,
      hyphenated: false
    });
  });
});

describe('extractLeadingSentenceFragment & buildAlignedPageSlices', () => {
  it('stitches normal English cross-page broken sentences and deducts from next page without duplication', () => {
    const pages: MaterialPage[] = [
      {
        articleId: 'a1',
        page: 1,
        text: 'Intro sentence. Self-attention enables the model to capture'
      },
      {
        articleId: 'a1',
        page: 2,
        text: 'long-range dependencies across tokens efficiently. The next paragraph discusses training.'
      }
    ];

    const slices = buildAlignedPageSlices(pages);
    expect(slices).toHaveLength(2);
    expect(slices[0].translateText).toBe(
      'Intro sentence. Self-attention enables the model to capture long-range dependencies across tokens efficiently.'
    );
    expect(slices[0].carriedFromNext).toBe('long-range dependencies across tokens efficiently.');
    expect(slices[0].hyphenJoined).toBeUndefined();

    expect(slices[1].absorbedFromStart).toBe('long-range dependencies across tokens efficiently.');
    expect(slices[1].translateText).toBe('The next paragraph discusses training.');

    // Deterministic reconstruction matches slice.translateText exactly.
    for (const s of slices) {
      expect(reconstructAlignedSourceText(s)).toBe(s.translateText);
    }
  });

  it('cleanly joins English hyphenated broken words across pages', () => {
    const pages: MaterialPage[] = [
      {
        articleId: 'a2',
        page: 1,
        text: 'Modern sequence modeling relies heavily on trans-'
      },
      {
        articleId: 'a2',
        page: 2,
        text: 'former architectures work well. Next.'
      }
    ];

    const slices = buildAlignedPageSlices(pages);
    expect(slices[0].translateText).toBe('Modern sequence modeling relies heavily on transformer architectures work well.');
    expect(slices[0].carriedFromNext).toBe('former architectures work well.');
    expect(slices[0].hyphenJoined).toBe(true);
    expect(slices[1].absorbedFromStart).toBe('former architectures work well.');
    expect(slices[1].translateText).toBe('Next.');
    expect(reconstructAlignedSourceText(slices[0])).toBe(slices[0].translateText);
    expect(reconstructAlignedSourceText(slices[1])).toBe(slices[1].translateText);
  });

  it('protects Fig. 2, e.g., Dr. Smith, decimals 3.14, and section numbers 1.2.3 from false sentence splits', () => {
    const pages: MaterialPage[] = [
      {
        articleId: 'a3',
        page: 1,
        text: 'As reported by Dr.'
      },
      {
        articleId: 'a3',
        page: 2,
        text: 'Smith in Fig. 2 (see e.g. Sec. 1.2.3), latency drops to 3.14 ms on average. Next evaluation starts here.'
      }
    ];

    const slices = buildAlignedPageSlices(pages);
    expect(slices[0].translateText).toBe(
      'As reported by Dr. Smith in Fig. 2 (see e.g. Sec. 1.2.3), latency drops to 3.14 ms on average.'
    );
    expect(slices[1].translateText).toBe('Next evaluation starts here.');
    expect(slices[1].absorbedFromStart).toBe(
      'Smith in Fig. 2 (see e.g. Sec. 1.2.3), latency drops to 3.14 ms on average.'
    );
  });

  it('stitches Chinese cross-page broken sentences without inserting spurious ASCII spaces', () => {
    const pages: MaterialPage[] = [
      {
        articleId: 'a4',
        page: 1,
        text: '第一段先介绍背景。自注意力机制能够直接建模任意两个位置之间的'
      },
      {
        articleId: 'a4',
        page: 2,
        text: '长距离依赖关系。这使得大规模并行训练成为可能。'
      }
    ];

    const slices = buildAlignedPageSlices(pages);
    expect(slices[0].translateText).toBe(
      '第一段先介绍背景。自注意力机制能够直接建模任意两个位置之间的长距离依赖关系。'
    );
    expect(slices[0].carriedFromNext).toBe('长距离依赖关系。');
    expect(slices[1].absorbedFromStart).toBe('长距离依赖关系。');
    expect(slices[1].translateText).toBe('这使得大规模并行训练成为可能。');
    expect(reconstructAlignedSourceText(slices[0])).toBe(slices[0].translateText);
    expect(reconstructAlignedSourceText(slices[1])).toBe(slices[1].translateText);
  });

  it('does NOT stitch when the next page begins with an independent chapter heading or list item', () => {
    expect(
      extractLeadingSentenceFragment('# Chapter 2: Methods\nWe propose a framework.', { hyphenated: false })
    ).toBeNull();
    expect(
      extractLeadingSentenceFragment('2.1 Experimental Setup\nAll models are trained for 10 epochs.', { hyphenated: false })
    ).toBeNull();
    expect(
      extractLeadingSentenceFragment('第二章 实验设计\n我们在三个数据集上进行评测。', { hyphenated: false })
    ).toBeNull();
    expect(
      extractLeadingSentenceFragment('- First bullet item\n- Second bullet item', { hyphenated: false })
    ).toBeNull();

    const pages: MaterialPage[] = [
      { articleId: 'a5', page: 1, text: 'Some caption without terminal punctuation' },
      { articleId: 'a5', page: 2, text: '2. Related Work\nEarlier papers focused on recurrent networks.' }
    ];
    const slices = buildAlignedPageSlices(pages);
    expect(slices[0].carriedFromNext).toBeUndefined();
    expect(slices[0].translateText).toBe('Some caption without terminal punctuation');
    expect(slices[1].absorbedFromStart).toBeUndefined();
    expect(slices[1].translateText).toBe('2. Related Work\nEarlier papers focused on recurrent networks.');
  });

  it('handles consecutive cross-page breaks (3 pages), empty pages, and single-page inputs stably', () => {
    const consecutive: MaterialPage[] = [
      { articleId: 'a6', page: 1, text: 'Sentence one begins on page one and' },
      { articleId: 'a6', page: 2, text: 'ends on page two. Sentence two starts on page two and' },
      { articleId: 'a6', page: 3, text: 'finishes on page three. Final sentence.' }
    ];
    const slices = buildAlignedPageSlices(consecutive);
    expect(slices.map((s) => s.translateText)).toEqual([
      'Sentence one begins on page one and ends on page two.',
      'Sentence two starts on page two and finishes on page three.',
      'Final sentence.'
    ]);

    // Empty middle page (e.g., full-page figure) does not crash or corrupt page numbers
    const withBlank = buildAlignedPageSlices([
      { articleId: 'a7', page: 1, text: 'Unfinished text before figure' },
      { articleId: 'a7', page: 2, text: '   ' },
      { articleId: 'a7', page: 3, text: 'Resumes on page three.' }
    ]);
    expect(withBlank).toHaveLength(3);
    expect(withBlank[1].translateText).toBe('');

    // Single page & empty list
    expect(buildAlignedPageSlices([])).toEqual([]);
    const single = buildAlignedPageSlices([{ articleId: 'a8', page: 1, text: 'Only one page' }]);
    expect(single).toHaveLength(1);
    expect(single[0].translateText).toBe('Only one page');
  });
});

describe('buildVirtualPagesFromBlocks', () => {
  it('splits English and Chinese web/text blocks into balanced virtual pages respecting paragraphs', () => {
    const enPara = (idx: number) =>
      `Paragraph ${idx} ` + Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ') + '.';
    const enBlocks: Block[] = [
      { type: 'h1', text: 'Introduction' },
      { type: 'p', text: enPara(1) },
      { type: 'p', text: enPara(2) },
      { type: 'p', text: enPara(3) },
      { type: 'p', text: enPara(4) },
      { type: 'h2', text: 'Analysis' },
      { type: 'p', text: enPara(5) },
      { type: 'p', text: enPara(6) }
    ];

    const enPages = buildVirtualPagesFromBlocks(enBlocks, 450);
    expect(enPages.length).toBeGreaterThanOrEqual(2);
    expect(enPages.map((p) => p.page)).toEqual(enPages.map((_, i) => i + 1));
    // All text preserved without dropping any paragraph
    const joined = enPages.map((p) => p.text).join('\n\n');
    for (let i = 1; i <= 6; i++) {
      expect(joined).toContain(`Paragraph ${i}`);
    }

    // Chinese text (~900 CJK chars per page when targetWordsPerPage = 450)
    const zhPara = (idx: number) => `第${idx}段：` + '深度学习模型在自然语言处理任务中表现出色。'.repeat(25); // ~500 CJK chars
    const zhBlocks: Block[] = [
      { type: 'p', text: zhPara(1) },
      { type: 'p', text: zhPara(2) },
      { type: 'p', text: zhPara(3) },
      { type: 'p', text: zhPara(4) }
    ];
    const zhPages = buildVirtualPagesFromBlocks(zhBlocks, 450);
    expect(zhPages.length).toBeGreaterThanOrEqual(2);
    expect(zhPages[0].page).toBe(1);
  });
});

describe('cloneAndAlignTranslateArticle, continueAlignedTranslation, retranslateAlignedPage & exportAlignedMarkdown', () => {
  it('clones PDF with zero-copy blob fallback, stitches cross-page text, preserves original untouched, and supports cache + retranslate + export + safe delete', async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]).buffer;
    const orig = await createArticle(
      {
        title: 'Attention Paper',
        kind: 'pdf',
        spaceId: 'space-ai',
        sourceType: 'article',
        blocks: [
          { type: 'p', text: 'Page 1 content with trans-' },
          { type: 'p', text: 'former models. Page 2 remainder.' }
        ]
      },
      {
        blob: {
          mimeType: 'application/pdf',
          data: pdfBytes,
          size: pdfBytes.byteLength,
          fileName: 'attention.pdf'
        },
        pages: [
          { page: 1, text: 'Modern NLP uses trans-' },
          { page: 2, text: 'former models for scaling. Second page content.' },
          { page: 3, text: 'Final conclusion sentence.' }
        ]
      }
    );

    const seenUserPrompts: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { messages: Array<{ role: string; content: string }> };
      const userContent = parsed.messages[1]?.content ?? '';
      seenUserPrompts.push(userContent);
      const excerpt = userContent.includes('Translate the following excerpt:')
        ? userContent.split('Translate the following excerpt:').pop() ?? ''
        : userContent;
      if (excerpt.includes('transformer models for scaling.')) {
        return makeSseResponse(['现代自然语言处理使用 ', 'Transformer 模型进行扩展。']);
      }
      if (excerpt.includes('Second page content.')) {
        return makeJsonResponse('第二页正文内容。');
      }
      return makeSseResponse(['最终结论句。']);
    });
    vi.stubGlobal('fetch', fetchMock);

    const progressEvents: AlignedTranslationProgress[] = [];
    const copy = await cloneAndAlignTranslateArticle(orig.id, {
      direction: 'en-zh',
      onProgress: (p) => progressEvents.push(p)
    });

    // 1. Original material is 100% untouched.
    const reloadedOrig = await getArticle(orig.id);
    expect(reloadedOrig?.title).toBe('Attention Paper');
    expect(reloadedOrig?.alignedPages).toBeUndefined();
    expect(reloadedOrig?.sourceArticleId).toBeUndefined();
    expect((await getArticlePages(orig.id)).map((p) => p.text)).toEqual([
      'Modern NLP uses trans-',
      'former models for scaling. Second page content.',
      'Final conclusion sentence.'
    ]);

    // 2. Copy metadata & zero-copy PDF blob fallback.
    expect(copy.id).not.toBe(orig.id);
    expect(copy.title).toBe('Attention Paper（中文对齐译本）');
    expect(copy.sourceArticleId).toBe(orig.id);
    expect(copy.translationDirection).toBe('en-zh');
    expect(copy.spaceId).toBe('space-ai');
    expect(copy.sourceType).toBe('article');
    expect(copy.hasBlob).toBe(true);
    expect(copy.pageCount).toBe(3);
    expect(copy.lastPage).toBe(1);
    expect(copy.studyStatus).toBe('not_started');

    // No duplicate blob stored under copy.id, yet getArticleBlob(copy.id) resolves to orig's blob!
    expect(await db.materialBlobs.get(copy.id)).toBeUndefined();
    const resolvedBlob = await getArticleBlob(copy.id);
    expect(resolvedBlob?.articleId).toBe(orig.id);
    expect(resolvedBlob?.size).toBe(pdfBytes.byteLength);

    // 3. Stitched texts were translated and contextBefore was passed for page 2+.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(seenUserPrompts[0]).toContain('Modern NLP uses transformer models for scaling.');
    expect(seenUserPrompts[1]).toContain('Preceding context');
    expect(seenUserPrompts[1]).toContain('Second page content.');
    expect(seenUserPrompts[1]).not.toContain('Translate the following excerpt:\nformer models');

    // 4. Per-page aligned records & rawMarkdown persisted accurately.
    expect(copy.alignedPages).toHaveLength(3);
    expect(copy.alignedPages?.[0]).toMatchObject({
      page: 1,
      status: 'done',
      hyphenJoined: true,
      carriedFromNext: 'former models for scaling.',
      translatedText: '现代自然语言处理使用 Transformer 模型进行扩展。'
    });
    expect(copy.alignedPages?.[1]).toMatchObject({
      page: 2,
      status: 'done',
      absorbedFromStart: 'former models for scaling.',
      translatedText: '第二页正文内容。'
    });
    expect(copy.alignedPages?.[2]).toMatchObject({
      page: 3,
      status: 'done',
      translatedText: '最终结论句。'
    });
    expect(copy.rawMarkdown).toContain('## 第 1 页');
    expect(copy.rawMarkdown).toContain('## 第 2 页');
    expect(copy.rawMarkdown).toContain('## 第 3 页');

    // Progress notifications reached completed status with stitchedCount = 1.
    const lastProgress = progressEvents[progressEvents.length - 1];
    expect(lastProgress).toMatchObject({
      copyArticleId: copy.id,
      totalPages: 3,
      completedPages: 3,
      failedPages: 0,
      stitchedCount: 1,
      status: 'completed'
    });

    // Timeline material_import event was recorded.
    const importEvents = await db.timelineEvents.where('articleId').equals(copy.id).toArray();
    expect(importEvents.some((e) => e.type === 'material_import')).toBe(true);

    // 5. Cloning again reuses shared Dexie translation cache with 0 additional fetch calls!
    const cacheProgress: AlignedTranslationProgress[] = [];
    const copy2 = await cloneAndAlignTranslateArticle(orig.id, {
      direction: 'en-zh',
      onProgress: (p) => cacheProgress.push(p)
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(cacheProgress[cacheProgress.length - 1].cachedPages).toBe(3);
    expect(copy2.alignedPages?.[0].translatedText).toBe('现代自然语言处理使用 Transformer 模型进行扩展。');

    // 6. Single-page forced retranslation streams deltas and persists updated record.
    fetchMock.mockImplementationOnce(async () => makeSseResponse(['重写后的', '第二页译文。']));
    const deltas: string[] = [];
    const retranslated = await retranslateAlignedPage(copy.id, 2, {
      onDelta: (partial) => deltas.push(partial)
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(deltas).toEqual(['重写后的', '重写后的第二页译文。']);
    expect(retranslated.translatedText).toBe('重写后的第二页译文。');
    const refreshedCopy = await getArticle(copy.id);
    expect(refreshedCopy?.alignedPages?.[1].translatedText).toBe('重写后的第二页译文。');

    // 7. Export aligned Markdown in both bilingual and translation-only modes.
    const mdBilingual = exportAlignedMarkdown(refreshedCopy!, 'bilingual');
    expect(mdBilingual).toContain('# Attention Paper（中文对齐译本）');
    expect(mdBilingual).toContain('## 第 1 页');
    expect(mdBilingual).toContain('### 原文');
    expect(mdBilingual).toContain('### 译文');
    expect(mdBilingual).toContain('含连字符断词合并');
    expect(mdBilingual).toContain('已自动并入第 1 页完整翻译');

    const mdTransOnly = exportAlignedMarkdown(refreshedCopy!, 'translation');
    expect(mdTransOnly).toContain('## 第 2 页');
    expect(mdTransOnly).toContain('重写后的第二页译文。');
    expect(mdTransOnly).not.toContain('### 原文');

    // 8. Deleting the aligned copy must NOT touch original article or its blob!
    await deleteArticle(copy.id);
    expect(await getArticle(copy.id)).toBeUndefined();
    expect(await getArticle(orig.id)).toBeDefined();
    expect((await getArticleBlob(orig.id))?.size).toBe(pdfBytes.byteLength);
  });

  it('supports AbortSignal pause and continueAlignedTranslation resume without re-translating finished pages', async () => {
    const orig = await createArticle(
      {
        title: 'Resumable Article',
        kind: 'web',
        blocks: [
          { type: 'p', text: 'First page text completes.' },
          { type: 'p', text: 'Second page text completes.' },
          { type: 'p', text: 'Third page text completes.' }
        ]
      },
      {
        pages: [
          { page: 1, text: 'First page text completes.' },
          { page: 2, text: 'Second page text completes.' },
          { page: 3, text: 'Third page text completes.' }
        ]
      }
    );

    const controller = new AbortController();
    let callCount = 0;
    const fetchMock = vi.fn(async () => {
      callCount++;
      if (callCount === 1) return makeJsonResponse('第一页已完成。');
      if (callCount === 2) return makeJsonResponse('第二页续译完成。');
      return makeJsonResponse('第三页续译完成。');
    });
    vi.stubGlobal('fetch', fetchMock);

    const pausedEvents: AlignedTranslationProgress[] = [];
    const partialCopy = await cloneAndAlignTranslateArticle(orig.id, {
      signal: controller.signal,
      onProgress: (p) => {
        pausedEvents.push(p);
        if (p.completedPages === 1 && !controller.signal.aborted) {
          controller.abort();
        }
      }
    });

    expect(callCount).toBe(1);
    expect(pausedEvents[pausedEvents.length - 1].status).toBe('paused');
    expect(partialCopy.alignedPages?.map((p) => p.status)).toEqual(['done', 'pending', 'pending']);
    expect(partialCopy.alignedPages?.[0].translatedText).toBe('第一页已完成。');

    // Resume from checkpoint: only pages 2 & 3 should call fetch.
    const resumedEvents: AlignedTranslationProgress[] = [];
    const completedCopy = await continueAlignedTranslation(partialCopy.id, {
      onProgress: (p) => resumedEvents.push(p)
    });

    expect(callCount).toBe(3);
    expect(resumedEvents[resumedEvents.length - 1]).toMatchObject({
      status: 'completed',
      completedPages: 3,
      failedPages: 0
    });
    expect(completedCopy.alignedPages?.map((p) => p.translatedText)).toEqual([
      '第一页已完成。',
      '第二页续译完成。',
      '第三页续译完成。'
    ]);
  });

  it('auto-paginates web/text articles without materialPages via virtual paging', async () => {
    const bigPara = (idx: number) =>
      `Section ${idx}: ` + Array.from({ length: 260 }, (_, i) => `token${i}`).join(' ') + '.';
    const webArticle = await createArticle({
      title: 'Long Web Essay',
      kind: 'web',
      blocks: [
        { type: 'p', text: bigPara(1) },
        { type: 'p', text: bigPara(2) },
        { type: 'p', text: bigPara(3) }
      ]
    });

    let pageCounter = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => makeJsonResponse(`虚拟分页译文 ${++pageCounter}`))
    );

    const copy = await cloneAndAlignTranslateArticle(webArticle.id, { direction: 'en-zh' });
    expect(copy.pageCount).toBeGreaterThanOrEqual(2);
    expect(copy.alignedPages?.length).toBe(copy.pageCount);
    expect((await getArticlePages(copy.id)).length).toBe(copy.pageCount);
    expect(copy.alignedPages?.every((p) => p.status === 'done')).toBe(true);
  });

  it('halts immediately on no-key or hard budget limit error to prevent error avalanche', async () => {
    const orig = await createArticle(
      {
        title: 'Multi Page Doc',
        kind: 'text',
        blocks: [{ type: 'p', text: 'Page 1' }]
      },
      {
        pages: [
          { page: 1, text: 'Page one.' },
          { page: 2, text: 'Page two.' },
          { page: 3, text: 'Page three.' }
        ]
      }
    );

    // Case 1: no-key
    setAiSettings(null);
    const noKeyEvents: AlignedTranslationProgress[] = [];
    const copyNoKey = await cloneAndAlignTranslateArticle(orig.id, {
      onProgress: (p) => noKeyEvents.push(p)
    });
    expect(noKeyEvents[noKeyEvents.length - 1].status).toBe('error');
    expect(copyNoKey.alignedPages?.map((p) => p.status)).toEqual(['error', 'pending', 'pending']);

    // Case 2: hard budget limit exceeded
    setAiSettings({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test-budget',
      model: 'gpt-align-test'
    });
    await db.aiUsageLogs.add({
      id: 'usage-max',
      providerId: 'legacy',
      model: 'gpt-align-test',
      feature: 'bilingual',
      promptTokens: 500,
      completionTokens: 500,
      totalTokens: 1000,
      estimatedCostUsd: 0.01,
      success: true,
      createdAt: Date.now()
    });
    setAiBudget({
      enabled: true,
      dailyTokenLimit: 100,
      hardStop: true
    });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const budgetEvents: AlignedTranslationProgress[] = [];
    const copyBudget = await cloneAndAlignTranslateArticle(orig.id, {
      onProgress: (p) => budgetEvents.push(p)
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(budgetEvents[budgetEvents.length - 1].status).toBe('error');
    expect(copyBudget.alignedPages?.map((p) => p.status)).toEqual(['error', 'pending', 'pending']);
  });
});

describe('pairAlignedParagraphs', () => {
  it('pairs equal-length paragraphs 1:1 for both blank-line and single-newline separated texts', () => {
    const orig = [
      'First paragraph introduces the research question clearly.',
      'Second paragraph explains the model architecture in detail.',
      'Third paragraph summarizes empirical gains across benchmarks.'
    ].join('\n\n');
    const trans = [
      '第一段清晰地介绍了研究问题。',
      '第二段详细阐释了模型架构。',
      '第三段总结了各基准上的实证提升。'
    ].join('\n\n');

    const pairs = pairAlignedParagraphs(orig, trans);
    expect(pairs).toHaveLength(3);
    expect(pairs.map((p) => p.index)).toEqual([0, 1, 2]);
    expect(pairs[0]).toEqual({
      index: 0,
      original: 'First paragraph introduces the research question clearly.',
      translated: '第一段清晰地介绍了研究问题。'
    });
    expect(pairs[2]).toEqual({
      index: 2,
      original: 'Third paragraph summarizes empirical gains across benchmarks.',
      translated: '第三段总结了各基准上的实证提升。'
    });

    // Single-newline compatibility when line counts match
    const singleOrig = 'Introduction\nThis paper explores neural scaling.\nResults confirm the hypothesis.';
    const singleTrans = '引言\n本文探索神经网络缩放规律。\n实验结果证实了该假设。';
    const singlePairs = pairAlignedParagraphs(singleOrig, singleTrans);
    expect(singlePairs).toHaveLength(3);
    expect(singlePairs[0]).toMatchObject({ original: 'Introduction', translated: '引言', isHeading: true });
    expect(singlePairs[1]).toEqual({
      index: 1,
      original: 'This paper explores neural scaling.',
      translated: '本文探索神经网络缩放规律。'
    });
  });

  it('dynamically groups extra Chinese paragraphs when translation splits a long English paragraph', () => {
    const orig = [
      'Short opening sentence for context.',
      'This is a much longer middle paragraph that discusses attention heads, positional encodings, residual connections, layer normalization, and feed-forward sublayers working together to capture long-range dependencies across sequences.',
      'Short closing sentence.'
    ].join('\n\n');
    const trans = [
      '简短的开篇背景句。',
      '这是一段较长的中间段落前半部分，讨论注意力头、位置编码以及残差连接如何协同工作。',
      '后半部分继续分析层归一化与前馈子层，共同捕捉序列中的长距离依赖关系。',
      '简短的结尾句。'
    ].join('\n\n');

    const pairs = pairAlignedParagraphs(orig, trans);
    expect(pairs).toHaveLength(3);
    expect(pairs[0].original).toBe('Short opening sentence for context.');
    expect(pairs[0].translated).toBe('简短的开篇背景句。');
    expect(pairs[1].translated).toContain('前半部分');
    expect(pairs[1].translated).toContain('后半部分');
    expect(pairs[2].original).toBe('Short closing sentence.');
    expect(pairs[2].translated).toBe('简短的结尾句。');
  });

  it('dynamically groups extra English paragraphs when translation merges adjacent paragraphs', () => {
    const orig = [
      'Opening context establishes the core motivation behind the study.',
      'First detail covers dataset curation and deduplication steps.',
      'Second detail covers tokenization and vocabulary sizing.',
      'Final takeaway points toward future multimodal extensions.'
    ].join('\n\n');
    const trans = [
      '开篇背景确立了本研究的核心动机。',
      '核心细节涵盖数据集整理、去重步骤，以及分词与词表规模设定等关键实现环节。',
      '最终结论指向未来的多模态扩展方向。'
    ].join('\n\n');

    const pairs = pairAlignedParagraphs(orig, trans);
    expect(pairs).toHaveLength(3);
    expect(pairs[0].original).toBe('Opening context establishes the core motivation behind the study.');
    expect(pairs[1].original).toContain('First detail covers dataset curation');
    expect(pairs[1].original).toContain('Second detail covers tokenization');
    expect(pairs[2].original).toBe('Final takeaway points toward future multimodal extensions.');
    expect(pairs[2].translated).toBe('最终结论指向未来的多模态扩展方向。');
  });

  it('handles empty inputs and one-sided empty text gracefully', () => {
    expect(pairAlignedParagraphs('', '')).toEqual([]);
    expect(pairAlignedParagraphs('   \n\n  ', '\t\n')).toEqual([]);

    const onlyOrig = pairAlignedParagraphs('Introduction\n\nOnly source exists here.', '');
    expect(onlyOrig).toHaveLength(2);
    expect(onlyOrig[0]).toEqual({ index: 0, original: 'Introduction', translated: '', isHeading: true });
    expect(onlyOrig[1]).toEqual({ index: 1, original: 'Only source exists here.', translated: '' });

    const onlyTrans = pairAlignedParagraphs('', '## 摘要\n\n这里仅有译文段落。');
    expect(onlyTrans).toHaveLength(2);
    expect(onlyTrans[0]).toEqual({ index: 0, original: '', translated: '## 摘要', isHeading: true });
    expect(onlyTrans[1]).toEqual({ index: 1, original: '', translated: '这里仅有译文段落。' });
  });

  it('detects Markdown headings and short standalone headings without misclassifying prose or lists', () => {
    const orig = [
      '# Attention Is All You Need',
      '2.1 Scaled Dot-Product Attention',
      'Why Memory Consolidation Matters',
      'The experiments show consistent accuracy improvements over recurrent baselines.',
      '- First item without period'
    ].join('\n\n');
    const trans = [
      '# 注意力就是你所需要的一切',
      '2.1 缩放点积注意力',
      '为什么记忆巩固很重要',
      '实验表明，相比循环基线模型，准确率获得了一致提升。',
      '- 第一条无句号列表项'
    ].join('\n\n');

    const pairs = pairAlignedParagraphs(orig, trans);
    expect(pairs).toHaveLength(5);
    expect(pairs[0].isHeading).toBe(true);
    expect(pairs[1].isHeading).toBe(true);
    expect(pairs[2].isHeading).toBe(true);
    expect(pairs[3].isHeading).toBeUndefined();
    expect(pairs[4].isHeading).toBeUndefined();
  });

  it('preserves 100% of characters on both sides without losing a single word across mismatched counts', () => {
    const origParas = [
      '## 1. Background',
      'Alpha beta gamma delta epsilon zeta eta theta iota kappa.',
      'Lambda mu nu xi omicron pi rho sigma tau upsilon.',
      'Phi chi psi omega one two three four five six.',
      'Seven eight nine ten eleven twelve thirteen fourteen.',
      'Fifteen sixteen seventeen eighteen nineteen twenty.'
    ];
    const transParas = [
      '## 1. 研究背景',
      '第一组中文译文合并了前两段内容，完整覆盖所有希腊字母概念。',
      '第二组中文译文对应中间段落与数字序列。',
      '第三组中文译文总结末尾内容。'
    ];

    const pairs = pairAlignedParagraphs(origParas.join('\n\n'), transParas.join('\n\n'));
    expect(pairs.length).toBe(transParas.length);
    expect(pairs[0].isHeading).toBe(true);

    const normalizeChars = (s: string) => s.replace(/\s+/g, '');
    const joinedOrig = pairs.map((p) => p.original).join('\n\n');
    const joinedTrans = pairs.map((p) => p.translated).join('\n\n');
    expect(normalizeChars(joinedOrig)).toBe(normalizeChars(origParas.join('\n\n')));
    expect(normalizeChars(joinedTrans)).toBe(normalizeChars(transParas.join('\n\n')));

    // Also verify reverse direction (more translated than original)
    const revPairs = pairAlignedParagraphs(transParas.join('\n\n'), origParas.join('\n\n'));
    expect(revPairs.length).toBe(transParas.length);
    expect(normalizeChars(revPairs.map((p) => p.original).join('\n\n'))).toBe(
      normalizeChars(transParas.join('\n\n'))
    );
    expect(normalizeChars(revPairs.map((p) => p.translated).join('\n\n'))).toBe(
      normalizeChars(origParas.join('\n\n'))
    );
  });
});

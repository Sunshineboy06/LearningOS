import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { db } from './db';
import {
  ensureSamplePdfArticle,
  getArticle,
  getArticleBlob,
  getArticlePages,
  listArticles
} from './articles';

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  vi.stubEnv('VITE_LO_BETA', '1');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.clear();
  await Promise.all(db.tables.map((table) => table.clear()));
});

describe('bundled Beta sample PDF', () => {
  it('seeds the multi-page PDF once with its original blob and page text', async () => {
    const pdf = await readFile(resolve(process.cwd(), 'public/samples/learning-os-sample.pdf'));
    const fetchMock = vi.fn(async () =>
      new Response(pdf, { status: 200, headers: { 'Content-Type': 'application/pdf' } })
    );
    vi.stubGlobal('fetch', fetchMock);

    await ensureSamplePdfArticle();
    await ensureSamplePdfArticle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const list = await listArticles();
    expect(list).toHaveLength(1);
    const summary = list[0];
    expect(summary).toMatchObject({
      kind: 'pdf',
      title: 'Small Habits, Strong Memory',
      siteName: '示例 PDF',
      builtIn: true,
      hasBlob: true,
      pageCount: 3,
      studyStatus: 'not_started'
    });
    expect(summary.wordCount).toBeGreaterThan(100);

    const blob = await getArticleBlob(summary.id);
    expect(blob?.mimeType).toBe('application/pdf');
    expect(blob?.data.byteLength).toBe(pdf.byteLength);

    const pages = await getArticlePages(summary.id);
    expect(pages.map((page) => page.page)).toEqual([1, 2, 3]);
    expect(pages[0].blocks?.[0]).toMatchObject({
      type: 'h1',
      text: 'Small Habits, Strong Memory'
    });
    expect(pages[2].text).toContain('sample PDF');

    const full = await getArticle(summary.id);
    expect(full?.blocks.length).toBeGreaterThan(8);
    expect(full?.builtIn).toBe(true);
  });

  it('does nothing outside Beta', async () => {
    vi.stubEnv('VITE_LO_BETA', '0');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await ensureSamplePdfArticle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await listArticles()).toEqual([]);
  });
});

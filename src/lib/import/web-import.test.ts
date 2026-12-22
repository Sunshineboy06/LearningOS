import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../storage/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../storage/api')>();
  return {
    ...actual,
    request: http.request,
    token: () => 'test-token'
  };
});

import { db } from '../db';
import { getArticle, listArticles } from '../articles';
import { importFromUrl } from './index';

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  http.request.mockReset();
});

afterEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
});

describe('desktop URL import', () => {
  it('imports a Markdown file link through the file parser and keeps its final URL', async () => {
    const body = new TextEncoder().encode('# Reading Notes\n\nA short **note** for testing.');
    http.request.mockResolvedValue(
      new Response(body, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'x-lo-file-name': encodeURIComponent('notes.md'),
          'x-lo-web-url': encodeURIComponent('https://example.test/docs/notes.md'),
          'x-lo-source-type': 'text/markdown'
        }
      })
    );

    const article = await importFromUrl('https://example.test/docs/notes.md');
    expect(http.request).toHaveBeenCalledWith(
      '/web-import',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ url: 'https://example.test/docs/notes.md' })
      })
    );
    expect(article).toMatchObject({
      kind: 'markdown',
      source: 'https://example.test/docs/notes.md'
    });
    expect(article.blocks.some((block) => block.text.includes('Reading Notes'))).toBe(true);
    expect(article.blocks.some((block) => block.text.includes('short note'))).toBe(true);
    expect((await getArticle(article.id))?.blocks.length).toBeGreaterThan(0);
    expect(await listArticles()).toHaveLength(1);
  });

  it('keeps HTML webpage extraction working for JSON responses', async () => {
    const html =
      '<!doctype html><html><head><title>Wetlands</title></head><body><article>' +
      '<h1>Wetlands</h1><p>' + 'Reading about wetlands is useful. '.repeat(40) + '</p></article></body></html>';
    http.request.mockResolvedValue(
      new Response(JSON.stringify({ url: 'https://example.test/wetlands', html }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );

    const article = await importFromUrl('https://example.test/wetlands');
    expect(article.title).toContain('Wetlands');
    expect(article.kind).toBe('web');
    expect(article.source).toBe('https://example.test/wetlands');
    expect(article.blocks.length).toBeGreaterThan(0);
  });

  it('surfaces server errors as ImportError messages', async () => {
    http.request.mockRejectedValue(new Error('暂不支持这种链接类型（支持网页、PDF、DOCX、PPTX、XLSX、CSV、TXT、MD）'));
    await expect(importFromUrl('https://example.test/picture.png')).rejects.toMatchObject({
      name: 'ImportError',
      code: 'parse',
      message: expect.stringContaining('暂不支持')
    });
  });
});

it('keeps explicit reading namespace for both webpage and file link imports', async () => {
  const text='A research article about science and nature, including examples and observations. '.repeat(10);
  http.request.mockResolvedValueOnce(Response.json({html:'<article><p>'+text+'</p></article>'}));
  const web=await importFromUrl('https://example.test/page',{readingNamespace:'reading'});
  expect(web.readingNamespace).toBe('reading');
  http.request.mockResolvedValueOnce(new Response(new TextEncoder().encode(text),{headers:{
    'content-type':'application/octet-stream','x-lo-file-name':'notes.txt','x-lo-source-type':'text/plain'
  }}));
  const file=await importFromUrl('https://example.test/notes.txt',{readingNamespace:'reading'});
  expect((await getArticle(file.id))?.readingNamespace).toBe('reading');
});


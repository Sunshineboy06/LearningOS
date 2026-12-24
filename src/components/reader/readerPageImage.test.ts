import { beforeEach, describe, expect, it, vi } from 'vitest';

const lib = vi.hoisted(() => ({
  getArticlePage: vi.fn(),
  getArticleBlob: vi.fn()
}));

vi.mock('../../lib', () => lib);

import {
  clearReaderPageImageCache,
  pageNeedsImage,
  readerPageImage,
  READER_PAGE_IMAGE_TEXT_MIN
} from './readerPageImage';

const pdfBlob = {
  articleId: 'a1',
  mimeType: 'application/pdf',
  data: new Uint8Array([1, 2, 3, 4]).buffer,
  size: 4,
  updatedAt: 1,
  fileName: '概率论.pdf'
};

beforeEach(() => {
  vi.clearAllMocks();
  clearReaderPageImageCache();
});

describe('readerPageImage', () => {
  it('treats empty and sparse pages as image pages and text-rich pages as text pages', () => {
    expect(READER_PAGE_IMAGE_TEXT_MIN).toBeGreaterThan(0);
    expect(pageNeedsImage(undefined)).toBe(true);
    expect(pageNeedsImage({ articleId: 'a1', page: 1, text: '', blocks: [] })).toBe(true);
    expect(pageNeedsImage({ articleId: 'a1', page: 1, text: '', blocks: [{ type: 'h1', text: '第 24 讲 假设检验' }] })).toBe(true);
    expect(
      pageNeedsImage({
        articleId: 'a1',
        page: 2,
        text: '设总体服从正态分布，均值与方差均未知。现抽取容量为 n 的样本，构造检验统计量并给出拒绝域，说明第一类错误与第二类错误的关系。'.repeat(3),
        blocks: []
      })
    ).toBe(false);
  });

  it('does not render a page image when the page already has enough text', async () => {
    lib.getArticlePage.mockResolvedValue({
      articleId: 'a1',
      page: 3,
      text: '极限的定义：对于任意给定的正数 epsilon，总存在正整数 N，使得当 n 大于 N 时，数列项与极限值之差的绝对值小于 epsilon。'.repeat(2),
      blocks: []
    });
    const render = vi.fn(async () => 'data:image/jpeg;base64,AAAA');
    const result = await readerPageImage('a1', 3, '高数', render);
    expect(result).toEqual({ needed: false, attachment: null });
    expect(lib.getArticleBlob).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
  });

  it('does not request an image just because an OCR-cached page has short text', async () => {
    lib.getArticlePage.mockResolvedValue({
      articleId: 'a1',
      page: 4,
      text: '假设检验',
      blocks: [],
      ocr: true
    });
    const render = vi.fn(async () => 'data:image/jpeg;base64,AAAA');
    expect(await readerPageImage('a1', 4, '高数', render)).toEqual({ needed: false, attachment: null });
    expect(render).not.toHaveBeenCalled();
  });

  it('renders and caches a transient JPEG attachment for an image-only PDF page', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 396, text: '', blocks: [] });
    lib.getArticleBlob.mockResolvedValue(pdfBlob);
    const render = vi.fn(async () => 'data:image/jpeg;base64,AAAA');
    const first = await readerPageImage('a1', 396, '概率论', render);
    expect(first.needed).toBe(true);
    expect(first.attachment).toMatchObject({
      kind: 'image',
      mime: 'image/jpeg',
      dataUrl: 'data:image/jpeg;base64,AAAA',
      name: '第 396 页 · 概率论'
    });
    expect(first.attachment?.size).toBeGreaterThan(0);
    const second = await readerPageImage('a1', 396, '概率论', render);
    expect(second.attachment).toBe(first.attachment);
    expect(render).toHaveBeenCalledTimes(1);
    expect(lib.getArticleBlob).toHaveBeenCalledTimes(1);
  });

  it('reports needed but unavailable when PDF rendering fails, and skips non-PDF materials', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 7, text: '', blocks: [] });
    lib.getArticleBlob.mockResolvedValue({ ...pdfBlob, mimeType: 'text/plain' });
    expect(await readerPageImage('a1', 7)).toEqual({ needed: false, attachment: null });

    clearReaderPageImageCache();
    lib.getArticleBlob.mockResolvedValue(pdfBlob);
    const render = vi.fn(async () => {
      throw new Error('render failed');
    });
    expect(await readerPageImage('a1', 8, undefined, render)).toEqual({ needed: true, attachment: null });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const lib = vi.hoisted(() => {
  class AiError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
      this.name = 'AiError';
    }
  }
  return {
    AiError,
    getArticlePage: vi.fn(),
    getArticleBlob: vi.fn(),
    recognizeImageText: vi.fn(),
    saveArticlePageOcr: vi.fn()
  };
});

vi.mock('../../lib', () => lib);

import { clearReaderPageImageCache } from './readerPageImage';
import { needsVisualFallback, prepareReaderPageContext } from './readerPageOcr';

const pdfBlob = {
  articleId: 'a1',
  mimeType: 'application/pdf',
  data: new Uint8Array([1, 2, 3, 4]).buffer,
  size: 4,
  updatedAt: 1,
  fileName: '概率论.pdf'
};
const longOcr =
  '设总体服从正态分布，原假设与备择假设如下。样本均值用于构造检验统计量，并根据显著性水平确定拒绝域。请写出检验步骤、统计量分布和最终结论。'.repeat(3);
const jpegDataUrl = 'data:image/jpeg;base64,AAAA';

function renderPage() {
  return vi.fn(async () => jpegDataUrl);
}

beforeEach(() => {
  vi.clearAllMocks();
  clearReaderPageImageCache();
  lib.getArticleBlob.mockResolvedValue(pdfBlob);
  lib.saveArticlePageOcr.mockResolvedValue(undefined);
});

describe('needsVisualFallback', () => {
  it('keeps images for visual questions, short text and uncertain OCR', () => {
    expect(needsVisualFallback(longOcr, '详细解答这道题')).toBe(false);
    expect(needsVisualFallback(longOcr, '请解释图中曲线的含义')).toBe(true);
    expect(needsVisualFallback('假设检验', '详细解答这道题')).toBe(true);
    expect(needsVisualFallback(`${longOcr} [?] 内容 [?]`, '详细解答这道题')).toBe(true);
  });
});

describe('prepareReaderPageContext', () => {
  it('OCRs an image-only PDF page once and saves the text cache', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 396, text: '', blocks: [] });
    lib.recognizeImageText.mockResolvedValue({ text: longOcr });
    const render = renderPage();
    const result = await prepareReaderPageContext('a1', 396, '详细解答ppt中的题目', {
      title: '概率论',
      render
    });
    expect(result).toEqual({ attachment: null, ocrUsed: true });
    expect(render).toHaveBeenCalledTimes(1);
    const [image, options] = lib.recognizeImageText.mock.calls[0];
    expect(image).toBeInstanceOf(Blob);
    expect(image.type).toBe('image/jpeg');
    expect(options).toMatchObject({ hint: '《概率论》第 396 页课件截图' });
    expect(lib.saveArticlePageOcr).toHaveBeenCalledWith('a1', 396, longOcr);
  });

  it('reuses cached OCR text for later questions without rendering or calling OCR', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 396, text: longOcr, blocks: [], ocr: true });
    const render = renderPage();
    const result = await prepareReaderPageContext('a1', 396, '再把这道题检查一遍', {
      title: '概率论',
      render
    });
    expect(result).toEqual({ attachment: null, ocrCached: true });
    expect(render).not.toHaveBeenCalled();
    expect(lib.getArticleBlob).not.toHaveBeenCalled();
    expect(lib.recognizeImageText).not.toHaveBeenCalled();
  });

  it('keeps the page image for cached OCR pages when the question needs a visual', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 396, text: longOcr, blocks: [], ocr: true });
    const render = renderPage();
    const result = await prepareReaderPageContext('a1', 396, '请解释图中曲线的含义', {
      title: '概率论',
      render
    });
    expect(result.ocrCached).toBe(true);
    expect(result.attachment).toMatchObject({ kind: 'image', mime: 'image/jpeg', dataUrl: jpegDataUrl });
    expect(render).toHaveBeenCalledTimes(1);
    expect(lib.recognizeImageText).not.toHaveBeenCalled();
  });

  it('uses the selected text to decide whether a cached OCR page still needs its image', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 396, text: longOcr, blocks: [], ocr: true });
    const render = renderPage();
    const result = await prepareReaderPageContext('a1', 396, '这一步怎么来的', {
      title: '概率论',
      selection: '请结合图中曲线说明这一步',
      render
    });
    expect(result.ocrCached).toBe(true);
    expect(result.attachment).not.toBeNull();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('still attaches the image when OCR text is too short or rendering fails', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 396, text: '', blocks: [] });
    lib.recognizeImageText.mockResolvedValueOnce({ text: '假设检验' });
    const render = renderPage();
    const short = await prepareReaderPageContext('a1', 396, '详细解答这道题', { render });
    expect(short.ocrUsed).toBe(true);
    expect(short.attachment).not.toBeNull();
    expect(lib.saveArticlePageOcr).toHaveBeenCalledWith('a1', 396, '假设检验');

    clearReaderPageImageCache();
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 397, text: '', blocks: [] });
    lib.recognizeImageText.mockRejectedValueOnce(new lib.AiError('http', '模型不支持图片'));
    const failed = await prepareReaderPageContext('a1', 397, '详细解答这道题', { render });
    expect(failed.attachment).not.toBeNull();
    expect(failed.warning).toContain('文字识别失败');
    expect(lib.saveArticlePageOcr).toHaveBeenCalledTimes(1);
  });

  it('propagates cancellation while OCR is running', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 396, text: '', blocks: [] });
    const controller = new AbortController();
    lib.recognizeImageText.mockImplementationOnce(async () => {
      controller.abort();
      throw new lib.AiError('aborted', '请求已取消');
    });
    await expect(
      prepareReaderPageContext('a1', 396, '详细解答这道题', { render: renderPage(), signal: controller.signal })
    ).rejects.toMatchObject({ code: 'aborted' });
    expect(lib.saveArticlePageOcr).not.toHaveBeenCalled();
  });

  it('describes an image page when the PDF exists but cannot be rendered', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 5, text: '', blocks: [] });
    const result = await prepareReaderPageContext('a1', 5, '这页讲了什么', {
      render: vi.fn(async () => null)
    });
    expect(result.attachment).toBeNull();
    expect(result.warning).toContain('没能读取页面图片');
  });

  it('stays silent for a non-PDF page with no stored blob', async () => {
    lib.getArticlePage.mockResolvedValue({ articleId: 'a1', page: 1, text: '', blocks: [] });
    lib.getArticleBlob.mockResolvedValue(undefined);
    expect(await prepareReaderPageContext('a1', 1, '讲了什么')).toEqual({ attachment: null });
  });
});
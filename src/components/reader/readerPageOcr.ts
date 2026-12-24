import {
  AiError,
  getArticleBlob,
  getArticlePage,
  recognizeImageText,
  saveArticlePageOcr,
  type ChatAttachment,
  type ImageOcrOptions,
  type MaterialPage
} from '../../lib';
import {
  materialPageText,
  READER_PAGE_IMAGE_TEXT_MIN,
  readerPageAttachment,
  type PdfPageRenderer
} from './readerPageImage';

export const READER_PAGE_OCR_FALLBACK_TEXT_MIN = 80;
const VISUAL_QUESTION =
  /(?:看图|图中|图里|图示|图表|示意图|流程图|曲线|坐标|几何|表格|图片|图像|画图|画一下|照片|截图|这[张幅个]图|什么图|图(?:讲|说|显|画|中))/;
const UNCERTAIN_TEXT = /\[\?\]|【\?】|（\?）|\(\?\)/g;

export type PageRecognizer = (
  image: Blob,
  options?: ImageOcrOptions
) => Promise<{ text: string }>;

export interface ReaderPageContextOptions {
  title?: string;
  signal?: AbortSignal;
  /** Selected material text; visual cues inside the selection can trigger an image fallback. */
  selection?: string;
  /** Test seams; production uses pdf.js rendering and the configured vision/OCR model. */
  render?: PdfPageRenderer;
  recognize?: PageRecognizer;
}

export interface ReaderPageContextResult {
  attachment: ChatAttachment | null;
  /** True when this turn recognized the page and cached its text. */
  ocrUsed?: boolean;
  /** True when the page already had OCR-cached text before this turn. */
  ocrCached?: boolean;
  warning?: string;
}

/** Complex or sparse OCR pages keep the image alongside text so formulas and figures stay readable. */
export function needsVisualFallback(text: string, question: string): boolean {
  if (VISUAL_QUESTION.test(question)) return true;
  if (text.replace(/\s+/g, '').length < READER_PAGE_OCR_FALLBACK_TEXT_MIN) return true;
  return (text.match(UNCERTAIN_TEXT) ?? []).length >= 2;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const match = /^data:([^;,]+)(;base64)?,(.*)$/i.exec(dataUrl);
    if (!match || !match[2]) return null;
    const binary = atob(match[3]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: match[1] || 'image/jpeg' });
  } catch {
    return null;
  }
}

/**
 * Resolves the current PDF page into text for chat. Image-only pages are rendered, OCR'd once and
 * saved to `materialPages` so later questions use the text cache; sparse or visual questions still
 * carry the page image as a fallback. If OCR is unavailable the rendered image is attached directly.
 */
export async function prepareReaderPageContext(
  articleId: string,
  page: number,
  question: string,
  options: ReaderPageContextOptions = {}
): Promise<ReaderPageContextResult> {
  if (!articleId || !Number.isInteger(page) || page < 1) return { attachment: null };
  let materialPage: MaterialPage | undefined;
  try {
    materialPage = await getArticlePage(articleId, page);
  } catch {
    materialPage = undefined;
  }
  const text = materialPageText(materialPage);
  const ocrCached = materialPage?.ocr === true;
  const hasText = ocrCached || text.length >= READER_PAGE_IMAGE_TEXT_MIN;
  const visualQuestion = options.selection ? `${question}\n${options.selection}` : question;

  if (hasText) {
    if (!needsVisualFallback(text, visualQuestion)) return { attachment: null, ocrCached };
    const attachment = await readerPageAttachment(articleId, page, options.title, options.render);
    return { attachment, ocrCached };
  }

  const attachment = await readerPageAttachment(articleId, page, options.title, options.render);
  if (!attachment?.dataUrl) {
    let hasPdf = false;
    try {
      const blob = await getArticleBlob(articleId);
      hasPdf = Boolean(blob && /pdf/i.test(blob.mimeType));
    } catch {
      hasPdf = false;
    }
    return hasPdf
      ? { attachment: null, warning: `第 ${page} 页看起来是图片课件，但没能读取页面图片，回答可能不完整。` }
      : { attachment: null };
  }
  if (options.signal?.aborted) throw new AiError('aborted', '已停止');
  const blob = dataUrlToBlob(attachment.dataUrl);
  if (!blob) {
    return { attachment, warning: `第 ${page} 页文字识别暂不可用，已直接附带页面截图回答。` };
  }

  const recognize = options.recognize ?? recognizeImageText;
  let ocrText = '';
  try {
    const result = await recognize(blob, {
      signal: options.signal,
      hint: options.title ? `《${options.title}》第 ${page} 页课件截图` : `第 ${page} 页课件截图`
    });
    ocrText = result.text.trim();
  } catch (error) {
    if (options.signal?.aborted || (error instanceof AiError && error.code === 'aborted')) {
      throw new AiError('aborted', '已停止');
    }
  }
  if (!ocrText) {
    return { attachment, warning: `第 ${page} 页文字识别失败，已直接附带页面截图回答。` };
  }
  if (options.signal?.aborted) throw new AiError('aborted', '已停止');

  let saved = false;
  try {
    await saveArticlePageOcr(articleId, page, ocrText);
    saved = true;
  } catch {
    saved = false;
  }
  const attachImage = !saved || needsVisualFallback(ocrText, visualQuestion);
  return {
    attachment: attachImage ? attachment : null,
    ocrUsed: true,
    ...(saved ? {} : { warning: `第 ${page} 页识别结果暂时未能保存，已直接附带页面截图回答。` })
  };
}
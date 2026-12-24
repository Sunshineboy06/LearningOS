import {
  getArticleBlob,
  getArticlePage,
  type ChatAttachment,
  type MaterialBlob,
  type MaterialPage
} from '../../lib';

export const READER_PAGE_IMAGE_TEXT_MIN = 120;
const MAX_EDGE = 1600;
const MAX_RENDER_SCALE = 3;
const JPEG_QUALITY = 0.84;
const RENDER_TIMEOUT_MS = 15_000;
const MAX_CACHE_ENTRIES = 6;

export interface ReaderPageImageResult {
  /** True when the page has no usable text layer and needs a rendered page image. */
  needed: boolean;
  attachment: ChatAttachment | null;
}

export type PdfPageRenderer = (blob: MaterialBlob, page: number) => Promise<string | null>;

const imageCache = new Map<string, ChatAttachment>();

function cacheKey(articleId: string, page: number): string {
  return `${articleId}:${page}`;
}

/** Combined text of a material page from its `text` field and blocks. */
export function materialPageText(page?: MaterialPage): string {
  if (!page) return '';
  const fromBlocks = (page.blocks ?? []).map((block) => block.text).join('\n');
  return `${page.text ?? ''}\n${fromBlocks}`.replace(/\s+/g, ' ').trim();
}

/** A slide/scan usually exposes only a title, page number or nothing at all in the text layer. */
export function pageNeedsImage(page?: MaterialPage): boolean {
  return materialPageText(page).length < READER_PAGE_IMAGE_TEXT_MIN;
}

export async function readerPageNeedsImage(articleId: string, page: number): Promise<boolean> {
  if (!Number.isInteger(page) || page < 1) return false;
  try {
    const materialPage = await getArticlePage(articleId, page);
    return pageNeedsImage(materialPage) && materialPage?.ocr !== true;
  } catch {
    return false;
  }
}

export async function renderPdfPageDataUrl(blob: MaterialBlob, page: number): Promise<string | null> {
  if (typeof document === 'undefined' || !blob.data) return null;
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const assetBase = new URL('./pdfjs/', document.baseURI).href;
  let task: ReturnType<typeof pdfjs.getDocument> | null = null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void task?.destroy().catch(() => {});
  }, RENDER_TIMEOUT_MS);
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(blob.data.slice(0)),
      cMapUrl: `${assetBase}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${assetBase}standard_fonts/`,
      wasmUrl: `${assetBase}wasm/`
    });
    const doc = await task.promise;
    if (timedOut || page < 1 || page > doc.numPages) return null;
    const pdfPage = await doc.getPage(page);
    try {
      const base = pdfPage.getViewport({ scale: 1 });
      const longest = Math.max(base.width, base.height, 1);
      const scale = Math.min(MAX_RENDER_SCALE, MAX_EDGE / longest);
      const viewport = pdfPage.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pdfPage.render({ canvas, viewport }).promise;
      if (timedOut) return null;
      const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      return dataUrl.startsWith('data:image/') ? dataUrl : null;
    } finally {
      pdfPage.cleanup();
    }
  } finally {
    clearTimeout(timer);
    if (!timedOut) await task?.destroy().catch(() => {});
  }
}

/**
 * Renders the page to a transient JPEG attachment regardless of its text layer. Returns null for
 * non-PDF materials or when rendering fails.
 */
export async function readerPageAttachment(
  articleId: string,
  page: number,
  title?: string,
  render: PdfPageRenderer = renderPdfPageDataUrl
): Promise<ChatAttachment | null> {
  if (!articleId || !Number.isInteger(page) || page < 1) return null;

  const key = cacheKey(articleId, page);
  const cached = imageCache.get(key);
  if (cached) {
    imageCache.delete(key);
    imageCache.set(key, cached);
    return cached;
  }

  let blob: MaterialBlob | undefined;
  try {
    blob = await getArticleBlob(articleId);
  } catch {
    blob = undefined;
  }
  if (!blob || !/pdf/i.test(blob.mimeType)) return null;

  let dataUrl: string | null = null;
  try {
    dataUrl = await render(blob, page);
  } catch {
    dataUrl = null;
  }
  if (!dataUrl || !/^data:image\//i.test(dataUrl)) return null;

  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const attachment: ChatAttachment = {
    kind: 'image',
    mime: dataUrl.slice(5, dataUrl.indexOf(';')) || 'image/jpeg',
    dataUrl,
    name: title ? `第 ${page} 页 · ${title}` : `第 ${page} 页`,
    size: Math.max(0, Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0))
  };
  imageCache.set(key, attachment);
  while (imageCache.size > MAX_CACHE_ENTRIES) {
    const oldest = imageCache.keys().next().value;
    if (oldest === undefined) break;
    imageCache.delete(oldest);
  }
  return attachment;
}

/**
 * Returns a transient image attachment for the current page when its text layer is missing or too
 * sparse to answer from. Text-rich pages, OCR-cached pages and non-PDF materials return
 * `needed: false`.
 */
export async function readerPageImage(
  articleId: string,
  page: number,
  title?: string,
  render: PdfPageRenderer = renderPdfPageDataUrl
): Promise<ReaderPageImageResult> {
  if (!articleId || !Number.isInteger(page) || page < 1) return { needed: false, attachment: null };
  let materialPage: MaterialPage | undefined;
  try {
    materialPage = await getArticlePage(articleId, page);
  } catch {
    materialPage = undefined;
  }
  if (materialPage?.ocr === true || !pageNeedsImage(materialPage)) {
    return { needed: false, attachment: null };
  }
  const attachment = await readerPageAttachment(articleId, page, title, render);
  if (attachment) return { needed: true, attachment };
  try {
    const blob = await getArticleBlob(articleId);
    if (!blob || !/pdf/i.test(blob.mimeType)) return { needed: false, attachment: null };
  } catch {
    return { needed: false, attachment: null };
  }
  return { needed: true, attachment: null };
}

export function clearReaderPageImageCache(): void {
  imageCache.clear();
}

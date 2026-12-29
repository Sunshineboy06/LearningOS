// Helpers for shelf cover previews: first-page thumbnails for file materials and
// AI-generated cover summaries for untitled articles.
import {
  buildVirtualPagesFromBlocks,
  getAiSettings,
  isProviderUsable,
  getArticle,
  getArticleBlob,
  getArticlePages,
  streamComplete,
  type ArticleSummary,
  type Block,
  type MaterialPage
} from '../lib';

export interface CoverLine {
  text: string;
  heading: boolean;
}

const FILE_KINDS = new Set(['pdf', 'image', 'docx', 'pptx', 'xlsx', 'csv', 'markdown']);

/** True when the material came from an imported file rather than a web page / pasted text. */
export function isFileMaterial(article: ArticleSummary): boolean {
  if (FILE_KINDS.has(article.kind)) return true;
  if (article.hasBlob) return true;
  const source = article.source?.trim() ?? '';
  if (!source) return false;
  if (/^(?:https?:)?\/\//i.test(source)) return false;
  return /\.[a-z0-9]{1,8}$/i.test(source);
}

/**
 * Importers fill an untitled article's title with the first 60 characters of its
 * first paragraph. Detect that fallback so the cover can show a smart summary instead.
 */
export function hasExplicitArticleTitle(article: ArticleSummary, blocks: Block[]): boolean {
  const title = article.title.replace(/\s+/g, ' ').trim();
  if (!title) return false;
  if (article.kind === 'sample') return true;
  const first = blocks[0];
  if (!first) return true;
  if (first.type === 'h1' || first.type === 'h2' || first.type === 'h3') return true;
  const firstText = first.text.replace(/\s+/g, ' ').trim();
  if (!firstText) return true;
  const lowerTitle = title.toLowerCase();
  const lowerFirst = firstText.toLowerCase();
  if (lowerFirst.startsWith(lowerTitle)) {
    // A truncated first-paragraph slice means the article had no explicit title.
    return firstText.length <= title.length && title.length < 60;
  }
  return true;
}

export async function loadFirstPagePreview(
  article: ArticleSummary
): Promise<{ lines: CoverLine[]; pageLabel: string }> {
  const [storedPages, loaded] = await Promise.all([
    getArticlePages(article.id).catch(() => [] as MaterialPage[]),
    getArticle(article.id).catch(() => undefined)
  ]);
  const sortedPages = [...storedPages].sort((a, b) => a.page - b.page);
  let first: MaterialPage | undefined = sortedPages[0];
  if (!first && loaded?.blocks?.length) {
    first = buildVirtualPagesFromBlocks(loaded.blocks, 450, article.id)[0];
  }
  let sourceBlocks: Block[] = [];
  if (first?.blocks?.length) sourceBlocks = first.blocks;
  else if (first?.text?.trim()) {
    sourceBlocks = first.text
      .split(/\n\s*\n/)
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ type: 'p' as const, text }));
  } else if (loaded?.blocks?.length) {
    sourceBlocks = loaded.blocks.slice(0, 14);
  }

  const lines: CoverLine[] = [];
  let chars = 0;
  for (const block of sourceBlocks) {
    const text = block.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const heading = block.type === 'h1' || block.type === 'h2' || block.type === 'h3';
    lines.push({ text, heading });
    chars += text.length;
    if (lines.length >= 16 || chars >= 900) break;
  }
  const totalPages = Math.max(article.pageCount ?? 0, sortedPages.length, 1);
  return { lines, pageLabel: `1 / ${totalPages}` };
}

const pdfCoverCache = new Map<string, Promise<string | null>>();
const imageCoverCache = new Map<string, Promise<string | null>>();

export function getImageCoverUrl(articleId: string): Promise<string | null> {
  const existing = imageCoverCache.get(articleId);
  if (existing) return existing;
  const pending = (async () => {
    const blob = await getArticleBlob(articleId);
    if (!blob) return null;
    const type = blob.mimeType || 'image/jpeg';
    return URL.createObjectURL(new Blob([blob.data], { type }));
  })().catch(() => null);
  imageCoverCache.set(articleId, pending);
  return pending;
}

export function getPdfCoverUrl(articleId: string): Promise<string | null> {
  const existing = pdfCoverCache.get(articleId);
  if (existing) return existing;
  const pending = renderPdfFirstPage(articleId).catch(() => null);
  pdfCoverCache.set(articleId, pending);
  return pending;
}

function isCanvasMostlyBlank(canvas: HTMLCanvasElement): boolean {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    const { width, height } = canvas;
    if (width < 2 || height < 2) return true;
    const data = ctx.getImageData(0, 0, width, height).data;
    let nonWhite = 0;
    let sampled = 0;
    const step = Math.max(4, Math.floor(Math.sqrt((width * height) / 4000)));
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        sampled++;
        if (a > 16 && (r < 240 || g < 240 || b < 240)) nonWhite++;
      }
    }
    return sampled === 0 || nonWhite / sampled < 0.003;
  } catch {
    return false;
  }
}

async function renderPdfFirstPage(articleId: string): Promise<string | null> {
  const blob = await getArticleBlob(articleId);
  if (!blob) return null;
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const assetBase = new URL('./pdfjs/', document.baseURI).href;
  const task = pdfjs.getDocument({
    data: new Uint8Array(blob.data.slice(0)),
    cMapUrl: `${assetBase}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assetBase}standard_fonts/`,
    wasmUrl: `${assetBase}wasm/`
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void task.destroy().catch(() => {});
  }, 12000);
  try {
    const doc = await task.promise;
    if (timedOut) return null;
    const pagesToTry = Math.min(doc.numPages, 3);
    for (let index = 1; index <= pagesToTry; index++) {
      if (timedOut) return null;
      const page = await doc.getPage(index);
      const baseViewport = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 420 / Math.max(1, baseViewport.width) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await page.render({ canvas, viewport }).promise;
      page.cleanup();
      if (isCanvasMostlyBlank(canvas)) continue;
      try {
        return canvas.toDataURL('image/jpeg', 0.82);
      } catch {
        return null;
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
    if (!timedOut) await task.destroy().catch(() => {});
  }
}

const SUMMARY_STORAGE_KEY = 'lo.coverSummaries.v1';
const summaryInflight = new Map<string, Promise<string>>();
const summaryQueue: Array<() => void> = [];
let activeSummaries = 0;

function runSummaryLimited<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeSummaries++;
      void task()
        .then(resolve, reject)
        .finally(() => {
          activeSummaries--;
          summaryQueue.shift()?.();
        });
    };
    if (activeSummaries < 2) start();
    else summaryQueue.push(start);
  });
}

function readSummaryCache(): Record<string, { sig: string; text: string }> {
  try {
    const raw = localStorage.getItem(SUMMARY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSummaryCache(map: Record<string, { sig: string; text: string }>): void {
  try {
    localStorage.setItem(SUMMARY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage may be full or unavailable; summary still shows for this session.
  }
}

function summarySignature(article: ArticleSummary, blocks: Block[]): string {
  const sample = blocks
    .map((block) => block.text)
    .join('\n')
    .slice(0, 4000);
  let hash = 2166136261;
  const input = `${article.title}\n${article.wordCount}\n${sample}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${article.wordCount}:${(hash >>> 0).toString(36)}`;
}

function fallbackSummary(article: ArticleSummary, blocks: Block[]): string {
  const first =
    blocks
      .map((block) => block.text.replace(/\s+/g, ' ').trim())
      .find(Boolean) ??
    article.title.replace(/\s+/g, ' ').trim();
  if (!first) return '未命名文章';
  const sentence = first.match(/^.{0,70}?[.!?。！？](?:\s|$)/)?.[0]?.trim();
  const text = sentence || first.slice(0, 60);
  return text.length > 60 ? `${text.slice(0, 60).trim()}…` : text;
}

function cleanSummary(raw: string): string {
  let text = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean) ?? '';
  text = text
    .replace(/^(?:摘要|总结|概要|summary)\s*[:：]\s*/i, '')
    .replace(/^[-*•\d.、)\s]+/, '')
    .replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 60) text = `${text.slice(0, 60).trim()}…`;
  return text;
}

async function requestSummary(article: ArticleSummary, blocks: Block[]): Promise<string> {
  const fallback = fallbackSummary(article, blocks);
  const settings = getAiSettings();
  if (!isProviderUsable(settings)) return fallback;
  const excerpt =
    blocks
      .map((block) => block.text.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 1600) || article.title;
  try {
    const raw = await streamComplete(
      settings,
      [
        {
          role: 'system',
          content:
            '你是阅读应用的书架封面摘要助手。根据用户给出的文章内容，用简体中文写一句简短摘要，概括文章的核心主题，不超过 40 个字。直接输出摘要正文，不要标题、引号、前缀或解释。'
        },
        { role: 'user', content: excerpt }
      ],
      { maxTokens: 160, temperature: 0.3, articleId: article.id, feature: 'chat' }
    );
    return cleanSummary(raw) || fallback;
  } catch {
    return fallback;
  }
}

/** Cached short summary for an untitled article, generated with the user's AI when available. */
export async function summarizeUntitledArticle(
  article: ArticleSummary,
  blocks: Block[]
): Promise<string> {
  const sig = summarySignature(article, blocks);
  const cache = readSummaryCache();
  const cached = cache[article.id];
  if (cached && cached.sig === sig && cached.text) return cached.text;

  const key = `${article.id}:${sig}`;
  let pending = summaryInflight.get(key);
  if (!pending) {
    pending = runSummaryLimited(() => requestSummary(article, blocks)).finally(() => {
      summaryInflight.delete(key);
    });
    summaryInflight.set(key, pending);
  }
  const text = await pending;
  if (text) {
    const fresh = readSummaryCache();
    fresh[article.id] = { sig, text };
    writeSummaryCache(fresh);
  }
  return text;
}

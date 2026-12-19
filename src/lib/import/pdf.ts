import type { Block, MaterialBlob, MaterialPage, NewArticle } from '../types';
import { lookup } from '../dict';
import { ImportError } from './errors';
import { cleanImportedTitle, repairGarbledText } from '../text-garble';
import { reconstructPdf } from './pdf-layout';
import type { PdfTextPage } from './pdf-layout';

export interface ExtractedPdfResult {
  article: NewArticle;
  blob: Omit<MaterialBlob, 'articleId' | 'updatedAt'>;
  pages: Array<Omit<MaterialPage, 'articleId'>>;
}

function stripPdfExtension(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').trim() || fileName;
}

function blocksToPlainText(blocks: Block[]): string {
  return blocks
    .map((block) => block.text.trim())
    .filter(Boolean)
    .join('\n\n');
}

export async function extractPdfWithAssets(
  file: File,
  opts: { allowScanned?: boolean } = {}
): Promise<ExtractedPdfResult> {
  let destroy: (() => Promise<void>) | undefined;
  try {
    const rawBuffer = await file.arrayBuffer();
    if (rawBuffer.byteLength === 0) {
      throw new ImportError('empty', 'PDF 文件为空');
    }

    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

    // Pass a cloned copy to pdf.js because worker transfer can detach the input buffer.
    const pdfBytes = new Uint8Array(rawBuffer.slice(0));
    const task = pdfjs.getDocument({
      data: pdfBytes,
      useWasm: false,
      cMapUrl: './pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: './pdfjs/standard_fonts/'
    });
    destroy = () => task.destroy();

    const document = await task.promise;
    if (document.numPages <= 0) {
      throw new ImportError('empty', 'PDF 没有可读取的页面');
    }

    const metadata = await document.getMetadata().catch(() => undefined);
    const infoTitle = (metadata?.info as { Title?: unknown } | undefined)?.Title;
    const xmpTitle: unknown = metadata?.metadata?.get('dc:title');
    const metadataTitles = [infoTitle, xmpTitle].filter(
      (value): value is string => typeof value === 'string' && Boolean(value.trim())
    );

    const rawPages: PdfTextPage[] = [];
    for (let index = 1; index <= document.numPages; index++) {
      const page = await document.getPage(index);
      const viewport = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      rawPages.push({
        width: viewport.width,
        height: viewport.height,
        viewport: viewport.transform,
        items: items.filter((item) => 'str' in item)
      });
      page.cleanup();
    }

    const lookupCache = new Map<string, Promise<boolean>>();
    const isWord = (word: string): Promise<boolean> => {
      const key = word.toLowerCase();
      let cached = lookupCache.get(key);
      if (!cached) {
        cached = lookup(key).then((hit) => Boolean(hit.entry));
        lookupCache.set(key, cached);
      }
      return cached;
    };

    const { blocks, title } = await reconstructPdf(rawPages, isWord);
    const allowScanned = opts.allowScanned !== false;
    if (!blocks.length && !title && !allowScanned) {
      throw new ImportError('empty', 'PDF 没有可提取的文字。扫描版请先进行文字识别');
    }

    const materialPages: Array<Omit<MaterialPage, 'articleId'>> = await Promise.all(
      rawPages.map(async (rawPage, idx) => {
        const pageNum = idx + 1;
        const reconstructed = await reconstructPdf([rawPage], isWord);
        const pageBlocks: Block[] = [];
        if (reconstructed.title) {
          pageBlocks.push({ type: 'h1', text: reconstructed.title });
        }
        pageBlocks.push(...reconstructed.blocks);
        return {
          page: pageNum,
          text: blocksToPlainText(pageBlocks),
          blocks: pageBlocks
        };
      })
    );

    const fileName = repairGarbledText(file.name).text.trim() || file.name;
    const fileTitle = stripPdfExtension(fileName);
    const articleTitle = cleanImportedTitle([...metadataTitles, title, fileTitle], fileTitle || '未命名资料');
    const article: NewArticle = {
      title: articleTitle,
      kind: 'pdf',
      source: fileName,
      blocks,
      pageCount: document.numPages,
      lastPage: 1,
      hasBlob: true,
      studyStatus: 'not_started'
    };

    return {
      article,
      blob: {
        mimeType: file.type || 'application/pdf',
        data: rawBuffer,
        size: rawBuffer.byteLength,
        fileName
      },
      pages: materialPages
    };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('parse', '无法读取 PDF，请检查文件是否损坏或受密码保护');
  } finally {
    await destroy?.().catch(() => {});
  }
}

export async function extractPdf(file: File): Promise<NewArticle> {
  const { article } = await extractPdfWithAssets(file, { allowScanned: false });
  return article;
}

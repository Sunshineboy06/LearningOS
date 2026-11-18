import type { NewArticle } from '../types';
import { lookup } from '../dict';
import { ImportError } from './errors';
import { reconstructPdf } from './pdf-layout';
import type { PdfTextPage } from './pdf-layout';

export async function extractPdf(file: File): Promise<NewArticle> {
  let destroy: (() => Promise<void>) | undefined;
  try {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: await file.arrayBuffer(), useWasm: false });
    destroy = () => task.destroy();
    const document = await task.promise;
    const metadata = await document.getMetadata().catch(() => undefined);
    const infoTitle = (metadata?.info as { Title?: unknown } | undefined)?.Title;
    const xmpTitle: unknown = metadata?.metadata?.get('dc:title');
    const metadataTitle = [infoTitle, xmpTitle].find((value): value is string => typeof value === 'string' && !!value.trim());
    const pages: PdfTextPage[] = [];

    for (let index = 1; index <= document.numPages; index++) {
      const page = await document.getPage(index);
      const viewport = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      pages.push({
        width: viewport.width,
        height: viewport.height,
        viewport: viewport.transform,
        items: items.filter((item) => 'str' in item)
      });
      page.cleanup();
    }

    const { blocks, title } = await reconstructPdf(pages, async (word) => Boolean((await lookup(word)).entry));
    if (!blocks.length && !title) throw new ImportError('empty', 'PDF 没有可提取的文字。扫描版请先进行文字识别');
    return {
      title: metadataTitle?.trim() || title || file.name,
      kind: 'pdf',
      source: file.name,
      blocks
    };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('parse', '无法读取 PDF，请检查文件是否损坏或受密码保护');
  } finally {
    await destroy?.().catch(() => {});
  }
}
